// Run separately on real hardware. Timing includes actual controls and menu changes.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {release} from 'node:os';
import {execFileSync} from 'node:child_process';
import {launchBrowser} from './launch.mjs';
import {point} from './itineraries.mjs';
import {startServer} from '../tools/serve.mjs';
const runId=Date.now(), sha=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim();
const out='reports/v040/'+sha+'/hardware/soak-'+runId;
mkdirSync(out,{recursive:true});
const report={runId,sha,os:process.platform+' '+release(),clock:'real',offline:false,errors:[],rounds:[],passed:false};
const save=()=>writeFileSync(out+'/report.json',JSON.stringify(report,null,2));
const {server,url}=await startServer();
const browser=await launchBrowser({hardware:true});
try {
  const page=await browser.newPage({viewport:{width:960,height:540},deviceScaleFactor:1});
  const cdp=await page.context().newCDPSession(page);
  const key=k=>page.keyboard.press(k), click=id=>page.locator('#'+id).click();
  const snapshot=()=>page.locator('#hud').evaluate(el=>({...el.dataset}));
  const advance=async n=>page.waitForFunction(t=>+document.querySelector('#hud').dataset.tick>=t,+(await snapshot()).tick+n);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  await page.goto(url+'astra/?start=flight&quality=high&metrics=1');
  await page.waitForFunction(()=>+document.querySelector('#hud').dataset.tick>0);
  report.browser=browser.version();
  report.device=await page.evaluate(()=>{
    const gl=document.getElementById('space').getContext('webgl2');
    return {gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
      width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,dpr:devicePixelRatio};
  });
  assert.doesNotMatch(report.device.gpu,/swiftshader|software|llvmpipe|warp/i);
  await key('Escape');
  if(await page.locator('#auto').getAttribute('aria-pressed')==='true')await click('auto');
  if(await page.locator('#sound').getAttribute('aria-pressed')!=='true')await click('sound');
  await click('resume');
  const start=Date.now();
  console.log(out,report.device);
  for(let i=0;Date.now()-start<900000 || i<24;i++) {
    const target=['blue','hole','drift','rings'][i%4], round={i,target};
    report.rounds.push(round);
    await key('r'); await advance(12);
    await point(page,target); await advance(470);
    round.start=await snapshot();
    await page.keyboard.down('Shift');
    round.hit=await page.waitForFunction(before=>+document.querySelector('#hud').dataset.recoveries>before,
      +round.start.recoveries,{timeout:45000}).then(()=>true,()=>false);
    await advance(80);
    round.event=await snapshot();
    await page.keyboard.up('Shift');
    await key('v'); await key('t'); await advance(48);
    await key('Escape'); await click('detail'); await click('resume'); await advance(84);
    round.low=await snapshot();
    await key('v'); await key('t'); await key('Escape'); await click('detail'); await click('resume');
    await advance(168);
    round.after=await snapshot();
    await key('r'); await advance(120);
    await cdp.send('HeapProfiler.collectGarbage');
    round.heap=(await cdp.send('Runtime.getHeapUsage')).usedSize;
    round.home=await snapshot();
    report.elapsedMs=Date.now()-start;
    console.log(i,target,round.event.contact,round.event.contactBody,round.hit,round.home.programs,round.home.materials,
      round.home.geometries,round.home.textures,round.home.audioNodes,round.heap,report.elapsedMs);
    save();
  }
  const plateau=report.rounds.slice(8);
  for(const round of report.rounds) {
    assert.ok(round.hit && round.event.contactBody===round.target,'wrong contact '+round.i);
    assert.equal(+round.after.recoveries,+round.start.recoveries+1);
    assert.equal(+round.event.throttle,0);
    assert.equal(round.low.quality,'low');
    assert.equal(round.home.quality,'high');
    assert.ok(+round.home.audioNodes>0 && +round.home.candidateSlots===240);
  }
  for(const name of ['programs','textures','geometries','materials','audioNodes','eventSlots','candidateSlots'])
    assert.equal(new Set(plateau.map(s=>s.home[name])).size,1,'resource growth '+name);
  assert.ok(plateau.at(-1).heap-plateau[0].heap<8*1024*1024);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} catch(e) {report.failure=e.stack; throw e;}
finally {save();await browser.close();server.close();}
