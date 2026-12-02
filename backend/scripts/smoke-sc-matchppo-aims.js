// Authenticated AIMS staging acceptance. Never reads private checkpoint paths or
// logs tokens/runtime refs. No automatic restart of owner-managed services.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
async function main() {
  if (!process.env.AIMS_API_URL || !process.env.AIMS_ACCESS_TOKEN) {
    console.error('BLOCKED: set AIMS_API_URL (origin) and AIMS_ACCESS_TOKEN for a staging test account'); process.exitCode=2; return;
  }
  const origin=new URL(process.env.AIMS_API_URL);
  if(!['http:','https:'].includes(origin.protocol)||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash)throw Error('INVALID_AIMS_ORIGIN');
  const flag=name=>{const index=process.argv.indexOf(name);return index<0?undefined:process.argv[index+1];};
  const hours=Number(flag('--hours')??96);if(!Number.isInteger(hours)||hours<2||hours>96)throw Error('INVALID_HOURS');
  const output=path.resolve(flag('--out')??'artifacts/sc-matchppo-staging.json');
  const base=new URL('/api/v1/research/sc-matchppo',origin).toString();
  async function request(suffix,body,key=randomUUID(),expected=200){
    const r=await fetch(base+suffix,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+process.env.AIMS_ACCESS_TOKEN,'Content-Type':'application/json','Idempotency-Key':key},
      body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(180000)});
    const json=await r.json();if(r.status!==expected)throw Error(json.error?.code??'UNEXPECTED_HTTP_STATUS');return json.data;
  }
  const cap=await request('/capabilities');assert.equal(cap.available,true);
  let s;
  if(flag('--resume')){
    const checkpoint=JSON.parse(fs.readFileSync(flag('--resume'),'utf8'));
    s=await request('/sessions/'+checkpoint.sessionId);
    assert.equal(s.revision,checkpoint.revision);assert.equal(s.hour,checkpoint.hour);assert.equal(s.releaseId,checkpoint.releaseId);
  }else{
    const preset=flag('--preset')??'dropout-50';if(!['stable-50','dropout-50'].includes(preset))throw Error('INVALID_PRESET');
    const input={preset,seed:991234321,reviewMode:'MANUAL'},key=randomUUID();
    s=await request('/sessions',input,key,201);assert.deepEqual(await request('/sessions',input,key,201),s);
    assert.equal(s.hour,0);assert.equal(s.observation.machines.length,24);
  }
  const id=s.sessionId,command=async body=>request(`/sessions/${id}/commands`,{expectedRevision:s.revision,...body});
  let sawCompletion=false,sawDropout=false,sawOverride=false,trialDone=false;const committed=[];
  while(s.hour<hours&&s.status!=='COMPLETE'){
    if(s.status==='RUNNING'){const oldHour=s.hour;s=await command({command:'advance'});assert.equal(s.hour,oldHour);assert.equal(s.status,'REVIEW');}
    const proposal=s.pendingProposal;
    if(!trialDone){
      const before=await request('/sessions/'+id),assignments=proposal.assignments.map(({technicianId,machineId})=>({technicianId,machineId}));
      const trial=await request(`/sessions/${id}/what-if`,{expectedRevision:s.revision,proposalId:proposal.proposalId,assignments,hours:2},randomUUID(),201);
      assert.equal(trial.primary.policy,'sc-matchppo');assert.equal(trial.baseline.policy,'sc-matchppo');assert.deepEqual(trial.primary.windowMetrics,trial.baseline.windowMetrics);
      assert.deepEqual(await request('/sessions/'+id),before);trialDone=true;
    }
    const beforeHour=s.hour,body={expectedRevision:s.revision,command:sawOverride?'approve':'override',proposalId:proposal.proposalId,reason:'Staging acceptance matching',
      ...(!sawOverride?{assignments:proposal.assignments.map(({technicianId,machineId})=>({technicianId,machineId}))}:{})};
    const identity=randomUUID(),first=await request(`/sessions/${id}/commands`,body,identity);s=first;sawOverride=true;
    assert.equal(s.hour,beforeHour+1);committed.push({body,identity,response:first});
    if(!sawCompletion)for(const type of ['PM_COMPLETED','CM_COMPLETED']){
      const history=await request(`/sessions/${id}/events?limit=1&type=${type}`);sawCompletion ||= history.items.length>0;
    }
    if(s.preset==='dropout-50'&&s.hour>=48){sawDropout=true;assert.equal(s.observation.machines.filter(m=>m.sensorStatus==='AVAILABLE').length,4);assert(s.observation.machines.filter(m=>m.sensorStatus==='DROPOUT').every(m=>m.sensor===null));}
    if(process.argv.includes('--before-restart')&&s.hour>=2)break;
  }
  if(committed.length>1){const old=committed[0];assert.deepEqual(await request(`/sessions/${id}/commands`,old.body,old.identity),old.response);}
  assert.deepEqual(await request('/sessions/'+id),s);
  let comparison;
  if(!process.argv.includes('--before-restart')){
    comparison=await request(`/sessions/${id}/comparisons`,{expectedRevision:s.revision,hours},randomUUID(),201);
    assert.equal(comparison.startHour,0);assert.equal(comparison.endHour,hours);assert.equal(comparison.primary.windowMetrics.hours,hours);
    assert.equal(comparison.baseline.policy,'dynamic-priority');assert.deepEqual(await request('/sessions/'+id),s);
    if(!sawCompletion)throw Error('ACCEPTANCE_INCOMPLETE_NO_PM_CM_COMPLETION');
    if(s.preset==='dropout-50'&&hours>=48&&!sawDropout)throw Error('ACCEPTANCE_INCOMPLETE_NO_DROPOUT');
  }
  const report={evidence:'AIMS_STAGING_AUTHENTICATED_HTTP_OWNER_RUNTIME',sessionId:id,revision:s.revision,hour:s.hour,releaseId:s.releaseId,preset:s.preset,seed:s.seed,
    completionObserved:sawCompletion,dropoutObserved:sawDropout,overrideObserved:sawOverride,whatIfVerified:trialDone,restartPhase:process.argv.includes('--before-restart')?'OWNER_RESTART_REQUIRED':flag('--resume')?'RESUMED_AFTER_OWNER_RESTART':'NOT_EXERCISED',
    ...(comparison?{comparison:{startHour:comparison.startHour,endHour:comparison.endHour,primary:comparison.primary.windowMetrics,baseline:comparison.baseline.windowMetrics}}:{})};
  fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({sessionId:id,revision:s.revision,hour:s.hour,releaseId:s.releaseId,report:output}));
}
main().catch(e=>{console.error('STAGING_CHECK_FAILED: '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'ASSERTION_OR_CONNECTION_FAILURE'));process.exitCode=1;});
