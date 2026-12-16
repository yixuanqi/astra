// Controlled input/refresh clocks exercise draw pacing, never thermal claims.
// The independent real-clock routes in sustained.mjs record natural stalls.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {launchBrowser} from './launch.mjs';
import {startServer} from '../tools/serve.mjs';
import {version} from '../src/version.mjs';

const path='reports/browser/power/';
mkdirSync(path,{recursive:true});
const report={version,clock:'controlled',passed:false,errors:[],flights:[],layouts:[]};
const {server,url}=await startServer();
let browser,page;
const q=s=>page.locator(s);
const mode=id=>'[data-pace="'+id+'"]';
const data=()=>q('#hud').evaluate(h=>({...h.dataset}));
async function step(n=1,ms=20){
  for(let i=0;i<n;i++)await page.clock.fastForward(ms);
}
async function tap(selector){
  const el=q(selector);
  await el.scrollIntoViewIfNeeded();
  const {x,y}=await el.evaluate(node=>{
    const {left,top,width,height}=node.getBoundingClientRect();
    const x=left+width/2,y=top+height/2;
    if(width<32||height<32||!node.contains(document.elementFromPoint(x,y)))throw Error(node.outerHTML.slice(0,70)+' not reachable');
    return {x,y};
  });
  await page.touchscreen.tap(x,y);
}
async function start(offline=false,blocked=false) {
  page=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:2,hasTouch:true,isMobile:true,offline});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text())});
  page.on('request',r=>{if(offline&&/^https?:/.test(r.url()))report.errors.push('network in offline mode')});
  await page.addInitScript(deny=>{
    const gl=WebGL2RenderingContext.prototype,clear=gl.clear;
    window.drawCount=0;
    gl.clear=function(mask){
      if(this.canvas.id==='space'&&(mask&this.COLOR_BUFFER_BIT))window.drawCount++;
      return clear.call(this,mask);
    };
    if(deny)Object.defineProperty(window,'localStorage',{get(){throw new Error('disabled')}});
  },blocked);
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  const query='?start=flight&metrics=1';
  await page.goto(offline?new URL('../offline/ASTRA.html'+query,import.meta.url).href:url+'PhotoGallery/astra/'+query);
  await step(2);
}
async function panel(){
  await page.keyboard.press('Escape');
  await step();
  assert.equal((await data()).paused,'true');
  if(!await q('#energy').evaluate(d=>d.open))await tap('#energy summary');
  await step();
}
async function layout(w,h){
  await page.setViewportSize({width:w,height:h});
  await step(2);
  await q('#energy').evaluate(el=>el.scrollIntoView({block:'start'}));
  const shape=await q('#energy').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return {x:r.x,right:r.right,scroll:el.scrollWidth,available:el.clientWidth};
  });
  report.layouts.push({w,h,...shape});
  assert.ok(shape.x>=0&&shape.right<=w+1&&shape.scroll<=shape.available+1);
  await page.screenshot({path:path+'power-'+w+'.png',scale:'css'});
}
async function download(){
  const [dl]=await Promise.all([page.waitForEvent('download'),tap('#exportPerf')]);
  const text=readFileSync(await dl.path(),'utf8');
  assert.doesNotMatch(text,/astra:|localStorage|https?:|userAgent|location|\.html|records|temperature|battery/);
  const log=JSON.parse(text);
  assert.equal(log.format,'astra-performance');
  assert.equal(log.version,version);
  assert.ok(log.startupDrawMs>=0);
  return log;
}
async function fly(modeName){
  await start();
  await panel();
  assert.equal(await q(mode('balanced')).getAttribute('aria-pressed'),'true');
  await tap(mode(modeName));
  await tap('#resetPerf');
  assert.ok(await q('#exportPerf').isDisabled());
  await tap('#resume');
  await step();
  const before=await data(),initial=await page.evaluate(()=>window.drawCount);
  await page.keyboard.down('w');
  await step(1);
  await page.keyboard.up('w');
  await step(49);
  const end=await data();
  const actual=await page.evaluate(()=>window.drawCount)-initial;
  assert.equal(+end.draws-Number(before.draws),actual);
  assert.equal(actual,{native:50,balanced:30,eco:24}[modeName]);
  assert.equal(+end.tick-Number(before.tick),120);
  await panel();
  const log=await download();
  assert.equal(log.frames,actual+1);
  assert.equal(log.fps,actual);
  assert.equal(log.samples[0].mode,modeName);
  report.flights.push({modeName,actual,tick:end.tick,x:end.x,y:end.y,z:end.z,width:log.samples[0].width});
  await step(1,60000);
  assert.deepEqual(await download(),log,'paused time entered export');
  await page.reload();
  await step(2);
  await panel();
  assert.equal(await q(mode(modeName)).getAttribute('aria-pressed'),'true');
  if(modeName==='balanced'){
    await tap('#resume');
    await step();
    const start=await data();
    await page.keyboard.down('w');
    await step(); // physics advanced but no draw on this 20 ms callback
    assert.equal((await data()).draws,start.draws);
    await page.keyboard.press('Escape');
    const freeze=await data();
    assert.ok(+freeze.tick>+start.tick);
    assert.equal(freeze.throttle,'0');
    await step(2,1000);
    const frozen=await data();
    for(const key of ['tick','x','y','z'])assert.equal(frozen[key],freeze[key]);
    await page.keyboard.up('w');
  }
  await page.context().close();
}
try{
  browser=await launchBrowser();
  for(const name of ['native','balanced','eco'])await fly(name);
  for(const k of ['tick','x','y','z'])assert.equal(new Set(report.flights.map(f=>f[k])).size,1,k);
  assert.ok(report.flights[2].width<report.flights[1].width);
  await start(true,true);
  await panel();
  await tap(mode('smooth'));
  assert.match(await q('#paceNow').innerText(),/60 FPS/);
  assert.match(await q('#paceHelp').innerText(),/仅在本页/);
  await tap(mode('auto'));
  await tap('#resetPerf');
  await tap('#resume');
  await step(113,100);
  await panel();
  const slow=await download();
  assert.equal(slow.samples.at(-1).cap,24);
  assert.ok(slow.samples.at(-1).scale<1);
  assert.ok(slow.p95Ms===100 && slow.over40>100);
  await tap('#resume');
  await step();
  await step(1,350);
  await step(3,50);
  await panel();
  const resumed=await download();
  assert.equal(resumed.stalls,1);
  assert.equal(resumed.recentStalls[0].frameMs,350);
  assert.ok(resumed.frames-resumed.intervals===2);
  for(const size of [[844,390],[390,844],[320,568],[640,320]])await layout(...size);
  await tap(mode('eco'));
  assert.ok(await q('#detail').isDisabled());
  await tap(mode('balanced'));
  assert.ok(await q('#detail').isEnabled());
  await tap('#resetPerf');
  assert.ok(await q('#exportPerf').isDisabled());
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS controlled web and offline touch, pacing, physics, auto and local export',report.flights);
}catch(error){
  report.failure=error.stack;
  await page?.screenshot({path:path+'failure.png',scale:'css'}).catch(()=>{});
  throw error;
}finally{
  writeFileSync(path+'report.json',JSON.stringify(report,null,2));
  await browser?.close();server.close();
}
