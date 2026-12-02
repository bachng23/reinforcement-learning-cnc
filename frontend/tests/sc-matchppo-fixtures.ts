import protocol from "./fixtures/sc-matchppo/protocol.json";
import type {
  SCAnalysis,
  SCCapabilities,
  SCEvent,
  SCMachineHistory,
  SCSession,
} from "@/lib/sc-matchppo/types";

// Public producer protocol fixtures, not checkpoint, physical-engine or parity evidence.
export const fixtures = protocol as unknown as {
  capabilities: SCCapabilities;
  running: SCSession;
  review: SCSession;
  repairing: SCSession;
  repaired: SCSession;
  hour47: SCSession;
  hour48: SCSession;
  complete: SCSession;
  compare: SCAnalysis;
  whatIf: SCAnalysis;
};
export const clone = <T>(value: T): T => structuredClone(value);
export function reviewAtZero() {
  const s = clone(fixtures.running);
  s.revision = 1;
  s.status = "REVIEW";
  s.pendingProposal = clone(fixtures.review.pendingProposal!);
  s.pendingProposal.hour = 0;
  s.pendingProposal.assignments = [];
  return s;
}
export function pageContext(s: SCSession) {
  return {
    sessionId: s.sessionId,
    revision: s.revision,
    hour: s.hour,
    stepSeconds: s.stepSeconds,
  };
}
export function event(sequence: number, hour = 1): SCEvent {
  return {
    id: `event-${sequence}`,
    sequence,
    hour,
    type: "MACHINE_FAILED",
    machineId: "M1",
    lineId: "L1",
    technicianId: null,
    jobId: null,
    incidentId: "incident-M1",
  };
}
export function history(s: SCSession, id = "M1"): SCMachineHistory {
  return {
    ...pageContext(s),
    items: [
      {
        hour: s.hour,
        machine: clone(s.observation.machines.find((m) => m.id === id)!),
        activeJobs: s.observation.activeJobs.filter((j) => j.machineId === id),
        eventIds: [],
      },
    ],
    nextCursor: null,
  };
}
export const ok = (data: unknown) =>
  new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
export const failure = (status: number, code: string, details?: unknown) =>
  new Response(
    JSON.stringify({
      success: false,
      requestId: "safe-request-id",
      error: {
        code,
        message: "INTERNAL: secret runtime stack must never render",
        details,
      },
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
