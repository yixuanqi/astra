import {capability} from './catalog.mjs';
import {surfaceRegion} from './rover.mjs';

// Permanent survey identifiers. Never renumber an existing contact when
// sorting the chart or inserting new objects into the catalogue.
const serials = new Map([
  ['blue','001'],['belt','002'],['hole','003'],['rings','004'],['pulse','005'],
  ['veil','006'],['dawn','007'],['dusk','008'],['drift','009'],['ochre','010'],
]);
function identifier(id) {
  if (serials.has(id)) return 'ASTR-'+serials.get(id);
  // Extension objects can supply an opaque identifier before receiving a
  // permanent number. Never expose their internal ID as a search hint.
  let n=2166136261;
  for (const c of id) n=Math.imul(n^c.codePointAt(0),16777619);
  return 'ASTR-'+(n>>>0).toString(16).toUpperCase().padStart(8,'0');
}

const data = (type,access,fact)=>Object.freeze({type,access,fact});
const profiles=new Map([
  ['blue',data('海洋行星','可溅落 · 可环绕','云层下方有连续海面，浮筒可在水面展开。')],
  ['drift',data('流浪行星','可着陆 · 可环绕','低温冰层覆盖地表，极区可见极光。')],
  ['ochre',data('岩质行星','可着陆 · 可环绕','峡谷切开台地，岩壁两侧露出浅色矿层。')],
  ['rings',data('气态巨行星','可环绕 · 不可降落','冰环之间有空隙，深入云层会遭遇高压。')],
  ['hole',data('黑洞','可近观 · 不可降落','引力使背景星光弯折，越过捕获边界将失去控制。')],
  ['belt',data('碎星带','可穿越 · 不可降落','碎石沿倾斜的环面分布，近处的视差更明显。')],
  ['pulse',data('脉冲星','可飞掠 · 不可降落','两束辐射周期性扫过星空，远离高温核心。')],
  ['veil',data('发射星云','可穿越 · 不可降落','暗尘遮挡远处星光，穿过云心时信号会减弱。')],
  ['dawn',data('近双星主星','可飞掠 · 不可降落','外层气体正流向伴星，靠近星面会过热。')],
  ['dusk',data('近双星伴星','可飞掠 · 不可降落','星面温度高，近旁的物质流受双星引力影响。')],
]);
export function profile(body) {
  return profiles.get(body.id) ?? data('天体',capability(body).surface?'可着陆':'不可降落',body.phenomenon ?? '');
}

const stages=['未发现','已发现','已扫描','已调查','已深入探索'];
const initial=Object.freeze({seen:false,scanned:false,landed:false,samples:0,observations:0,level:0,stage:stages[0],points:0});
const observations=new Map([
  ['blue',['cloud','skim']],['drift',['aurora','skim']],['rings',['ring','pressure']],
  ['belt',['belt']],['veil',['dust']],['pulse',['beam']],['dawn',['eclipse','stream']],['hole',['tide']],
]);
const rewarded=new Set(['cloud','aurora','ring','beam','dust','belt']);
const prefix='astra:discovery:1:';
const tick=t=>Number.isSafeInteger(t) && t>=0;
const vector=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);

