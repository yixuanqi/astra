import {review} from '../tools/perf-review.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createPerfLog} from '../src/perf-log.mjs';

test('Only rendered frames enter the log, including uneven 24 FPS on a 60 Hz display',()=>{
  const log=createPerfLog();
  assert.equal(log.due,false);
  log.sample({width:1});
  assert.equal(log.report().sampleCount,0);
  for(let i=0;i<=120;i++) {
    const vsync=Math.floor(i*60/24);
    log.frame(vsync*1000/60,'space');
    assert.equal(log.due,i===0 || i===120);
    if (log.due) log.sample({tick:vsync*2,width:640,height:320,mode:'eco'});
    assert.equal(log.due,false);
  }
  const r=log.report(), [start,end]=r.samples;
  assert.equal(r.frames,121);
  assert.equal(r.intervals,120);
  assert.equal(r.activeMs,5000);
  assert.equal(r.fps,24);
  assert.equal(r.p50Ms,33.3);
  assert.equal(r.p95Ms,50);
  assert.equal(r.stalls,0);
  assert.equal(start.atMs,0);
  assert.equal(start.frames,1);
  assert.equal(start.intervals,0);
  assert.equal(start.fps,0);
  assert.equal(end.frames,120);
  assert.equal(start.over40,0);
  assert.equal(end.over40,60);
  assert.equal(r.over40,60);
  assert.equal(end.intervals,120);
  assert.equal(end.tick,600);
  assert.equal(end.mode,'eco');
  assert.equal(end.atMs,5000);
  assert.equal(end.p95Ms,r.p95Ms);
  assert.equal(r.partial,null);
});

test('Background and pause gaps never count as frames or time, even within a sample',()=>{
  const log=createPerfLog();
  log.frame(880,'approach');
  log.sample();
  for(let i=1;i<=60;i++) log.frame(880+40*i,'landing');
  log.pause();
  log.pause();
  assert.equal(log.due,false);
  for(let i=0;i<=65;i++) log.frame(900000+40*i,'surface');
  assert.ok(log.due);
  log.sample({calls:110});
  const r=log.report();
  assert.equal(r.activeMs,5000);
  assert.equal(r.fps,25);
  assert.equal(r.frames,127);
  assert.equal(r.intervals,125);
  assert.equal(r.worstMs,40);
  assert.equal(r.over40,0);
  assert.equal(r.stalls,0);
  assert.equal(r.samples.length,2);
  assert.equal(r.samples[1].scene,'surface');
  assert.equal(r.samples[1].atMs,5000);
  assert.equal(r.samples[1].sceneChanges,1);
  assert.equal(r.samples[1].activeMs,5000);
});

test('Nearest-rank percentiles use all intervals and >100 ms includes the full stall duration',()=>{
  const log=createPerfLog();
  log.frame(1,'space');
  log.sample();
  for(let i=1;i<=95;i++) log.frame(1+i*20,'space');
  for(let i=1;i<=4;i++) log.frame(1901+i*100,'space');
  log.frame(2431.25,'disk');
  const r=log.report();
  assert.equal(r.intervals,100);
  assert.equal(r.activeMs,2430.25);
  assert.equal(r.p50Ms,20);
  assert.equal(r.p95Ms,20);
  assert.equal(r.over40,5);
  assert.equal(r.partial.over40,5);
  assert.equal(r.worstMs,130.25);
  assert.equal(r.stalls,1);
  assert.equal(r.stallMs,130.25);
  assert.equal(r.partial.scene,'disk');
  assert.equal(r.partial.activeMs,r.activeMs);
  assert.equal(r.partial.stalls,r.stalls);
  log.frame(2581,'disk');
  assert.equal(log.report().p95Ms,100);
  assert.equal(log.report().over40,6);
});

test('Stalls record the preceding draw costs without charging them twice or filling missing samples',()=>{
  const log=createPerfLog();
  log.frame(0,'approach',2);
  log.sample();
  log.frame(20,'landing',11,78);
  log.frame(320,'rover',1.5,9);
  log.frame(8320,'rover');
  assert.ok(log.due);
  log.sample({geometries:5});
  const r=log.report();
  assert.equal(r.activeMs,8320);
  assert.equal(r.p50Ms,300);
  assert.ok(Math.abs(r.p95Ms-8000)<8000*.003);
  assert.equal(r.worstMs,8000);
  assert.equal(r.stalls,2);
  assert.equal(r.stallMs,8300);
  assert.equal(r.saveMs,14.5);
  assert.equal(r.maxSaveMs,11);
  assert.equal(r.transitionMs,87);
  assert.equal(r.maxTransitionMs,78);
  assert.equal(r.sampleCount,2);
  assert.equal(r.samples.at(-1).saveMs,12.5);
  assert.equal(r.samples.at(-1).sceneChanges,2);
  assert.deepEqual(r.recentStalls[0],{
    atMs:320,frameMs:300,scene:'rover',previousScene:'landing',
    previousSaveMs:11,previousTransitionMs:78
  });
  assert.equal(r.recentStalls[1].previousSaveMs,1.5);
  assert.equal(r.recentStalls[1].previousTransitionMs,9);
});

