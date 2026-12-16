// Real CDP contacts and page lifecycle events in the built WebGL game.
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';
import {sessionCommands} from './lifecycle.mjs';
import {layoutId} from '../src/catalog.mjs';

const output = join(process.env.ASTRA_UI_RESULTS ?? fileURLToPath(new URL('../reports/browser/',import.meta.url)),'controls');
mkdirSync(output,{recursive:true});
const report = {
  passed:false, scope:'Chromium CDP touch emulation, Web Audio graph and background lifecycle. No physical device or sound-level measurement.',
  captures:[], states:{}, controls:{}, audio:{contexts:[],nodes:[]}, errors:[],
  layoutId,platform:process.platform,clock:'real',graphics:[],
};
const {server,url} = await startServer();
let browser, page, cdp;

async function open(touch) {
  const context = await browser.newContext({
    viewport:touch ? {width:390,height:844} : {width:1366,height:768},
    isMobile:touch, hasTouch:touch, reducedMotion:'no-preference', deviceScaleFactor:1,
  });
  page = await context.newPage();
  page.setDefaultTimeout(45_000);
  cdp = await context.newCDPSession(page);
  page.on('pageerror', error => report.errors.push(error.stack || error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || /shader error|GL_INVALID_|context lost/i.test(msg.text())) report.errors.push(msg.text());
  });
  page.on('requestfailed', req => report.errors.push(req.failure().errorText + ' ' + req.url()));
  page.on('response', res => {
    if (res.status() >= 400) report.errors.push(res.status() + ' ' + res.url());
  });
  if (!touch) {
    cdp.on('WebAudio.contextCreated', ({context}) => report.audio.contexts.push(context));
    cdp.on('WebAudio.audioNodeCreated', ({node}) => report.audio.nodes.push(node.nodeType));
    await cdp.send('WebAudio.enable');
  }
  await page.goto(url+'astra/?start=flight&quality=low');
  await page.locator('#hud').waitFor({state:'visible'});
  await until('tick',1);
  report.graphics.push(await page.locator('#space').evaluate(canvas=>{
    const gl=canvas.getContext('webgl2'), info=gl.getExtension('WEBGL_debug_renderer_info');
    return {renderer:gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      dpr:devicePixelRatio,buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
      offline:!navigator.onLine,quality:document.getElementById('hud').dataset.quality};
  }));
  assert.deepEqual(report.errors, []);
}

async function state(label) {
  const s = await page.locator('#hud').evaluate(hud => ({
    ...hud.dataset, hidden:hud.hidden, heading:parseInt(document.querySelector('#heading').textContent,10),
    speed:Number(document.querySelector('#speed').textContent),
  }));
  for (const key of ['tick','x','y','z','throttle','zoom','heading','speed']) {
    s[key] = Number(s[key]);
    assert.ok(Number.isFinite(s[key]),'missing telemetry '+key);
  }
  if (label) report.states[label] = s;
  return s;
}

async function until(field, value) {
  await page.waitForFunction(([field,value]) => {
    const actual = document.querySelector('#hud').dataset[field];
    return field === 'tick' ? Number(actual) >= value : actual === String(value);
  }, [field,value]);
}

async function capture(name) {
  const png=await page.screenshot({path:join(output,name+'.png')});
  report.captures.push({file:name+'.png',viewport:page.viewportSize()});
  return png;
}

function controlBoxes(ids) {
  return page.evaluate(ids => {
    return Object.fromEntries(ids.map(id => {
      const el = document.getElementById(id);
      const {left,top,right,bottom,width,height} = el.getBoundingClientRect();
      const x = left+width/2, y = top+height/2;
      const hit = el.contains(document.elementFromPoint(x,y));
      const inside = left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
      return [id,{x,y,width,height,inside,hit}];
    }));
  },ids);
}

