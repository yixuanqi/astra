// Run on idle hardware after npm run build. No virtual time, forced GC, metrics
// HUD or pose injection. Real browser clock; mobile viewport and touch only.
// node tests/sustained.mjs smoke|30|60 [balanced|eco|smooth|auto|native]
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {cpus,release} from 'node:os';
import {launchBrowser} from './launch.mjs';
import {point} from './itineraries.mjs';
import {startServer} from '../tools/serve.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {aggregate} from '../tools/perf-review.mjs';
import {version} from '../src/version.mjs';

const [duration='smoke',pace]=process.argv.slice(2), smoke=duration==='smoke';
assert.ok(['30','60','smoke'].includes(duration),'expected smoke, 30 or 60');
assert.ok(!pace || ['balanced','eco','smooth','auto','native'].includes(pace),'unexpected pace');
const mode=pace||'balanced', hz=flightConfig.stepHz;
const out='reports/browser/sustained-'+Date.now();
mkdirSync(out,{recursive:true});
const report={version,mode,duration,requestedMs:smoke?null:Number(duration)*60000,passed:false,
  started:new Date().toISOString(),cpu:cpus()[0]?.model,os:process.platform+' '+release(),node:process.version,
  environment:'Desktop hardware. Chromium touch emulation and real clock. Natural GC. No temperature or power measurement.',
  viewport:{width:844,height:390},dpr:2,rounds:[],exports:[],errors:[]};
const save=()=>writeFileSync(out+'/report.json',JSON.stringify(report,null,2));
const {server,url}=await startServer();
let browser,page,navigationStart,start;
const q=selector=>page.locator(selector);
const key=k=>page.keyboard.press(k);
const tap=selector=>q(selector).tap();
const hud=()=>q('#hud').evaluate(h=>({...h.dataset}));
const waitTick=t=>page.waitForFunction(end=>+document.querySelector('#hud').dataset.tick>=end,t,
  {polling:200,timeout:95_000});
async function hold(k,work){
  await page.keyboard.down(k);
  try{await work()}finally{await page.keyboard.up(k)}
}

async function exportReport(label){
  await key('Escape');
  if(!await q('#energy').evaluate(e=>e.open))await tap('#energy summary');
  const [file]=await Promise.all([page.waitForEvent('download'),tap('#exportPerf')]);
  const path=out+'/'+label+'.json';
  await file.saveAs(path);
  await q('#energy').evaluate(e=>e.scrollIntoView({block:'start'}));
  await page.screenshot({path:out+'/'+label+'.png',scale:'css'});
  const data=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(data.format,'astra-performance');
  assert.equal(data.version,version);
  const {samples,recentStalls,...summary}=data;
  const record={label,wallMs:performance.now()-start,pageMs:performance.now()-navigationStart,
    activeMs:data.activeMs,fps:data.fps,
    p95Ms:data.p95Ms,stalls:data.stalls,samples:samples.length};
  report.exports.push(record);
  console.log(record);
  save();
  assert.ok(data.frames>0&&data.intervals>0&&data.activeMs>0&&samples.length>=2);
  assert.ok(Math.abs(data.fps-1000*data.intervals/data.activeMs)<.1,'incorrect draw count');
  assert.equal(samples.at(-1).mode,mode);
  await tap('#resume');
  return {samples,summary};
}

