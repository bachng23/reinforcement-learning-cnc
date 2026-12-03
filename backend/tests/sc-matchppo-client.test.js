const assert = require('node:assert/strict');
const { createSCMatchPPOClient, SCMatchPPOError } = require('../src/research/sc-matchppo-client');

const options = { baseUrl: 'http://localhost:8010', token: 'test-token' };
const snapshot = 'a'.repeat(64);

afterEach(() => jest.restoreAllMocks());

test('sends authenticated SC-MatchPPO requests and preserves the upstream error code', async () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init.method === 'POST') {
      return Response.json({ error: { code: 'INVALID_ASSIGNMENTS', violations: { shift_overflow: 1 } } }, { status: 422 });
    }
    return Response.json({ name: 'SC-MatchPPO' });
  });
  const client = createSCMatchPPOClient(options);
  expect(await client.capabilities()).toEqual({ name: 'SC-MatchPPO' });
  await assert.rejects(
    client.advance(snapshot, { proposalId: snapshot, assignments: [] }),
    error => error instanceof SCMatchPPOError && error.status === 422 &&
      error.code === 'INVALID_ASSIGNMENTS' && error.details.violations.shift_overflow === 1,
  );
  const [url, init] = fetchMock.mock.calls[1];
  assert.equal(url.pathname, `/internal/v1/sc-matchppo/snapshots/${snapshot}/advance`);
  assert.equal(init.headers.Authorization, 'Bearer test-token');
  assert.equal(init.redirect, 'error');
  assert.deepEqual(JSON.parse(init.body), { proposalId: snapshot, assignments: [] });
});

test('maps unavailable, timed out, and invalid upstream responses', async () => {
  const client = createSCMatchPPOClient(options);
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new TypeError('network'); });
  await assert.rejects(client.read(snapshot), { status: 503, code: 'SC_MATCHPPO_UNAVAILABLE' });
  fetchMock.mockImplementation(async () => { throw new DOMException('held', 'TimeoutError'); });
  await assert.rejects(client.read(snapshot), { status: 504, code: 'SC_MATCHPPO_TIMEOUT' });
  fetchMock.mockImplementation(async () => new Response('<html>'));
  await assert.rejects(client.read(snapshot), { status: 502, code: 'SC_MATCHPPO_INVALID_RESPONSE' });
  assert.throws(() => client.read('../../wrong'), TypeError);
});
