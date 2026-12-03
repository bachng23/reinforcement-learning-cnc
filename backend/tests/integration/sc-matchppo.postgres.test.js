const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const prisma = require('../../src/config/prisma');
const app = require('../../src/app');
const { startFixture } = require('../helpers/sc-matchppo-fixture-server');
const fixture = require('../helpers/sc-matchppo-fixture');
let server,base,remote;const users={};
const originalEnv={};
const keys=['SC_MATCHPPO_URL','SC_MATCHPPO_SERVICE_TOKEN','SC_MATCHPPO_TIMEOUT_MS','SC_MATCHPPO_RELEASE_ID'];
const key=()=>randomUUID();
async function req(path,{user=users.owner,body,identity=key()}={}){
  const response=await fetch(base+'/api/v1/research/sc-matchppo'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','Idempotency-Key':identity,
    ...(user?{Authorization:'Bearer '+jwt.sign({id:user.id,role:'ADMIN'},process.env.JWT_SECRET)}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,body:await response.json(),cache:response.headers.get('Cache-Control'),replayed:response.headers.get('Idempotency-Replayed')};
}
const create=(options={})=>req('/sessions',{body:{preset:'dropout-50',seed:991234321,reviewMode:'MANUAL'},...options});
const command=(s,body={command:'advance'},options={})=>req(`/sessions/${s.sessionId}/commands`,{body:{expectedRevision:s.revision,...body},...options});
async function newSession(mode='MANUAL',user=users.owner){const r=await create({user,body:{preset:'dropout-50',reviewMode:mode}});expect(r.status).toBe(201);return r.body.data;}
async function review(s){const r=await command(s);expect(r.status).toBe(200);expect(r.body.data.status).toBe('REVIEW');return r.body.data;}
async function approve(s,options={}){return command(s,{command:'approve',proposalId:s.pendingProposal.proposalId,reason:'Confirm matching'},options);}
async function advance(s){const r=s.reviewMode==='AUTO'?await command(s):await approve(await review(s));expect(r.status).toBe(200);return r.body.data;}
beforeAll(async()=>{
  for(const k of keys)originalEnv[k]=process.env[k];
  remote=await startFixture();process.env.SC_MATCHPPO_URL=remote.url;process.env.SC_MATCHPPO_SERVICE_TOKEN=remote.token;process.env.SC_MATCHPPO_TIMEOUT_MS='1000';delete process.env.SC_MATCHPPO_RELEASE_ID;
  for(const [name,role,active] of [['owner','ENGINEER',true],['other','ENGINEER',true],['admin','ADMIN',true],['viewer','VIEWER',true],['operator','OPERATOR',true],['inactive','ADMIN',false]])
    users[name]=await prisma.user.create({data:{username:'sc-'+key(),passwordHash:'test-only',role,active}});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base=`http://127.0.0.1:${server.address().port}`;
});
afterEach(()=>{remote.state.before=null;remote.state.transform=null;process.env.SC_MATCHPPO_SERVICE_TOKEN=remote.token;delete process.env.SC_MATCHPPO_RELEASE_ID;});
afterAll(async()=>{if(server)await new Promise(r=>server.close(r));await remote?.close();for(const k of keys)if(originalEnv[k]===undefined)delete process.env[k];else process.env[k]=originalEnv[k];await prisma.$disconnect();});

test('capabilities, role, owner scope, strict request validation and no-store',async()=>{
  expect((await req('/capabilities'))).toMatchObject({status:200,cache:'no-store'});
  expect((await req('/capabilities')).body.data).toMatchObject({available:true,releaseId:fixture.releaseId,stepSeconds:3600,hours:96});
  for(const user of [users.viewer,users.operator])expect((await create({user})).status).toBe(403);
  expect((await create({user:users.inactive})).status).toBe(401);expect((await create({user:null})).status).toBe(401);
  expect((await create({body:{preset:'stable-50',seed:true}})).status).toBe(400);
  expect((await create({body:{preset:'stable-50',snapshotRef:'a'.repeat(64)}})).status).toBe(400);
  const s=await newSession();expect((await req('/sessions/'+s.sessionId,{user:users.other})).status).toBe(404);
  expect((await req('/sessions/'+s.sessionId,{user:users.admin})).status).toBe(200);
  for(const path of [`/sessions/${s.sessionId}/events`,`/sessions/${s.sessionId}/machines/M1/history`])expect((await req(path,{user:users.other})).status).toBe(404);
  for(const suffix of ['comparisons','what-if'])expect((await req(`/sessions/${s.sessionId}/${suffix}`,{user:users.other,body:suffix==='comparisons'?{expectedRevision:0,hours:2}:{expectedRevision:0,proposalId:'scp1_invalid',assignments:[],hours:1}})).status).toBe(404);
});

test('independent AIMS identities for shared runtime ref; original create receipt survives later commands',async()=>{
  const identity=key(),a=await create({identity}),b=await create();expect(a.status).toBe(201);expect(b.status).toBe(201);
  expect(a.body.data.sessionId).not.toBe(b.body.data.sessionId);
  const rows=await prisma.scMatchPpoSession.findMany({where:{id:{in:[a.body.data.sessionId,b.body.data.sessionId]}}});expect(rows[0].snapshotRef).toBe(rows[1].snapshotRef);
  await advance(a.body.data);
  const repeated=await create({identity});expect(repeated.body).toEqual(a.body);expect(repeated.replayed).toBe('true');
  expect((await create({identity,body:{preset:'stable-50'}})).body.error.code).toBe('SC_MATCHPPO_KEY_CONFLICT');
  expect(JSON.stringify(a.body)).not.toMatch(/snapshotRef|SERVICE_TOKEN/);
});

test('MANUAL opens review at same hour; approve/override record proposed and selected plans; WAIT advances',async()=>{
  let s=await newSession();s=await review(s);expect(s.hour).toBe(0);expect(s.revision).toBe(1);expect(s.pendingProposal.assignments).toEqual([]);
  expect((await command(s)).body.error.code).toBe('SC_MATCHPPO_REVIEW_REQUIRED');
  const r=await approve(s);expect(r.status).toBe(200);s=r.body.data;expect(s.hour).toBe(1);expect(s.pendingProposal).toBeNull();
  s=await review(s);expect(s.pendingProposal.assignments[0]).toMatchObject({technicianId:'T1',machineId:'M1',kind:'CM'});
  const overridden=await command(s,{command:'override',proposalId:s.pendingProposal.proposalId,assignments:[],reason:'Choose WAIT'});expect(overridden.status).toBe(200);
  const decision=await prisma.scMatchPpoDecision.findUnique({where:{sessionId_revision:{sessionId:s.sessionId,revision:overridden.body.data.revision}}});
  expect(decision.source).toBe('OVERRIDE');expect(decision.proposedJson).toHaveLength(1);expect(decision.selectedJson).toEqual([]);
  const automatic=await newSession('AUTO'),auto=await advance(automatic);expect(auto.hour).toBe(1);expect(auto.revision).toBe(1);
  expect((await prisma.scMatchPpoDecision.findFirst({where:{sessionId:auto.sessionId}})).source).toBe('AUTO');
});

test('invalid matching and stale/wrong-session proposal preserve revision, pending and audit',async()=>{
  const s=await review(await newSession()),other=await review(await newSession()),before=await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}}),audit=await prisma.auditLog.count();
  const invalid=await command(s,{command:'override',proposalId:s.pendingProposal.proposalId,assignments:[{technicianId:'T1',machineId:'M24'}],reason:'Invalid skill'});
  expect(invalid.status).toBe(422);expect(invalid.body.error.details).toEqual({violations:{skill_mismatch:1}});expect(JSON.stringify(invalid.body)).not.toMatch(/never-share|token|privatePath/);
  expect((await command(s,{command:'approve',proposalId:other.pendingProposal.proposalId,reason:'Other proposal'})).status).toBe(409);
  expect((await command(s,{command:'override',proposalId:s.pendingProposal.proposalId,assignments:[{technicianId:'T1',machineId:'M1'},{technicianId:'T1',machineId:'M2'}],reason:'Duplicate'})).status).toBe(422);
  expect((await command({...s,revision:0})).body.error.code).toBe('SC_MATCHPPO_STALE');
  expect(await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}})).toEqual(before);expect(await prisma.auditLog.count()).toBe(audit);
});

