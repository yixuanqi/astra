// Drive the production map, maneuver panel and cockpit. Only the display clock
// is stepped. The decoded buffers, Web Audio clock and output are all real.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';
import {markStar} from './itineraries.mjs';

const hardware=process.argv.includes('--gpu');
const out=fileURLToPath(new URL('../reports/browser/music/',import.meta.url));
mkdirSync(out,{recursive:true});
const report={passed:false,scope:'Chromium, simulated display clock, real Web Audio before the device. No speaker measurement.',
  renderer:[],requests:[],errors:[],states:{},changes:[],captures:[]};
const {url,server}=await startServer();
const web=url+'astra/?start=flight&metrics=1&quality=low';
const offline=new URL('../offline/ASTRA.html?start=flight&metrics=1&quality=low',import.meta.url).href;
let browser,page,mode;

// A parallel, unconnected analyser observes the signal feeding the destination.
// It never replaces a node or modifies the gain in the production signal path.
function observeOutput() {
  const connect=AudioNode.prototype.connect, taps=[],samples=new Float32Array(4096);
  AudioNode.prototype.connect=function(...args) {
    const result=connect.apply(this,args);
    if (args[0]===this.context.destination) {
      const tap=this.context.createAnalyser();
      tap.fftSize=samples.length;
      connect.call(this,tap);
      taps.push(tap);
    }
    return result;
  };
  window.readOutput=()=>{
    let peak=0;
    for(const tap of taps){
      tap.getFloatTimeDomainData(samples);
      for(const v of samples)peak=Math.max(peak,Math.abs(v));
    }
    return {taps:taps.length,peak,clock:taps[0]?.context.currentTime,audio:taps[0]?.context.state};
  };
}