async function layout(name, width, height) {
  const before = await state();
  const last=page.viewportSize();
  await page.setViewportSize({width,height});
  if((width>height)!==(last.width>last.height)){
    await until('paused',true);
    await page.locator('#close').tap();
    await until('paused',false);
  }
  await until('tick',before.tick+4);
  const boxes = await controlBoxes(['pause','stick','boost','cruise','brake','reverse','scan']);
  report.controls[name] = boxes;
  const png=await capture(name);
  // Inspect the composited frame next to the rocket. A lost WebGL frame
  // can still have a perfectly healthy DOM and a fully painted HUD.
  const pixels=await page.evaluate(async bytes=>{
    const frame=new Image();
    frame.src='data:image/png;base64,'+bytes;
    await frame.decode();
    const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
    canvas.width=frame.width;canvas.height=frame.height;
    ctx.drawImage(frame,0,0);
    const w=Math.floor(frame.width*.22), h=Math.floor(frame.height*.15);
    const x=Math.floor(.39*frame.width), y=Math.floor(.58*frame.height);
    const {data}=ctx.getImageData(x,y,w,h);
    let dark=0,lit=0;
    for(let i=0;i<data.length;i+=4) {
      const peak=Math.max(data[i],data[i+1],data[i+2]);
      if (peak>110) lit++;
      if (peak<70) dark++;
    }
    return {x,y,w,h,dark,lit,uncovered:document.elementFromPoint(innerWidth*.5,innerHeight*.65).id==='space'};
  },png.toString('base64'));
  report.captures.at(-1).rocket=pixels;
  assert.ok(pixels.uncovered && pixels.dark>10 && pixels.lit>10,
    'empty or covered rocket viewport '+name+' '+JSON.stringify(pixels));
  // The flight tools and immersive view must be reachable in settings,
  // without covering the sky before the pilot explicitly opens them.
  assert.equal(await page.locator('#hud :is(#identity,#hint,#roverKeys,#flightTools)').count(),0);
  assert.ok(await page.locator('#flightTools').isHidden());
  await page.locator('#pause').tap();
  await until('paused',true);
  assert.ok(await page.locator('#guide #flightTools').isVisible());
  Object.assign(boxes,await controlBoxes(['plan','view','photo','map','log','hide','resume']));
  for (const [id,box] of Object.entries(boxes)) {
    assert.ok(box.inside && box.hit && box.width >= 32 && box.height >= 32,
      name+' #'+id+' unreachable or clipped '+JSON.stringify(box));
  }
  await page.locator('#close').tap();
  await until('paused',false);
  return boxes;
}

const touch = (type, touchPoints = [], timestamp) =>
  cdp.send('Input.dispatchTouchEvent',{type,touchPoints,timestamp});

async function twoThumbs(name, boxes) {
  const {stick,boost} = boxes;
  const drive = {id:2,x:boost.x,y:boost.y};
  const steer = {id:1,x:stick.x,y:stick.y};
  const start = await state();
  await touch('touchStart',[steer,drive]);
  await touch('touchMove',[{...steer,x:steer.x+stick.width*.31,y:steer.y-stick.height*.08},drive]);
  await until('throttle',1);
  await until('tick',(await state()).tick+40);
  const held = await state(name+'Held');
  assert.equal(held.throttle,1);
  assert.ok(held.speed > start.speed && held.heading !== start.heading,'simultaneous thrust and yaw');
  assert.ok(await page.locator('#boost.pressed').count());
  await capture(name+'-two-thumbs');
  await touch('touchCancel');
  await until('throttle',0);
  const released = await state(name+'Released');
  assert.equal(await page.locator('.pressed').count(),0);
  assert.equal(await page.locator('#stick i').evaluate(knob => knob.style.transform),'');
  await until('tick',released.tick+96);
  const coast = await state();
  await until('tick',coast.tick+36);
  const settled = await state(name+'Settled');
  assert.equal(settled.throttle,0);
  assert.ok(settled.speed > 0 && settled.z !== released.z);
  const change = Math.abs(coast.heading-settled.heading);
  assert.ok(Math.min(change,360-change) <= 1,'turn input stuck after cancellation');
  await page.keyboard.press('r');
  await until('tick',settled.tick+8);
}

