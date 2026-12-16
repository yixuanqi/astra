import {hasRift,nearRift,riftEntry,riftExit,riftClearance,riftRay,riftSkin} from './rift-hull.mjs';
import {capability} from './catalog.mjs';
import {recoveryConfig as cfg} from './tuning.mjs';
import {hasRelief,reliefHeight,reliefLimit,reliefNormal,legacyReliefHeight} from './relief.mjs';

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const length=v=>Math.sqrt(dot(v,v));
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
function vector(v,n=3) {
  if (!Array.isArray(v) || v.length!==n) return false;
  // Array.every skips holes in malformed sparse arrays. Squared norms
  // must also stay representable by the physics integrator.
  let magnitude=0;
  for (let i=0;i<n;i++) {
    if (!Number.isFinite(v[i])) return false;
    magnitude+=v[i]*v[i];
  }
  return Number.isFinite(magnitude);
}
const tieKey=b=>b.id ?? [b.radius,...b.position,b.kind,b.mu].join(',');
// Without a direction this is the original reference sphere. Safe anchors
// and contact points always use a body-relative, unit radial direction.
export function contactRadius(b,n) {
  const base=b.radius+(capability(b).surface ? cfg.contact : 0);
  return n?.length===3 && hasRelief(b) ? base+reliefHeight(b.id,n) : base;
}
export function contactCeiling(b) {
  return contactRadius(b)+(hasRelief(b) ? reliefLimit(b.id) : 0);
}
export function elevationAt(b,p) {
  if (!hasRelief(b)) return 0;
  const x=p[0]-b.position[0], y=p[1]-b.position[1], z=p[2]-b.position[2];
  const r=Math.sqrt(x*x+y*y+z*z);
  return r ? reliefHeight(b.id,[x/r,y/r,z/r]) : 0;
}

// Narrow phase inside the relief envelope. A segment can cross a ridge
// without either endpoint entering the reference sphere. Outside the
// support layer the radial gap changes by at most 1 + the surface grade
// per unit travelled. Retain a small minimum step to bound grazing work,
// then bisect the first entry rather than resolving at a sampled point.
function terrainEntry(b,u,v,w,x,y,z,d2,projection,outer,t,physical) {
  const base=physical ? contactRadius(b) : b.radius;
  const n=[0,0,0];
  function gap(at) {
    const a=x*at-u, c=y*at-v, d=z*at-w;
    const radius=Math.sqrt(a*a+c*c+d*d);
    if (!radius) return -base;
    n[0]=a/radius; n[1]=c/radius; n[2]=d/radius;
    return radius-base-reliefHeight(b.id,n);
  }
  let h=gap(t);
  if (!d2) return h<=1e-10 ? 0 : Infinity;
  const span=Math.sqrt(d2), axis=projection/d2;
  function entering() {
    const normal=reliefNormal(b.id,n);
    return x*normal[0]+y*normal[1]+z*normal[2]<-1e-10*span;
  }
  if (h<=1e-10 && (t>0 || !physical || h < -1e-7 || entering())) return t;
  const exit=Math.min(1,axis+Math.sqrt(Math.max(0,outer*outer-
    (u-x*axis)**2-(v-y*axis)**2-(w-z*axis)**2))/span);
  // At speeds used in the game a whole physics step is <= 0.267 u.
  while (t<exit) {
    const last=t;
    // Visit the nearest point exactly, so a ray tangent to a flat sea
    // occludes the sky while a ship can still coast tangentially away.
    t=Math.min(exit,axis>t ? axis : Infinity,t+Math.max(.001,h/3)/span);
    if (t===last) break;
    h=gap(t);
    if (h>1e-11 || (physical && h>=-1e-7 && !entering())) continue;
    let lo=last,hi=t;
    for (let i=0;i<32 && (hi-lo)*span>1e-10;i++) {
      const mid=(lo+hi)/2;
      if (gap(mid)>0) lo=mid; else hi=mid;
    }
    return hi;
  }
  return Infinity;
}

