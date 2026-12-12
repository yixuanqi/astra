import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';
import {bodies,layoutId} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';

const output = join(process.env.ASTRA_UI_RESULTS ?? fileURLToPath(new URL('../reports/browser/',import.meta.url)),'atlas');
mkdirSync(output,{recursive:true});
const report = {passed:false,errors:[],captures:{},braking:[],layoutId,clock:'controlled 100 ms',platform:process.platform};
const {server,url} = await startServer();
let browser,page;

// Verify the actual stopping margin after 0.9 s of continuing the burn.
// This uses controlled initial poses, separate from the browser flights.
function braking() {
  const speed = flightConfig.cruiseSpeed;
  const start = 3*speed+speed*speed/flightConfig.brakeAccel;
  for (const id of ['blue','hole','rings','drift','pulse','dawn','dusk']) {
    const body = {...bodies.find(b=>b.id===id),position:[0,0,0]};
    const session = createFlightSession({...flightConfig,bodies:[body],
      position:[0,0,start],velocity:[0,0,-speed]});
    const command = {mode:'guided',throttle:1,cruise:true};
    const state = session.snapshot();
    let alert;
    while (state.tick<flightConfig.stepHz*20) {
      session.advance(1/30,()=>command);
      session.snapshot(state);
      alert = state.warning;
      if (alert) break;
    }
    assert.equal(alert?.id,id);
    assert.ok(alert.margin>0,id+' late warning');
    session.advance(.9,()=>command);
    session.advance(speed/flightConfig.brakeAccel+1,()=>({brake:true}));
    const rest = session.snapshot();
    const clearance = Math.hypot(...rest.position)-body.radius;
    assert.equal(rest.recoveries,0);
    assert.ok(clearance>0 && Math.hypot(...rest.velocity)<.01,id+' brake failed');
    report.braking.push({id,speed,margin:alert.margin,clearance});
  }
}
const read = ()=>page.locator('#hud').evaluate(el=>({...el.dataset}));
async function frames(n=1) {
  for (let i=0;i<n;i++) await page.clock.fastForward(100);
}
async function capture(name) {
  report.captures[name] = {...await read(),viewport:page.viewportSize(),offline:await page.evaluate(()=>!navigator.onLine)};
  await page.screenshot({path:join(output,name+'.png'),timeout:60_000});
  assert.deepEqual(report.errors,[]);
}
async function zoomChart() {
  const chart = page.locator('#chart');
  const scale = async()=>Number(await chart.getAttribute('data-scale'));
  const before = await read(), base = await scale();
  await page.keyboard.press('=');
  assert.ok(await scale()>base);
  await chart.hover();
  await page.mouse.wheel(0,80);
  await page.waitForFunction(base=>Number(document.querySelector('#chart').dataset.scale)<1.25*base,base);
  assert.ok(await scale()<1.25*base);
  const after=await read();
  for (const key of ['zoom','yaw','tick']) assert.equal(after[key],before[key]);
}
function assertAimed(s,id) {
  const b=bodies.find(b=>b.id===id), delta=b.position.map((v,i)=>v-Number([s.x,s.y,s.z][i]));
  const dot=(s.fx*delta[0]+s.fy*delta[1]+s.fz*delta[2])/Math.hypot(...delta);
  assert.ok(dot>Math.cos(Math.PI/180),'misaligned '+id+' at '+s.tick+': '+dot);
}
async function open(touch) {
  const viewport = touch ? {width:390,height:844} : {width:1366,height:768};
  page = await browser.newPage({viewport,hasTouch:touch,isMobile:touch});
  page.on('pageerror',e=>report.errors.push(e.stack || e.message));
  page.on('console',e=>{ if (e.type()==='error' || /GL_INVALID_|shader error/i.test(e.text())) report.errors.push(e.text()); });
  page.on('requestfailed',r=>report.errors.push(r.url()));
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  if (touch) await page.context().setOffline(true);
  await page.goto(touch ? new URL('../offline/ASTRA.html?start=flight&quality=low',import.meta.url).href : url+'astra/?start=flight&quality=low');
  await frames(2);
  report.renderer = await page.locator('#space').evaluate(canvas=>{
    const gl = canvas.getContext('webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  assert.equal((await read()).mode,'guided');
}

async function desktop() {
  await open(false);
  await page.keyboard.press('t');
  await page.keyboard.press('m');
  await frames();
  const frozen = await read();
  assert.equal(frozen.paused,'true');
  const chart = page.locator('#chart');
  assert.equal(await chart.getAttribute('data-mode'),'global');
  assert.equal(await page.locator('#objects button').count(),9);
  await capture('global');
  const groups = new Set(bodies.map(b=>b.group));
  assert.equal(groups.size,6);
  for (const group of groups) {
    await page.locator('#mapGroup').selectOption(group);
    assert.equal(await chart.getAttribute('data-mode'),'local');
    assert.equal(await chart.getAttribute('data-group'),group);
    const members = await page.locator('#objects button').evaluateAll(bs=>bs.map(b=>b.dataset.body));
    assert.deepEqual(members,bodies.filter(b=>b.group===group).map(b=>b.id));
    if (group==='pulse') await capture('pulse');
    if (group==='rings') {
      await zoomChart();
      await page.keyboard.press('=');
      await page.keyboard.press('=');
      await capture('ring-zoom');
    }
  }
  await page.locator('#globalMap').click();
  assert.equal((await read()).tick,frozen.tick);
  await page.locator('[data-body="blue"]').click();
  await frames();
  const pinned = await read();
  assert.equal(pinned.pin,'blue');
  assert.equal(pinned.throttle,'0');
  assert.equal(pinned.yaw,frozen.yaw);
  await page.keyboard.press('b');
  await frames(15);
  const turned = await read();
  assertAimed(turned,'blue');
  assert.equal(turned.pin,'blue');
  assert.ok(Number(turned.range)>bodies[0].scanRange);
  assert.notEqual(turned.focus,'blue','target remains outside scanning range');
  assert.equal(turned.throttle,'0');
  await capture('aligned');
  await page.keyboard.press('t');
  await page.keyboard.down('w');
  for (let i=0;i<100 && (await read()).recoveries==='0';i++) await frames();
  const rescued = await read();
  assert.equal(rescued.contact,'impact');
  assert.equal(rescued.contactBody,'blue');
  assert.equal(rescued.recoveries,'1');
  assert.equal(rescued.throttle,'0');
  assert.equal(rescued.contactSource,'trail');
  assert.match(await page.locator('#message').innerText(),/救援已减速/);
  // Repeated keydown while still physically held must not re-arm thrust.
  await page.keyboard.down('w');
  await frames(10);
  const idle = await read();
  assert.equal(idle.recoveries,'1');
  assert.equal(idle.throttle,'0');
  assert.equal(idle.plan,'');
  await capture('recovered');
  await page.keyboard.up('w');
  await page.keyboard.down('w');
  await frames();
  assert.equal((await read()).throttle,'1');
  await page.keyboard.up('w');
  await page.close();
}
async function stored() {
  await open(false);
  const legacy=[[2,0,7],[41,-9,-7],null,[9,1,0],[3,0,5]];
  await page.evaluate(trail=>{
    localStorage.setItem('astra:trail:1',JSON.stringify(trail));
    localStorage.setItem('astra:aurora:1',JSON.stringify([{id:'blue',position:[1,2,3],version:'0.3.0',tick:90}]));
  },legacy);
  await page.keyboard.down('w');
  await frames(16);
  await page.keyboard.up('w');
  await page.keyboard.press('Escape');
  const anchors=await page.evaluate(()=>JSON.parse(localStorage.getItem('astra:safe:1')));
  const saved=anchors.find(a=>a.kind==='recent');
  assert.equal(saved.layoutId,layoutId);
  assert.ok(saved.position[2]<-4);
  await page.reload();
  await frames(2);
  const start=await read();
  assert.equal(start.throttle,'0');
  assert.equal(start.discoveries,'blue');
  assert.ok(Math.abs(start.z)<.1);
  // Wait through 24 history samples and the 10 s automatic save before
  // touching a control. Drift at the spawn must not replace the old flight.
  await frames(120);
  const idle=report.afterRefresh=await read();
  assert.equal(Number(idle.tick)-Number(start.tick),12*flightConfig.stepHz);
  assert.equal(idle.throttle,'0');
  assert.equal(idle.recoveries,'0');
  assert.ok(Math.abs(idle.z-saved.position[2])>1);
  async function checkSaved() {
    const current=await page.evaluate(()=>JSON.parse(localStorage.getItem('astra:safe:1')).find(a=>a.kind==='recent'));
    assert.equal(current.sequence,saved.sequence);
    assert.equal(current.tick,saved.tick);
    assert.deepEqual(current.position,saved.position);
    assert.deepEqual(current.velocity,saved.velocity);
  }
  await checkSaved();
  await page.keyboard.press('Escape');
  await checkSaved();
  const button=page.locator('#safeReturn');
  assert.ok(await button.isEnabled());
  const info=await page.locator('#safeInfo').innerText();
  assert.match(info,/距此 .+ u/);
  const distance=Math.hypot(idle.x-saved.position[0],idle.y-saved.position[1],idle.z-saved.position[2]);
  assert.ok(info.includes('距此 '+distance.toFixed(1)+' u'),'distance to the saved flight '+info);
  await button.scrollIntoViewIfNeeded();
  await capture('safe-return');
  await button.click();
  await frames();
  const resumed=await read();
  assert.equal(resumed.recoveries,'1');
  assert.equal(resumed.contact,'manual');
  assert.equal(resumed.throttle,'0');
  assert.ok(Math.abs(resumed.z-saved.position[2])<.01,'pose did not match recent validated anchor');
  await page.keyboard.press('l');
  await page.locator('#history summary').click();
  assert.match(await page.locator('#entries small').innerText(),/旧布局历史坐标/);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('astra:trail:1'))),legacy);
  await capture('old-trail');
  await page.close();
}
async function touch() {
  await open(true);
  await page.locator('#pause').tap();
  await page.locator('#map').tap();
  await frames();
  await capture('portrait');
  await page.locator('#localMap').tap();
  assert.equal(await page.locator('#chart').getAttribute('data-group'),'blue');
  const chart=page.locator('#chart'), cdp=await page.context().newCDPSession(page);
  const box=await chart.boundingBox(), scale=Number(await chart.getAttribute('data-scale'));
  const before=await read(), x=box.x+box.width/2,y=box.y+box.height/2;
  const pinch=(type,span)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:
    span?[{id:8,x:x-span,y},{id:9,x:x+span,y}]:[]});
  await pinch('touchStart',38);await pinch('touchMove',80);await pinch('touchEnd');
  assert.ok(Number(await chart.getAttribute('data-scale'))>scale*1.5);
  const after=await read();
  for (const key of ['pin','tick','yaw','zoom','throttle']) assert.equal(after[key],before[key]);
  await capture('local');
  await page.locator('#globalMap').tap();
  await page.setViewportSize({width:844,height:390});
  await frames(2);
  await capture('landscape');
  const accessible = await page.locator('#panel').evaluate(el=>el.scrollHeight<=el.clientHeight+1);
  assert.ok(accessible,'landscape chart should show all objects and resume together');
  await page.locator('[data-body="rings"]').tap();
  await frames();
  assert.equal((await read()).pin,'rings');
  await page.locator('#align').tap();
  await frames(16);
  const turned = await read();
  assert.equal(turned.throttle,'0');
  assert.equal(turned.recoveries,'0');
  const [rx,,rz] = bodies.find(b=>b.id==='rings').position;
  assert.ok(Math.abs(Number(turned.yaw)-Math.atan2(rx,-rz)*180/Math.PI)<2,'touch did not align');
  await capture('touch-bearing');
  await page.locator('#pause').tap();
  await page.locator('#map').tap();
  await page.locator('[data-body="rings"]').tap();
  await frames();
  assert.equal((await read()).pin,'');
  await touchRecovery();
  await page.close();
}

