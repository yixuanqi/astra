// Real input and a real Web Audio clock in the offline and web builds. The display
// clock advances in 100 ms steps, independently of audio render quanta.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {replay,speed} from './voyage.mjs';

function observe() {
  // Capture both channels before the output device. A parallel worklet with
  // no outputs keeps short transients even when software WebGL frames are slow.
  const connect=AudioNode.prototype.connect;
  let master;
  AudioNode.prototype.connect=function(...args) {
    const result=connect.apply(this,args);
    if(args[0]===this.context.destination) {
      master=this;
      AudioNode.prototype.connect=connect;
    }
    return result;
  };
  window.audioState=()=>master?.context.state;
  window.meter=async()=>{
    const ctx=master.context;
    const source=`registerProcessor('peak',class extends AudioWorkletProcessor {
      constructor(){
        super();
        this.peak=0;
        this.samples=0;
        this.port.onmessage=()=>{
          this.port.postMessage({peak:this.peak,samples:this.samples});
          this.peak=this.samples=0;
        };
      }
      process([channels]){
        for(const channel of channels){
          this.samples+=channel.length;
          for(const sample of channel)this.peak=Math.max(this.peak,Math.abs(sample));
        }
        return true;
      }
    });`;
    await ctx.audioWorklet.addModule('data:text/javascript;base64,'+btoa(source));
    const tap=new AudioWorkletNode(ctx,'peak',{numberOfOutputs:0});
    master.connect(tap);
    window.maxPeak=0;
    window.readPeak=()=>new Promise(resolve=>{
      tap.port.onmessage=e=>{
        window.maxPeak=Math.max(window.maxPeak,e.data.peak);
        resolve(e.data);
      };
      tap.port.postMessage('read');
    });
  };
  // Read the latest short cue once per render. A single frame can cross
  // multiple thresholds, so use the cumulative counter for total events.
  const hud=document.getElementById('hud'),d=hud.dataset;
  let count=0;
  window.events=[];
  window.maxVoices=0;
  new MutationObserver(()=>{
    window.maxVoices=Math.max(window.maxVoices,+d.mechVoices||0);
    if(+d.mechCount>count) {
      count=+d.mechCount;
      window.events.push({cue:d.mechCue,count,tick:+d.tick,phase:d.roverPhase});
    }
  }).observe(hud,{attributes:true,attributeFilter:['data-mech-count','data-mech-voices']});
}

