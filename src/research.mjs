import {createOutposts,outpostKey} from './outposts.mjs';
import {validPassage} from './dive.mjs';
import {timingMeasurement} from './timing.mjs';
import {flybyMeasurement} from './flyby.mjs';
import {bodies,systems,gloamPlanets,workshop} from './catalog.mjs';
import {cruiseMeasurement} from './cruise.mjs';
import {createDeepSpace,cruiseStops} from './deep-space.mjs';
import {voyageCodes,voyageTech,createVoyage} from './voyage.mjs';
import {createSurvey} from './survey.mjs';
import {createSatelliteScience,satelliteIds,satellitePrefix} from './satellite-science.mjs';
import {metalTech,metalWorlds,metalPrefix,createMetalStudy} from './gold-science.mjs';
import {createAncient,ancientPrefix} from './ancient.mjs';
import {ancientEvidence} from './ancient-evidence.mjs';
import {createOrigin,originPrefix} from './origin.mjs';
import {createIce,icePrefix} from './ice-core.mjs';
import {createMicro,microPrefix} from './micro.mjs';
import {createStrata,strataPrefix} from './strata.mjs';
import {branches,fieldSites,allFieldSites,fieldSample,fieldSection,fieldMeasurement,analyzeField} from './field-research.mjs';

// Evidence is reusable. Only a confirmed installation consumes TP.
const pulse=bodies.find(b=>b.id==='pulse');
export const instruments=Object.freeze({
  N1:{name:'航迹标定',field:'推进与航行',result:'复航基线'},
  S1:{name:'回声测绘',field:'探测与成像',result:'回波剖面'},
  M1:{name:'应变感知',field:'材料与环境',result:'载荷曲线'},
  V1:{name:'漂流信标',field:'地表载具',result:'局部流向图'},
  B1:{name:'样本显微',field:'生命科学',result:'微观形态'},
  P1:{name:'周期监听',field:'基础物理',result:'稳定周期'},
  N2:{name:'引力助航',field:'推进与航行',result:'偏转曲线',parent:'N1'},
  V2:{name:'浅水潜航',field:'地表载具',result:'浅海通道图',parent:'S1'},
  P2:{name:'脉冲授时',field:'基础物理',result:'时差基线',parent:'P1'},
  ...Object.fromEntries(branches.map(({code,name,parent,result})=>[code,{
    name,parent,result,field:'地貌研究',fieldTech:true,cost:16,reward:20
  }])),
  G3:{name:'三星地貌对比',field:'综合研究',result:'三星对比图',parents:branches.map(b=>b.code),
    cost:24,reward:24,fieldTech:true},
  N3:{name:'深空巡航',field:'推进与航行',result:'长程航迹',parent:'N2',cost:40,reward:40,deepTech:true},
  S3:{name:'多谱成像',field:'探测与成像',result:'波段差异图',parent:'S1',cost:16,reward:20,deepTech:true},
  P3:{name:'双站测向',field:'基础物理',result:'信号源方位',parent:'S3',cost:20,reward:24,deepTech:true},
  S4:{name:'红外望远镜',field:'深空探测',result:'行星热像',parent:'S3',cost:20,reward:24,deepTech:true},
  ...Object.fromEntries(voyageCodes.map(k=>[k,{...voyageTech[k],field:'星际科研',voyageTech:true}])),
  ...metalTech,
});
export const codes=Object.keys(instruments);
export const cost=k=>instruments[k].cost??(instruments[k].parent?24:12);
export const reward=k=>instruments[k].reward??(instruments[k].parent?24:16);
export const researchPrefix='astra:research:1:';
const purchaseKey=researchPrefix+'installed';
const flybyKey='N2:rings',latestKey=researchPrefix+flybyKey+':latest';
const surfaces=['blue','drift','ochre','amber','prism',...gloamPlanets,...workshop.bodies.map(b=>b.id)];
const validVector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const direction=v=>validVector(v)&&Math.abs(Math.hypot(...v)-1)<.00001;
const instant=t=>Number.isSafeInteger(t)&&t>=0;

// Only called at the cabin door. The coast forecast uses the flight integrator.
export function admission(s,driving,orbit,impact) {
  if(driving)return '请先收回探测车';
  if(s.recoveryFailed)return '等待安全恢复';
  if(s.landed)return '';
  if(s.sliding)return '请先制动停稳';
  if(s.warning||impact())return '航迹有危险，请先脱离';
  if(!orbit&&(s.piloting||Math.hypot(...s.engine)>.12))return '请先停止点火，进入安全滑行';
  return '';
}

