import {layoutId,flightGalaxy,workshop} from './catalog.mjs';
import {discoverySlots} from './discovery.mjs';

export const microPrefix='astra:research:1:micro:'+layoutId+':';
const specimens=new Set(Array.from(discoverySlots(flightGalaxy)).filter(k=>k.startsWith('sample:')));
const fields=Object.freeze(['light','dark']);
const verdict=microPrefix+'case';
const slot=(key,particle)=>microPrefix+key+':'+particle;
export const microKeys=Object.freeze([...['sand',...specimens].flatMap(k=>
  Array.from({length:6},(_,i)=>slot(k,i))),slot('control',0),verdict]);

// Keep the rotation of the original six B1 particles on each regional slide.
// The ring test below only applies to water and the separate wall specimen.
export function microShape(key,particle){
  if(!Number.isInteger(particle)||particle<0||particle>5)return null;
  if(key==='control')return particle===0?'bubble':null;
  if(key!=='sand'&&!specimens.has(key))return null;
  const phase=key==='sand'?0:Number(key.at(-1));
  const shape=(phase+particle)%3;
  if(key==='sand'||key.startsWith('sample:blue:'))return ['ring','flake','crystal'][shape];
  // Other B1 slides retain their original ice and mineral shape classes.
  return (key.startsWith('sample:drift:')||key.startsWith('sample:prism:')||workshop.profile(key.split(':')[1])==='rime'?'ice':'mineral')+shape;
}

const freeze=Object.freeze;
const instant=t=>Number.isSafeInteger(t)&&t>=0;
const result=(ok,message,points=0)=>({ok,message,points});
// The reconstructed template bounds recursion. Compare nested sources too,
// independent of JSON property order, and reject extra fields such as TP.
function matches(value,model){
  if(model===null||typeof model!=='object')return value===model;
  return value!==null&&typeof value==='object'&&Array.isArray(value)===Array.isArray(model)&&
    Object.keys(value).length===Object.keys(model).length&&
    Object.keys(model).every(k=>Object.hasOwn(value,k)&&matches(value[k],model[k]));
}

