import {sector,flightGalaxy} from './catalog.mjs';
import {snapshot} from './deep-space.mjs';

const channels=[450,550,680,940];
const stars=new Map(sector.bodies.filter(b=>b.kind==='star').map(b=>[b.id,b]));
const gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
export const reception=system=>system.index<3?'':system.index<6?'S3':'S4';

// Four synthetic colour bands. The blue/red ratio cancels the size of
// the star and our distance. Their absolute scale then gives the range.
function radiance(nm,temperature){
  return (550/nm)**5/Math.expm1(14387769/(nm*temperature));
}
export function measureLight(system,star,position){
  const range=gap(star.position,position);
  if(!Number.isFinite(range)||range<=star.radius)return null;
  return channels.map(nm=>radiance(nm,system.temperature)*(star.radius/range)**2);
}
export function fitLight(flux,radius){
  if(!Number.isFinite(radius)||radius<=0||!Array.isArray(flux)||flux.length!==4||
    channels.some((_,i)=>!Number.isFinite(flux[i])||flux[i]<=0))return null;
  const ratio=flux[0]/flux[2];
  let lo=1000,hi=60000;
  for(let i=0;i<42;i++){
    const mid=(lo+hi)/2;
    if(radiance(450,mid)/radiance(680,mid)<ratio)lo=mid;
    else hi=mid;
  }
  const temperature=(lo+hi)/2;
  const range=radius*Math.sqrt(radiance(550,temperature)/flux[1]);
  if(!Number.isFinite(range)||range<=radius||channels.some((nm,i)=>
    Math.abs(radiance(nm,temperature)*(radius/range)**2/flux[i]-1)>1e-7))return null;
  const peak=Math.max(...flux);
  return Object.freeze({temperature:Math.round(temperature),range,
    bands:Object.freeze(flux.map(x=>x/peak))});
}

export function createPhotometry({root,read,write,changed,has}){
  const frames=new Map(),solutions=new Set();
  const key=id=>root+'light:'+sector.seed+':'+id;
  const detectable=system=>!reception(system)||has(reception(system));
  function record(system,raw){
    const pose=snapshot(raw),star=stars.get(system.id);
    if(!pose||!star||raw.id!==system.id||raw.seed!==system.seed||
      flightGalaxy.some(b=>(b.generated||b.satellite)&&gap(b.position,pose.position)<=b.radius))return null;
    const flux=measureLight(system,star,pose.position);
    if(!flux)return null;
    return fitLight(flux,star.radius);
  }
  function restore(){
    for(const system of sector.systems){
      const id=system.id;
      if(!frames.has(id)){
        let fit;
        const r=read(key(id),raw=>(fit=record(system,raw))!=null);
        if(r){frames.set(id,fit);changed()}
      }
      if(frames.has(id)&&!solutions.has(id)&&read(key(id)+':fit',r=>
        r?.seed===system.seed&&r.id===id&&r.temperature===frames.get(id).temperature)){
        solutions.add(id);changed();
      }
    }
  }
  function expose(system,s){
    const id=system.id;
    if(!detectable(system))return {ok:false,message:'需要更高灵敏度的接收器'};
    if(!frames.has(id)){
      const pose=snapshot(s);
      if(!pose||s.recoveryFailed||s.warning||s.sliding||s.landed){
        return {ok:false,message:'请在安全的太空航段采集星光'};
      }
      const raw={id,seed:system.seed,...pose},fit=record(system,raw);
      if(!fit)return {ok:false,message:'光谱不可用，请换个位置观测'};
      write(key(id),raw);frames.set(id,fit);changed();
      return {ok:true,message:'已记录四个波段 · 拟合光谱可测定距离'};
    }
    if(!solutions.has(id)){
      write(key(id)+':fit',{id,seed:system.seed,temperature:frames.get(id).temperature});
      solutions.add(id);changed();
    }
    return {ok:true,message:system.name+'已定位 · 可规划星际航线'};
  }
  return {restore,expose,detectable,solved:id=>solutions.has(id),spectrum:id=>frames.get(id)??null};
}