// The projected-centre form retains the short chord on long segments.
// Occlusion includes tangencies. Physical contact requires entry, except
// when resolving a stationary point already on the support layer.
export function firstContact(start,end,bodies,except,out,physical=true,radii,rift=hasRift(bodies)) {
  const x=end[0]-start[0], y=end[1]-start[1], z=end[2]-start[2];
  const d2=x*x+y*y+z*z;
  let closest=null, fraction=Infinity;
  for (let i=0;i<bodies.length;i++) {
    const b=bodies[i];
    if (b===except || !(b.radius>0)) continue;
    const r=radii ? radii[i] : physical ? contactCeiling(b) : b.radius+(hasRelief(b)?reliefLimit(b.id):0);
    const u=b.position[0]-start[0];
    if (Math.abs(u)>Math.abs(x)+r+1e-7) continue;
    const v=b.position[1]-start[1], w=b.position[2]-start[2];
    const gap=u*u+v*v+w*w-r*r;
    const projection=x*u+y*v+z*w;
    let t=0;
    if (gap>0) {
      if (projection<=0 || !d2) continue;
      const axis=projection/d2;
      const chord2=r*r-(u-x*axis)**2-(v-y*axis)**2-(w-z*axis)**2;
      if (chord2<0 || (physical && chord2<=32*Number.EPSILON*r*r)) continue;
      t=gap/(projection+Math.sqrt(chord2*d2));
      if (t>1+32*Number.EPSILON) continue;
      t=Math.min(t,1);
    }
    if (hasRelief(b)) {
      t=terrainEntry(b,u,v,w,x,y,z,d2,projection,r,t,physical);
      if (!Number.isFinite(t)) continue;
    } else if (physical && gap<=0 && gap>=-2*r*1e-7 && projection<=0 &&
               (d2>0 || !capability(b).surface)) continue;
    if (t<fraction || (t===fraction && tieKey(b)<tieKey(closest))) {
      closest=b;
      fraction=t;
    }
  }
  if(rift){
    const hit=riftRay(start,end,physical?riftSkin:0,physical);
    if(hit&&hit.t<fraction){
      // No synthetic body enters the catalogue, gravity field or journal.
      closest={id:'rift',kind:'rift',position:hit.rock.center,rock:hit.rock,normal:hit.normal};
      fraction=hit.t;
    }
  }
  if (out) out.fraction=fraction;
  return closest;
}

// Incoming half-step relative velocity is authoritative, including forecasts.
export function classifyContact(s,body,normal,touchdownSpeed) {
  const cap=capability(body), velocity=s.velocity;
  const v=body.velocity ? velocity.map((x,j)=>x-body.velocity[j]) : velocity;
  const speed=length(v), radial=dot(v,normal);
  const normalSpeed=Math.max(0,-radial);
  const tangentSpeed=Math.sqrt(Math.max(0,speed*speed-radial*radial));
  let kind=cap.hazard==='heat' ? 'thermal' : cap.hazard ?? 'impact';
  if (cap.surface) {
    if (speed<touchdownSpeed) kind='land';
    else if (normalSpeed<cfg.skimNormal && tangentSpeed>=cfg.skimMinimum && tangentSpeed<=cfg.skimSpeed) kind='skim';
    else if (normalSpeed<cfg.hardNormal && speed<cfg.hardSpeed) kind='hard';
  }
  if(body.kind==='rift')return {tick:s.tick,id:'rift',bodyId:null,kind:'rift',rockId:body.rock.id,
    normalSpeed,tangentSpeed,source:null};
  return {tick:s.tick,id:body.id,bodyId:body.id,kind,normalSpeed,tangentSpeed,source:null};
}

