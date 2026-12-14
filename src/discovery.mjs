import {capability} from './catalog.mjs';
import {surfaceRegion} from './rover.mjs';

// Permanent survey identifiers. Never renumber an existing contact when
// sorting the chart or inserting new objects into the catalogue.
const serials = new Map([
  ['blue','001'],['belt','002'],['hole','003'],['rings','004'],['pulse','005'],
  ['veil','006'],['dawn','007'],['dusk','008'],['drift','009'],['ochre','010'],
  ['cinder','011'],['amber','012'],['frost','013'],['prism','014'],
  ['gloam','015'],['dune','016'],['caldera','017'],['brine','018'],
  ['kiln','019'],['rime','020'],['shoal','021'],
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
  ['gloam',data('尘幕恒星','可飞掠 · 不可降落','暗尘遮住了大部分可见光，红外波段能分辨周围的三颗行星。')],
  ['dune',data('风沙行星','可着陆 · 可环绕','沿沙垄寻找赤铁细砂，背风洼地和岩廊中留着风向改变的痕迹。')],
  ['caldera',data('火山行星','可着陆 · 可环绕','穿过暗色平原，在火口与柱台对比不同冷却条件下形成的岩层。')],
  ['brine',data('盐湖行星','可着陆 · 可环绕','退水阶地上留下层纹石膏。雾心盐湖的盐壳可以承载探测车。')],
  ['cinder',data('橙红恒星','可飞掠 · 不可降落','烬红星的热谱在长波一侧最亮。绕开高温星面，可前往邻近的珀沙星。')],
  ['amber',data('沙漠行星','可着陆 · 可环绕','沿琥珀沙海的风纹行驶。长壁背风侧和镜盐洼地会留下截然不同的样本。')],
  ['frost',data('蓝白恒星','可飞掠 · 不可降落','星光中短波成分强，附近晶潮星的晶脊在光照下会显出多重亮边。')],
  ['prism',data('晶冰行星','可着陆 · 可环绕','沿弦光冰原寻找六棱晶脊，驾驶时提早制动。冰井深处可取到蓝冰。')],
  ['blue',data('海洋行星','可溅落 · 可环绕','月牙环礁的缺口通往潟湖。探测车登岸后会收起浮筒，在沙滩上减速。')],
  ['drift',data('流浪行星','可着陆 · 可环绕','冰脊间有分叉的冰裂隙和阶状冰台。横穿光滑的冰隙时，车轮容易侧滑。')],
  ['ochre',data('岩质行星','可着陆 · 可环绕','峡谷岩壁露出浅色矿层。比较余烬火山与星落盆地的坑缘，留意山腰的熔流槽。')],
  ['rings',data('气态巨行星','可环绕 · 不可降落','冰环之间有空隙，深入云层会遭遇高压。')],
  ['hole',data('黑洞','可近观 · 不可降落','引力使背景星光弯折，越过捕获边界将失去控制。')],
  ['belt',data('碎星带','可穿越 · 不可降落','碎石沿倾斜的环面分布，近处的视差更明显。')],
  ['pulse',data('脉冲星','可飞掠 · 不可降落','两束辐射周期性扫过星空，远离高温核心。')],
  ['veil',data('发射星云','可穿越 · 不可降落','暗尘遮挡远处星光，穿过云心时信号会减弱。')],
  ['dawn',data('近双星主星','可飞掠 · 不可降落','外层气体正流向伴星，靠近星面会过热。')],
  ['dusk',data('近双星伴星','可飞掠 · 不可降落','星面温度高，近旁的物质流受双星引力影响。')],
]);
export function profile(body) {
  if(body.satellite)return data(body.type,'可着陆 · 可放车调查',body.note);
  if(body.generated)return body.kind==='giant'?
    data(body.ring?'环带气态巨行星':'气态巨行星','可环绕 · 无固体表面',body.note):
    data('银河恒星','可飞掠 · 不可降落',body.note);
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

// The game and single-save transfers share the same finite set of slots.
export function* discoverySlots(bodies){
  for(const b of bodies){
    yield 'see:'+b.id;
    yield 'scan:'+b.id;
    for(const kind of observations.get(b.id)??[])yield 'observe:'+b.id+':'+kind;
    if(capability(b).surface){
      yield 'land:'+b.id;
      for(let i=0;i<6;i++)yield 'sample:'+b.id+':'+i;
    }
  }
}

// Store first evidence in independent slots. Two tabs recording different
// discoveries cannot overwrite one another's progress or add the same TP
// twice. No mutable total or award amount is trusted from local storage.
export function createDiscovery(bodies,storage=()=>localStorage,events=globalThis) {
  const byId=new Map(bodies.map(b=>[b.id,b]));
  const codes=new Map(bodies.map(b=>[b.id,identifier(b.id)]));
  const evidence=new Map(), knowledge=new Map(),sampleBytes=new Map();
  let sampleRevision=0;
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
      if ((!body.satellite&&!['blue','drift','ochre','amber','prism','dune','caldera','brine'].includes(id)) || !capability(body).surface ||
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

  function describe(item) {
    const prev=info(item.id);
    const scanned=prev.scanned || item.type==='scan';
    const landed=prev.landed || item.type==='land';
    const samples=prev.samples+Number(item.type==='sample');
    const observed=prev.observations+Number(item.type==='observe');
    const level=samples>=2 || (scanned && observed>=2) ? 4 :
      landed || samples || (scanned && observed) ? 3 : scanned ? 2 : 1;
    knowledge.set(item.id,Object.freeze({seen:true,scanned,landed,samples,observations:observed,
      level,stage:stages[level],points:prev.points+item.points}));
  }
  function accept(item) {
    if (!item || evidence.has(item.key)) return;
    evidence.set(item.key,Object.freeze(item));
    describe(item);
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
      if (item?.key===key) {
        accept(item);
        if(item.type==='sample')sampleBytes.set(key,raw);
      }
      else db.setItem(prefix+key+':damaged',raw);
    } catch { persistent=false; }
  }

  function claim(type,record) {
    const item=decode(type,record);
    if (!item || evidence.has(item.key)) return 0;
    restore(item.key); // another tab can write before its storage event arrives
    if (evidence.has(item.key)) return 0;
    accept(item);
    try {
      const raw=JSON.stringify(item);
      storage().setItem(prefix+item.key,raw);
      if(item.type==='sample')sampleBytes.set(item.key,raw);
    }
    catch { persistent=false; }
    return item.points;
  }

  // A sample backs both a funded B1 measurement and later images. Another
  // tab can replace it before its storage event reaches the lab. Rebuild
  // only the affected planet and keep session-only findings on quota errors.
  function refreshSamples(){
    if(persistent&&sampleBytes.size)try{
      const db=storage();
      for(const [key,raw] of [...sampleBytes]){
        if(db.getItem(prefix+key)===raw)continue;
        const removed=evidence.get(key);
        sampleBytes.delete(key);
        evidence.delete(key);
        points-=removed.points;
        knowledge.delete(removed.id);
        for(const item of evidence.values())if(item.id===removed.id)describe(item);
        sampleRevision++;revision++;
        restore(key);
      }
    }catch{persistent=false}
    return sampleRevision;
  }
  for(const key of discoverySlots(bodies))restore(key);
  function onStorage(e) {
    if(e.key===null){refreshSamples();return}
    if(!e.key?.startsWith(prefix)||e.key.endsWith(':damaged'))return;
    const key=e.key.slice(prefix.length);
    if(key.startsWith('sample:'))refreshSamples();
    if(e.newValue!=null||key.startsWith('sample:'))restore(key);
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
    refreshSamples,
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
