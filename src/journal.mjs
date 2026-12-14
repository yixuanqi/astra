import {layoutId,capability,systemAt} from './catalog.mjs';
import {flightConfig} from './tuning.mjs';

const key = 'astra:aurora:1', oldTrailKey = 'astra:trail:1', trailKey = 'astra:trail:2';
const safeKey = 'astra:safe:1', observationKey = 'astra:observations:1';
const worldVersion = '0.4.0', limit = 512;
const vector = (v,n=3) => Array.isArray(v) && v.length===n && v.every(Number.isFinite);
const integer = n => Number.isSafeInteger(n) && n>=0;
const valid = r => r && typeof r.id==='string' && integer(r.tick) && vector(r.position);
const point = p => vector(p) ? p : null;

// Only copy the fields needed to reconstruct a pose. The simulator checks
// clearance, supported landings and the swept trajectory before restoring.
function decodeAnchors(values,byId) {
  const result = [];
  for (const a of values) {
    if (!a || a.schema!==1 || a.layoutId!==layoutId || a.worldVersion!==worldVersion ||
      !integer(a.tick) || !integer(a.sequence) || !vector(a.position) || !vector(a.velocity) ||
      !vector(a.quaternion,4) || Math.abs(Math.hypot(...a.quaternion)-1)>1e-6 ||
      Math.hypot(...a.velocity)>flightConfig.cruiseSpeed+1e-6) continue;
    const {kind,phase,bodyId,tick,sequence} = a, body = byId.get(bodyId);
    if (bodyId!==null && !body || !['recent','orbit','landed'].includes(kind) ||
      result.some(r=>r.kind===kind) || phase!==(kind==='landed'?'landed':'free')) continue;
    const clean = {schema:1,worldVersion,layoutId,kind,phase,bodyId,tick,sequence,
      position:a.position.slice(),velocity:a.velocity.slice(),quaternion:a.quaternion.slice()};
    if (kind==='orbit' && (!body || !capability(body).orbit)) continue;
    if (kind==='landed') {
      if (!body || !capability(body).surface || !vector(a.normal) ||
        Math.abs(Math.hypot(...a.normal)-1)>1e-6 || Math.hypot(...a.velocity)>1e-6) continue;
      clean.normal = a.normal.slice();
    }
    result.push(clean);
  }
  return result;
}