// Parallel transport around a great circle. A bounded contact adhesion
// permits short low-gravity skids, never a hidden force in free flight.
export function slide(s,body,normal,dt,tuning) {
  const p=s.position, v=s.velocity;
  const drag=capability(body).surface==='ice' ? cfg.iceFriction : capability(body).surface==='rock' ? 2.4 : cfg.waterFriction;
  const a=s.braking ? tuning.brakeAccel : s.slowing ? tuning.slowAccel : 0;
  const radius=contactRadius(body,normal);
  const uneven=hasRelief(body);
  const surface=uneven ? reliefNormal(body.id,normal) : normal;
  const normalAccel=dot(s.engine,surface), damping=Math.exp(-drag*dt);
  for (let j=0;j<3;j++) v[j]=v[j]*damping+(s.engine[j]-normalAccel*surface[j])*dt;
  const speed=length(v);
  const end=Math.max(0,speed-a*dt);
  s.settleTicks=end<cfg.settleSpeed ? s.settleTicks+1 : 0;
  if (s.settleTicks>=cfg.settleTicks) {
    s.sliding=null;
    s.landed=body.id;
    v.fill(0);
    s.engine.fill(0);
    s.throttle=s.cruise=0;
    return;
  }
  if (!end) {v.fill(0);return;}
  // Only the horizontal component advances the radial direction. After
  // resampling, transport momentum onto the new terrain tangent plane.
  const vertical=uneven ? dot(v,normal) : 0;
  const horizontal=uneven ? Math.sqrt(Math.max(0,speed*speed-vertical*vertical)) : speed;
  const angle=end*dt/radius*(horizontal/speed);
  const c=Math.cos(angle), d=Math.sin(angle);
  const next=uneven ? [0,0,0] : null;
  for (let j=0;j<3;j++) {
    const u=horizontal ? (v[j]-normal[j]*vertical)/horizontal : 0;
    const n=c*normal[j]+d*u;
    if (uneven) next[j]=n;
    else {
      p[j]=body.position[j]+radius*n;
      v[j]=end*(c*u-d*normal[j]);
    }
  }
  if (uneven) {
    const r=contactRadius(body,next), slope=reliefNormal(body.id,next);
    const rise=dot(v,slope);
    for (let j=0;j<3;j++) {
      p[j]=body.position[j]+r*next[j];
      v[j]-=rise*slope[j];
    }
    const scale=end/Math.max(length(v),1e-12);
    for (let j=0;j<3;j++) v[j]*=scale;
  }
  if (end*end/radius>cfg.adhesion+(body.mu || 0)/(radius*radius)) s.sliding=null;
}

