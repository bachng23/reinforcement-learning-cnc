// Owner-operated, authenticated real runtime only. No fixture imports or fallback.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {report,Blocked} from '../../tests/sc-matchppo-acceptance/lib/evidence.mjs';
import {root,validate} from '../../tests/sc-matchppo-acceptance/lib/contract.mjs';
import {trace,compareTrace,tolerance} from '../../tests/sc-matchppo-acceptance/lib/trace.mjs';
const require=createRequire(import.meta.url);
const {createSCMatchPPOClient}=require('../../backend/src/research/sc-matchppo-client.js');
const evidence=report('runtime-catalogue');
const required=['SC_MATCHPPO_URL','SC_MATCHPPO_SERVICE_TOKEN','SC_ACCEPTANCE_EXPECTED_RELEASE_ID'];
const missing=required.some(k=>!process.env[k]);
const exportIndex=process.argv.indexOf('--export-private');
const exportDir=exportIndex<0?null:process.argv[exportIndex+1];
if(exportIndex>=0&&!exportDir)throw Error('Private export directory required');
if(exportDir){
  const rel=path.relative(root,path.resolve(exportDir));
  if(!(rel==='..'||rel.startsWith(`..${path.sep}`)||path.isAbsolute(rel)))throw Error('Private traces must be exported outside the repository');
  let ancestor=path.resolve(exportDir);
  while(!existsSync(ancestor)&&path.dirname(ancestor)!==ancestor)ancestor=path.dirname(ancestor);
  const inGit=spawnSync('git',['-C',ancestor,'rev-parse','--is-inside-work-tree'],{encoding:'utf8',windowsHide:true});
  if(inGit.status===0&&inGit.stdout.trim()==='true')throw Error('Private traces must not be exported inside any Git worktree');
  mkdirSync(exportDir,{recursive:true});
}
let client,capabilities;
for(const preset of ['stable-50','dropout-50']) {
  let actual;
  await evidence.check(`${preset}:catalogue`,async()=>{
    if(missing)throw new Blocked('OWNER_RUNTIME_CONFIGURATION_MISSING');
    client??=createSCMatchPPOClient({timeoutMs:120000});
    capabilities??=await client.capabilities();
    assert.equal(capabilities.name,'SC-MatchPPO');assert.equal(capabilities.releaseId,process.env.SC_ACCEPTANCE_EXPECTED_RELEASE_ID);
    if(/^sc-matchppo-a{64}$/.test(capabilities.releaseId))throw new Blocked('SYNTHETIC_RELEASE_NOT_ACCEPTED');
    evidence.data.releaseId=capabilities.releaseId;
    const first=await client.create({preset,seed:991234321});
    assert.equal(first.releaseId,capabilities.releaseId);assert.equal(first.observation.hour,0);
    validate('Observation',first.observation);
    const instrumented=first.observation.machines.filter(m=>m.sensorStatus==='AVAILABLE').map(m=>m.id);
    assert.equal(instrumented.length,12);assert.equal(first.observation.machines.length,24);
    assert.equal(new Set(first.observation.machines.map(m=>m.lineId)).size,4);assert.equal(first.observation.technicians.length,3);
    const proposal=await client.propose(first.snapshotRef);
    assert.equal(proposal.options.length,72);assert.equal(proposal.hour,0);
    const result=await client.compare(first.snapshotRef,{hours:96});
    assert.equal(result.releaseId,capabilities.releaseId);assert.deepEqual(result.scenario,{preset,seed:991234321});
    assert.equal(result.startHour,0);assert.equal(result.endHour,96);
    const counts=[];
    for(const lane of [result.primary,result.baseline]) {
      assert.equal(lane.steps.length,96);assert.deepEqual(lane.steps.map(s=>s.hour),Array.from({length:96},(_,i)=>i));
      assert.equal(lane.observation.hour,96);assert.equal(lane.observation.complete,true);
      validate('Observation',lane.observation);validate('Metrics',lane.windowMetrics);
      const lost=lane.steps.flatMap(s=>s.events).filter(e=>e.type==='SENSOR_LOST');
      assert.equal(lost.length,preset==='dropout-50'?8:0);assert.equal(new Set(lost.map(e=>e.machineId)).size,lost.length);
      assert.ok(lost.every(e=>e.hour===48&&instrumented.includes(e.machineId)));
      assert.equal(lane.observation.machines.filter(m=>m.sensorStatus==='AVAILABLE').length,preset==='dropout-50'?4:12);
      const completed=lane.steps.flatMap(s=>s.events).filter(e=>['PM_COMPLETED','CM_COMPLETED'].includes(e.type));
      assert.ok(completed.length>0,'Catalogue needs an actual completed job');
      counts.push({policy:lane.policy,completedJobs:completed.length,sensorLoss:lost.length,
        firstCompletion:{hour:completed[0].hour,machineId:completed[0].machineId,technicianId:completed[0].technicianId}});
    }
    assert.equal(result.primary.policy,'sc-matchppo');assert.equal(result.baseline.policy,'dynamic-priority');
    assert.deepEqual(await client.read(first.snapshotRef),first);
    actual=trace(result);
    if(exportDir)writeFileSync(path.join(exportDir,`${preset}.json`),JSON.stringify(actual,null,2)+'\n',{mode:0o600});
    evidence.data.catalogue??=[];
    evidence.data.catalogue.push({preset,seed:991234321,releaseId:capabilities.releaseId,horizonHours:96,
      expected:{initialSensors:12,finalSensors:preset==='dropout-50'?4:12,dropoutHour:preset==='dropout-50'?48:null},
      actual:{initialSensors:instrumented.length,lanes:counts},
      constraintAnchor:{hour:proposal.hour,deniedOptions:proposal.options.filter(o=>!o.allowed).length},
      traceSha256:createHash('sha256').update(JSON.stringify(actual)).digest('hex')});
    return 30;
  });
  await evidence.check(`${preset}:owner-reference`,async()=>{
    if(!actual)throw new Blocked('RUNTIME_CATALOGUE_NOT_VERIFIED');
    if(!process.env.SC_ACCEPTANCE_REFERENCE_DIR)throw new Blocked('OWNER_REFERENCE_TRACE_MISSING');
    const bytes=readFileSync(path.join(process.env.SC_ACCEPTANCE_REFERENCE_DIR,`${preset}.json`));
    const reference=JSON.parse(bytes);
    if(reference.version!=='aims-sc-matchppo-trace/1')throw new Blocked('REFERENCE_MISSING_HOURLY_EVENT_ID_EVIDENCE');
    const assertions=compareTrace(actual,reference);
    evidence.data.referenceHashes??={};evidence.data.referenceHashes[preset]=createHash('sha256').update(bytes).digest('hex');
    evidence.data.floatTolerance=tolerance;
    return assertions;
  });
}
console.log(JSON.stringify({scope:evidence.data.scope,status:evidence.finish(),cases:evidence.data.cases}));
process.exitCode=evidence.data.status==='PASSED'?0:evidence.data.status==='BLOCKED'?2:1;
