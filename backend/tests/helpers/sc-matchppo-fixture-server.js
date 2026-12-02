// Authenticated HTTP contract fixture; no private checkpoint or planner.
const http = require('node:http');
const f = require('./sc-matchppo-fixture');
async function startFixture({ snapshots = new Map(), token = 'sc-matchppo-fixture-service-token' } = {}) {
  const state = { snapshots, token, calls: [], before: null, transform: null };
  const send = (res, status, body) => { res.writeHead(status, { 'Content-Type':'application/json' }); res.end(JSON.stringify(body)); };
  const server = http.createServer(async (req, res) => {
    try {
      let text = ''; for await (const chunk of req) text += chunk;
      const body = text ? JSON.parse(text) : undefined, url = new URL(req.url, 'http://fixture');
      const call = { method: req.method, path: url.pathname, body }; state.calls.push(call);
      if (req.headers.authorization !== 'Bearer ' + token) return send(res, 401, { error:{code:'UNAUTHORIZED'} });
      if (state.before) { const custom = await state.before(call); if (custom) return send(res, custom.status, custom.body); }
      let result, status = 200;
      const prefix = '/internal/v1/sc-matchppo';
      if (url.pathname === prefix + '/capabilities') result = { name:'SC-MatchPPO',releaseId:f.releaseId,stepSeconds:3600,hours:96,policies:['sc-matchppo','dynamic-priority'],presets:[{id:'stable-50',initialCoverage:0.5,dropoutHour:null,dropoutCoverage:null},{id:'dropout-50',initialCoverage:0.5,dropoutHour:48,dropoutCoverage:1/6}] };
      else if (url.pathname === prefix + '/snapshots' && req.method === 'POST') {
        const scenario = { preset: body.preset ?? 'stable-50', seed: body.seed ?? 991234321 };
        result = f.snapshot(scenario); snapshots.set(result.snapshotRef, { scenario, actions:[] }); status = 201;
      } else {
        const match = url.pathname.match(/^\/internal\/v1\/sc-matchppo\/snapshots\/([a-f0-9]{64})(?:\/(proposal|advance|compare|what-if))?$/);
        const stored = match && snapshots.get(match[1]);
        if (!stored) return send(res, 404, { error:{code:'SNAPSHOT_NOT_FOUND'} });
        const { scenario, actions } = stored, source = f.snapshot(scenario, actions), proposal = f.proposal(source, actions);
        if (!match[2]) result = source;
        else if (match[2] === 'proposal') {
          if (actions.length === 96) return send(res,409,{error:{code:'SIMULATION_COMPLETE'}});
          result = proposal;
        } else if (['advance','what-if'].includes(match[2])) {
          if (body.proposalId !== proposal.proposalId) return send(res,409,{error:{code:'PROPOSAL_MISMATCH',privatePath:'/never/share'}});
          const selected = body.assignments ?? f.recommend(actions.length);
          if (selected.some(a => a.machineId === 'M24')) return send(res,422,{error:{code:'INVALID_ASSIGNMENTS',violations:{skill_mismatch:1},token:'never-share'}});
          if (match[2] === 'advance') {
            const next = [...actions, selected]; result = f.snapshot(scenario, next); snapshots.set(result.snapshotRef, {scenario,actions:next});
          } else result = f.comparison(scenario, actions, body.hours ?? 8, selected);
        } else result = f.comparison(scenario, actions, body.hours ?? 96);
      }
      if (state.transform) result = await state.transform(structuredClone(result), call);
      send(res, status, result);
    } catch { send(res,500,{error:{code:'FIXTURE_FAILURE'}}); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  return { ...state, state, server, url:`http://127.0.0.1:${server.address().port}`, close:() => new Promise(resolve => server.close(resolve)) };
}
module.exports = { startFixture };
