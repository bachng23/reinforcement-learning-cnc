import type { SCSession, SCEvent, SCProposal, SCPair } from "./types";
export type SCView =
  | "dispatch"
  | "factory"
  | "dashboard"
  | "decisions"
  | "activity"
  | "compare"
  | "what-if";
export const scRoutes: Record<SCView, string> = {
  dispatch: "/dispatch-simulator",
  factory: "/sc-matchppo/factory",
  dashboard: "/sc-matchppo/dashboard",
  decisions: "/sc-matchppo/decisions",
  activity: "/sc-matchppo/activity",
  compare: "/sc-matchppo/compare",
  "what-if": "/sc-matchppo/what-if",
};
export const scLabels: Record<SCView, string> = {
  dispatch: "Dispatch Simulator",
  factory: "Factory Simulation",
  dashboard: "Dashboard",
  decisions: "Decision Center",
  activity: "Activity",
  compare: "Compare controllers",
  "what-if": "What-if",
};
export const machineLabels = {
  OPERATING: "Operating",
  FAILED: "Failed",
  IN_SERVICE: "In service",
};
export const sensorLabels = {
  AVAILABLE: "Sensor reporting",
  NOT_INSTRUMENTED: "Not instrumented",
  DROPOUT: "Signal lost",
};
export const eventLabels: Record<SCEvent["type"], string> = {
  PM_STARTED: "PM started",
  PM_COMPLETED: "PM completed",
  CM_STARTED: "CM started",
  CM_COMPLETED: "CM completed",
  MACHINE_FAILED: "Machine failed",
  SENSOR_LOST: "Sensor signal lost",
  LINE_STOPPED: "Line stopped",
  LINE_RESUMED: "Line resumed",
};
export const number = (value: number | null | undefined, digits = 0) =>
  value === null || value === undefined
    ? "Not provided"
    : value.toLocaleString("en-GB", { maximumFractionDigits: digits });
export const percentage = (value: number | null) =>
  value === null ? "Not provided" : `${number(value * 100, 1)}%`;
export const hour = (s: Pick<SCSession, "stepSeconds">, h: number) =>
  `${number((h * s.stepSeconds) / 3600, 2)} h`;
export function groupedMachines(s: SCSession) {
  return s.observation.lines.map((line) => ({
    ...line,
    machines: s.observation.machines
      .filter((m) => m.lineId === line.id)
      .sort((a, b) => a.position - b.position),
  }));
}
export function pairErrors(pairs: SCPair[], proposal: SCProposal) {
  const errors: string[] = [];
  if (new Set(pairs.map((p) => p.technicianId)).size !== pairs.length)
    errors.push("Each technician can receive only one new assignment.");
  if (new Set(pairs.map((p) => p.machineId)).size !== pairs.length)
    errors.push("Each machine can receive only one new technician.");
  if (
    pairs.some(
      (p) =>
        !proposal.options.some(
          (o) =>
            o.technicianId === p.technicianId &&
            o.machineId === p.machineId &&
            o.allowed,
        ),
    )
  )
    errors.push("Select only pairs marked eligible by the server.");
  return errors;
}
export function samePairs(a: SCPair[], b: SCPair[]) {
  const key = (rows: SCPair[]) =>
    rows
      .map((p) => `${p.technicianId}:${p.machineId}`)
      .sort()
      .join(",");
  return key(a) === key(b);
}
export function queryPairs(proposal: SCProposal) {
  const recommended = proposal.assignments.map(
    ({ technicianId, machineId }) => ({ technicianId, machineId }),
  );
  if (typeof window === "undefined") return recommended;
  const q = new URLSearchParams(window.location.search);
  if (q.get("draftProposal") !== proposal.proposalId) return recommended;
  return q.getAll("assignment").flatMap((pair) => {
    const [technicianId, machineId] = pair.split(":");
    return technicianId && machineId ? [{ technicianId, machineId }] : [];
  });
}
export function writePairs(proposal: SCProposal, pairs: SCPair[]) {
  const url = new URL(window.location.href);
  url.searchParams.set("draftProposal", proposal.proposalId);
  url.searchParams.delete("assignment");
  pairs.forEach((p) =>
    url.searchParams.append("assignment", `${p.technicianId}:${p.machineId}`),
  );
  window.history.replaceState(null, "", url);
}