export function createMicro({discovery,installed,first,bed,complete,read,write,retire,refresh,persistent,changed,observed}){
  // Keep unwritten records separate from the shared ledger. They still
  // need their sources checked after another tab changes a sample or layer.
  const images=new Map(),session=new Map();
  let verified=null,detached=false;
  const saved=()=>persistent()&&!session.size;
  function save(key,record){
    if(!saved()||!write(key,record))session.set(key,record);
  }
  function replay(key,valid){
    return session.has(key)?valid(session.get(key)):read(key,valid);
  }
  function source(key,sample){
    if(key==='control')return freeze({kind:'bubble'});
    if(key==='sand')return bed();
    const prior=first(key);
    if(!sample||!prior)return null;
    return freeze({id:sample.id,tick:sample.tick,normal:sample.normal,
      first:freeze({tick:prior.tick,particle:prior.particle,at:prior.at})});
  }
  function image(key,particle,tick,origin){
    return freeze({v:1,tech:'B1',key,particle,tick,modes:fields,shape:microShape(key,particle),source:origin});
  }
  // Cite the specific four images the pilot compared. Extra slides, including
  // a second complete pair, must not silently replace the cited observations.
  function pair(water){
    if(!specimens.has(water)||!water.startsWith('sample:blue:'))return null;
    const start=(3-Number(water.at(-1))%3)%3;
    const a=images.get(slot(water,start)),b=images.get(slot(water,start+3));
    return a&&b?[a,b]:null;
  }
  function answer(water,sand){
    const rings=pair(water);
    if(!rings||microShape('sand',sand)!=='ring')return null;
    const basis=[...rings,images.get(slot('sand',sand)),images.get(slot('control',0))];
    return basis.every(Boolean)?{v:1,choice:'possible',basis}:null;
  }
  function evidence(){
    const observations=[...images.values()].sort((a,b)=>a.key===b.key?a.particle-b.particle:a.key<b.key?-1:1);
    const rings=observations.filter(o=>o.shape==='ring');
    const water=verified?.basis[0].key??rings.find(o=>pair(o.key))?.key??null;
    const sandParticle=verified?.basis[2].particle??rings.find(o=>o.key==='sand')?.particle??null;
    const sand=sandParticle!==null,control=images.has(slot('control',0));
    return freeze({observations:freeze(observations),water,sand,sandParticle,control,ready:!!water&&sand&&control,solved:!!verified});
  }
  function restore(reset){
    if(reset){
      images.clear();verified=null;detached=false;
    }
    if(installed()){
      // Only probe slides that already have a funded first reading.
      const slides=discovery.evidence.filter(e=>e.type==='sample'&&first(e.key));
      for(const slide of [{key:'control'},{key:'sand'},...slides]){
        const {key}=slide,origin=source(key,slide);
        for(let i=0;i<(key==='control'?1:6);i++){
          const id=slot(key,i);
          if(images.has(id))continue;
          let item;
          const ok=replay(id,raw=>{
            if(!origin||!instant(raw?.tick))return false;
            item=image(key,i,raw.tick,origin);
            return matches(raw,item);
          });
          if(ok){images.set(id,item);changed()}
        }
      }
    }
    if(!verified)replay(verdict,raw=>{
      const candidate=answer(raw?.basis?.[0]?.key,raw?.basis?.[2]?.particle);
      detached=!candidate||!matches(raw,candidate);
      if(detached)return false;
      verified=candidate;changed();
      return true;
    });
  }
  function repair(){
    if(detached){
      if(!session.delete(verdict))retire(verdict);
      detached=false;
    }
  }
  function observe(key,particle,tick,modes){
    if(!instant(tick)||!microShape(key,particle))return result(false,'请选取样本中的一颗微粒。');
    if(!Array.isArray(modes)||!fields.every(m=>modes.includes(m))||!modes.every(m=>fields.includes(m)))
      return result(false,'请在明场和暗场分别观察同一颗微粒。');
    refresh();
    if(!installed())return result(false,'请先安装 B1 样本显微。');
    const id=slot(key,particle);
    if(images.has(id))return result(true,'这颗微粒已复查，原记录保持不变。');
    let points=0;
    const sample=specimens.has(key)&&discovery.evidence.find(s=>s.type==='sample'&&s.key===key);
    if(specimens.has(key)&&!first(key)){
      if(!sample)return result(false,'请先采集这份样本。');
      points=complete('B1',{id:sample.id,sample:key,particle,tick});
    }
    const origin=source(key,sample);
    if(!origin)return result(false,key==='sand'?'请在断层西壁复查中层，确认细砂来源。':'请先采集这份样本。');
    const item=image(key,particle,tick,origin);
    repair();
    images.set(id,item);
    save(id,item);
    observed?.();
    changed();
    return result(true,'已记录明暗场形态。'+(saved()?'':'仅在本次会话保留。'),points);
  }
  function verify(choice,waterKey){
    refresh();
    if(!installed())return result(false,'请先安装 B1 样本显微。');
    const {water,sandParticle,control}=evidence();
    const selected=waterKey===undefined?water:waterKey;
    if(!pair(selected))return result(false,'请在同一份水样中找出两颗带双圈和成组亮点的微粒，分别记录明暗场。');
    if(sandParticle===null)return {...result(false,'请复查断层西壁中层细砂，记录残弧内的小坑排列。'),missing:'sand'};
    if(!control)return result(false,'请切换到非生物参照，观察并记录气泡的明暗场。');
    if(choice==='bubble')return result(false,'参照气泡只有平滑单圈，无法解释水样的双圈和三点、两点成组的亮点。');
    if(choice==='kin')return result(false,'相似排列可能独立形成。没有谱系证据，不能判断两地的痕迹是否同源。');
    if(choice==='certain')return result(false,'细砂残弧与小坑还可能由其他非生物过程留下，形态不足以确认化石。');
    if(choice!=='possible')return result(false,'请先选择一种解释。');
    if(!verified){
      repair();
      verified=answer(selected,sandParticle);
      save(verdict,verified);
      changed();
    }
    return result(true,'这些结构支持生命存在的可能性。是否源于生命、是否同源仍待查证。'+
      (saved()?'':'本次判断仅在当前会话保留。'));
  }
  const book=freeze({observe,verify,get file(){return evidence()}});
  return {restore,repair,book,get persistent(){return !session.size}};
}
