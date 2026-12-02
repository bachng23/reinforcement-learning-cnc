export type SCPreset = 'stable-50' | 'dropout-50';
export type SCStatus = 'RUNNING' | 'REVIEW' | 'COMPLETE';
export type SCPolicy = 'sc-matchppo' | 'dynamic-priority';
export type SCEventType = 'PM_STARTED'|'PM_COMPLETED'|'CM_STARTED'|'CM_COMPLETED'|'MACHINE_FAILED'|'SENSOR_LOST'|'LINE_STOPPED'|'LINE_RESUMED';
export interface SCPair {technicianId: string; machineId: string}
export interface SCAssignment extends SCPair {kind: 'PM'|'CM'; durationHours: number}
export interface SCCosts {pm: number; cm: number; machineDowntime: number; lineShutdown: number; setup: number; total: number}
export interface SCMetrics {hours: number; pmStarts: number; cmStarts: number; lineShutdownHours: number; machineDowntimeHours: number; availability: number|null; costs: SCCosts}
export interface SCMachine {id: string; lineId: string; position: number; ageHours: number; status: 'OPERATING'|'FAILED'|'IN_SERVICE'; sensorStatus: 'AVAILABLE'|'NOT_INSTRUMENTED'|'DROPOUT'; sensor: [number,number]|null; incidentId: string|null}
export interface SCJob extends SCAssignment {id: string; startHour: number; endHour: number; incidentId: string|null}
export interface SCObservation {hour: number; stepSeconds: 3600; complete: boolean; remainingShiftHours: number; machines: SCMachine[]; lines: {id: string; unavailableMachines: number; shutdown: boolean}[]; technicians: {id: string; onDuty: boolean; busyHours: number}[]; activeJobs: SCJob[]; metrics: SCMetrics}
export interface SCProposal {releaseId: string; proposalId: string; hour: number; assignments: SCAssignment[]; options: (SCAssignment & {allowed: boolean; reasons: string[]})[]}
export interface SCSession {sessionId: string; revision: number; status: SCStatus; hour: number; stepSeconds: 3600; preset: SCPreset; seed: number; reviewMode: 'MANUAL'|'AUTO'; releaseId: string; observation: SCObservation; pendingProposal: SCProposal|null; costUnit: 'SIMULATION_COST_UNITS'; createdAt: string; updatedAt: string}
export interface SCEvent {id: string; sequence: number; hour: number; type: SCEventType; lineId: string|null; machineId: string|null; technicianId: string|null; jobId: string|null; incidentId: string|null}
export type SCCommand = {command: 'advance'; expectedRevision: number} | {command: 'approve'; expectedRevision: number; proposalId: string; reason: string} | {command: 'override'; expectedRevision: number; proposalId: string; assignments: SCPair[]; reason: string};
export interface SCPage<T> {sessionId: string; revision: number; hour: number; stepSeconds: 3600; items: T[]; nextCursor: string|null}
export interface SCMachineHistory {hour: number; machine: SCMachine; activeJobs: SCJob[]; eventIds: string[]}
export interface SCAnalysis {analysisId: string; sessionId: string; sourceRevision: number; sourceHour: number; kind: 'COMPARE'|'WHAT_IF'; preset: SCPreset; seed: number; releaseId: string; requestedHours: number; startHour: number; endHour: number; costUnit: 'SIMULATION_COST_UNITS'; primary: SCLane; baseline: SCLane}
export interface SCLane {policy: SCPolicy; steps: {hour: number; assignments: SCAssignment[]; events: Omit<SCEvent,'sequence'>[]; metrics: SCMetrics}[]; windowMetrics: SCMetrics; observation: SCObservation}
export interface SCError {success: false; requestId: string; error: {code: string; message: string; details?: {runtimeCode?: string; violations?: Record<string,number>} | {path: string; code: string; message: string}[]}}
