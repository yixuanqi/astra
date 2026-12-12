import {capability} from './catalog.mjs';
import {recoveryConfig} from './tuning.mjs';

export function contactRadius(b) {
  return b.radius + (capability(b).surface ? recoveryConfig.contact : 0);
}

// Intersect a segment with all boundaries in distance order. Subtract the
// projected centre before squaring to retain grazing contacts on long rays.
// The scanner uses the same geometry without the ship's ground clearance.
export function firstContact(start,end,bodies,except,out,physical=true) {
  const x=end[0]-start[0], y=end[1]-start[1], z=end[2]-start[2];
  const d2=x*x+y*y+z*z;
  let closest=null, fraction=Infinity;
  for (let i=0;i<bodies.length;i++) {
    const b=bodies[i];
    if (b===except || !(b.radius>0)) continue;
    const r=physical ? contactRadius(b) : b.radius;
    const u=b.position[0]-start[0], v=b.position[1]-start[1], w=b.position[2]-start[2];
    const gap=u*u+v*v+w*w-r*r;
    let t=0;
    if (gap>0) {
      const projection=x*u+y*v+z*w;
      if (projection<=0 || !d2) continue;
      const axis=projection/d2;
      const chord2=r*r-(u-x*axis)**2-(v-y*axis)**2-(w-z*axis)**2;
      if (chord2<0) continue;
      // Use the conjugate root to avoid cancellation at a shallow approach.
      t=gap/(projection+Math.sqrt(chord2*d2));
      if (t>1) continue;
    }
    if (t<fraction || (t===fraction && b.id<closest.id)) {
      closest=b;
      fraction=t;
    }
  }
  if (out) out.fraction=fraction;
  return closest;
}

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const length=v=>Math.sqrt(dot(v,v));

export function classifyContact(s,body,normal,touchdownSpeed) {
  const cap=capability(body), speed=length(s.velocity);
  const radial=dot(s.velocity,normal);
  const normalSpeed=Math.max(0,-radial);
  const tangentSpeed=Math.sqrt(Math.max(0,speed*speed-radial*radial));
  const {skimNormal,skimSpeed,hardNormal,hardSpeed,settleSpeed}=recoveryConfig;
  let kind=cap.hazard ?? 'impact';
  if (cap.surface) {
    if (speed<touchdownSpeed) kind='land';
    else if (normalSpeed<=skimNormal && speed<skimSpeed && tangentSpeed>settleSpeed) kind='skim';
    else if (normalSpeed<hardNormal && speed<hardSpeed) kind='hard';
  }
  return {tick:s.tick,id:body.id,kind,normalSpeed,tangentSpeed,source:null};
}

// A short-lived constraint models the skids touching the surface. Parallel
// transport around a great circle avoids tunneling or gaining radial speed.
// The same step is used by the ballistic trajectory display.
export function slide(s,body,normal,dt,tuning) {
  const {waterFriction,iceFriction,settleSpeed}=recoveryConfig;
  const p=s.position, v=s.velocity;
  const drag=capability(body).surface==='ice' ? iceFriction : waterFriction;
  const a=s.braking ? tuning.brakeAccel : s.slowing ? tuning.slowAccel : 0;
  const radius=contactRadius(body);
  const normalAccel=dot(s.engine,normal);
  for (let j=0;j<3;j++) v[j]+=(s.engine[j]-normalAccel*normal[j])*dt;
  const speed=length(v);
  const end=Math.max(0,speed-a*dt)*Math.exp(-drag*dt);
  if (end<settleSpeed) {
    s.sliding=null;
    s.landed=body.id;
    v.fill(0);
    s.engine.fill(0);
    s.throttle=s.cruise=0;
    return;
  }
  const angle=.5*(speed+end)*dt/radius;
  const c=Math.cos(angle), d=Math.sin(angle);
  for (let j=0;j<3;j++) {
    const u=v[j]/speed;
    p[j]=body.position[j]+radius*(c*normal[j]+d*u);
    v[j]=end*(c*u-d*normal[j]);
  }
}

