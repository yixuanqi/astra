// Real-time sampling of the built game. No virtual clock, teleports or forced
// collections inside a frame-time trace. Run after npm run build.
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {cpus, release} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {point} from './itineraries.mjs';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';

const tier = process.argv.includes('--high') ? 'high' : 'low';
const mobile = process.argv.includes('--mobile');
const hardware = process.argv.includes('--hardware') || process.env.ASTRA_RENDERER==='hardware';
const viewport = mobile ? {width:390, height:844} : {width:1366, height:768};
const output = fileURLToPath(new URL('../reports/browser/', import.meta.url));
const name = 'performance-' + (hardware ? 'hardware' : 'software') + (mobile ? '-mobile' : '') + (tier==='high'?'-high':'');
const file = join(output, name + '.json');
const duration = 60_000;
const heapBudget = 8 * 1024 * 1024;
const report = {
  passed:false, node:process.version, os:process.platform, release:release(), cpu:cpus()[0]?.model,
  viewport, deviceScaleFactor:1, mobileEmulation:mobile, hardwareRequested:hardware,
  durationMs:duration, postGcGrowthBudgetBytes:heapBudget,
  scope:'Three real-time Chromium game draw traces. Backend comes from WebGL, not launch flags. ' +
    'Touch emulation is not a physical device. Resource counts do not measure VRAM. ' +
    'The simulation can advance less than wall time on slow frames.',
  scenes:[], errors:[],
};
mkdirSync(output, {recursive:true});
const save = () => writeFileSync(file, JSON.stringify(report, null, 2));

function backend(renderer) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render driver|\bwarp\b/i.test(renderer)) return 'software';
  if (/nvidia|geforce|radeon|\bamd\b|intel|apple|adreno|mali|qualcomm/i.test(renderer)) return 'hardware';
  return 'unknown';
}

function summarize(trace) {
  const sorted = trace.frameMs.slice().sort((a,b) => a-b);
  const frames = sorted.length, mid = Math.floor(frames / 2);
  const [first, last] = [trace.samples[0], trace.samples.at(-1)];
  return {
    frames, fps:1000 * frames / trace.elapsedMs, medianMs:(sorted[mid]+sorted[(frames-1)>>1])/2,
    p95Ms:sorted[Math.ceil(.95*frames)-1], worstMs:sorted.at(-1),
    simulationSeconds:(last.tick - first.tick) / flightConfig.stepHz,
    postGcGrowthBytes:trace.heapAfter.usedSize - trace.heapBefore.usedSize,
  };
}

async function heapAfterGC(cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  return cdp.send('Runtime.getHeapUsage');
}

async function leaveSystem(page, cdp) {
  const pad = page.locator('[data-key^="Shift"]').first();
  const rect = mobile && await pad.isVisible() && await pad.boundingBox();
  const touch = touchPoints => cdp.send('Input.dispatchTouchEvent', {
    type:touchPoints.length ? 'touchStart' : 'touchEnd', touchPoints,
  });
  if (rect) await touch([{x:rect.x + rect.width/2, y:rect.y + rect.height/2}]);
  else await page.keyboard.down('Shift');
  await page.waitForFunction(() => Number(document.querySelector('#hud').dataset.z) < -165);
  if (rect) await touch([]);
  else await page.keyboard.up('Shift');
  await page.waitForFunction(() => document.querySelector('#hud').dataset.throttle === '0');
  return rect ? 'touch cruise then release' : 'Shift then release';
}

