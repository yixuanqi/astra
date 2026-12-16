// A2/A3. Touch events and CSS safe areas are emulated. A real phone and
// browser address bar are separate checks, including any performance claim.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {startServer} from '../tools/serve.mjs';
import {sessionCommands} from './lifecycle.mjs';
import {launchBrowser} from './launch.mjs';

const out=join(process.env.ASTRA_UI_RESULTS??'reports/browser','mobile');
mkdirSync(out,{recursive:true});
const report={passed:false,clock:'real',emulation:'Chromium CDP touch and safe areas, simulated toolbar resize',
  platform:process.platform,errors:[],captures:[],controls:[],visibility:[],started:new Date().toISOString()};
const {server,url}=await startServer();
let page,browser,cdp,insets;
const q=s=>page.locator(s);
const state=()=>q('#hud').evaluate(h=>({...h.dataset}));
const until=(key,value)=>page.waitForFunction(([k,v])=>document.querySelector('#hud').dataset[k]===String(v),[key,value]);
const touch=(type,touchPoints=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
const portrait={width:390,height:844,top:47,right:0,bottom:34,left:0};
const wide={width:844,height:390,top:9,right:35,bottom:23,left:44};
const short={...wide,width:640,height:320};

async function viewport({width,height,...edges}) {
  await page.setViewportSize({width,height});
  insets=edges;
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await page.waitForFunction(([w,h,t,b])=>{
    const hud=document.querySelector('#hud'),css=getComputedStyle(hud);
    return hud.clientWidth===w && hud.clientHeight===h &&
      parseFloat(css.getPropertyValue('--safe-top'))===t && parseFloat(css.getPropertyValue('--safe-bottom'))===b;
  },[width,height,insets.top,insets.bottom]);
}
async function shot(name) {
  report.captures.push({name,viewport:page.viewportSize(),insets,state:await state()});
  await page.screenshot({path:join(out,name+'.png')});
}
async function button(selector,scroll=false) {
  const el=q(selector);
  if(scroll)await el.scrollIntoViewIfNeeded();
  const box=await el.evaluate((e,safe)=>{
    const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    return {x,y,w:r.width,h:r.height,hit:e.contains(document.elementFromPoint(x,y)),
      inside:r.left>=safe.left-.5&&r.top>=safe.top-.5&&r.right<=innerWidth-safe.right+.5&&r.bottom<=innerHeight-safe.bottom+.5};
  },insets);
  report.controls.push({selector,...box});
  assert.ok(box.hit&&box.inside&&box.h>=32&&box.w>=32,selector+' unreachable '+JSON.stringify(box));
  return {x:box.x,y:box.y};
}
async function tap(selector,scroll=false){
  const {x,y}=await button(selector,scroll);
  await page.touchscreen.tap(x,y);
}
async function cockpit(name) {
  for(const b of ['#pause','#boost','#stick','#cruise','#reverse','#brake','#scan'])await button(b);
  await shot(name);
}
async function hold() {
  const a={...await button('#stick'),id:1}, b={...await button('#boost'),id:2};
  await touch('touchStart',[a,b]);
  await touch('touchMove',[{...a,x:a.x+23},b]);
  await until('throttle',1);
  assert.notEqual(await q('#stick i').evaluate(i=>i.style.transform),'');
  return [a,b];
}
async function released(){
  await until('throttle',0);
  assert.equal(await q('.pressed').count(),0);
  assert.equal(await q('#stick i').evaluate(i=>i.style.transform),'');
}
async function rotate(name,target) {
  const [a,b]=await hold();
  await shot(name+'-held');
  await viewport(target);
  await released();
  await touch('touchMove',[{...a,x:a.x+20},b]);
  await touch('touchCancel');
  await released();
  if(name!=='toolbar'){
    await until('paused',true);
    const frozen=await state();
    await shot(name+'-paused');
    for(const key of ['tick','x','y','z'])assert.equal((await state())[key],frozen[key]);
    await tap('#close');
    await until('paused',false);
    await released();
  }else assert.equal((await state()).paused,'false','address bar paused the flight');
  await cockpit(name+'-released');
}
async function background(){
  // As in controls.mjs, use Chrome's own target. Playwright pages stay
  // visible to the game even when another test tab is brought forward.
  const controller=await browser.newBrowserCDPSession();
  const {browserContextId}=await controller.send('Target.createBrowserContext');
  try {
    const {targetId}=await controller.send('Target.createTarget',{browserContextId,url:'about:blank'});
    const {sessionId}=await controller.send('Target.attachToTarget',{targetId,flatten:false});
    const send=sessionCommands(controller,sessionId);
    async function read(fn){
      const {result,exceptionDetails}=await send('Runtime.evaluate',{
        expression:'('+fn.toString()+')()',returnByValue:true,awaitPromise:true
      });
      if(exceptionDetails)throw new Error(exceptionDetails.exception?.description||exceptionDetails.text);
      return result.value;
    }
    const dispatch=(type,touchPoints=[])=>send('Input.dispatchTouchEvent',{type,touchPoints});
    await send('Emulation.setDeviceMetricsOverride',{width:640,height:320,mobile:true,deviceScaleFactor:1});
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
    await send('Page.navigate',{url:url+'astra/?start=flight&quality=low'});
    const deadline=Date.now()+45_000;
    while(!await read(()=>+document.querySelector('#hud')?.dataset.tick>0)){
      assert.ok(Date.now()<deadline,'background fixture failed to start');
      await sleep(75);
    }
    const points=await read(()=>{
      window.visibilityLog=[];
      document.addEventListener('visibilitychange',e=>window.visibilityLog.push({
        hidden:document.hidden,trusted:e.isTrusted,...document.querySelector('#hud').dataset
      }));
      return ['#stick','#boost'].map((selector,i)=>{
        const r=document.querySelector(selector).getBoundingClientRect();
        return {x:r.x+r.width/2+(i?0:22),y:r.y+r.height/2,id:i+1};
      });
    });
    await dispatch('touchStart',points);
    while(!await read(()=>document.querySelector('#hud').dataset.throttle==='1'&&!!document.querySelector('#stick i').style.transform)){
      assert.ok(Date.now()<deadline,'two-finger input did not engage');
      await sleep(50);
    }
    await controller.send('Target.createTarget',{browserContextId,url:'about:blank'});
    await send('Page.setWebLifecycleState',{state:'frozen'});
    await sleep(600);
    await send('Page.setWebLifecycleState',{state:'active'});
    await controller.send('Target.activateTarget',{targetId});
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    report.visibility=await read(()=>window.visibilityLog);
    const hidden=report.visibility.find(e=>e.trusted&&e.hidden);
    assert.ok(hidden&&report.visibility.some(e=>e.trusted&&!e.hidden),'trusted hide and return');
    const now=await read(()=>({...document.querySelector('#hud').dataset}));
    assert.equal(now.paused,'true');
    for(const key of ['tick','x','y','z'])assert.equal(now[key],hidden[key]);
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(out,'background.png'),Buffer.from(data,'base64'));
    assert.ok(await read(()=>!document.querySelector('.pressed')&&!document.querySelector('#stick i').style.transform));
    await dispatch('touchCancel');
    const close=await read(()=>{
      const r=document.querySelector('#close').getBoundingClientRect();
      return {id:3,x:r.x+r.width/2,y:r.y+r.height/2};
    });
    await dispatch('touchStart',[close]);await dispatch('touchEnd');
    await read(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    const after=await read(()=>({...document.querySelector('#hud').dataset}));
    assert.equal(after.paused,'false');
    assert.equal(after.throttle,'0');
    report.afterBackground=after;
  } finally {await controller.send('Target.disposeBrowserContext',{browserContextId})}
}
async function screen(){
  await tap('#pause');
  await tap('#fullscreen');
  await q('#fullscreen[aria-pressed=true]').waitFor();
  assert.ok(await page.evaluate(()=>document.fullscreenElement===document.documentElement));
  await shot('fullscreen');
  await tap('#fullscreen');
  await q('#fullscreen[aria-pressed=false]').waitFor();
  assert.ok(await page.evaluate(()=>!document.fullscreenElement));
  // Exercise an API rejection after the user has requested fullscreen.
  await page.evaluate(()=>{document.documentElement.requestFullscreen=()=>Promise.reject(new TypeError('denied'));});
  await tap('#fullscreen');
  await q('#screenNotice').waitFor();
  assert.match(await q('#screenNotice').innerText(),/无法全屏/);
  assert.equal(await q('#fullscreen').getAttribute('aria-pressed'),'false');
  await shot('denied');
  await page.evaluate(()=>{delete document.documentElement.requestFullscreen});
  await tap('#close');
  await until('paused',false);
}
// Start on the live contents, not the scrollbar. A button with
// touch-action:none here would make a thumb swipe impossible.
async function swipeToEnd(selector){
  const scroller=q(selector);
  const {x,y,distance,overflow}=await scroller.evaluate(e=>{
    const r=e.getBoundingClientRect();
    return {x:r.x+r.width*.72,y:r.bottom-22,distance:r.height*.58,overflow:e.scrollHeight-e.clientHeight};
  });
  assert.ok(overflow>0,'expected compact scroll area '+selector);
  await touch('touchStart',[{x,y,id:1}]);
  for(let i=1;i<=5;i++)await touch('touchMove',[{x,y:y-distance*i/5,id:1}]);
  await touch('touchEnd');
  await page.waitForFunction(sel=>{const e=document.querySelector(sel);return e.scrollTop+e.clientHeight>=e.scrollHeight-1},selector);
  report.controls.push({selector,offset:await scroller.evaluate(e=>e.scrollTop),overflow});
}
async function panels(width){
  await tap('#pause');
  await shot(width+'-settings');
  await tap('#openSave',true);
  await q('#saveDesk[open]').waitFor();
  await button('#exportSave',true);
  await button('#chooseSave',true);
  await shot(width+'-backup');
  await tap('#closeSave',true);
  await tap('#guideLab',true);
  await tap('#fieldTree',true);
  if(width===640)await swipeToEnd('#labBranches');
  await tap('[data-tech=G3]',width!==640);
  assert.equal(await q('[data-tech=G3]').getAttribute('aria-pressed'),'true');
  await button('#labAction',true);
  await button('#close');
  await shot(width+'-research');
  await tap('#labExit');
  await until('paused',false);
  await tap('#pause');
  await tap('#map');
  await button('#close');
  await button('#starRoutes');
  await button('#deepSky');
  await shot(width+'-atlas');
  await tap('#starGalaxy');
  await tap('#galaxyIn');
  await tap('#galaxyReset');
  if(width===640)await swipeToEnd('#galaxyDetail');
  await button('#galaxyObserve',width!==640);
  await shot(width+'-galaxy');
  await tap('#close');
  await until('paused',false);
  await released();
}
async function flight() {
  await viewport(portrait);
  await tap('#quietFlight');
  await tap('#pause');
  if(await q('#motionToggle').getAttribute('aria-pressed')==='true')await tap('#motionToggle',true);
  await tap('#resume',true);
  await until('motion',false);
  await cockpit('portrait');
  const focus=(await state()).focus;
  assert.ok(focus);
  await touch('touchStart',[{id:1,...await button('#scan')}]);
  await until('discoveries',focus);
  await touch('touchEnd');
  await shot('scan');
  await panels(390);
  await rotate('to-landscape',wide);
  await screen();
  await panels(844);
  await rotate('toolbar',{...wide,height:336});
  await viewport(short);
  await cockpit('compact');
  await touch('touchStart',[{id:1,x:275,y:160},{id:2,x:365,y:160}]);
  await touch('touchMove',[{id:1,x:207,y:160},{id:2,x:433,y:160}]);
  await touch('touchEnd');
  await page.waitForFunction(()=>Number(document.querySelector('#hud').dataset.zoom)<.75);
  await shot('pinch');
  await tap('#center');
  await until('zoom',1);
  await panels(640);
  await rotate('to-portrait',portrait);
  const h=await state();
  assert.equal(h.motion,'false');
  assert.equal(h.sound,'false');
  assert.equal(h.discoveries,focus);
}
try {
  browser=await launchBrowser();
  report.browser=browser.version();
  page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  page.setDefaultTimeout(30_000);
  cdp=await page.context().newCDPSession(page);
  page.on('pageerror',e=>report.errors.push(e.stack||e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error|context lost/i.test(m.text()))report.errors.push(m.text())});
  page.on('requestfailed',r=>report.errors.push(r.url()));
  await page.goto(url+'astra/?start=flight&quality=low');
  await page.waitForFunction(()=>+document.querySelector('#hud').dataset.tick>0);
  report.graphics=await q('#space').evaluate(canvas=>{
    const gl=canvas.getContext('webgl2'),info=gl.getExtension('WEBGL_debug_renderer_info');
    return {dpr:devicePixelRatio,renderer:gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER)};
  });
  await flight();
  await page.close();
  await background();
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS CDP safe areas, fullscreen and denial, scan, menus, pinch, held resize and background');
} catch(e) {
  report.failure=e.stack;
  if(page&&!page.isClosed())await page.screenshot({path:join(out,'failure.png'),timeout:5000}).catch(()=>{});
  throw e;
} finally {
  report.ended=new Date().toISOString();
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser?.close();
  server.close();
}
