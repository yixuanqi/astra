import {surfaceHeading,surfaceField} from './rover.mjs';
import {bayReading,bayReefs} from './echo-bay.mjs';
import {flightConfig} from './tuning.mjs';
import {flightGalaxy as galaxy,workshop} from './catalog.mjs';
import {reliefHeight} from './relief.mjs';

const radii=new Map(galaxy.map(b=>[b.id,b.radius]));
const hz=flightConfig.stepHz;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const arc=(a,b,r)=>Math.acos(Math.max(-1,Math.min(1,dot(a,b))))*r;

// Wind follows the same fine-scale ridges as the specimen survey. Work in
// body coordinates so that turning the camera never changes a measurement.
export function fieldReading(s,out={}) {
  if(s.id==='blue')return bayReading(s.normal,out);
  const {local,wide}=surfaceField(s.id,s.normal,out);
  const yaw=3.4*local+1.7*wide;
  out.depth=s.id==='drift'?s.thickness:out.thickness;
  out.speed=1.8+7*local+2*wide+(s.id==='ochre'&&out.zone===1?3.6:0);
  out.flow=surfaceHeading(s.normal,[Math.cos(yaw),.32,Math.sin(yaw)],out.flow);
  return out;
}

function drift(b,r){
  // Integrate a free float with the local current. A wind vane remains
  // anchored. Drift is magnified to make it readable in navigation units.
  const n=b.normal,d=b.speed*.008/(hz*r);
  const next=b.next;
  for(let i=0;i<3;i++)next[i]=n[i]+d*b.flow[i];
  const length=Math.hypot(...next);
  for(let i=0;i<3;i++)next[i]/=length;
  if(reliefHeight('blue',next)>0)return;
  if(b.distance<1.2 && bayReefs.some(reef=>dot(next,reef.normal)>Math.cos((reef.radius+.008)/r)))return;
  for(let i=0;i<3;i++)n[i]=next[i];
  bayReading(n,b);
}