test('same key concurrent commands replay once; distinct commands on one revision have one winner',async()=>{
  let s=await newSession('AUTO'),identity=key();
  const same=await Promise.all([command(s,undefined,{identity}),command(s,undefined,{identity})]);expect(same.map(r=>r.status)).toEqual([200,200]);expect(same[0].body).toEqual(same[1].body);
  s=same[0].body.data;const race=await Promise.all([command(s),command(s)]);expect(race.map(r=>r.status).sort()).toEqual([200,409]);
  expect(await prisma.scMatchPpoDecision.count({where:{sessionId:s.sessionId}})).toBe(2);
});

test('receipt replay after a new command returns original observation and event IDs',async()=>{
  let s=await newSession('AUTO'),identity=key(),first=await command(s,undefined,{identity});
  const old=s;s=await advance(first.body.data);expect(s.hour).toBe(2);
  expect((await command(old,undefined,{identity})).body).toEqual(first.body);
  expect((await command(old,{command:'advance',expectedRevision:99},{identity})).status).toBe(409);
});

test('event pagination stable through equal hours, filters, fixed watermark, invalid and scoped cursors',async()=>{
  let s=await newSession('AUTO');for(let i=0;i<4;i++)s=await advance(s);
  const raw=await prisma.scMatchPpoEvent.findMany({where:{sessionId:s.sessionId},orderBy:{sequence:'asc'}});expect(raw.length).toBeGreaterThan(3);
  const first=await req(`/sessions/${s.sessionId}/events?limit=1`),ids=[first.body.data.items[0].id];let cursor=first.body.data.nextCursor;
  const other=await newSession('AUTO');
  expect((await req(`/sessions/${other.sessionId}/events?cursor=${cursor}`)).status).toBe(400);
  expect((await req(`/sessions/${s.sessionId}/events?machineId=M1&cursor=${cursor}`)).status).toBe(400);
  s=await advance(s);
  while(cursor){const r=await req(`/sessions/${s.sessionId}/events?limit=1&cursor=${cursor}`);expect(r.status).toBe(200);ids.push(...r.body.data.items.map(e=>e.id));cursor=r.body.data.nextCursor;}
  expect(ids).toEqual(raw.map(r=>r.eventId));expect(new Set(ids).size).toBe(ids.length);
  const filtered=await req(`/sessions/${s.sessionId}/events?machineId=M1&type=CM_STARTED`);expect(filtered.body.data.items.every(e=>e.machineId==='M1'&&e.type==='CM_STARTED')).toBe(true);
  for(const q of ['cursor=bad','limit=0','limit=101','limit=2&limit=2','foo=1'])expect((await req(`/sessions/${s.sessionId}/events?${q}`)).status).toBe(400);
});

