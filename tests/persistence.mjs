// B08. Drive the public controls against the built B1 pages. The only data
// injected is old/corrupt storage (or its failure), never flight state.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {startServer} from '../tools/serve.mjs';
import {layoutId} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {launchBrowser} from './launch.mjs';
import {sessionCommands} from './lifecycle.mjs';
import {chartCode,markStar} from './itineraries.mjs';

const output=join(process.env.ASTRA_UI_RESULTS ?? fileURLToPath(new URL('../reports/browser/',import.meta.url)),'persistence');
mkdirSync(output,{recursive:true});
const report={platform:process.platform,layoutId,passed:false,states:{},graphics:[],captures:[],errors:[],network:[],steps:[]};
const oldKey='astra:aurora:1', trail='astra:trail:1', safe='astra:safe:1';
const discoveries='astra:discovery:1:';
const {server,url}=await startServer();
let browser,page,scenario;

const read=async label=>{
  const s=await page.locator('#hud').evaluate(h=>({...h.dataset}));
  assert.equal(s.layout,layoutId);
  if (label) report.states[label]=s;
  return s;
};
async function step(n=1) {
  for (let i=0;i<n;i++) await page.clock.fastForward(100);
}
async function capture(name) {
  await read(name);
  await page.screenshot({path:join(output,name+'.png'),timeout:60_000});
  report.captures.push(name+'.png');
  assert.deepEqual(report.errors,[]);
}
async function press(key,n) {
  report.steps.push({scenario,key,frames:n});
  if (!n) await page.keyboard.press(key);
  else {await page.keyboard.down(key);await step(n);await page.keyboard.up(key);}
  await step();
}
async function open(name,{offline=false,prepare}={}) {
  scenario=name;
  const viewport=offline ? {width:390,height:844} : {width:800,height:500};
  page=await browser.newPage({viewport,isMobile:offline,hasTouch:offline,deviceScaleFactor:1});
  page.setDefaultTimeout(60_000);
  page.on('pageerror',e=>report.errors.push(e.stack ?? e.message));
  page.on('console',e=>{ if (e.type()==='error' || /GL_INVALID_|shader error/i.test(e.text())) report.errors.push(e.text()); });
  page.on('requestfailed',r=>report.errors.push(r.url()));
  page.on('request',request=>{ if (offline && /^(http|ws)s?:/i.test(request.url())) report.network.push(request.url()); });
  await page.clock.install({time:new Date('2026-01-01T08:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T08:01:00Z'));
  if (prepare) await page.addInitScript(prepare);
  if (offline) await page.context().setOffline(true);
  const target=offline ? new URL('../offline/ASTRA.html?start=flight&quality=low&metrics',import.meta.url).href :
    url+'PhotoGallery/astra/?start=flight&quality=low&metrics';
  await page.goto(target);
  await step(2);
  const s=await read();
  assert.equal(s.throttle,'0');
  assert.ok(Math.abs(s.z)<.1 && s.tick>0,'unexpected starting point');
  report.graphics.push({name,target,clock:'100 ms controlled',viewport,...await page.locator('#space').evaluate(c=>{
    const gl=c.getContext('webgl2'), debug=gl.getExtension('WEBGL_debug_renderer_info');
    return {renderer:gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],offline:!navigator.onLine,dpr:devicePixelRatio};
  })});
  assert.deepEqual(report.errors,[]);
}
async function migration() {
  await open('migration');
  const old={id:'blue',tick:9,version:'0.3.0',position:[0,2,-21]}, path=[[0,0,0],[3,1,-11],null,[19,0,8],[21,0,6]];
  const invalid={schema:1,layoutId:'a-030',worldVersion:'0.4.0',kind:'recent',phase:'free',bodyId:null,
    sequence:9,tick:122,position:[399,51,-12],velocity:[0,0,0],quaternion:[0,0,0,1],throttle:1};
  await page.evaluate(({old,path,invalid,oldKey,trail,safe})=>{
    localStorage.setItem(oldKey,JSON.stringify([old,old,{...old,id:'unknown-future'}]));
    localStorage.setItem(trail,JSON.stringify(path));
    localStorage.setItem(safe,JSON.stringify([invalid]));
    localStorage.setItem('astra:trail:2',JSON.stringify({layoutId:'a-030',points:[[42,0,10],[20,0,0]]}));
    localStorage.setItem('astra:pilot:1','manual');
  },{old,path,invalid,oldKey,trail,safe});
  await page.reload();await step(2);
  const start=await read('migration-start');
  assert.equal(start.discoveries,'blue');
  assert.equal(start.tp,'4','duplicate and unknown legacy scans must not add TP');
  assert.equal(start.mode,'manual');
  assert.equal(start.throttle,'0');
  assert.ok(Math.abs(start.z)<.1 && start.saved==='0');
  await press('Escape');
  assert.ok(await page.locator('#safeReturn').isDisabled());
  await press('Escape');
  await press('f',10);
  assert.equal((await read()).discoveries,'blue,belt');
  assert.equal((await read()).tp,'8');
  await press('w',16);
  await press('Escape');
  const db=await page.evaluate(({oldKey,trail,safe})=>({
    log:JSON.parse(localStorage.getItem(oldKey)),old:JSON.parse(localStorage.getItem(trail)),
    safe:JSON.parse(localStorage.getItem(safe)),recent:JSON.parse(localStorage.getItem('astra:trail:2')),
  }),{oldKey,trail,safe});
  assert.deepEqual(db.log.map(r=>r.id),['blue','unknown-future','belt']);
  assert.deepEqual(db.log[0],old);
  assert.equal(db.log.at(-1).layoutId,layoutId);
  assert.deepEqual(db.old,path);
  assert.equal(db.recent.layoutId,layoutId);
  assert.ok(db.recent.points.every(p=>!p || Math.abs(p[0])<1));
  assert.equal(db.recent.history[0].layoutId,'a-030');
  const anchor=db.safe.find(p=>p.kind==='recent');
  assert.equal(anchor.layoutId,layoutId);
  assert.ok(anchor.position[2]<-3);
  await page.reload();await step(2);
  const fresh=await read('migration-refreshed');
  assert.equal(fresh.tp,'8','a second legacy import must be idempotent');
  assert.equal(fresh.throttle,'0');assert.equal(fresh.plan,'');
  assert.ok(Math.abs(fresh.z)<.1 && fresh.saved==='1');
  // Allow a real 12 s of simulation to elapse, including the auto-save.
  await step(120);
  const idle=await read('migration-idle-12s');
  assert.equal(Number(idle.tick)-Number(fresh.tick),12*flightConfig.stepHz);
  assert.equal(idle.throttle,'0');assert.equal(idle.plan,'');
  assert.equal(idle.recoveries,'0');
  assert.ok(Math.abs(idle.z-anchor.position[2])>1);
  async function checkAnchor() {
    const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).find(p=>p.kind==='recent'),safe);
    assert.equal(saved.layoutId,layoutId);
    assert.equal(saved.sequence,anchor.sequence);
    assert.equal(saved.tick,anchor.tick);
    assert.deepEqual(saved.position,anchor.position);
    assert.deepEqual(saved.velocity,anchor.velocity);
  }
  await checkAnchor();
  await press('l');
  await page.locator('#history summary').click();
  await page.locator('#historyLayout').selectOption('1');
  assert.match(await page.locator('#entries').innerText(),/旧布局历史坐标/);
  assert.equal(await page.locator('#entries article').count(),2);
  await capture('migrated-log');
  await press('l');await press('Escape');
  await checkAnchor();
  await page.locator('#safeReturn').click();await step();
  const resumed=await read('migration-resumed');
  assert.equal(resumed.throttle,'0');
  assert.equal(resumed.recoveries,'1');
  assert.ok(Math.abs(resumed.z-anchor.position[2])<.01);
  await capture('resumed');
  await page.close();
}
async function faults() {
  await open('corrupt');
  const broken=[oldKey,trail,'astra:trail:2','astra:observations:1',safe,discoveries+'scan:belt'];
  await page.evaluate(keys=>keys.forEach(k=>localStorage.setItem(k,'{"incomplete":')),broken);
  await page.reload();await step(2);
  assert.equal((await read()).discoveries,'');
  await press('f',10);
  const backups=await page.evaluate(keys=>keys.map(k=>localStorage.getItem(k+':damaged')),broken);
  assert.deepEqual(backups,broken.map(()=>'{"incomplete":'));
  await page.reload();await step(2);
  assert.equal((await read()).discoveries,'belt');
  assert.equal((await read()).tp,'4');
  await press('l');
  await capture('repaired-log');
  // Only this test context's ASTRA namespace. Clear the per-fact records
  // as well as the old journal, then prove the cold start is unidentified.
  await page.evaluate(()=>{
    for (const key of Object.keys(localStorage)) if (key.startsWith('astra:')) localStorage.removeItem(key);
  });
  await page.reload();await step(2);
  const cold=await read('cleared');
  assert.equal(cold.discoveries,'');
  assert.equal(cold.tp,'0');
  assert.equal(await page.locator('#target').innerText(),chartCode('belt'));
  await page.close();
  for (const [name,prepare] of [
    ['blocked',()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError');}})],
    ['quota',()=>{Storage.prototype.setItem=function(){throw new DOMException('full','QuotaExceededError');};}],
  ]) {
    await open(name,{prepare});
    await press('f',10);
    assert.equal((await read()).discoveries,'belt');
    assert.equal((await read()).tp,'4');
    assert.match(await page.locator('#scanResultReward').innerText(),/\+4 TP.*仅本次/);
    assert.doesNotMatch(await page.locator('#message').innerText(),/已写入/);
    await press('w',15);await press('ArrowRight',6);
    const flown=await read(name+'-flight');
    assert.ok(flown.z<-5 && flown.yaw>10);
    await press('x',10);
    await press('r');await press('l');
    assert.match(await page.locator('#storage').innerText(),/不可用/);
    assert.equal(await page.locator('#entries article').count(),1);
    await capture(name+'-memory');
    await page.reload();await step(2);
    const restarted=await read(name+'-fresh');
    assert.equal(restarted.discoveries,'');assert.equal(restarted.throttle,'0');
    assert.equal(restarted.tp,'0');
    await page.close();
  }
}

async function offline() {
  await open('offline',{offline:true});
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  const cdp=await page.context().newCDPSession(page);
  async function down(id) {
    const button=page.locator('#'+id);
    await button.scrollIntoViewIfNeeded();
    const finger=await button.evaluate(button=>{
      const r=button.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
      if(!button.contains(document.elementFromPoint(x,y))) throw Error(button.id+' obstructed');
      return {id:1,x,y};
    });
    report.steps.push({scenario,hold:id,finger,tick:(await read()).tick});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[finger]});
  }
  const up=()=>cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await down('scan');await step(10);await up();
  assert.equal((await read()).discoveries,'belt');
  assert.equal((await read()).tp,'4');
  await page.locator('#pause').tap();
  await page.locator('#plan').tap();
  await page.locator('#destinations [data-id="blue"]').tap();
  await page.locator('#landStart').tap();await step(2);
  await down('burn');
  for (let i=0;i<180 && !(await read()).landed;i++) await step();
  const landed=await read();
  assert.equal(landed.landed,'blue');
  assert.equal(landed.discoveries,'belt','touchdown is not a scan');
  const evidence=await page.evaluate(prefix=>Object.keys(localStorage)
    .filter(key=>key.startsWith(prefix)).map(key=>JSON.parse(localStorage.getItem(key))),discoveries);
  assert.ok(evidence.some(e=>e.key==='land:blue' && e.points===8));
  assert.ok(evidence.some(e=>e.key==='observe:blue:cloud' && e.points===8));
  assert.ok(!evidence.some(e=>e.key==='scan:blue'));
  assert.equal(+landed.tp,evidence.reduce((sum,e)=>sum+e.points,0));
  assert.equal(landed.recoveries,'0');
  assert.equal(landed.paused,'false');
  assert.equal(await page.locator('#burn.pressed').count(),1);
  await capture('offline-held-touchdown');
  await step(14);await up();await step();
  assert.equal(await page.locator('#panel').isVisible(),false);
  assert.equal(await page.locator('.pressed').count(),0);
  await page.locator('#pause').tap();
  await page.locator('#log').tap();
  assert.match(await page.locator('#observations').innerText(),/穿过云层/);
  assert.doesNotMatch(await page.locator('#book').innerText(),/沧蓝星/);
  assert.ok((await page.locator('#observations').innerText()).includes(chartCode('blue')));
  await capture('offline-cloud-log');
  await page.locator('#resume').tap();await step();
  await down('liftOff');await step(8);await up();await step();
  const rising=await read('offline-rising');
  assert.equal(rising.landed,'');
  assert.ok(Math.hypot(rising.vx,rising.vy,rising.vz)>.5);
  await capture('offline-rising');
  await page.locator('#pause').tap();
  await page.locator('#map').tap();
  await page.locator('#starFilter').selectOption('visited');
  await page.locator('#starSearch').tap();
  assert.deepEqual(await page.locator('#starResults [data-body]').evaluateAll(rows=>rows.map(b=>b.dataset.body)),['blue']);
  assert.doesNotMatch(await page.locator('#starResults').innerText(),/沧蓝星/);
  await markStar(page,'blue',selector=>page.locator(selector).tap());
  await page.locator('#align').tap();
  await step(30);
  await down('cruise');
  for (let i=0;i<120 && (await read()).recoveries==='0';i++) await step();
  const reset=await read();
  assert.equal(reset.recoveries,'1'); assert.equal(reset.throttle,'0');
  assert.equal(reset.contact,'impact');
  assert.equal(reset.contactBody,'blue');
  assert.equal(reset.discoveries,'belt');
  assert.equal(reset.tp,landed.tp,'the same cloud and an impact must not pay twice');
  await up();
  await capture('offline-rescue');
  const previousYaw=reset.yaw;
  const stick=await page.locator('#stick').boundingBox();
  await down('stick');
  // A terrain-normal liftoff leaves the recovered ship rolled. A diagonal
  // stick motion exercises both world heading and the local forward vector.
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:stick.x+stick.width*.75,y:stick.y+stick.height*.25}]});
  await step(6);await up();await step();
  const turned=await read();
  assert.notEqual(turned.yaw,previousYaw);
  assert.ok(turned.fx*reset.fx+turned.fy*reset.fy+turned.fz*reset.fz<Math.cos(.45));
  assert.equal(turned.recoveries,'1');assert.equal(turned.throttle,'0');
  await capture('offline-takeover');
  assert.deepEqual(report.network,[]);
  await page.close();
}