async function touchFlight() {
  await open(true);
  const portrait = await layout('portrait',390,844);
  await twoThumbs('portrait',portrait);
  const initial = await state('beforePinch');
  assert.equal(initial.zoom,1);
  await touch('touchStart',[{id:1,x:144,y:420},{id:2,x:246,y:420}]);
  await touch('touchMove',[{id:1,x:80,y:420},{id:2,x:310,y:420}]);
  await touch('touchEnd');
  await page.waitForFunction(() => Number(document.querySelector('#hud').dataset.zoom) < .75);
  const zoomed = await state('pinched');
  assert.equal(zoomed.heading,initial.heading);
  assert.equal(zoomed.view,'look');
  await capture('pinch');
  await page.locator('#center').tap();
  await until('view','chase');
  assert.equal((await state()).zoom,1);

  await page.keyboard.press('h');
  await page.locator('#hud').waitFor({state:'hidden'});
  await capture('pure-view');
  // Explicit CDP event times keep the two taps 120ms apart on slow renderers.
  const now = Date.now()/1000;
  for (const t of [now,now+.12]) {
    await touch('touchStart',[{x:195,y:422,id:1}],t);
    await touch('touchEnd',[],t+.04);
  }
  await page.locator('#hud').waitFor({state:'visible'});
  assert.equal((await state('doubleTap')).hidden,false);
  const landscape = await layout('landscape',844,390);
  await twoThumbs('landscape',landscape);
  const narrow=await layout('narrow',320,640);
  await twoThumbs('narrow',narrow);
  // Rotate while both contacts are captured. No old move may reignite.
  const drive={id:2,x:narrow.boost.x,y:narrow.boost.y};
  await touch('touchStart',[{id:1,x:narrow.stick.x+22,y:narrow.stick.y},drive]);
  await until('throttle',1);
  await page.setViewportSize({width:844,height:390});
  await until('throttle',0);
  const after=await state('rotated');
  assert.equal(await page.locator('.pressed').count(),0);
  assert.equal(await page.locator('#stick i').evaluate(knob=>knob.style.transform),'');
  await touch('touchCancel');
  await until('paused',true);
  await page.locator('#close').tap();
  await until('paused',false);
  await until('tick',after.tick+30);
  assert.equal((await state()).throttle,0);
  await capture('rotated');
  await page.keyboard.press('r');
  await layout('tablet-portrait',820,1180);
  await layout('tablet-landscape',1180,820);
  await page.locator('#pause').tap();
  await page.locator('#view').tap();
  await until('paused',false);
  await until('view','cockpit');
  await page.locator('#pause').tap();
  await page.locator('#photo').tap();
  assert.ok(await page.locator('#panel').isHidden());
  assert.ok(await page.locator('#studio').isVisible());
  await page.locator('#leave').tap();
  await until('paused',false);
  await page.context().close();
}

async function settings(assist, motion, sound) {
  await page.keyboard.press('Escape');
  await until('paused',true);
  for (const [id,on] of [[assist?'modeGuided':'modeManual',true],['motionToggle',motion],['sound',sound]]) {
    const button = page.locator('#'+id);
    assert.equal(await button.getAttribute('aria-pressed'),String(!on));
    await button.click();
    await page.locator('#'+id+'[aria-pressed="'+on+'"]').waitFor();
  }
  await capture(sound ? 'settings-sound-on' : 'settings-sound-off');
  await page.locator('#resume').click();
  await until('paused',false);
  await until('sound',sound);
  const s = await state(sound ? 'manual' : 'assisted');
  assert.equal(s.assist,String(assist));
  assert.equal(s.mode,assist?'guided':'manual');
  assert.equal(s.motion,String(motion));
}

async function switches() {
  await open(false);
  assert.equal(report.audio.contexts.length,0);
  assert.equal(await page.locator('#hud :is(#identity,#hint,#roverKeys,#flightTools)').count(),0);
  await page.locator('#pause').click();
  const original=page.viewportSize();
  await page.setViewportSize({width:1242,height:608});
  const {resume}=await controlBoxes(['resume']);
  assert.ok(resume.inside && resume.hit,'resume outside the short desktop viewport');
  assert.ok(await page.locator('#panel').evaluate(p=>p.scrollHeight<=p.clientHeight+1),
    'collapsed flight settings should fit the desktop');
  await page.setViewportSize(original);
  const summary=page.locator('#instructions > summary');
  assert.ok(await page.locator('#flightHelp').isHidden());
  await summary.click();
  assert.ok(await page.locator('#flightHelp').isVisible());
  assert.ok(await page.locator('#roverHelp').isHidden());
  assert.match(await page.locator('#flightHelp').innerText(),/Shift/i);
  await capture('flight-guide');
  await summary.click();
  await page.locator('#resume').click();
  await until('paused',false);
  await settings(false,false,true);
  assert.equal(report.audio.contexts.length,1);
  assert.ok(report.audio.nodes.some(node => /oscillator/i.test(node)));
  assert.ok(report.audio.nodes.some(node => /stereopanner/i.test(node)));
  await page.keyboard.down('w');
  await until('throttle',1);
  await until('tick',(await state()).tick+30);
  await page.keyboard.up('w');
  await until('throttle',0);
  await settings(true,true,false);
  assert.equal(report.audio.contexts.length,1);
  await page.context().close();
}