test('machine history is public hourly state, scoped jobs/events and true null sensor gaps',async()=>{
  let s=await newSession('AUTO');for(let i=0;i<4;i++)s=await advance(s);
  let cursor=null,items=[];do{const r=await req(`/sessions/${s.sessionId}/machines/M1/history?limit=2${cursor?'&cursor='+cursor:''}`);expect(r.status).toBe(200);items.push(...r.body.data.items);cursor=r.body.data.nextCursor;}while(cursor);
  expect(items.map(x=>x.hour)).toEqual([0,1,2,3,4]);expect(items[2].activeJobs[0].id).toMatch(/^sc1_/);expect(items[1].eventIds.length).toBeGreaterThan(0);
  const unsensed=await req(`/sessions/${s.sessionId}/machines/M24/history`);expect(unsensed.body.data.items.every(x=>x.machine.sensor===null&&x.machine.sensorStatus==='NOT_INSTRUMENTED')).toBe(true);
  expect((await req(`/sessions/${s.sessionId}/machines/M25/history`)).status).toBe(400);
});

test('machine history freezes events added later at the last visible hour', async () => {
  const s = await advance(await newSession('AUTO'));
  const history = `/sessions/${s.sessionId}/machines/M1/history`;
  const first = await req(history + '?limit=1');
  const cursor = first.body.data.nextCursor;
  expect(cursor).toBeTruthy();
  const before = await req(history + '?cursor=' + cursor);
  expect(before.status).toBe(200);
  expect(before.body.data.items).toHaveLength(1);
  const original = before.body.data.items[0];
  expect(original.hour).toBe(1);
  expect(original.eventIds).toHaveLength(1);

  await advance(s); // Starts CM on M1 at hour 1.
  const repeated = await req(history + '?cursor=' + cursor);
  expect(repeated.status).toBe(200);
  expect(repeated.body.data.items).toEqual([original]);
  const fresh = await req(history);
  expect(fresh.body.data.items.find(item => item.hour === 1).eventIds).toHaveLength(2);
});

