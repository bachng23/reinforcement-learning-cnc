const PREFIX = '/internal/v1/sc-matchppo';

class SCMatchPPOError extends Error {
  constructor(status, code, details = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function createSCMatchPPOClient({
  baseUrl = process.env.SC_MATCHPPO_URL,
  token = process.env.SC_MATCHPPO_SERVICE_TOKEN,
  timeoutMs = 15_000,
} = {}) {
  if (!baseUrl || !token) throw new SCMatchPPOError(503, 'SC_MATCHPPO_NOT_CONFIGURED');
  const origin = new URL(baseUrl);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) {
    throw new TypeError('SC_MATCHPPO_URL must be an HTTP(S) origin');
  }

  async function request(path, body) {
    const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` };
    const options = { headers, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.method = 'POST';
      options.body = JSON.stringify(body);
    }
    let response;
    let payload;
    try {
      response = await fetch(new URL(PREFIX + path, origin), options);
      payload = await response.json();
    } catch (error) {
      if (error.name === 'TimeoutError' || error.name === 'AbortError') {
        throw new SCMatchPPOError(504, 'SC_MATCHPPO_TIMEOUT');
      }
      if (response) throw new SCMatchPPOError(502, 'SC_MATCHPPO_INVALID_RESPONSE');
      throw new SCMatchPPOError(503, 'SC_MATCHPPO_UNAVAILABLE');
    }
    if (!response.ok) {
      const { code = 'SC_MATCHPPO_FAILED', ...details } = payload?.error ?? {};
      throw new SCMatchPPOError(response.status, code, details);
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new SCMatchPPOError(502, 'SC_MATCHPPO_INVALID_RESPONSE');
    }
    return payload;
  }

  function snapshotPath(ref) {
    if (typeof ref !== 'string' || !/^[a-f0-9]{64}$/.test(ref)) {
      throw new TypeError('Invalid SC-MatchPPO snapshot reference');
    }
    return `/snapshots/${ref}`;
  }

  return {
    capabilities: () => request('/capabilities'),
    create: (scenario = {}) => request('/snapshots', scenario),
    read: (ref) => request(snapshotPath(ref)),
    propose: (ref) => request(`${snapshotPath(ref)}/proposal`),
    advance: (ref, command) => request(`${snapshotPath(ref)}/advance`, command),
    compare: (ref, options = {}) => request(`${snapshotPath(ref)}/compare`, options),
    whatIf: (ref, options) => request(`${snapshotPath(ref)}/what-if`, options),
  };
}

module.exports = { createSCMatchPPOClient, SCMatchPPOError };