async function touchRecovery() {
  await page.locator('#pause').tap();
  await page.locator('#map').tap();
  await page.locator('[data-body="blue"]').tap();
  await page.locator('#align').tap();
  await frames(23);
  assertAimed(await read(),'blue');
  const cdp = await page.context().newCDPSession(page);
  const boost = page.locator('#boost'), rect = await boost.boundingBox();
  const finger = {id:4,x:rect.x+rect.width/2,y:rect.y+rect.height/2};
  const touchEvent = (type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  await touchEvent('touchStart',finger);
  await frames(2);
  assert.equal((await read()).throttle,'1');
  assert.equal(await page.locator('#boost.pressed').count(),1);
  for (let i=0;i<90 && (await read()).danger!=='true';i++) await frames();
  const warning = await read();
  assert.equal(warning.threat,'blue');
  assert.ok(Number(warning.brakeMargin)>0,'warning arrived too late to brake');
  assert.ok(await page.locator('#caution').isVisible());
  assert.match(await page.locator('#caution').innerText(),/按住制动/);
  assert.ok(await page.locator('#beacon').isVisible(),'target reticle lost on approach');
  assert.ok(await page.locator('#markers .pinned span').isHidden(),'duplicate range covers the warning');
  await capture('touch-warning');
  for (let i=0;i<35 && (await read()).recoveries==='0';i++) await frames();
  const rescued = await read();
  assert.equal(rescued.recoveries,'1');
  assert.equal(rescued.contact,'impact');
  assert.equal(rescued.contactBody,'blue');
  assert.equal(rescued.throttle,'0');
  assert.equal(await page.locator('.pressed').count(),0);
  // Keep the original contact alive across the recovery and move it in
  // the button. Only a fresh press should be able to light the engine.
  await touchEvent('touchMove',{...finger,x:finger.x+4});
  await frames(10);
  assert.equal((await read()).throttle,'0');
  assert.equal((await read()).recoveries,'1');
  await touchEvent('touchEnd');
  await capture('touch-recovered');
  await touchEvent('touchStart',finger);
  await frames(2);
  assert.equal((await read()).throttle,'1');
  await touchEvent('touchCancel');
  await frames();
  assert.equal((await read()).throttle,'0');
}

try {
  braking();
  browser=await launchBrowser();
  report.browser=browser.version();
  await desktop();
  await stored();
  await touch();
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS delayed braking, dual-scale chart, free steering and held key and touch through recovery');
} catch (error) {
  report.failure=error.stack;
  if (page && !page.isClosed()) await capture('failure').catch(()=>{});
  throw error;
} finally {
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2));
  await browser?.close();
  server.close();
}
