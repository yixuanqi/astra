import {Quaternion,Vector3} from 'three';
import {capability} from './catalog.mjs';
import {firstContact} from './recovery.mjs';
import {hasRift,riftRay,riftSkin} from './rift-hull.mjs';
import {flightConfig} from './tuning.mjs';

// Rescue has already restored the physical ship. Only the view travels back,
// starting at the last frame the player saw. Never sample this path as flight.
export function createReentry(bodies) {
  const from=new Vector3(),to=new Vector3(),point=new Vector3();
  const startQ=new Quaternion(),endQ=new Quaternion(),q=new Quaternion(),axis=new Vector3();
  const velocity=new Vector3(),v=new Vector3();
  let active=null,previous=false;
  function remember(s) {
    if(active)return;
    previous=!s.landed&&!s.transit;
    from.fromArray(s.position);
    startQ.fromArray(s.quaternion);
    velocity.fromArray(s.velocity);
  }
  function reset(){active=null;previous=false;}
  function begin(s,motion) {
    const hit=s.contact;
    const body=bodies.find(b=>b.id===hit?.bodyId);
    const rift=hit?.kind==='rift'&&hasRift(bodies);
    const surface=body&&capability(body).surface&&(hit.kind==='hard'||hit.kind==='impact');
    if(!previous||(!surface&&!rift)||s.recoveryFailed){
      reset();return;
    }
    const distance=from.distanceTo(to.fromArray(s.position));
    const fade=!motion||s.landed||distance>180||firstContact(from.toArray(),s.position,bodies);
    active={seq:s.eventSeq,tick:s.tick,phase:fade?'fade':'retreat',eye:rift?from.toArray():null,
      duration:fade ? .36 : .85+.55*Math.min(1,distance/70)};
    previous=false;
  }
  function pose(s,interrupted=false) {
    if(!active)return s;
    const u=(s.tick-active.tick)/(flightConfig.stepHz*active.duration);
    if(interrupted||s.piloting||s.transit||s.eventSeq!==active.seq||u>=1||u<0){
      reset();return s;
    }
    const t=u*u*(3-2*u);
    if(active.phase==='fade')return {...s,retreatOpacity:.06+.94*t};
    point.lerpVectors(from,to.fromArray(s.position),t);
    v.copy(velocity).lerp(to.fromArray(s.velocity),t);
    q.slerpQuaternions(startQ,endQ.fromArray(s.quaternion),t);
    const position=point.toArray();
    // The restored ship can still coast. If that moves the return view
    // behind another shard, fade instead of tracking through the wall.
    if(active.eye){
      if(riftRay(active.eye,position,riftSkin,true)){
        active.phase='fade';active.duration=.36;active.tick=s.tick;
        return {...s,retreatOpacity:.06};
      }
      active.eye=position.slice();
    }
    return {...s,position,velocity:v.toArray(),quaternion:q.toArray(),
      forward:axis.set(0,0,-1).applyQuaternion(q).toArray(),retreat:true,retreatProgress:t};
  }
  return {remember,begin,pose,reset,get phase(){return active?.phase??''}};
}
