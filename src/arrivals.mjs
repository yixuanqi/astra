import {flightSystems as systems,layoutId} from './catalog.mjs';

const gap=(p,q)=>Math.hypot(...p.map((n,i)=>n-q[i]));
const entryKey='astra:arrivals:1:'+layoutId+':';
// Arrival is a first-hand observation. Either free flight or a planned
// approach counts. Never award TP or restore any controls from this log.
export function arrivalLog(storage=()=>localStorage){
  const seen=new Set(['home']);
  const valid=(system,p)=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)&&gap(p,system.position)<=320;
  function restore(){
    for(const system of systems){
      if(seen.has(system.id))continue;
      try{
        if(valid(system,JSON.parse(storage().getItem(entryKey+system.id))))seen.add(system.id);
      }catch{/* Travel also works in a private session. */}
    }
  }
  restore();
  return {restore,has:id=>seen.has(id),sample(p){
    for(const system of systems){
      if(seen.has(system.id)||!valid(system,p))continue;
      seen.add(system.id);
      try{storage().setItem(entryKey+system.id,JSON.stringify(p))}catch{/* Session only. */}
      return system.id;
    }
    return '';
  }};
}