test('Compare uses hour zero and window metrics; What-if preserves the live session, history and decision audit',async()=>{
  let s=await newSession('AUTO');for(let i=0;i<3;i++)s=await advance(s);
  const compare=await req(`/sessions/${s.sessionId}/comparisons`,{body:{expectedRevision:s.revision,hours:2}});expect(compare.status).toBe(201);
  expect(compare.body.data).toMatchObject({kind:'COMPARE',sourceHour:3,startHour:0,endHour:2,requestedHours:2});
  expect(compare.body.data.primary.windowMetrics.hours).toBe(2);expect(compare.body.data.baseline.policy).toBe('dynamic-priority');
  s=await review(await newSession());s=(await approve(s)).body.data;s=await review(s);
  const before=await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}}),observations=await prisma.scMatchPpoObservation.count({where:{sessionId:s.sessionId}}),audits=await prisma.auditLog.count({where:{entityId:s.sessionId}}),identity=key();
  const body={expectedRevision:s.revision,proposalId:s.pendingProposal.proposalId,assignments:[],hours:2};
  const trial=await req(`/sessions/${s.sessionId}/what-if`,{body,identity});expect(trial.status).toBe(201);
  expect(trial.body.data).toMatchObject({kind:'WHAT_IF',startHour:1,endHour:3});expect(trial.body.data.primary.policy).toBe('sc-matchppo');expect(trial.body.data.baseline.policy).toBe('sc-matchppo');
  expect(trial.body.data.primary.windowMetrics.hours).toBe(2);expect(trial.body.data.primary.observation.metrics.hours).toBe(3);
  expect(await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}})).toEqual(before);
  expect(await prisma.scMatchPpoObservation.count({where:{sessionId:s.sessionId}})).toBe(observations);expect(await prisma.auditLog.count({where:{entityId:s.sessionId}})).toBe(audits);
  expect((await req(`/sessions/${s.sessionId}/what-if`,{body,identity})).body).toEqual(trial.body);
});

test('malformed upstream data, failed runtime and release mismatch roll back without private details',async()=>{
  const s=await newSession('AUTO'),before=await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}}),receipts=await prisma.scMatchPpoReceipt.count();
  remote.state.transform=(payload,call)=>{if(call.path.endsWith('/advance'))payload.observation.machines[0].sensor=null;return payload;};
  expect((await command(s)).status).toBe(502);remote.state.transform=null;
  remote.state.before=()=>({status:409,body:{error:{code:'RELEASE_MISMATCH',path:'/private/checkpoint',token:'secret'}}});
  const failed=await command(s);expect(failed.status).toBe(503);expect(failed.body.error.code).toBe('SC_MATCHPPO_RELEASE_UNAVAILABLE');expect(JSON.stringify(failed.body)).not.toMatch(/private|secret/);
  expect(await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}})).toEqual(before);expect(await prisma.scMatchPpoReceipt.count()).toBe(receipts);
});

