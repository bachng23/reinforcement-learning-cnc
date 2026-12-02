const fs = require('node:fs');
const path = require('node:path');
const c = require('../src/research/sc-matchppo-contract');
const { z } = c;
const id = z.string().max(1024), nullableId = id.nullable();
const job = c.job.extend({ id, incidentId: nullableId });
const observation = c.observation.extend({ machines: z.array(c.machine.extend({ incidentId: nullableId })).length(24), activeJobs: z.array(job).max(3) });
const event = c.event.extend({ id, jobId: nullableId, incidentId: nullableId });
const proposal = c.proposal.omit({ snapshotRef: true, proposalId: true }).extend({ proposalId: z.string().regex(/^scp1_[A-Za-z0-9_-]+$/) });
const session = z.object({ sessionId: z.string().uuid(), revision: c.int, status: z.enum(['RUNNING', 'REVIEW', 'COMPLETE']), hour: c.hour, stepSeconds: z.literal(3600),
  preset: c.scenario.shape.preset, seed: c.scenario.shape.seed, reviewMode: z.enum(['MANUAL', 'AUTO']), releaseId: c.releaseId,
  observation, pendingProposal: proposal.nullable(), costUnit: z.literal('SIMULATION_COST_UNITS'), createdAt: z.string().datetime(), updatedAt: z.string().datetime() });
const publicLane = c.lane.extend({ observation, steps: z.array(c.step.extend({ events: z.array(event).max(200) })).max(96) });
const analysis = z.object({ analysisId: z.string().uuid(), sessionId: z.string().uuid(), sourceRevision: c.int, sourceHour: c.hour, kind: z.enum(['COMPARE', 'WHAT_IF']),
  preset: c.scenario.shape.preset, seed: c.scenario.shape.seed, releaseId: c.releaseId, requestedHours: z.number().int().min(1).max(96), startHour: c.hour, endHour: c.hour,
  costUnit: z.literal('SIMULATION_COST_UNITS'), primary: publicLane, baseline: publicLane });
const page = item => z.object({ sessionId: z.string().uuid(), revision: c.int, hour: c.hour, stepSeconds: z.literal(3600), items: z.array(item), nextCursor: z.string().nullable() });
const types = { Session: session, Observation: observation, Proposal: proposal, Metrics: c.metrics, Event: event.extend({ sequence: c.int }),
  ErrorEnvelope: z.object({ success: z.literal(false), error: z.object({ code: z.string(), message: z.string(), details: z.union([
    z.object({ runtimeCode: z.string().optional(), violations: z.record(z.string(), z.number().int().nonnegative()).optional() }).strict(),
    z.array(z.object({ path: z.string(), code: z.string(), message: z.string() })),
  ]).optional() }), requestId: z.string() }),
  Analysis: analysis, CreateSession: c.createRequest, Command: c.commandRequest, Compare: c.compareRequest, WhatIf: c.whatIfRequest,
  EventPage: page(event.extend({ sequence: c.int })), MachineHistory: page(z.object({ hour: c.hour, machine: c.machine.extend({ incidentId: nullableId }), activeJobs: z.array(job), eventIds: z.array(id) })),
  Capabilities: c.capabilities.extend({ available: z.boolean(), releaseId: c.releaseId.nullable(), reason: z.object({ code: z.string() }).optional() }) };
const schemas = Object.fromEntries(Object.entries(types).map(([name, value]) => { const result = z.toJSONSchema(value); delete result.$schema; return [name, result]; }));
const response = (name, description) => ({ description, content: { 'application/json': { schema: { type: 'object', required: ['success','data'], properties: { success: { const: true }, data: { $ref: `#/components/schemas/${name}` } } } } } });
const param = name => ({ $ref: `#/components/parameters/${name}` });
const errors = Object.fromEntries(['400','401','403','404','409','422','502','503','504'].map(s => [s, { $ref: '#/components/responses/Error' }]));
const op = (summary, output, input, status = '200') => ({ summary, ...(input ? { parameters: [param('Key')], requestBody: { required: true, content: { 'application/json': { schema: { $ref: `#/components/schemas/${input}` } } } } } : {}),
  responses: { [status]: response(output, 'No-store success envelope; IDs scoped to the AIMS session'), ...errors } });
