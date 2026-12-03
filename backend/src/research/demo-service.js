const prisma = require('../config/prisma');
const { bridge } = require('./bridge');
const { ApiError } = require('../lib/api-error');
const { canonical, sha } = require('./artifact-store');
const workOrders = require('./demo-work-orders');
const writes = require('./demo-write');
const situations = require('./demo-situation-runtime');
const technicians = require('./demo-technician-state');
const { contextSnapshot } = require('./demo-context');
const scope = user => user.role === 'ADMIN' ? {} : { ownerId: user.id };
const present = row => ({ simulation_start: row.createdAt.toISOString(), step_seconds: 900, ...row.payloadJson,
  id: row.id, sessionId: row.id, revision: row.revision, tick: row.payloadJson.primary.state.tick, createdAt: row.createdAt,
  stepSeconds: row.payloadJson.step_seconds ?? 900, technicians: technicians.technicians(row.payloadJson), comparisonContext: technicians.comparison(row) });

async function read(user, id) {
  const row = await prisma.demoSession.findFirst({ where: { id, ...scope(user) } });
  if (!row) throw new ApiError(404, 'DEMO_NOT_FOUND', 'Simulation session was not found');
  return row;
}
async function create(user, input, key) {
  const hash = sha(canonical(input));
  const identity = { ownerId_requestKey: { ownerId: user.id, requestKey: key } };
  const replay = row => {
    if (row.requestHash !== hash) throw new ApiError(409, 'DEMO_KEY_CONFLICT', 'Create key belongs to another scenario');
    return present(row);
  };
  const previous = await prisma.demoSession.findUnique({ where: identity });
  if (previous) return replay(previous);
  const payloadJson = await bridge({ operation: 'demo_init', options: input });
  try {
    const row = await prisma.$transaction(async tx => {
      const created = await tx.demoSession.create({ data: { ownerId: user.id, requestKey: key, requestHash: hash, payloadJson, contextJson: contextSnapshot() } });
      await tx.demoSession.update({ where: { id: created.id }, data: { workOrdersJson: workOrders.project(created.id, payloadJson) } });
      await tx.auditLog.create({ data: { entityType: 'SYSTEM', entityId: created.id, action: 'DEMO_CREATED', actorUserId: user.id, payloadJson: { ...input, sourceCommit: payloadJson.source_commit, domain: 'ENGINEERING_SIMULATION' } } });
      return created;
    });
    return present(row);
  } catch (e) {
    if (e.code === 'P2002') {
      const existing = await prisma.demoSession.findUnique({ where: identity });
      if (existing) return replay(existing);
    }
    throw e;
  }
}
async function command(user, id, input, key) {
  return writes.write(user, key, `session.command:${id}`, input,
    (tx, actor) => writes.session(tx, actor, id),
    async (row, actor) => {
  const hash = sha(canonical(input));
  const replay = saved => {
    if (saved?.lastCommandKey !== key) return undefined;
    if (saved.lastCommandHash !== hash) throw new ApiError(409, 'DEMO_KEY_CONFLICT', 'Command key belongs to another action');
    return saved;
  };
  if (replay(row)) return { legacy: true, value: present(row) };
  if (row.revision !== input.revision) throw new ApiError(409, 'DEMO_STALE', 'Session changed; reload before deciding');
  if (row.payloadJson.status === 'COMPLETE' && input.command !== 'configure') throw new ApiError(409, 'DEMO_COMPLETE', 'Simulation has completed');
  let payloadJson;
  if (row.sourceSnapshotId || row.payloadJson.branch || row.payloadJson.incidents?.length || row.payloadJson.technicianAvailability !== undefined) {
    payloadJson = await situations.command(row.payloadJson, input, actor.id);
  } else if (input.command === 'configure') {
    payloadJson = await bridge({ operation: 'demo_configure', session: row.payloadJson, primary: input.primary, baseline: input.baseline, continuous: true });
  } else if (input.command === 'autoplay') {
    payloadJson = await bridge({ operation: 'demo_autoplay', session: row.payloadJson, stop_at: input.stopAt, max_ticks: input.maxTicks });
  } else if (input.command === 'advance') {
    if (row.payloadJson.status === 'REVIEW') throw new ApiError(409, 'DEMO_REVIEW_REQUIRED', 'Review the pending matching before advancing');
    payloadJson = await bridge({ operation: 'demo_prepare', session: row.payloadJson });
    if (input.autoApprove && payloadJson.status === 'REVIEW') {
      payloadJson = await bridge({ operation: 'demo_commit', session: payloadJson, action: payloadJson.pending.action, actor: 'automatic', reason: 'Automatic policy comparison; no human override' });
    }
  } else {
    if (row.payloadJson.status !== 'REVIEW') throw new ApiError(409, 'DEMO_NOT_PENDING', 'No decision is awaiting review');
    const action = input.command === 'approve' ? row.payloadJson.pending.action : input.action;
    payloadJson = await bridge({ operation: 'demo_commit', session: row.payloadJson, action, actor: actor.id, reason: input.reason });
  }
  const previousProjection = row.workOrdersJson ?? workOrders.project(row.id, row.payloadJson);
  const workOrdersJson = workOrders.project(row.id, payloadJson, previousProjection,
    { name: input.command, fromTick: row.payloadJson.primary.state.tick });
  return { payloadJson, workOrdersJson };
    }, async (tx, actor, row, prepared) => {
    if (prepared.legacy) {
      if (row.lastCommandKey !== key || row.lastCommandHash !== sha(canonical(input)))
        throw new ApiError(409, 'DEMO_STALE', 'Session changed during legacy replay');
      return prepared.value;
    }
    writes.revision(row, input.revision);
    const { payloadJson, workOrdersJson } = prepared;
    const hash = sha(canonical(input));
    const before = new Map((row.payloadJson.incidents ?? []).map(e => [e.eventId, e.status]));
    if (payloadJson.branch && (payloadJson.incidents ?? []).some(e => before.get(e.eventId) === 'SCHEDULED' && e.status !== 'SCHEDULED'))
      payloadJson.branch.interventionRevision = row.revision + 1;
    const updated = await tx.demoSession.updateMany({ where: { id: row.id, revision: row.revision }, data: {
      payloadJson, workOrdersJson, revision: { increment: 1 }, lastCommandKey: key, lastCommandHash: hash,
    } });
    if (!updated.count) {
      throw new ApiError(409, 'DEMO_STALE', 'Another command advanced the session; reload');
    }
    await tx.auditLog.create({ data: { entityType: 'SYSTEM', entityId: id, action: `DEMO_${input.command.toUpperCase()}`, actorUserId: actor.id,
      payloadJson: { revision: row.revision, tick: row.payloadJson.primary.state.tick, command: input.command, stopAt: input.stopAt, advancedTicks: payloadJson.primary.state.tick - row.payloadJson.primary.state.tick, reason: input.reason, domain: 'ENGINEERING_SIMULATION' } } });
    for (const event of payloadJson.incidents ?? []) {
      if (before.get(event.eventId) === 'SCHEDULED' && event.status !== 'SCHEDULED')
        await writes.audit(tx, actor, id, 'DEMO_INCIDENT_RESOLVED', { ...event, revision: row.revision + 1 });
    }
    const oldEvents = new Set((row.payloadJson.technicianAvailability?.events ?? []).map(e => e.eventId));
    for (const event of payloadJson.technicianAvailability?.events ?? []) {
      if (!oldEvents.has(event.eventId))
        await writes.audit(tx, { id: null }, id, `DEMO_${event.type}`, { ...event, commandActorId: actor.id,
          revision: row.revision + 1, workforceVersion: payloadJson.technicianAvailability.version });
    }
    return present(await tx.demoSession.findUnique({ where: { id } }));
  });
}
module.exports = { read, create, command, present, scope };