test('Two simulated hours rotate bounded logs in time order, keeping whole-session totals',()=>{
  const log=createPerfLog();
  // Exact 40 ms cadence avoids depending on a particular display clock.
  for(let ms=0;ms<=7200000;ms+=40) {
    log.frame(ms,'space');
    if(log.due) log.sample({stepHz:120,tick:ms*.12,heapBytes:15000000});
  }
  const r=log.report();
  assert.equal(r.activeMs,7200000);
  assert.equal(r.frames,180001);
  assert.equal(r.fps,25);
  assert.equal(r.sampleCount,1441);
  assert.equal(r.samples.length,900);
  assert.equal(r.samples.at(-1).atMs,7200000);
  assert.equal(r.samples[0].atMs,7200000-899*5000);
  for(const [i,row] of r.samples.entries()) {
    assert.equal(row.atMs,r.samples[0].atMs+i*5000);
    assert.equal(row.tick,row.atMs*.12);
    assert.equal(row.activeMs,5000);
    assert.equal(row.intervals,125);
  }
  for(let i=1;i<=200;i++) log.frame(7200000+i*120,'surface');
  const stalled=log.report();
  assert.equal(stalled.stalls,200);
  assert.equal(stalled.recentStalls.length,64);
  assert.equal(stalled.recentStalls[0].atMs,7200000+137*120);
  assert.equal(stalled.recentStalls.at(-1).atMs,stalled.activeMs);
  assert.equal(stalled.p95Ms,40);
  assert.equal(stalled.partial.p95Ms,120);
  assert.equal(r.recentStalls.length,0);
});

test('Export contains only metric fields and detached values, reset erases previous session',()=>{
  const log=createPerfLog();
  const clean=log.report();
  const source={mode:'balanced',body:'moon_1',stepHz:120,adaptive:true,heapBytes:null,
    level:'forbidden',quality:{nested:'forbidden'},width:NaN,tick:120,frames:800,
    save:'forbidden',url:'https://forbidden',tier:'user@forbidden'};
  log.frame(120,'https://forbidden',NaN,Infinity);
  log.sample(source);
  source.mode='forbidden';
  log.frame(320,'landing',-1,-1);
  const r=log.report(), first=r.samples[0];
  assert.doesNotMatch(JSON.stringify(r),/forbidden/);
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
  assert.equal(first.mode,'balanced');
  assert.equal(first.body,'moon_1');
  assert.equal(first.adaptive,true);
  assert.equal(first.heapBytes,null);
  assert.equal(first.tick,120);
  assert.equal(first.frames,1);
  assert.equal(first.saveMs,0);
  assert.equal(r.transitionMs,0);
  assert.equal(r.saveMs,0);
  first.mode='tampered';
  r.recentStalls[0].frameMs=400;
  assert.equal(log.report().samples[0].mode,'balanced');
  assert.equal(log.report().recentStalls[0].frameMs,200);
  log.reset();
  assert.deepEqual(log.report(),clean);
  assert.equal(log.due,false);
  log.frame(5000000,'space');
  assert.equal(log.due,true);
  assert.equal(log.report().activeMs,0);
});

test('Invalid and repeated timestamps cannot poison future measurements',()=>{
  const log=createPerfLog();
  for(const now of [NaN,-2,0,0,50,Infinity,20,100]) log.frame(now,'space');
  const r=log.report();
  assert.equal(r.frames,3);
  assert.equal(r.activeMs,100);
  assert.equal(r.fps,20);
  assert.equal(r.p95Ms,50);
});

test('device review correctly weights the selected complete windows and rejects gaps or save files',()=>{
  const log=createPerfLog();
  for(let i=0;i<=250;i++){
    const t=i<=150?i*1000/30:5000+(i-150)*50;
    log.frame(t,'space');
    if(log.due)log.sample({mode:'balanced',cap:30,scale:1,heapBytes:null});
  }
  const file={format:'astra-performance',schema:1,...log.report()};
  const a=review(file);
  assert.equal(a.fps,25);
  assert.equal(a.p95Within40,false);
  assert.equal(a.heapBytes,null);
  assert.equal(review(file,0,5000).p95Within40,true);
  assert.equal(review(file,4000,10000).fps,20);
  assert.throws(()=>review(file,4100,6100),/完整/);
  assert.throws(()=>review({format:'astra-save',schema:1}),/续航与性能/);
  assert.throws(()=>review(file,0,10001),/时长/);
  file.samples[2].atMs--;
  assert.throws(()=>review(file),/采样/);
});
