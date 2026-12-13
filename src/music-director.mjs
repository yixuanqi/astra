import {Quaternion,Vector3} from 'three';
import {firstContact} from './recovery.mjs';
import {scores} from './music-score.mjs';
import {flightConfig} from './tuning.mjs';

// Decisions use simulation seconds and radii. The listener may look around,
// pause or change the optical zoom without repeating a crescendo.
const settings = Object.freeze({
  range:120, local:3.2, lead:1.7, reveal:5, change:.45, grace:.35, release:1.6,
});
const space = Object.freeze({id:null,phase:'space',coverage:0,approach:0,revisit:false});

export function createMusicDirector(bodies) {
  const themes = bodies.filter(b=>Object.hasOwn(scores,b.id)).map(body=>({body,visited:false,rearmRange:0}));
  const eye = [], lens = new Quaternion(), v = new Vector3();
  let active, pending, pendingSince, failedAt, revealed, revisit, phase, recoveries, last, departed;

  function reset() {
    active = pending = departed = null;
    failedAt = revealed = null;
    phase = 'space';
    // Releasing the current shot, including during rescue, never erases a visit.
  }
  reset();

  function choose(s,camera,support) {
    camera.position.toArray(eye);
    lens.copy(camera.quaternion).invert();
    const fov=camera.fov*Math.PI/180, y=Math.tan(.5*fov), x=y*camera.aspect;
    const side=Math.hypot(1,x), top=Math.hypot(1,y);
    let best=null;
    for (const item of themes) {
      const b=item.body;
      const [vx,vy,vz]=s.velocity;
      v.fromArray(b.position);
      const dx=v.x-s.position[0], dy=v.y-s.position[1], dz=v.z-s.position[2];
      const distance=Math.hypot(dx,dy,dz);
      const range=distance/b.radius;
      const approach=(vx*dx+vy*dy+vz*dz)/(distance||1);
      // The ship and the rover camera can be on opposite sides of a world.
      // Use the real camera for projection, never its follow lag for speed.
      v.sub(camera.position).applyQuaternion(lens);
      const span=Math.max(b.radius,v.length()), alignment=-v.z/span;
      item.coverage=2*Math.asin(b.radius/span)/fov;
      item.approach=approach;
      item.range=range;
      item.ground=b.id===support;
      if (item.rearmRange && range>item.rearmRange) {
        item.rearmRange=0;
        if (item===active) revealed=null;
      }
      item.visible=range<=settings.range && v.z<b.radius &&
        Math.abs(v.x)+v.z*x<=b.radius*side && Math.abs(v.y)+v.z*y<=b.radius*top &&
        !firstContact(eye,b.position,bodies,b,null,false);
      const local=range<=settings.local;
      // Far specks only count if the player is looking towards them. Nearby
      // orbits still belong to their planet when looking along the tangent.
      const looking=item.visible && (range<36 || alignment>.94);
      const retreat=approach < (item.visited ? -.05 : -.45);
      if (!item.ground && !local && (!looking || retreat)) {
        item.weight=0;
        continue;
      }
      item.weight=item.ground ? 10 : local ? 2+1/range :
        (.15+.85*Math.max(0,alignment)**20)/Math.sqrt(range);
      if (!best || item.weight>best.weight) best=item;
    }
    return best;
  }

  function update(s,camera,rover) {
    const now=s.time ?? s.tick/flightConfig.stepHz;
    if (recoveries!==s.recoveries || now<last) reset();
    recoveries=s.recoveries;
    last=now;
    const best=choose(s,camera,s.landed ?? s.sliding ?? rover?.id);
    const select=best && (!active || best===active || best.weight>1.25*active.weight) ? best : active;
    if (select!==pending) { pending=select; pendingSince=now; }
    // A returning camera can sweep across another planet for only a
    // frame. Reclaim the old theme immediately, but give a different
    // distant target the same dwell as a direct change between worlds.
    if (select && select!==active &&
        ((!active && (!departed || select===departed)) || select.ground || select.range<=settings.local ||
          select.approach*settings.lead>(select.range-1)*select.body.radius || now-pendingSince>=settings.change)) {
      active=select;
      departed=null;
      const id=active.body.id;
      revisit=active.visited || !!s.records?.some(r=>r.id===id);
      // Losing sight of a world or a short rescue is not a fresh arrival.
      revealed=active.rearmRange ? -Infinity : null;
      failedAt=null;
      phase='distant';
    }
    if (!active) return space;
    const {body:{id,radius},approach,coverage,range,visible,ground}=active;
    if (!active.weight) {
      failedAt??=now;
      if (now-failedAt>=settings.release) {
        const prior=active;
        reset();
        departed=prior;
        return space;
      }
      if (now-failedAt>=settings.grace) phase='depart';
    } else {
      failedAt=null;
      const closing=approach>(phase==='approach' ? .2 : .45);
      // A fast pass at 32 u/s can traverse the black hole's entire close
      // field between phrases. Anticipate it, but never reward zoom alone.
      const imminent=range<13 && approach*settings.lead>(range-1)*radius;
      const fills=range<=settings.local || (range<5.3 && coverage>.41);
      if (ground) {
        phase='surface';
        revealed=-Infinity; // Takeoff is part of this encounter.
      } else if (revealed!==null) {
        phase=now-revealed<settings.reveal ? 'reveal' : 'near';
      } else if (visible && (fills || imminent)) {
        revealed=now;
        phase='reveal';
      } else if (range<=settings.local) {
        phase='near';
      } else {
        phase=closing && (range<=24 || (range-1)*radius<approach*10) ? 'approach' : 'distant';
      }
      if (revealed!==null || phase==='near') active.visited=true;
      if (revealed!==null && !active.rearmRange) active.rearmRange=Math.max(6.5,range+1.4);
    }
    return {id,phase,approach,coverage,revisit};
  }
  return {update,reset};
}