test('forced audit failure rolls back snapshot ref, observation, decision, events and receipt',async()=>{
  const s=await newSession('AUTO'),before=await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}});
  await prisma.$executeRawUnsafe(`CREATE FUNCTION sc_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='SC_MATCHPPO_DECISION_COMMITTED' THEN RAISE EXCEPTION 'forced'; END IF; RETURN NEW; END $$`);
  await prisma.$executeRawUnsafe('CREATE TRIGGER sc_test_fail BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION sc_test_fail()');
  try{expect((await command(s)).status).toBe(500);expect(await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}})).toEqual(before);
    expect(await prisma.scMatchPpoObservation.count({where:{sessionId:s.sessionId}})).toBe(1);expect(await prisma.scMatchPpoEvent.count({where:{sessionId:s.sessionId}})).toBe(0);expect(await prisma.scMatchPpoDecision.count({where:{sessionId:s.sessionId}})).toBe(0);
  }finally{await prisma.$executeRawUnsafe('DROP TRIGGER sc_test_fail ON audit_logs');await prisma.$executeRawUnsafe('DROP FUNCTION sc_test_fail()');}
});

test('GET reads never contact runtime or modify revision/history/audit; restart uses saved reference',async()=>{
  let s=await newSession('AUTO');s=await advance(s);const before=await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}}),audit=await prisma.auditLog.count();
  const count=remote.state.calls.length;
  for(const suffix of ['', '/events','/machines/M1/history'])expect((await req(`/sessions/${s.sessionId}${suffix}`)).status).toBe(200);
  expect(remote.state.calls.length).toBe(count);expect(await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}})).toEqual(before);expect(await prisma.auditLog.count()).toBe(audit);
  const snapshots=remote.state.snapshots;await remote.close();remote=await startFixture({snapshots});process.env.SC_MATCHPPO_URL=remote.url;
  expect((await req('/sessions/'+s.sessionId)).body.data.hour).toBe(1);expect((await advance(s)).hour).toBe(2);
});

test('DB role/active changes block replay and are rechecked after runtime preparation',async()=>{
  const identity=key(),created=await create({identity});expect(created.status).toBe(201);
  await prisma.user.update({where:{id:users.owner.id},data:{role:'VIEWER'}});expect((await create({identity})).status).toBe(403);
  await prisma.user.update({where:{id:users.owner.id},data:{role:'ENGINEER',active:false}});expect((await create({identity})).status).toBe(401);
  await prisma.user.update({where:{id:users.owner.id},data:{active:true}});
  const s=await newSession('AUTO');let changed=false;
  remote.state.before=async()=>{if(!changed){changed=true;await prisma.user.update({where:{id:users.owner.id},data:{role:'VIEWER'}});}return null;};
  expect((await command(s)).status).toBe(403);
  await prisma.user.update({where:{id:users.owner.id},data:{role:'ENGINEER'}});
});

test('96-hour AUTO run completes, dropout is null at hour 48, history and receipts remain immutable',async()=>{
  let s=await newSession('AUTO');for(let hour=0;hour<96;hour++){s=await advance(s);if(s.hour===48){expect(s.observation.machines.filter(m=>m.sensorStatus==='AVAILABLE')).toHaveLength(4);expect(s.observation.machines.filter(m=>m.sensorStatus==='DROPOUT').every(m=>m.sensor===null)).toBe(true);}}
  expect(s.status).toBe('COMPLETE');expect((await command(s)).body.error.code).toBe('SIMULATION_COMPLETE');
  expect(await prisma.scMatchPpoObservation.count({where:{sessionId:s.sessionId}})).toBe(97);
  const event=await prisma.scMatchPpoEvent.findFirst({where:{sessionId:s.sessionId}});
  await expect(prisma.scMatchPpoEvent.update({where:{sessionId_sequence:{sessionId:s.sessionId,sequence:event.sequence}},data:{type:'SENSOR_LOST'}})).rejects.toThrow();
  const receipt=await prisma.scMatchPpoReceipt.findFirst({where:{sessionId:s.sessionId}});
  await expect(prisma.scMatchPpoReceipt.delete({where:{id:receipt.id}})).rejects.toThrow();
},60000);

