// Real Chromium fullscreen on first launch. Additional routes inject only
// OS display capabilities and use a virtual clock to replay event ordering.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {launchBrowser} from './launch.mjs';
import {startServer} from '../tools/serve.mjs';
import {release} from '../src/version.mjs';

const dir='reports/browser/landscape/';
mkdirSync(dir,{recursive:true});
const report={passed:false,errors:[],captures:[],release,simulated:'OS result cases, direction lock and Safari capabilities'};
const {server,url}=await startServer();
const tall=[390,844,47,0,34,0],wide=[844,390,5,44,23,35],short=[640,320,9,35,23,44];
let page,browser,cdp,insets;
const q=s=>page.locator(s);
const state=()=>q('#hud').evaluate(e=>({...e.dataset}));
const calls=()=>page.evaluate(()=>window.osCalls);
const tick=async(n=2)=>{for(let i=0;i<n;i++)await page.clock.fastForward(100)};
async function layout([width,height,top,right,bottom,left]){
  insets={top,right,bottom,left};
  await page.setViewportSize({width,height});
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await tick(3);
}
async function check(selector){
  const r=await q(selector).evaluate((el,safe)=>{
    const r=el.getBoundingClientRect();
    const x=r.x+r.width/2,y=r.y+r.height/2;
    return {hit:el.contains(document.elementFromPoint(x,y)),w:r.width,h:r.height,x,y,
      inside:r.left>=safe.left-.6&&r.right<=innerWidth-safe.right+.6&&
        r.top>=safe.top-.6&&r.bottom<=innerHeight-safe.bottom+.6};
  },insets);
  assert.ok(r.hit&&r.inside&&r.h>=32&&r.w>=32,selector+JSON.stringify(r));
  return r;
}
async function tap(selector){
  await q(selector).scrollIntoViewIfNeeded();
  const {x,y}=await check(selector);
  await page.touchscreen.tap(x,y);await tick();
}
async function shot(name){
  report.captures.push({name,...page.viewportSize(),insets,events:await calls()});
  await page.screenshot({path:dir+name+'.png',scale:'css'});
  assert.deepEqual(report.errors,[]);
}
function watch(){
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)report.errors.push([r.status(),r.url()])});
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text())});
}
async function chromiumLaunch(){
  page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:844,height:390},
    reducedMotion:'reduce',deviceScaleFactor:1});
  watch();
  await page.goto(url+'astra/');
  await q('#wideStart').waitFor();
  assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
  await q('#startFlight').tap();
  await page.waitForFunction(()=>document.fullscreenElement===document.documentElement);
  await q('#pause').waitFor();
  if(await q('#skipGuide').isVisible())await q('#skipGuide').tap();
  await q('#pause').tap();
  await q('#fullscreen[aria-pressed=true]').waitFor();
  assert.equal((await state()).paused,'true');
  await q('#fullscreen').tap();
  await page.waitForFunction(()=>!document.fullscreenElement);
  await q('#close').tap();
  assert.equal((await state()).paused,'false');
  report.chromiumFullscreen=true;
  await page.context().close();
}
async function open(kind){
  const apple=kind==='ios';
  page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:844},
    reducedMotion:'reduce',deviceScaleFactor:1,...(apple?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1'}:{})});
  cdp=await page.context().newCDPSession(page);
  watch();
  await page.addInitScript(kind=>{
    const os=window.osCalls=[];
    let full=false;
    Object.defineProperties(document,{
      fullscreenElement:{get:()=>full?document.documentElement:null},
      fullscreenEnabled:{value:kind!=='ios'}
    });
    const change=()=>document.dispatchEvent(new Event('fullscreenchange'));
    Element.prototype.requestFullscreen=async function(){
      if(this!==document.documentElement)throw Error('expected full document');
      os.push('enter:'+navigator.userActivation.isActive);
      if(kind==='denied'||kind==='legacy-denied')throw new TypeError('fullscreen denied');
      full=true;change();
    };
    document.exitFullscreen=async()=>{full=false;os.push('exit');change()};
    Object.defineProperties(screen.orientation,{
      lock:{value:async dir=>{
        os.push('lock:'+dir);
        if(kind==='no-lock')throw new DOMException('denied','NotSupportedError');
      }},
      unlock:{value:()=>os.push('unlock')}
    });
    if(kind==='installed')Object.defineProperty(navigator,'standalone',{value:true});
    if(kind==='ios'){
      Object.defineProperty(window,'AudioContext',{value:undefined});
      Object.defineProperty(window,'webkitAudioContext',{value:undefined});
    }
    if(kind==='denied')Object.defineProperty(window,'localStorage',{get(){throw Error('disabled')}});
  },kind);
  await page.clock.install({time:new Date('2026-01-02T15:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-02T15:01:00Z'));
  if(kind.startsWith('legacy')){
    const {records}=JSON.parse(readFileSync(new URL('./fixtures/v0301-solved.json',import.meta.url)));
    await page.addInitScript(rows=>{
      for(const [key,value] of Object.entries(rows))localStorage.setItem(key,JSON.stringify(value));
    },records);
  }
  await page.goto(url+'astra/');
  await layout(tall);
  assert.equal(await page.title(),'ASTRA · 星海漫游 '+release);
  assert.ok(await q('#startFlight').isVisible());
  assert.deepEqual(await calls(),[]);
}
async function launch(){
  await tap('#startFlight');
  await tick(3);
  assert.equal((await state()).paused,'false');
  if(await q('#skipGuide').isVisible())await tap('#skipGuide');
}
async function pause(){
  await tap('#pause');
  assert.equal((await state()).paused,'true');
}
async function main(){
  await open('enabled');
  for(const id of ['wideStart','startFlight','titleLog','titleSettings','titleSound','replayIntro'])await check('#'+id);
  assert.equal(await q('#wideStart').getAttribute('aria-checked'),'true');
  await shot('portrait-title');
  await tap('#titleLog');
  assert.ok(await q('#book').isVisible());
  await shot('portrait-log');
  await tap('#close');
  await layout(short);
  for(const id of ['wideStart','startFlight','titleLog','titleSettings','titleSound','replayIntro'])await check('#'+id);
  await shot('compact-title');
  await layout(wide);
  assert.deepEqual(await calls(),[]);
  await launch();
  assert.deepEqual(await calls(),['enter:true','lock:landscape']);
  await pause();
  await tap('#openScreen');
  await check('#closeScreen');await check('#installApp');
  assert.match(await q('#displayState').innerText(),/已锁定/);
  await shot('locked');
  await tap('#releaseWide');
  assert.deepEqual(await calls(),['enter:true','lock:landscape','unlock']);
  await tap('#enterWide');await tap('#closeScreen');
  await tap('#log');
  assert.deepEqual((await calls()).slice(-2),['lock:landscape','unlock']);
  const frozen=await state();
  await layout(tall);
  assert.equal((await state()).tick,frozen.tick);
  assert.ok(await q('#book').isVisible());
  await shot('free-portrait-log');
  await tap('#close');await tick();
  assert.equal((await state()).paused,'false');
  await pause();
  await tap('#fullscreen');
  assert.equal((await calls()).at(-1),'exit');
  await tap('#close');
  await layout(wide);
  const stopped=await state();
  assert.equal(stopped.paused,'true');
  assert.equal(stopped.throttle,'0');
  await tick(15);
  assert.equal((await state()).tick,stopped.tick);
  await shot('rotation');
  await tap('#close');
  const restarted=await state();
  assert.equal(restarted.paused,'false');
  assert.ok(+restarted.tick>+stopped.tick);
  await layout([844,335,5,44,23,35]);
  assert.equal((await state()).paused,'false');
  await pause();await tap('#openScreen');
  await layout(short);
  await check('#closeScreen');await check('#enterWide');await check('#installApp');
  await shot('compact-settings');
  await page.context().close();
}
async function resume(){
  await open('legacy');
  await layout([320,568,20,0,12,0]);
  for(const id of ['wideStart','continueFlight','startFlight','titleLog','titleSettings','titleSound','replayIntro'])await check('#'+id);
  await shot('legacy-title');
  await tap('#titleLog');
  assert.ok(await q('#book').isVisible());
  await shot('legacy-log');
  await tap('#close');
  await layout(short);
  await shot('legacy-short');
  assert.deepEqual(await calls(),[]);
  await tap('#continueFlight');await tick(3);
  assert.deepEqual(await calls(),['enter:true','lock:landscape']);
  assert.equal((await state()).paused,'false');
  assert.ok(await q('#skipGuide').isHidden());
  await page.context().close();
}
async function lateTurn(){
  await open('legacy');
  await tap('#continueFlight');await tick(3);
  assert.deepEqual(await calls(),['enter:true','lock:landscape']);
  await layout(wide);
  assert.equal((await state()).paused,'false','OS handoff paused the pilot');
  await shot('auto-wide');
  await layout(tall);
  assert.equal((await state()).paused,'true','turning back should pause');
  await page.context().close();
  // After touching the pilot controls even a very early turn must pause.
  await open('legacy');
  await tap('#continueFlight');await tick(2);
  const point=await check('#stick');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y,id:2}]});
  await layout(wide);
  assert.equal((await state()).paused,'true');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await page.context().close();
  await open('legacy-denied');
  await tap('#continueFlight');await tick(3);
  assert.equal((await state()).paused,'false');
  assert.match(await q('#message').textContent(),/无法全屏/);
  await page.context().close();
}
async function optOut(){
  await open('enabled');
  await layout([320,568,20,0,12,0]);
  await tap('#wideStart');
  await shot('opt-out');
  await page.reload();await tick(3);
  assert.equal(await q('#wideStart').getAttribute('aria-checked'),'false');
  await launch();
  assert.deepEqual(await calls(),[]);
  await page.context().close();
}
async function fallback(kind){
  await open(kind);
  if(kind==='ios'){
    assert.ok(await q('#wideStart').isHidden());
    assert.match(await q('#wideLabel').innerText(),/横握/);
    await shot('ios-title');
  }
  await launch();
  const trace=await calls();
  if(kind==='installed')assert.deepEqual(trace,['lock:landscape']);
  if(kind==='denied')assert.deepEqual(trace,['enter:true']);
  if(kind==='no-lock')assert.deepEqual(trace,['enter:true','lock:landscape']);
  if(kind==='ios')assert.deepEqual(trace,[]);
  await pause();await tap('#openScreen');
  if(kind==='ios'){
    assert.match(await q('#turnHelp').innerText(),/控制中心.*竖排方向锁定/);
    assert.ok(await q('#enterWide').isHidden());
    assert.ok(await q('#titleSound').isDisabled());
    assert.ok(await q('#sound').isDisabled());
    assert.ok(await q('#listenStart').isHidden());
    await shot('ios-portrait');
    await page.evaluate(()=>{
      Object.defineProperties(screen,{width:{value:390},height:{value:844}});
      Object.defineProperty(window,'orientation',{value:90});
      window.dispatchEvent(new Event('orientationchange'));
    });
    await layout(wide);
    assert.equal(await q('#displayState').innerText(),'已在横屏');
    assert.ok(await q('#wideHint').isHidden());
  }
  if(kind==='denied')assert.match(await q('#screenResult').innerText(),/无法全屏/);
  if(kind==='no-lock'){
    assert.match(await q('#screenResult').innerText(),/横握/);
    assert.ok(await q('#releaseWide').isHidden());
    assert.equal(await q('#fullscreen').getAttribute('aria-pressed'),'true');
    assert.ok(await q('#enterWide').isEnabled());
    await layout(wide);
    assert.equal(await q('#screenResult').innerText(),'');
    assert.equal(await q('#displayState').innerText(),'已在横屏');
  }
  await shot(kind);
  await tap('#closeScreen');await tap('#close');await tick();
  assert.equal((await state()).paused,'false');
  await page.context().close();
}
try{
  browser=await launchBrowser();
  report.browser=browser.version();
  await chromiumLaunch();await main();await optOut();await resume();await lateTurn();
  for(const kind of ['denied','no-lock','ios','installed'])await fallback(kind);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS landscape launch, release, reading, rotation, lock and iOS fallback',report.captures.length);
}catch(error){
  report.failure=error.stack;
  if(page&&!page.isClosed())await page.screenshot({path:dir+'failure.png',scale:'css'}).catch(()=>{});
  throw error;
}finally{
  writeFileSync(dir+'report.json',JSON.stringify(report,null,2));
  await browser?.close();server.close();
}
