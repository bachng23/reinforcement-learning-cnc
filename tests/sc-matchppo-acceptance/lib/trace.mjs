import assert from 'node:assert/strict';
export const tolerance={absolute:1e-8,relative:1e-6};
export function equalNumber(a,b){return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance.absolute+tolerance.relative*Math.max(Math.abs(a),Math.abs(b));}
export function rawId(value,kind) {
  if(value===null)return null;
  if(!value.startsWith('sc1_'))return value;
  const decoded=JSON.parse(Buffer.from(value.slice(4),'base64url').toString());
  assert.equal(decoded.length,3);assert.equal(decoded[1],kind);return decoded[2];
}
export function trace(comparison) {
  return {version:'aims-sc-matchppo-trace/1',releaseId:comparison.releaseId,scenario:comparison.scenario,
    startHour:comparison.startHour,endHour:comparison.endHour,lanes:[comparison.primary,comparison.baseline].map(lane=>({
      policy:lane.policy,metrics:lane.windowMetrics,steps:lane.steps.map(step=>({hour:step.hour,assignments:step.assignments,
        events:step.events.map(e=>({...e,id:rawId(e.id,'event'),jobId:rawId(e.jobId,'job'),incidentId:rawId(e.incidentId,'incident')})),metrics:step.metrics}))}))};
}
export function compareTrace(actual,expected) {
  assert.equal(actual.version,'aims-sc-matchppo-trace/1');assert.equal(expected.version,actual.version);
  let assertions=0;
  const walk=(a,b)=>{
    assertions++;
    if(typeof a==='number'&&typeof b==='number') {assert.ok(equalNumber(a,b));return;}
    if(a&&b&&typeof a==='object'&&typeof b==='object') {
      assert.equal(Array.isArray(a),Array.isArray(b));
      assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort());
      for(const key of Object.keys(a))walk(a[key],b[key]);return;
    }
    assert.equal(a,b);
  };
  // IDs, hours, counts and durations must match exactly; tolerance is for KPI floats only.
  for(const field of ['releaseId','scenario','startHour','endHour']){assert.deepEqual(actual[field],expected[field]);assertions++;}
  assert.equal(actual.lanes.length,2);assert.equal(expected.lanes.length,2);
  for(let i=0;i<2;i++) {
    const a=actual.lanes[i],b=expected.lanes[i];assert.equal(a.policy,b.policy);assert.equal(a.steps.length,b.steps.length);assertions+=2;
    for(let j=0;j<a.steps.length;j++) {
      assert.deepEqual(a.steps[j].hour,b.steps[j].hour);assert.deepEqual(a.steps[j].assignments,b.steps[j].assignments);
      assert.deepEqual(a.steps[j].events,b.steps[j].events);assertions+=3;
      for(const key of ['hours','pmStarts','cmStarts','lineShutdownHours','machineDowntimeHours']){assert.equal(a.steps[j].metrics[key],b.steps[j].metrics[key]);assertions++;}
      walk(a.steps[j].metrics,b.steps[j].metrics);
    }
    for(const key of ['hours','pmStarts','cmStarts','lineShutdownHours','machineDowntimeHours']){assert.equal(a.metrics[key],b.metrics[key]);assertions++;}
    walk(a.metrics,b.metrics);
  }
  return assertions;
}
