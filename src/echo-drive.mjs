import {flightConfig} from './tuning.mjs';

const hz=flightConfig.stepHz;
const travel=Math.round(.55*hz);

// One stroke per sortie. The lab owns the ping (including the very first
// one), and sound may already have consumed echoPing before this draw.
// Sampling the same tick again for a photo or a second camera is inert.
export function createEchoDrive(){
  let vehicle=null,at=0,stroke=0;
  const pose={};
  function sample(s,installed,motion){
    const tick=s?.tick??0;
    const active=!!(installed && s?.phase==='drive' && s.sonar &&
      !s.dive && (s.id!=='blue'||s.water));
    if(vehicle!==s||tick<at){vehicle=s;at=tick;stroke=0}
    if(!installed||!s||!motion)stroke=active?travel:0;
    else stroke=Math.max(0,Math.min(travel,stroke+(active?1:-1)*(tick-at)));
    at=tick;
    const age=active?tick-s.sonar.ping:-1;
    pose.installed=installed;
    pose.active=active;
    pose.motion=motion;
    pose.open=stroke/travel;
    pose.pulse=motion&&age>=0?Math.max(0,1-age/(.48*hz))**2:0;
    pose.phase=!installed?'absent':active?(stroke===travel?'measuring':'opening'):stroke?'closing':'stowed';
    return pose;
  }
  return {sample};
}
