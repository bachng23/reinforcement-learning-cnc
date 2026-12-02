const { z } = require('zod');
const { ApiError, fromZodError } = require('../lib/api-error');
const { canonical } = require('./artifact-store');
const int = z.number().int().min(0).max(2147483647);
const hour = z.number().int().min(0).max(96);
const money = z.number().finite().nonnegative();
const ref = z.string().regex(/^[a-f0-9]{64}$/);
const machineId = z.string().regex(/^M([1-9]|1[0-9]|2[0-4])$/);
const technicianId = z.string().regex(/^T[1-3]$/);
const lineId = z.string().regex(/^L[1-4]$/);
const releaseId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
const rawId = z.string().regex(/^[A-Za-z0-9._:-]{1,256}$/);
const scenario = z.object({ preset: z.enum(['stable-50', 'dropout-50']), seed: z.number().int().min(0).max(4294967295) });
const costs = z.object({ pm: money, cm: money, machineDowntime: money, lineShutdown: money, setup: money, total: money });
const metrics = z.object({ hours: hour, pmStarts: int, cmStarts: int, lineShutdownHours: int, machineDowntimeHours: int,
  availability: z.number().finite().min(0).max(1).nullable(), costs });
const pair = z.object({ technicianId, machineId }).strict();
const assignment = z.object({ technicianId, machineId, kind: z.enum(['PM', 'CM']), durationHours: z.number().int().min(1).max(4) });
const job = assignment.extend({ id: rawId, startHour: hour, endHour: hour, incidentId: rawId.nullable() });
const machine = z.object({ id: machineId, lineId, position: z.number().int().min(1).max(6), ageHours: int,
  status: z.enum(['OPERATING', 'FAILED', 'IN_SERVICE']), sensorStatus: z.enum(['AVAILABLE', 'NOT_INSTRUMENTED', 'DROPOUT']),
  sensor: z.tuple([z.number().finite(), z.number().finite()]).nullable(), incidentId: rawId.nullable() });
const eventTypes = ['PM_STARTED', 'PM_COMPLETED', 'CM_STARTED', 'CM_COMPLETED', 'MACHINE_FAILED', 'SENSOR_LOST', 'LINE_STOPPED', 'LINE_RESUMED'];
const event = z.object({ id: rawId, hour, type: z.enum(eventTypes), lineId: lineId.nullable(), machineId: machineId.nullable(),
  technicianId: technicianId.nullable(), jobId: rawId.nullable(), incidentId: rawId.nullable() });
const step = z.object({ hour, assignments: z.array(assignment).max(3), events: z.array(event).max(200), metrics });
const observation = z.object({ hour, stepSeconds: z.literal(3600), complete: z.boolean(), remainingShiftHours: z.number().int().min(0).max(4),
  machines: z.array(machine).length(24), lines: z.array(z.object({ id: lineId, unavailableMachines: z.number().int().min(0).max(6), shutdown: z.boolean() })).length(4),
  technicians: z.array(z.object({ id: technicianId, onDuty: z.boolean(), busyHours: z.number().int().min(0).max(4) })).length(3),
  activeJobs: z.array(job).max(3), metrics });
const snapshot = z.object({ releaseId, snapshotRef: ref, scenario, observation, lastHour: step.nullable() });
const proposal = z.object({ releaseId, snapshotRef: ref, proposalId: ref, hour, assignments: z.array(assignment).max(3),
  // Blocked options may exceed the four-hour shift or carry a zero sentinel.
  // Keep their runtime duration visible; only committed assignments are <=4h.
  options: z.array(assignment.extend({ durationHours: int, allowed: z.boolean(), reasons: z.array(z.string().regex(/^[a-z_]{1,64}$/)).max(32) })).length(72) });
const lane = z.object({ policy: z.enum(['sc-matchppo', 'dynamic-priority']), steps: z.array(step).max(96), windowMetrics: metrics, observation });
const comparison = z.object({ releaseId, scenario, startHour: hour, endHour: hour, primary: lane, baseline: lane });
const capabilities = z.object({ name: z.literal('SC-MatchPPO'), releaseId, stepSeconds: z.literal(3600), hours: z.literal(96),
  policies: z.array(z.enum(['sc-matchppo', 'dynamic-priority'])).length(2),
  presets: z.array(z.object({ id: z.enum(['stable-50', 'dropout-50']), initialCoverage: z.number().min(0).max(1), dropoutHour: hour.nullable(), dropoutCoverage: z.number().min(0).max(1).nullable().optional() })).length(2) });
const createRequest = z.object({ preset: z.enum(['stable-50', 'dropout-50']), seed: z.number().int().min(0).max(4294967295).default(991234321),
  reviewMode: z.enum(['MANUAL', 'AUTO']).default('MANUAL') }).strict();
const publicProposalId = z.string().regex(/^scp1_[A-Za-z0-9_-]{1,512}$/);
const common = { expectedRevision: int };
const commandRequest = z.discriminatedUnion('command', [z.object({ ...common, command: z.literal('advance') }).strict(),
  z.object({ ...common, command: z.literal('approve'), proposalId: publicProposalId, reason: z.string().trim().min(1).max(1000) }).strict(),
  z.object({ ...common, command: z.literal('override'), proposalId: publicProposalId, assignments: z.array(pair).max(3), reason: z.string().trim().min(1).max(1000) }).strict()]);
