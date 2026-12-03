// Read-only fixture viewer for M0 handoff. This is NOT an AIMS product screen.
import http from 'node:http';
import path from 'node:path';
import {writeFileSync} from 'node:fs';
import {readJson,contractDir,fixture} from './lib/contract.mjs';
const names=readJson(path.join(contractDir,'manifest.json')).cases;
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SC-MatchPPO fixture viewer</title>
<style>body{font:16px system-ui;margin:24px}select{font:inherit;max-width:100%}table{border-collapse:collapse;width:100%}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}.scroll{overflow:auto}aside{background:#fff3cc;padding:16px}pre{white-space:pre-wrap}</style>
<h1>SC-MatchPPO fixture viewer</h1><aside>SYNTHETIC CONTRACT DATA — not AIMS UI, runtime, checkpoint or staging acceptance.</aside>
<p><label for="case">Fixture</label> <select id="case">${names.filter(n=>fixture(n).kind!=='request').map(n=>`<option>${n}</option>`).join('')}</select></p>
<main aria-live="polite"><h2 id="state"></h2><p id="identity"></p><div id="error" role="alert"></div><div class="scroll"><table aria-label="Machine observations"><thead><tr><th>Machine</th><th>Line</th><th>Status</th><th>Sensor</th><th>Reading</th></tr></thead><tbody id="machines"></tbody></table></div><p id="proposal"></p></main>
<script>const select=document.querySelector('#case');async function show(){const r=await fetch('/responses/'+encodeURIComponent(select.value));const body=await r.json();document.querySelector('#machines').replaceChildren();document.querySelector('#identity').textContent='';document.querySelector('#proposal').textContent='';document.querySelector('#error').textContent='';if(!body.success){document.querySelector('#state').textContent='Error fixture';document.querySelector('#error').textContent=body.error.code;return;}const s=body.data;document.querySelector('#state').textContent=s.status||'Protocol response';document.querySelector('#identity').textContent=s.sessionId+' · revision '+s.revision+' · hour '+s.hour+' · '+s.stepSeconds+' seconds per step';for(const m of s.observation?.machines||[]){const row=document.createElement('tr');for(const value of [m.id,m.lineId,m.status,m.sensorStatus,m.sensor===null?'Not available':m.sensor.join(', ')]){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}document.querySelector('#machines').append(row);}document.querySelector('#proposal').textContent=s.pendingProposal?'Proposal: '+s.pendingProposal.proposalId:'';}select.onchange=show;show();</script></html>`;
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method!=='GET'){res.writeHead(405);res.end();return;}
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  const name=decodeURIComponent(url.pathname.slice('/responses/'.length));
  if(!url.pathname.startsWith('/responses/')||!names.includes(name)){res.writeHead(404);res.end();return;}
  const item=fixture(name);res.writeHead(item.status||200,{'Content-Type':'application/json','Cache-Control':'no-store','X-Evidence-Scope':'synthetic-contract-only'});res.end(JSON.stringify(item.payload));
});
server.listen(Number(process.env.SC_FIXTURE_PORT||3183),'127.0.0.1',()=>{
  if(process.env.SC_FIXTURE_JOURNAL)writeFileSync(process.env.SC_FIXTURE_JOURNAL,JSON.stringify({pid:process.pid,port:server.address().port,runId:process.env.SC_FIXTURE_RUN_ID}));
});
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{server.closeAllConnections();server.close();});
