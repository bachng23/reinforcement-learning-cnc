import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {contractDir,fixture,readJson,validate} from '../lib/contract.mjs';
import {trace,compareTrace} from '../lib/trace.mjs';
test('all shared fixtures match pinned producer OpenAPI',()=>{
  const manifest=readJson(path.join(contractDir,'manifest.json'));
  assert.match(manifest.evidence,/SYNTHETIC/);
  for(const name of manifest.cases) {
    const item=fixture(name);
    if(item.kind==='error'){
      assert.equal(item.payload.success,false);assert.match(item.payload.error.code,/^[A-Z_]+$/);
      assert.ok(item.status>=400&&item.status<600);
      for(const n of Object.values(item.payload.error.details?.violations||{}))assert.ok(Number.isInteger(n)&&n>0);
    } else validate(item.schema,item.kind==='response'?item.payload.data:item.payload);
    assert.ok(!JSON.stringify(item.payload).includes('snapshotRef'));
  }
});
test('pinned producer bytes are unchanged',()=>{
  const p=readJson(path.join(contractDir,'provenance.json'));
  for(const [file,info] of Object.entries(p.files))assert.equal(createHash('sha256').update(readFileSync(path.join(contractDir,file))).digest('hex'),info.sha256);
});
test('synthetic sensor fixtures preserve geometry, null readings and hour-48 boundary',()=>{
  for(const [name,count] of [['new-session',12],['stable-hour-48',12],['dropout-hour-48',4]]) {
    const s=fixture(name).payload.data;assert.equal(s.observation.machines.length,24);
    assert.equal(new Set(s.observation.machines.map(m=>m.lineId)).size,4);
    assert.equal(s.observation.technicians.length,3);assert.equal(s.stepSeconds,3600);
    assert.equal(s.observation.machines.filter(m=>m.sensorStatus==='AVAILABLE').length,count);
    for(const m of s.observation.machines)assert.equal(m.sensor===null,m.sensorStatus!=='AVAILABLE');
  }
});
test('PM and CM start/completion references join in synthetic event page',()=>{
  const events=fixture('events').payload.data.items;
  for(const kind of ['PM','CM']) {
    const start=events.find(e=>e.type===`${kind}_STARTED`),end=events.find(e=>e.type===`${kind}_COMPLETED`);
    assert.ok(start&&end);assert.equal(start.jobId,end.jobId);assert.equal(start.machineId,end.machineId);assert.equal(start.technicianId,end.technicianId);
  }
});
test('strict request schema rejects old, extra and malformed command DTOs',()=>{
  const body=fixture('approve-request').payload;
  assert.throws(()=>validate('Command',{...body,revision:3}));
  assert.throws(()=>validate('Command',{...body,expectedRevision:-1}));
  assert.throws(()=>validate('Command',{...body,proposalId:'old-id'}));
  validate('Command',fixture('wait-request').payload);
});
test('reference checker catches wrong release, assignment, ID, hour, count and KPI',()=>{
  const source=trace(fixture('compare').payload.data);assert.ok(compareTrace(source,structuredClone(source))>0);
  for(const mutate of [x=>x.releaseId='wrong',x=>x.lanes[0].steps[1].assignments[0].machineId='M24',
    x=>x.lanes[0].steps[0].events[0].id='wrong',x=>x.lanes[0].steps[0].events[0].hour++,
    x=>x.lanes[0].metrics.cmStarts++,x=>x.lanes[0].metrics.costs.total+=10]) {
    const changed=structuredClone(source);mutate(changed);assert.throws(()=>compareTrace(source,changed));
  }
  const close=structuredClone(source);close.lanes[0].metrics.costs.total+=1e-10;assert.ok(compareTrace(source,close)>0);
  assert.throws(()=>compareTrace(source,{...source,version:'legacy-summary'}));
});
