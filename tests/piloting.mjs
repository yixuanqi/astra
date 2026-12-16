import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {Vector3} from 'three';
import {mountLegacyCatalog} from './fixtures.mjs';
import {createRig} from '../src/camera.mjs';
import {bodies} from '../src/catalog.mjs';
import {markStar} from './itineraries.mjs';
import {launchBrowser} from './launch.mjs';
import {startServer} from '../tools/serve.mjs';

const hardware = process.argv.includes('--hardware');
const output = fileURLToPath(new URL('../reports/browser/piloting'+(hardware?'-native':'')+'/',import.meta.url));
mkdirSync(output,{recursive:true});
const report={passed:false,scenes:{},errors:[]};
const {url,server} = await startServer();
let browser, page, legacy;
const key = code=>page.keyboard.press(code);
const state = ()=>page.locator('#hud').evaluate(el=>({...el.dataset,speed:Number(document.querySelector('#speed').textContent)}));
async function frames(n=1,held=null) {
  if (held) await page.keyboard.down(held);
  for (let i=0;i<n;i++) await page.clock.fastForward(100);
  if (held) await page.keyboard.up(held);
}
async function button(id) {
  const b=page.locator('#'+id);
  await b.scrollIntoViewIfNeeded();
  const point = await b.boundingBox();
  assert.ok(point && point.width>=30 && point.height>=30, id+' hidden');
  const x=point.x+point.width/2, y=point.y+point.height/2;
  assert.ok(await b.evaluate((el,[x,y])=>el.contains(document.elementFromPoint(x,y)),[x,y]),id+' occluded');
  return {x,y};
}
async function click(id) {
  const {x,y}=await button(id);
  await page.mouse.click(x,y);
}
async function openPlanner() {
  await click('pause');
  await click('plan');
}
async function capture(name) {
  if(legacy) name='A-'+name;
  const s=report.scenes[name]=await state();
  console.log(name,s.tick,s.plan,s.mode,s.altitude,s.orbit,s.stable);
  // A virtual-clock burst can queue many SwiftShader frames before the
  // compositor reads back a PNG. Only the readback gets a longer deadline.
  const png = await page.screenshot({path:join(output,name+'.png'),timeout:hardware?15000:60000});
  if (name==='landscape' || name==='phone-compact') {
    // Sample the unobstructed world beside the ship, not the DOM instruments.
    const fraction = await page.evaluate(async data=>{
      const img=new Image();
      img.src='data:image/png;base64,'+data;
      await img.decode();
      const c=document.createElement('canvas');
      c.width=48;c.height=24;
      const ctx=c.getContext('2d');
      ctx.drawImage(img,.27*img.width,.45*img.height,.16*img.width,.22*img.height,0,0,48,24);
      const pixels=ctx.getImageData(0,0,48,24).data;
      let lit=0;
      for (let i=0;i<pixels.length;i+=4) if (pixels[i+2]>42) lit++;
      return lit/(48*24);
    },png.toString('base64'));
    s.worldVisible=fraction;
    assert.ok(fraction>.6,name+' WebGL canvas blank during orientation change');
  }
  assert.deepEqual(report.errors,[]);
  return s;
}
async function open(touch=false, historical=false) {
  legacy=historical;
  const viewport=touch?{width:390,height:844}:hardware?{width:1366,height:768}:{width:850,height:510};
  page=await browser.newPage({viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:1});
  if(legacy) await mountLegacyCatalog(page);
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>report.errors.push(e.stack));
  page.on('console',m=>{if (m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text())) report.errors.push(m.text());});
  page.on('requestfailed',r=>report.errors.push(r.url()));
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  if (touch) await page.context().setOffline(true);
  const suffix='?start=flight&quality='+(hardware?'high':'low')+'&metrics=1';
  await page.goto(touch?new URL('../offline/ASTRA.html'+suffix,import.meta.url).href:url+'astra/'+suffix);
  await frames(2);
  assert.equal((await state()).mode,'guided');
  report.renderer=await page.locator('#space').evaluate(c=>{
    const gl = c.getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
}

async function steer() {
  const {width:w,height:h} = page.viewportSize();
  await capture('start');
  // A displayed point on the blue planet. No access to the simulated pose.
  const s=await state(), blue=new Vector3(...bodies.find(b=>b.id==='blue').position);
  const camera=createRig(bodies);
  camera.resize(w,h);
  camera.update({position:[+s.x,+s.y,+s.z],velocity:[+s.vx,+s.vy,+s.vz],quaternion:[0,0,0,1]},.1,true,false);
  camera.camera.updateMatrixWorld();
  const projected=blue.clone().project(camera.camera);
  const x=legacy?w/2-h*.60:(1+projected.x)*w/2, y=legacy?h*.44:(1-projected.y)*h/2;
  assert.equal(await page.evaluate(([x,y])=>document.elementFromPoint(x,y).id,[x,y]),'space');
  await page.mouse.click(x,y);
  await frames(13);
  const turned=await capture('aimed');
  if(legacy) {
    assert.equal(turned.focus,'blue');
    assert.ok(Number(turned.yaw)<-25 && Number(turned.yaw)>-40);
  } else {
    const nose=new Vector3(+turned.fx,+turned.fy,+turned.fz);
    turned.aimError=nose.angleTo(blue.sub(new Vector3(+turned.x,+turned.y,+turned.z)));
    assert.ok(turned.aimError<.03);
    assert.equal(+turned.accel,0);
    assert.equal(+turned.throttle,0);
  }
  assert.ok(await page.locator('#drift').isVisible());
  await page.mouse.move(w/2,h/2);await page.mouse.down({button:'right'});
  await page.mouse.move(w*.65,h*.52); await frames(3);
  assert.equal((await state()).view,'look');
  await page.mouse.up({button:'right'}); await frames(10);
  const after=await state();
  assert.equal(after.view,'chase');
  assert.equal(after.yaw,turned.yaw);
  await page.mouse.move(w/2,h/2);await page.mouse.down();
  await page.mouse.move(w/2+80,h/2-10);await page.mouse.up();await frames(11);
  assert.ok(Number((await state()).yaw)>Number(after.yaw)+15);
  await key('r');await frames(1);
  await frames(5,'d');
  const side=await state();
  assert.ok(Number(side.x)>.1 && Math.abs(Number(side.yaw))<1);
  await frames(5,'Space');assert.ok(Number((await state()).y)>.1);
  await frames(5,'Control');assert.ok(Number((await state()).y)>Number(side.y));
  await frames(6,'x');assert.ok((await state()).speed<.01);
  await key('r');await frames(2);
}
async function stabilize(limit) {
  for(let i=0;i<limit;i++) {
    if((await state()).stable==='true')return;
    await frames();
  }
  assert.equal((await state()).stable,'true','orbit formation exceeded physical budget');
}

// B06, on a fresh production page. Point at the belt independently of
// the orbit target. Releasing G should leave the ongoing F scan intact.
async function scanWhileBurning() {
  await open();
  await openPlanner();await click('orbitStart');await frames(2);
  await key('m');await markStar(page,'belt');
  await key('b');await frames(18);
  const start=await state();
  assert.equal(start.destination,'blue');
  assert.equal(start.focus,'belt');
  assert.equal(start.piloting,'false');
  assert.equal(start.discoveries,'');
  const progress=()=>page.locator('#scan i').evaluate(el=>parseFloat(el.style.width));
  await page.keyboard.down('f');await frames(3);
  const partial=await progress();
  assert.ok(partial>0 && partial<100);
  await page.keyboard.down('g');await frames(3);
  const both=await capture('scan-and-burn');
  assert.equal(both.focus,'belt');
  assert.equal(both.discoveries,'');
  assert.equal(both.piloting,'true');
  assert.ok(+both.engine>0 && both.speed>start.speed);
  const overlap=await progress();
  assert.ok(overlap>partial && overlap<100);
  await page.keyboard.up('g');await frames(3);
  const finished=await state();
  assert.equal(finished.discoveries,'belt');
  assert.equal(finished.piloting,'false');
  assert.equal(+finished.engine,0);
  await page.keyboard.down('g');await frames();
  await page.keyboard.up('f');await frames(2);
  const relit=await state();
  assert.equal(relit.discoveries,'belt');
  assert.equal(relit.destination,'blue');
  assert.equal(relit.piloting,'true');
  assert.ok(+relit.engine>0 && relit.speed>finished.speed);
  await page.keyboard.up('g');await frames();
  const cutoff=await state();
  assert.equal(cutoff.piloting,'false');
  assert.equal(+cutoff.engine,0);
  assert.equal(cutoff.recoveries,'0');
  report.scanBurn={start,partial,overlap,finished,relit,cutoff};
  await page.close();
}
async function orbit() {
  await openPlanner();await frames();
  await capture('planner');
  await click('orbitStart');await frames(3);
  let s=await capture('armed');
  assert.equal(s.plan,'orbit');assert.equal(s.destination,'blue');
  assert.equal(s.piloting,'false');assert.equal(Number(s.engine),0);
  await page.keyboard.down('g');await frames(9);
  assert.equal((await state()).piloting,'true');
  await page.keyboard.up('g');await frames();
  s=await capture('cutoff');
  assert.equal(s.piloting,'false');assert.equal(Number(s.engine),0);
  await page.keyboard.down('g');await frames(18);
  await capture('braking');if(legacy)await frames(40);else await stabilize(92);
  await page.keyboard.up('g');await frames(5);
  s=await capture('orbit');
  assert.equal(s.stable,'true');assert.equal(s.orbit,'orbit');
  assert.equal(s.piloting,'false');assert.equal(Number(s.engine),0);
  assert.ok(Math.abs(Number(s.altitude)-4)<.08);
  await frames(10);const later=await state();
  assert.notEqual(later.z,s.z);assert.equal(later.orbit,'orbit');
  await click('replan');await click('landStart');await frames();
  await page.keyboard.down('g');await frames(27);await capture('descent');
  await frames(38);await page.keyboard.up('g');await frames(2);
  s=await capture('landed');assert.equal(s.landed,'blue');assert.equal(s.speed,0);
  await frames(7);assert.equal((await state()).x,s.x);
  await click('replan');await click('orbitStart');await frames(48,'g');await frames(2);
  s=await capture('launch');assert.equal(s.stable,'true');assert.equal(s.landed,'');
  assert.equal(s.recoveries,'0');
  await key('j');await frames();assert.equal((await state()).plan,'');
}
async function alternatives() {
  await key('r');await frames(2);await key('o');
  await click('modeExplore');
  await click('direction');
  await page.locator('#height').focus();await key('ArrowRight');
  await click('orbitStart');await frames();await stabilize(119);
  const auto=await capture('auto');
  assert.equal(auto.stable,'true');assert.equal(auto.mode,'explore');assert.equal(auto.piloting,'true');
  assert.ok(Math.abs(Number(auto.altitude)-4.5)<.08);
  await frames(2,'w');const manual=await state();
  assert.equal(manual.plan,'');assert.equal(manual.piloting,'false');
  await key('o');await click('modeManual');await click('orbitStart');await frames(5,'g');
  const only=await capture('manual');
  assert.equal(only.mode,'manual');assert.equal(only.piloting,'false');assert.equal(Number(only.engine),0);
  await frames(3,'z');assert.equal((await state()).throttle,'-1');
  await click('abort');await frames();
  await page.reload();await frames(2);
  assert.equal((await state()).mode,'manual');assert.equal((await state()).plan,'');
  await page.close();
}

async function localOrbit() {
  await open();
  await key('o');
  await page.locator('#height').focus();await key('Home');
  await click('orbitStart');await page.keyboard.down('g');await stabilize(120);await page.keyboard.up('g');await frames(3);
  const low = await capture('low-orbit');
  assert.ok(Number(low.altitude)<1.05 && Number(low.altitude)>.95);
  assert.equal(low.stable,'true');
  assert.equal(low.danger,'false');
  await key('t');await frames(2);
  await capture('prediction');
  await key('t');await key('j');
  await key('r');await frames(2);
  assert.ok(await page.locator('#pause #pilotLabel').isVisible());
  await click('pause');await click('modeExplore');await click('resume');await frames();
  await key('o');
  await page.locator('[data-id="drift"]').click();
  await click('landStart');
  for(let i=0;i<40 && !(await state()).landed;i++) await frames(10);
  const ice=await capture('ice-landing');
  assert.equal(ice.landed,'drift');assert.equal(ice.recoveries,'1');assert.equal(ice.speed,0);
  await page.close();
}

// Depart the pad vertically, translate, ease down onto the water with
// lateral momentum, then lift clear. Entire replay uses visible controls.
async function skimming() {
  await open();
  await openPlanner();await click('landStart');await frames();
  await page.keyboard.down('g');
  let cloud=false;
  for(let i=0;i<145 && !(await state()).landed;i++) {
    await frames();
    if (!cloud && (await state()).field==='cloud') {
      await capture('cloud-transit');
      cloud=true;
    }
  }
  await page.keyboard.up('g');
  assert.ok(cloud);
  assert.equal((await state()).landed,'blue');
  await key('j');
  await page.keyboard.down('Space');
  await page.clock.fastForward(50);
  await page.keyboard.up('Space');
  await frames(5,'d');await frames(2,'Control');await frames(3);
  const splash=await capture('skimming');
  assert.equal(splash.sliding,'blue');
  assert.equal(splash.contact,'skim');
  assert.ok(+splash.tangentSpeed>1.5 && +splash.normalSpeed<=.55);
  await frames(4);
  assert.ok((await state()).speed<splash.speed);
  await frames(4,'Space');
  const lift=await capture('depart-water');
  assert.equal(lift.sliding,'');
  assert.equal(lift.landed,'');
  assert.equal(lift.recoveries,'0');
  assert.ok(lift.speed>1);
  await page.close();
}

async function touch() {
  await open(true);await openPlanner();await capture('phone-planner');
  await click('orbitStart');await frames(2);
  const cdp=await page.context().newCDPSession(page);
  // The CDP command can return before Chromium delivers pointercancel.
  // Synchronize against the trusted DOM event, without ticking the simulation.
  const events=report.touchEvents=[];
  async function dispatch(type,id='burn') {
    const event={touchStart:'pointerdown',touchCancel:'pointercancel',touchEnd:'pointerup'}[type];
    const touchPoints=type==='touchStart'?[await button(id)]:[];
    const tick=(await state()).tick;
    await page.evaluate(event=>{
      window.touchReceipt=new Promise(resolve=>document.addEventListener(event,e=>{
        resolve({id:e.target.closest('button')?.id,type:e.type,trusted:e.isTrusted,
          tick:document.querySelector('#hud').dataset.tick,pointer:e.pointerType});
      },{once:true,capture:true}));
    },event);
    await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    let timer;
    try {
      const receipt=await Promise.race([page.evaluate(()=>window.touchReceipt),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('missing '+event)),15000);})]);
      events.push(receipt);
      assert.deepEqual(receipt,{id,type:event,trusted:true,tick,pointer:'touch'});
      assert.equal(await page.locator('#'+id).evaluate(b=>b.classList.contains('pressed')),type==='touchStart');
    } finally {clearTimeout(timer);}
  }
  await dispatch('touchStart');
  await frames(7);
  assert.equal((await state()).piloting,'true');
  await dispatch('touchCancel');
  await frames(1);
  const cancelled=await state();
  assert.equal(cancelled.piloting,'false');
  assert.equal(+cancelled.tick,+events.at(-1).tick+12);
  assert.equal(+cancelled.accel,0);
  await dispatch('touchStart');
  await stabilize(112);
  await dispatch('touchEnd');
  await frames(2);
  const s=await capture('phone-orbit');assert.equal(s.stable,'true');assert.equal(s.recoveries,'0');
  await click('replan');await click('landStart');await frames(1);
  await dispatch('touchStart');
  await frames(58);
  await dispatch('touchEnd');
  await frames(2);
  const onGround=await capture('phone-landed');
  assert.equal(onGround.landed,'blue');assert.equal(onGround.paused,'false');
  await dispatch('touchStart','liftOff');
  await frames(3);
  await dispatch('touchEnd','liftOff');
  await frames(1);
  const lifted = await state();
  assert.equal(lifted.landed,''); assert.equal(lifted.plan,''); assert.ok(lifted.speed>.4);
  await openPlanner();await click('orbitStart');await frames();
  await click('fold');await capture('phone-compact');
  const arrow=await page.locator('#drift.edge').boundingBox();
  const folded=await page.locator('#flightPlan.folded').boundingBox();
  assert.ok(arrow && folded && arrow.y>=folded.y+folded.height,'folded planner covered the velocity marker');
  await page.setViewportSize({width:844,height:390});
  await page.waitForFunction(()=>innerWidth===844 && innerHeight===390);
  await frames();
  assert.equal(await page.locator('#hud').getAttribute('data-paused'),'true');
  await click('close');await frames();
  assert.equal(await page.locator('#hud').getAttribute('data-paused'),'false');
  await capture('landscape');await button('burn');await button('boost');await click('abort');
  await page.close();
}
try {
  browser=await launchBrowser({hardware});
  await open(false,true);await steer();await page.close();
  await open(false,true);await orbit();await page.close();
  await open();await steer();await page.close();
  await scanWhileBurning();
  await open();await orbit();await alternatives();await touch();
  await skimming();
  await localOrbit();
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS aiming, independent look, translation, unpowered orbit, descent, launch, takeover, manual and offline touch');
} catch (e) {
  report.failure=e.stack;
  if (page && !page.isClosed()) await capture('failure').catch(()=>{});
  console.error(report.errors);
  throw e;
} finally {
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2));
  await browser?.close();server.close();
}
