import {flightGalaxy} from './catalog.mjs';
import {flightConfig} from './tuning.mjs';
import {blocker} from './cruise.mjs';
import {riftOrigin,riftPaths,riftPoint,riftLocal,riftRay,riftSkin} from './rift-hull.mjs';
export * from './rift-hull.mjs';

const vector=p=>Array.isArray(p)&&p.length===3&&Number.isFinite(Math.hypot(...p));
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
function nearest(p,points,out={}){
  let miss=Infinity;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
    const u=p[0]-a[0],v=p[1]-a[1],w=p[2]-a[2];
    const t=Math.min(1,Math.max(0,(u*x+v*y+w*z)/(x*x+y*y+z*z||1)));
    const d=(u-t*x)**2+(v-t*y)**2+(w-t*z)**2;
    if(d>miss)continue;
    miss=d;out.index=i-1;out.fraction=t;
  }
  out.miss=Math.sqrt(miss);
  return out;
}

// Select the visible leg on the requested side. A route can be rejoined
// from rest or a coast, either way. Changing sides mid-passage entails
// rounding a mouth of the canyon, never cutting through the partition.
export function createRiftPlan(position,to,route='wide'){
  if(!vector(position)||!['entry','mid','exit','home'].includes(to)||!Object.hasOwn(riftPaths,route))return null;
  const points=[Object.freeze(position.slice())];
  const path=riftPaths[route],other=riftPaths[route==='wide'?'narrow':'wide'];
  const end=path.length-1,target=to==='exit'?end:to==='mid'?end/2:0;
  const here=nearest(position,path),opposite=nearest(position,other),z=riftLocal(position)[2];
  function add(p){
    if(distance(points.at(-1),p)>1e-6)points.push(p);
  }
  function join(line,from,dest){
    const delta=dest>=from?1:-1;
    for(let i=delta===1?Math.ceil(from):Math.floor(from);delta*(dest-i)>=0;i+=delta)add(line[i]);
  }
  const outside=Math.min(here.miss,opposite.miss)>12;
  // A ship arriving abeam of the fault cannot join the centreline
  // through a side wall. Turn outside the nearer mouth before entering.
  if(outside&&to==='home'&&!riftRay(position,riftOrigin,.5,true)){
    add(riftOrigin);
  }else if(outside&&((z>=0&&z<=46)||riftRay(position,z<0?path[0]:path[end],.5,true))){
    const mouth=z<23?0:end;
    add(riftPoint(0,0,mouth===0?-16:62));
    join(path,mouth,target);
  }else if(z<0){
    if(to!=='home')join(path,0,target);
  }else if(z>46){
    join(path,end,target);
  }else if(here.miss>opposite.miss+1&&opposite.miss<4){
    const start=opposite.index+opposite.fraction;
    const mouth=start<end/2?0:end;
    join(other,start,mouth);
    join(path,mouth,target);
  }else join(path,here.index+here.fraction,target);
  if(to==='home')add(riftOrigin);
  if(points.length===1)points.push(points[0]);
  const lengths=points.slice(1).map((p,i)=>distance(p,points[i]));
  return Object.freeze({kind:'rift',route,to,points:Object.freeze(points),lengths:Object.freeze(lengths)});
}

// Project from the current physical pose, not a mutable cursor. Predictions,
// pause, manual steering and a cut burn cannot advance the live plan.
export function readRift(s,plan,out={},obstacles=flightGalaxy){
  const {points,lengths}=plan,p=s.position,v=s.velocity;
  nearest(p,points,out);
  const {index,fraction}=out;
  const goal=points.at(-1),d=distance(p,goal);
  const speed=Math.hypot(v[0],v[1],v[2]);
  const remainingToBend=lengths[index]*(1-fraction);
  let remaining=remainingToBend;
  for(let i=index+1;i<lengths.length;i++)remaining+=lengths[i];
  const corridorSpeed=plan.route==='wide'?4.5:3.4;
  // Long straight approaches accelerate outside the canyon, then shed
  // excess speed *before* the first bend. Inside, look ahead over the bend
  // to avoid abrupt heading changes and repeated full stops.
  const lineSpeed=lengths[index]>20?Math.min(16,Math.sqrt(10*remainingToBend+9)):corridorSpeed;
  let j=index,lead=2.3+fraction*lengths[index];
  while(j<lengths.length-1&&lead>lengths[j])lead-=lengths[j++];
  const blend=Math.min(1,lead/(lengths[j]||1)),next=out.next??=[],aim=out.aim??=[];
  for(let k=0;k<3;k++){
    next[k]=points[j][k]+(points[j+1][k]-points[j][k])*blend;
    aim[k]=next[k]-p[k];
  }
  const range=Math.hypot(...aim);
  const brake=speed*speed/(2*flightConfig.cruiseAccel);
  const horizon=speed>.001?(brake+.18)/speed:0;
  const target=points[index+1];
  const blocked=blocker(obstacles,p,v[0]*horizon,v[1]*horizon,v[2]*horizon,.16)||
    blocker(obstacles,p,target[0]-p[0],target[1]-p[1],target[2]-p[2],.16)||
    (j!==index&&riftRay(p,next,riftSkin,true)?'rift':'');
  for(let k=0;k<3;k++)aim[k]=range>1e-8?aim[k]/range:(s.forward?.[k]??(k===2?-1:0));
  out.blocked=blocked;
  out.remaining=remaining+out.miss;
  out.distance=d;
  out.speed=speed;
  out.arrived=!blocked&&d<.04&&speed<.02;
  out.limit=blocked?0:Math.min(lineSpeed,Math.sqrt(10*d),1.9*d);
  return out;
}

export function createRiftPilot(bodies,gravity){
  const reading={};
  return (s,plan,out)=>{
    if(s.landed||s.sliding||!Array.isArray(plan.points)||plan.points.length<2||
        plan.lengths?.length!==plan.points.length-1)return false;
    const {limit,aim,blocked}=readRift(s,plan,reading,bodies);
    gravity(s.position,out);
    for(let i=0;i<3;i++)out[i]=(aim[i]*limit-s.velocity[i])*(blocked?flightConfig.stepHz:7)-out[i];
    const thrust=Math.hypot(...out);
    if(thrust>flightConfig.cruiseAccel)for(let i=0;i<3;i++)out[i]*=flightConfig.cruiseAccel/thrust;
    return true;
  };
}
