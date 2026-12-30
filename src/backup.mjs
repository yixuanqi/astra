// Single-save transfers. Only the finite set of keys the game actually
// understands can cross an origin boundary, including during crash recovery.
import {version} from './version.mjs';
import {flightGalaxy as bodies,flightSystems,layoutId,sector} from './catalog.mjs';
import {flightConfig} from './tuning.mjs';
import {createFlightSession} from './flight.mjs';
import {createJournal} from './journal.mjs';
import {createDiscovery,discoverySlots} from './discovery.mjs';
import {createResearch,researchPrefix as lab,researchSlots} from './research.mjs';
import {createRover} from './rover.mjs';
import {createFieldGuide} from './field-guide.mjs';
import {createWaypointLog} from './flight-lab.mjs';
import {allFieldSites,remoteFieldSites} from './field-research.mjs';
import {skyTargets,bands} from './deep-space.mjs';
import {strataKeys,strataPrefix} from './strata.mjs';
import {microKeys,microPrefix} from './micro.mjs';
import {satelliteKeys,satellitePrefix} from './satellite-science.mjs';
import {iceKeys,icePrefix} from './ice-core.mjs';
import {originKeys} from './origin.mjs';
import {metalKeys,metalTech} from './gold-science.mjs';
import {ancientKeys} from './ancient.mjs';
import {reception} from './galactic-survey.mjs';
import {riftKeys,validRiftRecord} from './rift-study.mjs';
import {outpostKey} from './outposts.mjs';

