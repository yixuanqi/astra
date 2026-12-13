// Real-time ASTR-010 approach, driven through normal controls. Optional comparison
// against an already built copy, using the same browser, viewport and quality.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launchBrowser} from './launch.mjs';

const dir='reports/browser/sound-flight';
mkdirSync(dir,{recursive:true});
const arg=process.argv.indexOf('--baseline');
const root=arg<0?process.cwd():resolve(process.argv[arg+1]);
const {startServer}=await import(pathToFileURL(join(root,'tools/serve.mjs')));
const {version}=JSON.parse(readFileSync(join(root,'package.json')));
const {server,url}=await startServer();
const viewport={width:1366,height:768};
const report={version,viewport,errors:[],passed:false};
const browser=await launchBrowser({hardware:true});
try {
  const page=await browser.newPage({viewport,deviceScaleFactor:1});
  report.browser=browser.version();
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')report.errors.push(e.text().slice(0,200));});
  await page.goto(url+'astra/?start=flight&quality=high&metrics=1');
  await page.waitForFunction(()=>+document.querySelector('#hud').dataset.tick>0);
  report.renderer=await page.evaluate(()=>{
    const gl=document.querySelector('#space').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  assert.doesNotMatch(report.renderer,/software|swiftshader|warp|llvmpipe/i);
  await page.keyboard.press('Escape');
  if(await page.locator('#auto').getAttribute('aria-pressed')==='true')await page.locator('#auto').click();
  if(await page.locator('#sound').getAttribute('aria-pressed')!=='true')await page.locator('#sound').click();
  await page.locator('#resume').click();
  await page.keyboard.press('o');
  await page.locator('#destinations [data-id="ochre"]').click();
  await page.locator('#landStart').click();
  await page.keyboard.down('g');
  report.trace=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const s=document.querySelector('#hud').dataset;
    const intervals=[],lanes=new Set(),tracks=new Set(),cues=new Set(),start=performance.now();
    let last,maxNodes=0,maxVoices=0;
    function frame(now) {
      if(s.laneId)lanes.add(s.laneId);
      if(s.musicTrack)tracks.add(s.musicTrack);
      if(s.musicTrack==='ochre' && s.musicCue)cues.add(s.musicCue);
      maxNodes=Math.max(maxNodes,+s.audioNodes);
      maxVoices=Math.max(maxVoices,+s.musicVoices||0);
      if(last)intervals.push(now-last);
      last=now;
      if(now-start>140000||+s.recoveries>0)return reject(Error('Approach interrupted'));
      if(s.landed!=='ochre')return requestAnimationFrame(frame);
      intervals.sort((a,b)=>a-b);
      const p=q=>+intervals[Math.floor(q*intervals.length)].toFixed(2);
      resolve({ms:Math.round(now-start),frames:intervals.length,p50:p(.5),p95:p(.95),p99:p(.99),
        quality:s.quality,sound:s.sound,lanes:[...lanes],tracks:[...tracks],cues:[...cues],maxNodes,maxVoices,
        errors:+s.musicErrors,tp:+s.tp,recoveries:+s.recoveries});
    }
    requestAnimationFrame(frame);
  }));
  await page.keyboard.up('g');
  const t=report.trace;
  assert.equal(t.quality,'high');
  assert.equal(t.sound,'true');
  assert.equal(t.tp,8);
  assert.equal(t.errors,0);
  assert.ok(t.maxVoices>0 && t.maxVoices<=2);
  if(arg<0){
    assert.deepEqual(t.lanes,['ion','ice','shadow','wind']);
    assert.ok(t.tracks.includes('ochre'));
    assert.ok(t.cues.includes('reveal'));
  }
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} finally {
  writeFileSync(dir+'/'+version+'.json',JSON.stringify(report,null,2)+'\n');
  console.log(report);
  await browser.close();
  server.close();
}
