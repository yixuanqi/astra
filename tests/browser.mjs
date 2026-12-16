import {mountLegacyCatalog} from './fixtures.mjs';
import {point} from './itineraries.mjs';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {startServer} from '../tools/serve.mjs';

const output = fileURLToPath(new URL('../reports/browser/', import.meta.url));
mkdirSync(output, {recursive:true});
const chrome = process.env.CHROME_BIN || (process.platform === 'win32' ?
  [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map(dir => join(dir, 'Google/Chrome/Application/chrome.exe')).find(existsSync)
  : undefined);
const report = {
  passed:false, node:process.version, os:process.platform, captures:[], states:{},
  graphics:[], console:[], errors:[],
  scope:'Chromium SwiftShader smoke test. Touch emulation only. No physical-device or frame-rate certification.',
};
const {server, url} = await startServer();
let browser, page;

async function openPage(touch) {
  page = await browser.newPage({
    viewport:touch ? {width:390, height:844} : {width:1366, height:768},
    isMobile:touch, hasTouch:touch, deviceScaleFactor:1,
  });
  page.setDefaultTimeout(60_000);
  page.on('pageerror', error => report.errors.push(error.stack || error.message));
  page.on('console', msg => {
    const text = msg.text();
    report.console.push({type:msg.type(), text, location:msg.location()});
    if (msg.type() === 'error' || /shader error|VALIDATE_STATUS false|GL_INVALID_|context lost/i.test(text)) {
      report.errors.push(text);
    }
  });
  page.on('response', res => {
    if (res.status() >= 400) report.errors.push(res.status() + ' ' + res.url());
  });
  page.on('requestfailed', req => report.errors.push(req.failure().errorText + ' ' + req.url()));
}

async function state(name) {
  const data = await page.locator('#hud').evaluate(hud => ({
    ...hud.dataset, speed:document.querySelector('#speed').textContent,
    heading:document.querySelector('#heading').textContent,
  }));
  for (const key of ['x','y','z','tick','throttle','speed']) {
    data[key] = Number(data[key]);
    assert.ok(Number.isFinite(data[key]), 'missing numeric telemetry ' + key);
  }
  if (name) {
    report.states[name] = data;
    console.log(name, data.tick, data.view, data.discoveries);
  }
  return data;
}

// Simulation ticks, not elapsed wall time, govern all held inputs. A slow
// software-rendered frame can span several integration steps on the CI runner.
async function until(field, value) {
  await page.waitForFunction(([field, value]) => {
    const actual = document.querySelector('#hud').dataset[field];
    return field === 'tick' ? Number(actual) >= value : actual === value;
  }, [field, value]);
}
async function advance(ticks) {
  await until('tick', (await state()).tick + ticks);
}

async function ready() {
  await page.locator('#hud').waitFor({state:'visible'});
  await until('tick', 1);
  const info = await page.locator('#space').evaluate(canvas => {
    const gl = canvas.getContext('webgl2');
    if (!gl || gl.isContextLost()) throw new Error('WebGL 2 unavailable');
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer:gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      version:gl.getParameter(gl.VERSION), width:gl.drawingBufferWidth, height:gl.drawingBufferHeight,
      error:gl.getError(),
    };
  });
  report.graphics.push({url:page.url(), viewport:page.viewportSize(), ...info});
  assert.ok(info.width > 0 && info.height > 0);
  assert.equal(info.error, 0, 'WebGL error during initialization');
  assert.equal((await state()).quality, 'low');
  assert.deepEqual(report.errors, []);
}

async function capture(name, sceneOnly = false) {
  const file = name + '.png';
  const png = await page.screenshot({
    path:join(output, file), style:sceneOnly ? '#hud {visibility:hidden!important}' : undefined,
  });
  report.captures.push(file);
  if (!sceneOnly) return;
  // Sample the composited frame, not a cleared WebGL backbuffer. Hide the HUD
  // to prevent a blank game with visible instruments from passing the check.
  const contrast = await page.evaluate(async base64 => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 72;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, 128, 72);
    const {data} = ctx.getImageData(0, 0, 128, 72);
    let bright = 0, dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      const peak = Math.max(data[i], data[i+1], data[i+2]);
      if (peak > 90) bright++;
      if (peak < 50) dark++;
    }
    // The warm upper arc of the far side of the accretion disk is visible
    // above the shadow only when light is bent. Exclude the direct disk.
    let arc = 0;
    for (let y = 16; y < 25; ++y) {
      for (let x = 73; x < 90; ++x) {
        const i = (y * 128 + x) * 4;
        if (data[i] > 140 && data[i] > data[i+2] + 35) ++arc;
      }
    }
    return {bright, dark, arc};
  }, png.toString('base64'));
  report.graphics.at(-1).contrast = contrast;
  assert.ok(contrast.bright > 20 && contrast.dark > 20, 'missing light or shadow in ' + file);
}