export const backupLimit=2*1024*1024;
const scans='astra:aurora:1',observations='astra:observations:1',safe='astra:safe:1';
const trail='astra:trail:2',legacy='astra:trail:1',specimens='astra:specimens:1';
const sections='astra:geosections:1',waypoints='astra:waypoints:1:'+layoutId;
const discovery='astra:discovery:1:',arrival='astra:arrivals:1:'+layoutId+':';
const deep=lab+'deep:'+layoutId+':',survey=lab+'survey:'+layoutId+':';
const light=survey+'light:'+sector.seed+':',latest=lab+'N2:rings:latest';
const beforeCompanions=['0.20.0','0.20.1','0.21.0','0.22.0','0.23.0','0.24.0','0.24.1'];
const beforeChapter=[...beforeCompanions,'0.24.2','0.24.3'];
const beforeMetal=[...beforeChapter,'0.25.0'];
const beforeDiamond=[...beforeMetal,'0.26.0'];
const beforeRift=[...beforeDiamond,'0.27.0'];
const beforeOrigin=[...beforeRift,'0.28.0','0.29.0'];
const chapterKeys=Object.values(ancientKeys),originSlots=Object.values(originKeys);
const owned=new Set([
  scans,observations,safe,trail,legacy,specimens,sections,waypoints,outpostKey,
  ...Array.from(discoverySlots(bodies),k=>discovery+k),
  lab+'installed',lab+'field:migrated',latest,...researchSlots.map(k=>lab+k),
  ...allFieldSites.flatMap(s=>['sample','section'].map(t=>lab+'field:'+s.key+':'+t)),
  ...remoteFieldSites.map(s=>lab+'refined:'+s.key),
  ...strataKeys,...microKeys,...iceKeys,...originSlots,...satelliteKeys,...chapterKeys,...metalKeys,...riftKeys,
  deep+'bearing',deep+'near',deep+'case',survey+'first',
  ...skyTargets.flatMap(t=>bands.map(b=>deep+t.id+':'+b.id)),
  ...flightSystems.slice(1).flatMap(s=>[arrival+s.id,survey+'entry:'+s.id]),
  ...sector.systems.flatMap(s=>[light+s.id,light+s.id+':fit'])
]);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const tick=t=>Number.isSafeInteger(t)&&t>=0;
const size=s=>new TextEncoder().encode(s).length;
const invalid='存档记录损坏或缺少必要证据，请选择完整的备份。';
function check(condition,reason=invalid){if(!condition)throw Error(reason)}
function parse(text){
  try{return JSON.parse(text)}
  catch{throw Error('无法读取 JSON，文件可能已截断。')}
}
function inspect(v,depth=0,source=version){
  if(beforeRift.includes(source)&&typeof v==='string'){
    const parts=v.split(':');
    check(!parts.includes('rift')&&(!beforeDiamond.includes(source)||!parts.includes('diamond'))&&
      (!beforeMetal.includes(source)||!parts.includes('gold')));
  }
  check(depth<14);
  if(typeof v==='number')check(Number.isFinite(v));
  if(!v||typeof v!=='object')return;
  for(const [name,value] of Object.entries(v)){
    check(!['__proto__','prototype','constructor','balance','spent','earned','tp','reward','cost'].includes(name));
    inspect(value,depth+1,source);
  }
}
// Authored additions are the only change to the flight catalogue in these
// save versions. Validate every checkpoint against its original world first.
function originalBodies(source){
  if(!beforeDiamond.includes(source))return bodies;
  if(beforeCompanions.includes(source))return bodies.filter(b=>!b.satellite);
  return bodies.filter(b=>b.id!=='diamond'&&(!beforeMetal.includes(source)||b.id!=='gold'));
}
function validateJournal(data,journal,source){
  for(const k of [scans,observations])if(k in data){
    check(Array.isArray(data[k])&&data[k].every(r=>typeof r?.id==='string'&&tick(r.tick)&&
      vector(r.position)&&(k===scans||typeof r.kind==='string')));
  }
  const line=p=>Array.isArray(p)&&p.every(v=>v===null||vector(v));
  if(legacy in data)check(line(data[legacy]));
  if(trail in data){
    const t=data[trail];
    check(t?.layoutId===layoutId&&line(t.points)&&t.points.length<=512&&
      (t.history===undefined||Array.isArray(t.history)&&t.history.every(h=>
        typeof h?.layoutId==='string'&&line(h.points))));
  }
  if(safe in data){
    const anchors=journal.anchors;
    check(Array.isArray(data[safe])&&anchors.length===data[safe].length&&
      data[safe].every((p,i)=>Object.keys(p).every(k=>Object.hasOwn(anchors[i],k))));
    const simulate=(bodies,rift=true)=>createFlightSession({...flightConfig,bodies,layoutId,anchors,rift}).safeAnchors();
    check(simulate(originalBodies(source),!beforeRift.includes(source)).length===anchors.length,'安全航迹无法恢复，请检查存档。');
    // The collision catalog is unchanged since v0.28, including the ridge.
    if(!beforeRift.includes(source))return data[safe];
    // Journal decoding already enforces one point per kind. Keep original
    // order and values, including quaternions before solver normalization.
    const usable=new Set(simulate(bodies).map(a=>a.kind));
    return data[safe].filter(a=>usable.has(a.kind));
  }
  return [];
}