const doc = { openapi: '3.1.0', info: { title: 'AIMS SC-MatchPPO API', version: '1.0.0', description: 'Backend M0 contract after PR75. Active ADMIN/ENGINEER writes, owner-scoped reads. snapshotRef and service credentials remain server-only. KPIs use simulation hours, availability fraction 0..1 and SIMULATION_COST_UNITS. Legacy API routes remain unchanged.' },
  servers: [{ url: '/api/v1/research/sc-matchppo' }], security: [{ session: [] }], paths: {
    '/capabilities': { get: op('Runtime availability, presets, release and policies', 'Capabilities') },
    '/sessions': { post: op('Create a new AIMS session, independent of a shared runtime reference', 'Session', 'CreateSession', '201') },
    '/sessions/{id}': { parameters: [param('Id')], get: op('Read one persisted revision without advancing or contacting runtime', 'Session') },
    '/sessions/{id}/commands': { parameters: [param('Id')], post: op('Expected revision + current proposal; MANUAL opens REVIEW, AUTO commits one hour', 'Session', 'Command') },
    '/sessions/{id}/events': { parameters: [param('Id')], get: { ...op('Immutable sequence ASC; signed cursor freezes first-page upper bound', 'EventPage'), parameters: [param('Cursor'), param('EventLimit'), param('MachineFilter'), param('EventType')] } },
    '/sessions/{id}/machines/{machineId}/history': { parameters: [param('Id'), param('MachineId')], get: { ...op('Public machine observations by hour ASC, including hour 0; missing sensors stay null', 'MachineHistory'), parameters: [param('Cursor'), param('HistoryLimit')] } },
    '/sessions/{id}/comparisons': { parameters: [param('Id')], post: op('SC-MatchPPO vs Dynamic Priority from hour 0, same preset/seed/noise; windowMetrics authoritative', 'Analysis', 'Compare', '201') },
    '/sessions/{id}/what-if': { parameters: [param('Id')], post: op('Alternate first decision at current REVIEW; SC-MatchPPO continues both branches; source unchanged', 'Analysis', 'WhatIf', '201') },
  }, components: { securitySchemes: { session: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT or pdm_token cookie' } }, schemas,
    parameters: { Id: { in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }, MachineId: { in: 'path', name: 'machineId', required: true, schema: { type: 'string', pattern: '^M([1-9]|1[0-9]|2[0-4])$' } },
      Key: { in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' }, description: 'Actor-wide immutable receipt across this namespace; changed target/body conflicts. Authorization before replay, exact response preserved after later commands.' },
      Cursor: { in: 'query', name: 'cursor', schema: { type: 'string', maxLength: 2048 }, description: 'Opaque HMAC; actor/role/session/filter/sort/watermark bound. Reject malformed or wrong-scope cursor. New walk without cursor sees new commits.' },
      EventLimit: { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } }, HistoryLimit: { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 97, default: 24 } },
      MachineFilter: { in: 'query', name: 'machineId', schema: { type: 'string', pattern: '^M([1-9]|1[0-9]|2[0-4])$' } }, EventType: { in: 'query', name: 'type', schema: { type: 'string', enum: c.eventTypes } } },
    responses: { Error: { description: 'Existing research envelope with error.code/message/details and requestId. 400 VALIDATION_ERROR/SC_MATCHPPO_CURSOR_INVALID; 401 inactive or invalid user; 403 role; 404 SC_MATCHPPO_SESSION_NOT_FOUND; 409 SC_MATCHPPO_STALE/SC_MATCHPPO_KEY_CONFLICT/SC_MATCHPPO_REVIEW_REQUIRED/SC_MATCHPPO_NOT_REVIEWING/PROPOSAL_MISMATCH/SIMULATION_COMPLETE; 422 INVALID_ASSIGNMENTS with numeric violations; 502 SC_MATCHPPO_INVALID_RESPONSE; 503 runtime/auth/config/release unavailable; 504 SC_MATCHPPO_TIMEOUT. Unknown/repeated query and extra body fields rejected. No-store on every response.',
      headers: { 'Cache-Control': { schema: { const: 'no-store' } }, 'X-Request-Id': { schema: { type: 'string' } } },
      content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } } } } };
const target = path.resolve(__dirname, '../docs/sc-matchppo.openapi.json'), text = JSON.stringify(doc, null, 2) + '\n';
if (require.main === module) {
  if (process.argv.includes('--check')) { if (fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== text) throw Error('SC-MatchPPO contract needs regeneration'); }
  else fs.writeFileSync(target, text);
}
module.exports = { types, doc };
