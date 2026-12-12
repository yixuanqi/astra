// Read-only design experiment. Run from a v0.3.0 checkout. No browser,
// dependencies, startup references, storage writes or game data mutations.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {bodies} from '../../src/catalog.mjs';
import {createFlightSession} from '../../src/flight.mjs';
import {flightConfig as cfg} from '../../src/tuning.mjs';
import {createOrbitComputer, orbitLimits} from '../../src/orbit.mjs';

const read = name => readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n');
const layout=JSON.parse(read('layout.json'));
const hash=createHash('sha256');
for(const f of ['catalog','tuning','flight','orbit']) hash.update(read('../../src/'+f+'.mjs'));
const hz=cfg.stepHz;
const fmt=n=>Number(n.toFixed(4));
const norm=p=>Math.hypot(...p);
const sub=(a,b)=>a.map((x,j)=>x-b[j]);
const dist=(a,b)=>norm(sub(a,b));
const plus=(a,b)=>a.map((x,j)=>x+b[j]);
const index=bs=>Object.fromEntries(bs.map(b=>[b.id,b]));
const base=index(bodies);
const ids=layout.groups.flatMap(g=>g.members);
assert.deepEqual([...ids].sort(),Object.keys(base).sort());
const trial=structuredClone(bodies), dest=index(trial);
for(const {anchor,position,members} of layout.groups) {
  assert.ok(members.includes(anchor) && position.length===3 && position.every(Number.isFinite));
  const delta=sub(position,base[anchor].position);
  for(const id of members){
    dest[id].position=plus(base[id].position,delta);
    if(layout.scanRangeOverrides[id]!=null)dest[id].scanRange=layout.scanRangeOverrides[id];
    assert.deepEqual(sub(dest[id].position,position),sub(base[id].position,base[anchor].position));
  }
}
const launch=bs=>createFlightSession({...cfg,bodies:bs});
function run(bs,b,cruise=true){
  const aim=sub(b.position,cfg.position);
  const command={mode:'guided',throttle:1,aim,cruise};
  function start(){
    const ship=launch(bs);
    ship.advance(1.3,()=>({mode:'guided',aim}));
    return ship;
  }
  const sim=start(), s=sim.snapshot(), push=()=>command;
  let stop=null, closest=Infinity, at=null, inRange=null;
  for(let k=1;k<=hz*90;k++){
    sim.advance(1/hz,push);sim.snapshot(s);
    if(s.recoveries || s.landed){stop=k;break;}
    const distance=dist(s.position,b.position);
    if (distance<closest){closest=distance;at=k;}
    if (inRange===null && distance<=b.scanRange) inRange=k;
  }
  const firstInRange=inRange===null?null:fmt(inRange/hz);
  if(!stop)return {target:b.id,timeLimit:90,hitSeconds:null,firstInRange,
    closestGap:fmt(closest-b.radius),closestAtSeconds:fmt(at/hz)};
  // Identify the first hit from the last pre-impact position, not the reset pose.
  const last=start();
  last.advance((stop-1)/hz,push);
  const before=last.snapshot().position;
  const gap=obj=>dist(before,obj.position)-obj.radius;
  const near=bs.filter(o=>o.radius>0).sort((a,b)=>gap(a)-gap(b))[0];
  assert.ok(gap(near)<cfg.cruiseSpeed/hz+orbitLimits.contact+1e-3);
  const result={target:b.id,firstInRange,nearestAtContact:near.id,hitTickAfterAim:stop,hitSeconds:fmt(stop/hz)};
  if(b.id==='blue' || b.id==='hole'){
    const clean=k=>{
      const ship=start();
      ship.advance(k/hz,push);
      ship.advance(4,()=>({mode:'guided',brake:true}));
      const state=ship.snapshot();
      return !state.landed && !state.recoveries && norm(state.velocity)<.01;
    };
    let lo=0,hi=stop;
    while(hi-lo>1){const mid=(lo+hi)>>1;if(clean(mid))lo=mid;else hi=mid;}
    assert.ok(clean(lo) && !clean(hi));
    result.lastCleanBrakeSeconds=fmt(lo/hz);
  }
  return result;
}
function orbit(bs,id){
  const sim=launch(bs), computer=createOrbitComputer(bs), s=sim.snapshot(), o={};
  const maneuver={kind:'orbit',id,height:4,direction:1};
  const input={mode:'guided',maneuver,burn:true};
  for(let k=1;k<=hz*95;k++){
    sim.advance(1/hz,()=>input);sim.snapshot(s);computer.read(s,maneuver,o);
    if(s.recoveries || o.blocked)return {id,failed:s.recoveries?'reset':o.blocked};
    if(o.stable)return {id,firstStableSeconds:fmt(k/hz)};
  }
  return {id,failed:'timeout'};
}
function measure(bs){
  const {blue,hole}=index(bs), sim=launch(bs);
  sim.advance(.8,()=>({mode:'guided',scan:true}));
  const targets=bs.filter(b=>b.radius>0);
  return {
    positions:Object.fromEntries(bs.map(b=>[b.id,b.position])),
    initialScan:sim.snapshot().discoveries,
    gapBlueHole:fmt(dist(blue.position,hole.position)-blue.radius-hole.radius),
    straightShift:targets.map(b=>run(bs,b)), straightW:[blue,hole].map(b=>run(bs,b,false)),
    guidedOrbit:['blue','drift','rings'].map(id=>orbit(bs,id))
  };
}
// Feasibility only: the v0.3 engine uses the alternative positions. No
// implementation of the proposed environment or recovery is included here.
function orbitSweep(bs){
  const results=[],computer=createOrbitComputer(bs);
  for(const id of ['blue','drift','rings'])for(const direction of [-1,1])for(const height of [1,4,12]){
    const body=bs.find(b=>b.id===id),sim=launch(bs),s=sim.snapshot(),o={};
    const maneuver={kind:'orbit',id,height,direction};
    const input={mode:'guided',maneuver,burn:true},cmd=()=>input;
    const summary={id,direction,height,stableSeconds:null};
    results.push(summary);
    for(let k=1;k<=hz*95;k++){
      sim.advance(1/hz,cmd);sim.snapshot(s);computer.read(s,maneuver,o);
      if(s.recoveries || o.blocked || norm(s.engine)>orbitLimits.accel+1e-9){
        summary.problem=o.blocked || (s.recoveries?'reset':'thrust');
        break;
      }
      if(o.stable){summary.stableSeconds=fmt(k/hz);break;}
    }
    if(!summary.stableSeconds){summary.problem??='timeout';continue;}
    input.burn=false;
    const start=[...o.up], dot=(p,q)=>p.reduce((n,x,j)=>n+x*q[j],0);
    const period=2*Math.PI*Math.sqrt((body.radius+height)**3/body.mu);
    let angle=0,maxError=0;
    for(let i=0;i<Math.ceil(period*10)+3;i++){
      const previous=[...o.up];
      sim.advance(.1,cmd);sim.snapshot(s);computer.read(s,maneuver,o);
      maxError=Math.max(maxError,Math.abs(o.altitude-height));
      angle+=Math.acos(Math.max(-1,Math.min(1,dot(previous,o.up))));
      if(!o.stable || s.recoveries || s.landed || norm(s.engine)>0 || s.piloting){
        summary.problem='coast';break;
      }
    }
    const durationOK=summary.stableSeconds<=({blue:12,drift:40,rings:45})[id];
    const endDot=dot(start,o.up);
    Object.assign(summary,{maxHeightError:fmt(maxError),sweptRadians:fmt(angle),endDot:fmt(endDot),
      withinDraftBudget:!summary.problem && durationOK && angle>=2*Math.PI && endDot>.998 && maxError<.05});
  }
  return results;
}
function repeated(options){
  const s=createFlightSession(options);
  s.advance(.1);
  const {tick,recoveries}=s.snapshot();
  return {tick,recoveries};
}
const report={
  reference:layout.base,normalizedSourceSHA256:hash.digest('hex'),layout:layout.name,
  hz, cruise:cfg.cruiseSpeed, brake:cfg.brakeAccel,
  idealStop:fmt(cfg.cruiseSpeed**2/(2*cfg.brakeAccel)),
  current:measure(bodies),candidate:measure(trial),
  candidateOrbitSweep:orbitSweep(trial),
  repeatCapture:{
    core:repeated({bodies:[{id:'core',position:[0,0,-5],radius:1}],velocity:[0,0,-1200]}),
    shell:repeated({...cfg,bodies:[{id:'blue',position:[0,0,0],radius:10,mu:6}],position:[10.02,0,0],velocity:[-.65,0,0]})
  }
};
if(process.argv.includes('--check')){
  assert.deepEqual(report,JSON.parse(read('baseline.json')));
  console.log('PASS v0.3 reproduction only. Known failures in this baseline are not v0.4 acceptance criteria.');
}else console.log(JSON.stringify(report,null,2));