// Run the ordinary migration, instrument purchases, awards and transfer
// ledger in private memory. No live writes, observers, or Web Locks here.
function replay(data,source=version){
  check(object(data)&&Object.keys(data).length>0,'这份备份没有可恢复的记录。');
  const db=new Map(),read=new Set();
  for(const [k,r] of Object.entries(data)){
    check(owned.has(k),'备份含有不支持的存储项。');
    check(r!==null);
    inspect(k,0,source);
    inspect(r,0,source);
    db.set(k,JSON.stringify(r));
  }
  let damaged=false;
  const storage=()=>({
    getItem(k){read.add(k);return db.get(k)??null},
    setItem(k,v){if(!owned.has(k))damaged=true;else db.set(k,v)}
  });
  let sightings=0;
  for(const key of riftKeys)if(Object.hasOwn(data,key)){
    check(!beforeRift.includes(source)&&validRiftRecord(key,JSON.parse(storage().getItem(key))));
    sightings++;
  }
  const d=createDiscovery(bodies,storage,{}),journal=createJournal(bodies,storage);
  const anchors=validateJournal(data,journal,source);
  const skippedAnchors=journal.anchors.length-anchors.length;
  if(skippedAnchors)db.set(safe,JSON.stringify(anchors));
  journal.restoreEvidence(d.evidence);
  const rover=createRover(bodies,storage),guide=createFieldGuide(storage),log=createWaypointLog(storage);
  check(journal.persistent&&rover.persistent&&guide.persistent&&log.persistent);
  if(specimens in data)check(Array.isArray(data[specimens])&&rover.samples.length===data[specimens].length);
  if(sections in data)check(Array.isArray(data[sections])&&guide.entries.length===data[sections].length);
  if(waypoints in data){
    const {points,selected}=data[waypoints];
    check(Array.isArray(points)&&log.points.length===points.length&&
      (selected===undefined||log.current?.number===selected));
  }
  d.importLegacy({records:journal.records,observations:journal.observations,samples:rover.samples});
  const r=createResearch(d,storage,{},null,{sections:guide.entries,samples:rover.samples});
  check(!damaged&&r.persistent&&Object.keys(data).every(k=>read.has(k)));
  check(JSON.stringify(data[lab+'installed']??[])===JSON.stringify(r.installed),'设备缺少前置研究或科技点不足。');
  const {readings,solved}=r.strata.file;
  const micro=r.micro.file;
  const particles=new Set(micro.observations.map(o=>microPrefix+o.key+':'+o.particle));
  const ice=r.ice.file;
  // A key may have been inspected but rejected by the dependency replay.
  // Count only records that the player can still see after reloading.
  const iceRecords=new Set([
    ...ice.cores.map(c=>icePrefix+'core:'+c.depth),
    ...ice.views.map(v=>icePrefix+'view:'+v.depth)
  ]);
  if(ice.marked!==null)iceRecords.add(icePrefix+'mark');
  if(ice.solved)iceRecords.add(icePrefix+'case');
  if(ice.linked)iceRecords.add(icePrefix+'link');
  const origin=r.origin.file;
  for(const key of originSlots)if(Object.hasOwn(data,key)){
    check(!beforeOrigin.includes(source)&&r.origin.owns(key));
  }
  const chapter=r.ancient.file;
  const chapterRecords={
    [ancientKeys.plan]:!!chapter.plan,[ancientKeys.prior]:!!chapter.prior,
    [ancientKeys.sample]:!!chapter.sample,[ancientKeys.case]:chapter.solved
  };
  for(const key of chapterKeys)if(Object.hasOwn(data,key))check(chapterRecords[key]);
  for(const key of metalKeys)if(Object.hasOwn(data,key))check(r.metals.owns(key));
  const facts=new Map(d.evidence.map(e=>[discovery+e.key,e]));
  const results=new Map(r.evidence.map(e=>[lab+e.tech+':'+(e.site??e.sample??e.id),e]));
  for(const [k,v] of Object.entries(data)){
    if(!k.startsWith(discovery)&&![latest,waypoints,trail].includes(k))check(v.points===undefined);
    if(k.startsWith(discovery)){
      const item=facts.get(k);
      check((v.key===undefined||v.key===k.slice(discovery.length))&&(v.points===undefined||v.points===(item?.points??0)));
      if(v.type==='see')check(Object.keys(v).every(name=>['type','id','key','points'].includes(name)));
      if(v.layoutId!==undefined&&v.layoutId!==layoutId){
        // A migrated scan may carry its historical coordinates, but a new
        // observation cannot introduce a second active layout.
        const old=v.type==='scan'?data[scans]:v.type==='observe'?data[observations]:null;
        check(old?.some(e=>e.id===v.id&&e.layoutId===v.layoutId&&e.tick===v.tick));
      }
    }
    if(k.startsWith(arrival))check(r.sky.arrivals.has(k.slice(arrival.length)));
    if(k.startsWith(light)){
      const detector=reception(sector.systems.find(s=>s.id===v.id));
      check((!detector||r.has(detector))&&r.sky.spectrum(v.id));
    }
    if(k.startsWith(deep)&&(k.endsWith(':ir')||k.endsWith(':radio')))check(r.has('S3'));
    if(k.startsWith(deep+'gloam:'))check(r.sky.status('gloam')!=='hidden');
    if(k.startsWith(strataPrefix)){
      const id=k.slice(strataPrefix.length);
      check(id==='case'?solved:readings[id]);
    }
    if(k.startsWith(microPrefix))check(k===microPrefix+'case'?micro.solved:particles.has(k));
    if(k.startsWith(satellitePrefix))check(r.satellites.file(k.slice(satellitePrefix.length))?.solved);
    if(k.startsWith(icePrefix))check(iceRecords.has(k));
    if(k===deep+'case')check(r.deep.solved);
    if(k===deep+'near')check(r.deep.visited);
    if(k===deep+'bearing')check(r.has('P3'));
    if(k===survey+'first')check(r.has('P3')&&r.deep.has('frost','ir'));
    if(k===latest)check(r.latestFlyby?.at===v.at&&v.points===0);
    if(k===outpostKey)check(Object.keys(v).every(name=>['rev','now','links','events'].includes(name)));
    if(k.startsWith(lab)&&researchSlots.includes(k.slice(lab.length))){
      const row=results.get(k);
      check(row&&(v.tech===undefined||row.tech===v.tech));
      // Older S1 records may omit the trace. If present it must replay.
      // A deployment or animation state is never part of the measurement.
      if(row.tech==='S1')check(Object.keys(v).every(name=>Object.hasOwn(row,name)&&row[name]!==undefined));
    }
  }
  const summary={scans:journal.records.length,samples:rover.samples.length,balance:r.balance,
    installed:r.installed.length,stations:r.outposts.stations.length,shipments:r.outposts.shipments.length,
    anchors:anchors.length,skippedAnchors,sightings,measurements:r.evidence.length,
    strataReadings:Object.values(readings).filter(Boolean).length,strataSolved:solved,
    microReadings:particles.size,microSolved:micro.solved,
    iceCores:ice.cores.length,iceViews:ice.views.length,iceMarked:ice.marked,
    iceSolved:ice.solved,iceLinked:ice.linked,
    originPlan:!!origin.plan,originBore:!!origin.bore,originViews:origin.views.length,originSolved:origin.solved,
    ancientPlan:!!chapter.plan,ancientPrior:!!chapter.prior,
    ancientSample:!!chapter.sample,ancientSolved:chapter.solved,
    diamondAngles:r.metals.file('diamond').beams.filter(Boolean).length,diamondSolved:r.metals.file('diamond').solved,
    diamondOrbits:r.metals.file('diamond').orbits.length,
    goldCompared:r.metals.file('gold').compared,goldSolved:r.metals.file('gold').solved,
    goldOrbits:r.metals.file('gold').orbits.length,shoalOrbits:r.metals.file('shoal').orbits.length};
  // Stage the derived legacy slots too. Otherwise a successful import could
  // exceed quota in the automatic migration on the next page load.
  return {summary,next:db};
}