// Store first evidence in independent slots. Two tabs recording different
// discoveries cannot overwrite one another's progress or add the same TP
// twice. No mutable total or award amount is trusted from local storage.
export function createDiscovery(bodies,storage=()=>localStorage,events=globalThis) {
  const byId=new Map(bodies.map(b=>[b.id,b]));
  const codes=new Map(bodies.map(b=>[b.id,identifier(b.id)]));
  const evidence=new Map(), knowledge=new Map();
  const info=id=>knowledge.get(id) ?? initial;
  let revision=0, points=0, persistent=true;

  function decode(type,r) {
    const id=r?.id, body=byId.get(id);
    if (!body) return null;
    const base={type,id,key:type+':'+id};
    if (type==='see') return {...base,points:0};
    if (type==='land') {
      if (!capability(body).surface) return null;
      if (r.position==null && r.tick==null) return {...base,points:8};
    }
    if (!tick(r.tick)) return null;
    if (type==='sample') {
      if (!['blue','drift','ochre'].includes(id) || !capability(body).surface ||
          !vector(r.normal) || Math.abs(Math.hypot(...r.normal)-1)>1e-7) return null;
      const normal=Object.freeze(r.normal.slice());
      // Recompute the same region as the rover. Polar overrides are a sixth
      // sample class regardless of the zone underneath them.
      const {site,material,reading,detail,zone,lat,lon}=surfaceRegion(id,normal);
      const area=site==='极地浮冰海' || site==='极光雪带' ? 5 : zone;
      return {...base,key:base.key+':'+area,points:5,tick:r.tick,normal,site,material,reading,detail,lat,lon};
    }
    if (!vector(r.position)) return null;
    const entry={...base,tick:r.tick,position:Object.freeze(r.position.slice())};
    if (typeof r.layoutId==='string') entry.layoutId=r.layoutId;
    if (type==='land') return {...entry,points:8};
    if (type==='scan') return {...entry,points:4};
    if (type==='observe' && observations.get(id)?.includes(r.kind)) {
      return {...entry,kind:r.kind,key:base.key+':'+r.kind,points:rewarded.has(r.kind)?8:0};
    }
    return null;
  }

  function accept(item) {
    if (!item || evidence.has(item.key)) return;
    evidence.set(item.key,Object.freeze(item));
    const prev=info(item.id);
    const scanned=prev.scanned || item.type==='scan';
    const landed=prev.landed || item.type==='land';
    const samples=prev.samples+Number(item.type==='sample');
    const observed=prev.observations+Number(item.type==='observe');
    const level=samples>=2 || (scanned && observed>=2) ? 4 :
      landed || samples || (scanned && observed) ? 3 : scanned ? 2 : 1;
    knowledge.set(item.id,Object.freeze({seen:true,scanned,landed,samples,observations:observed,
      level,stage:stages[level],points:prev.points+item.points}));
    points+=item.points;
    revision++;
  }

  function restore(key) {
    if (evidence.has(key)) return;
    try {
      const db=storage(), raw=db.getItem(prefix+key);
      if (raw==null) return;
      let item;
      try {
        const saved=JSON.parse(raw);
        item=decode(saved?.type,saved);
      } catch { /* keep corrupt slots recoverable without trusting them */ }
      if (item?.key===key) accept(item);
      else db.setItem(prefix+key+':damaged',raw);
    } catch { persistent=false; }
  }

  function claim(type,record) {
    const item=decode(type,record);
    if (!item || evidence.has(item.key)) return 0;
    restore(item.key); // another tab can write before its storage event arrives
    if (evidence.has(item.key)) return 0;
    accept(item);
    try { storage().setItem(prefix+item.key,JSON.stringify(item)); }
    catch { persistent=false; }
    return item.points;
  }

  for (const b of bodies) {
    restore('see:'+b.id);
    restore('scan:'+b.id);
    for(const kind of observations.get(b.id) ?? []) restore('observe:'+b.id+':'+kind);
    if (capability(b).surface) {
      restore('land:'+b.id);
      for(let i=0;i<6;i++) restore('sample:'+b.id+':'+i);
    }
  }
  function onStorage(e) {
    if (e.key?.startsWith(prefix) && !e.key.endsWith(':damaged') && e.newValue!=null)
      restore(e.key.slice(prefix.length));
  }
  events.addEventListener?.('storage',onStorage);
  return {
    code:id=>codes.get(id) ?? 'ASTR-—',
    name:id=>info(id).scanned ? byId.get(id).name : codes.get(id) ?? 'ASTR-—',
    info,
    see:id=>info(id).seen ? 0 : claim('see',{id}),
    scan:record=>claim('scan',record),
    land(id,state) {
      // A restored ground anchor also has landed set. Only a new physical
      // landing (including a skim that came to rest) earns its own award.
      if (state && ((state.landed!==undefined && state.landed!==id) ||
          state.contact?.result==='rescue' || state.recoveryFailed)) return 0;
      return claim('land',{id,tick:state?.tick,position:state?.position});
    },
    sample:record=>claim('sample',record),
    observe:record=>claim('observe',record),
    importLegacy({records=[],observations=[],samples=[]}={}) {
      // Loading a parked ship or a past sample never awards a landing.
      for(const r of records) claim('scan',r);
      for(const o of observations) claim('observe',o);
      for(const s of samples) claim('sample',s);
    },
    get evidence(){return [...evidence.values()].filter(e=>e.type!=='see');},
    get points(){return points;},
    get revision(){return revision;},
    get persistent(){return persistent;},
    dispose(){events.removeEventListener?.('storage',onStorage);},
  };
}
