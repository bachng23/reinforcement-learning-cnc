/* Generated from backend/research-openapi.yaml. Do not edit. */

/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoCommandRequest".
 */
export type DemoCommandRequest =
  | {
      revision: number;
      command: "configure";
      primary: "S" | "A" | "F" | "risk" | "corrective" | "threshold5" | "wait";
      baseline: "S" | "A" | "F" | "risk" | "corrective" | "threshold5" | "wait";
      continuous: true;
    }
  | {
      revision: number;
      command: "advance";
      autoApprove?: boolean;
    }
  | {
      revision: number;
      command: "autoplay";
      stopAt: "incident" | "review" | "dispatch" | "repair" | "complete";
      maxTicks?: number;
    }
  | {
      revision: number;
      command: "approve";
      reason: string;
    }
  | {
      revision: number;
      command: "override";
      reason: string;
      /**
       * @maxItems 3
       */
      action: [number, number, number, ...number[]][];
    };

export interface DemoReadCatalog {
  [k: string]: unknown;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "MachineHealthComponent".
 */
export interface MachineHealthComponent {
  componentIndex: number;
  ageTicks: number;
  /**
   * Component condition
   */
  failed: boolean;
  failureRisk: number | null;
  riskUnavailableReason: null | "BREAKDOWN" | "IN_SERVICE";
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "MachineHealthSample".
 */
export interface MachineHealthSample {
  tick: number;
  sampleKind: "INTERVAL" | "CURRENT";
  machineStatus: "WORKING" | "BREAKDOWN" | "IN_SERVICE";
  componentIndex: number;
  ageTicks: number;
  failed: boolean;
  failureRisk: number | null;
  riskUnavailableReason: null | "BREAKDOWN" | "IN_SERVICE";
}
/**
 * Sorted by tick,recordTick,eventIndex. eventId = je1_ + base64url(UTF-8 compact JSON [sessionId,"primary",recordTick,eventIndex]), without padding. Shared Backend 2 physical event identity. eventIndex is ordinal in the full original events array including occupancy. Never derive identity from retained array position or revision. failure/completion tick is recordTick+1; start tick is recordTick. Only failure/start/completion for this machine.
 *
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "MachineHealthEvent".
 */
export interface MachineHealthEvent {
  eventId: string;
  type: "failure" | "start" | "completion";
  tick: number;
  recordTick: number;
  eventIndex: number;
  machineIndex: number;
  componentIndex: number;
  technicianIndex: number | null;
  kind: null | "PM" | "CM";
}
/**
 * A zero-time controlled incident, not a natural simulator transition. Uses the incident UUID shared with GET incidents/work orders. recordTick is its boundary tick; eventIndex=-1 explicitly denotes no ordinal in a transition record.
 *
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "ControlledMachineHealthEvent".
 */
export interface ControlledMachineHealthEvent {
  eventId: string;
  type: "failure";
  tick: number;
  recordTick: number;
  eventIndex: -1;
  machineIndex: number;
  componentIndex: number;
  technicianIndex: null;
  kind: null;
  provenance: "CONTROLLED_INCIDENT";
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "MachineHealth".
 */
export interface MachineHealth {
  sessionId: string;
  revision: number;
  tick: number;
  /**
   * Legacy default 900
   */
  stepSeconds: number;
  lane: "primary";
  source: "JCST_SIMULATION";
  machineIndex: number;
  machineStatus: "WORKING" | "BREAKDOWN" | "IN_SERVICE";
  /**
   * @minItems 1
   */
  components: [MachineHealthComponent, ...MachineHealthComponent[]];
  history: {
    /**
     * First selected interval tick or current tick if empty
     */
    fromTick: number;
    /**
     * Current tick; interval window is half-open
     */
    toTick: number;
    /**
     * Earliest retained interval
     */
    availableFromTick: number | null;
    limit: number;
    returnedIntervals: number;
    /**
     * Any elapsed intervals omitted by retention
     */
    truncated: boolean;
    /**
     * Missing half-open intervals inside the returned window; render breaks, never interpolate
     */
    gaps: {
      fromTick: number;
      toTick: number;
    }[];
    samples: MachineHealthSample[];
    events: (MachineHealthEvent | ControlledMachineHealthEvent)[];
  };
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoWorkOrders".
 */
export interface DemoWorkOrders {
  contractVersion: "jcst-work-orders/v1";
  sessionId: string;
  revision: number;
  tick: number;
  stepSeconds: number;
  lane: "primary";
  source: "JCST_SIMULATION";
  historyCoverage: "COMPLETE" | "PARTIAL";
  total: number;
  items: DemoWorkOrder[];
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoWorkOrder".
 */
export interface DemoWorkOrder {
  workOrderId: string;
  machineIndex: number;
  componentIndex: number;
  technicianIndex: number;
  kind: "PM" | "CM";
  status: "IN_PROGRESS" | "COMPLETED";
  startedTick: number;
  completedTick: number | null;
  plannedDurationTicks: number;
  remainingTicks: number | null;
  waitTicks: number | null;
  /**
   * Shared machine-health identity: je1_ plus unpadded base64url of compact UTF-8 JSON [sessionId,"primary",recordTick,eventOrdinal]. Ordinal includes occupancy events.
   */
  startEventId: string;
  completionEventId: string | null;
  failureEventId: string | null;
  decisionTick: number | null;
  assignmentSource: "AUTOMATIC" | "MANUAL_APPROVAL" | "OVERRIDE" | "UNKNOWN";
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoBatch".
 */
export interface DemoBatch {
  batchId: string;
  productName: string;
  quantity: number | null;
  dueAt: string | null;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoMachineProfile".
 */
export interface DemoMachineProfile {
  machineId: "M1" | "M2" | "M3";
  simulatorMachineIndex: number;
  name: string;
  type: string;
  operation: string;
  operationOrder: number;
  lineId: string;
  location: {
    zone: string;
    bay: string;
    x: number;
    y: number;
  };
  assignedBatch: DemoBatch;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoContext".
 */
export interface DemoContext {
  contextVersion: string;
  contextOrigin: "ILLUSTRATIVE_DEMO";
  factory: {
    factoryId: string;
    name: string;
  };
  layout: {
    coordinateUnit: "SCHEMATIC_GRID";
    columns: number;
    rows: number;
  };
  lines: {
    lineId: string;
    name: string;
    /**
     * @maxItems 3
     */
    machineIds: ("M1" | "M2" | "M3")[];
  }[];
  /**
   * @maxItems 3
   */
  machines: DemoMachineProfile[];
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoMachineState".
 */
export interface DemoMachineState {
  machineId: "M1" | "M2" | "M3";
  simulatorMachineIndex: number;
  machineState: "WORKING" | "BREAKDOWN" | "IN_SERVICE";
  /**
   * @maxItems 2
   */
  components: {
    componentId: "C1" | "C2";
    ageTicks: number;
    failed: boolean;
  }[];
  /**
   * @maxItems 3
   */
  currentJobs: {
    technicianId: string;
    componentId: "C1" | "C2";
    kind: "PM" | "CM";
    remainingTicks: number;
  }[];
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoPhysicalEvidence".
 */
export interface DemoPhysicalEvidence {
  /**
   * Absolute tick of the physical interval.
   */
  recordIndex: number;
  eventIndex: number;
  tick: number;
  type: "failure" | "start" | "completion";
  machineId: "M1" | "M2" | "M3";
  componentId: "C1" | "C2";
  technicianId: string | null;
  kind: ("PM" | "CM") | null;
  durationTicks: number | null;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoDecisionEvidence".
 */
export interface DemoDecisionEvidence {
  decisionIndex: number;
  tick: number;
  actor: string;
  reason: string;
  /**
   * @maxItems 3
   */
  action: number[][];
  override: boolean;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoIncident".
 */
export interface DemoIncident {
  incidentId: string;
  machineId: "M1" | "M2" | "M3";
  simulatorMachineIndex: number;
  componentId: "C1" | "C2";
  simulatorComponentIndex: number;
  status: "OPEN" | "IN_SERVICE" | "RESOLVED";
  openedAtTick: number;
  serviceStartedAtTick: number | null;
  resolvedAtTick: number | null;
  failure: DemoPhysicalEvidence;
  /**
   * @maxItems 3
   */
  timeline: DemoPhysicalEvidence[];
  /**
   * @maxItems 1
   */
  decisions: DemoDecisionEvidence[];
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoServiceHistory".
 */
export interface DemoServiceHistory {
  serviceId: string;
  machineId: "M1" | "M2" | "M3";
  componentId: "C1" | "C2";
  technicianId: string;
  kind: "PM" | "CM";
  startedAtTick: number;
  completedAtTick: number | null;
  durationTicks: number;
  start: DemoPhysicalEvidence;
  completion: DemoPhysicalEvidence | null;
  decision: DemoDecisionEvidence | null;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoFactoryRead".
 */
export interface DemoFactoryRead {
  sessionId: string;
  revision: number;
  tick: number;
  lane: "primary";
  contextStatus: "AVAILABLE" | "MISSING_LEGACY";
  contextVersion: string | null;
  contextOrigin: "ILLUSTRATIVE_DEMO" | null;
  context: DemoContext | null;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoMachineRead".
 */
export interface DemoMachineRead {
  sessionId: string;
  revision: number;
  tick: number;
  lane: "primary";
  contextStatus: "AVAILABLE" | "MISSING_LEGACY";
  contextVersion: string | null;
  contextOrigin: "ILLUSTRATIVE_DEMO" | null;
  context: DemoContext | null;
  profile: DemoMachineProfile | null;
  assignedBatch: DemoBatch | null;
  machineId: "M1" | "M2" | "M3";
  simulatorMachineIndex: number;
  machineState: "WORKING" | "BREAKDOWN" | "IN_SERVICE";
  /**
   * @maxItems 2
   */
  components: {
    componentId: "C1" | "C2";
    ageTicks: number;
    failed: boolean;
  }[];
  /**
   * @maxItems 3
   */
  currentJobs: {
    technicianId: string;
    componentId: "C1" | "C2";
    kind: "PM" | "CM";
    remainingTicks: number;
  }[];
  /**
   * @maxItems 768
   */
  maintenanceHistory: DemoServiceHistory[];
  /**
   * @maxItems 512
   */
  incidentIds: string[];
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoIncidentListRead".
 */
export interface DemoIncidentListRead {
  sessionId: string;
  revision: number;
  tick: number;
  lane: "primary";
  contextStatus: "AVAILABLE" | "MISSING_LEGACY";
  contextVersion: string | null;
  contextOrigin: "ILLUSTRATIVE_DEMO" | null;
  context: DemoContext | null;
  /**
   * @maxItems 1536
   */
  items: DemoIncident[];
  limit: 384 | 1536;
  truncated: boolean;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoIncidentRead".
 */
export interface DemoIncidentRead {
  sessionId: string;
  revision: number;
  tick: number;
  lane: "primary";
  contextStatus: "AVAILABLE" | "MISSING_LEGACY";
  contextVersion: string | null;
  contextOrigin: "ILLUSTRATIVE_DEMO" | null;
  context: DemoContext | null;
  incident: DemoIncident;
  machine: DemoMachineState;
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoObservationRead".
 */
export interface DemoObservationRead {
  sessionId: string;
  revision: number;
  tick: number;
  lane: "primary";
  contextStatus: "AVAILABLE" | "MISSING_LEGACY";
  contextVersion: string | null;
  contextOrigin: "ILLUSTRATIVE_DEMO" | null;
  context: DemoContext | null;
  status: "RUNNING" | "REVIEW" | "COMPLETE";
  /**
   * @maxItems 3
   */
  machines: DemoMachineState[];
  /**
   * @maxItems 1536
   */
  incidents: DemoIncident[];
  /**
   * @maxItems 768
   */
  maintenanceHistory: DemoServiceHistory[];
}
/**
 * This interface was referenced by `DemoReadCatalog`'s JSON-Schema
 * via the `definition` "DemoCreateRequest".
 */
export interface DemoCreateRequest {
  case?: "base" | "generalist";
  seed?: string;
  mode?: "incident" | "policy";
  continuous?: boolean;
  primary?: "S" | "A" | "F" | "risk" | "corrective" | "threshold5" | "wait";
  baseline?: "S" | "A" | "F" | "risk" | "corrective" | "threshold5" | "wait";
}
