const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {spawnSync,spawn}=require('node:child_process');
async function main(){
  const bin=process.env.SC_MATCHPPO_PG_BIN||'C:/Program Files/PostgreSQL/18/bin',folder=fs.mkdtempSync(path.join(os.tmpdir(),'sc-matchppo-pg-')),data=path.join(folder,'data'),suffix=process.platform==='win32'?'.exe':'';
  const run=(name,args)=>{const r=spawnSync(path.join(bin,name+suffix),args,{encoding:'utf8',stdio:name==='pg_ctl'?'ignore':'pipe'});if(r.status!==0)throw Error(name+' failed');};
  const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
  let started=false,child,success=false;
  const stop=()=>{if(started){run('pg_ctl',['-D',data,'-m','fast','-w','stop']);started=false;}};
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{child?.kill();try{stop();}finally{process.exit(130);}});
  try{
    run('initdb',['-D',data,'-U','sc_matchppo_test','--auth=trust','--encoding=UTF8','--no-locale']);
    fs.appendFileSync(path.join(data,'postgresql.conf'),`\nlisten_addresses='127.0.0.1'\nport=${port}\nmax_connections=30\n`);
    run('pg_ctl',['-D',data,'-l',path.join(folder,'postgres.log'),'-w','start']);started=true;
    run('createdb',['-h','127.0.0.1','-p',String(port),'-U','sc_matchppo_test','sc_matchppo_test']);
    const env={...process.env,TEST_DATABASE_URL:`postgresql://sc_matchppo_test@127.0.0.1:${port}/sc_matchppo_test`,OPERATIONS_SCHEMA_JOURNAL:path.join(folder,'schemas.jsonl')};
    child=spawn(process.execPath,['tests/integration/run-integration-tests.js','--sc-matchppo'],{cwd:path.resolve(__dirname,'../..'),env,stdio:'inherit'});
    const code=await new Promise((resolve,reject)=>{child.once('exit',resolve);child.once('error',reject);});success=code===0;process.exitCode=code??1;
  }finally{
    stop();
    if(success){if(path.dirname(path.resolve(folder))!==path.resolve(os.tmpdir())||!path.basename(folder).startsWith('sc-matchppo-pg-'))throw Error('Unsafe cleanup');fs.rmSync(folder,{recursive:true,force:true,maxRetries:8,retryDelay:200});}
    else console.error('Stopped task-owned cluster; diagnostics retained at '+folder);
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
