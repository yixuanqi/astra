import {surfaceRegion,crystalIndex} from './rover.mjs';

// The bench cuts parallel sections from the three samples. This calibration
// describes these simulated inclusions only, not a universal haze/index law.
export const beamAngles=Object.freeze([20,40,65]);
export const beamGap=25,matchTolerance=1,hazeLimit=20;
export const beamKey=angle=>'diamond:beam:'+angle;
export const faceKey='diamond:face';
export function refraction(angle,haze){
  if(!beamAngles.includes(angle)||!(Number.isFinite(haze)&&haze>=0&&haze<=1))return null;
  const rad=Math.PI/180,n=crystalIndex(haze);
  const inside=Math.asin(Math.sin(angle*rad)/n)/rad;
  if(!Number.isFinite(inside))return null;
  return {inside:Math.round(inside*10)/10,scatter:Math.round(100*haze)};
}

export function exposure(angle,basis){
  if(!basis||!beamAngles.includes(angle))return null;
  const readings=basis.map(({sample})=>refraction(angle,surfaceRegion('diamond',sample.normal).haze));
  return readings.every(Boolean)?{v:1,angle,basis,readings}:null;
}

// Retain the exact two observations used, even if the player later
// records an additional angle. Never decide by landmark name or colour.
export function beamPair(beams){
  const rows=beams.filter(Boolean);
  return rows.length>1&&rows.at(-1).angle-rows[0].angle>=beamGap?[rows[0],rows.at(-1)]:null;
}
export function matchFace(pair){
  if(!pair||pair.length!==2||!beamPair(pair))return null;
  const matches=[3,4].filter(kind=>pair.every(({readings})=>{
    const reference=readings[0],candidate=readings[kind-2];
    return reference.scatter<=hazeLimit&&candidate.scatter<=hazeLimit&&
      Math.abs(Math.round(candidate.inside*10)-Math.round(reference.inside*10))<=matchTolerance*10;
  }));
  if(matches.length!==1)return null;
  return {v:1,choice:matches[0],first:pair[0],last:pair[1]};
}