// Strip derived values (including prices and awards) from stored records.
// Keep the measurements even after a sample rolls out of the rover log.
function measurement(tech,r,discovery) {
  if(!r||!instant(r.tick))return null;
  const {id,tick,position,distance,start,normal,from,to,low,high,lowHeight,highHeight,period,sample,particle}=r;
  const base={tech,id,tick};
  switch(tech){
    case 'N3':return cruiseMeasurement(r,cruiseStops);
    case 'B2':case 'S2':case 'M2':return fieldMeasurement(tech,r);
    case 'G3':return id==='space'?base:null;
    case 'N2':return flybyMeasurement(r);
    case 'P2':return timingMeasurement(r);
    case 'V2':
      if(id==='blue'&&direction(start)&&direction(normal)&&direction(r.through)&&validPassage(r))
        return {...base,start:[...start],normal:[...normal],through:[...r.through],from,to,distance,depth:r.depth};
      break;
    case 'N1':
      if(id==='space'&&validVector(position)&&Number.isFinite(distance)&&distance>=8)
        return {...base,position:[...position],distance};
      break;
    case 'S1':case 'V1':
      if(surfaces.includes(id)&&direction(start)&&direction(normal)&&Number.isFinite(distance)&&distance>=.15&&
          Number.isFinite(from)&&Number.isFinite(to)&&from>=0&&to>=0&&
          Math.abs(from-to)>=(tech==='S1'?(id==='blue'?9:3):(id==='blue'?.42:1.1)))
        return {...base,start:[...start],normal:[...normal],from,to,distance,
          trace:tech==='S1'&&Array.isArray(r.trace)&&r.trace.length<=65&&r.trace[0]===from&&
            r.trace.at(-1)===to&&r.trace.every(v=>Number.isFinite(v)&&v>=0)
              ?Object.freeze(r.trace.slice()):undefined};
      break;
    case 'M1':
      if(['blue','rings'].includes(id)&&[low,high].every(n=>Number.isInteger(n)&&n>=0&&n<=100)&&
        Number.isFinite(highHeight)&&Number.isFinite(lowHeight)&&highHeight>lowHeight&&lowHeight>0)
        return {...base,low,high,lowHeight,highHeight};
      break;
    case 'B1':
      if(surfaces.includes(id)&&Number.isInteger(particle)&&particle>=0&&particle<6&&
        discovery.evidence.some(e=>e.type==='sample'&&e.id===id&&e.key===sample))
        return {...base,sample,particle};
      break;
    case 'P1':
      if(id==='pulse'&&Number.isFinite(period)&&Math.abs(period-pulse.period)<.001)return {...base,period};
  }
  return null;
}

function slot(r){return r.tech+':'+(r.site??r.sample??r.id)}
const metalSlots=Object.keys(metalTech).flatMap(k=>metalWorlds.map(id=>k+':'+id));
const slots=[...metalSlots,'N1:space',flybyKey,'P1:pulse','M1:blue','M1:rings','V2:blue','P2:pulse',
  ...fieldSites.map(s=>s.code+':'+s.key),'G3:space','S3:space','P3:space','N3:space',
  'P3:frost','S4:amber','S4:prism','S4:dune',...voyageCodes.map(k=>k+':space')];
for(const id of surfaces){
  slots.push('S1:'+id,'V1:'+id);
  for(let i=0;i<6;i++)slots.push('B1:sample:'+id+':'+i);
}
export const researchSlots=Object.freeze(slots);

