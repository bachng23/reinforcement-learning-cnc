// Runs only once Backend's SC migration is integrated; never uses development DB.
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';
import {root} from '../../tests/sc-matchppo-acceptance/lib/contract.mjs';
import {report,Blocked} from '../../tests/sc-matchppo-acceptance/lib/evidence.mjs';
const evidence=report('postgres-migrations');
const journal=path.join(evidence.folder,'schema-journal.jsonl');
const env={...process.env,OPERATIONS_SCHEMA_JOURNAL:journal,NODE_ENV:'test'};
await evidence.check('fresh-and-populated-legacy-upgrade',async()=>{
  const folder=path.join(root,'backend/prisma/migrations');
  const added=readdirSync(folder,{withFileTypes:true}).filter(e=>e.isDirectory()).some(e=>/sc_matchppo/i.test(readFileSync(path.join(folder,e.name,'migration.sql'),'utf8')));
  if(!added)throw new Blocked('BACKEND_SC_MATCHPPO_MIGRATION_NOT_PUBLISHED');
  if(!env.TEST_DATABASE_URL||!env.MIGRATION_BASE_SHA)throw new Blocked('DEDICATED_TEST_DB_AND_EXACT_BASE_SHA_REQUIRED');
  const url=new URL(env.TEST_DATABASE_URL);assert.ok(['postgres:','postgresql:'].includes(url.protocol)&&/_(test|ci)$/.test(url.pathname));
  // Explicitly replace inherited development configuration for all child processes.
  env.DATABASE_URL=env.TEST_DATABASE_URL;env.JWT_SECRET='sc-acceptance-test-only-secret-at-least-32-characters';env.OPERATIONS_FACTORY_ACCESS='{}';
  try {
    for(const args of [['scripts/check-migration-paths.js'],['backend/tests/integration/run-integration-tests.js','--jcst-context'],
      ['backend/tests/integration/run-integration-tests.js','--sc-matchppo']]) {
      const child=spawnSync(process.execPath,args,{cwd:root,env,stdio:'inherit',windowsHide:true,timeout:300000});assert.equal(child.status,0);
    }
    return 4;
  } finally {
    const cleanup=spawnSync(process.execPath,['backend/tests/integration/run-integration-tests.js','--cleanup'],{cwd:root,env,stdio:'inherit',windowsHide:true,timeout:60000});assert.equal(cleanup.status,0);
  }
});
console.log(JSON.stringify({scope:evidence.data.scope,status:evidence.finish(),cases:evidence.data.cases}));
process.exitCode=evidence.data.status==='PASSED'?0:evidence.data.status==='BLOCKED'?2:1;