// Reuse the performance test's real controls and braking distance. After the
// first mark the pin survives returning to spawn, avoiding pauses every lap.
async function disk(row){
  if((await hud()).pin==='hole')await key('b');
  else await point(page,'hole');
  await page.waitForTimeout(2100);
  await hold('Shift',()=>page.waitForFunction(()=>{
    const d=document.querySelector('#hud').dataset;
    return d.pin==='hole'&&d.range!==''&&+d.range<92;
  }));
  await hold('x',()=>page.waitForFunction(()=>+document.querySelector('#speed').textContent<.01));
  row.distance=5+Number((await hud()).range);
  assert.ok(row.distance>35&&row.distance<70,'missed disk '+row.distance);
}
async function surface(row){
  await key('o');
  await tap('#destinations [data-id="'+row.route+'"]');
  await tap('#modeExplore');
  await tap('#landStart');
  await page.waitForFunction(id=>document.querySelector('#hud').dataset.landed===id,row.route,{timeout:60_000});
  await key('j');
  await tap('#deployRover');
  await page.waitForFunction(()=>document.querySelector('#hud').dataset.roverPhase==='drive');
  await hold('w',()=>page.waitForTimeout(smoke?1500:9000));
  await hold('x',()=>page.waitForTimeout(1200));
  row.roverDistance=Number((await hud()).roverDistance);
  assert.ok(row.roverDistance>0,'rover did not move');
  await hold('f',()=>page.waitForTimeout(2400));
  await tap('#roverDock');
  await page.waitForFunction(()=>!document.querySelector('#hud').dataset.rover);
  row.focus=await page.evaluate(()=>document.activeElement.id);
  assert.notEqual(row.focus,'roverDock','hidden rover button retained keyboard focus');
  // Alternate an immediate keyboard handoff with a genuine touch launch.
  if(report.rounds.filter(r=>r.route===row.route).length%2){
    row.launch='Space';
    await hold('Space',()=>page.waitForTimeout(1600));
  }else{
    row.launch='touch';
    const session=await page.context().newCDPSession(page);
    const {x,y}=await q('#liftOff').evaluate(el=>{
      const r=el.getBoundingClientRect();
      const x=r.left+r.width/2,y=r.top+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('lift off button obscured');
      return {x,y};
    });
    try {
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
      await page.waitForTimeout(1600);
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }finally{await session.detach()}
  }
  assert.equal((await hud()).landed,'','liftoff failed');
}
async function lap(stage,route){
  const row={stage,route};
  report.rounds.push(row);
  await key('r');
  await page.waitForTimeout(250);
  const spawn=await hud();
  row.start=+spawn.tick;
  assert.ok(Math.hypot(spawn.x,spawn.y,spawn.z)<1,'spawn was not restored');
  if(route==='blue'||route==='drift')await surface(row);
  else {
    if(route==='disk')await disk(row);
    row.coast=+(await hud()).tick;
    await waitTick(row.coast+hz*(smoke?6:60));
  }
  const end=await hud();
  row.end=+end.tick;
  row.simSeconds=(row.end-row.start)/hz;
  row.wallSeconds=(performance.now()-start)/1000;
  if(route==='disk'){
    row.finalDistance=5+Number(end.range);
    assert.ok(end.pin==='hole'&&row.finalDistance>5&&row.finalDistance<70,'lost disk target');
  }
  assert.equal(end.recoveries,spawn.recoveries,'unplanned recovery during '+route);
  assert.deepEqual(report.errors,[]);
  console.log(out,report.rounds.length,route,row.end,Math.floor(row.wallSeconds)+'s');
  save();
  return row.end;
}

function evaluate({summary,samples}){
  report.summary=summary;
  const caps={native:[0],balanced:[30],auto:[24,30],eco:[24],smooth:[60]};
  for(const [i,s] of samples.entries()){
    assert.equal(s.mode,mode);
    assert.ok(Number.isInteger(s.over40)&&s.stalls<=s.over40&&s.over40<=s.intervals,'invalid slow-frame count');
    assert.ok(caps[mode].includes(s.cap)&&s.adaptive,'unexpected frame cap or adaptive quality');
    assert.ok(s.width>0&&s.height>0&&s.scale>0&&s.scale<=1&&s.quality==='low','invalid mobile quality');
    if(i)assert.ok(s.tick>samples[i-1].tick&&s.atMs>samples[i-1].atMs,'non-monotonic timeline');
    for(const k of ['tick','programs','geometries','textures','calls'])assert.ok(Number.isInteger(s[k])&&s[k]>=0,k);
  }
  assert.ok(samples.some(s=>s.calls>0&&s.geometries>0&&s.textures>0&&s.programs>0),'missing renderer counters');
  report.quality={
    minScale:Math.min(...samples.map(s=>s.scale)),
    maxScale:Math.max(...samples.map(s=>s.scale)),
    buffers:[...new Set(samples.map(s=>s.width+'x'+s.height))],
    caps:[...new Set(samples.map(s=>s.cap))]
  };
  assert.ok(samples.some(s=>s.scene==='disk' && s.body==='hole'),'near disk not tracked');
  if(duration!=='30') assert.ok(samples.some(s=>['rover','submerged'].includes(s.scene)),'missing rover workload');
  if(smoke)return;
  const {requestedMs}=report;
  assert.ok(report.exports.at(-1).wallMs>=requestedMs&&summary.activeMs>=requestedMs,'insufficient active time');
  assert.ok(samples[0].atMs<5000&&samples.at(-1).atMs>=requestedMs-5100,'incomplete timeline');
  // Only full windows between two navigation events count as steady flight.
  // Use actual simulation ticks to align laps, including when time was dropped.
  const laps=report.rounds.filter(r=>r.coast).map(r=>samples.filter((s,i)=>i>0&&
    samples[i-1].tick>=r.coast&&s.tick<=r.end));
  assert.ok(laps.length>=8&&laps.every(rows=>rows.length>=9),'missing steady windows');
  const stable=laps.flat();
  const first=aggregate(laps.slice(0,3).flat()),last=aggregate(laps.slice(-3).flat());
  report.steady={...aggregate(stable),first,last,decay:1-last.fps/first.fps};
  report.stages=[];
  // Compare within each repeated route after its initial warm-up, so that
  // cached surface models never get mistaken for leaks in deep space.
  report.trends=[];
  for(const stage of new Set(report.rounds.map(r=>r.stage))){
    const rounds=report.rounds.filter(r=>r.stage===stage);
    const segment=samples.filter((s,i)=>i>0&&samples[i-1].tick>=rounds[0].start&&s.tick<=rounds.at(-1).end);
    report.stages.push({stage,route:rounds[0].route,laps:rounds.length,...aggregate(segment)});
    const rows=rounds.slice(1);
    const windows=rows.map(r=>samples.filter((s,i)=>i>0&&samples[i-1].tick>=r.start&&s.tick<=r.end));
    const baseline=windows.slice(0,3).flat(),recent=windows.slice(-3).flat();
    assert.ok(windows.length>=6&&baseline.length&&recent.length,'short stage '+stage);
    const trend={stage,route:rows[0].route};
    for(const k of ['geometries','programs','textures','audioNodes','heapBytes']){
      if(k==='heapBytes'&&windows.flat().some(s=>!Number.isFinite(s[k])))continue;
      const floor=points=>Math.min(...points.map(s=>s[k]));
      trend[k]=[floor(baseline),floor(recent)];
    }
    report.trends.push(trend);
  }
  save();
  const {steady}=report;
  assert.ok(steady.decay<=.10,'first/last flight degradation '+steady.decay);
  assert.ok(steady.perMinute<=1,'more than one >100 ms stall per minute of steady flight');
  if(mode==='balanced'){
    assert.ok(steady.fps>=29&&steady.fps<=30.5,'balanced frame pacing '+steady.fps);
    assert.ok(steady.p95Within40,'steady flight P95 exceeds 40 ms');
    assert.ok(summary.p95Ms<=40&&20*summary.over40<=summary.intervals,'balanced P95 '+summary.p95Ms);
  }
  for(const trend of report.trends){
    for(const k of ['geometries','programs','textures','audioNodes']){
      assert.ok(trend[k][1]<=trend[k][0],trend.route+' resource growth '+k+' '+trend[k]);
    }
    if(trend.heapBytes)assert.ok(trend.heapBytes[1]-trend.heapBytes[0]<8*1024*1024,trend.route+' heap floor rose >=8 MiB');
  }
}

