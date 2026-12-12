import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBank} from '../src/music-bank.mjs';
import {createMusic} from '../src/music.mjs';
import {createVolumes} from '../src/audio.mjs';
import {musicFiles,scores,sections} from '../src/music-score.mjs';

test('all 24 MP3s are stereo, paired and have headroom for their cuts',()=>{
  assert.equal(new Set(musicFiles).size,24);
  let total=0;
  for (const [id,score] of Object.entries(scores)) {
    assert.ok(score.crest<score.second && score.second<score.settle && score.settle<score.coda);
    for (const [part,[a,b]] of Object.entries(sections(id))) {
      const frames=[];
      for (const layer of ['bed','lead']) {
        const path='music/'+id+'-'+part+'-'+layer+'.mp3';
        assert.ok(musicFiles.includes(path));
        const bytes=readFileSync(new URL('../'+path,import.meta.url));
        total+=bytes.length;
        // MPEG-1 layer III, 32 kHz, stereo (or joint stereo), constant bitrate.
        const size=layer==='lead'?432:504;
        for (let i=0;i<bytes.length;i+=size) {
          assert.equal(bytes.readUInt16BE(i),0xfffb,path);
          assert.equal((bytes[i+2]>>2)&3,2);
          assert.notEqual(bytes[i+3]>>6,3);
        }
        frames.push(bytes.length/size);
        assert.ok(Math.abs(bytes.length/size*1152/32000-(b-a))<.12);
      }
      assert.equal(frames[0],frames[1]);
    }
  }
  assert.ok(total<10*1024*1024);
});

test('volume preferences retain zero, survive broken storage and never persist the master switch',()=>{
  let data='{"music":0,"mechanical":10,"environment":"bad","enabled":true}';
  const local=()=>({getItem:()=>data,setItem:(key,value)=>{assert.equal(key,'astra:mix:1');data=value;}});
  const prefs=createVolumes(local);
  assert.deepEqual(prefs.values,{music:0,mechanical:1,environment:.5});
  prefs.save('environment',.37);
  assert.equal(createVolumes(local).values.environment,.37);
  assert.equal(Object.hasOwn(JSON.parse(data),'enabled'),false);
  data='[';
  assert.equal(createVolumes(local).values.music,.84);
  const unavailable=createVolumes(()=>{throw new Error('denied');});
  unavailable.save('music',.57);
  unavailable.save('music',NaN);
  assert.equal(unavailable.values.music,.57);
});

test('decodes are coalesced, obsolete results dropped and damaged pairs retried at most once per 15s',async()=>{
  const waiting=[],ctx={currentTime:0,decodeAudioData:async x=>x};
  const bank=createBank(ctx,(path,signal)=>new Promise(resolve=>waiting.push({path,signal,resolve})));
  const old=bank.load('blue','opening');
  assert.equal(bank.load('blue','opening'),old);
  const now=bank.load('hole','opening');
  const next=bank.load('hole','panorama');
  assert.equal(bank.size,2);
  assert.equal(waiting.length,6);
  assert.ok(waiting[0].signal.aborted);
  waiting.forEach(({resolve,path})=>resolve(path));
  await Promise.all([old.ready,now.ready,next.ready]);
  assert.equal(old.buffers,null);
  assert.ok(next.buffers[1].endsWith('lead.mp3'));
  bank.dispose();
  assert.equal(bank.size,0);
  let requests=0;
  const failed=createBank(ctx,async()=>{requests++;throw new Error('invalid');});
  await failed.load('drift','rest').ready;
  for(let i=0;i<500;i++)assert.equal(failed.load('drift','rest'),null);
  assert.equal(requests,2);
  ctx.currentTime+=16;
  await failed.load('drift','rest').ready;
  assert.equal(failed.errors,2);
});

// Advance the audio clock independently of flight ticks. The browser test
// verifies actual decoding, destination samples and user-gesture unlocking.
function rig() {
  const nodes=new Set(),starts=[],srcs=new Set();
  const gain=()=>({value:0,setValueAtTime(){},linearRampToValueAtTime(){},setTargetAtTime(v){this.value=v;}});
  const ctx={currentTime:0,
    createGain:()=>({gain:gain(),connect:x=>x}),
    createBufferSource:()=>({connect:x=>x,start(when,offset,len){
      starts.push({when,offset,len});
      this.end=when+len;
      srcs.add(this);
    },stop(t){this.end=t??ctx.currentTime;}})};
  const bank={load:()=>({buffers:[{duration:82},{duration:82}]}),clear(){},dispose(){}};
  const director={update:s=>s,reset(){}};
  const m=createMusic(ctx,[],{},n=>{nodes.add(n);return n;},n=>nodes.delete(n),bank,director);
  function run(now,phase,id='blue',props={}) {
    ctx.currentTime=now;
    for(const n of srcs)if(n.end<=now){srcs.delete(n);n.onended?.();}
    m.update({phase,id,approach:0,coverage:.4,recoveries:0,...props});
    assert.ok(nodes.size<=12 && srcs.size<=4);
    return m.metrics;
  }
  return {run,m,nodes,starts};
}
test('a fast flight crosses into its score once, lands, then makes room for silence over 30 minutes',()=>{
  const {run,m,nodes,starts}=rig();
  assert.equal(run(0,'distant').musicCue,'distant');
  assert.equal(run(1,'approach').musicCue,'approach');
  const peak=run(3,'reveal');
  assert.equal(peak.musicVoices,2);
  assert.equal(peak.musicStarts,2);
  assert.equal(run(8,'near').musicStarts,2);
  assert.equal(run(11,'surface').musicCue,'surface');
  let resting=0;
  for (let t=12;t<1812;t+=.25) {
    const v=run(t,'surface');
    if(!v.musicTrack)resting++;
    else assert.equal(v.musicCue,'surface');
  }
  assert.ok(resting>4000 && starts.length<80);
  for(let i=0;i<starts.length;i+=2)assert.deepEqual(starts[i],starts[i+1]);
  m.dispose(); assert.equal(nodes.size,0);
});
test('regaining sight, unmuting, rescues and true revisits respect independent timing',()=>{
  const {run,m,starts}=rig();
  run(0,'distant');m.reset();
  assert.equal(run(.35,'distant').musicTrack,'blue');
  run(1,'reveal');
  run(3,'depart');
  assert.equal(run(7,'reveal').musicCue,'near');
  assert.equal(run(9,'space',null,{recoveries:1,contact:{kind:'capture'}}).musicTrack,'');
  assert.equal(run(12,'space',null,{recoveries:1}).musicTrack,'hole');
  run(120,'depart');
  const again=run(124,'reveal','blue',{revisit:true});
  assert.equal(again.musicCue,'reveal');
  assert.ok(starts.at(-1).offset>15);
  m.dispose();
});
test('turning between worlds never creates a third simultaneous pair',()=>{
  const {run,m,nodes}=rig();
  for(let i=0;i<800;i++)run(i*.09,i%4?'approach':'reveal',['drift','blue','rings','hole'][i%4]);
  m.dispose();
  assert.equal(nodes.size,0);
});
