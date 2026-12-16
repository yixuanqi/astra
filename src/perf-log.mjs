// Only call frame() on actual gameplay draws. Intervals use the full browser
// timestamp delta, never the capped step used to advance the simulation.
const period = 5000, sampleLimit = 900, stallLimit = 64;
const fields = ['width','height','dpr','scale','mode','quality','tier','adaptive','target','cap',
  'calls','triangles','programs','geometries','textures','materials','audioNodes','usedHeapBytes',
  'heapBytes','tick','stepHz','body'];
const label = /^[a-zA-Z0-9_-]{0,40}$/;
const round = n=>Math.round(n*1000)/1000;

// Fixed-size histograms. 0.1 ms buckets through 512 ms, then logarithmic
// (relative error under 0.3%) so even a multi-second hitch keeps its weight.
const cutoff = 512, edge = cutoff*10, perOctave = 128;
function bucket(ms) {
  return ms<=cutoff ? Math.round(ms*10) : edge+Math.round(perOctave*Math.log2(ms/cutoff));
}
function percentile(window,p) {
  let rank = Math.ceil(window.intervals*p);
  if (!rank) return 0;
  for (let i=0;i<window.hist.length;i++) {
    rank-=window.hist[i];
    if (rank<=0) return round(i<=edge ? i/10 : cutoff*2**((i-edge)/perOctave));
  }
}

function clear(window) {
  window.hist.fill(0);
  window.activeMs=window.frames=window.intervals=window.over40=window.worstMs=window.stalls=window.stallMs=0;
  window.saveMs=window.maxSaveMs=window.transitionMs=window.maxTransitionMs=window.sceneChanges=0;
  return window;
}
function counters() {
  return clear({hist:new Uint32Array(edge+32*perOctave+1)});
}
function add(window,dt,index,changed,saveMs,transitionMs) {
  window.frames++;
  window.saveMs+=saveMs;
  window.maxSaveMs=Math.max(window.maxSaveMs,saveMs);
  window.transitionMs+=transitionMs;
  window.maxTransitionMs=Math.max(window.maxTransitionMs,transitionMs);
  if (changed) window.sceneChanges++;
  if (!dt) return;
  window.hist[index]++;
  window.intervals++;
  // Exact counts can be combined across windows without averaging P95.
  if (dt>40) window.over40++;
  window.activeMs+=dt;
  window.worstMs=Math.max(window.worstMs,dt);
  if (dt>100) {
    window.stalls++;
    window.stallMs+=dt;
  }
}
function summary(w) {
  return {
    activeMs:round(w.activeMs), frames:w.frames, intervals:w.intervals,
    fps:w.activeMs ? round(1000*w.intervals/w.activeMs) : 0,
    p50Ms:percentile(w,.5), p95Ms:percentile(w,.95), worstMs:round(w.worstMs),
    over40:w.over40, stalls:w.stalls, stallMs:round(w.stallMs), sceneChanges:w.sceneChanges,
    saveMs:round(w.saveMs), maxSaveMs:round(w.maxSaveMs),
    transitionMs:round(w.transitionMs), maxTransitionMs:round(w.maxTransitionMs)
  };
}
function ordered(rows,count,limit) {
  const result=[];
  for(let i=Math.max(0,count-limit);i<count;i++) result.push({...rows[i%limit]});
  return result;
}

export function createPerfLog() {
  const total=counters(), segment=counters(), samples=[];
  const stalls=Array.from({length:stallLimit},()=>({}));
  let last=null, scene='', lastSave=0, lastTransition=0, count=0;

  function frame(now,nextScene,saveMs=0,transitionMs=0) {
    if (!Number.isFinite(now) || now<0 || (last!==null && now<=last)) return;
    if (typeof nextScene!=='string' || !label.test(nextScene)) nextScene='unknown';
    if (!Number.isFinite(saveMs) || saveMs<0) saveMs=0;
    if (!Number.isFinite(transitionMs) || transitionMs<0) transitionMs=0;
    const dt=last===null ? 0 : now-last;
    const index=Math.min(total.hist.length-1,bucket(dt));
    const changed=last!==null && scene!==nextScene;
    add(total,dt,index,changed,saveMs,transitionMs);
    add(segment,dt,index,changed,saveMs,transitionMs);
    if (dt>100) {
      // A long interval ends at this callback. The previous draw's CPU
      // costs may help explain it, but are not proof of a cause.
      const row=stalls[(total.stalls-1)%stallLimit];
      row.atMs=round(total.activeMs);
      row.frameMs=round(dt);
      row.scene=nextScene;
      row.previousScene=scene;
      row.previousSaveMs=round(lastSave);
      row.previousTransitionMs=round(lastTransition);
    }
    last=now;
    scene=nextScene;
    lastSave=saveMs;
    lastTransition=transitionMs;
  }
  function due() {
    return segment.frames>0 && (!count || segment.activeMs>=period);
  }
  function snapshot() {
    return {atMs:round(total.activeMs),scene,...summary(segment)};
  }
  function sample(stats={}) {
    if (!due()) return;
    const row=snapshot();
    // Never retain the caller's objects, journal or browser identifiers.
    for (const key of fields) {
      const v=stats?.[key];
      if (Number.isFinite(v) || typeof v==='boolean' || v===null ||
          (typeof v==='string' && label.test(v))) row[key]=v;
    }
    samples[count%sampleLimit]=row;
    count++;
    clear(segment);
  }
  function report() {
    return {
      ...summary(total), samplePeriodMs:period, sampleCount:count,
      samples:ordered(samples,count,sampleLimit), partial:segment.frames ? snapshot() : null,
      recentStalls:ordered(stalls,total.stalls,stallLimit)
    };
  }
  function pause() {
    last=null;
  }
  function reset() {
    pause();
    scene='';
    count=samples.length=lastSave=lastTransition=0;
    clear(total);
    clear(segment);
  }
  return {frame,pause,reset,get due(){return due();},sample,report};
}