function decode(text){
  check(typeof text==='string'&&size(text)<=backupLimit,'请选择不超过 2 MiB 的 ASTRA 备份。');
  const file=parse(text);
  check(file?.format==='astra-save'&&file.schema===1&&[...beforeOrigin,'0.30.0','0.30.1','0.30.2','0.30.3','0.30.4','0.31.0','0.31.1',version].includes(file.version),
    '不支持此备份格式或版本。');
  check(file.layoutId===layoutId&&file.seed===sector.seed,'这份备份的宇宙布局或种子不匹配。');
  check(Object.keys(file).every(k=>['format','schema','version','createdAt','layoutId','seed','records'].includes(k)));
  const {createdAt,records}=file;
  if(beforeMetal.includes(file.version)){
    check(object(records)&&!metalKeys.some(k=>Object.hasOwn(records,k))&&
      !Object.keys(metalTech).some(k=>records[lab+'installed']?.includes?.(k))&&
      !Object.keys(records).some(k=>k.startsWith(lab+'field:gold:')||k.startsWith(discovery)&&k.split(':').includes('gold')||
        k.startsWith(lab)&&/^(E1|D1):|(^|:)gold(:|$)/.test(k.slice(lab.length))));
  }
  if(beforeChapter.includes(file.version))check(object(records)&&!chapterKeys.some(k=>Object.hasOwn(records,k)));
  check(typeof createdAt==='string'&&Number.isFinite(Date.parse(createdAt))&&new Date(createdAt).toISOString()===createdAt);
  const {summary,next}=replay(records,file.version);
  return {summary:{version:file.version,createdAt,...summary},next};
}