const compareRequest = z.object({ ...common, hours: z.number().int().min(1).max(96).default(96) }).strict();
const whatIfRequest = z.object({ ...common, proposalId: publicProposalId, assignments: z.array(pair).max(3), hours: z.number().int().min(1).max(16).default(8) }).strict();
const decimal = z.string().regex(/^(0|[1-9][0-9]*)$/).transform(Number).pipe(int);
const eventsQuery = z.object({ limit: decimal.pipe(z.number().min(1).max(100)).default(50), cursor: z.string().max(2048).optional(), machineId: machineId.optional(), type: z.enum(eventTypes).optional() }).strict();
const historyQuery = z.object({ limit: decimal.pipe(z.number().min(1).max(97)).default(24), cursor: z.string().max(2048).optional() }).strict();
const parse = (schema, input) => { const r = schema.safeParse(input); if (!r.success) throw fromZodError(r.error); return r.data; };
const invalid = () => new ApiError(502, 'SC_MATCHPPO_INVALID_RESPONSE', 'SC-MatchPPO returned inconsistent public data');
function output(schema, value) { const r = schema.safeParse(value); if (!r.success) throw invalid(); return r.data; }
const equal = (a, b) => canonical(a) === canonical(b);
function validateMetrics(m, hours) {
  const c = m.costs, sum = c.pm + c.cm + c.machineDowntime + c.lineShutdown + c.setup;
  if (m.hours !== hours || Math.abs(sum - c.total) > 1e-6 * Math.max(1, c.total) || (hours === 0 ? m.availability !== null : m.availability === null)
    || m.machineDowntimeHours > 24 * hours || m.lineShutdownHours > 4 * hours) throw invalid();
}
function validateObservation(o, s) {
  if (o.complete !== (o.hour === 96)) throw invalid();
  validateMetrics(o.metrics, o.hour);
  if (new Set(o.machines.map(m => m.id)).size !== 24 || new Set(o.lines.map(l => l.id)).size !== 4 || new Set(o.technicians.map(t => t.id)).size !== 3) throw invalid();
  for (const m of o.machines) {
    const n = Number(m.id.slice(1)) - 1;
    if (m.lineId !== `L${Math.floor(n / 6) + 1}` || m.position !== n % 6 + 1 || (m.sensorStatus === 'AVAILABLE') !== (m.sensor !== null)) throw invalid();
    if ((s.preset === 'stable-50' || o.hour < 48) && m.sensorStatus === 'DROPOUT') throw invalid();
  }
  if (o.machines.filter(m => m.sensorStatus === 'AVAILABLE').length !== (s.preset === 'dropout-50' && o.hour >= 48 ? 4 : 12)) throw invalid();
  if (new Set(o.activeJobs.map(j => j.id)).size !== o.activeJobs.length || new Set(o.activeJobs.map(j => j.technicianId)).size !== o.activeJobs.length
    || new Set(o.activeJobs.map(j => j.machineId)).size !== o.activeJobs.length) throw invalid();
  for (const j of o.activeJobs) if (j.startHour > o.hour || j.endHour <= o.hour || j.endHour - j.startHour !== j.durationHours || o.machines.find(m => m.id === j.machineId).status !== 'IN_SERVICE') throw invalid();
}
function validateSnapshot(raw, expected, targetHour) {
  const s = output(snapshot, raw);
  if (expected && (!equal(s.scenario, { preset: expected.preset, seed: Number(expected.seed) }) || s.releaseId !== expected.releaseId)) throw invalid();
  if (s.observation.hour !== targetHour || (targetHour === 0 ? s.lastHour !== null : s.lastHour?.hour !== targetHour - 1)) throw invalid();
  validateObservation(s.observation, s.scenario);
  if (expected?.observationJson) {
    for (const old of expected.observationJson.machines) {
      const next = s.observation.machines.find(m => m.id === old.id);
      const dropout = s.scenario.preset === 'dropout-50' && targetHour === 48 && old.sensorStatus === 'AVAILABLE';
      if (dropout ? !['AVAILABLE','DROPOUT'].includes(next.sensorStatus) : next.sensorStatus !== old.sensorStatus) throw invalid();
    }
  }
  if (s.lastHour) { validateMetrics(s.lastHour.metrics, 1); for (const e of s.lastHour.events) if (e.hour < targetHour - 1 || e.hour > targetHour) throw invalid(); }
  return s;
}
module.exports = { z, int, hour, ref, machineId, technicianId, lineId, releaseId, scenario, metrics, observation, event, eventTypes, assignment, machine, job, lane, step,
  snapshot, proposal, comparison, capabilities, createRequest, commandRequest, compareRequest, whatIfRequest, eventsQuery, historyQuery,
  parse, output, invalid, equal, validateMetrics, validateObservation, validateSnapshot };