async function incidentBackground() {
  const controller=await browser.newBrowserCDPSession();
  const {browserContextId}=await controller.send('Target.createBrowserContext');
  const {targetId}=await controller.send('Target.createTarget',{browserContextId,url:'about:blank'});
  const {sessionId}=await controller.send('Target.attachToTarget',{targetId,flatten:false});
  const send=sessionCommands(controller,sessionId);
  async function readTarget(fn,arg) {
    const expression='('+fn.toString()+')('+(JSON.stringify(arg)??'')+')';
    const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  const key=(type,code,key,windowsVirtualKeyCode)=>send('Input.dispatchKeyEvent',{type,code,key,windowsVirtualKeyCode});
  const keyPress=async(...args)=>{await key('keyDown',...args);await key('keyUp',...args);};
  const state=()=>readTarget(()=>({...document.getElementById('hud').dataset}));
  const screenshot=async name=>{
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(output,name+'.png'),Buffer.from(data,'base64'));
    report.captures.push(name+'.png');
  };
  try {
    await send('Emulation.setDeviceMetricsOverride',{width:800,height:500,mobile:false,deviceScaleFactor:1});
    await send('Page.navigate',{url:url+'astra/?start=flight&quality=low&metrics'});
    const deadline=performance.now()+60_000;
    while (!await readTarget(()=>Number(document.querySelector('#hud')?.dataset.tick)>0)) {
      if (performance.now()>deadline) throw Error('background test did not load');
      await sleep(100);
    }
    report.graphics.push(await readTarget(()=>{
      const c=document.querySelector('#space'),gl=c.getContext('webgl2'), debug=gl.getExtension('WEBGL_debug_renderer_info');
      window.lifecycle=[];
      document.addEventListener('visibilitychange',e=>lifecycle.push({trusted:e.isTrusted,hidden:document.hidden,...document.querySelector('#hud').dataset}));
      return {name:'incident',clock:'real',renderer:gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],offline:!navigator.onLine,dpr:devicePixelRatio};
    }));
    await keyPress('KeyM','m',77);
    // Keep both clicks trusted, including the map node, on this real-time page.
    for (const selector of ['#starNodes button[data-body="blue"]','#starMark']) {
      const p=await readTarget(css=>{
        const el=document.querySelector(css);
        const r=el.getBoundingClientRect(), x=r.left+r.width/2,y=r.top+r.height/2;
        return {x,y,hit:el.contains(document.elementFromPoint(x,y))};
      },selector);
      assert.ok(p.hit,selector+' is not clickable');
      for (const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,button:'left',clickCount:1});
    }
    await keyPress('KeyB','b',66);
    const initial=await state();
    const until=async condition=>{
      const deadline=performance.now()+90_000;
      let s;
      while (!condition(s=await state())) {
        if (performance.now()>deadline) throw Error('real-time flight failed '+JSON.stringify(s));
        await sleep(40);
      }
      return s;
    };
    const turned=await until(s=>s.tick>=Number(initial.tick)+190);
    assert.equal(turned.pin,'blue');
    assert.equal(turned.throttle,'0');
    await key('keyDown','ShiftLeft','Shift',16);
    const hit=await until(s=>s.recoveries==='1' || s.tick>Number(turned.tick)+720);
    assert.equal(hit.contact,'impact');
    assert.equal(hit.recoveries,'1');
    assert.equal(hit.throttle,'0');
    report.states.impact=hit;
    await controller.send('Target.createTarget',{browserContextId,url:'about:blank'});
    await send('Page.setWebLifecycleState',{state:'frozen'});
    await sleep(1200);
    await send('Page.setWebLifecycleState',{state:'active'});
    await controller.send('Target.activateTarget',{targetId});
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    const events=await readTarget(()=>lifecycle);
    report.visibility=events;
    const hidden=events.find(e=>e.trusted && e.hidden);
    assert.ok(hidden && events.some(e=>e.trusted && !e.hidden));
    assert.ok(hidden.tick-hit.contactTick<120,'background switch happened outside the accident feedback');
    const paused=await state();
    assert.equal(paused.paused,'true');
    assert.equal(paused.tick,hidden.tick);
    await screenshot('incident-paused');
    await keyPress('Escape','Escape',27);
    const back=await until(s=>s.tick>=Number(paused.tick)+600);
    assert.equal(back.recoveries,'1');
    assert.equal(back.events,hit.events);
    assert.equal(back.throttle,'0');
    assert.equal(back.plan,'');
    assert.equal(back.paused,'false');
    report.states.resumed=back;
    await screenshot('incident-resumed');
    await key('keyUp','ShiftLeft','Shift',16);
    await key('keyDown','ArrowRight','ArrowRight',39);
    // Read after dispatch. A real-time screenshot can span several frames.
    const pressed=await state();
    const controlled=await until(s=>s.tick>=Number(pressed.tick)+48);
    await key('keyUp','ArrowRight','ArrowRight',39);
    report.states.takenOver=controlled;
    assert.notEqual(controlled.yaw,back.yaw);
    assert.equal(controlled.recoveries,'1');
  } catch(error) {
    await screenshot('background-failure').catch(()=>{});
    throw error;
  } finally { await controller.send('Target.disposeBrowserContext',{browserContextId}); }
}

try {
  browser=await launchBrowser();
  report.browser=browser.version();
  await migration();
  await faults();
  await offline();
  await incidentBackground();
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS B08 historical logs, storage faults, safe refresh, offline landing/rescue and trusted background recovery');
} catch(error) {
  report.failure=error.stack;
  if (page && !page.isClosed()) await capture('failure').catch(()=>{});
  throw error;
} finally {
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2));
  await browser?.close();server.close();
}
