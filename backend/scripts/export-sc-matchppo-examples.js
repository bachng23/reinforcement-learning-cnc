const fs = require('node:fs');
const path = require('node:path');
const f = require('../tests/helpers/sc-matchppo-fixture');
const p = require('../src/research/sc-matchppo-public');
const id='10000000-0000-4000-8000-000000000001',scenario={preset:'dropout-50',seed:991234321},date=new Date('2026-12-02T00:00:00Z');
function row(hour,status){const actions=Array.from({length:hour},(_,h)=>f.recommend(h)),s=f.snapshot(scenario,actions);return {id,revision:hour,status,hour,preset:scenario.preset,seed:BigInt(scenario.seed),reviewMode:'MANUAL',releaseId:f.releaseId,
  observationJson:p.observation(id,s.observation),proposalJson:status==='REVIEW'?{public:p.proposal(id,f.proposal(s,actions))}:null,createdAt:date,updatedAt:date};}
const examples={evidence:'SYNTHETIC_PUBLIC_PROTOCOL_FIXTURE_NOT_CHECKPOINT_OR_PARITY_EVIDENCE',create:{preset:'dropout-50',seed:991234321,reviewMode:'MANUAL'},
  RUNNING:{success:true,data:p.session(row(0,'RUNNING'))},REVIEW:{success:true,data:p.session(row(1,'REVIEW'))},COMPLETE:{success:true,data:p.session(row(96,'COMPLETE'))},
  errors:{stale:{success:false,error:{code:'SC_MATCHPPO_STALE',message:'Session changed; reload before writing'},requestId:'fixture-correlation'},
    invalid:{success:false,error:{code:'INVALID_ASSIGNMENTS',message:'Assignment is not valid',details:{violations:{duplicate_technician:1}}},requestId:'fixture-correlation'},
    unavailable:{success:false,error:{code:'SC_MATCHPPO_UNAVAILABLE',message:'SC-MatchPPO runtime is unavailable'},requestId:'fixture-correlation'}}};
const target=path.resolve(__dirname,'../docs/sc-matchppo-examples.json'),text=JSON.stringify(examples,null,2)+'\n';
if(process.argv.includes('--check')){if(fs.readFileSync(target,'utf8').replace(/\r\n/g,'\n')!==text)throw Error('SC-MatchPPO examples need regeneration');}else fs.writeFileSync(target,text);
