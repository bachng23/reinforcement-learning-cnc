import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import {root} from '../../tests/sc-matchppo-acceptance/lib/contract.mjs';
import {report} from '../../tests/sc-matchppo-acceptance/lib/evidence.mjs';
const result=report('fixture'),cwd=path.join(root,'tests/sc-matchppo-acceptance');
const journal=path.join(result.folder,'owned-fixture-server.json'),runId=randomUUID();
let interrupted=false;
for(const s of ['SIGINT','SIGTERM'])process.once(s,()=>{interrupted=true;});
function run(name,args,options={}) {
  const child=spawnSync(process.execPath,args,{cwd,encoding:'utf8',windowsHide:true,timeout:240000,...options});
  writeFileSync(path.join(result.folder,`${name}.log`),child.stdout||'');writeFileSync(path.join(result.folder,`${name}.stderr.log`),child.stderr||'');
  assert.ok(!interrupted,'Run interrupted');assert.equal(child.status,0,`${name} failed; inspect artifact logs`);return child.stdout;
}
const portOpen=port=>new Promise(resolve=>{const s=net.connect({host:'127.0.0.1',port});s.setTimeout(500);s.once('connect',()=>{s.destroy();resolve(true);});s.once('error',()=>{s.destroy();resolve(false);});s.once('timeout',()=>{s.destroy();resolve(true);});});
try {
  await result.check('deterministic-fixture-generation',async()=>{run('generation',[path.join(root,'scripts/sc-matchppo/generate-fixtures.mjs'),'--check']);return 1;});
  await result.check('schema-trace-evidence-unit-tests',async()=>{
    const output=run('unit',['--test',...readdirSync(path.join(cwd,'tests')).filter(n=>n.endsWith('.test.mjs')).map(n=>path.join(cwd,'tests',n))]);
    assert.match(output,/# fail 0/);assert.match(output,/# pass 8/);return 3;
  });
  await result.check('fixture-http-and-viewer-desktop-mobile',async()=>{
    const output=run('browser',[path.join(cwd,'node_modules/@playwright/test/cli.js'),'test','--reporter=json'],{env:{...process.env,SC_FIXTURE_JOURNAL:journal,SC_FIXTURE_RUN_ID:runId}});
    const json=JSON.parse(output);assert.equal(json.stats.expected,6);assert.equal(json.stats.unexpected,0);assert.equal(json.stats.skipped,0);return 4;
  });
} finally {
  await result.check('owned-fixture-server-cleanup',async()=>{
    assert.ok(existsSync(journal),'No ownership journal; cleanup not verified');
    const owned=JSON.parse(readFileSync(journal,'utf8'));assert.equal(owned.runId,runId);
    if(await portOpen(owned.port)){try{process.kill(owned.pid,'SIGTERM');}catch{}}
    for(let i=0;i<20&&await portOpen(owned.port);i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(await portOpen(owned.port),false);result.data.cleanup={port:owned.port,status:'CLOSED',database:'NOT_USED'};return 3;
  });
  result.finish();
}
console.log(JSON.stringify({scope:result.data.scope,status:result.data.status,cases:result.data.cases}));
process.exitCode=result.data.status==='PASSED'?0:1;