// This bounded, in-memory buffer is independent of the visible chart trail.
// A numeric array can be cloned with the simulated state for predict().
const stride=11; // tick, position, velocity, quaternion
export function createRescue(bodies,stepHz,move) {
  const {historySeconds,sampleHz,clearance,forecastSeconds}=recoveryConfig;
  const period=Math.max(1,Math.round(stepHz/sampleHz));
  const capacity=Math.ceil(historySeconds*stepHz/period);
  const solids=bodies.filter(b=>b.radius>0);
  function history() {
    return {data:new Float64Array(capacity*stride),start:0,count:0};
  }
  function clear(p,margin) {
    for (let i=0;i<solids.length;i++) {
      const b=solids[i], c=b.position;
      if ((p[0]-c[0])**2+(p[1]-c[1])**2+(p[2]-c[2])**2 < (contactRadius(b)+margin)**2) return false;
    }
    return true;
  }
  function sample(s) {
    const h=s.history;
    while (h.count && s.tick-h.data[h.start*stride]>=historySeconds*stepHz) {
      h.start=(h.start+1)%capacity;
      h.count--;
    }
    if (s.tick%period || s.landed || s.sliding || !clear(s.position,clearance)) return;
    const k=stride*((h.start+h.count)%capacity);
    h.data[k]=s.tick;
    h.data.set(s.position,k+1);
    h.data.set(s.velocity,k+4);
    h.data.set(s.quaternion,k+7);
    h.count++;
  }

  // Remove the incoming radial component, then trim transverse motion to a
  // local circular drift. This gives the pilot time to look around. No jets
  // are fired, and the saved quaternion is kept independent of the velocity.
  const n=[0,0,0];
  function trim(p,v,b) {
    for (let j=0;j<3;j++) n[j]=p[j]-b.position[j];
    const radius=length(n);
    for (let j=0;j<3;j++) n[j]/=radius;
    const radial=dot(n,v);
    for (let j=0;j<3;j++) v[j]-=radial*n[j];
    if (length(v)<.001) {
      if (Math.abs(n[1])<.8) { v[0]=n[2]; v[1]=0; v[2]=-n[0]; }
      else { v[0]=0; v[1]=-n[2]; v[2]=n[1]; }
    }
    const factor=Math.sqrt((b.mu || 0)/radius)/length(v);
    for (let j=0;j<3;j++) v[j]*=factor;
  }

  // Reuse actual Verlet, environmental forces and swept collision checks.
  // A forecast never writes to the trail or starts another recovery.
  const probe={position:[0,0,0],velocity:[0,0,0],engine:[0,0,0]};
  function safe(s) {
    if (!clear(s.position,clearance) || !s.velocity.every(Number.isFinite)) return false;
    for (let j=0;j<3;j++) {
      probe.position[j]=s.position[j];
      probe.velocity[j]=s.velocity[j];
    }
    probe.tick=s.tick;
    for (let i=0;i<forecastSeconds*stepHz;i++) {
      probe.tick++;
      if (move(probe) || !clear(probe.position,clearance/2)) return false;
    }
    return probe.position.every(Number.isFinite) && probe.velocity.every(Number.isFinite);
  }

  function restore(s,body,normal) {
    const h=s.history, candidates=[];
    const impact=[...s.position];
    for (let i=h.count-1;i>=0;i--) {
      const k=((h.start+i)%capacity)*stride;
      const age=s.tick-h.data[k];
      if (age>=historySeconds*stepHz) break;
      const distance=Math.hypot(impact[0]-h.data[k+1],impact[1]-h.data[k+2],impact[2]-h.data[k+3]);
      if (distance<=recoveryConfig.maxDistance) candidates.push({distance,k});
    }
    // Newest wins ties. Bound the number of integrations in a dense cluster.
    candidates.sort((a,b)=>a.distance-b.distance);
    for (const {k} of candidates.slice(0,recoveryConfig.trials)) {
      for (let j=0;j<3;j++) {
        s.position[j]=h.data[k+1+j];
        s.velocity[j]=h.data[k+4+j];
      }
      trim(s.position,s.velocity,body);
      if (!safe(s)) continue;
      for (let j=0;j<4;j++) s.quaternion[j]=h.data[k+7+j];
      s.contact.sampleTick=h.data[k];
      return 'trail';
    }
    // No recent point, or unsafe after trim. Expand radially until clear of
    // every boundary, including a companion on the same side of the primary.
    for (let gap=2*clearance;gap<1e7;gap*=2) {
      const r=contactRadius(body)+gap;
      for (let j=0;j<3;j++) s.position[j]=body.position[j]+normal[j]*r;
      s.velocity.fill(0);
      trim(s.position,s.velocity,body);
      if (safe(s)) return 'local';
    }
    throw new RangeError('No safe recovery position in this world');
  }
  const oldest=h=>h.count ? h.data[h.start*stride] : null;
  return {history,sample,restore,oldest};
}
