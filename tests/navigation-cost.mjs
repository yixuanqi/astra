// Run separately on an idle machine. Optional comparison against a sibling
// checkout: node tests/navigation-cost.mjs --baseline ../astra-072
// Real Chromium main thread, unmodified ESM, one operation or planner slice per task.
// Times cover simulation calls, not WebGL, presentation or Playwright transport.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {cpus,release} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {launchBrowser} from './launch.mjs';

const {values:{baseline,quick}}=parseArgs({options:{baseline:{type:'string'},quick:{type:'boolean',default:false}}});
const current=fileURLToPath(new URL('../',import.meta.url));
const versions=baseline?{baseline:resolve(baseline),current}:{current};
const rounds=quick?1:3;
const samples=quick?{frame:30,trajectory:10,arc:5}:{frame:180,trajectory:60,arc:30};
const keyMetrics=['ordinaryFrame','orbit8s'];
const report={passed:false,os:process.platform+' '+release(),node:process.version,cpu:cpus()[0]?.model,
  unit:'ms',rounds,samples,quick,
  scope:'Fresh documents per scenario. First invocation then excluded warm-up then measured calls. Async durations include yield waits. Blocking time covers each synchronous slice. No DOM or WebGL rendering.',
  runs:[],versions:{},summary:{}};
const out=join(current,'reports/browser');
mkdirSync(out,{recursive:true});
const filename=join(out,'navigation-cost'+(quick?'-quick':'')+'.json');

// Each page gets its own module registry. No server, dependencies or output
// folders are required in the baseline checkout, and no requests leave Chrome.
async function run(browser,label,workload,round){
  const root=versions[label];
  const page=await browser.newPage();
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='http://localhost')return route.abort();
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>ASTRA</title>',
        headers:{'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'}});
      if(!/^\/src\/[a-z0-9-]+\.mjs$/.test(url.pathname))return route.abort();
      return route.fulfill({contentType:'text/javascript',path:join(root,url.pathname)});
    });
    await page.goto('http://localhost/');
    const result=await page.evaluate(bench,{samples,workload});
    assert.equal(result.stepHz,120);
    report.runs.push({label,workload,round,...result});
  }finally{await page.close()}
}

async function bench({samples,workload}){
  const {createFlightSession}=await import('/src/flight.mjs');
  const {bodies}=await import('/src/catalog.mjs');
  const {flightConfig}=await import('/src/tuning.mjs');
  const check=(ok,msg)=>{if(!ok)throw new Error(msg)};
  check(crossOriginIsolated,'high precision main-thread timing requires cross-origin isolation');
  check(PerformanceObserver.supportedEntryTypes.includes('longtask'),'longtask entries unavailable');
  const launch=options=>createFlightSession({...flightConfig,bodies,...options});
  const channel=new MessageChannel();
  const nextTask=()=>new Promise(resolve=>{
    channel.port1.onmessage=()=>resolve();
    channel.port2.postMessage(null);
  });
  const timings={},longTasks=[],spans=[];
  const collect=entries=>{for(const e of entries)longTasks.push({start:e.startTime,duration:e.duration})};
  const observer=new PerformanceObserver(list=>collect(list.getEntries()));
  observer.observe({type:'longtask'});
  function series(name,n,split=false){
    const warmupCount=Math.min(n,10);
    const stats=timings[name]={first:null,warm:[],warmupCount,maxBlockingMs:0};
    if(split)stats.slices=[];
    return async function track(i,act){
      const phase=i>=0?'warm':stats.first==null?'first':'warmup';
      const slices=[];
      let resumed;
      function closeSlice(end){
        const elapsed=end-resumed;
        spans.push({name,phase,start:resumed,end});
        stats.maxBlockingMs=Math.max(stats.maxBlockingMs,elapsed);
        if(split)slices.push(elapsed);
      }
      // Match the panel's default yield policy. Waiting for the scheduler is
      // part of user-visible time but cannot be counted as main-thread work.
      async function yieldTask(){
        closeSlice(performance.now());
        await (globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0)));
        resumed=performance.now();
      }
      await nextTask();
      const start=resumed=performance.now();
      const value=split?await act(yieldTask):act();
      const end=performance.now();
      closeSlice(end);
      if(phase==='first')stats.first=end-start;
      if(i>=0)stats.warm.push(end-start);
      if(split)stats.slices.push({phase,elapsed:end-start,parts:slices});
      return value;
    };
  }
  const measure=async(name,n,act,verify)=>{
    const track=series(name,n);
    for(let i=-timings[name].warmupCount-1;i<n;i++)verify(await track(i,act));
  };
  if(workload==='common'){
    const sim=launch(),state=sim.snapshot();
    let tick=state.tick;
    await measure('ordinaryFrame',samples.frame,()=>{
      sim.advance(1/60);
      return sim.snapshot(state);
    },s=>check(s.tick===(tick+=2)&&!s.recoveries,'ordinary flight interrupted'));
    const blue=bodies.find(b=>b.id==='blue'),r=11,buffer=new Float64Array(129*3);
    const orbit=launch({position:blue.position.map((x,i)=>i?x:x+r),velocity:[0,0,-Math.sqrt(blue.mu/r)]});
    await measure('orbit8s',samples.trajectory,()=>orbit.trajectory(buffer,8),
      count=>check(count===129&&buffer.every(Number.isFinite),'truncated orbit'));
    check(orbit.snapshot().tick===0,'forecast advanced flight');
  }else{
    const goal=bodies.find(b=>b.id==='ochre').position;
    const options={flybyEnabled:true};
    const split=workload.endsWith('Async');
    const scene=split?workload.slice(0,-5):workload;
    if(scene==='far')options.position=[0,0,2590];
    const name=scene+'DualArc'+(split?'Async':'');
    const plan=series(name,samples.arc,split);
    const burn=split&&series(scene+'FirstBurn',samples.arc);
    for(let i=-timings[name].warmupCount-1;i<samples.arc;i++){
      const sim=launch(options);
      const original=JSON.stringify(sim.snapshot());
      const result=await plan(i,yieldTask=>split
        ?sim.flybyOptionsAsync(goal,{cancelled:()=>false,yieldTask})
        :sim.flybyOptions(goal));
      check(result?.arcs.length===2&&result.arcs.every(a=>a.height>=1&&a.height<=8&&a.turn>=8),result?.reason||'missing arcs');
      check(JSON.stringify(sim.snapshot())===original,'N2 preview changed the ship');
      if(!split)continue;
      const input={mode:'guided',burn:true,maneuver:result.arcs[0].maneuver};
      const s=await burn(i,()=>{
        sim.advance(1/60,()=>input);
        return sim.snapshot();
      });
      check(s.flybyExpected&&s.piloting,'ignition failed to recompute');
    }
  }
  await nextTask();
  collect(observer.takeRecords());observer.disconnect();
  channel.port1.close();channel.port2.close();
  // Long Task timestamps are rounded to whole milliseconds. Match by largest
  // overlap rather than letting a neighbouring short sample claim the task.
  for(const t of longTasks){
    let overlap=0;
    for(const s of spans){
      const shared=Math.min(s.end,t.start+t.duration)-Math.max(s.start,t.start);
      if(shared>overlap){overlap=shared;t.name=s.name;t.phase=s.phase}
    }
  }
  return {stepHz:flightConfig.stepHz,bodyCount:bodies.length,timings,longTasks};
}