// A single metadata slot is either the committed generation or the original
// bytes of every affected key. Replacing it is the commit point. A failed
// rollback leaves this journal intact for the next launch.
const marker='astra:restore:1';
const blocked='浏览器存储不可用，进度仅在本次游戏保留。';
const stale='另一页已更换存档，请重新加载。';
const pending='上次导入未完成。请释放存储空间或允许存储后重新加载。';
function snapshot(db){
  const map=new Map();
  for(const k of owned){
    const value=db.getItem(k);
    if(value!==null)map.set(k,value);
  }
  return map;
}
function apply(db,values){
  // Free surplus before allocating. Rollback therefore fits even after a
  // quota failure, as long as the browser still permits storage operations.
  for(const [k,v] of values){
    const old=db.getItem(k);
    if(old!==null&&(v===null||old.length>v.length))db.removeItem(k);
  }
  for(const [k,v] of values)if(v!==null&&db.getItem(k)!==v)db.setItem(k,v);
  for(const [k,v] of values)check(db.getItem(k)===v,pending);
}
function rollback(db,text){
  const {before,revision}=parse(text);
  check(object(before)&&(revision===null||typeof revision==='string'&&revision.startsWith('v:')),pending);
  for(const [k,v] of Object.entries(before))check(owned.has(k)&&(v===null||typeof v==='string'),pending);
  apply(db,Object.entries(before));
  if(revision===null)db.removeItem(marker);
  else db.setItem(marker,revision);
  return revision;
}

// Ordinary launches can read immediately. Only a pending recovery must
// wait for the import lock before touching the old bytes.
export function needsRecovery(storage=()=>localStorage){
  try{
    const value=storage().getItem(marker);
    return value!==null&&!value.startsWith('v:');
  }catch{return false}
}

// Some embedded or file: contexts allow localStorage but deny Web Locks.
function serializer(options){
  let locks;
  try{locks=options.locks??globalThis.navigator?.locks}catch{/* Storage can still work. */}
  return async action=>{
    if(locks?.request){
      let entered=false;
      try{
        return await locks.request(marker,()=>{entered=true;return action()});
      }catch(error){
        if(entered||!['SecurityError','NotAllowedError','InvalidStateError'].includes(error.name))throw error;
      }
    }
    return action();
  };
}

export async function openBackupSession(options={}){
  const exclusive=serializer(options);
  return exclusive(()=>openBackup({...options,exclusive,allowRecovery:true}));
}

