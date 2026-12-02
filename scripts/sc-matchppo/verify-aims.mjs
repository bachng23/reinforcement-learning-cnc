// Public AIMS staging only. Never loads synthetic fixtures or the internal token.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {report,Blocked} from '../../tests/sc-matchppo-acceptance/lib/evidence.mjs';
import {validate} from '../../tests/sc-matchppo-acceptance/lib/contract.mjs';
import {trace,compareTrace,tolerance} from '../../tests/sc-matchppo-acceptance/lib/trace.mjs';
const evidence=report('aims-staging'),prefix='/api/v1/research/sc-matchppo';
const abort=new AbortController();
process.once('SIGINT',()=>abort.abort());process.once('SIGTERM',()=>abort.abort());
const deadline=setTimeout(()=>abort.abort(),20*60*1000);
let count=0,origin,engineer;
const configured=process.env.AIMS_BASE_URL&&process.env.SC_ACCEPTANCE_EXPECTED_RELEASE_ID;
async function login(role) {
  const token=process.env[`AIMS_${role}_TOKEN`];if(token)return {Authorization:`Bearer ${token}`};
  const username=process.env[`AIMS_${role}_USERNAME`],password=process.env[`AIMS_${role}_PASSWORD`];
  if(!username||!password)throw new Blocked(`${role}_TEST_ACCOUNT_MISSING`);
  const response=await fetch(new URL('/api/v1/auth/login',origin),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password}),redirect:'error',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(30000)])});
  if(!response.ok)throw new Blocked(`${role}_LOGIN_UNAVAILABLE`);
  const cookies=response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  assert.ok(cookies,'Authenticated cookie required');return {Cookie:cookies};
}
async function request(route,body,{auth=engineer,key=randomUUID(),status}={}) {
  abort.signal.throwIfAborted();assert.ok(++count<=1500,'Bounded request budget exceeded');
  const response=await fetch(new URL(prefix+route,origin),{method:body===undefined?'GET':'POST',headers:{...auth,Accept:'application/json','Content-Type':'application/json','Idempotency-Key':key},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(120000)])});
  let payload;
  try {payload=await response.json();}
  catch {if(route==='/capabilities'&&response.status===404)payload={success:false,error:{code:'ENDPOINT_NOT_FOUND'}};else throw Error('NON_JSON_PUBLIC_RESPONSE');}
  assert.ok(!JSON.stringify(payload).includes('snapshotRef'),'Private runtime reference leaked');
  if(status!==undefined)assert.equal(response.status,status);
  return {status:response.status,payload};
}
async function success(route,body,options={},schema) {
  const result=await request(route,body,options);assert.ok(result.status>=200&&result.status<300);
  assert.equal(result.payload.success,true);const data=result.payload.data;
  if(schema)validate(schema,data);return data;
}
const read=id=>success(`/sessions/${id}`,undefined,{},'Session');
const create=preset=>success('/sessions',{preset,seed:991234321,reviewMode:'MANUAL'},{},'Session');
const command=(s,body,options={})=>success(`/sessions/${s.sessionId}/commands`,{expectedRevision:s.revision,...body},options,'Session');
async function events(id) {
  let cursor,items=[],seen=new Set();
  for(let i=0;i<100;i++) {
    const page=await success(`/sessions/${id}/events?limit=7${cursor?`&cursor=${encodeURIComponent(cursor)}`:''}`,undefined,{},'EventPage');
    for(const e of page.items){assert.ok(!seen.has(e.id));seen.add(e.id);items.push(e);}
    if(!page.nextCursor){assert.deepEqual(items.map(e=>e.sequence),items.map(e=>e.sequence).sort((a,b)=>a-b));return items;}
    assert.notEqual(cursor,page.nextCursor);cursor=page.nextCursor;
  }
  throw Error('Event pagination budget exceeded');
}
async function unchanged(s,beforeEvents) {assert.deepEqual(await read(s.sessionId),s);assert.deepEqual(await events(s.sessionId),beforeEvents);}
async function commit(s,override=false) {
  assert.equal(s.status,'REVIEW');const oldHour=s.hour;
  const body={command:override?'override':'approve',proposalId:s.pendingProposal.proposalId,reason:'SC-MatchPPO acceptance'};
  if(override)body.assignments=[];
  const next=await command(s,body);assert.equal(next.hour,oldHour+1);assert.equal(next.revision,s.revision+1);return next;
}
try {
  await evidence.check('readiness',async()=>{
    if(!configured)throw new Blocked('AIMS_STAGING_AND_RELEASE_CONFIGURATION_MISSING');
    origin=new URL(process.env.AIMS_BASE_URL);assert.ok(origin.protocol==='https:'||origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname));assert.equal(origin.pathname,'/');assert.ok(!origin.username&&!origin.password&&!origin.search&&!origin.hash);
    engineer=await login('ENGINEER');
    const result=await request('/capabilities');
    if(result.status===404)throw new Blocked('BACKEND_PUBLIC_ENDPOINT_NOT_AVAILABLE');
    assert.equal(result.status,200);validate('Capabilities',result.payload.data);
    if(!result.payload.data.available)throw new Blocked('OWNER_RUNTIME_RELEASE_UNAVAILABLE');
    assert.equal(result.payload.data.releaseId,process.env.SC_ACCEPTANCE_EXPECTED_RELEASE_ID);
    if(/^sc-matchppo-a{64}$/.test(result.payload.data.releaseId))throw new Blocked('SYNTHETIC_RELEASE_NOT_ACCEPTED');
    evidence.data.releaseId=result.payload.data.releaseId;return 4;
  });
  const ready=evidence.data.cases[0].status==='PASSED';
  for(const preset of ['stable-50','dropout-50']) {
    let source,full;
    await evidence.check(`${preset}:approve-override-completion-reload-pagination`,async()=>{
      if(!ready)throw new Blocked('STAGING_NOT_READY');
      source=await create(preset);assert.equal(source.hour,0);assert.equal(source.releaseId,evidence.data.releaseId);
      let approved=false,overridden=false;
      for(let i=0;i<193&&source.status!=='COMPLETE';i++) {
        const old=source;
        if(source.status==='REVIEW') {source=await commit(source,approved&&!overridden);if(approved)overridden=true;else approved=true;}
        else source=await command(source,{command:'advance'});
        assert.equal(source.revision,old.revision+1);assert.ok(source.hour===old.hour||source.hour===old.hour+1);
        assert.equal(source.releaseId,evidence.data.releaseId);assert.equal(source.observation.hour,source.hour);assert.equal(source.stepSeconds,3600);
        assert.equal(source.observation.machines.filter(m=>m.sensorStatus==='AVAILABLE').length,preset==='dropout-50'&&source.hour>=48?4:12);
        for(const machine of source.observation.machines)assert.equal(machine.sensor===null,machine.sensorStatus!=='AVAILABLE');
        if(source.status==='REVIEW'){assert.ok(source.pendingProposal);assert.equal(source.pendingProposal.hour,source.hour);}else assert.equal(source.pendingProposal,null);
        assert.deepEqual(await read(source.sessionId),source);
      }
      assert.equal(source.status,'COMPLETE');assert.equal(source.hour,96);assert.ok(approved&&overridden);
      const all=await events(source.sessionId);
      for(const kind of ['PM','CM']) {
        const completed=all.find(e=>e.type===`${kind}_COMPLETED`);assert.ok(completed,`Need ${kind} completion`);
        assert.ok(all.some(e=>e.type===`${kind}_STARTED`&&e.jobId===completed.jobId&&e.machineId===completed.machineId&&e.technicianId===completed.technicianId));
      }
      let cursor,samples=[];
      const machineId=all.find(e=>e.type==='CM_COMPLETED').machineId;
      for(let i=0;i<40;i++) {
        const page=await success(`/sessions/${source.sessionId}/machines/${machineId}/history?limit=3${cursor?`&cursor=${encodeURIComponent(cursor)}`:''}`,undefined,{},'MachineHistory');
        samples.push(...page.items);if(!page.nextCursor)break;assert.notEqual(page.nextCursor,cursor);cursor=page.nextCursor;
      }
      assert.deepEqual(samples.map(s=>s.hour),Array.from({length:97},(_,i)=>i));
      assert.ok(samples.every(s=>s.machine.id===machineId));
      const loss=all.filter(e=>e.type==='SENSOR_LOST');assert.equal(loss.length,preset==='dropout-50'?8:0);assert.ok(loss.every(e=>e.hour===48));
      const complete=await request(`/sessions/${source.sessionId}/commands`,{expectedRevision:source.revision,command:'advance'},{status:409});
      assert.equal(complete.payload.error.code,'SIMULATION_COMPLETE');await unchanged(source,all);
      return 12;
    });
    await evidence.check(`${preset}:compare-reference`,async()=>{
      if(!source)throw new Blocked('SESSION_NOT_CREATED');
      const before=await read(source.sessionId),history=await events(source.sessionId);
      full=await success(`/sessions/${source.sessionId}/comparisons`,{expectedRevision:before.revision,hours:96},{},'Analysis');
      assert.equal(full.releaseId,evidence.data.releaseId);assert.equal(full.preset,preset);assert.equal(full.seed,991234321);
      assert.equal(full.startHour,0);assert.equal(full.endHour,96);assert.equal(full.primary.policy,'sc-matchppo');assert.equal(full.baseline.policy,'dynamic-priority');
      await unchanged(before,history);
      evidence.data.kpiDeltas??={};
      evidence.data.kpiDeltas[preset]={availability:full.primary.windowMetrics.availability-full.baseline.windowMetrics.availability,
        costs:Object.fromEntries(Object.keys(full.primary.windowMetrics.costs).map(k=>[k,full.primary.windowMetrics.costs[k]-full.baseline.windowMetrics.costs[k]])),
        pmStarts:full.primary.windowMetrics.pmStarts-full.baseline.windowMetrics.pmStarts,cmStarts:full.primary.windowMetrics.cmStarts-full.baseline.windowMetrics.cmStarts,
        lineShutdownHours:full.primary.windowMetrics.lineShutdownHours-full.baseline.windowMetrics.lineShutdownHours,
        machineDowntimeHours:full.primary.windowMetrics.machineDowntimeHours-full.baseline.windowMetrics.machineDowntimeHours};
      if(!process.env.SC_ACCEPTANCE_REFERENCE_DIR)throw new Blocked('OWNER_REFERENCE_TRACE_MISSING');
      const bytes=readFileSync(path.join(process.env.SC_ACCEPTANCE_REFERENCE_DIR,`${preset}.json`)),reference=JSON.parse(bytes);
      if(reference.version!=='aims-sc-matchppo-trace/1')throw new Blocked('REFERENCE_MISSING_HOURLY_EVENT_ID_EVIDENCE');
      const n=compareTrace(trace({...full,scenario:{preset,seed:991234321}}),reference);
      evidence.data.referenceHashes??={};evidence.data.referenceHashes[preset]=createHash('sha256').update(bytes).digest('hex');evidence.data.floatTolerance=tolerance;
      return n+7;
    });
  }
  await evidence.check('race-receipt-stale',async()=>{
    if(!ready)throw new Blocked('STAGING_NOT_READY');
    let s=await create('stable-50');s=await command(s,{command:'advance'});assert.equal(s.status,'REVIEW');
    const bodies=[{expectedRevision:s.revision,command:'approve',proposalId:s.pendingProposal.proposalId,reason:'Acceptance tab A'},
      {expectedRevision:s.revision,command:'override',proposalId:s.pendingProposal.proposalId,assignments:[],reason:'Acceptance tab B'}];
    const keys=[randomUUID(),randomUUID()];
    const results=await Promise.all(bodies.map((body,i)=>request(`/sessions/${s.sessionId}/commands`,body,{key:keys[i]})));
    assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
    const winner=results.findIndex(r=>r.status===200),loser=1-winner;
    assert.ok(['SC_MATCHPPO_STALE','SC_MATCHPPO_NOT_REVIEWING','PROPOSAL_MISMATCH'].includes(results[loser].payload.error.code));
    const committed=results[winner].payload.data;assert.equal(committed.hour,s.hour+1);assert.equal(committed.revision,s.revision+1);
    assert.deepEqual(await read(s.sessionId),committed);
    // Deliberately discard the committed response, then replay the exact identity
    // after another command. This API check is not a browser network-loss claim.
    await command(committed,{command:'advance'});
    const receipt=await request(`/sessions/${s.sessionId}/commands`,bodies[winner],{key:keys[winner],status:200});
    assert.deepEqual(receipt,results[winner]);
    const current=await read(s.sessionId),beforeEvents=await events(s.sessionId);
    const stale=await request(`/sessions/${s.sessionId}/commands`,bodies[loser],{status:409});
    assert.equal(stale.payload.error.code,'SC_MATCHPPO_STALE');await unchanged(current,beforeEvents);
    writeFileSync(path.join(evidence.folder,'restart-resume.json'),JSON.stringify({releaseId:evidence.data.releaseId,session:current},null,2)+'\n',{mode:0o600});
    return 10;
  });
  await evidence.check('what-if-first-action-and-source-preservation',async()=>{
    if(!ready)throw new Blocked('STAGING_NOT_READY');
    let s=await create('stable-50');
    for(let i=0;i<48;i++){
      if(s.status==='REVIEW'&&s.pendingProposal.assignments.length)break;
      s=s.status==='REVIEW'?await commit(s):await command(s,{command:'advance'});
    }
    if(s.status!=='REVIEW'||!s.pendingProposal.assignments.length)throw new Blocked('NONEMPTY_PROPOSAL_ANCHOR_NOT_FOUND_WITHIN_BUDGET');
    const history=await events(s.sessionId),pairs=s.pendingProposal.assignments.map(({technicianId,machineId})=>({technicianId,machineId}));
    const base={expectedRevision:s.revision,proposalId:s.pendingProposal.proposalId,hours:4};
    const equal=await success(`/sessions/${s.sessionId}/what-if`,{...base,assignments:pairs},{},'Analysis');
    // The trace normalizer removes only documented session/lane namespace wrappers.
    const t=trace({...equal,scenario:{preset:s.preset,seed:s.seed}});
    assert.deepEqual(t.lanes[0],t.lanes[1]);assert.equal(equal.startHour,s.hour);assert.equal(equal.sourceRevision,s.revision);
    const alternate=await success(`/sessions/${s.sessionId}/what-if`,{...base,assignments:[]},{},'Analysis');
    assert.equal(alternate.baseline.steps[0].assignments.length,0);assert.ok(alternate.primary.steps[0].assignments.length>0);
    assert.equal(alternate.primary.policy,'sc-matchppo');assert.equal(alternate.baseline.policy,'sc-matchppo');
    await unchanged(s,history);return 8;
  });
  const reasonMap={skill:['skill_mismatch','skill_incompatible','skill'],busy:['technician_busy','worker_busy','busy'],
    shift:['shift_overflow'],pm:['pm_ineligible_age'],...JSON.parse(process.env.SC_ACCEPTANCE_CONSTRAINT_REASON_MAP||'{}')};
  const pending=new Set(Object.keys(reasonMap));
  async function rejected(s,assignments,reason) {
    const beforeEvents=await events(s.sessionId);
    const result=await request(`/sessions/${s.sessionId}/commands`,{expectedRevision:s.revision,command:'override',proposalId:s.pendingProposal.proposalId,assignments,reason:'Acceptance invalid matching'},{status:422});
    assert.equal(result.payload.error.code,'INVALID_ASSIGNMENTS');
    assert.ok(result.payload.error.details?.violations?.[reason]>0);
    await unchanged(s,beforeEvents);return 5;
  }
  if(ready) {
    let s=await create('stable-50');s=await command(s,{command:'advance'});
    await evidence.check('constraint:duplicate-technician',()=>rejected(s,[{technicianId:'T1',machineId:'M1'},{technicianId:'T1',machineId:'M2'}],'duplicate_technician'));
    await evidence.check('constraint:duplicate-machine',()=>rejected(s,[{technicianId:'T1',machineId:'M1'},{technicianId:'T2',machineId:'M1'}],'duplicate_machine'));
    for(let i=0;i<97&&s.hour<48&&pending.size;i++) {
      if(s.status==='REVIEW') {
        for(const name of [...pending]) {
          const option=s.pendingProposal.options.find(o=>!o.allowed&&o.reasons.some(r=>reasonMap[name].includes(r)));
          if(option) {
            const reason=option.reasons.find(r=>reasonMap[name].includes(r));
            await evidence.check(`constraint:${name}`,()=>rejected(s,[{technicianId:option.technicianId,machineId:option.machineId}],reason));pending.delete(name);
          }
        }
        s=await commit(s);
      } else s=await command(s,{command:'advance'});
    }
    for(const name of pending)evidence.record(`constraint:${name}`,'BLOCKED',0,'DENIED_OPTION_ANCHOR_OR_REASON_MAPPING_MISSING');
    await evidence.check('constraint:wait',async()=>{
      let wait=await create('stable-50');wait=await command(wait,{command:'advance'});
      const next=await commit(wait,true);assert.equal(next.hour,wait.hour+1);assert.equal(next.revision,wait.revision+1);return 3;
    });
  } else for(const name of ['duplicate-technician','duplicate-machine',...pending,'wait'])evidence.record(`constraint:${name}`,'BLOCKED',0,'STAGING_NOT_READY');
  await evidence.check('role-owner-scope',async()=>{
    if(!ready)throw new Blocked('STAGING_NOT_READY');
    const viewer=await login('VIEWER'),s=await create('stable-50');
    const hidden=await request(`/sessions/${s.sessionId}`,undefined,{auth:viewer,status:404});assert.equal(hidden.payload.error.code,'SC_MATCHPPO_SESSION_NOT_FOUND');
    await request(`/sessions/${s.sessionId}/commands`,{command:'advance',expectedRevision:s.revision},{auth:viewer,status:403});
    await request(`/sessions/${s.sessionId}`,undefined,{auth:{},status:401});
    return 3;
  });
  const resumeIndex=process.argv.indexOf('--resume');
  await evidence.check('owner-runtime-restart',async()=>{
    if(!ready)throw new Blocked('STAGING_NOT_READY');
    if(resumeIndex<0)throw new Blocked('OWNER_RESTART_AND_RESUME_REQUIRED');
    const saved=JSON.parse(readFileSync(process.argv[resumeIndex+1],'utf8'));
    assert.equal(saved.releaseId,evidence.data.releaseId);
    let s=await read(saved.session.sessionId);assert.deepEqual(s,saved.session);const hour=s.hour;
    if(s.status!=='REVIEW')s=await command(s,{command:'advance'});
    if(s.status==='REVIEW')s=await commit(s);
    assert.equal(s.hour,hour+1);return 3;
  });
  for(const [id,reason] of [
    ['source-audit-and-db-atomicity','BACKEND_READ_ONLY_DB_AUDIT_ADAPTER_REQUIRED'],
    ['runtime-timeout-and-release-unavailable','OWNER_CONTROLLED_FAULT_WINDOW_REQUIRED'],
    ['browser-operational-flow-2d-3d-webgl','FRONTEND_SC_MATCHPPO_UI_NOT_PUBLISHED'],
    ['browser-two-tabs-and-lost-response','FRONTEND_SC_MATCHPPO_UI_NOT_PUBLISHED'],
    ['legacy-jcst-joint-direct-links','INTEGRATED_FRONTEND_ROUTES_REQUIRED'],
    ['fresh-and-legacy-session-upgrade','BACKEND_SC_MATCHPPO_MIGRATION_NOT_PUBLISHED']
  ])evidence.record(id,'BLOCKED',0,reason);
} catch(error) {
  evidence.record('harness-interruption-or-unexpected-failure','FAILED',0,abort.signal.aborted?'CANCELLED_OR_DEADLINE':'UNEXPECTED_HARNESS_FAILURE');
} finally {clearTimeout(deadline);evidence.finish();}
console.log(JSON.stringify({scope:evidence.data.scope,status:evidence.data.status,cases:evidence.data.cases}));
process.exitCode=evidence.data.status==='PASSED'?0:evidence.data.status==='BLOCKED'?2:1;
