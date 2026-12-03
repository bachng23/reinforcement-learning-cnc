import { authFetch, endpoint } from "@/lib/auth";
import type {
  SCAnalysis,
  SCCapabilities,
  SCCommand,
  SCCompare,
  SCCreate,
  SCEventPage,
  SCMachineHistory,
  SCMetrics,
  SCSession,
  SCWhatIf,
} from "./types";

export class SCApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly violations: Record<string, number> = {},
    readonly requestId?: string,
  ) {
    super(scErrorText(code, status));
    this.name = "SCApiError";
  }
}
export function scErrorText(code: string, status = 0) {
  if (status === 401 || code === "AUTH_REQUIRED")
    return "Sign in to read or control this simulation.";
  if (code === "SC_MATCHPPO_RECOVERY_UNAVAILABLE")
    return "Enable session storage before sending a command so its original request can be recovered after reload.";
  if (status === 403)
    return "Your role or session scope does not allow this action.";
  if (
    code === "SC_MATCHPPO_STALE" ||
    code === "PROPOSAL_MISMATCH" ||
    code === "SC_MATCHPPO_NOT_REVIEWING"
  )
    return "The revision or proposal changed. Load the current session and review it before submitting again.";
  if (code === "SC_MATCHPPO_KEY_CONFLICT")
    return "This request key belongs to another action. Recover the original request or review a new action.";
  if (code === "SC_MATCHPPO_REVIEW_REQUIRED")
    return "Review the current assignment proposal before advancing.";
  if (code === "SIMULATION_COMPLETE")
    return "This simulation is complete. Its history remains available.";
  if (code === "INVALID_ASSIGNMENTS" || status === 422)
    return "The server rejected this assignment. Review the reported constraints and adjust the matching.";
  if (status === 404)
    return "This session or SC-MatchPPO API is not available in your scope. Existing JCST links remain available.";
  if (code === "SC_MATCHPPO_CONTEXT_MISMATCH")
    return "The response does not match the selected session, revision or hour. Reload to synchronize.";
  if (status === 503)
    return "SC-MatchPPO is waiting for its runtime or pinned release. No change has been confirmed.";
  if (status === 504)
    return "The runtime timed out. Retry the same request to recover its outcome.";
  if (status === 502)
    return "The runtime returned an invalid response. No usable result is available.";
  if (status === 400)
    return "Review the request fields or reload the history cursor.";
  return "The response was not received. Retry the unchanged request to recover its outcome.";
}
export const contextError = () =>
  new SCApiError(502, "SC_MATCHPPO_CONTEXT_MISMATCH");