const key=k=>page.keyboard.press(k);
async function step(n=1,ms=100) {
  for(let i=0;i<n;i++)await page.clock.fastForward(ms);
}
async function read(label) {
  const data=await page.evaluate(()=>{
    const d=document.getElementById('hud').dataset;
    const {tick,mode,sound,paused,musicId,musicTrack,musicCue,musicPhase,musicCache,musicErrors,musicCursor,musicVoices,musicStarts,
      contact,contactBody,recoveries,stable,landed,accel,roverPhase}=d;
    return {tick,mode,sound,paused,musicId,musicTrack,musicCue,musicPhase,musicCache,musicErrors,musicCursor,musicVoices,musicStarts,
      contact,contactBody,recoveries,stable,landed,accel,roverPhase,...window.readOutput()};
  });
  if(label)report.states[label]=data;
  const line=[mode,data.musicId,data.musicPhase,data.musicTrack,data.musicCue].join('/');
  if(report.changes.at(-1)?.line!==line)report.changes.push({tick:data.tick,line});
  if(data.sound==='true'){
    assert.ok(+data.musicVoices<=2,'crossfade bound '+data.musicVoices);
    assert.ok(+data.musicCache<=2,'section cache bound '+data.musicCache);
    if(mode!=='damage')assert.equal(+data.musicErrors,0,JSON.stringify(data));
  }
  return data;
}
async function shot(label) {
  await read(label);
  await page.screenshot({path:join(out,label+'.png'),timeout:60000});
  report.captures.push(label+'.png');
}
async function click(selector) {
  const el=page.locator(selector);
  await el.scrollIntoViewIfNeeded();
  const r=await el.boundingBox();
  assert.ok(r,selector+' hidden');
  const x=r.x+r.width/2,y=r.y+r.height/2;
  assert.ok(await el.evaluate((e,[x,y])=>e.contains(document.elementFromPoint(x,y)),[x,y]),selector+' occluded');
  await page.mouse.click(x,y);
}
async function fly(check,limit,stride=1) {
  for(let i=0;i<=limit;i+=stride){
    const s=await read();
    if(check(s))return s;
    if(i+stride<=limit)await step(stride);
  }
  throw Error('Route timeout '+check+' '+JSON.stringify(await read()));
}
// Let the actual audio clock run while the simulated pilot advances only
// 16 ms per check. A fast workstation must not outrun MP3 decoding.
async function audioWait(name,check,attempts=72) {
  for(let i=0;i<attempts;i++){
    await step(1,16);
    const s=await read();
    if(check(s)){
      report.states[name]=s;
      console.log(name,s.tick,s.musicPhase,s.musicTrack,s.musicCue,s.audio,s.peak.toFixed(5));
      return s;
    }
    await sleep(80);
  }
  throw Error('Audio timeout '+name+' '+JSON.stringify(await read()));
}
async function audible(name,id,cue) {
  // Wait beyond the release of the previous section, not just the latest
  // label. Overlap alone must not make an inaudible new track pass.
  const after=cue==='surface'?1.9:cue==='reveal'||cue==='approach'?1.7:.68;
  const s=await audioWait(name,d=>d.audio==='running' && d.musicTrack===id &&
    d.musicCue===cue && +d.musicVoices===1 && +d.musicCursor>after && d.peak>.0001);
  assert.ok(s.peak<1 && +s.musicCache>=1);
}
async function quiet(name) {
  await sleep(500);
  const s=await read(name);
  assert.ok(s.taps && (s.audio==='suspended'||s.peak<.0001),JSON.stringify(s));
}
async function open(kind) {
  mode=kind;
  const local=kind==='offline', title=kind==='title'||kind==='replay';
  // Preserve the CSS viewport, camera and mouse path. This probe measures
  // a real-time audio release, so keep the software GPU queue short.
  const deviceScaleFactor=kind==='departure' && !hardware ? .625 : 1;
  page=await browser.newPage({offline:local,deviceScaleFactor,
    viewport:hardware?{width:1040,height:650}:{width:670,height:430}});
  page.setDefaultTimeout(30000);
  await page.addInitScript(observeOutput);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,300));});
  page.on('request',r=>{
    if(local&&!r.url().startsWith('file:'))report.errors.push('offline request '+r.url().slice(0,140));
    if(r.url().endsWith('.mp3')){
      if(!r.url().startsWith(url+'astra/music/'))report.errors.push('unexpected asset '+r.url());
      report.requests.push({mode:kind,path:new URL(r.url()).pathname});
    }
  });
  page.on('response',r=>{if(r.status()>=400)report.errors.push(r.status()+' '+r.url());});
  if(kind==='damage')await page.route('**/music/blue-*.mp3',r=>r.fulfill({status:200,contentType:'audio/mpeg',body:'damaged'}));
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  await page.goto(title?url+'astra/?metrics=1&quality=low':local?offline:web);
  await step(3);
  report.renderer.push(await page.evaluate(()=>{
    const gl=document.querySelector('#space').getContext('webgl2');
    return {offline:!navigator.onLine,gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)};
  }));
  assert.equal(report.renderer.at(-1).offline,local);
  const init=await read(kind+'-init');
  if (title) {
    assert.equal(await page.locator('#opening').getAttribute('data-stage'),'intro');
    assert.ok(init.sound==='false' && init.taps===0);
  } else assert.ok(+init.tick>0 && init.sound==='false' && init.taps===0);
  assert.equal(report.requests.filter(r=>r.mode===kind).length,0);
}
async function firstListen() {
  await open('title');
  await key('u');
  // Listen beyond the confirmation chime, while the display clock
  // is still inside the flyby. No planet may be scored from the menu.
  const title=await audioWait('title-alone',s=>s.clock>1.6 && s.peak>.001 && s.peak<1);
  assert.equal(title.musicTrack,'title');
  assert.equal(+title.musicStarts,1);
  assert.equal(+title.musicVoices,1);
  const requests=()=>report.requests.filter(r=>r.mode==='title').map(r=>r.path.split('/').at(-1));
  assert.deepEqual(requests(),['prologue.mp3']);
  await key('Escape'); await step();
  await click('#startFlight'); await step(14);
  const first=await audioWait('first-blue',s=>s.musicTrack==='blue' &&
    s.musicCue==='distant' && +s.musicCursor>1.3 && s.peak>.0001,160);
  assert.equal(+first.musicStarts,2);
  assert.deepEqual(requests().sort(),['blue-opening-bed.mp3','blue-opening-lead.mp3','prologue.mp3']);
  await key('m'); await markStar(page,'hole',click); await key('b');
  await fly(s=>s.musicId==='hole',70,2);
  await audible('first-hole','hole','distant');
  assert.equal(+report.states['first-hole'].musicStarts,3);
  assert.equal(requests().filter(path=>path.startsWith('blue-')).length,2);
  assert.ok(requests().includes('hole-opening-bed.mp3'));
  assert.deepEqual(report.errors,[]);
  await page.close();
}

