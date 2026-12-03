const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { createSCMatchPPOClient } = require('../backend/src/research/sc-matchppo-client');

async function exportTraces(directory, client, dropout) {
  await mkdir(directory, { recursive: true });
  const stable = await client.create({ preset: 'stable-50', seed: dropout.scenario.seed });
  for (const result of [await client.compare(stable.snapshotRef), dropout]) {
    const trace = {
      releaseId: result.releaseId,
      scenario: result.scenario,
      startHour: result.startHour,
      endHour: result.endHour,
      lanes: [result.primary, result.baseline].map(lane => ({
        policy: lane.policy,
        metrics: lane.windowMetrics,
        nonemptyAssignments: lane.steps.filter(step => step.assignments.length).map(({ hour, assignments }) => ({
          hour,
          pairs: assignments.map(({ technicianId, machineId, kind, durationHours }) => (
            [technicianId, machineId, kind, durationHours]
          )),
        })),
        sensorLoss: lane.steps.flatMap(step => step.events).filter(event => event.type === 'SENSOR_LOST').map(
          ({ hour, machineId }) => ({ hour, machineId }),
        ),
      })),
    };
    await writeFile(join(directory, `${trace.scenario.preset}.json`), JSON.stringify(trace, null, 2) + '\n');
  }
}

async function main() {
  const client = createSCMatchPPOClient();
  const capabilities = await client.capabilities();
  assert.equal(capabilities.name, 'SC-MatchPPO');
  const first = await client.create({ preset: 'dropout-50' });
  assert.equal(first.releaseId, capabilities.releaseId);
  assert.equal(first.observation.machines.length, 24);
  const proposal = await client.propose(first.snapshotRef);
  const next = await client.advance(first.snapshotRef, { proposalId: proposal.proposalId });
  assert.equal(next.observation.hour, 1);
  assert.deepEqual(next, await client.read(next.snapshotRef));
  const repeated = await client.advance(first.snapshotRef, { proposalId: proposal.proposalId });
  assert.deepEqual(repeated, next);
  const comparison = await client.compare(first.snapshotRef);
  for (const lane of [comparison.primary, comparison.baseline]) {
    assert.equal(lane.steps.length, 96);
    assert.equal(lane.observation.machines.filter(machine => machine.sensorStatus === 'DROPOUT').length, 8);
    assert(lane.steps.some(step => step.events.some(event => event.type === 'CM_COMPLETED')));
  }
  const whatIf = await client.whatIf(first.snapshotRef, {
    proposalId: proposal.proposalId,
    assignments: proposal.assignments.map(({ technicianId, machineId }) => ({ technicianId, machineId })),
  });
  assert.deepEqual(whatIf.primary, whatIf.baseline);
  assert.deepEqual(await client.read(first.snapshotRef), first);
  if (process.argv[2]) await exportTraces(process.argv[2], client, comparison);
  console.log(JSON.stringify({
    runtime: capabilities.name, releaseId: capabilities.releaseId, checkpointBackedHours: comparison.endHour,
    snapshotRef: next.snapshotRef, snapshotHour: next.observation.hour,
  }));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
