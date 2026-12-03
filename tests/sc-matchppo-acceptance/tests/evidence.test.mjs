import test from 'node:test';
import assert from 'node:assert/strict';
import {report,Blocked} from '../lib/evidence.mjs';
test('missing configuration and zero assertions cannot produce acceptance PASS',async()=>{
  const r=report(`self-test-${process.pid}`);
  assert.throws(()=>r.record('empty','PASSED',0));
  assert.throws(()=>r.record('reasonless','BLOCKED',0));
  await r.check('missing',async()=>{throw new Blocked('OWNER_CONFIGURATION_MISSING');});
  assert.equal(r.finish(),'BLOCKED');assert.equal(r.data.cases[0].assertions,0);
});
test('assertion failure is retained and cannot become a blocked or successful case',async()=>{
  const r=report(`self-test-failure-${process.pid}`);
  await r.check('bad-response',async()=>{assert.equal(422,409);return 1;});
  assert.equal(r.finish(),'FAILED');assert.equal(r.data.cases[0].status,'FAILED');
});
