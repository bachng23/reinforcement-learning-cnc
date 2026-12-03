const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Ajv = require('ajv/dist/2020');
const addFormats = require('ajv-formats');
const c = require('../src/research/sc-matchppo-contract');
const fixture = require('./helpers/sc-matchppo-fixture');
const examples = require('../docs/sc-matchppo-examples.json');
const publicApi = require('../src/research/sc-matchppo-public');
test('all OpenAPI refs resolve and RUNNING/REVIEW/COMPLETE examples validate', () => {
  const doc = require('../docs/sc-matchppo.openapi.json');
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (node.$ref) { let out=doc; for(const key of node.$ref.slice(2).split('/'))out=out?.[key];expect(out).toBeDefined(); }
    Object.values(node).forEach(visit);
  };
  visit(doc);
  const ajv = new Ajv({ strict:false }); addFormats(ajv);
  const validate = ajv.compile(doc.components.schemas.Session);
  for(const status of ['RUNNING','REVIEW','COMPLETE']) {
    expect(validate(examples[status].data)).toBe(true);
    expect(JSON.stringify(examples[status])).not.toMatch(/snapshotRef|SERVICE_TOKEN|privatePath/);
  }
  const error = ajv.compile(doc.components.schemas.ErrorEnvelope);
  for(const value of Object.values(examples.errors))expect(error(value)).toBe(true);
});
test('contract and examples export reproducibly', () => {
  for(const script of ['export-sc-matchppo-contract.js','export-sc-matchppo-examples.js'])
    execFileSync(process.execPath,[path.resolve(__dirname,'../scripts',script),'--check']);
});
test('strict request contracts reject extra/repeated values and require proposal/revision', () => {
  for(const body of [{preset:'stable-50',snapshotRef:'a'.repeat(64)},{preset:'stable-50',seed:true},{preset:'stable-50',seed:4294967296}])expect(c.createRequest.safeParse(body).success).toBe(false);
  expect(c.commandRequest.safeParse({command:'approve',expectedRevision:1,reason:'missing proposal'}).success).toBe(false);
  expect(c.eventsQuery.safeParse({limit:['2','2']}).success).toBe(false);
  expect(c.historyQuery.safeParse({limit:'98'}).success).toBe(false);
});
test('scope IDs distinguish same runtime data in independent AIMS sessions and analysis lanes', () => {
  expect(publicApi.opaque('a','job','same')).not.toBe(publicApi.opaque('b','job','same'));
  expect(publicApi.opaque('a:trial:primary','event','same')).not.toBe(publicApi.opaque('a:trial:baseline','event','same'));
});
test('runtime output loses unapproved fields and rejects sensor/topology/cumulative metric inconsistencies', () => {
  const raw = fixture.snapshot({preset:'stable-50',seed:1});
  raw.observation.machines[0].hiddenTrueHealth = 0.8;raw.checkpointPath='/private/model';
  const out=c.validateSnapshot(raw,null,0);expect(JSON.stringify(out)).not.toMatch(/hiddenTrueHealth|checkpointPath/);
  for(const mutate of [x=>x.observation.machines[0].sensor=null,x=>x.observation.machines[0].lineId='L4',x=>x.observation.metrics.hours=1]){
    const bad=structuredClone(raw);mutate(bad);expect(()=>c.validateSnapshot(bad,null,0)).toThrow();
  }
});
test('blocked options retain longer-than-shift durations rather than breaking the public proposal', () => {
  const snapshot=fixture.snapshot({preset:'stable-50',seed:1}),proposal=fixture.proposal(snapshot);
  Object.assign(proposal.options.at(-1),{durationHours:8,allowed:false,reasons:['shift_overflow']});
  expect(c.output(c.proposal,proposal).options.at(-1).durationHours).toBe(8);
});