async function replayTitle() {
  await open('replay');
  await key('u');
  const playing=(name,count)=>audioWait(name,s=>s.musicTrack==='title' && +s.musicStarts===count &&
    +s.musicVoices===1 && +s.musicCursor>1.3 && s.peak>.001 && s.peak<1);
  await playing('intro-first',1);
  await key('Escape'); await step();
  // Let the real (unstepped) audio clock reach the end, then make sure
  // the idle menu doesn't loop and that the replay has its own signal.
  await audioWait('intro-ended',s=>s.clock>12.6 && +s.musicVoices===0 &&
    +s.musicStarts===1 && s.peak<.0001,180);
  await click('#replayIntro');
  await playing('intro-replayed',2);
  await key('Escape'); await step();
  await click('#replayIntro');
  await playing('intro-replayed-early',3);
  await key('Escape'); await step();
  await key('u'); await step();
  await click('#replayIntro'); await step();
  await quiet('intro-muted');
  const muted=await read();
  assert.equal(muted.sound,'false');
  assert.equal(+muted.musicStarts,3);
  assert.deepEqual(report.requests.filter(r=>r.mode==='replay').map(r=>r.path),['/astra/music/prologue.mp3']);
  assert.deepEqual(report.errors,[]);
  await page.close();
}

async function checkSoundEntry() {
  await open('quick');
  await click('#enableFlightSound');
  // Outlast the two confirmation notes and observe the decoded score.
  const flight=await audioWait('quick-flight',s=>s.sound==='true' && s.audio==='running' &&
    s.musicTrack==='blue' && +s.musicCursor>1.2 && s.peak>.0001);
  assert.equal(flight.taps,1);
  assert.ok(await page.locator('#listenStart').isHidden());

  await page.reload();await step(3);
  await click('#listenStart a');
  await page.waitForURL(url+'astra/listen/');
  const marker=page.getByRole('button',{name:'主机点火',exact:true});
  const offset=Number(await marker.getAttribute('data-sec'));
  assert.ok(offset>0);
  await marker.click();
  // The media clock advances even while the display clock is paused.
  for(let i=0;i<80;i++){
    const clip=await page.locator('article audio').first().evaluate(audio=>{
      const ranges=audio.played;
      return !audio.paused && !audio.seeking && ranges.length ?
        {start:ranges.start(ranges.length-1),time:audio.currentTime}:null;
    });
    if(clip && clip.time>offset+.1){
      report.states.ignitionClip=clip;
      break;
    }
    await sleep(80);
  }
  assert.ok(Math.abs(report.states.ignitionClip?.start-offset)<.15,'recording did not seek to ignition');
  assert.deepEqual(report.errors,[]);
  await page.close();
}
async function mixer() {
  await key('Escape');
  await click('#mixToggle');
  assert.ok(await page.locator('#mixer').isVisible());
}
async function enable() {
  await click('#sound');
  await audioWait(mode+'-enable',s=>s.sound==='true'&&s.taps>0);
  await click('#resume');
}
async function musicOnly() {
  await mixer();
  for(const id of ['music','environment','mechanical']){
    const control=page.locator('#'+id+'Volume');
    await control.press(id==='music'?'End':'Home');
    assert.equal(await control.getAttribute('aria-valuetext'),id==='music'?'100%':'0%');
  }
}

async function turnAway() {
  await open('departure');
  await musicOnly();
  await enable();
  const first=await audioWait('before-look',s=>s.musicTrack==='blue' && +s.musicCursor>1.2 && s.peak>.0001);
  const {width,height}=page.viewportSize();
  async function lookBack() {
    const dx=Math.PI/Math.min(.008,4.2/height);
    await page.mouse.move((width-dx)/2,height/2);
    await page.mouse.down({button:'right'});
    await page.mouse.move((width+dx)/2,height/2,{steps:4});
    await fly(s=>s.musicPhase==='depart',10);
  }
  await lookBack();
  await step(4);
  await page.mouse.up({button:'right'});
  await fly(s=>s.musicPhase==='distant',8);
  const back=await read('short-look');
  assert.equal(back.musicTrack,'blue');
  assert.equal(back.musicStarts,first.musicStarts);
  assert.ok(+back.musicCursor>+first.musicCursor);
  await lookBack();
  const away=await fly(s=>s.musicPhase==='space',16);
  assert.equal(+away.musicVoices,1);
  report.states.departureStart=away;
  // Web Audio continues on its own clock. Let the renderer drain instead
  // of submitting extra frames during the two seconds before the first
  // eligible sample. audioWait still requires a fresh HUD frame and checks
  // the actual audio clock, live voice count and measured output together.
  await sleep(2000);
  const tail=await audioWait('departure-tail',s=>s.clock>away.clock+2 &&
    +s.musicVoices===1 && s.peak>.0001);
  console.log('release sample at',tail.clock-away.clock,'audio seconds');
  await shot('departure');
  const end=await audioWait('departure-silent',s=>+s.musicVoices===0 && s.peak<.00001);
  assert.ok(end.clock>tail.clock && end.clock-away.clock>4.6);
  assert.equal(end.musicStarts,first.musicStarts);
  await page.mouse.up({button:'right'});
  assert.deepEqual(report.errors,[]);
  await page.close();
}

