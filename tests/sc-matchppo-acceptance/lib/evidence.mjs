import {mkdirSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {root} from './contract.mjs';
export class Blocked extends Error {constructor(code){super(code);this.code=code;}}
export function report(scope) {
  const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const folder=path.join(process.env.SC_ACCEPTANCE_ARTIFACT_DIR||path.join(root,'artifacts/sc-matchppo-acceptance',sha),scope);
  mkdirSync(folder,{recursive:true});
  const data={version:1,sha,scope,status:'RUNNING',releaseId:null,cases:[],
    dirty:!!execFileSync('git',['status','--porcelain','--untracked-files=no'],{cwd:root,encoding:'utf8'}).trim()};
  const save=()=>writeFileSync(path.join(folder,'evidence.json'),JSON.stringify(data,null,2)+'\n');
  function record(id,status,assertions=0,reason=null,details={}) {
    if(status==='PASSED'&&!(Number.isInteger(assertions)&&assertions>0))throw Error('PASS requires executed assertions');
    if(status==='BLOCKED'&&!reason)throw Error('BLOCKED requires reason');
    if(data.cases.some(c=>c.id===id))throw Error('Duplicate evidence case');
    data.cases.push({id,status,assertions,...(reason?{reason}:{}),...details});save();
  }
  async function check(id,fn) {
    try {const n=await fn();record(id,'PASSED',n);}
    catch(error){record(id,error instanceof Blocked?'BLOCKED':'FAILED',0,error instanceof Blocked?error.code:'ASSERTION_FAILED');}
  }
  function finish(){data.status=data.cases.some(c=>c.status==='FAILED')?'FAILED':!data.cases.length||data.cases.some(c=>c.status==='BLOCKED')?'BLOCKED':'PASSED';save();return data.status;}
  save();return {data,folder,record,check,finish,save};
}