async function desktop() {
  await openPage(false);
  await page.goto(url + '?start=flight&quality=low');
  await ready();
  const start = await state('spawn');
  assert.equal(start.focus, 'belt');
  assert.equal(start.discoveries, '');
  await capture('desktop');
  await capture('outer-system', true);

  // Capturing screenshots can take several seconds on a loaded software GPU.
  // Restore the known initial flight path before targeting the belt.
  await page.keyboard.press('r');
  await advance(1);
  await until('focus','belt');
  await page.keyboard.down('f');
  await until('discoveries', 'belt');
  await page.keyboard.up('f');
  await state('discovered');
  await page.reload();
  await ready();
  assert.equal((await state('reloaded')).discoveries, 'belt');
  await page.keyboard.press('l');
  const article = page.locator('#entries article');
  await article.first().waitFor();
  assert.equal(await article.count(), 1);
  assert.match(await article.first().innerText(), /碎星/);
  await capture('logbook');
  await page.locator('#resume').click();
  await until('paused', 'false');

  await page.mouse.move(680, 380);
  await page.mouse.down({button:'right'});
  await page.mouse.move(435, 345, {steps:4});
  await until('view', 'look');
  assert.equal((await state('looking')).throttle, 0);
  await capture('look');
  await page.mouse.up({button:'right'});
  await page.keyboard.press('c');
  await until('view', 'chase');

  await page.keyboard.press('r');
  await advance(3);
  const before = await state('beforeThrust');
  await page.keyboard.down('w');
  await until('throttle', '1');
  await advance(50);
  const thrust = await state('thrust');
  assert.ok(thrust.z < before.z && thrust.speed > before.speed, 'thrust did not accelerate ship');
  await page.keyboard.up('w');
  await until('throttle', '0');
  const released = await state('release');
  await advance(24);
  const coast = await state('coast');
  assert.ok(coast.z < released.z && coast.speed > 0, 'release stopped inertial motion');
  await page.keyboard.down('ArrowUp');
  await page.keyboard.down('w');
  await advance(64);
  await page.keyboard.up('w');
  await page.keyboard.up('ArrowUp');
  await until('throttle', '0');
  const climb = await state('climb');
  assert.ok(climb.y > coast.y + .01, 'pitch and thrust did not lift the ship');
  await page.keyboard.down('ArrowRight');
  await advance(32);
  await page.keyboard.up('ArrowRight');
  assert.notEqual((await state('turn')).heading, climb.heading);
  await page.keyboard.down('w');
  await until('throttle', '1');
  await capture('thrust');
  await page.keyboard.up('w');
  await page.keyboard.press('r');
  await advance(4);
  const reset = await state('return');
  assert.ok(Math.abs(reset.z) < Math.abs(climb.z) && reset.discoveries === 'belt');

  await page.keyboard.press('Escape');
  await until('paused', 'true');
  const paused = await state('paused');
  await capture('paused');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal((await state()).tick, paused.tick);
  await page.locator('#resume').click();
  await until('paused', 'false');
  await advance(8);
  await state('resumed');

  await page.goto(url + 'PhotoGallery/astra/?start=flight&quality=low&lens=off');
  await ready();
  await state('opticalControl');
  await capture('outer-straight', true);
  await page.close();
}

// The lens is now a separate group. Fly both controls to the same near-field
// viewpoint before measuring the original arc patch. No pose injection.
async function lensPass(enabled) {
  await openPage(false);
  await page.setViewportSize({width:640,height:360});
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  await page.goto(url+'astra/?start=flight&quality=low&lens='+(enabled?'on':'off'));
  async function pilot(key,n) {
    if(key) await page.keyboard.down(key);
    for(let i=0;i<n;i++) await page.clock.fastForward(100);
    if(key) await page.keyboard.up(key);
  }
  await pilot(null,2);
  await ready();
  await point(page,'hole');
  await pilot(null,37);
  await pilot('Shift',90);
  await pilot('x',28);
  await pilot('ArrowLeft',2);
  await page.keyboard.down('ArrowDown'); await page.clock.fastForward(50);
  await page.keyboard.up('ArrowDown');
  await pilot(null,8);
  const control=await state(enabled?'lensed':'straight');
  assert.equal(control.recoveries,'0');
  const radius=5;
  assert.ok(+control.range+radius>48 && +control.range+radius<54);
  await capture(enabled?'lens-on':'lens-off',true);
  await page.close();
  return report.graphics.at(-1).contrast.arc;
}