async function request<T>(
  path: string,
  signal: AbortSignal,
  body?: unknown,
  key?: string,
): Promise<T> {
  let response: Response;
  try {
    response = await authFetch(
      endpoint(`/api/v1/research/sc-matchppo${path}`),
      {
        method: body === undefined ? "GET" : "POST",
        signal,
        cache: "no-store",
        headers: {
          Accept: "application/json",
          ...(body === undefined
            ? {}
            : { "Content-Type": "application/json", "Idempotency-Key": key! }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
  } catch (error) {
    if ((error as Error).name === "AuthRedirectError")
      throw new SCApiError(401, "AUTH_REQUIRED");
    throw error;
  }
  const payload = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
    requestId?: string;
    error?: {
      code?: string;
      details?: { violations?: Record<string, unknown> };
    };
  } | null;
  if (!response.ok || payload?.success !== true) {
    const violations = Object.fromEntries(
      Object.entries(payload?.error?.details?.violations ?? {}).filter(
        ([code, count]) =>
          /^[a-z_]{1,64}$/.test(code) &&
          typeof count === "number" &&
          Number.isInteger(count) &&
          count >= 0,
      ),
    ) as Record<string, number>;
    throw new SCApiError(
      response.status,
      payload?.error?.code ?? "SC_MATCHPPO_INVALID_RESPONSE",
      violations,
      payload?.requestId,
    );
  }
  if (!payload.data || typeof payload.data !== "object") throw contextError();
  return payload.data;
}
const finite = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);
function validateMetrics(m: SCMetrics, hours: number) {
  if (
    !m ||
    m.hours !== hours ||
    ![
      "pmStarts",
      "cmStarts",
      "lineShutdownHours",
      "machineDowntimeHours",
    ].every(
      (k) =>
        finite(m[k as keyof SCMetrics]) && Number(m[k as keyof SCMetrics]) >= 0,
    ) ||
    !(
      m.availability === null ||
      (finite(m.availability) && m.availability >= 0 && m.availability <= 1)
    ) ||
    !m.costs ||
    !(
      ["pm", "cm", "machineDowntime", "lineShutdown", "setup", "total"] as const
    ).every((k) => finite(m.costs[k]) && m.costs[k] >= 0)
  )
    throw contextError();
}
export function validateSession(s: SCSession, id?: string) {
  if (
    !s ||
    !s.sessionId ||
    (id && s.sessionId !== id) ||
    !Number.isInteger(s.revision) ||
    s.revision < 0 ||
    !Number.isInteger(s.hour) ||
    s.hour < 0 ||
    s.hour > 96 ||
    s.stepSeconds !== 3600 ||
    !["RUNNING", "REVIEW", "COMPLETE"].includes(s.status) ||
    !["stable-50", "dropout-50"].includes(s.preset) ||
    !["MANUAL", "AUTO"].includes(s.reviewMode) ||
    !s.releaseId ||
    s.costUnit !== "SIMULATION_COST_UNITS"
  )
    throw contextError();
  const o = s.observation;
  if (
    !o ||
    o.hour !== s.hour ||
    o.stepSeconds !== s.stepSeconds ||
    o.complete !== (s.hour === 96) ||
    (s.status === "COMPLETE") !== o.complete ||
    !Array.isArray(o.machines) ||
    o.machines.length !== 24 ||
    !Array.isArray(o.lines) ||
    o.lines.length !== 4 ||
    !Array.isArray(o.technicians) ||
    o.technicians.length !== 3 ||
    !Array.isArray(o.activeJobs) ||
    new Set(o.machines.map((m) => m.id)).size !== 24 ||
    new Set(o.lines.map((l) => l.id)).size !== 4 ||
    new Set(o.technicians.map((t) => t.id)).size !== 3
  )
    throw contextError();
  for (const line of o.lines) {
    const machines = o.machines.filter((m) => m.lineId === line.id);
    if (
      machines.length !== 6 ||
      new Set(machines.map((m) => m.position)).size !== 6 ||
      machines.some(
        (m) =>
          m.position < 1 || m.position > 6 || !Number.isInteger(m.position),
      )
    )
      throw contextError();
  }
  if (
    o.machines.some(
      (m) =>
        !["OPERATING", "FAILED", "IN_SERVICE"].includes(m.status) ||
        !["AVAILABLE", "NOT_INSTRUMENTED", "DROPOUT"].includes(
          m.sensorStatus,
        ) ||
        (m.sensorStatus === "AVAILABLE"
          ? !Array.isArray(m.sensor) ||
            m.sensor.length !== 2 ||
            !m.sensor.every(finite)
          : m.sensor !== null),
    )
  )
    throw contextError();
  validateMetrics(o.metrics, s.hour);
  if (
    s.status === "REVIEW"
      ? !s.pendingProposal ||
        s.pendingProposal.hour !== s.hour ||
        s.pendingProposal.releaseId !== s.releaseId ||
        !/^scp1_/.test(s.pendingProposal.proposalId)
      : s.pendingProposal !== null
  )
    throw contextError();
  return s;
}
const sid = (id: string) => `/sessions/${encodeURIComponent(id)}`;
export const scApi = {
  async capabilities(signal: AbortSignal) {
    const c = await request<SCCapabilities>("/capabilities", signal);
    if (
      c.name !== "SC-MatchPPO" ||
      typeof c.available !== "boolean" ||
      c.stepSeconds !== 3600 ||
      !Array.isArray(c.presets) ||
      (c.available && !c.releaseId) ||
      c.presets.some((p) => !["stable-50", "dropout-50"].includes(p.id))
    )
      throw contextError();
    return c;
  },
  async read(id: string, signal: AbortSignal) {
    return validateSession(await request<SCSession>(sid(id), signal), id);
  },
  async create(body: SCCreate, key: string, signal: AbortSignal) {
    const s = validateSession(
      await request<SCSession>("/sessions", signal, body, key),
    );
    if (
      s.preset !== body.preset ||
      s.seed !== body.seed ||
      s.reviewMode !== body.reviewMode ||
      s.hour !== 0
    )
      throw contextError();
    return s;
  },
  async command(id: string, body: SCCommand, key: string, signal: AbortSignal) {
    const s = validateSession(
      await request<SCSession>(`${sid(id)}/commands`, signal, body, key),
      id,
    );
    if (s.revision !== body.expectedRevision + 1) throw contextError();
    return s;
  },
  async events(
    s: SCSession,
    cursor: string | null,
    signal: AbortSignal,
    machineId?: string,
  ) {
    const q = new URLSearchParams({ limit: "100" });
    if (cursor) q.set("cursor", cursor);
    if (machineId) q.set("machineId", machineId);
    const p = await request<SCEventPage>(
      `${sid(s.sessionId)}/events?${q}`,
      signal,
    );
    validatePage(p, s);
    if (
      p.items.some(
        (e) => e.hour > s.hour || (machineId && e.machineId !== machineId),
      )
    )
      throw contextError();
    return p;
  },
  async history(
    s: SCSession,
    machineId: string,
    cursor: string | null,
    signal: AbortSignal,
  ) {
    const q = new URLSearchParams({ limit: "97" });
    if (cursor) q.set("cursor", cursor);
    const p = await request<SCMachineHistory>(
      `${sid(s.sessionId)}/machines/${encodeURIComponent(machineId)}/history?${q}`,
      signal,
    );
    validatePage(p, s);
    if (p.items.some((h) => h.machine.id !== machineId || h.hour > s.hour))
      throw contextError();
    return p;
  },
  async analyze(
    s: SCSession,
    kind: "COMPARE" | "WHAT_IF",
    body: SCCompare | SCWhatIf,
    key: string,
    signal: AbortSignal,
  ) {
    const a = await request<SCAnalysis>(
      `${sid(s.sessionId)}/${kind === "COMPARE" ? "comparisons" : "what-if"}`,
      signal,
      body,
      key,
    );
    validateAnalysis(a, s);
    if (
      a.sourceRevision !== body.expectedRevision ||
      a.sourceHour !== s.hour ||
      a.kind !== kind ||
      a.requestedHours !== body.hours
    )
      throw contextError();
    return a;
  },
};
/** Provenance/shape checks only. Metrics and feasibility remain server-owned. */
export function validateAnalysis(a: SCAnalysis, s: SCSession) {
  if (
    !a ||
    !a.analysisId ||
    a.sessionId !== s.sessionId ||
    !Number.isInteger(a.sourceRevision) ||
    a.sourceRevision > s.revision ||
    !Number.isInteger(a.sourceHour) ||
    a.sourceHour > s.hour ||
    !["COMPARE", "WHAT_IF"].includes(a.kind) ||
    a.seed !== s.seed ||
    a.preset !== s.preset ||
    a.releaseId !== s.releaseId ||
    a.costUnit !== s.costUnit ||
    a.startHour !== (a.kind === "COMPARE" ? 0 : a.sourceHour) ||
    !Number.isInteger(a.requestedHours) ||
    a.requestedHours < 1 ||
    a.requestedHours > (a.kind === "COMPARE" ? 96 : 16) ||
    a.endHour !== Math.min(a.startHour + a.requestedHours, 96)
  )
    throw contextError();
  for (const [index, lane] of [a.primary, a.baseline].entries()) {
    if (
      !lane ||
      lane.policy !==
        (index === 1 && a.kind === "COMPARE"
          ? "dynamic-priority"
          : "sc-matchppo") ||
      !Array.isArray(lane.steps) ||
      lane.steps.length !== a.endHour - a.startHour ||
      lane.windowMetrics?.hours !== a.endHour - a.startHour ||
      !lane.windowMetrics.costs
    )
      throw contextError();
    validateMetrics(lane.windowMetrics, a.endHour - a.startHour);
    validateSession({
      ...s,
      hour: a.endHour,
      status: a.endHour === 96 ? "COMPLETE" : "RUNNING",
      pendingProposal: null,
      observation: lane.observation,
    });
    for (const [offset, step] of lane.steps.entries()) {
      if (
        step.hour !== a.startHour + offset ||
        step.metrics?.hours !== 1 ||
        !Array.isArray(step.assignments) ||
        !Array.isArray(step.events) ||
        !step.metrics.costs
      )
        throw contextError();
      validateMetrics(step.metrics, 1);
    }
  }
  return a;
}
function validatePage(p: SCEventPage | SCMachineHistory, s: SCSession) {
  if (
    !p ||
    p.sessionId !== s.sessionId ||
    p.revision !== s.revision ||
    p.hour !== s.hour ||
    p.stepSeconds !== s.stepSeconds ||
    !Array.isArray(p.items) ||
    !(p.nextCursor === null || typeof p.nextCursor === "string")
  )
    throw contextError();
}
export function errorState(e: unknown) {
  return e instanceof SCApiError ? e : new SCApiError(0, "NETWORK_ERROR");
}
