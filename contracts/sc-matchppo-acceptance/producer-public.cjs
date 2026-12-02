const opaque = (scope, kind, raw) => raw == null ? null : 'sc1_' + Buffer.from(JSON.stringify([scope, kind, raw])).toString('base64url');
const proposalId = (scope, raw) => 'scp1_' + Buffer.from(JSON.stringify([scope, raw])).toString('base64url');
function observation(scope, source) {
  return { ...source, machines: source.machines.map(m => ({ ...m, incidentId: opaque(scope, 'incident', m.incidentId) })),
    activeJobs: source.activeJobs.map(j => ({ ...j, id: opaque(scope, 'job', j.id), incidentId: opaque(scope, 'incident', j.incidentId) })) };
}
function event(scope, source) {
  return { ...source, id: opaque(scope, 'event', source.id), jobId: opaque(scope, 'job', source.jobId), incidentId: opaque(scope, 'incident', source.incidentId) };
}
function proposal(scope, source) {
  return { releaseId: source.releaseId, proposalId: proposalId(scope, source.proposalId), hour: source.hour, assignments: source.assignments, options: source.options };
}
function session(row) {
  return { sessionId: row.id, revision: row.revision, status: row.status, hour: row.hour, stepSeconds: 3600,
    preset: row.preset, seed: Number(row.seed), reviewMode: row.reviewMode, releaseId: row.releaseId,
    observation: row.observationJson, pendingProposal: row.proposalJson?.public ?? null, costUnit: 'SIMULATION_COST_UNITS',
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}
function lane(scope, source) {
  return { ...source, observation: observation(scope, source.observation), steps: source.steps.map(step => ({ ...step, events: step.events.map(e => event(scope, e)) })) };
}
module.exports = { opaque, proposalId, observation, event, proposal, session, lane };
