import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {bodies} from '../src/catalog.mjs';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';

// A single touch-only session. Rotate while choosing an arc, hold burn,
// brake with a second finger, then switch to ordinary guided descent.
const hardware=process.argv.includes('--hardware');
const out='reports/browser/frontier-touch'+(hardware?'-native':'');
mkdirSync(out,{recursive:true});
const {url,server}=await startServer();
const report={passed:false,errors:[],scenes:{},scope:'Chrome emulated touch, 1x DPR, muted, low quality'};
let browser,page;
const q=s=>page.locator(s);
const state=()=>q('#hud').evaluate(el=>({...el.dataset}));
async function step(n=1){for(let i=0;i<n;i++)await page.clock.fastForward(100)}
async function tap(selector){
  await q(selector).tap();
  await step();
}
async function capture(name){
  const scene=report.scenes[name]={...page.viewportSize(),...await state()};
  await page.screenshot({path:join(out,name+'.png')});
  console.log(name,scene.width,scene.height,scene.plan,scene.piloting,scene.tp);
  return scene;
}
// Check the hit target itself, not just the bounding box, without scrolling
// when another finger is down. Scrolling a held key would cancel the press.
async function finger(selector,id){
  return q(selector).evaluate((el,id)=>{
    const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
    if(!el.contains(document.elementFromPoint(x,y)))throw Error('touch blocked: '+el.id);
    return {x,y,id};
  },id);
}
try {
  browser=await launchBrowser({hardware});
  report.browser=browser.version();
  page=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:320,height:640}});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')report.errors.push(e.text())});
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  // Seven legacy scans + ice-ring evidence pay for N1 and N2 exactly.
  // No completed flyby, samples, Ochre knowledge or in-flight state.
  const rings=bodies.find(b=>b.id==='rings');
  const position=rings.position.map((v,i)=>v+[15,-4.2,0][i]);
  await page.addInitScript(({scans,position})=>{
    localStorage.setItem('astra:aurora:1',JSON.stringify(scans));
    localStorage.setItem('astra:discovery:1:observe:rings:ring',
      JSON.stringify({type:'observe',id:'rings',kind:'ring',tick:3600,position}));
    localStorage.setItem('astra:research:1:installed',JSON.stringify(['N1','N2']));
  },{scans:bodies.slice(0,7).map((b,i)=>({id:b.id,tick:500*i+120,position:b.position.map((v,k)=>k===2?v+(b.radius??0)+3:v)})),position});
  await page.goto(url+'astra/?start=flight&quality=low&metrics=1');
  await step(3);
  if(await q('#quietFlight').isVisible())await tap('#quietFlight');
  assert.equal((await state()).tp,'0');
  assert.equal((await state()).sound,'false');
  await tap('#pause');await tap('#map');
  await tap('#starNodes [data-body="ochre"]');
  assert.equal(await q('#starName').innerText(),'ASTR-010');
  assert.doesNotMatch(await q('#starCard').innerText(),/赭岩星|峡谷|岩质/);
  await capture('chart');
  await tap('#starMark');
  assert.equal((await state()).pin,'ochre');
  await tap('#pause');await tap('#plan');
  await tap('#destinations [data-id="rings"]');await tap('#flybyToggle');
  await q('[data-arc="B"]').waitFor({state:'visible'});
  assert.match(await q('#flybyGoal').innerText(),/ASTR-010/);
  await tap('[data-arc="B"]');
  assert.equal(await q('[data-arc="B"]').getAttribute('aria-pressed'),'true');
  await capture('portrait-B');
  await page.setViewportSize({width:640,height:320});await step(3);
  assert.equal(await q('[data-arc="B"]').getAttribute('aria-pressed'),'true');
  await tap('[data-arc="A"]');
  assert.equal(await q('[data-arc="A"]').getAttribute('aria-pressed'),'true');
  await capture('landscape-A');
  await tap('#flybyStart');
  const burn=await finger('#burn',1);
  await touch('touchStart',burn);await step(5);
  const start=await capture('holding');
  assert.equal(start.piloting,'true');assert.equal(start.pin,'ochre');
  const brake=await finger('#brake',2);
  await touch('touchStart',burn,brake);await step(2);
  const abort=await capture('takeover');
  assert.equal(abort.piloting,'false');assert.equal(abort.plan,'');
  assert.equal(abort.flybyFailure,'brake');
  assert.equal(abort.pin,'ochre');assert.equal(abort.tp,'0');
  await touch('touchEnd');await step(2);
  assert.equal(await q('.pressed').count(),0);
  await page.setViewportSize({width:390,height:844});await step(3);
  assert.equal((await state()).paused,'true');
  await tap('#close');
  assert.equal((await state()).paused,'false');
  await tap('#flightLabKey');
  assert.equal(await q('#flightLabTabs [data-device="N2"]').getAttribute('aria-pressed'),'true');
  await capture('instrument');
  assert.match(await q('#flTip').innerText(),/制动/);
  await tap('#labFold');await tap('#pause');await tap('#plan');
  assert.equal(await q('#destinations [data-id="ochre"]').getAttribute('aria-pressed'),'true');
  await tap('#landStart');
  await touch('touchStart',await finger('#burn',1));await step(5);
  const direct=await capture('direct');
  assert.equal(direct.plan,'land');assert.equal(direct.destination,'ochre');
  assert.equal(direct.piloting,'true');
  await touch('touchEnd');await step(2);
  assert.equal((await state()).piloting,'false');
  await tap('#abort');
  assert.equal((await state()).plan,'');
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} catch(error) {
  report.failure=error.stack;
  await capture('failure').catch(()=>{});
  throw error;
} finally {
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser?.close();
  server.close();
}
