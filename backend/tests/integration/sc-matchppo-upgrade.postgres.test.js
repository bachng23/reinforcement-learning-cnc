const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
test('exact integrated-base populated upgrade preserves legacy payloads, hashes, keys and migration checksums',async()=>{
  const base='f8ebf7cbbd78d31b944b168b4a37174893f68489',root=path.resolve(__dirname,'../../..'),backend=path.join(root,'backend');
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'sc-matchppo-upgrade-')),schema='product_api_it_sc_up_'+randomUUID().replaceAll('-','');
  const url=new URL(process.env.TEST_DATABASE_URL);if(!/_(test|ci)$/.test(url.pathname))throw Error('Dedicated test DB required');url.searchParams.set('schema',schema);
  const db=new PrismaClient({datasourceUrl:url.toString()}),journal=process.env.OPERATIONS_SCHEMA_JOURNAL;
  if(journal)fs.appendFileSync(journal,JSON.stringify({schema,target:createHash('sha256').update(new URL(process.env.TEST_DATABASE_URL).toString()).digest('hex')})+'\n');
  const git=args=>execFileSync('git',args,{cwd:root});
  const deploy=file=>execFileSync(process.execPath,[path.join(backend,'node_modules/prisma/build/index.js'),'migrate','deploy','--schema',file],{cwd:backend,env:{...process.env,DATABASE_URL:url.toString()},timeout:60000,stdio:'pipe'});
  try{
    const files=git(['ls-tree','-r','--name-only',base,'--','backend/prisma']).toString().trim().split('\n').filter(f=>f.endsWith('schema.prisma')||f.includes('/migrations/'));
    for(const file of files){const out=path.join(folder,file.slice('backend/prisma/'.length));fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,git(['show',base+':'+file]));}
    deploy(path.join(folder,'schema.prisma'));
    const owner=await db.user.create({data:{username:'sc-upgrade-'+randomUUID(),passwordHash:'unused',role:'ENGINEER'}});
    for(let i=0;i<2;i++)await db.$executeRaw`INSERT INTO demo_sessions(owner_id,request_key,request_hash,revision,last_command_key,last_command_hash,payload_json,context_json)
      VALUES(${owner.id}::uuid,${'original-'+i},${'a'.repeat(64)},${7+i},${'legacy-command-'+i},${'b'.repeat(64)},${JSON.stringify({status:'RUNNING',physical_seed:'990000001',source_commit:'c577b6be26f40de5f539cee0bc1b99a3405e0f7e',primary:{state:{tick:7+i},records:[]},exactUniforms:['0.5000000000000001']})}::jsonb,${JSON.stringify(require('../../src/research/demo-context').contextSnapshot())}::jsonb)`;
    const campaign=await db.researchCampaign.create({data:{ownerId:owner.id,campaignKey:'original-campaign',title:'Legacy Joint MBRL/Direct',objective:'Preserve original data'}});
    const run=await db.researchRun.create({data:{campaignId:campaign.id,studyKey:'original-study',runKey:'original-run',origin:'research',bundleHash:'c'.repeat(64),metadataJson:{original:true,model:'JOINT_MBRL_DIRECT'},physicalReplayJson:{status:'PASS'}}});
    await db.researchEpisode.create({data:{runId:run.id,episodeKey:'original-episode',caseId:'base',controller:'direct',physicalSeed:'990000001',horizon:48,tail:16,controlledCost:12,tailCost:3,totalCost:15,contentHash:'d'.repeat(64)}});
    await db.researchArtifact.create({data:{runId:run.id,artifactKey:'original-artifact',contentHash:'e'.repeat(64),mediaType:'application/json',byteLength:2}});
    await db.researchJob.create({data:{ownerId:owner.id,kind:'IMPORT',status:'SUCCEEDED',idempotencyKey:'original-import-key',inputHash:'f'.repeat(64),inputJson:{legacy:true},outputJson:{campaignId:campaign.id}}});
    await db.$executeRaw`INSERT INTO audit_logs(entity_type,entity_id,actor_user_id,action,payload_json)
      VALUES('SYSTEM'::"EntityType",${campaign.id},${owner.id}::uuid,'LEGACY_IMPORT',${JSON.stringify({keep:true})}::jsonb)`;
    const capture=async()=>{
      const tables=await db.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname=${schema} AND tablename<>'_prisma_migrations' ORDER BY tablename`;
      const result={};for(const {tablename}of tables){if(!/^[a-z_]+$/.test(tablename))throw Error('Unsafe table');const projection=tablename==='demo_sessions'?"to_jsonb(t) - 'work_orders_json' - 'source_snapshot_id'":tablename==='audit_logs'?"to_jsonb(t) - 'factory_id'":'to_jsonb(t)';const rows=await db.$queryRawUnsafe(`SELECT (${projection})::text AS row FROM "${schema}"."${tablename}" t ORDER BY (${projection})::text`);result[tablename]={count:rows.length,hash:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}return result;
    };
    const before=await capture(),history=await db.$queryRaw`SELECT migration_name,checksum FROM _prisma_migrations ORDER BY migration_name`;
    deploy(path.join(backend,'prisma/schema.prisma'));
    const after=await capture(),newHistory=await db.$queryRaw`SELECT migration_name,checksum FROM _prisma_migrations ORDER BY migration_name`;
    for(const [table,value]of Object.entries(before))expect(after[table]).toEqual(value);
    for(const item of history)expect(newHistory).toContainEqual(item);
    for(const [table,value]of Object.entries(after))if(!before[table])expect(value.count).toBe(0);
    expect(await db.scMatchPpoSession.count()).toBe(0);expect(before.demo_sessions.count).toBe(2);expect(before.research_episodes.count).toBe(1);
  }finally{
    if(!/^product_api_it_sc_up_[a-f0-9]{32}$/.test(schema))throw Error('Unexpected cleanup schema');
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await db.$disconnect();
    if(journal&&fs.existsSync(journal))fs.writeFileSync(journal,fs.readFileSync(journal,'utf8').split('\n').filter(Boolean).filter(l=>JSON.parse(l).schema!==schema).map(l=>l+'\n').join(''));
    if(path.dirname(path.resolve(folder))!==path.resolve(os.tmpdir())||!path.basename(folder).startsWith('sc-matchppo-upgrade-'))throw Error('Unexpected temp cleanup');
    fs.rmSync(folder,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
},150000);
