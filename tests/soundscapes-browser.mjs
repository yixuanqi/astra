// Probe the three real Web Audio buses independently on the offline build.
// The flight uses ordinary controls and a stepped display, with no writes
// to the simulation, mix or discovery state.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {replay} from './voyage.mjs';
import {levels} from '../src/audio.mjs';

function observe(volumes) {
  const connect=AudioNode.prototype.connect,meters={},samples=new Float32Array(4096);
  let master;
  AudioNode.prototype.connect=function(...args){
    const result=connect.apply(this,args);
    if(args[0]===this.context.destination)master=this;
    if(master && args[0]===master && this instanceof GainNode){
      const name=Object.keys(volumes).find(k=>Math.abs(volumes[k]-this.gain.value)<1e-5);
      if(name){
        const meter=meters[name]=this.context.createAnalyser();
        meter.fftSize=samples.length;
        connect.call(this,meter);
        if(Object.keys(meters).length===3)AudioNode.prototype.connect=connect;
      }
    }
    return result;
  };
  window.readSoundscape=()=>{
    const peaks={};
    for(const [name,meter] of Object.entries(meters)){
      meter.getFloatTimeDomainData(samples);
      let peak=0;
      for(const x of samples)peak=Math.max(peak,Math.abs(x));
      peaks[name]=peak;
    }
    return {clock:master?.context.currentTime,peaks};
  };
}

await replay('soundscapes',{
  async 'ochre-offline'({page,key,down,up,step,state,until,plan,report,shot}){
    await page.evaluate(observe,levels);
    report.windows={};
    const read=()=>page.evaluate(()=>window.readSoundscape());
    async function hear(label,bus,check=()=>true) {
      const start=(await read()).clock;
      for(let i=0;i<90;i++){
        await sleep(85);
        // Keep the pilot near the sampled point while the audio fades in.
        await page.clock.fastForward(16);
        const d=await state(),{clock,peaks}=await read();
        assert.equal(+d.musicErrors,0);
        assert.ok(+d.musicCache<=2 && +d.musicVoices<=2 && +d.laneVoices<=2);
        if(clock-start<.28 || !(peaks[bus]>.0001) || !check(d))continue;
        assert.ok(Object.values(peaks).every(p=>p>=0 && p<1));
        report.windows[label]={clock,peaks,tick:d.tick,lane:d.laneId,ground:d.mechGround,cue:d.musicCue};
        console.log(label,clock.toFixed(2),bus,peaks[bus].toFixed(5));
        return d;
      }
      assert.fail('Missing '+label+' '+JSON.stringify(await read())+' '+JSON.stringify(await state()));
    }
    await key('u');await step(3);
    await plan('ochre','land');await down('g');
    for(const id of ['ion','ice','shadow','wind']){
      await until(d=>d.laneId===id && +d.laneGain>.55,260,3);
      await hear(id,'environment',d=>d.laneId===id);
    }
    await until(d=>d.musicPhase==='reveal' && d.musicId==='ochre',220,2);
    await hear('panorama','music',d=>d.musicTrack==='ochre' && d.musicCue==='reveal' &&
      +d.musicVoices===1 && +d.musicCursor>1.7);
    await until(d=>d.landed==='ochre',145,2);
    await up('g');await key('j');await step(2);
    const land=await hear('landing','music',d=>d.musicTrack==='ochre' && d.musicCue==='surface' &&
      +d.musicVoices===1 && +d.musicCursor>1.9);
    assert.equal(land.surfaceId,'ochre');
    assert.equal(land.tp,'8');
    assert.equal(land.discoveries,'');
    await key('e');await until(d=>d.roverPhase==='drive',55);
    await down('w');
    for(const name of ['river','gravel','river']){
      const d=await until(s=>s.mechGround===name,42);
      const s=await hear(name+'-'+d.tick,'mechanical',s=>s.mechGround===name);
      assert.ok(+s.surfaceEcho>0 && +s.surfaceGain>0);
    }
    await until(d=>d.roverSite==='矿脉露头',45);
    await up('w');await step(4,'x');
    await hear('parked','environment',s=>!s.mechGround);
    await down('f');await step(10);
    await hear('drilling','mechanical',s=>+s.backgroundGain<.88);
    await until(d=>+d.roverSamples===1,15);
    await up('f');await step();
    const sample=await shot('sample');
    assert.equal(sample.mechCue,'rockSample');
    assert.equal(sample.tp,'13');
    await key('u');await step();
    assert.equal((await state()).sound,'false');
    assert.equal((await state()).surfaceId,'');
    await key('u');await step(3);
    const resumed=await hear('resumed','environment',s=>+s.backgroundGain>.98 && s.surfaceId==='ochre');
    assert.equal(resumed.roverSamples,'1');
    assert.equal(resumed.recoveries,'0');
  }
});
