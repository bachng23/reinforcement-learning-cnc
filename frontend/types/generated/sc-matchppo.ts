/* Generated from AIMS SC-MatchPPO OpenAPI 1.0.0 (691f46c). Do not edit. */

/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Command".
 */
export type Command =
  | {
      expectedRevision: number;
      command: "advance";
    }
  | {
      expectedRevision: number;
      command: "approve";
      proposalId: string;
      reason: string;
    }
  | {
      expectedRevision: number;
      command: "override";
      proposalId: string;
      assignments: {
        technicianId: string;
        machineId: string;
      }[];
      reason: string;
    };

export interface SCMatchPPOCatalog {}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Session".
 */
export interface Session {
  sessionId: string;
  revision: number;
  status: "RUNNING" | "REVIEW" | "COMPLETE";
  hour: number;
  stepSeconds: 3600;
  preset: "stable-50" | "dropout-50";
  seed: number;
  reviewMode: "MANUAL" | "AUTO";
  releaseId: string;
  observation: {
    hour: number;
    stepSeconds: 3600;
    complete: boolean;
    remainingShiftHours: number;
    machines: {
      id: string;
      lineId: string;
      position: number;
      ageHours: number;
      status: "OPERATING" | "FAILED" | "IN_SERVICE";
      sensorStatus: "AVAILABLE" | "NOT_INSTRUMENTED" | "DROPOUT";
      sensor: [] | [number] | [number, number] | null;
      incidentId: string | null;
    }[];
    lines: {
      id: string;
      unavailableMachines: number;
      shutdown: boolean;
    }[];
    technicians: {
      id: string;
      onDuty: boolean;
      busyHours: number;
    }[];
    activeJobs: {
      technicianId: string;
      machineId: string;
      kind: "PM" | "CM";
      durationHours: number;
      id: string;
      startHour: number;
      endHour: number;
      incidentId: string | null;
    }[];
    metrics: {
      hours: number;
      pmStarts: number;
      cmStarts: number;
      lineShutdownHours: number;
      machineDowntimeHours: number;
      availability: number | null;
      costs: {
        pm: number;
        cm: number;
        machineDowntime: number;
        lineShutdown: number;
        setup: number;
        total: number;
      };
    };
  };
  pendingProposal: {
    releaseId: string;
    hour: number;
    assignments: {
      technicianId: string;
      machineId: string;
      kind: "PM" | "CM";
      durationHours: number;
    }[];
    options: {
      technicianId: string;
      machineId: string;
      kind: "PM" | "CM";
      durationHours: number;
      allowed: boolean;
      reasons: string[];
    }[];
    proposalId: string;
  } | null;
  costUnit: "SIMULATION_COST_UNITS";
  createdAt: string;
  updatedAt: string;
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Observation".
 */
export interface Observation {
  hour: number;
  stepSeconds: 3600;
  complete: boolean;
  remainingShiftHours: number;
  machines: {
    id: string;
    lineId: string;
    position: number;
    ageHours: number;
    status: "OPERATING" | "FAILED" | "IN_SERVICE";
    sensorStatus: "AVAILABLE" | "NOT_INSTRUMENTED" | "DROPOUT";
    sensor: [] | [number] | [number, number] | null;
    incidentId: string | null;
  }[];
  lines: {
    id: string;
    unavailableMachines: number;
    shutdown: boolean;
  }[];
  technicians: {
    id: string;
    onDuty: boolean;
    busyHours: number;
  }[];
  activeJobs: {
    technicianId: string;
    machineId: string;
    kind: "PM" | "CM";
    durationHours: number;
    id: string;
    startHour: number;
    endHour: number;
    incidentId: string | null;
  }[];
  metrics: {
    hours: number;
    pmStarts: number;
    cmStarts: number;
    lineShutdownHours: number;
    machineDowntimeHours: number;
    availability: number | null;
    costs: {
      pm: number;
      cm: number;
      machineDowntime: number;
      lineShutdown: number;
      setup: number;
      total: number;
    };
  };
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Proposal".
 */
export interface Proposal {
  releaseId: string;
  hour: number;
  assignments: {
    technicianId: string;
    machineId: string;
    kind: "PM" | "CM";
    durationHours: number;
  }[];
  options: {
    technicianId: string;
    machineId: string;
    kind: "PM" | "CM";
    durationHours: number;
    allowed: boolean;
    reasons: string[];
  }[];
  proposalId: string;
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Metrics".
 */
export interface Metrics {
  hours: number;
  pmStarts: number;
  cmStarts: number;
  lineShutdownHours: number;
  machineDowntimeHours: number;
  availability: number | null;
  costs: {
    pm: number;
    cm: number;
    machineDowntime: number;
    lineShutdown: number;
    setup: number;
    total: number;
  };
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Event".
 */
export interface Event {
  id: string;
  hour: number;
  type:
    | "PM_STARTED"
    | "PM_COMPLETED"
    | "CM_STARTED"
    | "CM_COMPLETED"
    | "MACHINE_FAILED"
    | "SENSOR_LOST"
    | "LINE_STOPPED"
    | "LINE_RESUMED";
  lineId: string | null;
  machineId: string | null;
  technicianId: string | null;
  jobId: string | null;
  incidentId: string | null;
  sequence: number;
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "ErrorEnvelope".
 */
export interface ErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details?:
      | {
          runtimeCode?: string;
          violations?: {
            [k: string]: number;
          };
        }
      | {
          path: string;
          code: string;
          message: string;
        }[];
  };
  requestId: string;
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Analysis".
 */
export interface Analysis {
  analysisId: string;
  sessionId: string;
  sourceRevision: number;
  sourceHour: number;
  kind: "COMPARE" | "WHAT_IF";
  preset: "stable-50" | "dropout-50";
  seed: number;
  releaseId: string;
  requestedHours: number;
  startHour: number;
  endHour: number;
  costUnit: "SIMULATION_COST_UNITS";
  primary: {
    policy: "sc-matchppo" | "dynamic-priority";
    steps: {
      hour: number;
      assignments: {
        technicianId: string;
        machineId: string;
        kind: "PM" | "CM";
        durationHours: number;
      }[];
      events: {
        id: string;
        hour: number;
        type:
          | "PM_STARTED"
          | "PM_COMPLETED"
          | "CM_STARTED"
          | "CM_COMPLETED"
          | "MACHINE_FAILED"
          | "SENSOR_LOST"
          | "LINE_STOPPED"
          | "LINE_RESUMED";
        lineId: string | null;
        machineId: string | null;
        technicianId: string | null;
        jobId: string | null;
        incidentId: string | null;
      }[];
      metrics: {
        hours: number;
        pmStarts: number;
        cmStarts: number;
        lineShutdownHours: number;
        machineDowntimeHours: number;
        availability: number | null;
        costs: {
          pm: number;
          cm: number;
          machineDowntime: number;
          lineShutdown: number;
          setup: number;
          total: number;
        };
      };
    }[];
    windowMetrics: {
      hours: number;
      pmStarts: number;
      cmStarts: number;
      lineShutdownHours: number;
      machineDowntimeHours: number;
      availability: number | null;
      costs: {
        pm: number;
        cm: number;
        machineDowntime: number;
        lineShutdown: number;
        setup: number;
        total: number;
      };
    };
    observation: {
      hour: number;
      stepSeconds: 3600;
      complete: boolean;
      remainingShiftHours: number;
      machines: {
        id: string;
        lineId: string;
        position: number;
        ageHours: number;
        status: "OPERATING" | "FAILED" | "IN_SERVICE";
        sensorStatus: "AVAILABLE" | "NOT_INSTRUMENTED" | "DROPOUT";
        sensor: [] | [number] | [number, number] | null;
        incidentId: string | null;
      }[];
      lines: {
        id: string;
        unavailableMachines: number;
        shutdown: boolean;
      }[];
      technicians: {
        id: string;
        onDuty: boolean;
        busyHours: number;
      }[];
      activeJobs: {
        technicianId: string;
        machineId: string;
        kind: "PM" | "CM";
        durationHours: number;
        id: string;
        startHour: number;
        endHour: number;
        incidentId: string | null;
      }[];
      metrics: {
        hours: number;
        pmStarts: number;
        cmStarts: number;
        lineShutdownHours: number;
        machineDowntimeHours: number;
        availability: number | null;
        costs: {
          pm: number;
          cm: number;
          machineDowntime: number;
          lineShutdown: number;
          setup: number;
          total: number;
        };
      };
    };
  };
  baseline: {
    policy: "sc-matchppo" | "dynamic-priority";
    steps: {
      hour: number;
      assignments: {
        technicianId: string;
        machineId: string;
        kind: "PM" | "CM";
        durationHours: number;
      }[];
      events: {
        id: string;
        hour: number;
        type:
          | "PM_STARTED"
          | "PM_COMPLETED"
          | "CM_STARTED"
          | "CM_COMPLETED"
          | "MACHINE_FAILED"
          | "SENSOR_LOST"
          | "LINE_STOPPED"
          | "LINE_RESUMED";
        lineId: string | null;
        machineId: string | null;
        technicianId: string | null;
        jobId: string | null;
        incidentId: string | null;
      }[];
      metrics: {
        hours: number;
        pmStarts: number;
        cmStarts: number;
        lineShutdownHours: number;
        machineDowntimeHours: number;
        availability: number | null;
        costs: {
          pm: number;
          cm: number;
          machineDowntime: number;
          lineShutdown: number;
          setup: number;
          total: number;
        };
      };
    }[];
    windowMetrics: {
      hours: number;
      pmStarts: number;
      cmStarts: number;
      lineShutdownHours: number;
      machineDowntimeHours: number;
      availability: number | null;
      costs: {
        pm: number;
        cm: number;
        machineDowntime: number;
        lineShutdown: number;
        setup: number;
        total: number;
      };
    };
    observation: {
      hour: number;
      stepSeconds: 3600;
      complete: boolean;
      remainingShiftHours: number;
      machines: {
        id: string;
        lineId: string;
        position: number;
        ageHours: number;
        status: "OPERATING" | "FAILED" | "IN_SERVICE";
        sensorStatus: "AVAILABLE" | "NOT_INSTRUMENTED" | "DROPOUT";
        sensor: [] | [number] | [number, number] | null;
        incidentId: string | null;
      }[];
      lines: {
        id: string;
        unavailableMachines: number;
        shutdown: boolean;
      }[];
      technicians: {
        id: string;
        onDuty: boolean;
        busyHours: number;
      }[];
      activeJobs: {
        technicianId: string;
        machineId: string;
        kind: "PM" | "CM";
        durationHours: number;
        id: string;
        startHour: number;
        endHour: number;
        incidentId: string | null;
      }[];
      metrics: {
        hours: number;
        pmStarts: number;
        cmStarts: number;
        lineShutdownHours: number;
        machineDowntimeHours: number;
        availability: number | null;
        costs: {
          pm: number;
          cm: number;
          machineDowntime: number;
          lineShutdown: number;
          setup: number;
          total: number;
        };
      };
    };
  };
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "CreateSession".
 */
export interface CreateSession {
  preset: "stable-50" | "dropout-50";
  seed: number;
  reviewMode: "MANUAL" | "AUTO";
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Compare".
 */
export interface Compare {
  expectedRevision: number;
  hours: number;
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "WhatIf".
 */
export interface WhatIf {
  expectedRevision: number;
  proposalId: string;
  assignments: {
    technicianId: string;
    machineId: string;
  }[];
  hours: number;
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "EventPage".
 */
export interface EventPage {
  sessionId: string;
  revision: number;
  hour: number;
  stepSeconds: 3600;
  items: {
    id: string;
    hour: number;
    type:
      | "PM_STARTED"
      | "PM_COMPLETED"
      | "CM_STARTED"
      | "CM_COMPLETED"
      | "MACHINE_FAILED"
      | "SENSOR_LOST"
      | "LINE_STOPPED"
      | "LINE_RESUMED";
    lineId: string | null;
    machineId: string | null;
    technicianId: string | null;
    jobId: string | null;
    incidentId: string | null;
    sequence: number;
  }[];
  nextCursor: string | null;
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "MachineHistory".
 */
export interface MachineHistory {
  sessionId: string;
  revision: number;
  hour: number;
  stepSeconds: 3600;
  items: {
    hour: number;
    machine: {
      id: string;
      lineId: string;
      position: number;
      ageHours: number;
      status: "OPERATING" | "FAILED" | "IN_SERVICE";
      sensorStatus: "AVAILABLE" | "NOT_INSTRUMENTED" | "DROPOUT";
      sensor: [] | [number] | [number, number] | null;
      incidentId: string | null;
    };
    activeJobs: {
      technicianId: string;
      machineId: string;
      kind: "PM" | "CM";
      durationHours: number;
      id: string;
      startHour: number;
      endHour: number;
      incidentId: string | null;
    }[];
    eventIds: string[];
  }[];
  nextCursor: string | null;
}
/**
 * This interface was referenced by `SCMatchPPOCatalog`'s JSON-Schema
 * via the `definition` "Capabilities".
 */
export interface Capabilities {
  name: "SC-MatchPPO";
  releaseId: string | null;
  stepSeconds: 3600;
  hours: 96;
  policies: ("sc-matchppo" | "dynamic-priority")[];
  presets: {
    id: "stable-50" | "dropout-50";
    initialCoverage: number;
    dropoutHour: number | null;
    dropoutCoverage?: number | null;
  }[];
  available: boolean;
  reason?: {
    code: string;
  };
}