// Drive an independent pilot through the real star system. The Playwright
// clock controls only frame delivery. All inputs, physics and rendering run
// in the built game. In particular, this pilot skips the nearest signal.
async function alternateRoute() {
  await openPage(false);
  await page.setViewportSize({width:640,height:360});
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  await page.context().setOffline(true);
  await page.goto(new URL('../offline/ASTRA.html?start=flight&quality=low', import.meta.url).href);
  async function fly(key, frames) {
    if (key) await page.keyboard.down(key);
    for (let n = 0; n < frames; ++n) await page.clock.fastForward(100);
    if (key) await page.keyboard.up(key);
  }
  await fly(null,2);
  assert.equal((await state('secondPilot')).discoveries,'');
  report.standalone = 'file:// with network disabled';
  await point(page,'blue');
  await fly(null,37);await fly('Shift',26);await fly('x',28);
  assert.equal((await state()).focus,'blue');
  await fly('f',10);
  assert.equal((await state('planetFirst')).discoveries,'blue');
  assert.equal((await state()).throttle,0);
  await point(page,'hole');
  await fly(null,37);
  await fly('Shift',87);
  await fly('x',28);
  assert.equal((await state()).recoveries,'0');
  assert.equal((await state('approach')).focus,'hole');
  await fly('f',10);
  assert.equal((await state('blackHole')).discoveries,'blue,hole');
  await capture('approach');
  // Deliberately continue into the shadow while holding power. Data and
  // the simulation clock survive loss of carrier and local recovery.
  await page.keyboard.down('w');
  let tidal=false;
  for(let i=0;i<55;i++) {
    await fly(null,1);
    const s=await state();
    if(s.recoveries==='1') break;
    if(!tidal && s.field==='tide' && Number(s.signal)<.7) {
      tidal=true;
      await capture('tidal');
    }
  }
  const rescue=await state('capture');
  assert.ok(tidal);
  assert.equal(rescue.contact,'capture');
  assert.equal(rescue.contactSource,'trail');
  assert.equal(rescue.throttle,0);
  assert.equal(rescue.discoveries,'blue,hole');
  assert.ok(await page.locator('#space').evaluate(el=>Number(getComputedStyle(el).opacity)<.15));
  await capture('signal-loss');
  await fly(null,15);
  assert.equal((await state()).recoveries,'1');
  assert.equal((await state()).throttle,0);
  await page.keyboard.up('w');
  assert.equal(await page.locator('#space').evaluate(el=>getComputedStyle(el).opacity),'1');
  await capture('reconnected');
  await page.keyboard.press('r');
  await fly('f',10);
  assert.equal((await state('beltLast')).discoveries,'blue,hole,belt');
  await fly(null,1);
  await fly('f',10);
  await page.keyboard.press('l');
  assert.equal(await page.locator('#entries article').count(),3);
  await page.close();
}

async function mobile() {
  await openPage(true);
  await page.goto(url + 'astra/?start=flight&quality=low');
  await ready();
  // CDP sends real browser touch events, including the cancellation path that
  // a synthesized click or a short Playwright tap would skip.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints});
  for (const name of ['portrait','landscape']) {
    if (name === 'landscape') {
      await page.setViewportSize({width:844, height:390});
      await until('paused','true');
      await page.locator('#close').tap();
      await until('paused','false');
      await advance(4);
    }
    const boost = page.locator('#boost');
    await boost.waitFor();
    const rect = await boost.boundingBox();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    assert.ok(await boost.evaluate((button, [x,y]) => button.contains(document.elementFromPoint(x,y)), [x,y]),
      'touch control hidden by another element');
    await capture(name);
    await touch('touchStart', [{x,y}]);
    await until('throttle', '1');
    await advance(16);
    const held = await state(name + 'Thrust');
    if (name === 'landscape') await touch('touchMove', [{x:x-115,y:y-90}]);
    await touch(name === 'portrait' ? 'touchEnd' : 'touchCancel');
    await until('throttle', '0');
    await advance(8);
    const coast = await state(name + 'Release');
    assert.ok(coast.throttle === 0 && coast.z < held.z);
  }
  await page.close();
}

try {
  browser = await chromium.launch({
    headless:true, executablePath:chrome,
    args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  report.browser = browser.version();
  for (const enabled of [true,false]) {
    await openPage(false);
    await mountLegacyCatalog(page);
    await page.goto(url+'astra/?start=flight&quality=low&lens='+(enabled?'on':'off'));
    await ready();
    await capture(enabled?'legacy-on':'legacy-off',true);
    await page.close();
  }
  const [a,b]=report.graphics.slice(-2).map(g=>g.contrast.arc);
  assert.ok(a>b+20,'A / original lensed arc '+a+' vs '+b);
  await desktop();
  const on=await lensPass(true), off=await lensPass(false);
  assert.ok(on > off + 20, 'upper lensed arc absent: ' + on + ' vs ' + off);
  for(const key of ['x','y','z','tick']) assert.equal(report.states.lensed[key],report.states.straight[key]);
  await mobile();
  await alternateRoute();
  assert.deepEqual(report.errors, []);
  report.passed = true;
  console.log('PASS Chromium flight, discovery, persistence, pause, WebGL and touch');
} catch (error) {
  report.failure = error.stack;
  if (page && !page.isClosed()) {
    await page.screenshot({path:join(output, 'failure.png'), timeout:8000}).catch(() => {});
    report.lastHud = await page.evaluate(() => ({...document.querySelector('#hud')?.dataset})).catch(() => null);
  }
  console.error(report.errors, report.lastHud);
  throw error;
} finally {
  writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  server.close();
}
