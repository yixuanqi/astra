// The normal game URL must present the opening. Use a real display clock
// and browser input, including in the disconnected single-file build.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';

const out=new URL('../reports/browser/opening/',import.meta.url);
mkdirSync(out,{recursive:true});
const report={passed:false,scope:'Real Chromium clock, WebGL, desktop and emulated touch',
  errors:[],captures:[],devices:[],controls:{},stages:{}};
const {server,url}=await startServer();
let browser,page;

// Observe stage boundaries independently of screenshot and RPC latency.
// Count the longest frame as slack for cold shader compilation on CI.
function observeOpening() {
  const events=window.openingEvents=[];
  let last,largestGap=0;
  function observe() {
    const opening=document.getElementById('opening');
    if (!opening || !document.getElementById('boot')?.hidden) return;
    const stage=opening.hidden?'flight':opening.dataset.stage;
    const time=performance.now();
    if (stage && stage!==events.at(-1)?.stage) {
      if (last!==undefined) largestGap=Math.max(largestGap,time-last);
      events.push({stage,time,largestGap});
      // Record launch's first synchronous HUD draw before coasting carries
      // a restored ship away from its saved position on the next frame.
      if (stage==='flight') {
        const {x,y,z,tick,throttle,recoveries,plan}=document.getElementById('hud').dataset;
        window.firstFlight={position:[+x,+y,+z],tick:+tick,throttle:+throttle,recoveries:+recoveries,plan};
      }
      last=time;
      largestGap=0;
    }
  }
  new MutationObserver(observe).observe(document,{subtree:true,attributes:true,
    attributeFilter:['data-stage','hidden']});
  function frame() {
    if (last!==undefined) {
      const now=performance.now();
      largestGap=Math.max(largestGap,now-last);
      last=now;
    }
    if (events.at(-1)?.stage!=='flight') requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

async function open(touch) {
  page=await browser.newPage({hasTouch:touch,isMobile:touch,offline:touch,
    viewport:touch?{width:360,height:740}:{width:1280,height:720},
    reducedMotion:touch?'reduce':'no-preference'});
  page.setDefaultTimeout(45000);
  await page.addInitScript(observeOpening);
  page.on('pageerror',err=>report.errors.push(err.message));
  page.on('console',msg=>{
    if(msg.type()==='error'||/GL_INVALID_|shader error/i.test(msg.text()))
      report.errors.push(msg.text().slice(0,250));
  });
  page.on('response',r=>{if (r.status()>=400) report.errors.push(r.status()+' '+r.url().slice(0,180));});
  if (touch) page.on('request',r=>{
    if (/^https?:/.test(r.url())) report.errors.push('offline request '+r.url());
  });
  await page.goto(touch?new URL('../offline/ASTRA.html',import.meta.url).href:url+'astra/');
  await page.waitForFunction(()=>window.openingEvents.length>0);
  const device=await page.evaluate(()=>{
    const gl=document.getElementById('space').getContext('webgl2');
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    return {offline:!navigator.onLine,gpu:gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER),
      first:window.openingEvents[0].stage};
  });
  report.devices.push(device);
  assert.equal(device.offline,touch);
  assert.equal(device.first,touch?'menu':'intro');
}
async function shot(name) {
  const png=await page.screenshot({path:fileURLToPath(new URL(name+'.png',out))});
  const info=await page.evaluate(()=>({
    stage:document.getElementById('opening').dataset.stage,
    tick:Number(document.getElementById('hud').dataset.tick??0),
    elapsed:Math.round(performance.now()-window.openingEvents[0].time),
  }));
  report.captures.push({name,...info,size:png.length});
  return png;
}
async function menu() {
  await page.locator('#opening[data-stage="menu"]').waitFor();
  await page.locator('#startFlight').waitFor();
  assert.ok(await page.locator('#hud').isHidden(),'HUD visible over menu');
  assert.equal(await page.locator('#hud').evaluate(el=>Number(el.dataset.tick??0)),0,
    'opening changed flight time');
}
async function checkMenuBackdrop() {
  const covered=await page.locator('#titleNav, #titleNav button:visible').evaluateAll(elements=>
    elements.filter(el=>{
      const s=getComputedStyle(el);
      return s.backgroundColor!=='rgba(0, 0, 0, 0)' || s.backgroundImage!=='none' ||
        s.boxShadow!=='none' || s.backdropFilter!=='none' ||
        ['Top','Right','Bottom','Left'].some(side=>parseFloat(s['border'+side+'Width'])>0);
    }).map(el=>el.id));
  assert.deepEqual(covered,[],'keep the game scene visible behind every menu item');
}
async function controls(name) {
  await checkMenuBackdrop();
  const ids=['startFlight','titleSettings','titleLog','replayIntro','titleSound'];
  if (await page.locator('#continueFlight').isVisible()) ids.push('continueFlight');
  const boxes=report.controls[name]=await page.evaluate(ids=>ids.map(id=>{
    const el=document.getElementById(id);
    const {left,right,top,bottom,width,height}=el.getBoundingClientRect();
    const x=left+width/2,y=top+height/2;
    return {id,x,y,visible:width>0 && height>0 && left>=0 && top>=0 &&
      right<=innerWidth && bottom<=innerHeight && el.contains(document.elementFromPoint(x,y))};
  }),ids);
  await shot(name);
  for (const box of boxes) assert.ok(box.visible,name+' '+box.id+' offscreen or covered');
  if (name==='desktop') assert.ok(boxes[0].x<640 && boxes[0].y>260,'expected a left-hand menu');
}
async function launch(touch) {
  if (touch) await page.locator('#startFlight').tap();
  else await page.locator('#startFlight').click();
  await page.locator('#opening').waitFor({state:'hidden'});
  await page.locator('#hud').waitFor();
  await page.waitForFunction(()=>+document.getElementById('hud').dataset.tick>0);
  const events=report.stages[touch?'mobile':'desktop']=await page.evaluate(()=>window.openingEvents);
  assert.equal(events.at(-1).stage,'flight');
  if (!touch) assert.ok(events.some(event=>event.stage==='enter'));
  const hud=page.locator('#hud');
  const first=await hud.evaluate(el=>({...el.dataset}));
  assert.equal(+first.throttle,0);
  await page.keyboard.down('w');
  await page.waitForFunction(tick=>{
    const d=document.getElementById('hud').dataset;
    return +d.tick>tick && +d.throttle>0 && d.sound==='true';
  },+first.tick);
  await shot(touch?'offline-flight':'desktop-flight');
  if (!touch) await page.waitForFunction(()=>+document.getElementById('hud').dataset.z < -8);
  await page.keyboard.up('w');
  await page.waitForFunction(()=>+document.getElementById('hud').dataset.throttle===0);
}

async function resumeSavedFlight() {
  await page.keyboard.press('Escape');
  await page.locator('#panel[open] #guide').waitFor();
  const anchor=await page.evaluate(()=>JSON.parse(localStorage.getItem('astra:safe:1'))?.find(p=>p.kind==='recent'));
  assert.ok(anchor?.position[2]<-3,'pause should save a point away from spawn');
  report.saved=anchor;
  // Keep the mouse off the menu so hover cannot change keyboard selection.
  await page.mouse.move(1200,36);
  await page.reload();
  await page.locator('#opening[data-stage="intro"] #skipIntro').waitFor();
  await page.keyboard.press('Escape');
  await menu();
  const resume=page.locator('#continueFlight');
  await resume.waitFor();
  assert.equal(await resume.getAttribute('aria-current'),'true');
  assert.ok((await page.locator('#titleAnchor').innerText()).trim());
  // A saved flight adds a whole menu row. Leave room for the lens above
  // the wordmark even on a small phone with four menu items.
  await page.setViewportSize({width:320,height:568});
  await controls('compact-resume');
  const mark=await page.locator('#wordmark').boundingBox();
  assert.ok(mark.y>568*.38 && mark.x>=0 && mark.x+mark.width<=320);
  await page.setViewportSize({width:1280,height:720});
  for (const [key,id] of [['ArrowDown','startFlight'],['ArrowUp','continueFlight']]) {
    await page.keyboard.press(key);
    assert.equal(await page.evaluate(()=>document.activeElement.id),id);
    assert.equal(await page.locator('#titleNav [aria-current="true"]').getAttribute('id'),id);
  }
  await checkMenuBackdrop();
  await shot('resume-menu');
  await page.keyboard.press('Enter');
  await page.locator('#opening').waitFor({state:'hidden'});
  await page.locator('#hud').waitFor();
  const first=report.resumed=await page.evaluate(()=>window.firstFlight);
  assert.equal(first.recoveries,1);
  assert.equal(first.throttle,0);
  assert.equal(first.plan,'');
  const distance=Math.hypot(...first.position.map((n,i)=>n-anchor.position[i]));
  assert.ok(distance<.01,'unexpected resume distance '+distance);
  await page.waitForFunction(tick=>+document.getElementById('hud').dataset.tick>tick+24,first.tick);
  assert.equal(await page.locator('#hud').getAttribute('data-throttle'),'0');
  await shot('resumed');
}

try {
  browser=await launchBrowser({hardware:process.argv.includes('--gpu')});
  report.browser=browser.version();
  await open(false);
  assert.equal(await page.locator('#firstLight').count(),0,'keep the sunrise clear of the floating emblem');
  for (const ms of [1200,4250,7300]) {
    await page.waitForFunction(t=>performance.now()-window.openingEvents[0].time>=t,ms);
    await shot('intro-'+ms);
  }
  await menu();
  const [intro,ready]=await page.evaluate(()=>window.openingEvents);
  assert.equal(ready.stage,'menu');
  const duration=report.durationMs=ready.time-intro.time;
  assert.ok(duration>=8000 && duration<=10000+ready.largestGap,'opening duration '+duration+' ms');
  await controls('desktop');
  const titleSound=page.locator('#titleSound');
  await titleSound.click();
  await page.waitForFunction(()=>document.getElementById('titleSound').getAttribute('aria-pressed')==='true');
  await page.keyboard.press('u');
  assert.equal(await titleSound.getAttribute('aria-pressed'),'false');
  assert.equal(await page.evaluate(()=>localStorage.getItem('astra:muted:1')),'1');
  await titleSound.click();
  await page.waitForFunction(()=>document.getElementById('titleSound').getAttribute('aria-pressed')==='true');
  for (const [button,section] of [['titleSettings','guide'],['titleLog','book']]) {
    await page.locator('#'+button).click();
    await page.locator('#panel[open] #'+section).waitFor();
    assert.equal(await page.locator('#resume').innerText(),'返回主菜单');
    await shot('menu-'+section);
    await page.locator('#close').click();
    await page.locator('#panel').waitFor({state:'hidden'});
    await menu();
  }
  for (const skip of ['Escape','click']) {
    await page.locator('#replayIntro').click();
    await page.locator('#opening[data-stage="intro"] #skipIntro').waitFor();
    if (skip==='click') await page.locator('#skipIntro').click();
    else await page.keyboard.press('Escape');
    await menu();
  }
  await page.keyboard.down('w');
  await page.keyboard.press('r');
  await page.keyboard.up('w');
  await menu();
  await launch(false);
  await resumeSavedFlight();
  await page.close();
  await open(true);
  await menu();
  await controls('portrait');
  await page.setViewportSize({width:740,height:360});
  await menu();
  await controls('landscape');
  await launch(true);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS real-time opening, menus, replay, skip, keyboard resume, flight and offline touch',Math.round(duration),'ms');
} catch(error) {
  report.failure=error.stack;
  if (page && !page.isClosed()) await shot('failure').catch(()=>{});
  throw error;
} finally {
  writeFileSync(new URL('report.json',out),JSON.stringify(report,null,2));
  await browser?.close();
  server.close();
}
