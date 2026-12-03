"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { getUserFromToken, type TokenUser } from "@/lib/auth";
import {
  scApi,
  contextError,
  errorState,
  validateAnalysis,
  SCApiError,
} from "./client";
import type {
  SCSession,
  SCAnalysis,
  SCCommand,
  SCCommandInput,
  SCCreate,
  SCCompare,
  SCWhatIf,
} from "./types";

type Intent = { actor: string; key: string } & (
  | { kind: "create"; body: SCCreate }
  | { kind: "command"; basis: SCSession; body: SCCommand }
  | { kind: "COMPARE"; basis: SCSession; body: SCCompare }
  | { kind: "WHAT_IF"; basis: SCSession; body: SCWhatIf }
);
type Saved = { actor: string; session: SCSession };
function readStored<T>(key: string): T | undefined {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    return;
  }
}
const journalKey = (actor: string) => `aims-sc-intent:${actor}`;
export function useSCController(initialId?: string) {
  const [actor, setActor] = useState<TokenUser | null>(),
    owner = useRef<TokenUser | null>(null);
  const [verifying, setVerifying] = useState(true),
    [saved, setSaved] = useState<Saved>(),
    current = useRef<SCSession | undefined>(undefined);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    lock = useRef(false),
    alive = useRef(false),
    epoch = useRef(0);
  const readable = useRef(false);
  const [error, setError] = useState<SCApiError>(),
    [uncertain, setUncertain] = useState<Intent>(),
    intentRef = useRef<Intent | undefined>(undefined);
  const [stale, setStale] = useState(false),
    [denied, setDenied] = useState(false),
    [readAttempt, setReadAttempt] = useState(0);
  const [playing, setPlaying] = useState(false),
    playingRef = useRef(false),
    [speed, setSpeed] = useState(1000),
    [pauseOnIncident, setPause] = useState(true),
    pause = useRef(true);
  const [analysis, setAnalysis] = useState<
    Partial<Record<"COMPARE" | "WHAT_IF", SCAnalysis>>
  >({});
  const controllers = useRef(new Set<AbortController>());
  const setRunning = useCallback((value: boolean) => {
    playingRef.current = value;
    setPlaying(value);
  }, []);
  const setPauseOnIncident = (value: boolean) => {
    pause.current = value;
    setPause(value);
  };
  useEffect(() => {
    alive.current = true;
    let generation = 0;
    const owned = controllers.current;
    async function identify() {
      const token = ++generation;
      setVerifying(true);
      const user = await getUserFromToken().catch(() => null);
      if (!alive.current || token !== generation) return;
      if (
        owner.current?.id !== user?.id ||
        owner.current?.role !== user?.role
      ) {
        epoch.current++;
        owned.forEach((c) => c.abort());
        current.current = undefined;
        setSaved(undefined);
        setAnalysis({});
        setRunning(false);
        lock.current = false;
        setBusy(false);
        setError(undefined);
        setStale(false);
        setDenied(false);
        intentRef.current = undefined;
        setUncertain(undefined);
        owner.current = user;
        setActor(user);
      } else if (actor === undefined) {
        owner.current = user;
        setActor(user);
      }
      setVerifying(false);
    }
    void identify();
    window.addEventListener("focus", identify);
    return () => {
      alive.current = false;
      generation++;
      owned.forEach((c) => c.abort());
      window.removeEventListener("focus", identify);
    };
    // Identification is revalidated on focus, not on simulation renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setRunning]);
  useEffect(() => {
    const changed = () => {
      const id = new URLSearchParams(window.location.search).get("session");
      if (id !== current.current?.sessionId) {
        setRunning(false);
        setReadAttempt((n) => n + 1);
      }
    };
    window.addEventListener("popstate", changed);
    return () => window.removeEventListener("popstate", changed);
  }, [setRunning]);
  const accept = useCallback(
    (session: SCSession, who: string) => {
      if (!alive.current || owner.current?.id !== who) return;
      const old = current.current;
      current.current = session;
      setSaved({ actor: who, session });
      try {
        sessionStorage.setItem(`aims-sc-session:${who}`, session.sessionId);
      } catch {}
      const url = new URL(window.location.href);
      if (url.searchParams.get("session") !== session.sessionId) {
        [
          "machine",
          "incident",
          "line",
          "draftProposal",
          "assignment",
          "analysisHour",
        ].forEach((k) => url.searchParams.delete(k));
      }
      url.searchParams.set("session", session.sessionId);
      window.history.replaceState(null, "", url);
      window.dispatchEvent(new Event("sc-selection"));
      if (
        session.status !== "RUNNING" ||
        (old &&
          pause.current &&
          session.observation.machines.some((machine) => {
            const before = old.observation.machines.find(
              (m) => m.id === machine.id,
            );
            return (
              Boolean(
                machine.incidentId && machine.incidentId !== before?.incidentId,
              ) ||
              (machine.sensorStatus === "DROPOUT" &&
                before?.sensorStatus !== "DROPOUT")
            );
          }))
      )
        setRunning(false);
    },
    [setRunning],
  );
  useEffect(() => {
    const owned = controllers.current;
    owned.forEach((c) => c.abort());
    lock.current = false;
    setBusy(false);
    readable.current = false;
    const active = ++epoch.current;
    const who = actor?.id;
    if (!who) {
      setLoading(false);
      return;
    }
    const abort = new AbortController();
    controllers.current.add(abort);
    setLoading(true);
    setRunning(false);
    setError(undefined);
    const id =
      new URLSearchParams(window.location.search).get("session") ??
      initialId ??
      readStored<string>(`aims-sc-session:${who}`);
    // Previous versions stored the last ID as a raw string.
    let sessionId = id;
    try {
      sessionId ??=
        sessionStorage.getItem(`aims-sc-session:${who}`) ?? undefined;
    } catch {}
    const pending = readStored<Intent>(journalKey(who));
    // An unresolved command in another session must not be overwritten by a new action.
    intentRef.current = pending?.actor === who ? pending : undefined;
    setUncertain(intentRef.current);
    if (!sessionId) {
      setLoading(false);
      return () => {
        abort.abort();
        owned.delete(abort);
      };
    }
    if (current.current?.sessionId !== sessionId) {
      current.current = undefined;
      setSaved(undefined);
      setAnalysis({});
    }
    void scApi
      .read(sessionId, abort.signal)
      .then((s) => {
        if (abort.signal.aborted || epoch.current !== active) return;
        readable.current = true;
        accept(s, who);
        const restored: Partial<Record<"COMPARE" | "WHAT_IF", SCAnalysis>> = {};
        for (const kind of ["COMPARE", "WHAT_IF"] as const) {
          const a = readStored<SCAnalysis>(
            `aims-sc-analysis:${who}:${s.sessionId}:${kind}`,
          );
          if (a?.kind === kind) {
            try {
              restored[kind] = validateAnalysis(a, s);
            } catch {
              /* Ignore incompatible local analysis caches. No request is enqueued. */
            }
          }
        }
        setAnalysis(restored);
      })
      .catch((e) => {
        if (!abort.signal.aborted && epoch.current === active)
          setError(errorState(e));
      })
      .finally(() => {
        if (!abort.signal.aborted && epoch.current === active)
          setLoading(false);
      });
    return () => {
      abort.abort();
      owned.delete(abort);
    };
  }, [actor?.id, actor?.role, initialId, readAttempt, accept, setRunning]);
  const refresh = useCallback(() => {
    setRunning(false);
    setReadAttempt((n) => n + 1);
  }, [setRunning]);
  async function run(intent: Intent) {
    if (
      lock.current ||
      !alive.current ||
      owner.current?.id !== intent.actor ||
      !["ADMIN", "ENGINEER"].includes(owner.current.role)
    )
      return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    const active = epoch.current;
    const abort = new AbortController();
    controllers.current.add(abort);
    intentRef.current = intent;
    try {
      sessionStorage.setItem(journalKey(intent.actor), JSON.stringify(intent));
    } catch {
      intentRef.current = undefined;
      controllers.current.delete(abort);
      lock.current = false;
      setBusy(false);
      setRunning(false);
      setError(new SCApiError(0, "SC_MATCHPPO_RECOVERY_UNAVAILABLE"));
      return;
    }
    let acknowledged = false;
    try {
      const receipt =
        intent.kind === "create"
          ? await scApi.create(intent.body, intent.key, abort.signal)
          : intent.kind === "command"
            ? await scApi.command(
                intent.basis.sessionId,
                intent.body,
                intent.key,
                abort.signal,
              )
            : await scApi.analyze(
                intent.basis,
                intent.kind,
                intent.body,
                intent.key,
                abort.signal,
              );
      acknowledged = true;
      const id = "sessionId" in receipt ? receipt.sessionId : undefined;
      if (!id) throw contextError();
      const latest = await scApi.read(id, abort.signal);
      if (
        abort.signal.aborted ||
        !alive.current ||
        active !== epoch.current ||
        owner.current?.id !== intent.actor
      )
        return;
      if (intent.kind === "COMPARE" || intent.kind === "WHAT_IF") {
        const result = receipt as SCAnalysis;
        setAnalysis((previous) => ({ ...previous, [intent.kind]: result }));
        try {
          sessionStorage.setItem(
            `aims-sc-analysis:${intent.actor}:${id}:${intent.kind}`,
            JSON.stringify(result),
          );
        } catch {}
        // Analyses never replace the source with a trial lane or advance its hour.
        if (latest.revision !== intent.basis.revision) {
          accept(latest, intent.actor);
          setStale(true);
          setRunning(false);
        }
      } else {
        const s = receipt as SCSession;
        if (latest.revision < s.revision) throw contextError();
        if (intent.kind === "command") {
          const basis = intent.basis,
            manual =
              intent.body.command === "advance" &&
              basis.reviewMode === "MANUAL";
          if (
            s.hour !== basis.hour + (manual ? 0 : 1) ||
            (manual && s.status !== "REVIEW")
          )
            throw contextError();
        }
        readable.current = true;
        accept(latest, intent.actor);
      }
      intentRef.current = undefined;
      setUncertain(undefined);
      try {
        sessionStorage.removeItem(journalKey(intent.actor));
      } catch {}
      return receipt;
    } catch (cause) {
      if (abort.signal.aborted || active !== epoch.current) return;
      setRunning(false);
      const failure = errorState(cause);
      setError(failure);
      if (!acknowledged && failure.status >= 400 && failure.status < 500) {
        intentRef.current = undefined;
        setUncertain(undefined);
        try {
          sessionStorage.removeItem(journalKey(intent.actor));
        } catch {}
        if (failure.status === 403) setDenied(true);
        if (failure.status === 409) {
          setStale(true);
          if (intent.kind !== "create") {
            try {
              const latest = await scApi.read(
                intent.basis.sessionId,
                abort.signal,
              );
              if (!abort.signal.aborted && active === epoch.current)
                accept(latest, intent.actor);
            } catch {}
          }
        }
      } else {
        setUncertain(intent);
      }
    } finally {
      controllers.current.delete(abort);
      if (active === epoch.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  async function command(body: SCCommandInput) {
    const basis = current.current,
      who = owner.current?.id;
    if (
      !basis ||
      !who ||
      !readable.current ||
      stale ||
      intentRef.current ||
      lock.current
    )
      return;
    return run({
      kind: "command",
      actor: who,
      key: crypto.randomUUID(),
      basis,
      body: { ...body, expectedRevision: basis.revision } as SCCommand,
    });
  }
  async function create(body: SCCreate) {
    const who = owner.current?.id;
    if (!who || uncertain || lock.current) return;
    setRunning(false);
    return run({ kind: "create", actor: who, key: crypto.randomUUID(), body });
  }
  async function analyze(
    kind: "COMPARE" | "WHAT_IF",
    body: SCCompare | SCWhatIf,
  ) {
    const basis = current.current,
      who = owner.current?.id;
    if (
      !basis ||
      !who ||
      !readable.current ||
      intentRef.current ||
      stale ||
      lock.current ||
      body.expectedRevision !== basis.revision
    )
      return;
    setRunning(false);
    return run({
      kind,
      actor: who,
      key: crypto.randomUUID(),
      basis,
      body,
    } as Intent);
  }
  const session =
    !verifying && saved?.actor === actor?.id ? saved?.session : undefined;
  const canWrite = Boolean(
    !verifying &&
    actor &&
    ["ADMIN", "ENGINEER"].includes(actor.role) &&
    !denied,
  );
  useEffect(() => {
    if (
      !playing ||
      !session ||
      session.status !== "RUNNING" ||
      busy ||
      uncertain ||
      stale ||
      !canWrite
    )
      return;
    const timer = setTimeout(() => {
      if (playingRef.current) void command({ command: "advance" });
    }, speed);
    return () => clearTimeout(timer);
    // One explicit request after the preceding authoritative response.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    playing,
    session?.sessionId,
    session?.revision,
    busy,
    uncertain,
    stale,
    canWrite,
    speed,
  ]);
  return {
    actor,
    session,
    analysis,
    loading: loading || verifying,
    busy,
    error,
    uncertain,
    stale,
    canWrite,
    playing,
    speed,
    pauseOnIncident,
    setPauseOnIncident,
    setSpeed,
    setRunning,
    refresh,
    command,
    create,
    analyze,
    recover: () => {
      const intent = intentRef.current;
      if (intent) return run(intent);
    },
    acknowledgeStale: () => {
      setStale(false);
      setError(undefined);
    },
    clearError: () => setError(undefined),
  };
}
