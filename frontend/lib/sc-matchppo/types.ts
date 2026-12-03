export type {
  Session as SCSession,
  Observation as SCObservation,
  Proposal as SCProposal,
  Capabilities as SCCapabilities,
  CreateSession as SCCreate,
  Command as SCCommand,
  Compare as SCCompare,
  WhatIf as SCWhatIf,
  Analysis as SCAnalysis,
  Event as SCEvent,
  EventPage as SCEventPage,
  MachineHistory as SCMachineHistory,
  Metrics as SCMetrics,
} from "@/types/generated/sc-matchppo";
import type {
  Session as SCSession,
  Proposal as SCProposal,
  Command as SCCommand,
} from "@/types/generated/sc-matchppo";
export type SCMachine = SCSession["observation"]["machines"][number];
export type SCPair = Pick<
  SCProposal["assignments"][number],
  "technicianId" | "machineId"
>;
export type SCCommandInput = SCCommand extends infer T
  ? T extends { expectedRevision: number }
    ? Omit<T, "expectedRevision">
    : never
  : never;
