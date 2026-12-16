// Records contain only where and when a sight line was taken. Recreate the
// occultation against the shared hulls, even in a backup preview.
import {layoutId} from './catalog.mjs';
import {riftEntry,riftExit,riftMid,riftLocal,riftPaths,riftRay,riftSkin,riftClearance,nearRift} from './rift-hull.mjs';

export const riftStations=Object.freeze({entry:riftEntry,wide:riftMid.wide,narrow:riftMid.narrow,exit:riftExit});
const fields=Object.keys(riftStations);
const prefix='astra:rift:1:'+layoutId+':';
export const riftKeys=Object.freeze(fields.map(f=>prefix+f));
export const separation=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);

// A survey can be made anywhere in the fault, including while coasting.
// Group by side so that repeated passes never create an unbounded trail.
export function riftSector(position){
  if(!Array.isArray(position)||position.length!==3||!position.every(Number.isFinite)||!nearRift(position,10))return null;
  const [x,y,z]=riftLocal(position);
  if(z< -6||z>52||Math.abs(x)>13||Math.abs(y)>8||riftClearance(position)<=riftSkin)return null;
  return z<=11?'entry':z>=35?'exit':x<0?'wide':'narrow';
}

export function riftSight(from,to){
  const hit=riftRay(from,to);
  const length=separation(from,to);
  return {hit,length,range:hit?length*hit.t:length,passable:!hit&&!riftRay(from,to,riftSkin)};
}

export function measureRift(position){
  const sector=riftSector(position);
  if(!sector)return null;
  const rays=Object.fromEntries(fields.map(k=>[k,riftSight(position,riftStations[k])]));
  return {position,sector,rays,gap:riftClearance(position)-riftSkin,
    both:!rays.entry.hit&&!rays.exit.hit};
}

// Find the limiting offset of any face along each entire segment. Point
// sampling could miss a tight corner. This number describes a centreline,
// not a guarantee about a moving craft with residual lateral velocity.
function profile(path){
  let length=0,gap=Infinity;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i];
    length+=separation(a,b);
    let lo=0,hi=Math.min(riftClearance(a),riftClearance(b));
    for(let j=0;j<18;j++){
      const middle=(lo+hi)/2;
      if(riftRay(a,b,middle))hi=middle;
      else lo=middle;
    }
    gap=Math.min(gap,lo-riftSkin);
  }
  return Object.freeze({length,gap});
}
export const riftProfiles=Object.freeze({wide:profile(riftPaths.wide),narrow:profile(riftPaths.narrow)});

export function validRiftRecord(key,row){
  const i=riftKeys.indexOf(key);
  return i>=0&&row?.v===1&&Object.keys(row).length===3&&Number.isSafeInteger(row.tick)&&
    row.tick>=0&&riftSector(row.position)===fields[i];
}

export function createRiftStudy(storage){
  const records=new Map(),volatile=new Set();
  let readable=true;
  function refresh(key=null){
    if(key!==null&&!riftKeys.includes(key))return false;
    for(const k of key===null?riftKeys:[key]){
      if(volatile.has(k))continue;
      try{
        const text=storage().getItem(k);
        const row=text&&JSON.parse(text);
        if(validRiftRecord(k,row))records.set(k,row);
        else records.delete(k);
      }catch{readable=false}
    }
    return true;
  }
  refresh();
  return {
    refresh,
    get persistent(){return readable&&!volatile.size},
    get count(){return records.size},
    read(sector){
      const row=records.get(prefix+sector);
      return row?measureRift(row.position.slice()):null;
    },
    record({position,tick}){
      const row={v:1,tick,position:Array.from(position)};
      const key=prefix+riftSector(row.position);
      if(!validRiftRecord(key,row))return false;
      records.set(key,row);
      try{storage().setItem(key,JSON.stringify(row));volatile.delete(key)}
      catch{volatile.add(key)}
      return true;
    }
  };
}
