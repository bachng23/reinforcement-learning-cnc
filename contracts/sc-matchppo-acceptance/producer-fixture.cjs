// Synthetic public protocol fixture. NOT a learned checkpoint, physical engine,
// policy parity trace, or a production fallback. Used only by contract/API tests.
const { createHash } = require('node:crypto');
const { canonical } = require('../../src/research/artifact-store');
const hash = value => createHash('sha256').update(canonical(value)).digest('hex');
const releaseId = 'sc-matchppo-' + 'a'.repeat(64);
function metrics(steps) {
  const costs = Object.fromEntries(['pm','cm','machineDowntime','lineShutdown','setup','total'].map(k => [k, steps.reduce((v, s) => v + s.costs[k], 0)]));
  return { hours: steps.length, pmStarts: steps.reduce((n, s) => n+s.pmStarts, 0), cmStarts: steps.reduce((n, s) => n+s.cmStarts, 0),
    lineShutdownHours: steps.reduce((n,s) => n+s.lineShutdownHours,0), machineDowntimeHours: steps.reduce((n,s) => n+s.machineDowntimeHours,0),
    availability: steps.length ? steps.reduce((n,s) => n+s.availability,0)/steps.length : null, costs };
}
const pair = (technicianId, machineId) => ({ technicianId, machineId });
function recommend(hour, policy = 'sc-matchppo') { return policy === 'dynamic-priority' ? [] : hour === 1 ? [pair('T1','M1')] : hour === 3 ? [pair('T2','M8')] : []; }
function run(scenario, actions = [], policy = 'sc-matchppo') {
  const jobs = [], steps = []; let failed = false;
  const event = (id,hour,type,extra={}) => ({ id,hour,type,lineId:null,machineId:null,technicianId:null,jobId:null,incidentId:null,...extra });
  for (let hour=0;hour<actions.length;hour++) {
    const assignments = actions[hour].map(a => ({ ...a,kind: a.machineId === 'M1' && failed ? 'CM' : 'PM', durationHours: a.machineId === 'M1' && failed ? 2 : 1 }));
    const events = [];
    for (const a of assignments) {
      const job = { ...a,id:`job:${hour}:${a.machineId}`,startHour:hour,endHour:hour+a.durationHours,incidentId:a.kind==='CM'?'failure:1:M1':null };
      jobs.push(job); events.push(event(`${a.kind}_STARTED:${job.id}`,hour,`${a.kind}_STARTED`,{lineId:a.machineId==='M1'?'L1':'L2',machineId:a.machineId,technicianId:a.technicianId,jobId:job.id,incidentId:job.incidentId}));
    }
    if(hour===0){failed=true;events.push(event('failure:1:M1',1,'MACHINE_FAILED',{lineId:'L1',machineId:'M1',incidentId:'failure:1:M1'}));}
    for(let i=jobs.length-1;i>=0;i--)if(jobs[i].endHour===hour+1){const j=jobs.splice(i,1)[0];if(j.machineId==='M1')failed=false;events.push(event(`${j.kind}_COMPLETED:${j.id}`,hour+1,`${j.kind}_COMPLETED`,{machineId:j.machineId,lineId:j.machineId==='M1'?'L1':'L2',technicianId:j.technicianId,jobId:j.id,incidentId:j.incidentId}));}
    if(scenario.preset==='dropout-50'&&hour===47)for(let i=5;i<=12;i++)events.push(event(`sensor-lost:48:M${i}`,48,'SENSOR_LOST',{machineId:`M${i}`,lineId:`L${Math.floor((i-1)/6)+1}`}));
    const down = failed || jobs.some(j=>j.machineId==='M1') ? 1 : 0;
    const pm=assignments.filter(a=>a.kind==='PM').length,cm=assignments.filter(a=>a.kind==='CM').length;
    const costs={pm:pm*5,cm:cm*7,machineDowntime:down*2,lineShutdown:0,setup:assignments.length,total:pm*5+cm*7+down*2+assignments.length};
    steps.push({hour,assignments,events,metrics:{hours:1,pmStarts:pm,cmStarts:cm,lineShutdownHours:0,machineDowntimeHours:down,availability:1-down/24,costs}});
  }
  const hour=actions.length;
  const machines=Array.from({length:24},(_,i)=>{const id=`M${i+1}`,j=jobs.find(j=>j.machineId===id),available=i<(scenario.preset==='dropout-50'&&hour>=48?4:12);
    return {id,lineId:`L${Math.floor(i/6)+1}`,position:i%6+1,ageHours:hour,status:j?'IN_SERVICE':i===0&&failed?'FAILED':'OPERATING',
      sensorStatus:available?'AVAILABLE':i<12?'DROPOUT':'NOT_INSTRUMENTED',sensor:available?[hour+i,0.5]:null,incidentId:i===0&&failed?'failure:1:M1':null};});
  // stable-50 retains exactly its original 12 sensors.
  for(const m of machines)if(scenario.preset==='stable-50'&&m.sensorStatus==='DROPOUT')m.sensorStatus='NOT_INSTRUMENTED';
  const observation={hour,stepSeconds:3600,complete:hour===96,remainingShiftHours:4-hour%4,machines,
    lines:Array.from({length:4},(_,i)=>({id:`L${i+1}`,unavailableMachines:machines.filter(m=>m.lineId===`L${i+1}`&&m.status!=='OPERATING').length,shutdown:false})),
    technicians:Array.from({length:3},(_,i)=>({id:`T${i+1}`,onDuty:true,busyHours:jobs.find(j=>j.technicianId===`T${i+1}`)?.endHour-hour||0})),activeJobs:structuredClone(jobs),metrics:metrics(steps.map(s=>s.metrics))};
  return {observation,steps};
}
function snapshot(scenario, actions=[]) { const r=run(scenario,actions);return {releaseId,snapshotRef:hash({scenario,actions}),scenario,observation:r.observation,lastHour:r.steps.at(-1)??null}; }
function proposal(s, actions=[]) {
  const assignments=recommend(actions.length).map(a=>({...a,kind:actions.length===1?'CM':'PM',durationHours:actions.length===1?2:1}));
  const options=Array.from({length:72},(_,i)=>({technicianId:`T${Math.floor(i/24)+1}`,machineId:`M${i%24+1}`,kind:actions.length===1&&i%24===0?'CM':'PM',durationHours:actions.length===1&&i%24===0?2:1,allowed:true,reasons:[]}));
  return {releaseId,snapshotRef:s.snapshotRef,proposalId:hash({operation:'proposal',snapshotRef:s.snapshotRef}),hour:actions.length,assignments,options};
}
function comparison(scenario, prefix, hours, alternate) {
  const start=alternate===undefined?0:prefix.length,end=Math.min(start+hours,96);
  function lane(policy,first){const actions=alternate===undefined?[]:structuredClone(prefix);for(let h=actions.length;h<end;h++)actions.push(h===start&&first!==undefined?first:recommend(h,policy));const r=run(scenario,actions,policy),steps=r.steps.slice(start);return {policy,steps,windowMetrics:metrics(steps.map(s=>s.metrics)),observation:r.observation};}
  return {releaseId,scenario,startHour:start,endHour:end,primary:lane('sc-matchppo'),baseline:lane(alternate===undefined?'dynamic-priority':'sc-matchppo',alternate)};
}
module.exports={hash,releaseId,metrics,recommend,run,snapshot,proposal,comparison};