try{
  browser=await launchBrowser({hardware:true});
  report.browser=browser.version();
  page=await browser.newPage({viewport:report.viewport,isMobile:true,hasTouch:true,deviceScaleFactor:report.dpr});
  page.on('pageerror',e=>report.errors.push(e.stack||e.message));
  page.on('crash',()=>report.errors.push('page crash'));
  page.on('console',m=>{
    if(m.type()==='error'||/GL_INVALID_|shader error|context lost/i.test(m.text()))report.errors.push(m.text());
  });
  page.on('response',r=>{if(r.status()>=400)report.errors.push(r.url()+' '+r.status())});
  page.on('requestfailed',r=>report.errors.push(r.failure().errorText+' '+r.url()));
  navigationStart=performance.now();
  await page.goto(url+'astra/?start=flight'+(pace?'&pace='+pace:''));
  await page.waitForFunction(()=>+document.querySelector('#hud').dataset.tick>0);
  report.graphics=await page.evaluate(()=>{
    const gl=document.querySelector('#space').getContext('webgl2');
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    return {gpu:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),
      coarse:matchMedia('(pointer:coarse)').matches,err:gl.getError()};
  });
  console.log(out,report.graphics);
  assert.ok(report.graphics.coarse&&report.graphics.err===0);
  assert.doesNotMatch(report.graphics.gpu,/swiftshader|llvmpipe|softpipe|software|basic render driver|\bwarp\b/i);
  assert.match(report.graphics.gpu,/nvidia|geforce|radeon|\bamd\b|intel|apple|adreno|mali|qualcomm/i);
  start=performance.now();
  report.startupMs=start-navigationStart;
  const routes=smoke?['space','disk','blue']:duration==='30'?['disk']:['space','disk','blue','disk','drift','space'];
  const blockSeconds=duration==='30'?1800:600;
  for(const [stage,route] of routes.entries()){
    const begin=+(await hud()).tick;
    let end;
    do{
      end=await lap(stage,route);
    }while(!smoke&&end-begin<hz*blockSeconds);
    if(duration==='60'&&stage===2){
      const {summary}=await exportReport('30min');
      assert.ok(summary.activeMs>=1800000,'short midpoint');
    }
  }
  evaluate(await exportReport('final'));
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS',duration,mode,out,report.steady||'smoke only');
}catch(error){
  report.failure=error.stack;
  save();
  if(page&&!page.isClosed()){
    await page.screenshot({path:out+'/failure.png',timeout:5000}).catch(()=>{});
    if(start&&!report.exports.some(r=>r.label==='final')&&await q('#panel').isHidden().catch(()=>false)){
      await exportReport('interrupted').catch(e=>report.errors.push(e.message));
    }
  }
  throw error;
}finally{
  save();
  await browser?.close();
  server.close();
}
