import {recoveryConfig} from './tuning.mjs';

// Each award is granted once for its own evidence, never for opening a panel.
export const legacyRewards = Object.freeze({ scan: 4, land: 8, sample: 5, pair: 12, experiment: 0 });

export function validateRewards(policy) {
  if (!policy || Object.keys(policy).length !== Object.keys(legacyRewards).length ||
      !Object.keys(legacyRewards).every(key => Object.hasOwn(policy, key) &&
        Number.isSafeInteger(policy[key]) && policy[key] >= 0)) {
    throw new TypeError('invalid workshop rewards');
  }
  return Object.freeze({ ...policy });
}

export const unit=v=>{
  const r=Math.hypot(...v);
  return v.map(x=>x/r);
};
// Define landmarks in fixed orthographic frames, never relative to the
// rover or the current landing site. East and north are tangent axes.
export function frame(n,radius) {
  const center=unit(n),[x,y,z]=center,s=Math.hypot(x,z);
  const east=[-z/s,0,x/s],north=[-x*y/s,s,-z*y/s];
  return {center,east,north,offset(u,v){
    const c=Math.sqrt(radius*radius-u*u-v*v);
    return center.map((k,i)=>(k*c+u*east[i]+v*north[i])/radius);
  }};
}

// The terrain code relies on fixed world scales. A new shape must declare
// its own surface contract, never inherit one just because the radius fits.
const presets = new Map([
  ['kiln', {kind:'rock', radius:5, limit:.39, material:1}],
  ['rime', {kind:'rogue', radius:4.5, limit:.38, material:2}],
  ['diamond',{kind:'rock', radius:4, limit:.38, material:5}],
  ['gold', {kind:'rock', radius:4, limit:.38, material:4}],
  ['shoal',{kind:'rock', radius:3.2, limit:.40, material:3}],
]);
const vector = v => Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
const positive = x => Number.isFinite(x) && x>0;
const label = s => typeof s==='string' && s.trim().length>0;
const distance = (a,b) => Math.hypot(...a.map((v,i)=>v-b[i]));

// Compile authored data once. Only the ordinary, flat flight body enters
// the physics catalogue. Region numbers also identify historic save slots.
export function createWorkshop(definitions,base,systems,permanent){
  const byId=new Map(base.map(b=>[b.id,b])), serials=new Set(permanent.values());
  // Survey, flight and instrument records share this namespace.
  const reserved=new Set(['space','signal',...systems.map(s=>s.id)]);
  const entries=new Map(), sites=[];
  for(const {body,serial,profile,rewards,regions} of definitions){
    const id=body?.id;
    const check=(condition,key)=>{
      if(!condition)throw new TypeError('workshop '+id+' / '+key);
    };
    check(typeof id==='string' && /^[a-z][a-z0-9-]*$/.test(id) && !byId.has(id) &&
      !reserved.has(id) && !Object.hasOwn(Object.prototype,id),'id');
    check(typeof serial==='string' && /^\d{3}$/.test(serial) && serial!=='000' && !serials.has(serial),'serial');
    const system=systems.find(s=>s.id===body.system);
    check(system && byId.get(body.system)?.kind==='star','system');
    const parent=byId.get(body.parent);
    check(system.planets?.includes(body.parent) && parent?.kind==='giant' && parent.system===system.id,'parent');
    const shape=presets.get(profile);
    check(shape?.material,'material profile');
    check(body.kind===shape.kind && body.radius===shape.radius && positive(body.mu) &&
      positive(body.scanRange) && body.scanRange>body.radius+shape.limit && !body.generated,'physics');
    check(vector(body.axis) && positive(Math.hypot(...body.axis)),'axis');
    // Historical home layouts can shift a generated port. Resolve the offset once,
    // keeping both the terrain's approach vector and a fixed inertial centre.
    const {offset,...identity}=body;
    const clearance=body.radius+shape.limit+recoveryConfig.contact;
    check(vector(offset) && !Object.hasOwn(body,'position') && Math.hypot(...offset)<600 &&
      Math.hypot(...offset)>clearance,'position');
    const position=system.position.map((x,i)=>x+offset[i]);
    for(const b of byId.values()){
      const other=entries.get(b.id);
      const limit=other?other.limit+recoveryConfig.contact:0;
      check(distance(b.position,position)>clearance+(b.radius||0)+limit,'position '+b.id);
    }
    for(const field of ['name','signal','type','phenomenon','note'])check(label(body[field]),field);
    check(/^#[a-f0-9]{6}$/i.test(body.color),'color');
    let policy;
    try{policy=validateRewards(rewards)}catch{check(false,'rewards')}
    check(Array.isArray(regions) && regions.length===5,'regions');
    const zones=[];
    for(const region of regions){
      const kind=region?.kind;
      check(Number.isInteger(kind) && kind>=0 && kind<5 && !zones[kind],'region.kind '+kind);
      const {name,sample,detail,guide,resource,normal}=region;
      check([name,sample,detail,guide].every(label),'region '+kind);
      if(kind>=2){
        check(label(resource),'resource '+kind);
        check(vector(normal) && Math.abs(Math.hypot(...normal)-1)<1e-6 &&
          zones.every(z=>!z.normal || distance(z.normal,normal)*body.radius>.56),'normal '+kind);
      }else check(!normal && !resource,'site '+kind);
      zones[kind]=Object.freeze({name,sample,detail,guide,resource,normal:kind>=2?Object.freeze([...normal]):null});
    }
    // Reordering the source must not reorder the cited transects in a verdict.
    for(const kind of [2,3,4]){
      const {name,normal}=zones[kind];
      sites.push(Object.freeze({id,kind,name,normal}));
    }
    const world=Object.freeze({...identity,satellite:true,group:id,lightFrom:body.system,
      axis:Object.freeze([...body.axis]),position:Object.freeze(position)});
    byId.set(id,world);
    serials.add(serial);
    entries.set(id,Object.freeze({body:world,serial,profile,rewards:policy,regions:Object.freeze(zones),
      limit:shape.limit,material:shape.material}));
  }
  return Object.freeze({
    bodies:Object.freeze(Array.from(entries.values(),e=>e.body)),
    sites:Object.freeze(sites),
    get:id=>entries.get(id),
    profile:id=>entries.get(id)?.profile??id,
    rewards:id=>entries.get(id)?.rewards??legacyRewards,
  });
}
