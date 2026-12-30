import {layoutId} from './catalog.mjs';
import {fieldSites,fieldSite} from './field-research.mjs';

export const strataPrefix='astra:research:1:strata:'+layoutId+':';
const sites=fieldSites.filter(s=>s.id==='ochre');
const locations={cap:'ochre:2',bed:'ochre:2',base:'ochre:2',glass:'ochre:3',impact:'ochre:4'};
const layers=Object.keys(locations);
const verdict=strataPrefix+'case';
export const strataKeys=Object.freeze([...layers.map(k=>strataPrefix+k),verdict]);

// Fictional closed-system tracer. Count surviving parent atoms per 10,000,
// with a 100 Ma half-life. Only cooled glass and impact melt date an event.
// A wall marker can correlate that horizon but cannot supply a date itself.
function clock(count,spread){
  const fraction=count/10000;
  return {fraction,age:Math.round(-100*Math.log2(fraction)),
    error:Math.round(100*Math.log2(count/(count-spread)))};
}
const signals={
  cap:{marker:'V-17'},bed:{marker:null},base:{marker:'I-42'},
  glass:{marker:'V-17',...clock(3209,66)},impact:{marker:'I-42',...clock(1921,52)}
};
const result=(ok,message)=>({ok,message});
const freeze=Object.freeze;
function station(s){
  if(s?.id!=='ochre'||!Number.isSafeInteger(s.tick)||s.tick<0)return '';
  const site=fieldSite(s.id,s.normal),f=s.forward;
  if(!site||!Array.isArray(f)||f.length!==3||!f.every(Number.isFinite)||
    !(Math.abs(Math.hypot(...f)-1)<1e-6)||Math.abs(f.reduce((v,x,i)=>v+x*s.normal[i],0))>1e-6)return '';
  return site.key;
}
function at(s){
  return s?.phase==='drive'&&!s.dive&&s.speed===0&&s.turn===0?station(s):'';
}

// Strict replay against a freshly reconstructed record. JSON key order
// carries no meaning. The template, not the input, bounds the recursion.
function matches(raw,model){
  if(model===null||typeof model!=='object')return raw===model;
  return raw!==null&&typeof raw==='object'&&Array.isArray(raw)===Array.isArray(model)&&
    Object.keys(raw).length===Object.keys(model).length&&
    Object.keys(model).every(k=>Object.hasOwn(raw,k)&&matches(raw[k],model[k]));
}

export function createStrata({field,read,write,retire,refresh,persistent,changed}){
  const readings=new Map();
  let solved=false,detached=false;
  // Each site owns a permanent sample and profile. The rover pose dates
  // the local revisit only. Neither a journal heading nor M2 replaces it.
  function observation(layer,pose){
    const site=locations[layer],{sample,section,paired}=field(site);
    if(!paired||station(pose)!==site)return null;
    return freeze({v:1,id:'ochre',site,layer,tick:pose.tick,normal:freeze([...pose.normal]),
      forward:freeze([...pose.forward]),sample:freeze({normal:sample.normal,tick:sample.tick}),
      section:freeze({normal:section.normal,forward:section.forward}),...signals[layer]});
  }
  function evidence(){
    const {cap,bed,base,glass,impact}=Object.fromEntries(layers.map(k=>[k,readings.get(k)??null]));
    const upper=!!(cap&&glass&&cap.marker===glass.marker);
    const lower=!!(base&&impact&&base.marker===impact.marker);
    const water=!!bed;
    const ready=water&&upper&&lower&&impact.age-impact.error>glass.age+glass.error;
    return {readings:freeze({cap,bed,base,glass,impact}),water,upper,lower,ready,solved};
  }
  // A confirmation cites the observations the player actually reviewed.
  // A replacement reading with a different pose cannot inherit it.
  function answer(){
    return {v:1,choice:'water',basis:layers.map(k=>{
      const {tick,normal,forward}=readings.get(k);
      return [tick,normal,forward];
    })};
  }
  function restore(reset){
    if(reset){
      readings.clear();solved=detached=false;
      changed();
    }
    for(const layer of layers){
      if(readings.has(layer))continue;
      let record;
      const valid=read(strataPrefix+layer,raw=>{
        record=observation(layer,raw);
        return !!record&&matches(raw,record);
      });
      if(valid){readings.set(layer,record);changed()}
    }
    if(!solved&&read(verdict,raw=>{
      detached=!evidence().ready||!matches(raw,answer());
      return !detached;
    })){solved=true;changed()}
  }
  // Preserve a broken original while browsing. Retire its orphaned
  // answer only when the player actually fills a gap.
  function repair(){
    if(detached){retire(verdict);detached=false}
  }
  function measure(layer,car){
    if(typeof layer!=='string'||!Object.hasOwn(locations,layer))return result(false,'请先选取层位或测年样本。');
    const site=sites.find(s=>s.key===locations[layer]);
    if(at(car)!==site.key)return result(false,'请驾驶探测车，在'+site.name+'停稳后复查。');
    refresh();
    const {sample,section}=field(site.key);
    if(!sample)return result(false,'请在'+site.name+'按住「采集」两秒采集'+site.resource+'。');
    if(!section)return result(false,'请在'+site.name+'点「测地形」记录剖面。');
    if(readings.has(layer))return result(true,'已复核，保留首次测点和读数。');
    const record=observation(layer,car);
    repair();
    readings.set(layer,record);
    // A previous failed write can leave this reading's prerequisites
    // available only in memory. Never export their dependents alone.
    if(persistent())write(strataPrefix+layer,record);
    changed();
    return result(true,site.name+(record.age?' · 测年 '+record.age+' ± '+record.error+' Ma':' · 层位已复查'));
  }
  function verify(choice){
    refresh();
    const {water,upper,lower,ready}=evidence();
    if(!water)return result(false,'还需实地复查断层西壁中层，单凭两次测年无法确认河槽。');
    if(!upper)return result(false,'还需对照西壁上层与余烬火山玻璃，确认覆盖时间。');
    if(!lower)return result(false,'还需对照西壁下层与星落盆地角砾岩，确认基底时代。');
    if(!ready)return result(false,'两次测年的误差范围不足以区分先后。');
    if(choice==='wind')return result(false,'单靠风蚀难以解释槽底冲刷、圆砾叠瓦排列和向上变细的沉积层。');
    if(choice==='built')return result(false,'冲刷与分选支持流水作用。这些地层没有证明人工开凿或文明活动的证据。');
    if(choice==='reversed')return result(false,'冲击角砾岩被河槽切入，火山灰覆盖沉积物。距今的数值越大，事件越早。');
    if(choice!=='water')return result(false,'请先选择一种形成过程。');
    if(!solved){
      if(persistent())write(verdict,answer());
      solved=true;changed();
    }
    return result(true,'先有撞击基底，再有流水切入、砂砾沉积，最后由火山灰覆盖。'+
      (persistent()?'':'本次判断仅在当前会话保留。'));
  }
  const book=freeze({at,measure,verify,get file(){
    return freeze({...evidence(),sites:freeze(sites.map(({key,name,resource})=>
      freeze({key,name,resource,...field(key)})))});
  }});
  return {restore,repair,book};
}
