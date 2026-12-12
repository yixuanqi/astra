const key = 'astra:aurora:1';
const trailKey = 'astra:trail:1';
const finitePoint = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
function valid(r) {
  return r && typeof r.id === 'string' && Number.isSafeInteger(r.tick) && r.tick >= 0 && finitePoint(r.position);
}

export function createJournal(bodies, storage = () => localStorage) {
  const known = new Set(bodies.map(b=>b.id));
  let persistent = true;
  function read(name) {
    const raw = storage().getItem(name);
    if (raw === null) return [];
    try {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data;
    } catch { /* preserve unreadable data before a future write */ }
    storage().setItem(name+':damaged',raw);
    return [];
  }
  const index = new Map();
  function merge(records) {
    for (const r of records) if (valid(r) && !index.has(r.id)) index.set(r.id,r);
  }
  try { merge(read(key)); } catch { persistent = false; }
  const records = [...index.values()].filter(r=>known.has(r.id));
  function save(current) {
    try {
      merge(read(key));
      merge(current);
      storage().setItem(key,JSON.stringify([...index.values()].map(r=>({version:'0.3.0',...r}))));
      persistent = true;
    } catch { persistent = false; }
  }
  let trail = [];
  try { trail = read(trailKey).filter(p=>p === null || finitePoint(p)).slice(-511); } catch { /* optional */ }
  let lastTick = -Infinity, recovery = -1, dirty = false;
  function sample(s) {
    const last = trail.at(-1);
    if (s.recoveries === recovery) {
      if (s.tick-lastTick < 30 || (last && Math.hypot(s.position[0]-last[0],s.position[1]-last[1],s.position[2]-last[2])<.45)) return;
    } else if (last) trail.push(null);
    recovery = s.recoveries;
    lastTick = s.tick;
    trail.push(s.position.slice());
    if (trail.length>512) trail.splice(0,trail.length-512);
    dirty = true;
  }
  function flush() {
    if (!dirty) return;
    try { storage().setItem(trailKey,JSON.stringify(trail)); dirty = false; } catch { /* memory only */ }
  }
  return {records,save,trail,sample,flush,get persistent(){return persistent;}};
}
