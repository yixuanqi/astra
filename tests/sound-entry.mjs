// Fresh browser sessions. No autoplay flags, injected input, or simulated clocks.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';

const hardware=process.argv.includes('--gpu');
const output=new URL('../reports/browser/music/entry/',import.meta.url);
mkdirSync(output,{recursive:true});
const report={passed:false,scope:'Chromium, desktop keys and emulated touch. PCM before device output.',
  errors:[],states:{}};
const {url,server}=await startServer();
let browser,page;

function monitor() {
  // Count real contexts, even if they are never connected to the destination.
  let contexts=0;
  window.AudioContext=new Proxy(window.AudioContext,{
    construct(target,args,ctor){
      const ctx=Reflect.construct(target,args,ctor);
      contexts++;
      return ctx;
    },
  });
  const connect=AudioNode.prototype.connect,pcm=new Float32Array(4096);
  let tap,outputs=0;
  AudioNode.prototype.connect=function(...args) {
    const result=connect.apply(this,args);
    if(args[0]===this.context.destination){
      tap=this.context.createAnalyser();
      tap.fftSize=pcm.length;
      connect.call(this,tap);
      outputs++;
    }
    return result;
  };
  window.interruptAudio=()=>tap.context.suspend();
  window.entryState=()=>{
    const hud=document.getElementById('hud'),d=hud.dataset;
    let peak=0;
    if(tap){
      tap.getFloatTimeDomainData(pcm);
      for(const v of pcm)peak=Math.max(peak,Math.abs(v));
    }
    return {contexts,outputs,peak,clock:tap?.context.currentTime,audio:tap?.context.state,
      tick:+d.tick,hidden:hud.hidden,sound:d.sound,throttle:+d.throttle,
      cue:d.mechCue,track:d.musicTrack,cursor:+d.musicCursor,starts:+d.musicStarts};
  };
}

async function open(touch) {
  page=await browser.newPage({hasTouch:touch,isMobile:touch,
    viewport:touch?{width:390,height:680}:{width:800,height:450}});
  page.setDefaultTimeout(45000);
  page.on('pageerror',err=>report.errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error')report.errors.push(msg.text().slice(0,250));});
  await page.addInitScript(monitor);
  await page.goto(url+'astra/?start=flight&metrics=1&quality=low');
  await silent(touch?'touch-ready':'ready');
}
async function silent(label) {
  await page.waitForFunction(()=>window.entryState().tick>0);
  const s=report.states[label]=await page.evaluate(()=>window.entryState());
  assert.equal(s.contexts,0,label);
  assert.equal(s.outputs,0,label);
  assert.equal(s.sound,'false',label);
}
async function audible(label,{after=0,thrust=false}={}) {
  // Observe playback past the brief confirmation tones. Return the same
  // sample that passed, so a slow GPU cannot race into an adjacent rest.
  const handle=await page.waitForFunction(({after,thrust})=>{
    const s=window.entryState();
    return s.audio==='running' && s.clock>after && s.sound==='true' &&
      (thrust?s.throttle>0:s.track && s.cursor>1.2) && s.peak>.0001 && s;
  },{after,thrust});
  const s=report.states[label]=await handle.jsonValue();
  await handle.dispose();
  assert.equal(s.contexts,1,label);
  assert.equal(s.outputs,1,label);
  assert.ok(await page.locator('#listenStart').isHidden(),label);
  return s;
}

try {
  browser=await launchBrowser({hardware});
  report.browser=browser.version();
  await open(false);
  await page.keyboard.down('w');
  const burn=await audible('first-burn',{thrust:true});
  assert.equal(burn.cue,'ignite','first input should include ignition');
  await page.keyboard.up('w');
  await page.keyboard.press('h');
  const hidden=await audible('hidden-flight',{after:burn.clock+.25});
  assert.equal(hidden.hidden,true);
  await page.evaluate(()=>window.interruptAudio());
  await page.waitForFunction(()=>window.entryState().sound==='false');
  await page.keyboard.press('ArrowRight');
  const recovered=await audible('interruption-recovered',{after:hidden.clock+.25});
  assert.equal(recovered.starts,hidden.starts,'recovery restarted score');
  await page.keyboard.press('u');
  await page.waitForFunction(()=>window.entryState().audio==='suspended');
  await page.keyboard.press('h');
  assert.equal(await page.evaluate(()=>window.entryState().sound),'false');
  await page.keyboard.press('u');
  await audible('unmuted');
  await page.reload();
  await silent('reloaded');
  await page.locator('#quietFlight').click();
  await page.keyboard.down('w');
  await page.waitForFunction(()=>window.entryState().throttle>0);
  await silent('muted');
  await page.keyboard.up('w');
  await page.reload();
  await silent('muted-reload');
  await page.keyboard.down('w');
  await page.waitForFunction(()=>window.entryState().throttle>0);
  await silent('muted-again');
  await page.keyboard.up('w');
  await page.keyboard.press('Escape');
  await page.locator('#sound').click();
  await page.locator('#sound[aria-pressed="true"]').waitFor();
  await page.locator('#resume').click();
  await audible('restored');
  await page.keyboard.press('Escape');
  await page.locator('#mixToggle').click();
  for (const name of ['music','environment','mechanical']) await page.locator('#'+name+'Volume').press('Home');
  await page.reload();
  await silent('zero-levels');
  await page.keyboard.down('w');
  await page.waitForFunction(()=>window.entryState().throttle>0);
  await silent('zero-thrust');
  await page.keyboard.up('w');
  await page.keyboard.press('Escape');
  await page.locator('#mixToggle').click();
  await page.locator('#restoreMix').click();
  assert.deepEqual(await page.locator('#mixer input').evaluateAll(nodes=>nodes.map(n=>n.valueAsNumber)),[84,50,54]);
  await page.locator('#resume').click();
  await audible('restored-levels');
  await page.close();

  await open(true);
  await page.locator('#space').tap();
  const first=await audible('first-tap');
  await page.locator('#space').tap();
  const second=await audible('next-tap',{after:first.clock+.25});
  assert.equal(second.starts,first.starts,'repeat tap restarted score');
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS first thrust, clean HUD, saved mute, settings and touch activation');
} catch(error) {
  report.failure=error.stack;
  if(page && !page.isClosed())report.states.failure=await page.evaluate(()=>window.entryState()).catch(()=>null);
  throw error;
} finally {
  writeFileSync(new URL('report.json',output),JSON.stringify(report,null,2));
  await browser?.close();
  server.close();
}