// Bounded, session-owned history. Immutable anchor metadata can be recovered
// from the current layout and the slot's nearest solid body index.
const stride=13; // tick, position, velocity, quaternion, sequence, body index
export function createRescue(bodies,stepHz,move,spawn,layoutId,cruiseSpeed,rift=hasRift(bodies)) {
  const period=Math.max(1,Math.round(stepHz/cfg.sampleHz));
  const capacity=Math.ceil(cfg.historySeconds*stepHz/period);
  const solids=bodies.filter(b=>b.radius>0);
  const planets=solids.filter(b=>capability(b).orbit && b.mu>0);
  const index=new Map(solids.filter(b=>b.id).map(b=>[b.id,b]));
  const stamp={schema:1,layoutId,worldVersion:'0.4.0'};
  const normal=(p,b)=>{ const d=distance(p,b.position);return p.map((v,j)=>(v-b.position[j])/d); };
  const anchor=(s,kind,b)=>({...stamp,kind,phase:kind==='landed'?'landed':'free',tick:s.tick,
    sequence:++s.history.sequence,bodyId:b?.id ?? null,position:s.position.slice(),
    velocity:s.velocity.slice(),quaternion:s.quaternion.slice()});
  function history(saved={},sequence=0) {
    return {data:new Float64Array(capacity*stride),start:0,count:0,sequence,saved,
      orbitSteps:0,groundSteps:0,lastUse:null,excluded:null,
      awaitingChoice:Object.keys(saved).length>0,idleSequence:0};
  }
  function closest(p) {
    let gap=Infinity, at=-1;
    for (let i=0;i<solids.length;i++) {
      const b=solids[i], h=distance(p,b.position)-contactRadius(b)-elevationAt(b,p);
      if (h<gap) {gap=h;at=i;}
    }
    return {gap,at};
  }
  function closeRock(p,margin){
    return rift&&nearRift(p,2*margin+1)&&riftClearance(p)<riftSkin+margin;
  }
  function clear(p,margin,except) {
    if(closeRock(p,margin))return false;
    for (let i=0;i<solids.length;i++) {
      const b=solids[i], c=b.position;
      if (b===except) continue;
      const d2=(p[0]-c[0])**2+(p[1]-c[1])**2+(p[2]-c[2])**2;
      if (d2<(contactCeiling(b)+margin)**2 && d2<(contactRadius(b)+elevationAt(b,p)+margin)**2) return false;
    }
    return true;
  }
  // Here gravity is exactly patched to the local two-body field. Bounding
  // both apsides proves clearance over the full conic without integrating a
  // second multi-minute orbit on the frame that commits the anchor.
  function orbit(s,b) {
    const p=s.position, v=s.velocity, c=b.position;
    const x=p[0]-c[0], y=p[1]-c[1], z=p[2]-c[2];
    const r2=x*x+y*y+z*z;
    if (r2>(b.radius+13)**2 || r2<(b.radius+.94)**2) return false;
    const r=Math.sqrt(r2), radial=(x*v[0]+y*v[1]+z*v[2])/r;
    const angular=r2*Math.max(0,dot(v,v)-radial*radial);
    const e=Math.sqrt((angular/(r*b.mu)-1)**2+angular*(radial/b.mu)**2);
    if (e>=.003) return false;
    const lo=angular/(b.mu*(1+e)), hi=angular/(b.mu*(1-e));
    return lo>=b.radius+.94 && hi<=b.radius+13 && hi-lo<.1;
  }
  function orbitClear(s,b) {
    return orbit(s,b) && solids.every(o=>o===b || distance(o.position,b.position)>contactCeiling(o)+b.radius+13);
  }
  function sample(s) {
    const h=s.history;
    while (h.count && s.tick-h.data[h.start*stride]>=cfg.historySeconds*stepHz) {
      h.start=(h.start+1)%capacity;
      h.count--;
    }
    if (s.landed && !h.awaitingChoice) {
      if (++h.groundSteps===cfg.landedTicks) {
        const b=index.get(s.landed);
        const point=anchor(s,'landed',b);
        point.normal=normal(s.position,b);
        h.saved.landed=point;
        s.safeRevision++;
      }
    } else h.groundSteps=0;
    let stable=null;
    if (!h.awaitingChoice && !s.landed && !s.sliding && !s.warning) {
      for(const b of planets) if (orbit(s,b)) {stable=b;break;}
    }
    if (stable?.id!==h.orbitBody || !stable) h.orbitSteps=0;
    h.orbitBody=stable?.id;
    if (stable && ++h.orbitSteps===cfg.orbitTicks && orbitClear(s,stable)) {
      h.saved.orbit=anchor(s,'orbit',stable);
      s.safeRevision++;
    }
    if (s.tick%period || s.landed || s.sliding || s.warning || s.recoveryFailed) return;
    // Never offer an in-flight high-speed drive state as an engine-off
    // checkpoint. Keep the previous safe pose until local flight resumes.
    if ((s.transit||s.transitRelease) && length(s.velocity)>cruiseSpeed) return;
    const nearest=closest(s.position);
    if (nearest.gap<cfg.clearance || closeRock(s.position,cfg.clearance) || !vector(s.position) || !vector(s.velocity)) return;
    const k=stride*((h.start+h.count)%capacity);
    h.data[k]=s.tick;
    h.data.set(s.position,k+1);
    h.data.set(s.velocity,k+4);
    h.data.set(s.quaternion,k+7);
    h.data[k+11]=++h.sequence;
    h.data[k+12]=nearest.at;
    h.count++;
    // Keep the full accident trail while the player chooses whether to
    // resume a previous flight. Passive spawn drift must never replace it.
    if (h.awaitingChoice) h.idleSequence=h.sequence;
    else s.safeRevision++;
  }
  function read(h,k) {
    return {...stamp,kind:'recent',phase:'free',tick:h.data[k],sequence:h.data[k+11],
      position:Array.from(h.data.subarray(k+1,k+4)),velocity:Array.from(h.data.subarray(k+4,k+7)),
      quaternion:Array.from(h.data.subarray(k+7,k+11)),bodyId:solids[h.data[k+12]]?.id ?? null};
  }
  const probe={position:[0,0,0],velocity:[0,0,0],engine:[0,0,0]};
  function validate(point,tick) {
    if (!vector(point.position) || !vector(point.velocity) || !vector(point.quaternion,4)) return 'non-finite';
    const b=index.get(point.bodyId);
    if (point.kind==='landed') {
      if (!b || !capability(b).surface || !vector(point.normal) || Math.abs(length(point.normal)-1)>1e-7 ||
          length(point.velocity)>1e-9) return 'support';
      const r=contactRadius(b,point.normal);
      const pad=b.position.map((v,j)=>v+r*point.normal[j]);
      // v0.10 landed anchors used the reference sphere. Lift that exact
      // legacy position at its saved latitude, never an arbitrary bad pad.
      if (distance(pad,point.position)>1e-6) {
        const legacy=b.position.map((v,j)=>v+contactRadius(b)*point.normal[j]);
        if (distance(legacy,point.position)>1e-6) {
          if(!hasRelief(b))return 'pad';
          // v0.11 already had relief. Only accept that exact prior
          // surface, even where erosion has lowered the new landmark.
          const h=legacyReliefHeight(b.id,point.normal);
          const oldPad=legacy.map((x,j)=>x+h*point.normal[j]);
          if(distance(oldPad,point.position)>1e-6)return 'pad';
        }
      }
      if (!clear(pad,0,b)) return 'pad';
      point.position=pad;
      return null;
    }
    if (point.kind==='orbit' && (!b || !capability(b).orbit || !orbitClear(point,b))) return 'orbit';
    if (!clear(point.position,point.kind==='recent' ? cfg.clearance : 0)) return 'clearance';
    for(let j=0;j<3;j++) {
      probe.position[j]=point.position[j];
      probe.velocity[j]=point.velocity[j];
    }
    probe.tick=tick;
    for(let i=0;i<cfg.forecastSeconds*stepHz;i++) {
      probe.tick++;
      if (move(probe)) return 'collision';
    }
    if (!vector(probe.position) || !vector(probe.velocity)) return 'diverged';
    if (point.kind==='recent' && !clear(probe.position,1)) return 'low-clearance';
    // A candidate just outside the 5 s horizon may still point directly
    // back into the same hazard. Reject this residual approach as well.
    if (point.kind==='recent' || point.kind==='spawn') {
      const v=probe.velocity, v2=dot(v,v), p=probe.position;
      if(rift&&riftRay(p,p.map((x,i)=>x+cfg.preferredAge*v[i]),riftSkin,true))return 'inbound';
      for (const b of solids) {
        const x=p[0]-b.position[0],y=p[1]-b.position[1],z=p[2]-b.position[2];
        const toward=-(x*v[0]+y*v[1]+z*v[2]);
        if (toward>0 && toward<v2*cfg.preferredAge &&
            (x*x+y*y+z*z-contactCeiling(b)**2)*v2<toward*toward) return 'inbound';
      }
    }
    return null;
  }
  function load(s,raw) {
    if (!Array.isArray(raw)) return;
    for(const p of raw.slice(0,3)) {
      if (!p || p.schema!==1 || p.layoutId!==layoutId || p.worldVersion!==stamp.worldVersion ||
          !['recent','landed','orbit'].includes(p.kind) || p.phase!==(p.kind==='landed'?'landed':'free') ||
          (!index.has(p.bodyId) && p.bodyId!==null) || !Number.isSafeInteger(p.tick) || p.tick<0 ||
          !Number.isSafeInteger(p.sequence) || p.sequence<0 || p.sequence>=Number.MAX_SAFE_INTEGER ||
          !vector(p.quaternion,4) || !vector(p.position) || !vector(p.velocity) ||
          Math.abs(Math.hypot(...p.quaternion)-1)>1e-6 || length(p.velocity)>cruiseSpeed+1e-6) {
        s.rejections.push('invalid-anchor');
        continue;
      }
      const a={...stamp,kind:p.kind,phase:p.phase,bodyId:p.bodyId,tick:p.tick,sequence:p.sequence,
        position:[...p.position],velocity:[...p.velocity],quaternion:p.quaternion.map(x=>x/Math.hypot(...p.quaternion))};
      if (a.kind==='landed' && vector(p.normal)) a.normal=[...p.normal];
      const reason=validate(a,s.tick);
      if (reason) {s.rejections.push(reason);continue;}
      s.history.saved[a.kind]=a;
      s.history.sequence=Math.max(a.sequence,s.history.sequence);
      s.history.awaitingChoice=true;
    }
  }
  function candidates(s,age,afterSequence=0) {
    const h=s.history, list=[];
    for (let i=h.count-1;i>=0;i--) {
      const k=((h.start+i)%capacity)*stride;
      if (h.data[k+11]<=afterSequence) break;
      const elapsed=s.tick-h.data[k];
      if (elapsed>=cfg.historySeconds*stepHz) break;
      if (elapsed>=age*stepHz && h.data[k+11]!==h.excluded && h.data[k+11]!==h.lastUse) list.push(k);
    }
    return list;
  }
  function recent(s) {
    const h=s.history, points=Object.values(h.saved).sort((a,b)=>b.sequence-a.sequence);
    for (const k of candidates(s,0,h.idleSequence).slice(0,3)) points.push(read(h,k));
    points.sort((a,b)=>b.sequence-a.sequence);
    for (const p of points) {
      if (p.sequence===h.lastUse || p.sequence===h.excluded) continue;
      const copy=structuredClone(p);
      if (!validate(copy,s.tick)) return copy;
    }
    return null;
  }
  function anchors(s) {
    const saved=structuredClone(s.history.saved);
    for (const k of candidates(s,0,s.history.idleSequence).slice(0,3)) {
      const p=read(s.history,k);
      if (!validate(p,s.tick)) {saved.recent=p;break;}
    }
    return Object.values(saved);
  }
  function trimmed(point,body) {
    if(body.kind==='rift')return {...point,velocity:[0,0,0]};
    const n=normal(point.position,body);
    const vr=dot(point.velocity,n);
    const v=point.velocity.map((x,j)=>x-vr*n[j]);
    const scale=Math.min(1,cfg.trimSpeed/Math.max(1e-9,length(v)));
    const velocity=v.map((x,j)=>x*scale+n[j]*cfg.escapeSpeed);
    return {...point,velocity};
  }
  function localVelocity(b,n,entry) {
    const velocity=n.map(x=>x*cfg.escapeSpeed);
    if (!(b.mu>0)) return velocity;
    // The specified +0.35 radial release alone falls back through the gas
    // floor in about nine seconds. Add just enough transverse speed to keep
    // the next Kepler periapsis above both media. Conservation of energy
    // and angular momentum gives vT² at the release radius r. No engine
    // input, continued thrust or collision grace period is involved.
    const r=contactRadius(b,n)+cfg.localHeight, peri=b.radius+cfg.safePeriapsis;
    const vt=Math.sqrt((cfg.escapeSpeed**2+2*b.mu*(1/peri-1/r))/((r/peri)**2-1));
    const along=dot(entry,n);
    let t=entry.map((v,j)=>v-n[j]*along);
    if(length(t)<1e-8) {
      // A head-on strike has no preferred tangent.
      t=Math.abs(n[0])<.9 ? [0,n[2],-n[1]] : [-n[2],0,n[0]];
    }
    const scale=Math.min(vt,cfg.trimSpeed)/length(t);
    return velocity.map((x,j)=>x+t[j]*scale);
  }
  function restore(s,b,n) {
    const event=s.contact, h=s.history;
    h.excluded=h.lastUse;
    h.orbitSteps=h.groundSteps=0;
    s.rejections=[];
    event.trials=0;
    function attempt(point,source,adjusted=false) {
      if (++event.trials>cfg.trials) throw new Error('Rescue budget exceeded');
      const reason=validate(point,s.tick);
      if (reason) {s.rejections.push(source+':'+reason);return null;}
      Object.assign(event,{source,velocityAdjusted:adjusted,sourceTick:point.tick,sampleTick:point.tick,
        sequence:point.sequence});
      h.lastUse=point.sequence;
      return point;
    }
    if (b && (event.kind==='hard' || event.kind==='pressure')) {
      const r=contactRadius(b,n)+cfg.localHeight;
      const local={kind:'local',position:b.position.map((x,j)=>x+n[j]*r),
        quaternion:s.quaternion.slice(),velocity:localVelocity(b,n,s.velocity)};
      const result=attempt(local,'local',true);
      if (result) return result;
    }
    if (b) {
      const ids=candidates(s,cfg.historyAge);
      const first=ids.length ? read(h,ids[0]) : null;
      const late=ids.find(k=>s.tick-h.data[k]>cfg.preferredAge*stepHz);
      if (first && s.tick-first.tick<=cfg.preferredAge*stepHz) {
        const result=attempt(first,'trail') || attempt(trimmed(first,b),'trail',true);
        if (result) return result;
      }
      // A narrow passage may not have room for a 2 u clearance sample.
      // Fall back to the nearer open mouth, never to an arbitrary radial
      // offset that could put the ship inside an adjacent slab.
      if(b.kind==='rift'){
        const position=distance(s.position,riftEntry)<=distance(s.position,riftExit)?riftEntry:riftExit;
        const result=attempt({kind:'local',position,velocity:[0,0,0],quaternion:s.quaternion.slice()},'local',true);
        if(result)return result;
      }
      for(const a of [h.saved.landed,h.saved.orbit,h.saved.recent]) {
        if (!a || a.sequence===h.excluded || a.sequence===h.lastUse || event.trials>=cfg.trials-2) continue;
        const other=index.get(a.bodyId);
        if (!other || (other.id!==b.id && (!b.group || b.group!==other.group))) continue;
        const result=attempt(structuredClone(a),a.kind==='recent'?'saved':a.kind);
        if (result) return result;
      }
      const older=late ?? ids[Math.floor(ids.length/2)];
      if (older!==undefined && (older!==ids[0] || late===older) && event.trials<cfg.trials-2) {
        const point=read(h,older);
        const result=attempt(point,'trail');
        if (result) return result;
        if(event.trials<cfg.trials-2) {
          const adjusted=attempt(trimmed(point,b),'trail',true);
          if (adjusted) return adjusted;
        }
      }
    }
    const initial={...spawn,kind:'spawn'};
    return attempt(initial,'spawn') || attempt({...initial,velocity:[0,0,0]},'spawn',true);
  }
  const oldest=h=>h.count ? h.data[h.start*stride] : null;
  return {history,sample,restore,oldest,recent,anchors,load,validate};
}
