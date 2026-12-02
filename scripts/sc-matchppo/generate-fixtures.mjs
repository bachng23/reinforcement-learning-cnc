// Synthetic transport examples only; never imported by the real-service harness.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../../',import.meta.url));
const dir=path.join(root,'contracts/sc-matchppo-acceptance');
const require=createRequire(import.meta.url);
function producer(file) {
  const module={exports:{}};
  runInNewContext(readFileSync(path.join(dir,file),'utf8'),{module,Buffer,structuredClone,
    require: name => name==='node:crypto'?require(name):name==='../../src/research/artifact-store'?require('../../backend/src/research/artifact-store.js'):(()=>{throw Error('Unexpected producer import');})()}, {timeout:2000});
  return module.exports;
}
const f=producer('producer-fixture.cjs'), p=producer('producer-public.cjs');
const sessionId='10000000-0000-4000-8000-000000000001';
const date=new Date('2026-12-02T00:00:00.000Z'), scenario={preset:'dropout-50',seed:991234321};
const actions=h=>Array.from({length:h},(_,i)=>f.recommend(i));
function at(hour,status='RUNNING',preset='dropout-50') {
  const input={...scenario,preset}, raw=f.snapshot(input,actions(hour));
  return p.session({id:sessionId,revision:2*hour+(status==='REVIEW'?1:0),status,hour,preset,seed:991234321n,reviewMode:'MANUAL',releaseId:f.releaseId,
    observationJson:p.observation(sessionId,raw.observation),proposalJson:status==='REVIEW'?{public:p.proposal(sessionId,f.proposal(raw,actions(hour)))}:null,createdAt:date,updatedAt:date});
}
const fixtures={};
const response=(name,schema,data,status=200)=>fixtures[name]={kind:'response',schema,status,payload:{success:true,data}};
response('new-session','Session',at(0),201);
response('running','Session',at(1));
response('review','Session',at(1,'REVIEW'));
response('complete','Session',at(96,'COMPLETE'));
response('dropout-hour-48','Session',at(48));
response('stable-hour-48','Session',at(48,'RUNNING','stable-50'));
response('cm-completed','Session',at(3));
response('pm-completed','Session',at(4));
response('busy-review','Session',at(2,'REVIEW'));
const capabilities={name:'SC-MatchPPO',available:true,releaseId:f.releaseId,stepSeconds:3600,hours:96,policies:['sc-matchppo','dynamic-priority'],
  presets:[{id:'stable-50',initialCoverage:0.5,dropoutHour:null,dropoutCoverage:null},{id:'dropout-50',initialCoverage:0.5,dropoutHour:48,dropoutCoverage:1/6}]};