async function mixRoundTrip() {
  await musicOnly();
  await shot('mixer');
  assert.equal((await read()).taps,0);
  assert.equal(report.requests.length,0);
  const saved=JSON.parse(await page.evaluate(()=>localStorage.getItem('astra:mix:1')));
  assert.deepEqual([saved.music,saved.environment,saved.mechanical],[1,0,0]);
  await page.reload();
  await step(3);
  await mixer();
  assert.deepEqual(await page.locator('#mixer input').evaluateAll(list=>list.map(x=>x.valueAsNumber)),[100,0,0]);
  await enable();
  await audible('opening','blue','distant');
  assert.ok(report.requests.length>=2 && report.requests.every(r=>r.path.includes('blue-')));
  await key('Escape');await step(2);
  await quiet('menu');
  assert.equal(report.states.menu.audio,'suspended');
  await click('#resume');
  await audible('resume','blue','distant');
  await key('p');await step(2);
  await quiet('photography');
  await key('p');
  await audible('flight','blue','distant');
  assert.equal(report.states.opening.musicStarts,report.states.flight.musicStarts);
  await mixer();
  await page.locator('#musicVolume').press('Home');
  await click('#resume');await step(3);
  await quiet('music-muted');
  await mixer();
  await page.locator('#musicVolume').press('End');
  await click('#resume');
  await audible('music-restored','blue','distant');
}

async function flyTo(id) {
  const orbit=id==='rings',capture=id==='hole';
  if(capture){
    await key('m');await markStar(page,'hole',click);await key('b');
    await step(36);
    assert.equal((await read()).musicId,id);
  }else{
    await key('o');await click('#destinations [data-id="'+id+'"]');
    await click(orbit?'#orbitStart':'#landStart');await step();
  }
  const input=capture?'Shift':'g';
  await page.keyboard.down(input);
  await fly(s=>s.musicId===id&&s.musicPhase==='approach',280,3);
  await audible(id+'-approach',id,'approach');
  await fly(s=>s.musicId===id&&s.musicPhase==='reveal',135,2);
  await audible(id+'-reveal',id,'reveal');
  await shot(id+'-crest');
  await fly(s=>capture?s.contact==='capture':orbit?s.stable==='true':s.landed===id,160,2);
  await page.keyboard.up(input);
  await step(4);
  const s=await read(id+'-end');
  if(capture){
    assert.equal(s.contactBody,id);
    assert.equal(+s.accel,0);
    assert.notEqual(s.musicPhase,'reveal');
  }else if(orbit){
    const held=await fly(d=>d.musicPhase==='near',25);
    assert.equal(held.stable,'true');
    assert.equal(held.musicTrack,'rings');
  }else{
    assert.equal(s.musicPhase,'surface');
    await audible(id+'-land',id,'surface');
    if(id==='drift'){
      await key('j');await step(3);await key('e');await step(48);
      const rover=await read('rover');
      assert.equal(rover.roverPhase,'drive');
      assert.equal(rover.musicPhase,'surface');
      assert.equal(rover.musicId,id);
      await shot('ice-drive');
    }
  }
}

try {
  browser=await launchBrowser({hardware});
  report.browser=browser.version();
  await open('web');await mixRoundTrip();
  for(const id of ['blue','hole','rings']){
    if(id!=='blue'){await key('r');await step(3);}
    await flyTo(id);
  }
  await key('Escape');await click('#sound');await step(2);
  await click('#resume');await step(4);
  await quiet('master-off');
  assert.equal((await read()).sound,'false');
  assert.deepEqual(report.errors,[]);
  await page.close();

  await open('offline');await musicOnly();await enable();
  await audible('embedded','blue','distant');
  await flyTo('drift');
  assert.equal(report.requests.filter(r=>r.mode==='offline').length,0);
  assert.deepEqual(report.errors,[]);
  await page.close();

  await firstListen();
  await replayTitle();
  await checkSoundEntry();
  await turnAway();

  // Broken music must fail quietly, with the cockpit and controls still live.
  await open('damage');await key('Escape');await enable();
  await audioWait('decode-error',s=>+s.musicErrors>0);
  await page.keyboard.down('w');await step(6);
  const thrust=await audioWait('engine-only',s=>+s.accel>1 && s.peak>.0001);
  await page.keyboard.up('w');
  assert.ok(!thrust.musicTrack);
  assert.ok(report.requests.filter(r=>r.mode==='damage').length<=4);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS dynamic music, four routes, mix persistence, offline and damaged audio');
} catch (error) {
  report.failure=error.stack;
  await shot('failure').catch(()=>{});
  throw error;
} finally {
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser?.close();
  server.close();
}
