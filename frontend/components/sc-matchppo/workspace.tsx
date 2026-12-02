"use client";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { usePathname } from "next/navigation";
import { Play, Pause, SkipForward, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ReviewDialog } from "@/components/research/review-dialog";
import { useSCController } from "@/lib/sc-matchppo/use-controller";
import { allEvents, useSCRead } from "@/lib/sc-matchppo/use-read";
import { scApi } from "@/lib/sc-matchppo/client";
import type { SCPair } from "@/lib/sc-matchppo/types";
import {
  scRoutes,
  scLabels,
  samePairs,
  writePairs,
  type SCView,
} from "@/lib/sc-matchppo/view";
import { SCFactory } from "./factory";
import { SCMetricsPanel, SCWorkforce } from "./metrics";
import { SCActivity } from "./activity";
import { SCMachineDrawer } from "./machine-drawer";
import { SCAssignmentEditor } from "./assignment-editor";
import { SCAnalysisView } from "./analysis";

function selection() {
  const q = new URLSearchParams(
    typeof window === "undefined" ? "" : window.location.search,
  );
  return {
    machine: q.get("machine") ?? undefined,
    incident: q.get("incident") ?? undefined,
    job: q.get("job") ?? undefined,
    line: q.get("line") ?? undefined,
    mode: q.get("mode") === "3d" ? ("3d" as const) : ("2d" as const),
    eventType: q.get("eventType") ?? "",
  };
}
export function SCWorkspace({
  view = "dispatch",
  initialId,
}: {
  view?: SCView;
  initialId?: string;
}) {
  const sim = useSCController(initialId),
    session = sim.session,
    title = useId(),
    path = usePathname();
  const [localView, setLocalView] = useState(view),
    [selected, setSelected] = useState(selection),
    [setup, setSetup] = useState(false),
    [review, setReview] = useState(false);
  const currentView =
    (Object.keys(scRoutes) as SCView[]).find((v) => scRoutes[v] === path) ??
    localView;
  const [preset, setPreset] = useState<"stable-50" | "dropout-50">("stable-50"),
    [seed, setSeed] = useState("991234321"),
    [reviewMode, setReviewMode] = useState<"MANUAL" | "AUTO">("MANUAL");
  const caps = useSCRead(
    sim.actor ? `${sim.actor.id}:capabilities` : undefined,
    (signal) => scApi.capabilities(signal),
  );
  const events = useSCRead(
    session
      ? `${sim.actor?.id}:${session.sessionId}:${session.revision}:events`
      : undefined,
    (signal) => allEvents(session!, signal),
    120,
  );
  useEffect(() => {
    const sync = () => setSelected(selection());
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("sc-selection", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("sc-selection", sync);
    };
  }, []);
  useEffect(() => {
    if (
      caps.data?.presets.length &&
      !caps.data.presets.some((p) => p.id === preset)
    )
      setPreset(caps.data.presets[0].id);
  }, [caps.data, preset]);
  const setRunning=sim.setRunning;
  useEffect(() => {
    if (events.error) setRunning(false);
  }, [events.error, setRunning]);
  useEffect(() => {
    if (!session?.pendingProposal) setReview(false);
  }, [session?.pendingProposal]);
  function query(key: string, value: string | undefined) {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    window.history.replaceState(null, "", url);
    setSelected(selection());
  }
  function navigate(next: SCView) {
    sim.setRunning(false);
    const url = new URL(window.location.href);
    url.pathname = scRoutes[next];
    window.history.pushState(null, "", url);
    setLocalView(next);
    setSelected(selection());
  }
  function inspect(machine: string, incident?: string, job?: string) {
    sim.setRunning(false);
    const url = new URL(window.location.href);
    url.searchParams.set("machine", machine);
    const line = session?.observation.machines.find(
      (m) => m.id === machine,
    )?.lineId;
    if (line) url.searchParams.set("line", line);
    for (const [key, value] of [
      ["incident", incident],
      ["job", job],
    ]) {
      if (value) url.searchParams.set(key!, value);
      else url.searchParams.delete(key!);
    }
    window.history.replaceState(null, "", url);
    setSelected(selection());
  }
  const disabled =
    sim.busy ||
    sim.loading ||
    !sim.canWrite ||
    Boolean(sim.uncertain) ||
    sim.stale;
  const validSeed =
    /^\d+$/.test(seed) &&
    Number.isInteger(Number(seed)) &&
    Number(seed) <= 4294967295;
  async function submit(pairs: SCPair[], reason: string) {
    if (!session?.pendingProposal) return;
    const result = await sim.command(
      samePairs(pairs, session.pendingProposal.assignments)
        ? {
            command: "approve",
            proposalId: session.pendingProposal.proposalId,
            reason,
          }
        : {
            command: "override",
            proposalId: session.pendingProposal.proposalId,
            assignments: pairs,
            reason,
          },
    );
    if (result) {
      setReview(false);
      sim.setRunning(false);
    }
    return result;
  }
  async function preview(pairs: SCPair[], hours: number) {
    if (!session?.pendingProposal) return;
    writePairs(session.pendingProposal, pairs);
    const result = await sim.analyze("WHAT_IF", {
      expectedRevision: session.revision,
      proposalId: session.pendingProposal.proposalId,
      assignments: pairs,
      hours,
    });
    if (result) {
      setReview(false);
      navigate("what-if");
    }
    return result;
  }
  const showSetup = setup || (!session && !sim.loading);
  const lineId = selected.line ?? session?.observation.lines[0]?.id ?? "";
  const activeJobCount = session?.observation.activeJobs.length ?? 0;
  return (
    <AppShell
      title={scLabels[currentView]}
      simulationId={session?.sessionId}
      simulationEngine="sc-matchppo"
    >
      <main className="simulation-workspace sc-workspace">
        <header className="sim-page-heading">
          <div>
            <p className="research-eyebrow">
              SC-MatchPPO · engineering simulation
            </p>
            <h1>{scLabels[currentView]}</h1>
            <p>
              Review maintenance assignments using the AIMS application API.
            </p>
          </div>
          <button
            className="sim-button"
            disabled={sim.busy || Boolean(sim.uncertain)}
            onClick={() => {
              sim.setRunning(false);
              setSetup((s) => !s);
            }}
          >
            New session
          </button>
        </header>
        {sim.loading && <p role="status">Loading authoritative session…</p>}
        {sim.actor === null && (
          <p role="alert" className="sim-error">
            Sign in to access SC-MatchPPO sessions.
          </p>
        )}
        {sim.error && !review && (
          <div className="sim-error" role="alert">
            <p>{sim.error.message}</p>
            {sim.error.requestId && (
              <small>Request {sim.error.requestId}</small>
            )}
            <button
              className="sim-button"
              disabled={sim.busy}
              onClick={sim.refresh}
            >
              Reload current session
            </button>
          </div>
        )}
        {sim.uncertain && (
          <div className="sim-inline-note" role="status">
            <p>
              The last {sim.uncertain.kind.toLowerCase()} outcome needs
              recovery. Its original request key, body and revision are
              retained. Reload never repeats it automatically.
            </p>
            <button
              className="sim-button"
              disabled={sim.busy || !sim.canWrite}
              onClick={() => void sim.recover()}
            >
              Recover same request
            </button>
          </div>
        )}
        {sim.stale && !review && (
          <div className="sim-inline-note" role="status">
            <p>
              Current state loaded. Review revision {session?.revision} and its
              proposal before another action.
            </p>
            <button
              className="sim-button"
              disabled={sim.busy}
              onClick={sim.acknowledgeStale}
            >
              Review refreshed state
            </button>
          </div>
        )}
        {showSetup && sim.actor && (
          <section className="sim-panel sc-setup">
            <div className="sim-panel-heading">
              <h2>Start an SC-MatchPPO session</h2>
            </div>
            {caps.loading && <p role="status">Reading runtime capabilities…</p>}
            {(caps.error || caps.data?.available === false) && (
              <div className="sim-inline-note" role="status">
                <p>
                  {caps.error?.message ??
                    `Waiting for SC-MatchPPO runtime · ${caps.data?.reason?.code ?? "unavailable"}`}
                </p>
                <button className="sim-button" onClick={caps.retry}>
                  Retry capabilities
                </button>
              </div>
            )}
            <div className="sc-setup-fields">
              <label className="sim-field">
                Scenario preset
                <select
                  value={preset}
                  disabled={sim.busy || !caps.data?.presets.length}
                  onChange={(e) => setPreset(e.target.value as typeof preset)}
                >
                  {caps.data?.presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sim-field">
                Scenario seed
                <input
                  type="number"
                  min={0}
                  max={4294967295}
                  step={1}
                  value={seed}
                  disabled={sim.busy}
                  onChange={(e) => setSeed(e.target.value)}
                />
              </label>
              <label className="sim-field">
                Review mode
                <select
                  value={reviewMode}
                  disabled={sim.busy}
                  onChange={(e) =>
                    setReviewMode(e.target.value as typeof reviewMode)
                  }
                >
                  <option value="MANUAL">
                    Manual · stop at every proposal
                  </option>
                  <option value="AUTO">
                    Automatic · apply the server recommendation
                  </option>
                </select>
              </label>
            </div>
            <p className="sim-footnote">
              A four-line, 24-machine factory with three technicians. The server
              controls its hour, shift and release.
            </p>
            {!sim.canWrite && (
              <p className="sim-inline-note">
                Read-only access. An ENGINEER or ADMIN must create and control
                sessions.
              </p>
            )}
            <div className="sc-actions">
              <button
                className="research-primary"
                disabled={
                  disabled ||
                  !validSeed ||
                  caps.data?.available !== true ||
                  !caps.data.presets.some((p) => p.id === preset)
                }
                onClick={async () => {
                  if (
                    await sim.create({ preset, seed: Number(seed), reviewMode })
                  )
                    setSetup(false);
                }}
              >
                {sim.busy ? "Creating session…" : "Create session"}
              </button>
              {session && (
                <button className="sim-button" onClick={() => setSetup(false)}>
                  Return to current session
                </button>
              )}
            </div>
          </section>
        )}
        {session && !showSetup && (
          <>
            <section
              className="sim-control-bar live-sticky-controls"
              aria-label="SC-MatchPPO playback"
            >
              <div className="sim-clock">
                <strong>
                  Hour {session.hour}
                  <span> / 96</span>
                </strong>
                <span>
                  {session.status === "REVIEW"
                    ? "Awaiting review"
                    : session.status === "COMPLETE"
                      ? "Complete"
                      : sim.playing
                        ? "Running"
                        : "Paused"}
                </span>
              </div>
              <div className="sim-control-actions">
                <span>
                  {session.stepSeconds} seconds / step ·{" "}
                  {session.reviewMode.toLowerCase()} review
                </span>
                <label className="sim-auto">
                  <input
                    type="checkbox"
                    checked={sim.pauseOnIncident}
                    onChange={(e) => sim.setPauseOnIncident(e.target.checked)}
                  />
                  Pause on new incident / signal loss
                </label>
                <label className="sim-field sc-speed">
                  Playback speed
                  <select
                    aria-label="Playback speed"
                    value={sim.speed}
                    onChange={(e) => sim.setSpeed(Number(e.target.value))}
                  >
                    <option value={1000}>1×</option>
                    <option value={500}>2×</option>
                    <option value={200}>5×</option>
                  </select>
                </label>
                <button
                  className="sim-button"
                  disabled={disabled || session.status !== "RUNNING"}
                  onClick={() => {
                    sim.setRunning(false);
                    void sim.command({ command: "advance" });
                  }}
                >
                  <SkipForward size={14} />
                  Step
                </button>
                <button
                  className="research-primary"
                  disabled={
                    !sim.playing && (disabled || session.status !== "RUNNING")
                  }
                  onClick={() => sim.setRunning(!sim.playing)}
                >
                  {sim.playing ? <Pause size={14} /> : <Play size={14} />}{" "}
                  {sim.playing ? "Pause" : "Run"}
                </button>
                <button
                  className="sim-button"
                  disabled={sim.busy}
                  onClick={sim.refresh}
                >
                  <RotateCcw size={14} />
                  Refresh
                </button>
              </div>
            </section>
            <nav className="sim-view-tabs" aria-label="SC-MatchPPO views">
              {(Object.keys(scRoutes) as SCView[]).map((v) => (
                <a
                  key={v}
                  href={`${scRoutes[v]}?${typeof window === "undefined" ? "" : new URLSearchParams(window.location.search)}`}
                  aria-current={currentView === v ? "page" : undefined}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey) return;
                    e.preventDefault();
                    navigate(v);
                  }}
                >
                  {scLabels[v]}
                </a>
              ))}
            </nav>
            <div className="sim-context">
              <span>
                {session.preset} · seed {session.seed} · revision{" "}
                {session.revision}
              </span>
              <span>
                {activeJobCount} active jobs ·{" "}
                {session.observation.remainingShiftHours} h remaining in shift ·{" "}
                {
                  session.observation.machines.filter(
                    (m) => m.sensorStatus === "AVAILABLE",
                  ).length
                }{" "}
                / 24 machines reporting sensors
              </span>
            </div>
            {session.pendingProposal && (
              <div className="sim-alert">
                <div>
                  <strong>
                    Assignment proposal at hour {session.pendingProposal.hour}
                  </strong>
                  <p>
                    {session.pendingProposal.assignments.length
                      ? session.pendingProposal.assignments
                          .map(
                            (a) =>
                              `${a.technicianId} → ${a.machineId} (${a.kind}, ${a.durationHours} h)`,
                          )
                          .join("; ")
                      : "WAIT · current jobs continue"}
                  </p>
                </div>
                <button
                  className="research-primary"
                  disabled={sim.busy}
                  onClick={() => {
                    sim.setRunning(false);
                    setReview(true);
                  }}
                >
                  Review assignments
                </button>
              </div>
            )}
            {currentView === "compare" || currentView === "what-if" ? (
              <SCAnalysisView
                key={`${session.sessionId}:${currentView}`}
                session={session}
                kind={currentView === "compare" ? "COMPARE" : "WHAT_IF"}
                analysis={
                  sim.analysis[
                    currentView === "compare" ? "COMPARE" : "WHAT_IF"
                  ]
                }
                busy={sim.busy}
                disabled={disabled}
                onRun={(hours) =>
                  void sim.analyze("COMPARE", {
                    expectedRevision: session.revision,
                    hours,
                  })
                }
                onApply={(pairs) => {
                  if (session.pendingProposal) {
                    writePairs(session.pendingProposal, pairs);
                    setReview(true);
                  }
                }}
              />
            ) : (
              <>
                {(currentView === "dashboard" ||
                  currentView === "dispatch") && (
                  <SCMetricsPanel
                    metrics={session.observation.metrics}
                    startHour={0}
                    endHour={session.observation.metrics.hours}
                  />
                )}
                {currentView !== "activity" && (
                  <SCWorkforce session={session} />
                )}
                {(currentView === "factory" ||
                  currentView === "dispatch" ||
                  currentView === "dashboard") && (
                  <SCFactory
                    session={session}
                    mode={selected.mode}
                    lineId={lineId}
                    machineId={selected.machine}
                    playing={sim.playing}
                    onMachine={inspect}
                    onLine={(id) => query("line", id)}
                    onMode={(mode) => query("mode", mode)}
                  />
                )}
                {currentView === "decisions" && !session.pendingProposal && (
                  <section className="sim-panel" role="status">
                    <h2>No pending proposal</h2>
                    <p>
                      {session.status === "COMPLETE"
                        ? "This episode is complete."
                        : "Use Step or Run to request the next server proposal."}
                    </p>
                  </section>
                )}
                <SCActivity
                  events={events.data}
                  loading={events.loading}
                  error={events.error}
                  retry={events.retry}
                  onMachine={inspect}
                  type={selected.eventType}
                  onType={(type) => query("eventType", type)}
                />
              </>
            )}
            {review && session.pendingProposal ? (
              <ReviewDialog
                labelledBy={title}
                busy={sim.busy}
                onClose={() => setReview(false)}
              >
                <div className="sc-dialog">
                  <header>
                    <h2 id={title}>Review assignments</h2>
                    <button
                      className="sim-button"
                      disabled={sim.busy}
                      onClick={() => setReview(false)}
                    >
                      Close review
                    </button>
                  </header>
                  <SCAssignmentEditor
                    key={`${sim.actor?.id}:${session.sessionId}:${session.pendingProposal.proposalId}`}
                    session={session}
                    actor={sim.actor?.id ?? ""}
                    disabled={disabled}
                    error={sim.error}
                    stale={sim.stale}
                    onAcknowledge={sim.acknowledgeStale}
                    onSubmit={submit}
                    onPreview={preview}
                  />
                </div>
              </ReviewDialog>
            ) : (
              selected.machine && (
                <SCMachineDrawer
                  key={`${sim.actor?.id}:${session.sessionId}:${selected.machine}`}
                  session={session}
                  actor={sim.actor?.id ?? ""}
                  machineId={selected.machine}
                  incidentId={selected.incident}
                  jobId={selected.job}
                  events={events.data}
                  onClose={() => {
                    query("machine", undefined);
                    query("incident", undefined);
                    query("job", undefined);
                  }}
                  onReview={() => setReview(true)}
                />
              )
            )}
            <details className="sim-provenance">
              <summary>Session and release provenance</summary>
              <p>Session {session.sessionId}</p>
              <p>Release {session.releaseId}</p>
              <p>
                Created {session.createdAt} · updated {session.updatedAt}
              </p>
              <p>
                Simulation cost units. Authoritative metrics and assignments
                come from AIMS.
              </p>
            </details>
          </>
        )}
        <footer className="sim-footer">
          <Link href="/overview">Open JCST workspace</Link> ·{" "}
          <Link href="/legacy/overview">Legacy sample workspace</Link>
        </footer>
      </main>
    </AppShell>
  );
}
