const crypto = require('node:crypto');
const { Prisma } = require('@prisma/client');
const prisma = require('../config/prisma');
const { ApiError } = require('../lib/api-error');
const { canonical, sha } = require('./artifact-store');
const { createSCMatchPPOClient, SCMatchPPOError } = require('./sc-matchppo-client');
const c = require('./sc-matchppo-contract');
const pub = require('./sc-matchppo-public');
const json = value => JSON.parse(JSON.stringify(value));
const scope = actor => actor.role === 'ADMIN' ? {} : { ownerId: actor.id };
const fail = (status, code, message, details) => { throw new ApiError(status, code, message, details); };
async function actor(db, identity, write = false) {
  const user = await db.user.findUnique({ where: { id: identity.id }, select: { id: true, role: true, active: true } });
  if (!user?.active) fail(401, 'UNAUTHORIZED', 'Active authentication is required');
  if (write && !['ADMIN','ENGINEER'].includes(user.role)) fail(403, 'FORBIDDEN', 'Research write role required');
  return user;
}
async function scoped(db, user, id, lock = false) {
  if (lock) await db.$queryRaw`SELECT id FROM sc_matchppo_sessions WHERE id=${id}::uuid FOR UPDATE`;
  const row = await db.scMatchPpoSession.findFirst({ where: { id, ...scope(user) } });
  if (!row) fail(404, 'SC_MATCHPPO_SESSION_NOT_FOUND', 'Simulation session was not found');
  return row;
}
function revision(row, value) { if (row.revision !== value) fail(409, 'SC_MATCHPPO_STALE', 'Session changed; reload before writing'); }
async function runtime(method, ...args) {
  try {
    const timeout = Number(process.env.SC_MATCHPPO_TIMEOUT_MS ?? 15000);
    if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 120000) fail(503, 'SC_MATCHPPO_NOT_CONFIGURED', 'Runtime configuration is unavailable');
    const client = createSCMatchPPOClient({ timeoutMs: timeout });
    return await client[method](...args);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (!(e instanceof SCMatchPPOError)) {
      if (e instanceof TypeError) fail(503, 'SC_MATCHPPO_NOT_CONFIGURED', 'Runtime configuration is unavailable');
      throw e;
    }
    if (['RELEASE_MISMATCH','SNAPSHOT_NOT_FOUND'].includes(e.code)) fail(503, 'SC_MATCHPPO_RELEASE_UNAVAILABLE', 'The pinned release or saved runtime snapshot is unavailable', { runtimeCode: e.code });
    if (e.status === 401 || e.status === 403) fail(503, 'SC_MATCHPPO_UNAVAILABLE', 'Runtime service authentication is unavailable');
    if (e.code === 'SC_MATCHPPO_TIMEOUT') fail(504, e.code, 'SC-MatchPPO runtime deadline exceeded');
    if (['PROPOSAL_MISMATCH','SIMULATION_COMPLETE'].includes(e.code)) fail(409, e.code, 'Runtime proposal no longer applies');
    if (e.code === 'INVALID_ASSIGNMENTS') {
      const violations = Object.fromEntries(Object.entries(e.details.violations ?? {}).filter(([k,v]) => /^[a-z_]{1,64}$/.test(k) && Number.isInteger(v) && v >= 0 && v <= 1000000).slice(0,32));
      fail(422, 'INVALID_ASSIGNMENTS', 'Assignment is not valid', { violations });
    }
    if (e.code === 'SC_MATCHPPO_NOT_CONFIGURED') fail(503, e.code, 'SC-MatchPPO runtime is not configured');
    if (e.code === 'SC_MATCHPPO_INVALID_RESPONSE') throw c.invalid();
    fail(e.status >= 500 ? 503 : 502, 'SC_MATCHPPO_UNAVAILABLE', 'SC-MatchPPO runtime is unavailable');
  }
}
async function capabilities() {
  try {
    const out = c.output(c.capabilities, await runtime('capabilities'));
    if (new Set(out.presets.map(p => p.id)).size !== 2 || new Set(out.policies).size !== 2) throw c.invalid();
    if (process.env.SC_MATCHPPO_RELEASE_ID && out.releaseId !== process.env.SC_MATCHPPO_RELEASE_ID)
      fail(503, 'SC_MATCHPPO_RELEASE_UNAVAILABLE', 'Configured release is not available');
    return { available: true, ...out };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return { available: false, name: 'SC-MatchPPO', releaseId: c.releaseId.safeParse(process.env.SC_MATCHPPO_RELEASE_ID).success ? process.env.SC_MATCHPPO_RELEASE_ID : null,
      stepSeconds: 3600, hours: 96, policies: ['sc-matchppo','dynamic-priority'], presets: [
        { id: 'stable-50', initialCoverage: 0.5, dropoutHour: null, dropoutCoverage: null },
        { id: 'dropout-50', initialCoverage: 0.5, dropoutHour: 48, dropoutCoverage: 1/6 },
      ], reason: { code: e.code } };
  }
}
async function audit(tx, user, id, action, payloadJson) {
  await tx.auditLog.create({ data: { entityType: 'SYSTEM', entityId: id, action, actorUserId: user.id,
    payloadJson: json({ ...payloadJson, domain: 'SC_MATCHPPO_ENGINEERING' }) } });
}
// Runtime methods publish immutable children. Losing speculative computations
// never become AIMS state. Both short DB phases recheck scope and DB role.
async function write(identity, key, operation, input, id, prepare, apply) {
  const requestHash = sha(canonical({ operation, id, input }));
  const phase = commit => prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${identity.id}::uuid FOR SHARE`;
    const user = await actor(tx, identity, true);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'sc-matchppo:' + user.id + ':' + key},0))::text`;
    const row = id ? await scoped(tx, user, id, true) : null;
    const receipt = await tx.scMatchPpoReceipt.findUnique({ where: { actorId_key: { actorId: user.id, key } } });
    if (receipt) {
      if (!id) await scoped(tx, user, receipt.sessionId);
      if (receipt.requestHash !== requestHash) fail(409, 'SC_MATCHPPO_KEY_CONFLICT', 'Request key belongs to another operation');
      return { replayed: true, data: receipt.responseJson, status: receipt.responseStatus };
    }
    if (!commit) return { row, user };
    const result = await commit(tx, user, row);
    const data = json(result.data);
    await tx.scMatchPpoReceipt.create({ data: { actorId: user.id, sessionId: result.sessionId, key, requestHash,
      responseStatus: result.status, responseJson: data } });
    return { data, status: result.status, replayed: false };
  }, { timeout: 15000, maxWait: 10000 });
  const first = await phase(null);
  if (first.replayed) return first;
  const prepared = await prepare(first.row, first.user);
  return phase((tx, user, row) => apply(tx, user, row, prepared));
}
async function create(user, input, key) {
  return write(user, key, 'create', input, null, async () => {
    const out = c.validateSnapshot(await runtime('create', { preset: input.preset, seed: input.seed }), null, 0);
    if (!c.equal(out.scenario, { preset: input.preset, seed: input.seed })) throw c.invalid();
    if (process.env.SC_MATCHPPO_RELEASE_ID && out.releaseId !== process.env.SC_MATCHPPO_RELEASE_ID)
      fail(503, 'SC_MATCHPPO_RELEASE_UNAVAILABLE', 'Configured release is not available');
    return out;
  }, async (tx, actor, _row, out) => {
    const id = crypto.randomUUID(), observationJson = pub.observation(id, out.observation);
    const row = await tx.scMatchPpoSession.create({ data: { id, ownerId: actor.id, preset: input.preset, seed: BigInt(input.seed), reviewMode: input.reviewMode,
      releaseId: out.releaseId, snapshotRef: out.snapshotRef, observationJson } });
    await tx.scMatchPpoObservation.create({ data: { sessionId: id, hour: 0, payloadJson: observationJson } });
    await audit(tx, actor, id, 'SC_MATCHPPO_SESSION_CREATED', { preset: input.preset, seed: input.seed, reviewMode: input.reviewMode, releaseId: out.releaseId });
    return { status: 201, sessionId: id, data: pub.session(row) };
  });
}
function proposalMatch(row, input) {
  if (row.status !== 'REVIEW' || !row.proposalJson) fail(409, 'SC_MATCHPPO_NOT_REVIEWING', 'No proposal is awaiting review');
  if (row.proposalJson.public.proposalId !== input.proposalId) fail(409, 'PROPOSAL_MISMATCH', 'Proposal changed; reload before deciding');
  return row.proposalJson.runtime;
}
function pairs(values) { return values.map(({ technicianId, machineId }) => `${technicianId}:${machineId}`).sort(); }
function matching(values) {
  const violations = {};
  const technicians = new Set(values.map(a => a.technicianId)), machines = new Set(values.map(a => a.machineId));
  if (technicians.size !== values.length) violations.duplicate_technician = values.length - technicians.size;
  if (machines.size !== values.length) violations.duplicate_machine = values.length - machines.size;
  if (Object.keys(violations).length) fail(422, 'INVALID_ASSIGNMENTS', 'Assignment is not valid', { violations });
}
function validateProposal(raw, row) {
  const p = c.output(c.proposal, raw);
  if (p.releaseId !== row.releaseId || p.snapshotRef !== row.snapshotRef || p.hour !== row.hour || new Set(p.options.map(o => `${o.technicianId}:${o.machineId}`)).size !== 72) throw c.invalid();
  matching(p.assignments);
  for (const a of p.assignments) {
    const option = p.options.find(o => o.technicianId === a.technicianId && o.machineId === a.machineId);
    if (!option?.allowed || option.kind !== a.kind || option.durationHours !== a.durationHours) throw c.invalid();
  }
  return p;
}
async function command(user, id, input, key) {
  return write(user, key, 'command', input, id, async row => {
    revision(row, input.expectedRevision);
    if (row.status === 'COMPLETE') fail(409, 'SIMULATION_COMPLETE', 'Simulation has completed');
    let p;
    if (input.command === 'advance') {
      if (row.status === 'REVIEW') fail(409, 'SC_MATCHPPO_REVIEW_REQUIRED', 'Resolve the pending proposal first');
      p = validateProposal(await runtime('propose', row.snapshotRef), row);
      if (row.reviewMode === 'MANUAL') return { proposal: p, snapshot: null };
    } else p = proposalMatch(row, input);
    if (input.command === 'override') matching(input.assignments);
    const payload = { proposalId: p.proposalId, ...(input.command === 'override' ? { assignments: input.assignments } : {}) };
    const snapshot = c.validateSnapshot(await runtime('advance', row.snapshotRef, payload), row, row.hour + 1);
    if (snapshot.snapshotRef === row.snapshotRef || !c.equal(pairs(snapshot.lastHour.assignments), pairs(input.command === 'override' ? input.assignments : p.assignments))) throw c.invalid();
    return { proposal: p, snapshot };
  }, async (tx, actor, row, prepared) => {
    revision(row, input.expectedRevision);
    const p = prepared.proposal, snapshot = prepared.snapshot;
    if (input.command !== 'advance') proposalMatch(row, input);
    if (!snapshot) {
      const proposalJson = { runtime: p, public: pub.proposal(id, p) };
      const updated = await tx.scMatchPpoSession.update({ where: { id }, data: { status: 'REVIEW', revision: { increment: 1 }, proposalJson } });
      await audit(tx, actor, id, 'SC_MATCHPPO_REVIEW_OPENED', { revision: updated.revision, hour: row.hour, proposal: proposalJson.public });
      return { status: 200, sessionId: id, data: pub.session(updated) };
    }
    const observationJson = pub.observation(id, snapshot.observation);
    let sequence = row.eventSequence;
    for (const e of snapshot.lastHour.events) {
      const body = pub.event(id, e); sequence++;
      await tx.scMatchPpoEvent.create({ data: { sessionId: id, sequence, eventId: body.id, hour: e.hour, machineId: e.machineId, type: e.type, payloadJson: body } });
    }
    await tx.scMatchPpoObservation.create({ data: { sessionId: id, hour: snapshot.observation.hour, payloadJson: observationJson } });
    const updated = await tx.scMatchPpoSession.update({ where: { id }, data: { snapshotRef: snapshot.snapshotRef, revision: { increment: 1 },
      hour: snapshot.observation.hour, status: snapshot.observation.complete ? 'COMPLETE' : 'RUNNING', observationJson, proposalJson: Prisma.DbNull, eventSequence: sequence } });
    const source = input.command === 'advance' ? 'AUTO' : input.command.toUpperCase();
    await tx.scMatchPpoDecision.create({ data: { sessionId: id, revision: updated.revision, hour: row.hour, actorId: actor.id, source,
      proposalId: pub.proposalId(id, p.proposalId), proposedJson: p.assignments, selectedJson: snapshot.lastHour.assignments, reason: input.reason ?? null } });
    await audit(tx, actor, id, 'SC_MATCHPPO_DECISION_COMMITTED', { revision: updated.revision, hour: row.hour, source, proposed: p.assignments,
      selected: snapshot.lastHour.assignments, proposalId: pub.proposalId(id, p.proposalId), reason: input.reason ?? null });
    return { status: 200, sessionId: id, data: pub.session(updated) };
  });
}
function validateComparison(raw, row, input, kind) {
  const out = c.output(c.comparison, raw), start = kind === 'COMPARE' ? 0 : row.hour, end = Math.min(start + input.hours, 96);
  if (out.releaseId !== row.releaseId || !c.equal(out.scenario, { preset: row.preset, seed: Number(row.seed) }) || out.startHour !== start || out.endHour !== end
    || out.primary.policy !== 'sc-matchppo' || out.baseline.policy !== (kind === 'COMPARE' ? 'dynamic-priority' : 'sc-matchppo')) throw c.invalid();
  for (const lane of [out.primary, out.baseline]) {
    if (lane.steps.length !== end - start || lane.observation.hour !== end) throw c.invalid();
    c.validateObservation(lane.observation, out.scenario); c.validateMetrics(lane.windowMetrics, end - start);
    lane.steps.forEach((s, i) => { if (s.hour !== start + i || s.events.some(e => e.hour < s.hour || e.hour > s.hour + 1)) throw c.invalid(); c.validateMetrics(s.metrics, 1); });
    for (const field of ['pm','cm','machineDowntime','lineShutdown','setup','total']) {
      const sum = lane.steps.reduce((value, step) => value + step.metrics.costs[field], 0);
      if (Math.abs(sum - lane.windowMetrics.costs[field]) > 1e-6 * Math.max(1, sum)) throw c.invalid();
    }
  }
  for (const machine of out.primary.observation.machines)
    if (out.baseline.observation.machines.find(m => m.id === machine.id)?.sensorStatus !== machine.sensorStatus) throw c.invalid();
  return out;
}
async function analysis(user, id, input, key, kind) {
  return write(user, key, kind, input, id, async row => {
    revision(row, input.expectedRevision);
    if (kind === 'WHAT_IF') { proposalMatch(row, input); matching(input.assignments); }
    const out = kind === 'COMPARE' ? await runtime('compare', row.snapshotRef, { hours: input.hours })
      : await runtime('whatIf', row.snapshotRef, { hours: input.hours, proposalId: row.proposalJson.runtime.proposalId, assignments: input.assignments });
    return validateComparison(out, row, input, kind);
  }, async (tx, actor, row, out) => {
    revision(row, input.expectedRevision); if (kind === 'WHAT_IF') proposalMatch(row, input);
    const analysisId = crypto.randomUUID();
    const data = { analysisId, sessionId: id, sourceRevision: row.revision, sourceHour: row.hour, kind, preset: row.preset, seed: Number(row.seed),
      releaseId: row.releaseId, requestedHours: input.hours, startHour: out.startHour, endHour: out.endHour, costUnit: 'SIMULATION_COST_UNITS',
      primary: pub.lane(`${id}:${analysisId}:primary`, out.primary), baseline: pub.lane(`${id}:${analysisId}:baseline`, out.baseline) };
    await tx.scMatchPpoAnalysis.create({ data: { id: analysisId, sessionId: id, actorId: actor.id, sourceRevision: row.revision, kind, payloadJson: data } });
    await audit(tx, actor, analysisId, 'SC_MATCHPPO_ANALYSIS_CREATED', { sessionId: id, sourceRevision: row.revision, kind, preset: row.preset,
      seed: Number(row.seed), releaseId: row.releaseId, startHour: out.startHour, endHour: out.endHour });
    return { status: 201, sessionId: id, data };
  });
}
const readTransaction = (user, id, fn) => prisma.$transaction(async tx => {
  const current = await actor(tx, user), row = await scoped(tx, current, id);
  return fn(tx, row, current);
}, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10000 });
const read = (user, id) => readTransaction(user, id, (_tx, row) => pub.session(row));
function cursorEncode(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + crypto.createHmac('sha256', process.env.JWT_SECRET).update('sc-matchppo:' + body).digest('base64url');
}
function cursorDecode(value, context) {
  try {
    const [body, mac, extra] = value.split('.'), expected = crypto.createHmac('sha256', process.env.JWT_SECRET).update('sc-matchppo:' + body).digest('base64url');
    if (extra || !mac || mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) throw Error();
    const p = JSON.parse(Buffer.from(body, 'base64url'));
    if (!c.equal(p.context, context) || !Number.isSafeInteger(p.last) || p.last < 0 || !Number.isSafeInteger(p.max) || p.max < p.last) throw Error();
    return p;
  } catch { fail(400, 'SC_MATCHPPO_CURSOR_INVALID', 'Cursor is invalid for this session and filter'); }
}
function pageInfo(row, items, nextCursor) { return { sessionId: row.id, revision: row.revision, hour: row.hour, stepSeconds: 3600, items, nextCursor }; }
const events = (user, id, query) => readTransaction(user, id, async (tx, row, current) => {
  const context = { actor: current.id, role: current.role, id, kind: 'events', machineId: query.machineId ?? null, type: query.type ?? null };
  const cursor = query.cursor ? cursorDecode(query.cursor, context) : { last: 0, max: row.eventSequence };
  if (cursor.max > row.eventSequence) fail(400, 'SC_MATCHPPO_CURSOR_INVALID', 'Cursor watermark is outside this session');
  const rows = await tx.scMatchPpoEvent.findMany({ where: { sessionId: id, sequence: { gt: cursor.last, lte: cursor.max },
    ...(query.machineId ? { machineId: query.machineId } : {}), ...(query.type ? { type: query.type } : {}) }, orderBy: { sequence: 'asc' }, take: query.limit + 1 });
  const selected = rows.slice(0, query.limit), next = rows.length > query.limit ? cursorEncode({ context, last: selected.at(-1).sequence, max: cursor.max }) : null;
  return pageInfo(row, selected.map(r => ({ ...r.payloadJson, sequence: r.sequence })), next);
});
const history = (user, id, machineId, query) => readTransaction(user, id, async (tx, row, current) => {
  const context = { actor: current.id, role: current.role, id, kind: 'history', machineId };
  const cursor = query.cursor ? cursorDecode(query.cursor, context) : { last: -1, max: row.hour, eventMax: row.eventSequence };
  if (cursor.max > row.hour || !Number.isSafeInteger(cursor.eventMax) || cursor.eventMax < 0 || cursor.eventMax > row.eventSequence)
    fail(400, 'SC_MATCHPPO_CURSOR_INVALID', 'Cursor watermark is outside this session');
  const rows = await tx.scMatchPpoObservation.findMany({ where: { sessionId: id, hour: { gt: cursor.last, lte: cursor.max } }, orderBy: { hour: 'asc' }, take: query.limit + 1 });
  const selected = rows.slice(0, query.limit), first = selected[0]?.hour, last = selected.at(-1)?.hour;
  const eventRows = selected.length ? await tx.scMatchPpoEvent.findMany({ where: { sessionId: id, machineId, sequence: { lte: cursor.eventMax }, hour: { gte: first, lte: last } }, orderBy: { sequence: 'asc' } }) : [];
  const items = selected.map(r => ({ hour: r.hour, machine: r.payloadJson.machines.find(m => m.id === machineId),
    activeJobs: r.payloadJson.activeJobs.filter(j => j.machineId === machineId), eventIds: eventRows.filter(e => e.hour === r.hour).map(e => e.eventId) }));
  return pageInfo(row, items, rows.length > query.limit ? cursorEncode({ context, last, max: cursor.max, eventMax: cursor.eventMax }) : null);
});
module.exports = { create, command, analysis, capabilities, read, events, history, runtime, validateProposal, validateComparison };