export function createJournal(bodies, storage = () => localStorage, onObservation) {
  const byId = new Map(bodies.map(b=>[b.id,b]));
  let persistent = true;
  function read(name) {
    const fallback = name===trailKey ? {layoutId,points:[]} : [];
    try {
      const raw = storage().getItem(name);
      if (raw===null) return fallback;
      try {
        const value = JSON.parse(raw);
        if (name===trailKey ? typeof value?.layoutId==='string' && Array.isArray(value.points) :
          Array.isArray(value)) return value;
      } catch { /* preserve malformed JSON */ }
      storage().setItem(name+':damaged',raw);
    } catch { persistent = false; }
    return fallback;
  }
  function write(name,value) {
    try { storage().setItem(name,JSON.stringify(value)); }
    catch { persistent = false; }
  }
  const index = new Map(), sightings = new Map();
  function merge(records,fresh=false) {
    for (const r of records) if (valid(r) && !index.has(r.id)) {
      // Existing records (including future IDs) are never relabelled as B1.
      const added = fresh && !r.version && !r.layoutId;
      index.set(r.id,{...(added ? {version:worldVersion,layoutId} : {}),...r,position:r.position.slice()});
    }
  }
  function mergeSightings(records) {
    for (const r of records) if (valid(r) && typeof r.kind==='string') {
      const name = r.id+'/'+r.kind;
      if (!sightings.has(name)) sightings.set(name,r);
    }
  }
  merge(read(key));
  mergeSightings(read(observationKey));
  // Recover a missing legacy entry from an independently saved finding.
  // Never import points, derived keys or a replacement layout for old data.
  function restoreEvidence(evidence) {
    for (const {type,id,tick,position,kind,layoutId} of evidence) {
      const record={id,tick,position,layoutId};
      if (type==='scan') merge([record]);
      if (type==='observe') mergeSightings([{...record,kind}]);
    }
  }
  const records = ()=>[...index.values()].filter(r=>byId.has(r.id));
  function save(current) {
    merge(read(key)); // another tab may already have discovered this object
    merge(current,true);
    write(key,[...index.values()]);
  }
  const legacy = read(oldTrailKey).map(point);
  const saved = read(trailKey);
  const trail = saved.layoutId===layoutId ? saved.points.slice(-limit).map(point) : [];
  const history = [];
  const previous = Array.isArray(saved.history) ? saved.history.slice() : [];
  if (saved.layoutId!==layoutId) previous.unshift(saved);
  for (const h of previous) {
    if (typeof h?.layoutId==='string' && Array.isArray(h.points) && h.points.length)
      history.push({layoutId:h.layoutId,points:h.points.slice(-limit).map(point)});
  }
  const anchors = decodeAnchors(read(safeKey),byId);
  let lastTick = -Infinity, recovery = -1, dirty = false, observed = false, safeDirty = false;
  function saveAnchors(values) {
    anchors.splice(0,anchors.length,...decodeAnchors(values,byId));
    safeDirty = true;
  }
  function observe(s,id,kind) {
    const name = id+'/'+kind;
    if (sightings.has(name) || !byId.has(id)) return;
    sightings.set(name,{id,kind,tick:s.tick,position:s.position.slice(),layoutId,version:worldVersion});
    onObservation?.(sightings.get(name));
    observed = true;
  }
  const phenomena = [
    ['cloud','blue','cloud'],['aurora','drift','aurora'],['ring','rings','ring'],
    ['pressure','rings','pressure'],['beam','pulse','beam'],['eclipse','dawn','eclipse'],
    ['stream','dawn','stream'],['dust','veil','dust'],['belt','belt','belt'],['tide','hole','tide'],
  ];
  function sample(s) {
    // Prefer the exact first physical sample, even if the latest frame shows
    // a different region after a high-speed pass or an incident.
    if (s.environment) for (const [field,id,kind] of phenomena) {
      const sample=s.fields?.[field];
      if (sample?.seenTick) {
        if (!sightings.has(id+'/'+kind))
          observe({tick:sample.seenTick,position:[sample.x,sample.y,sample.z]},id,kind);
        continue;
      }
      if (id==='rings'&&(s.environment.generatedGiant||systemAt(s.position).generated))continue;
      if (field==='cloud' && !(s.peaks?.atmosphere || s.environment.atmosphere)) continue;
      if ((s.peaks?.[field] ?? s.environment[field])>.2) observe(s,id,kind);
    }
    if (s.sliding) observe(s,s.sliding,'skim');
    const last = trail.at(-1);
    if (s.recoveries===recovery) {
      if (s.tick-lastTick<30 || (last && Math.hypot(s.position[0]-last[0],s.position[1]-last[1],s.position[2]-last[2])<.45)) return;
    } else if (last) trail.push(null);
    recovery = s.recoveries;
    lastTick = s.tick;
    trail.push(s.position.slice());
    if (trail.length>limit) trail.splice(0,trail.length-limit);
    dirty = true;
  }
  function flush() {
    if (dirty) {
      let remaining = limit-trail.length;
      for (const segment of history) {
        if (segment.points.length>remaining) segment.points.splice(0,segment.points.length-remaining);
        remaining -= segment.points.length;
      }
      write(trailKey,{layoutId,points:trail,history:history.filter(h=>h.points.length)});
      dirty = false;
    }
    if (observed) {
      mergeSightings(read(observationKey));
      write(observationKey,[...sightings.values()]);
      observed = false;
    }
    if (safeDirty) { write(safeKey,anchors); safeDirty = false; }
  }
  return {get records(){return records();},save,restoreEvidence,trail,sample,flush,anchors,saveAnchors,
    get history(){return legacy.length ? [{layoutId:'旧布局',points:legacy},...history] : history;},
    get observations(){return [...sightings.values()].filter(r=>byId.has(r.id));},
    get persistent(){return persistent;}};
}