export function openBackup(options={}){
  const {storage=()=>localStorage,events=globalThis,onReplace}=options;
  const browser=typeof window!=='undefined'||options.locks;
  const exclusive=options.exclusive??(browser?serializer(options):fn=>fn());
  let db,revision,preview,message='',available=true,replaced=false;
  try{
    db=storage();
    revision=db.getItem(marker);
    if(revision!==null&&!revision.startsWith('v:')){
      // Another page may have begun importing between needsRecovery and
      // this read. Never roll it back without first owning the lock.
      check(options.allowRecovery||!browser,pending);
      revision=rollback(db,revision);
      message='上次导入中断，已恢复导入前的进度。';
    }
  }catch{
    available=false;message=revision==null?blocked:pending;db=null;
  }
  function current(){
    check(db,message);
    try{return db.getItem(marker)===revision}
    catch{available=false;message=blocked;throw Error(message)}
  }
  function replacedElsewhere(event){
    if(!db||event.type==='storage'&&event.key!==marker&&!owned.has(event.key))return;
    let actual;
    try{actual=db.getItem(marker)}
    catch{available=false;message=blocked;return}
    if(actual===revision)return;
    // Never merge an intermediate set of records into this page's ledger.
    if(event.type==='storage'&&event.key!==marker)event.stopImmediatePropagation?.();
    if(replaced)return;
    if(actual===null||actual.startsWith('v:')){
      replaced=true;onReplace?.();
    }
  }
  events.addEventListener?.('storage',replacedElsewhere);
  events.addEventListener?.('pageshow',replacedElsewhere);
  const guarded={
    getItem(k){check(current(),stale);return db.getItem(k)},
    removeItem(k){
      check(current(),stale);
      check(owned.has(k));
      db.removeItem(k);
    },
    setItem(k,v){
      check(current(),stale);
      try{db.setItem(k,v)}
      catch(error){available=false;message='本地存储空间不足或禁止写入，新进度可能无法保存。';throw error}
    }
  };
  function capture(){
    check(current(),stale);
    try{return snapshot(db)}catch{available=false;message=blocked;throw Error(message)}
  }
  function commit(plan){
    check(plan&&preview===plan,'请重新选择并预览备份。');
    const {next,before}=plan;
    preview=null;
    const live=capture();
    check(live.size===before.size&&[...before].every(([k,v])=>live.get(k)===v),
      '当前进度已变化，请重新预览后确认。');
    const updates=[],undo={};
    for(const k of owned)if(before.get(k)!==next.get(k)){
      updates.push([k,next.get(k)??null]);undo[k]=before.get(k)??null;
    }
    if(!updates.length)return;
    const journal=JSON.stringify({before:undo,revision});
    try{
      db.setItem(marker,journal);
      check(db.getItem(marker)===journal);
      apply(db,updates);
      check(db.getItem(marker)===journal);
      db.setItem(marker,'v:'+Date.now()+'-'+Math.random());
      replaced=true;
    }catch{
      try{
        if(db.getItem(marker)===journal)rollback(db,journal);
      }catch{
        available=false;message=pending;db=null;throw Error(message);
      }
      throw Error('导入未完成，已保留原进度。请检查存储权限和剩余空间。');
    }
  }
  return {
    storage:()=>guarded,
    get available(){return available},
    get message(){return message},
    dispose(){
      events.removeEventListener?.('storage',replacedElsewhere);
      events.removeEventListener?.('pageshow',replacedElsewhere);
    },
    exportFile(){
      const records=Object.fromEntries(Array.from(capture(),([k,v])=>[k,parse(v)]));
      // Before the first flight journal.flush() has not yet moved a
      // previous layout's trail into historical coordinates.
      const previous=records[trail];
      if(typeof previous?.layoutId==='string'&&previous.layoutId!==layoutId){
        const {layoutId:old,points,history=[]}=previous;
        check(Array.isArray(history));
        records[trail]={layoutId,points:[],history:[{layoutId:old,points},...history]};
      }
      const file={format:'astra-save',schema:1,version,layoutId,seed:sector.seed,
        createdAt:new Date().toISOString(),records};
      const text=JSON.stringify(file);
      decode(text);
      return text;
    },
    preview(text){
      preview=null;
      const {next,summary}=decode(text);
      preview={next,before:capture()};
      return summary;
    },
    cancel(){preview=null},
    confirm(){
      const plan=preview;
      return exclusive(()=>commit(plan));
    }
  };
}