// This callback runs in the page. Measure actual gameplay draws, excluding intentionally skipped display callbacks.
// Capture heap and position less frequently to keep observer overhead small.
function collect(milliseconds) {
  return new Promise((resolve, reject) => {
    const canvas = document.querySelector('#space');
    const gl = canvas.getContext('webgl2');
    const data = document.querySelector('#hud').dataset;
    const frameMs = [], samples = [];
    const keys = ['programs','geometries','textures','calls'];
    const resources = Object.fromEntries(keys.map(key => [key,{min:Infinity,max:0}]));
    function sample(ms) {
      samples.push({
        ms, tick:Number(data.tick), x:Number(data.x), y:Number(data.y), z:Number(data.z),
        recoveries:Number(data.recoveries), quality:data.quality, throttle:Number(data.throttle),
        width:canvas.width, height:canvas.height, fov:+data.fov, adaptive:data.auto, layout:data.layout, dpr:devicePixelRatio, usedHeapBytes:performance.memory?.usedJSHeapSize,
        programs:Number(data.programs), geometries:Number(data.geometries),
        textures:Number(data.textures), calls:Number(data.calls),
      });
    }
    const watchdog = setTimeout(() => reject(new Error('rAF sample stalled')), milliseconds * 2);
    let start, last, wall, draws, callbacks=0;
    function frame(now) {
      callbacks++;
      if (draws===data.draws) return requestAnimationFrame(frame);
      draws=data.draws;
      if (start == null) {
        start = now;
        wall = performance.now();
      } else frameMs.push(now - last);
      last = now;
      for (const key of keys) {
        const value = Number(data[key]), range = resources[key];
        range.min = Math.min(range.min, value);
        range.max = Math.max(range.max, value);
      }
      const elapsedMs = now - start, wallMs = performance.now() - wall;
      const done = elapsedMs >= milliseconds && wallMs >= milliseconds;
      if (done && elapsedMs - samples.at(-1).ms < 250) samples.pop();
      if (!samples.length || done || elapsedMs - samples.at(-1).ms >= 5000) sample(elapsedMs);
      if (!done) return requestAnimationFrame(frame);
      clearTimeout(watchdog);
      resolve({elapsedMs, wallMs, frameMs, callbacks, samples, resources, error:gl.getError(), lost:gl.isContextLost()});
    }
    requestAnimationFrame(frame);
  });
}

// Use actual pilot actions, including closed-loop braking from HUD telemetry.
// Permit a few frames for browser dispatch, targeting ~55 u at rest.
async function approachDisk(page) {
  await point(page,'hole');
  const tick=await page.locator('#hud').evaluate(el=>+el.dataset.tick);
  await page.waitForFunction(t=>+document.querySelector('#hud').dataset.tick>=t,tick+240);
  await page.keyboard.down('Shift');
  await page.waitForFunction(()=>+document.querySelector('#hud').dataset.range<92);
  await page.keyboard.up('Shift');
  await page.keyboard.down('x');
  await page.waitForFunction(()=>+document.querySelector('#speed').textContent<.01);
  await page.keyboard.up('x');
  const range=5+await page.locator('#hud').evaluate(el=>+el.dataset.range);
  assert.ok(range>38 && range<70,'disk warm-up ended at '+range);
  return 'M, hole, B, Shift, X to rest at '+range+' u';
}