// Devices only live for one sortie. The abstract research ledger receives
// independent copies of successful endpoints, never a mutable rover vector.
export function createSurfaceLab(research,tell=()=>{}) {
  const reading={};
  let news='',earned=0;
  function record(s,tech,a,value,distance,trace) {
    const water=s.id==='blue';
    const points=research.complete(tech,{id:s.id,tick:s.departureTick+s.tick,
      start:a.normal.slice(),normal:s.normal.slice(),from:a.value,to:value,distance,trace});
    const name=tech==='S1'?(water?'海床剖面':workshop.profile(s.id)==='diamond'?'晶层剖面':workshop.profile(s.id)==='gold'?'金属剖面':workshop.profile(s.id)==='kiln'?'岩层剖面':workshop.profile(s.id)==='shoal'?'碎砾剖面':s.id==='brine'?'盐壳剖面':s.id==='caldera'?'熔岩剖面':s.id==='ochre'?'岩层剖面':['amber','dune'].includes(s.id)?'砂层剖面':'冰层剖面'):(water?'洋流图':workshop.profile(s.id)==='rime'?'冰尘漂移图':workshop.get(s.id)?'近地漂尘图':'风向图');
    news+=(news?'、':'')+name;
    earned+=points;
  }
  function sound(s,depth) {
    s.echoPing={depth,water:s.id==='blue'};
    s.sonar.ping=s.tick;
  }
  function toggle(s,tech) {
    if(!s || s.phase!=='drive' || !research?.has(tech))return false;
    if(s.dive)return false;
    const water=s.id==='blue';
    if(water && !s.water){
      tell('驶入海面后可用回声测绘和浮标');
      return true;
    }
    const {depth,speed,flow}=fieldReading(s,reading);
    if(tech==='S1') {
      if(s.sonar){
        s.sonar=s.echoPing=null;
        tell('回声测绘已关闭');
      }else{
        s.sonar={trace:[{normal:s.normal.slice(),value:depth}],distance:s.distance,done:false};
        sound(s,depth);
        tell(water?'横穿陡坎，测出 9 m 落差':s.id==='ochre'?'沿断层测出 3 m 岩层厚差':
          workshop.profile(s.id)==='diamond'?'横跨晶脉，测出 3 m 晶层厚差':
          workshop.profile(s.id)==='gold'?'越过晶面，测出 3 m 金属层厚差':
          workshop.profile(s.id)==='kiln'?'越过坑缘，测出 3 m 岩层厚差':workshop.profile(s.id)==='shoal'?'穿过双丘，测出 3 m 碎砾厚差':
          s.id==='brine'?'驶过阶地，测出 3 m 盐壳厚差':s.id==='caldera'?'越过熔脉，测出 3 m 岩层厚差':
          ['amber','dune'].includes(s.id)?'横穿沙丘，测出 3 m 砂层厚差':'驶过冰层，测出 3 m 厚差');
      }
    }else if(tech==='V1'){
      if(s.beacon){
        s.beacon=null;
        tell('信标已收回');
      }else{
        const arc=.036/radii.get(s.id);
        const normal=s.normal.map((n,i)=>n*Math.cos(arc)+s.right[i]*Math.sin(arc));
        if(water && reliefHeight('blue',normal)>0) {
          tell('右侧是陆地，转向海面再投放');
          return true;
        }
        s.beacon={origin:s.normal.slice(),normal,speed,flow:flow.slice(),
          initial:speed,next:[],distance:reading.distance,at:s.distance,done:false};
        tell(water?'已投浮标，穿过流带对比流速':s.id==='ochre'?'已立风标，沿岩脊对比风速':
          workshop.get(s.id)?'已立尘标，沿坡对比尘粒漂移速度':
          s.id==='brine'?'已立风标，沿盐湖对比风速':s.id==='caldera'?'已立风标，驶上柱台对比风速':
          ['amber','dune'].includes(s.id)?'已立风标，越过沙丘对比风速':'已立风标，穿过雪脊对比风速');
      }
    }else return false;
    return true;
  }
  function step(s) {
    if(!s)return;
    if(s.phase!=='drive' || (s.id==='blue' && !s.water)) {
      if(s.sonar || s.beacon)s.sonar=s.beacon=s.echoPing=null;
      return;
    }
    // A restored ledger in another tab can remove the device mid-sortie.
    if(s.sonar&&!research.has('S1'))s.sonar=s.echoPing=null;
    const {sonar,beacon,dive}=s;
    if(dive?.done && !dive.announced){
      dive.announced=true;
      tell('浅海通道图已测得'+(dive.award?'　+'+dive.award+' TP':'')+(research.persistent===false?' · 仅本次':''));
    }
    if(!sonar&&!beacon)return;
    const water=s.id==='blue',r=radii.get(s.id);
    if(beacon && water)drift(beacon,r);
    const ping=sonar && s.tick-sonar.ping>=hz;
    const trace=sonar && s.distance-sonar.distance>=.025;
    const compare=beacon && s.distance-beacon.at>=.025;
    if(!ping && !trace && !compare)return;
    const {depth,speed}=fieldReading(s,reading);
    if(ping)sound(s,depth);
    if(trace){
      sonar.distance=s.distance;
      // A loop or pivot at the same position cannot replace a real baseline.
      if(!sonar.done)for(const a of sonar.trace){
        if(Math.abs(depth-a.value)<(water?9:3))continue;
        const d=arc(a.normal,s.normal,r);
        if(d<.15)continue;
        const profile=sonar.trace.slice(sonar.trace.indexOf(a)).map(p=>p.value);
        record(s,'S1',a,depth,d,[...profile,depth]);
        sonar.done=true;
        break;
      }
      sonar.trace.push({normal:s.normal.slice(),value:depth});
      if(sonar.trace.length>64)sonar.trace.shift();
    }
    if(compare){
      beacon.at=s.distance;
      beacon.localSpeed=speed;
      if(!beacon.done && Math.abs(speed-beacon.initial)>=(water ? .42 : 1.1)){
        const d=arc(s.normal,beacon.origin,r);
        if(d>=.15){
          record(s,'V1',{normal:beacon.origin,value:beacon.initial},speed,d);
          beacon.done=true;
        }
      }
    }
    if(news){
      tell(news+'已测得'+(earned?'　+'+earned+' TP':'')+(research.persistent===false?' · 仅本次':''));
      news='';earned=0;
    }
  }
  return {step,toggle};
}