async function background() {
  const controller = await browser.newBrowserCDPSession();
  const {browserContextId} = await controller.send('Target.createBrowserContext');
  const {targetId} = await controller.send('Target.createTarget',{browserContextId,url:'about:blank'});
  const {sessionId} = await controller.send('Target.attachToTarget',{targetId,flatten:false});
  const send = sessionCommands(controller,sessionId);
  async function inspect(fn) {
    const {result,exceptionDetails} = await send('Runtime.evaluate',{
      expression:'('+fn.toString()+')()',awaitPromise:true,returnByValue:true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  const key = (type,code,key,windowsVirtualKeyCode) =>
    send('Input.dispatchKeyEvent',{type,code,key,windowsVirtualKeyCode});
  try {
    await send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,mobile:false,deviceScaleFactor:1});
    await send('Page.navigate',{url:url+'astra/?start=flight&quality=low'});
    const deadline = performance.now()+45_000;
    do {
      await sleep(100);
      assert.ok(performance.now() < deadline,'background fixture did not load');
    } while (!await inspect(() => Number(document.querySelector('#hud')?.dataset.tick)>0));
    await key('keyDown','KeyW','w',87);
    report.states.beforeBackground = await inspect(() => new Promise(resolve => {
      const hud = document.querySelector('#hud'), start = Number(hud.dataset.tick);
      window.visibilityLog = [];
      document.addEventListener('visibilitychange', event => {
        window.visibilityLog.push({trusted:event.isTrusted,hidden:document.hidden,...hud.dataset});
      });
      function check() {
        if (hud.dataset.throttle === '1' && Number(hud.dataset.tick) >= start+30) resolve({...hud.dataset});
        else requestAnimationFrame(check);
      }
      check();
    }));
    await controller.send('Target.createTarget',{browserContextId,url:'about:blank'});
    await send('Page.setWebLifecycleState',{state:'frozen'});
    const start = performance.now();
    await sleep(5100);
    report.backgroundMs = performance.now()-start;
    await send('Page.setWebLifecycleState',{state:'active'});
    await controller.send('Target.activateTarget',{targetId});
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    report.visibility = await inspect(() => window.visibilityLog);
    const hidden = report.visibility.find(e => e.trusted && e.hidden);
    assert.ok(hidden && report.visibility.some(e => e.trusted && !e.hidden),'missing trusted visibility transition');
    assert.equal(hidden.paused,'true');
    assert.ok(report.backgroundMs >= 5000);
    const paused = await inspect(() => ({...document.querySelector('#hud').dataset}));
    report.states.backFromBackground = paused;
    assert.equal(paused.paused,'true');
    for (const k of ['tick','x','y','z']) assert.equal(paused[k],hidden[k],k+' moved in background');
    const {data} = await send('Page.captureScreenshot');
    writeFileSync(join(output,'background-pause.png'),Buffer.from(data,'base64'));
    report.captures.push({file:'background-pause.png',viewport:{width:1366,height:768}});
    await inspect(() => {
      const hud = document.querySelector('#hud'), previous = Number(hud.dataset.tick);
      window.afterPause = new Promise(resolve => {
        const frames = [];
        const observer = new MutationObserver(() => {
          if (Number(hud.dataset.tick) <= previous) return;
          frames.push({...hud.dataset});
          if (Number(hud.dataset.tick) < previous+30) return;
          observer.disconnect();
          resolve(frames);
        });
        observer.observe(hud,{attributes:true,attributeFilter:['data-tick']});
      });
    });
    await key('keyDown','Escape','Escape',27);
    await key('keyUp','Escape','Escape',27);
    const frames = await inspect(() => window.afterPause);
    report.firstResumedFrame = frames[0];
    report.states.resumed = frames.at(-1);
    assert.ok(Number(frames[0].tick)-Number(paused.tick) <= 12,'background time replayed');
    assert.ok(frames.every(s => s.paused === 'false' && s.throttle === '0'),'thrust stuck after resume');
    await key('keyUp','KeyW','w',87);
  } finally {
    await controller.send('Target.disposeBrowserContext',{browserContextId});
  }
}

try {
  browser = await launchBrowser();
  report.browser = browser.version();
  await touchFlight();
  await switches();
  await background();
  assert.deepEqual(report.errors,[]);
  report.passed = true;
  console.log('PASS simultaneous touch, pinch, HUD, tablet layout, settings, audio graph and background pause');
} catch (error) {
  report.failure = error.stack;
  if (page && !page.isClosed()) {
    await page.screenshot({path:join(output,'failure.png'),timeout:8000}).catch(() => {});
    report.lastHud = await page.evaluate(() => ({...document.querySelector('#hud')?.dataset})).catch(() => null);
  }
  console.error(report.errors, report.lastHud);
  throw error;
} finally {
  writeFileSync(join(output,'report.json'), JSON.stringify(report,null,2));
  await browser?.close();
  server.close();
}