export function createResearch(discovery,storage=()=>localStorage,events=globalThis,locks=globalThis.navigator?.locks,legacy={}) {
  const installed=new Set(),records=new Map(),awarded=new Set();
  const proofs=new Map(),unretired=new Set();
  let persistent=true,revision=0,latest=null;
  const empty=Object.freeze({sample:null,section:null,paired:false});
  const fields=new Map();
  const field=key=>fields.get(key)??empty;
  let fieldPoints=0;
  const has=tech=>installed.has(tech);
  const outposts=createOutposts({field,storage,locks,refreshFields:restoreFields,changed:()=>revision++});
  const voyage=createVoyage({field,has,reported:k=>awarded.has(k),prefix:researchPrefix,read,write,changed:()=>revision++});
  const deep=createDeepSpace({installed:has,record:k=>records.get(k+':space'),read,write,archive,retire,refresh:reload,
    observable:id=>!['frost','gloam'].includes(id)||sky.status(id)!=='hidden',
    prefix:researchPrefix,changed:()=>revision++});
  const sky=createSurvey({discovery,field,deep,has,record:k=>records.get(k),read,write,storage,archive,
    prefix:researchPrefix,changed:()=>revision++});
  const strata=createStrata({field,read,write:writeStratum,retire,refresh:reload,persistent:()=>persistent,changed:()=>revision++});
  const micro=createMicro({discovery,installed:()=>has('B1'),first:key=>records.get('B1:'+key),
    bed:()=>strata.book.file.readings.bed,read,write:store,retire,complete,refresh:reload,observed:()=>ice.repair(true),
    persistent:()=>persistent&&discovery.persistent,changed:()=>revision++});
  const ice=createIce({field,installed:()=>has('B1'),micro,read,write:store,retire,refresh:reload,
    markerChanged(){origin.repair();ancient.repair()},
    persistent:()=>persistent&&discovery.persistent,changed:()=>revision++});
  const origin=createOrigin({ice:ice.book,read,write:store,retire,refresh:reload,
    persistent:()=>persistent&&discovery.persistent&&micro.persistent&&ice.persistent,changed:()=>revision++});
  const satellites=createSatelliteScience({field,read,write:store,retire,refresh:reload,
    persistent:()=>persistent,changed:()=>revision++});
  const timing=()=>records.get('P2:pulse')??null;
  const ancient=createAncient({deep,timing,read,write:store,retire,refresh:reload,
    evidence:()=>ancientEvidence({discovery,micro:micro.book.file,ice:ice.book.file,
      strata:strata.book.file,deep:deep.caseFile,timing:timing()}),
    persistent:()=>persistent&&discovery.persistent&&micro.persistent&&ice.persistent,changed:()=>revision++});
  const metals=createMetalStudy({field,read,write:store,retire,refresh:reload,has,record:k=>records.get(k),
    archive,persistent:()=>persistent&&discovery.persistent,changed:()=>revision++});
  const earned=()=>discovery.points+fieldPoints+satellites.points+metals.points+sky.points+outposts.points+[...awarded].reduce((sum,k)=>sum+reward(k),0);
  const spent=()=>[...installed].reduce((sum,k)=>sum+cost(k),0);
  const balance=()=>Math.max(0,earned()-spent());
  function requirements(k){
    if(instruments[k].metalTech)return [{label:k==='E1'?'在同一试验天体配对两处样本和剖面':'在同一试验天体留下两档独立轨道',met:metals.supported(k)}];
    if(instruments[k].voyageTech)return voyage.requirements(k);
    if(instruments[k].parents)return instruments[k].parents.map(tech=>({
      label:instruments[tech].result,met:awarded.has(tech),tech
    }));
    const parent=instruments[k].parent;
    if(!parent)return [];
    const needs=[{label:instruments[parent].name,met:has(parent),tech:parent}];
    const branch=branches.find(b=>b.code===k);
    if(branch)needs.push({label:discovery.name(branch.id)+' · 同一地标的资源和剖面',
      met:branch.sites.some(s=>field(s.key).paired)});
    // Old ring observations establish a measurement of the medium. A scan
    // of the planet alone does not establish this (nor a full crossing).
    if(k==='N2')needs.push({label:'复航基线或冰环观测',
      met:records.has('N1:space')||discovery.evidence.some(e=>e.key==='observe:rings:ring')});
    if(k==='V2')needs.push(
      {label:'海水样本',met:discovery.evidence.some(e=>e.type==='sample'&&e.id==='blue')},
      {label:'海床回波剖面',met:records.has('S1:blue')});
    if(k==='P2')needs.push({label:'稳定周期',met:records.has('P1:pulse')});
    if(k==='S3')needs.push({label:'任一天体扫描或地标配对',
      met:allFieldSites.some(s=>field(s.key).paired)||discovery.evidence.some(e=>e.type==='scan')});
    if(k==='P3')needs.push({label:'未知信号的红外与射电记录',met:records.has('S3:space')});
    if(k==='S4')needs.push({label:'一处已定位星系的红外记录',
      met:systems.some(s=>s.id!=='home'&&sky.known(s.id)&&deep.has(s.id,'ir'))});
    if(k==='N3')needs.push({label:'偏转曲线或双曦两星扫描',
      met:records.has(flybyKey)||['dawn','dusk'].every(id=>discovery.evidence.some(e=>e.id===id&&e.type==='scan'))});
    return needs;
  }
  const visible=k=>instruments[k].metalTech?metalWorlds.some(sky.known):instruments[k].fieldTech||instruments[k].deepTech||!instruments[k].parent||requirements(k).some(r=>r.met);
  const available=k=>codes.includes(k)&&!has(k)&&balance()>=cost(k)&&requirements(k).every(r=>r.met);
  // Keep the accepted bytes of these prerequisites. Other tabs may repair
  // or remove them before their storage events reach this page.
  function rememberProof(key,raw){
    if(key===purchaseKey||key===researchPrefix+'S3:space'||key===researchPrefix+'P3:space'||
        key.startsWith(researchPrefix+'deep:')||key.startsWith(researchPrefix+'field:ochre:')||
        key.startsWith(researchPrefix+'field:drift:4:')||key.startsWith(icePrefix)||
        key.startsWith(originPrefix)||key.startsWith(ancientPrefix)||key===researchPrefix+'P2:pulse'||key===researchPrefix+'P1:pulse'||
        key.startsWith(metalPrefix)||metalSlots.some(slot=>key===researchPrefix+slot)||
        key.startsWith(satellitePrefix)||surfaces.some(id=>key.startsWith(researchPrefix+'field:'+id+':'))||
        key.startsWith(strataPrefix)||key.startsWith(microPrefix)||key.startsWith(researchPrefix+'B1:'))proofs.set(key,raw);
  }
  function proofChanged(){
    if(!persistent||!proofs.size)return false;
    try{
      const db=storage();
      for(const [key,raw] of proofs)if(db.getItem(key)!==raw)return true;
    }catch{persistent=false}
    return false;
  }
  function quarantine(db,key,raw){
    const copy=key+':damaged';
    if(db.getItem(copy)!==raw)db.setItem(copy,raw);
  }
  function read(key,valid) {
    if(unretired.has(key))return;
    try{
      const db=storage(),raw=db.getItem(key);
      if(raw==null)return;
      try{
        const value=JSON.parse(raw);
        if(valid(value)){rememberProof(key,raw);return value}
      }catch{ /* keep a copy of damaged data */ }
      quarantine(db,key,raw);
    }catch{persistent=false}
  }
  function store(key,record){
    // If an orphan could not be isolated, don't persist new evidence
    // underneath it. The current session can still proceed in memory.
    if(unretired.size)return false;
    try{
      const raw=JSON.stringify(record);
      storage().setItem(key,raw);rememberProof(key,raw);
      return true;
    }catch{return false}
  }
  function write(key,record){
    // A full store may reject a large observation but still accept a small
    // purchase. Never persist spending or results funded by session-only TP.
    if(!persistent||!metals.persistent||!satellites.persistent||discovery.persistent===false||
       !outposts.persistent||!store(key,record))persistent=false;
  }
  function writeStratum(key,record){
    // The sand images cite this exact exposure. Repairing the same pose
    // can recover images, but cannot answer the question for the player.
    const wall=key===strataPrefix+'bed';
    if(wall){micro.repair();ice.repair(true)}
    write(key,record);
    if(wall)micro.restore(false);
  }
  function retire(key,damaged=true){
    try{
      const db=storage(),raw=db.getItem(key);
      if(raw!=null){
        if(damaged)quarantine(db,key,raw);
        db.removeItem(key);
      }
      proofs.delete(key);
    }catch{persistent=false;unretired.add(key)}
  }
  // Keep the two halves in independent slots, including after the rover
  // sample list or the field guide rolls over. No stored labels or TP.
  const fieldKey=(key,type)=>researchPrefix+'field:'+key+':'+type;
  function remember(data,type,save){
    if(!data)return null;
    const {site}=data,prev=field(site.key);
    if(prev[type])return null;
    const next={...prev,[type]:data[type]};
    next.paired=!!(next.sample&&next.section);
    fields.set(site.key,Object.freeze(next));
    const points=next.paired?workshop.rewards(site.id).pair:0;
    fieldPoints+=points;
    revision++;
    if(save){
      const {id,normal,forward,tick}=data[type];
      write(fieldKey(site.key,type),{id,normal,forward,tick});
    }
    return {site,paired:next.paired,points};
  }
  function restoreFields(){
    for(const {key} of allFieldSites){
      for(const type of ['sample','section']){
        if(field(key)[type])continue;
        let data;
        const saved=read(fieldKey(key,type),r=>{
          data=type==='sample'?fieldSample(r):fieldSection(r);
          return data?.site.key===key;
        });
        if(saved)remember(data,type,false);
      }
    }
  }
  function acquire(data,type){
    if(!data)return null;
    const {site}=data,rock=site.id==='ochre',platform=site.key==='drift:4';
    const satellite=!!workshop.get(site.id);
    if((rock||platform||satellite)&&proofChanged())reload();
    else if(!field(site.key)[type])restoreFields();
    if(field(site.key)[type])return null;
    if(metalWorlds.includes(site.id))metals.repair();
    if(satelliteIds.includes(site.id))satellites.repair(site.id);
    if(rock)strata.repair();
    if(site.key==='ochre:2'){micro.repair();ice.repair(true)}
    if(platform)ice.repair();
    const result=remember(data,type,true);
    // An exact repair may support a preserved reading and M2 funding again.
    // Revisit the dependencies immediately, including in the writing tab.
    if((rock||platform||satellite)&&result.paired)reload();
    return result;
  }
  function collectField(s){
    if(s?.phase!=='drive'||s.dive)return null;
    return acquire(fieldSample(s),'sample');
  }
  function surveyField(entry,tick){
    const data=fieldSection(entry);
    if(!data||!instant(tick))return null;
    const {site}=data;
    const first=acquire(data,'section');
    let points=first?.points??0,reading='';
    if(has(site.code)){
      const result=analyzeField(data,tick);
      reading=result.reading;
      points+=archive(result);
    }
    return {site,paired:field(site.key).paired,points,reading};
  }
  function accept(r){
    if(!sky.supported(r))return 0;
    const key=slot(r);
    if(records.has(key))return 0;
    // One stored exposure, three independently viewable planets. A partial
    // or invalid frame never opens the route and never earns a reward.
    const frames=key==='S4:dune'?sky.exposure(r):[r];
    if(!frames)return 0;
    const points=awarded.has(r.tech)?0:reward(r.tech);
    awarded.add(r.tech);
    frames.forEach((frame,i)=>records.set(slot(frame),Object.freeze({...frame,at:r.at,points:i?0:points})));
    revision++;
    return points;
  }
  let sampleRevision=0;
  function reload(){
    const current=discovery.refreshSamples?.()??0;
    const reset=proofChanged()||current!==sampleRevision;
    sampleRevision=current;
    if(reset){
      // Replay purchases and rewards together. A withdrawn field pair
      // can change funding, M2 availability and the strata it supports.
      fields.clear();fieldPoints=0;
      installed.clear();records.clear();awarded.clear();proofs.clear();latest=null;
    }
    restoreFields();
    satellites.restore(reset);
    metals.restore(reset);
    strata.restore(reset);
    outposts.restore();
    voyage.restore();
    deep.restore(reset);
    sky.restore();
    const orders=read(purchaseKey,Array.isArray)??[];
    const pending=[];
    for(const key of slots){
      if(records.has(key))continue;
      let result;
      const data=read(researchPrefix+key,value=>{
        const [tech]=key.split(':',1);
        result=Object.hasOwn(metalTech,tech)?metals.measurement(tech,value):
          tech==='S4'||key==='P3:frost'?sky.measurement(tech,value):
          voyageCodes.includes(tech)?voyage.measurement(tech,value):
          tech==='S3'||tech==='P3'?deep.measurement(tech,value):measurement(tech,value,discovery);
        const valid=result&&slot(result)===key&&instant(value.at)&&(!result.site||field(result.site).section);
        if(Object.hasOwn(metalTech,tech))metals.checkSlot(researchPrefix+key,valid);
        return valid;
      });
      if(data)pending.push({...result,at:data.at});
    }
    pending.sort((a,b)=>a.at-b.at);
    for(const r of pending)if(has(r.tech))accept(r);
    // A later purchase may depend on a previous instrument's first result.
    for(const tech of orders){
      if(!available(tech))continue;
      installed.add(tech);revision++;
      // An S4 image can depend on a P3 fix even if S4 was installed first.
      for(const r of pending)if(has(r.tech))accept(r);
    }
    micro.restore(reset);
    ice.restore(reset);
    origin.restore();
    ancient.restore();
    metals.restoreCase();
    if(reset){
      if(!deep.fix&&deep.target==='signal')deep.select('');
      restoreComparison();
    }
  }
  // Keep the first funded measurement in the normal ledger forever. The
  // latest comparison is a separate, optional slot that cannot award TP.
  function restoreComparison(){
    const first=records.get(flybyKey);
    if(!first)return;
    let result;
    const data=read(latestKey,value=>{
      result=measurement('N2',value,discovery);
      return result&&instant(value.at);
    });
    if(data&&data.at>=first.at){
      latest=Object.freeze({...result,at:data.at,points:0});
      revision++;
    }
  }
  function purchase(tech,stillHere){
    reload();
    if(!stillHere()||!available(tech))return false;
    if(tech==='S3'||tech==='P3')deep.retireOrphans();
    if(tech==='B1'){micro.repair();ice.repair()}
    if(instruments[tech].metalTech)metals.repair();
    installed.add(tech);revision++;
    write(purchaseKey,[...installed]);
    return true;
  }
  async function install(tech,stillHere=()=>true){
    // Serialize purchases between tabs and check the latest balance *inside*
    // the lock. There is no cached wallet value to lose during a refresh.
    if(locks?.request){
      try{return await locks.request(purchaseKey,()=>purchase(tech,stillHere))}
      catch(e){if(e.name!=='SecurityError')throw e}
    }
    return purchase(tech,stillHere);
  }
  function complete(tech,data){
    if(!has(tech))return 0;
    const r=voyageCodes.includes(tech)?voyage.measurement(tech,data):measurement(tech,data,discovery);
    if(!r||r.site&&!field(r.site).section)return 0;
    return archive(r);
  }
  function archive(r){
    const key=slot(r);
    if(!records.has(key))reload();
    if(records.has(key)){
      if(key===flybyKey){
        latest=Object.freeze({...r,at:Date.now(),points:0});
        write(latestKey,latest);
        revision++;
      }
      return 0;
    }
    const archived={...r,at:Date.now()};
    const gain=accept(archived);
    if(instruments[r.tech].metalTech){
      write(researchPrefix+key,{id:r.id,tick:r.tick,basis:r.basis,at:archived.at});
    }else if(r.site){
      const {id,normal,forward}=r.section;
      write(researchPrefix+key,{id,normal,forward,tick:r.tick,at:archived.at});
    }else if(instruments[r.tech].voyageTech){
      write(researchPrefix+key,{id:r.id,tick:r.tick,at:archived.at});
    }else write(researchPrefix+key,archived);
    return gain;
  }
  function onStorage(e){
    if(e.key===null){reload();return}
    if(!e.key||e.key.endsWith(':damaged'))return;
    if(e.key===outpostKey||e.key.startsWith(researchPrefix)||e.key.startsWith('astra:discovery:1:')||e.key.startsWith('astra:arrivals:1:')){
      const hadFirst=records.has(flybyKey);
      reload();
      if(e.key===latestKey||!hadFirst&&records.has(flybyKey))restoreComparison();
    }
  }
  // Import before replaying purchases. Old ocean intakes never collected
  // solid specimens, even where a newer coastline covers their coordinates.
  const migrated=researchPrefix+'field:migrated';
  if(!read(migrated,v=>v===1)){
    restoreFields();
    for(const entry of legacy.sections??[])remember(fieldSection(entry),'section',true);
    for(const s of [...(legacy.samples??[]),...(discovery.evidence??[]).filter(e=>e.type==='sample')]){
      if(s.id==='drift'||s.id==='ochre')remember(fieldSample(s),'sample',true);
    }
    // Regular sampling begun outside a site must never become a field
    // specimen on reload. Mark only a successful legacy import as finished.
    if(persistent&&legacy.persistent!==false&&discovery.persistent)write(migrated,1);
  }
  reload();restoreComparison();
  events.addEventListener?.('storage',onStorage);
  return {install,has,complete,requirements,visible,available,collectField,surveyField,field,deep,sky,outposts,voyage:voyage.book,strata:strata.book,micro:micro.book,ice:ice.book,origin:origin.book,ancient:ancient.book,metals:metals.book,satellites:satellites.book,
    get fieldPoints(){return fieldPoints},
    get experimentPoints(){return satellites.points+metals.points},
    get latestFlyby(){return latest??records.get(flybyKey)??null},
    get installed(){return [...installed]},
    get evidence(){return [...records.values()]},
    get balance(){return balance()},
    get spent(){return spent()},
    get earned(){return earned()},
    get persistent(){return persistent&&discovery.persistent&&outposts.persistent&&micro.persistent&&ice.persistent&&origin.persistent&&ancient.persistent&&metals.persistent&&satellites.persistent},
    get revision(){return revision},
    dispose(){events.removeEventListener?.('storage',onStorage)},
  };
}