response('capabilities','Capabilities',capabilities);
response('capabilities-unavailable','Capabilities',{...capabilities,available:false,releaseId:null,reason:{code:'SC_MATCHPPO_NOT_CONFIGURED'}});
const constrained=at(2,'REVIEW');
for(const [technicianId,machineId,reason] of [['T2','M2','skill_mismatch'],['T1','M2','technician_busy'],['T2','M24','shift_overflow'],['T3','M20','pm_ineligible_age']]) {
  const option=constrained.pendingProposal.options.find(o=>o.technicianId===technicianId&&o.machineId===machineId);
  Object.assign(option,{allowed:false,reasons:[reason]});
}
response('constraint-options','Session',constrained);
for(const [name,status,code,details] of [
  ['stale',409,'SC_MATCHPPO_STALE'],['proposal-stale',409,'PROPOSAL_MISMATCH'],
  ['unauthorized',401,'UNAUTHORIZED'],['forbidden',403,'FORBIDDEN'],['owner-hidden',404,'SC_MATCHPPO_SESSION_NOT_FOUND'],
  ['timeout',504,'SC_MATCHPPO_TIMEOUT'],['release-unavailable',503,'SC_MATCHPPO_RELEASE_UNAVAILABLE'],
  ['horizon-complete',409,'SIMULATION_COMPLETE'],['key-conflict',409,'SC_MATCHPPO_KEY_CONFLICT'],
  ...['duplicate_technician','duplicate_machine','skill_mismatch','technician_busy','shift_overflow','pm_ineligible_age'].map(reason=>[reason,422,'INVALID_ASSIGNMENTS',{violations:{[reason]:1}}])
]) fixtures[name]={kind:'error',status,payload:{success:false,error:{code,message:'Synthetic acceptance example',...(details?{details}:{})},requestId:'synthetic-fixture-request'}};
const steps=f.run(scenario,actions(4)).steps;
const events=steps.flatMap(s=>s.events).map((e,i)=>({...p.event(sessionId,e),sequence:i+1}));
response('events','EventPage',{sessionId,revision:8,hour:4,stepSeconds:3600,items:events,nextCursor:null});
response('events-page-1','EventPage',{sessionId,revision:8,hour:4,stepSeconds:3600,items:events.slice(0,2),nextCursor:'synthetic-cursor-not-for-real-API'});
response('events-page-2','EventPage',{sessionId,revision:8,hour:4,stepSeconds:3600,items:events.slice(2),nextCursor:null});
response('machine-history','MachineHistory',{sessionId,revision:8,hour:4,stepSeconds:3600,items:Array.from({length:5},(_,hour)=>{
  const o=at(hour).observation;return {hour,machine:o.machines[0],activeJobs:o.activeJobs.filter(j=>j.machineId==='M1'),eventIds:events.filter(e=>e.hour===hour&&e.machineId==='M1').map(e=>e.id)};
}),nextCursor:null});
const compare=f.comparison(scenario,[],4);
response('compare','Analysis',{analysisId:'10000000-0000-4000-8000-000000000002',sessionId,sourceRevision:3,sourceHour:1,kind:'COMPARE',...scenario,
  releaseId:f.releaseId,requestedHours:4,startHour:0,endHour:4,costUnit:'SIMULATION_COST_UNITS',primary:p.lane(`${sessionId}:compare:primary`,compare.primary),baseline:p.lane(`${sessionId}:compare:baseline`,compare.baseline)},201);
for(const [name,alternate] of [['what-if-equal',f.recommend(1)],['what-if-wait',[]]]){
  const trial=f.comparison(scenario,actions(1),4,alternate);
  response(name,'Analysis',{analysisId:'10000000-0000-4000-8000-000000000003',sessionId,sourceRevision:3,sourceHour:1,kind:'WHAT_IF',...scenario,
    releaseId:f.releaseId,requestedHours:4,startHour:1,endHour:5,costUnit:'SIMULATION_COST_UNITS',primary:p.lane(`${sessionId}:${name}:primary`,trial.primary),baseline:p.lane(`${sessionId}:${name}:baseline`,trial.baseline)},201);
}
fixtures['create-request']={kind:'request',schema:'CreateSession',payload:{...scenario,reviewMode:'MANUAL'}};
fixtures['approve-request']={kind:'request',schema:'Command',payload:{command:'approve',expectedRevision:3,proposalId:fixtures.review.payload.data.pendingProposal.proposalId,reason:'Reviewed assignment'}};
fixtures['wait-request']={kind:'request',schema:'Command',payload:{command:'override',expectedRevision:3,proposalId:fixtures.review.payload.data.pendingProposal.proposalId,assignments:[],reason:'Wait for the next hour'}};
const out=path.join(dir,'fixtures');mkdirSync(out,{recursive:true});
const manifest={version:1,evidence:'SYNTHETIC_CONTRACT_ONLY_NOT_RUNTIME_OR_STAGING_ACCEPTANCE',
  reasonCodeStatus:'skill_mismatch/technician_busy are provisional UI examples pending private validator evidence',
  producerSha:JSON.parse(readFileSync(path.join(dir,'provenance.json'))).producerSha,cases:Object.keys(fixtures)};
const outputs={'manifest.json':manifest,...Object.fromEntries(Object.entries(fixtures).map(([k,v])=>[`fixtures/${k}.json`,v]))};
for(const [name,value] of Object.entries(outputs)) {
  const text=JSON.stringify(value,null,2)+'\n',target=path.join(dir,name);
  if(process.argv.includes('--check')) {if(readFileSync(target,'utf8').replace(/\r\n/g,'\n')!==text)throw Error(`Fixture drift: ${name}`);}
  else writeFileSync(target,text);
}
console.log(`${Object.keys(fixtures).length} synthetic contract cases ${process.argv.includes('--check')?'verified':'generated'}`);
