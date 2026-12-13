import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';
import {bodies} from '../src/catalog.mjs';

const hardware=process.argv.includes('--hardware');
const output=fileURLToPath(new URL('../reports/browser/flight-lab'+(hardware?'-native':'')+'/',import.meta.url));
mkdirSync(output,{recursive:true});
const {server,url}=await startServer();
const browser=await launchBrowser({hardware});
const page=await browser.newPage({viewport:hardware?{width:960,height:540}:{width:640,height:360}});
const report={browser:browser.version(),hardware,scenes:{},errors:[],passed:false};
page.setDefaultTimeout(30000);
page.on('pageerror',error=>report.errors.push(error.stack??error.message));
page.on('console',msg=>{if(msg.type()==='error')report.errors.push(msg.text())});
const q=s=>page.locator(s),click=s=>q(s).click(),key=k=>page.keyboard.press(k);
const state=()=>q('#hud').evaluate(el=>({...el.dataset}));
const evidence=slot=>page.evaluate(k=>JSON.parse(localStorage.getItem('astra:research:1:'+k)),slot);

async function frames(n,held){
  if(held)await page.keyboard.down(held);
  for(let i=0;i<n;i++)await page.clock.fastForward(100);
  if(held)await page.keyboard.up(held);
}
async function capture(name){
  const s=report.scenes[name]=await state();
  await page.screenshot({path:join(output,name+'.png'),timeout:60000});
  console.log(name,s.tick,s.tp,'TP');
  return s;
}
async function reload(){
  await page.reload();
  await frames(3);
  if(await q('#quietFlight').isVisible())await click('#quietFlight');
  await key('i');await frames(2);
  await q('#flightLabPanel').waitFor();
}
try{
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  // Seed only legitimate pre-research observations. Buy, align and measure
  // through the same visible controls as a player. No simulator mutation.
  await page.addInitScript(ids=>{
    if(!localStorage.getItem('astra:aurora:1')){
      const records=ids.map((id,i)=>({id,tick:1000+i*500,position:[0,0,0]}));
      localStorage.setItem('astra:aurora:1',JSON.stringify(records));
    }
  },bodies.filter(b=>b.id!=='ochre').map(b=>b.id)); // the nine pre-v0.8 targets
  await page.goto(url+'astra/?start=flight&quality=low&metrics=1');await frames(3);
  assert.equal((await state()).tp,'36');
  assert.equal(await q('#flightLabKey').count(),0);
  if(await q('#quietFlight').isVisible())await click('#quietFlight');
  await key('k');
  for(const device of ['N1','M1','P1']){
    const selector='[data-tech="'+device+'"]';
    await click(selector);await click('#labAction');
    await q('#labCancel').waitFor();
    await click('#labAction');
    await q(selector+'[data-owned="true"]').waitFor();
  }
  await click('#labExit');await frames(3);
  assert.equal((await state()).tp,'0');

  await click('#flightLabKey');await frames(2);
  await click('#flMark');await frames(21,'w');await frames(15,'x');
  assert.equal((await state()).tp,'0');
  assert.match(await q('#flTip').innerText(),/反向回访/);
  await click('#flAim');await frames(42);
  assert.ok(+(await state()).fz>.99);
  await frames(25,'w');
  assert.equal((await capture('return-leg')).tp,'16');
  assert.ok((await evidence('N1:space')).distance>=8);
  await key('m');await frames(2);
  assert.ok(await q('#starWaypoint').isVisible());
  await click('#starWaypoint');
  assert.equal(await q('#starWaypoint').getAttribute('aria-pressed'),'true');
  await key('Escape');await frames(2);

  await reload();
  assert.equal((await state()).tp,'16');
  assert.match(await q('#flTitle').innerText(),/航点 01/);
  await click('[data-device="M1"]');await frames(2);await click('#flRecord');
  await key('o');await click('#landStart');await frames(180,'g');
  const landed=await capture('ocean-load');
  assert.equal(landed.landed,'blue');
  const load=await evidence('M1:blue');
  assert.ok(load.low>load.high);
  assert.equal(landed.tp,'48'); // +16 instrument, +8 cloud, +8 landing

  await reload();await click('[data-device="P1"]');await frames(2);
  await click('#flExtract');await frames(45);
  await frames(310,'Shift');await frames(50,'x');await frames(110);
  assert.match(await q('#flTitle').innerText(),/3 \/ 3/);
  assert.ok(await q('#flExtract').isDisabled(),'without tuning there is no extraction');
  for(let i=0;i<6;i++)await click('#flMore');
  await frames(4);
  assert.ok(await q('#flExtract').isEnabled());
  await click('#flExtract');await frames(3);
  const locked=await capture('pulse-period');
  assert.equal(locked.tp,'64');
  assert.equal((await evidence('P1:pulse')).period,4.8);
  assert.ok(await q('#flExtract').isDisabled());
  await reload();assert.equal((await state()).tp,locked.tp);
  await key('k');await click('#labTabs [data-tab="archive"]');
  const archive=await q('#labPage').innerText();
  assert.match(archive,/复航基线/);assert.match(archive,/载荷曲线/);
  assert.match(archive,/稳定周期/);assert.match(archive,/4\.80 s/);
  await capture('flight-archive');
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS N1 return, M1 descent, P1 pulse alignment, spending and persisted flight evidence');
}finally{
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2));
  await browser.close();server.close();
}