async function measure(browser, url, scene) {
  const page = await browser.newPage({viewport, isMobile:mobile, hasTouch:mobile, deviceScaleFactor:1});
  const cdp = await page.context().newCDPSession(page);
  const trace = {scene};
  report.scenes.push(trace);
  page.setDefaultTimeout(90_000);
  page.on('pageerror', error => report.errors.push(error.stack || error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || /GL_INVALID_|shader error|context lost/i.test(msg.text()))
      report.errors.push(msg.text());
  });
  page.on('requestfailed', req => report.errors.push(req.failure().errorText + ' ' + req.url()));
  page.on('response', res => {
    if (res.status() >= 400) report.errors.push(res.status() + ' ' + res.url());
  });
  try {
    await page.goto(url + '?start=flight&quality='+tier+'&metrics=1');
    await page.waitForFunction(() => Number(document.querySelector('#hud').dataset.tick) > 0);
    trace.graphics = await page.evaluate(() => {
      const gl = document.querySelector('#space').getContext('webgl2');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer:gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        version:gl.getParameter(gl.VERSION), error:gl.getError(),
      };
    });
    trace.backend = backend(trace.graphics.renderer);
    assert.equal(trace.graphics.error, 0);
    assert.deepEqual(report.errors, []);
    if (hardware) {
      await page.keyboard.press('Escape');
      await page.locator('#auto').click();
      await page.locator('#resume').click();
    }
    trace.input = scene === 'far' ? await leaveSystem(page, cdp) :
      scene === 'disk' ? await approachDisk(page) : 'initial coast towards the belt';
    const tick = await page.evaluate(() => Number(document.querySelector('#hud').dataset.tick));
    await page.waitForFunction(target => Number(document.querySelector('#hud').dataset.tick) >= target,
      tick + 2 * flightConfig.stepHz);
    trace.capture = name + '-' + scene + '.png';
    await page.screenshot({path:join(output, trace.capture)});
    trace.heapBefore = await heapAfterGC(cdp);
    Object.assign(trace, await page.evaluate(collect, duration));
    trace.heapAfter = await heapAfterGC(cdp);
    trace.summary = summarize(trace);
    console.log(name, scene, trace.backend, trace.summary, trace.resources);
    assert.ok(trace.elapsedMs >= duration && trace.wallMs >= duration && trace.frameMs.length > 1);
    assert.ok(trace.frameMs.every(ms => ms >= 0 && Number.isFinite(ms)));
    assert.equal(trace.error, 0);
    assert.equal(trace.lost, false);
    assert.ok(trace.summary.postGcGrowthBytes <= heapBudget, 'unexpected retained heap growth');
    assert.ok(trace.samples[0].z < (scene === 'far' ? -165 : 0));
    for (const [i, current] of trace.samples.entries()) {
      assert.equal(current.quality, tier);
      assert.equal(current.layout,'b1-01');
      if(hardware) assert.equal(current.adaptive,'false');
      current.targets=bodies.map(({id,position,radius,visualRadius})=>{
        const distance=Math.hypot(...position.map((p,i)=>p-[current.x,current.y,current.z][i]));
        const diameter=2*Math.asin((radius||visualRadius)/distance);
        const fraction=Math.tan(diameter/2)/Math.tan(current.fov*Math.PI/360);
        assert.ok(distance>radius && fraction>0 && fraction<1,id+' distance='+distance);
        return {id,distance,fraction};
      });
      const gap=id=>current.targets.find(t=>t.id===id).distance;
      if(scene==='near') assert.ok(gap('blue')<90 && gap('belt')<76);
      if(scene==='far') assert.ok(current.targets.every(t=>t.distance>85 && t.fraction<.19));
      if(scene==='disk') assert.ok(gap('hole')>35 && gap('hole')<70);
      assert.equal(current.recoveries, 0);
      assert.equal(current.throttle, 0);
      assert.ok([current.x,current.y,current.z].every(Number.isFinite));
      assert.ok(current.width > 0 && current.height > 0);
      if (i > 0) assert.ok(current.tick > trace.samples[i-1].tick && current.z < trace.samples[i-1].z,
        'flight stopped during sampling');
    }
    for (const [key, {min,max}] of Object.entries(trace.resources)) {
      assert.ok(Number.isInteger(min) && min > 0, 'missing renderer counter ' + key);
      if (key !== 'calls') assert.equal(max, min, 'unstable renderer counter ' + key);
    }
    assert.deepEqual(report.errors, []);
  } finally {
    save();
    await page.close();
  }
}

const {server,url} = await startServer();
let browser;
try {
  browser = await launchBrowser({hardware});
  report.browser = browser.version();
  for (const scene of ['near','far','disk']) await measure(browser, url, scene);
  report.passed = true;
  console.log('PASS performance and resource traces', file);
} catch (error) {
  report.failure = error.stack;
  throw error;
} finally {
  save();
  await browser?.close();
  server.close();
}
