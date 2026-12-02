import {defineConfig} from '@playwright/test';
import net from 'node:net';
if(!process.env.SC_FIXTURE_PORT)process.env.SC_FIXTURE_PORT=String(await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});}));
const port=Number(process.env.SC_FIXTURE_PORT);
export default defineConfig({
  testDir:'./browser',workers:1,fullyParallel:false,timeout:30000,
  outputDir:'../../artifacts/sc-matchppo-fixture-browser',
  use:{baseURL:`http://127.0.0.1:${port}`,trace:'retain-on-failure',screenshot:'only-on-failure',
    ...(process.env.OPERATIONS_BROWSER_EXECUTABLE?{launchOptions:{executablePath:process.env.OPERATIONS_BROWSER_EXECUTABLE}}:{})},
  projects:[{name:'fixture-desktop',use:{viewport:{width:1440,height:900}}},{name:'fixture-mobile',use:{viewport:{width:390,height:844}}}],
  webServer:{command:'node fixture-server.mjs',url:`http://127.0.0.1:${port}`,reuseExistingServer:false,env:{SC_FIXTURE_PORT:String(port)},timeout:30000},
});
