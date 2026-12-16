// A second browser engine and touch viewport, not a physical iPhone.
// Use the stock iPhone descriptor. No injected fullscreen or OS install hooks.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {webkit,devices} from 'playwright';
import {startServer} from '../tools/serve.mjs';
import {release} from '../src/version.mjs';

const dir='reports/browser/landscape-webkit/';
mkdirSync(dir,{recursive:true});
const {server,url}=await startServer();
const report={release,passed:false,screens:[],errors:[]};
let browser,page;
const q=selector=>page.locator(selector);
const hud=()=>q('#hud').evaluate(h=>({...h.dataset}));
async function tap(selector){
  const button=q(selector);
  await button.scrollIntoViewIfNeeded();
  const point=await button.evaluate(el=>{
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return {x,y,hit:el.contains(document.elementFromPoint(x,y)),width:r.width,height:r.height};
  });
  assert.ok(point.hit&&point.width>=32&&point.height>=32,selector+' '+JSON.stringify(point));
  await page.touchscreen.tap(point.x,point.y);
}
async function shot(name){
  assert.deepEqual(report.errors,[]);
  report.screens.push({name,...page.viewportSize()});
  await page.screenshot({path:dir+name+'.png',scale:'css'});
}
try{
  browser=await webkit.launch({headless:true});
  report.webkit=browser.version();
  page=await browser.newPage({...devices['iPhone 13'],reducedMotion:'reduce'});
  page.setDefaultTimeout(60000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{
    if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text());
    if(m.type()==='warning')report.warnings=[...new Set([...(report.warnings||[]),m.text().slice(0,230)])];
  });
  page.on('response',r=>{if(r.status()>=400)report.errors.push([r.status(),r.url()])});
  await page.goto(url+'astra/');
  await q('#wideHint').waitFor();
  assert.equal(await page.title(),'ASTRA · 星海漫游 '+release);
  report.capabilities=await page.evaluate(()=>({touch:matchMedia('(pointer:coarse)').matches,
    dpr:devicePixelRatio,full:!!(document.fullscreenEnabled||document.webkitFullscreenEnabled),
    audio:typeof (globalThis.AudioContext??globalThis.webkitAudioContext)?.prototype?.createStereoPanner==='function',
    lock:!!screen.orientation?.lock,standalone:!!navigator.standalone}));
  assert.ok(report.capabilities.touch);
  if(!report.capabilities.full)assert.ok(await q('#wideStart').isHidden());
  if(!report.capabilities.audio){
    assert.ok(await q('#titleSound').isDisabled());
    assert.match(await q('#titleSound').innerText(),/声音不可用/);
  }
  await shot('title');
  await tap('#titleLog');await q('#book').waitFor();await shot('log');
  await tap('#close');await tap('#titleSettings');await tap('#openScreen');
  await q('#turnHelp').waitFor();
  assert.match(await q('#turnHelp').innerText(),/控制中心.*竖排方向锁定/);
  await tap('#installApp');
  await q('#installNote').waitFor();
  assert.match(await q('#installNote').innerText(),/Safari.*分享.*添加到主屏幕/);
  await shot('help');
  await page.setViewportSize({width:844,height:390});
  await page.waitForFunction(()=>document.getElementById('displayState').textContent==='已在横屏');
  await shot('wide');
  await tap('#closeScreen');await tap('#close');
  await tap('#startFlight');
  await page.waitForFunction(()=>+document.getElementById('hud').dataset.tick>50);
  if(await q('#skipGuide').isVisible())await tap('#skipGuide');
  assert.equal((await hud()).paused,'false');
  if(!report.capabilities.audio){
    assert.ok(await q('#listenStart').isHidden());
    assert.ok(!await page.evaluate(()=>localStorage.getItem('astra:muted:1')));
    assert.doesNotMatch(await q('#message').textContent(),/重试/);
  }
  await shot('flight');
  // Some headless ports omit the GPU surface in screenshots. Sample the
  // actual back buffer at the end of a drawn frame, before compositing.
  report.frame=await page.evaluate(()=>new Promise(resolve=>{
    const space=document.getElementById('space'),gl=space.getContext('webgl2');
    const probe=document.createElement('canvas');
    probe.width=64;probe.height=32;
    const ctx=probe.getContext('2d',{willReadFrequently:true});
    let tries=0;
    function inspect(){
      ctx.drawImage(space,0,0,64,32);
      const pixels=ctx.getImageData(0,0,64,32).data;
      let lit=0;
      for(let i=0;i<pixels.length;i+=4)if(Math.max(pixels[i],pixels[i+1],pixels[i+2])>32)lit++;
      if(!lit&&++tries<24)return requestAnimationFrame(inspect);
      resolve({lit,tries,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,
        error:gl.getError(),lost:gl.isContextLost()});
    }
    requestAnimationFrame(inspect);
  }));
  assert.ok(!report.frame.lost&&!report.frame.error&&report.frame.lit>8,JSON.stringify(report.frame));
  await tap('#pause');await tap('#log');await q('#book').waitFor();
  const stop=await hud();
  await page.setViewportSize({width:390,height:844});
  await shot('back-to-log');
  assert.equal(stop.paused,'true');
  assert.equal((await hud()).tick,stop.tick);
  await tap('#close');
  await page.waitForFunction(t=>+document.getElementById('hud').dataset.tick>t,+stop.tick);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS WebKit touch, archive, install guide, flight and return',report.webkit,report.frame);
}catch(error){
  report.failure=error.stack;
  if(page&&!page.isClosed())await page.screenshot({path:dir+'failure-'+Date.now()+'.png',scale:'css',timeout:8000}).catch(()=>{});
  throw error;
}finally{
  writeFileSync(dir+'report.json',JSON.stringify(report,null,2));
  await browser?.close();server.close();
}