async function survey(v,id) {
  const sea=id==='blue';
  const {key,hit,state,step,until,down,up,page,report,plan,shot}=v;
  const levels=report.levels={};
  assert.equal(report.offline,sea);
  assert.equal((await state()).sound,'false');
  await page.evaluate(observe);
  async function audioState(state) {
    for(let i=0;i<50;i++) {
      if(await page.evaluate(()=>window.audioState())===state)return;
      await sleep(50);
    }
    assert.fail('Expected audio context '+state);
  }
  async function measure(name,silent=false) {
    await audioState('running');
    await sleep(110);
    const meter=levels[name]=await page.evaluate(()=>window.readPeak());
    const {samples,peak}=meter;
    assert.ok(samples>0 && Number.isFinite(peak) && peak<1,name+' invalid output '+JSON.stringify(meter));
    assert.ok(silent?peak<.0001:peak>.0001,name+' unexpected peak '+peak);
  }
  async function sustained(name) {
    // Let the one-shot end without advancing the pilot. The subsequent
    // window must be audible by virtue of the continuous layer alone.
    await sleep(1200);
    await page.evaluate(()=>window.readPeak());
    await measure(name);
  }
  async function quiet(name) {
    // Let releases finish in real time, then open a fresh measurement window.
    for(let i=0;i<45;i++) {
      await step();
      const s=await state();
      if(+s.mechVoices===0 && +s.mechLoops===0)break;
      await sleep(60);
    }
    await sleep(700);
    await page.evaluate(()=>window.readPeak());
    await measure(name,true);
    const s=await state();
    assert.equal(+s.mechVoices,0);
    assert.equal(+s.audioNodes,baseline,'Unreleased nodes at '+name);
    return s;
  }
  async function mixer() {
    await key('Escape');
    await hit('#mixToggle');
    assert.ok(await page.locator('#mixer').isVisible());
  }
  async function resume() {
    await hit('#resume');
    await step(2);
    await audioState('running');
  }

  await mixer();
  for(const name of ['music','environment','mechanical']){
    await page.locator('#'+name+'Volume').press(name==='mechanical'?'End':'Home');
  }
  assert.deepEqual(await page.locator('#mixer input').evaluateAll(nodes=>nodes.map(n=>n.valueAsNumber)),[0,0,100]);
  await hit('#sound');
  await until(s=>s.sound==='true',15);
  await resume();
  await page.evaluate(()=>window.meter());
  const baseline=+(await state()).audioNodes;
  assert.ok(baseline>0);
  assert.equal((await quiet('spawn')).focus,'belt');

  // Release before lock, complete once and stay on the same target.
  await step(4,'f');await step();
  assert.equal((await state()).discoveries,'');
  await measure('scan');
  await quiet('interrupted-scan');
  await down('f');await step(5);await sustained('scanning');
  const discovery=await until(s=>s.discoveries==='belt',6);
  assert.equal(discovery.mechCue,'discovery');
  await measure('discovery');
  await step(10);await up('f');await step();
  assert.equal((await state()).mechCount,discovery.mechCount);
  await quiet('after-discovery');

  await down('w');await step(5);
  assert.ok(+(await state()).accel>1);
  await measure('ignition');
  await sustained('burn');
  await up('w');await step(6);
  assert.ok(speed(await quiet('coast'))>1,'check unpowered motion at speed');

  await mixer();await page.locator('#mechanicalVolume').press('Home');
  await resume();
  await quiet('muted-idle');
  await step(6,'w');
  assert.ok(+(await state()).accel>1);
  await measure('muted-burn',true);
  await step(4);
  await mixer();await page.locator('#mechanicalVolume').press('End');
  await resume();
  await key('r');await step(3);
  const recoveries=(await state()).recoveries;

  await plan(id,'land');await down('g');
  await until(s=>s.landed===id,sea?150:380,2);
  await up('g');await key('j');await step(2);
  await measure('approach-and-landing');
  await quiet('landed');
  await key('e');await step(12);
  assert.equal((await state()).roverPhase,'deploy');
  await measure('opening');
  await step(8);
  const rolling=await shot('rolling');
  assert.ok(+rolling.roverSpeed>0);
  await key('Escape');await step(3);
  await audioState('suspended');
  assert.equal((await state()).roverTick,rolling.roverTick);
  await resume();
  await until(s=>s.roverPhase==='drive',30,2);
  await measure('deployment');
  await quiet('parked');

  await step(6,'w');
  assert.ok(+(await state()).roverSpeed>.1);
  await measure('drive');
  await step(4,'x');await step();
  assert.equal(+(await state()).roverSpeed,0);
  await quiet('braked');

  await step(6,'f');await step();
  assert.equal(+(await state()).roverSamples,0);
  await measure('interrupt-probe');
  await quiet('retracted');
  await down('f');await step(12);
  const sample=await shot('probe');
  assert.ok(+sample.roverProgress>.4 && +sample.roverProgress<1);
  await sustained('probe');
  const fresh=await until(s=>+s.roverSamples===1,11);
  assert.equal(fresh.mechCue,sea?'waterSample':'iceSample');
  await measure('seal');
  await step(5);await up('f');await step();
  await quiet('sampled');
  await step(22,'f');await step();
  assert.equal((await state()).mechCount,fresh.mechCount);
  await measure('same-site',true);

  await key('e');
  await until(s=>s.roverPhase==='dock',80,2);
  await step(22);
  const returning=await shot('boarding');
  assert.ok(+returning.roverSpeed<0);
  await measure('boarding');
  await until(s=>!s.rover,30,2);
  await measure('closed');
  const docked=await quiet('docked');
  assert.equal(docked.recoveries,recoveries);
  assert.equal(docked.landed,id);
  await step(13,'Space');
  assert.equal((await state()).landed,'');
  await measure('launch');
  await quiet('departure');

  const {events,maxVoices,maxPeak}=await page.evaluate(()=>({
    events:window.events,maxVoices:window.maxVoices,maxPeak:window.maxPeak,
  }));
  Object.assign(report,{events,maxVoices,maxPeak});
  assert.ok(maxPeak>0 && maxPeak<1,'mechanical bus clipping '+maxPeak);
  assert.ok(maxVoices>0 && maxVoices<=8);
  const timeline=events.map(e=>e.cue);
  for(const name of ['discovery',sea?'waterSample':'iceSample',sea?'waterLand':'iceLand',
    sea?'waterTouch':'iceTouch','board','gearLock','gearStow']){
    assert.equal(timeline.filter(cue=>cue===name).length,1,name+' '+timeline.join(','));
  }
  assert.equal(timeline.filter(cue=>cue==='axle').length,4);
  for(const name of ['hatchOpen','railOut','railIn','hatchLock']){
    assert.equal(timeline.filter(cue=>cue===name).length,2,name+' '+timeline.join(','));
  }
  for(const name of ['scan','ignite','cutoff','gearOpen','probe','retract','launch','gearUp']){
    assert.ok(timeline.includes(name),name+' '+timeline.join(','));
  }
  console.log('PASS '+id+' isolated mechanical audio, '+Object.keys(levels).length+' windows, '+maxVoices+' peak voices');
}

await replay('mechanical',{'sea-offline':v=>survey(v,'blue'),'ice-web':v=>survey(v,'drift')});