test('different manual approve/WAIT actions racing on one proposal commit only one child',async()=>{
  let s=await newSession();s=(await approve(await review(s))).body.data;s=await review(s);
  const results=await Promise.all([approve(s),command(s,{command:'override',proposalId:s.pendingProposal.proposalId,assignments:[],reason:'Alternative WAIT'})]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  const current=(await req('/sessions/'+s.sessionId)).body.data;expect(current.hour).toBe(2);expect(current.revision).toBe(s.revision+1);
  expect(await prisma.scMatchPpoObservation.count({where:{sessionId:s.sessionId}})).toBe(3);
  expect(await prisma.scMatchPpoDecision.count({where:{sessionId:s.sessionId,hour:1}})).toBe(1);
});

test('preview computed during another write fails its final revision fence',async()=>{
  const s=await newSession('AUTO');let release,entered;
  const gate=new Promise(r=>{release=r;}),started=new Promise(r=>{entered=r;});
  remote.state.before=async call=>{if(call.path.endsWith('/compare')){entered();await gate;}return null;};
  const trial=req(`/sessions/${s.sessionId}/comparisons`,{body:{expectedRevision:s.revision,hours:2}});
  await started;await advance(s);release();
  expect((await trial).body.error.code).toBe('SC_MATCHPPO_STALE');
  expect(await prisma.scMatchPpoAnalysis.count({where:{sessionId:s.sessionId}})).toBe(0);
});

test('timeout, service authentication and configuration failures remain distinct and sanitized',async()=>{
  const s=await newSession('AUTO');
  remote.state.before=async()=>{await new Promise(r=>setTimeout(r,1200));return null;};
  expect((await command(s)).body.error.code).toBe('SC_MATCHPPO_TIMEOUT');remote.state.before=null;
  process.env.SC_MATCHPPO_SERVICE_TOKEN='wrong';expect((await command(s)).status).toBe(503);
  delete process.env.SC_MATCHPPO_SERVICE_TOKEN;
  expect((await req('/capabilities')).body.data).toMatchObject({available:false,reason:{code:'SC_MATCHPPO_NOT_CONFIGURED'}});
  expect((await command(s)).status).toBe(503);
  expect((await prisma.scMatchPpoSession.findUnique({where:{id:s.sessionId}})).revision).toBe(0);
});

test('legacy JCST and research replay identifiers still resolve their original data',async()=>{
  const previousRelease = require('../../../ai_services/tests/fixtures/jcst-situations-runtime.json').healthy.runtime;
  const legacy = await prisma.demoSession.create({ data: {
    ownerId: users.owner.id, requestKey: key(), requestHash: 'b'.repeat(64), revision: 7, payloadJson: previousRelease,
  } });
  const token=jwt.sign({id:users.owner.id},process.env.JWT_SECRET),headers={Authorization:'Bearer '+token};
  const response=await fetch(base+'/api/v1/research/demo/sessions/'+legacy.id,{headers}),body=await response.json();
  expect(response.status).toBe(200);expect(body.data).toMatchObject({id:legacy.id,revision:7,source_commit:previousRelease.source_commit,primary:previousRelease.primary});
  expect((await fetch(base+'/api/v1/research/schema',{headers})).status).toBe(200);
  expect((await fetch(base+'/api/v1/research/openapi.yaml',{headers})).status).toBe(200);
});
