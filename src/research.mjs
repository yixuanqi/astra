import {validPassage} from './dive.mjs';
import {timingMeasurement} from './timing.mjs';
import {flybyMeasurement} from './flyby.mjs';
import {bodies} from './catalog.mjs';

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
});
export const codes=Object.keys(instruments);
export const cost=k=>instruments[k].parent?24:12;
export const reward=k=>instruments[k].parent?24:16;
export const researchPrefix='astra:research:1:';
const purchaseKey=researchPrefix+'installed';
const flybyKey='N2:rings',latestKey=researchPrefix+flybyKey+':latest';
const surfaces=['blue','drift','ochre'];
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

function slot(r){return r.tech+':'+(r.sample??r.id)}
const slots=['N1:space',flybyKey,'P1:pulse','M1:blue','M1:rings','V2:blue','P2:pulse'];
for(const id of surfaces){
  slots.push('S1:'+id,'V1:'+id);
  for(let i=0;i<6;i++)slots.push('B1:sample:'+id+':'+i);
}

export function createResearch(discovery,storage=()=>localStorage,events=globalThis,locks=globalThis.navigator?.locks) {
  const installed=new Set(),records=new Map(),awarded=new Set();
  let persistent=true,revision=0,latest=null;
  const has=tech=>installed.has(tech);
  const earned=()=>discovery.points+[...awarded].reduce((sum,k)=>sum+reward(k),0);
  const spent=()=>[...installed].reduce((sum,k)=>sum+cost(k),0);
  const balance=()=>Math.max(0,earned()-spent());
  function requirements(k){
    const parent=instruments[k].parent;
    if(!parent)return [];
    const needs=[{label:instruments[parent].name,met:has(parent),tech:parent}];
    // Old ring observations establish a measurement of the medium. A scan
    // of the planet alone does not establish this (nor a full crossing).
    if(k==='N2')needs.push({label:'复航基线或冰环观测',
      met:records.has('N1:space')||discovery.evidence.some(e=>e.key==='observe:rings:ring')});
    if(k==='V2')needs.push(
      {label:'海水样本',met:discovery.evidence.some(e=>e.type==='sample'&&e.id==='blue')},
      {label:'海床回波剖面',met:records.has('S1:blue')});
    if(k==='P2')needs.push({label:'稳定周期',met:records.has('P1:pulse')});
    return needs;
  }
  const visible=k=>!instruments[k].parent||requirements(k).some(r=>r.met);
  const available=k=>codes.includes(k)&&!has(k)&&balance()>=cost(k)&&requirements(k).every(r=>r.met);
  function read(key,valid) {
    try{
      const db=storage(),raw=db.getItem(key);
      if(raw==null)return;
      try{
        const value=JSON.parse(raw);
        if(valid(value))return value;
      }catch{ /* keep a copy of damaged data */ }
      db.setItem(key+':damaged',raw);
    }catch{persistent=false}
  }
  function write(key,record){
    try{storage().setItem(key,JSON.stringify(record))}
    catch{persistent=false}
  }
  function accept(r){
    const key=slot(r);
    if(records.has(key))return 0;
    const points=awarded.has(r.tech)?0:reward(r.tech);
    awarded.add(r.tech);
    records.set(key,Object.freeze({...r,points}));
    revision++;
    return points;
  }
  function reload(){
    const orders=read(purchaseKey,Array.isArray)??[];
    const pending=[];
    for(const key of slots){
      if(records.has(key))continue;
      let result;
      const data=read(researchPrefix+key,value=>{
        result=measurement(key.slice(0,2),value,discovery);
        return result&&slot(result)===key&&instant(value.at);
      });
      if(data)pending.push({...result,at:data.at});
    }
    pending.sort((a,b)=>a.at-b.at);
    for(const r of pending)if(has(r.tech))accept(r);
    // A later purchase may depend on a previous instrument's first result.
    for(const tech of orders){
      if(!available(tech))continue;
      installed.add(tech);revision++;
      for(const r of pending)if(r.tech===tech)accept(r);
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
    const r=measurement(tech,data,discovery);
    if(!r)return 0;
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
    write(researchPrefix+key,archived);
    return gain;
  }
  function onStorage(e){
    if(!e.key||e.key.endsWith(':damaged'))return;
    if(e.key.startsWith(researchPrefix)||e.key.startsWith('astra:discovery:1:')){
      const hadFirst=records.has(flybyKey);
      reload();
      if(e.key===latestKey||!hadFirst&&records.has(flybyKey))restoreComparison();
    }
  }
  reload();restoreComparison();
  events.addEventListener?.('storage',onStorage);
  return {install,has,complete,requirements,visible,available,
    get latestFlyby(){return latest??records.get(flybyKey)??null},
    get installed(){return [...installed]},
    get evidence(){return [...records.values()]},
    get balance(){return balance()},
    get spent(){return spent()},
    get earned(){return earned()},
    get persistent(){return persistent&&discovery.persistent},
    get revision(){return revision},
    dispose(){events.removeEventListener?.('storage',onStorage)},
  };
}