function summary(label,name){
  const runs=report.runs.filter(r=>r.label===label&&r.timings[name]);
  const ms=x=>Number(x.toFixed(4));
  const first=runs.map(r=>ms(r.timings[name].first));
  const warm=runs.flatMap(r=>r.timings[name].warm).sort((a,b)=>a-b);
  const tasks=runs.flatMap(r=>r.longTasks.filter(t=>t.name===name));
  const p=(list,f)=>ms(list[Math.ceil(list.length*f)-1]);
  const summary={first,hotCount:warm.length,hotMedian:p(warm,.5),hotP95:p(warm,.95),hotMax:p(warm,1),
    maxBlockingMs:ms(Math.max(...runs.map(r=>r.timings[name].maxBlockingMs))),
    over50msHot:warm.filter(t=>t>=50).length,longTasks:tasks.length,longestTaskMs:Math.max(0,...tasks.map(t=>t.duration))};
  if(runs[0].timings[name].slices){
    const all=runs.flatMap(r=>r.timings[name].slices);
    const hot=all.filter(s=>s.phase==='warm');
    const parts=hot.flatMap(s=>s.parts).sort((a,b)=>a-b);
    const peaks=hot.map(s=>Math.max(...s.parts)).sort((a,b)=>a-b);
    summary.firstMaxSlice=all.filter(s=>s.phase==='first').map(s=>ms(Math.max(...s.parts)));
    summary.hotSliceP95=p(parts,.95);
    summary.hotSliceMax=p(parts,1);
    summary.hotPeakSliceP95=p(peaks,.95);
    summary.hotSlicesOver50ms=parts.filter(t=>t>=50).length;
    summary.yields=all.reduce((n,s)=>n+s.parts.length-1,0);
  }
  return summary;
}

let browser;
try{
  for(const [label,path] of Object.entries(versions)){
    const pkg=JSON.parse(readFileSync(join(path,'package.json'),'utf8'));
    assert.equal(pkg.name,'astra-stellar-roaming');
    report.versions[label]=pkg.version;
  }
  browser=await launchBrowser();
  report.browser=browser.version();
  for(let round=1;round<=rounds;round++){
    const order=Object.keys(versions);
    if(round%2===0)order.reverse();
    for(const label of order)await run(browser,label,'common',round);
    const scenarios=['spawn','spawnAsync','far','farAsync'];
    if(round%2===0)scenarios.reverse();
    for(const workload of scenarios)await run(browser,'current',workload,round);
  }
  for(const label of Object.keys(versions)){
    const names=new Set(report.runs.filter(r=>r.label===label).flatMap(r=>Object.keys(r.timings)));
    report.summary[label]=Object.fromEntries([...names].map(n=>[n,summary(label,n)]));
  }
  if(baseline){
    report.p95DeltaMs=Object.fromEntries(keyMetrics.map(k=>[k,
      +(report.summary.current[k].hotP95-report.summary.baseline[k].hotP95).toFixed(4)]));
  }
  console.log(JSON.stringify({versions:report.versions,summary:report.summary,p95DeltaMs:report.p95DeltaMs},null,2));
  report.passed=true;
  console.log('PASS measurements and invariants (no latency gate)',filename);
} catch(e){
  report.error=e.stack;
  throw e;
} finally{
  writeFileSync(filename,JSON.stringify(report,null,2)+'\n');
  await browser?.close();
}
