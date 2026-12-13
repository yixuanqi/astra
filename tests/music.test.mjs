import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBank} from '../src/music-bank.mjs';
import {envelope} from '../src/envelope.mjs';
import {createMusic} from '../src/music.mjs';
import {createVolumes} from '../src/audio.mjs';
import {musicFiles,scores,sections,phrases,soundtrackFiles,prologue} from '../src/music-score.mjs';

test('all 30 planetary MP3s are stereo, paired and have headroom for their cuts',()=>{
  assert.equal(new Set(musicFiles).size,30);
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
  const gain=()=>({value:1,cancelScheduledValues(){},setValueAtTime(){},linearRampToValueAtTime(){},setTargetAtTime(v){this.value=v;}});
  const ctx={currentTime:0,
    createGain:()=>({gain:gain(),connect:x=>x}),
    createBufferSource:()=>({connect(x){this.level=x.gain;return x;},start(when,offset,len){
      starts.push({when,offset,len});
      this.end=when+len;
      srcs.add(this);
    },stop(t){this.end=t??ctx.currentTime;}})};
  const bank={load(id,part){
    if (id==='title') return {buffers:[{duration:prologue.seconds}]};
    const [start,end]=sections(id)[part];
    return {buffers:[{duration:end-start},{duration:end-start}]};
  },clear(){},dispose(){}};
  const director={update:s=>s,reset(){}};
  const m=createMusic(ctx,[],{},n=>{nodes.add(n);return n;},n=>nodes.delete(n),bank,director);
  function advance(now) {
    ctx.currentTime=now;
    for(const n of srcs)if(n.end<=now){srcs.delete(n);n.onended?.();}
  }
  function run(now,phase,id='blue',props={}) {
    advance(now);
    m.update({phase,id,approach:0,coverage:.4,recoveries:0,...props},null,null,props.measuring);
    assert.ok(nodes.size<=12 && srcs.size<=4);
    return m.metrics;
  }
  return {run,advance,m,nodes,starts,bank,srcs};
}
test('the menu stays quiet between screenings and replay restarts only the latest request',()=>{
  const {advance,m,nodes,starts,bank,srcs}=rig();
  const item={};
  bank.load=()=>item;
  m.preview(0);
  assert.equal(starts.length,0);
  item.buffers=[{duration:prologue.seconds}];
  m.preview(0);
  advance(14);
  m.preview(0);
  assert.equal(starts.length,1);
  assert.equal(nodes.size,0);
  m.preview(1);
  m.preview(1);
  assert.equal(starts.length,2);
  advance(16);
  m.preview(2);
  assert.equal(srcs.size,2);
  assert.ok([...srcs][0].end>16.2 && [...srcs][0].end<16.5);
  advance(16.1);
  m.preview(3);
  assert.equal(starts.length,3);
  advance(16.5);
  m.preview(4);
  advance(17);
  m.preview(4);
  assert.equal(srcs.size,1);
  assert.deepEqual(starts.map(s=>s.offset),[0,0,0,0]);
  advance(31);
  m.preview(4);
  assert.equal(nodes.size,0);
  assert.equal(m.metrics.musicStarts,4);
});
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


test('curved attacks and releases are monotonic and flatten at both ends',()=>{
  for (const [a,b] of [[0,.95],[.8,0],[.45,1]]) {
    const points=[];
    const put=(value,time)=>points.push({value,time});
    envelope({setValueAtTime:put,linearRampToValueAtTime:put},a,b,4,5);
    assert.equal(points[0].value,a);
    assert.equal(points.at(-1).value,b);
    assert.equal(points.at(-1).time,9);
    const step=(p,i)=>Math.abs(p.value-points[i-1].value);
    const slopes=[];
    for (let i=1;i<points.length;i++) {
      assert.ok(points[i].time>points[i-1].time);
      assert.ok((points[i].value-points[i-1].value)*(b-a)>0);
      slopes.push(step(points[i],i)/(points[i].time-points[i-1].time));
    }
    const max=Math.max(...slopes);
    assert.ok(slopes[0]<max*.15 && slopes.at(-1)<max*.15);
  }
});

test('glancing away and reversing a departure retain the same audible phrase',()=>{
  const {run,m,starts,srcs}=rig();
  run(0,'distant');
  assert.equal(run(2,'depart').musicTrack,'blue');
  assert.equal(run(2.6,'distant').musicStarts,1);
  run(3,'depart');
  run(4.3,'space',null);
  assert.equal(run(6,'space',null).musicVoices,1);
  assert.equal(run(6.4,'distant').musicTrack,'blue');
  assert.ok(run(10,'approach').musicCursor>9.9);
  assert.equal(starts.length,2);
  assert.ok([...srcs].every(s=>s.end>20));
  run(10.5,'space',null);
  assert.equal(run(15.4,'space',null).musicVoices,1);
  assert.equal(run(15.8,'space',null).musicVoices,0);
  m.dispose();
});

test('landing and world changes wait for the incoming pair, with a finite fallback',()=>{
  const {run,m,bank,nodes}=rig();
  const ready=bank.load;
  run(0,'reveal');
  bank.load=()=>({buffers:null});
  assert.equal(run(5,'surface').musicTrack,'blue');
  assert.equal(run(6.1,'surface').musicStarts,1);
  bank.load=ready;
  assert.equal(run(6.2,'surface').musicVoices,2);
  assert.equal(run(10.3,'surface').musicVoices,2);
  assert.equal(run(10.7,'surface').musicVoices,1);
  bank.load=()=>null;
  assert.equal(run(11,'approach','rings').musicTrack,'blue');
  assert.equal(run(12.5,'approach','rings').musicTrack,'blue');
  assert.equal(run(13,'approach','rings').musicTrack,'');
  assert.equal(run(17,'approach','rings').musicVoices,0);
  assert.equal(nodes.size,0);
  bank.load=ready;
  assert.equal(run(19,'approach','drift').musicTrack,'drift');
  m.dispose();
});

test('each panorama finishes its own phrase inside the real cut, including revisits',()=>{
  for (const id of Object.keys(scores)) for (const revisit of [false,true]) {
    const {run,m,starts}=rig();
    run(0,'reveal',id,{revisit});
    const {offset,len}=starts[0];
    const [from,to]=sections(id).panorama;
    assert.ok(offset>=0 && from+offset+len<=to);
    assert.ok(Math.abs(from+offset+len-phrases[id][revisit?'returnEnd':'firstEnd'])<1e-6);
    assert.ok(len>6);
    m.dispose();
  }
});

test('the stereo prologue is shipped beside, and distinct from, all planetary stems',async()=>{
  const calls=[],bank=createBank({currentTime:0,decodeAudioData:b=>b},async path=>{
    calls.push(path);
    return readFileSync(new URL('../'+path,import.meta.url));
  });
  assert.deepEqual(soundtrackFiles,[...musicFiles,prologue.file]);
  assert.equal(new Set(soundtrackFiles).size,31);
  const item=bank.load('title','title');
  await item.ready;
  assert.deepEqual(calls,[prologue.file]);
  const [clip]=item.buffers;
  assert.equal(item.buffers.length,1);
  assert.equal(clip.readUInt16BE(0),0xfffb);
  assert.notEqual(clip[3]>>6,3);
  assert.ok(Math.abs(clip.length*8/160000-prologue.seconds)<.1);
  bank.dispose();
});

test('time spent watching or replaying the title cannot consume a first encounter',()=>{
  const {m,bank,run,starts,nodes}=rig();
  const loaded=[],load=bank.load;
  bank.load=(id,part)=>{
    loaded.push([id,part]);
    return load(id,part);
  };
  for(let i=0;i<800;i++)m.preview();
  assert.deepEqual(loaded,[['title','title']]);
  assert.equal(starts.length,1);
  assert.equal(run(2,'distant').musicTrack,'title');
  assert.equal(run(8.4,'distant').musicTrack,'blue');
  assert.equal(starts.at(-1).offset,0);
  assert.equal(run(10,'distant').musicVoices,2);
  assert.equal(run(15,'distant').musicVoices,1);
  assert.equal(run(16,'approach').musicStarts,2);
  m.dispose();
  assert.equal(nodes.size,0);

  const direct=rig();
  direct.m.preview();
  assert.equal(direct.run(1,'approach','hole').musicTrack,'hole');
  assert.equal(direct.run(2,'approach','hole').musicStarts,2);
  direct.m.dispose();

  const idle=rig();
  idle.m.preview();
  assert.equal(idle.run(90,'distant').musicTrack,'blue');
  assert.equal(idle.starts.at(-1).offset,0);
  idle.m.dispose();
});

test('the lens opens on the organ without repeating the ocean piano, then restores the orchestra',()=>{
  const {run,m,starts,srcs}=rig();
  run(0,'distant');
  assert.equal(starts[0].offset,0);
  assert.ok([...srcs][1].level.value>.5);
  const lens=run(4,'distant','hole');
  assert.equal(lens.musicTrack,'hole');
  assert.ok(starts.at(-1).offset>5.46);
  const [bed,lead]=[...srcs].slice(-2);
  assert.ok(bed.level.value>.8);
  assert.equal(lead.level.value,0);
  assert.equal(run(6,'approach','hole').musicStarts,2);
  assert.equal(lead.level.value,0);
  run(9,'reveal','hole');
  assert.ok([...srcs].at(-1).level.value>.5);
  assert.equal(run(15,'near','hole').musicStarts,3);
  m.dispose();
});

test('late acceleration uses a bridge and open space cannot replay the ocean intro',()=>{
  const {m,run,bank}=rig(),loaded=[];
  const load=bank.load;
  bank.load=(id,part)=>{loaded.push([id,part]);return load(id,part);};
  run(0,'distant');
  run(12,'distant');
  assert.equal(run(18,'distant').musicVoices,0);
  assert.equal(run(20,'approach').musicCue,'approach');
  assert.deepEqual(loaded.at(-1),['blue','rest']);
  assert.equal(run(23,'reveal').musicCue,'reveal');
  run(26,'space',null);
  assert.equal(run(40,'space',null).musicCue,'space');
  assert.notEqual(loaded.at(-1)[0],'blue');
  assert.equal(loaded.at(-1)[1],'rest');
  m.dispose();
});

test('the short Ochre master preserves its piano for approach and leaves the landing room to breathe',()=>{
  const {run,m,srcs,starts,nodes}=rig();
  assert.deepEqual(sections('ochre'),{opening:[0,11],panorama:[8,28],rest:[25,38]});
  assert.equal(run(0,'distant','ochre').musicTrack,'ochre');
  const [bed,lead]=[...srcs];
  assert.ok(bed.level.value>0);
  assert.equal(lead.level.value,0);
  assert.equal(run(1,'approach','ochre').musicStarts,1);
  assert.ok(lead.level.value>0);
  assert.equal(run(5,'reveal','ochre').musicCue,'reveal');
  assert.equal(run(10.5,'near','ochre').musicStarts,2);
  assert.equal(run(13,'surface','ochre').musicVoices,2);
  const first=starts.at(-1);
  assert.ok(first.offset+first.len<=13 && first.len>9);
  assert.equal(run(18,'surface','ochre').musicVoices,1);
  assert.ok([...srcs].at(-1).level.value>0);
  assert.equal(run(38,'surface','ochre').musicVoices,0);
  assert.equal(run(82,'surface','ochre').musicCue,'surface');
  assert.equal([...srcs].at(-1).level.value,0);
  assert.equal(run(150,'surface','ochre').musicCue,'surface');
  assert.ok([...srcs].at(-1).level.value>0);
  assert.ok(starts.at(-1).len<first.len);
  m.dispose();
  assert.equal(nodes.size,0);
});

test('a distant Ochre encounter can go quiet before the first piano, and revisits retain cooldown',()=>{
  const {run,srcs,starts,m}=rig();
  run(0,'distant','ochre');
  run(6,'distant','ochre');
  assert.equal(run(14,'distant','ochre').musicVoices,0);
  assert.equal(run(21,'approach','ochre').musicCue,'approach');
  assert.ok([...srcs].at(-1).level.value>0);
  assert.equal(run(29,'reveal','ochre').musicCue,'reveal');
  const first=starts.at(-1);
  run(30,'space',null);
  assert.equal(run(39,'reveal','ochre',{revisit:true}).musicCue,'near');
  run(50,'space',null);
  assert.equal(run(129,'reveal','ochre',{revisit:true}).musicCue,'reveal');
  assert.ok(starts.at(-1).offset>first.offset);
  m.dispose();
});

test('open space rotates short instrumental beds with silence for half an hour and releases nodes',()=>{
  const {run,m,srcs,starts,nodes}=rig();
  const ids=new Set();
  let prior=null,serial=0,end;
  for(let t=0;t<=1800;t+=.25){
    const s=run(t,'space',null);
    if(!s.musicTrack) assert.equal(nodes.size,0);
    if(s.musicStarts===serial) continue;
    serial=s.musicStarts;
    assert.equal(s.musicCue,'space');
    assert.notEqual(s.musicTrack,prior);
    assert.equal([...srcs].at(-1).level.value,0);
    const {len,when}=starts.at(-1);
    assert.ok(len>=6 && len<=12);
    if(prior) assert.ok(when-end>=30 && when-end<=55);
    ids.add(s.musicTrack);
    prior=s.musicTrack;
    end=when+len;
  }
  assert.deepEqual(ids,new Set(['rings','ochre','drift']));
  assert.ok(serial>25 && serial<50);
  m.dispose();
  assert.equal(nodes.size,0);
});

test('instrument readings suppress late space decodes and release drones without suppressing planet music',()=>{
  const {run,m,bank,nodes}=rig();
  const ready=bank.load;
  bank.load=()=>({buffers:null});
  run(0,'space',null);
  bank.load=ready;
  assert.equal(run(1,'space',null,{measuring:true}).musicStarts,0);
  assert.equal(run(2,'space',null).musicStarts,0);
  const first=run(6,'space',null);
  assert.equal(first.musicCue,'space');
  assert.equal(run(7,'space',null,{measuring:true}).musicTrack,'');
  assert.equal(run(8,'space',null).musicVoices,0);
  assert.equal(nodes.size,0);
  const next=run(8.1,'approach',first.musicTrack,{measuring:true});
  assert.equal(next.musicCue,'approach');
  assert.equal(next.musicStarts,2);
  m.dispose();
});

test('an unavailable ambient pair is skipped without repeating the last bed',()=>{
  const {run,m,bank}=rig();
  const ready=bank.load;
  const first=run(0,'space',null).musicTrack;
  const missing=new Set();
  bank.load=(id,part)=>{
    if(!missing.size) missing.add(id);
    return missing.has(id)?null:ready(id,part);
  };
  let last=first,changes=0;
  for(let t=12;t<=300;t++){
    const s=run(t,'space',null);
    if(s.musicStarts<=changes+1) continue;
    assert.notEqual(s.musicTrack,last);
    assert.ok(!missing.has(s.musicTrack));
    last=s.musicTrack;
    changes++;
  }
  assert.ok(changes>=4);
  m.dispose();
});
