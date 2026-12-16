import {layoutId,workshop} from './catalog.mjs';
import {surfaceRegion} from './rover.mjs';
import {beamAngles,beamKey,faceKey,exposure,beamPair,matchFace} from './diamond-science.mjs';
import {orbitTargets,measureOrbit,compareOrbit} from './gold-orbit.mjs';

const freeze=Object.freeze;
export const metalWorlds=orbitTargets;
export const metalTech=freeze({
  E1:freeze({field:'物质研究',name:'元素分析仪',result:'元素响应谱',metalTech:true,cost:20,reward:4}),
  D1:freeze({field:'物质研究',name:'轨道测重仪',result:'双轨密度比',metalTech:true,cost:40,reward:4})
});
export const metalPrefix='astra:research:1:metal:'+layoutId+':';
export const metalKeys=freeze(['15','70','contrast','case',faceKey,...beamAngles.map(beamKey),...metalWorlds.flatMap(id=>[id+':a',id+':b'])].map(k=>metalPrefix+k));
const fail=message=>({ok:false,message,points:0});
const same=(a,b)=>a===b||!!a&&!!b&&typeof a==='object'&&typeof b==='object'&&
  Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&
  Object.keys(b).every(k=>Object.hasOwn(a,k)&&same(a[k],b[k]));
function immutable(value){
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){
    Object.values(value).forEach(immutable);
    freeze(value);
  }
  return value;
}

// Synthetic bench. The photometer stays fixed at the mirror angle for
// 15 degrees. A broad, diffuse lobe changes much less than a narrow one.
function reflect(specular,angle){
  const offset=(angle-15)*Math.PI/180;
  const diffuse=.31*(.8+.2*Math.cos(offset));
  return Math.round(100*(specular*.94*Math.exp(-5*offset*offset)+(1-specular)*diffuse));
}
// Three normalized line intensities, in simulation channels. Never report
// a mass fraction or extrapolate the interior from surface samples.
export const goldStandard=freeze([100,62,36]);
export const carbonStandard=freeze([48,74,100]);
function lines(id,kind,normal){
  const scatter=Math.round(2*Math.sin(normal[0]*37+normal[2]*12));
  const ref=id==='diamond'?carbonStandard:goldStandard;
  const spectrum=id==='diamond'?[48+scatter,kind===3?62:74+(kind-3),100]:id==='gold'?[100,62+scatter,36+(kind-3)]:[32+scatter,96,73-kind];
  return freeze({spectrum:freeze(spectrum),deviation:Math.max(...spectrum.map((x,i)=>Math.abs(x-ref[i])))});
}

export function createMetalStudy({field,read,write,retire,has,record,archive,refresh,persistent,changed}){
  const entries=new Map(),session=new Map(),detached=new Set(),orphaned=new Set();
  const saved=()=>persistent()&&!session.size;
  const points=()=>(entries.has('contrast')?workshop.rewards('gold').experiment:0)+
    (entries.has(faceKey)?workshop.rewards('diamond').experiment:0);
  function sites(id){
    return [2,3,4].map(kind=>{
      const key=id+':'+kind,{sample,section,paired}=field(key);
      const region=workshop.get(id).regions[kind];
      return {key,kind,name:region.name,material:region.sample,sample,section,paired,
        specular:id==='gold'&&paired?surfaceRegion(id,sample.normal).specular:null};
    });
  }
  function citation(id){
    const rows=sites(id);
    if(!rows.every(r=>r.paired))return null;
    return immutable(rows.map(({key,sample,section})=>({key,sample,normal:section.normal,forward:section.forward})));
  }
  const windows=id=>['a','b'].map(k=>entries.get(id+':'+k)).filter(Boolean);
  const pair=id=>windows(id).length===2?compareOrbit(...windows(id)):null;
  const supported=tech=>metalWorlds.some(id=>tech==='E1'?
    sites(id).filter(s=>s.paired).length>=2:pair(id)?.ok);
  function angleModel(angle){
    const basis=citation('gold');
    if(!basis||![15,70].includes(angle))return null;
    const readings=sites('gold').map(row=>reflect(row.specular,angle));
    return readings.every(Number.isFinite)?immutable({v:1,angle,basis,readings}):null;
  }
  function interpretation(){
    const first=entries.get('15'),last=entries.get('70');
    if(!first||!last)return null;
    const change=first.readings.map((v,i)=>v-last.readings[i]);
    if(!(change[0]>change[1]&&change[1]>change[2]))return null;
    return immutable({v:1,choice:'texture',first,last});
  }
  function finding(){
    const bench=entries.get('contrast'),element=record('E1:gold'),orbit=record('D1:gold');
    if(!bench||!element||!orbit||!element.lines.every(line=>line.deviation<=3))return null;
    return immutable({v:1,choice:'surface',basis:bench.first.basis,orbits:orbit.basis,
      exposures:[element.at,orbit.at]});
  }
  function replay(key,build){
    let model=null;
    const check=raw=>{
      const expected=build(raw);
      if(!expected||!same(expected,raw)){detached.add(key);return false}
      model=immutable(expected);
      return true;
    };
    if(session.has(key))check(session.get(key));
    else read(metalPrefix+key,check);
    if(model){entries.set(key,model);changed()}
  }
  const beams=()=>beamAngles.map(angle=>entries.get(beamKey(angle)));
  const readFace=raw=>{
    const pair=[raw?.first?.angle,raw?.last?.angle].map(a=>entries.get(beamKey(a)));
    return pair.every(Boolean)?matchFace(pair):null;
  };
  function restore(reset){
    if(reset){entries.clear();detached.clear()}
    for(const id of metalWorlds)for(const k of ['a','b']){
      const key=id+':'+k;
      if(!entries.has(key))replay(key,raw=>{
        if(raw?.id!==id||!measureOrbit(raw))return null;
        if(k==='b'&&(!entries.has(id+':a')||!compareOrbit(entries.get(id+':a'),raw).ok))return null;
        return raw;
      });
    }
    for(const angle of [15,70])if(!entries.has(String(angle)))replay(String(angle),()=>angleModel(angle));
    if(!entries.has('contrast'))replay('contrast',interpretation);
    for(const angle of beamAngles){
      const key=beamKey(angle);
      if(!entries.has(key))replay(key,()=>exposure(angle,citation('diamond')));
    }
    if(!entries.has(faceKey))replay(faceKey,readFace);
  }
  function restoreCase(){
    if(!entries.has('case'))replay('case',finding);
  }
  function repair(){
    // A later repair of a prerequisite must not reinstate a retired choice.
    for(const k of detached){
      if(saved())retire(metalPrefix+k);
      else session.set(k,null);
    }
    detached.clear();
    for(const key of orphaned)retire(key);
    orphaned.clear();
  }
  function save(key,value,message){
    const before=points();
    repair();
    if(!entries.has(key)){
      if(!saved()||!write(metalPrefix+key,value))session.set(key,value);
      entries.set(key,immutable(value));
      changed();
    }
    const gain=points()-before;
    return {ok:true,points:gain,message:message+(gain?'　+'+gain+' TP':'')+(saved()?'':'　仅本次会话')};
  }
  function expose(angle){
    const current=citation('gold');
    refresh();
    const model=angleModel(angle);
    if(!model)return fail('请把三处样本与原地剖面配对，再改变入射角。');
    if(!same(current,model.basis))return fail('样本已更新，请核对新剖面。');
    return save(String(angle),model,'已记录 '+angle+'° 时的三处相对亮度。');
  }
  function compare(choice){
    const before=interpretation();
    refresh();
    const result=interpretation();
    if(!result)return fail('先用两个角度分别照亮三份样本。');
    if(!same(before,result))return fail('读数已更新，请重新比较。');
    if(choice!=='texture')return fail('同一块亮片只改变角度，读数就变了。亮度无法直接给出纯度。');
    return save('contrast',result,'镜面变化最大，细粉变化最小。表面纹理会影响反光。');
  }
  function illuminate(angle){
    const basis=citation('diamond');
    refresh();
    const model=exposure(angle,citation('diamond'));
    if(!model)return fail('将三处样本与各自剖面配对后，再选择入射角。');
    if(!same(basis,model.basis))return fail('样本有变动，请复查三处剖面。');
    const key=beamKey(angle),next=beamAngles.map(a=>a===angle?model:entries.get(beamKey(a)));
    const hint=entries.has(faceKey)?'可切换样本回看光路。':beamPair(next)?'比较两档片内角和散射。':'还需相隔至少 25° 的另一档，可试 '+(angle===65?20:65)+'°。';
    return save(key,model,angle+'° 光路已记录。'+hint);
  }
  function identify(choice){
    const prior=beamPair(beams());
    refresh();
    const pair=beamPair(beams());
    if(!pair)return fail('需要相隔至少 25° 的两档记录。试试将光源转到 65°。');
    if(!same(prior,pair))return fail('读数已更新，请核对两档光路。');
    const result=matchFace(pair);
    if(!result)return fail('无法分辨唯一断面，请复查样本与剖面。');
    if(result.choice!==choice)return fail('明亮的白斑也可能来自散射。再看哪一行的两次片内角都接近棱镜林。');
    return save(faceKey,result,'两种断面的折射接近，光束也都很集中。');
  }
  function weigh(raw){
    refresh();
    const id=raw?.id;
    if(!metalWorlds.includes(id)||!measureOrbit(raw))return fail('轨道记录无效，请关闭机动后稳定滑行。');
    const records=windows(id);
    if(records.length===2)return fail('两档轨道已保存，可在这里复查。');
    if(records.length){
      const result=compareOrbit(records[0],raw);
      if(!result.ok)return fail(result.message);
    }
    return save(id+(records.length?':b':':a'),structuredClone(raw),
      records.length?'已取得两档独立估算。':'第一档已存。换一个相差至少 2 u 的高度复测。');
  }
  // Instrument results use the normal research ledger. Only references and
  // observation times are serialized. The first valid result is paid once.
  function measurement(tech,data){
    const id=data?.id;
    if(!metalWorlds.includes(id)||!Number.isSafeInteger(data.tick)||data.tick<0)return null;
    const basis=tech==='E1'?citation(id):tech==='D1'&&pair(id)?.ok?windows(id):null;
    if(!basis||!same(data,{id,tick:data.tick,basis,at:data.at}))return null;
    return immutable({tech,id,tick:data.tick,basis,...(tech==='E1'?
      {lines:basis.map((s,i)=>lines(id,i+2,s.sample.normal))}:{estimate:pair(id)})});
  }
  function analyze(tech,id,tick){
    if(!metalWorlds.includes(id)||!Object.hasOwn(metalTech,tech))return fail('请选择测量目标。');
    const basis=tech==='E1'?citation(id):windows(id);
    refresh();
    if(!has(tech))return fail('先安装 '+metalTech[tech].name+'。');
    const m=measurement(tech,{id,tick,basis,at:0});
    if(!m)return fail(tech==='E1'?'需复核同一天体的三处配对样本。':'请先在同一天体取得两档稳定轨道。');
    repair();
    const gain=archive(m);
    return {ok:true,points:gain,message:metalTech[tech].result+'已归档'+(gain?'　+'+gain+' TP':'　·　未重复计分')};
  }
  function verify(choice){
    const before=finding();
    refresh();
    const result=finding();
    if(!result)return fail('还需要反光比较、三处元素响应和两档轨道测重。');
    if(!same(result,before))return fail('测量已更新，请复查后再判断。');
    if(choice==='whole')return fail('测重得到整颗天体的平均值。相同均值也可能来自不同的内部层次。');
    if(choice==='coating')return fail('峡谷的新鲜断口也与参照相符。仅靠一层表面镀层很难解释三份样本。');
    if(choice!=='surface')return fail('请选择证据支持的解释。');
    return save('case',result,'已归档当前解释。');
  }
  function file(id){
    if(!metalWorlds.includes(id))return null;
    const rows=sites(id),orbits=windows(id);
    return {id,sites:rows,ready:rows.every(r=>r.paired),orbits,estimates:orbits.map(measureOrbit),
      pair:pair(id),elements:record('E1:'+id),density:record('D1:'+id),
      angles:id==='gold'?[entries.get('15'),entries.get('70')]:[],
      ...(id==='diamond'?{beams:beams(),face:entries.get(faceKey),compared:entries.has(faceKey),solved:entries.has(faceKey)}:
        {compared:id==='gold'&&entries.has('contrast'),solved:id==='gold'&&entries.has('case')})};
  }
  return {restore,restoreCase,repair,measurement,supported,
    checkSlot(key,valid){if(valid)orphaned.delete(key);else orphaned.add(key)},get points(){return points()},
    get persistent(){return !session.size},
    book:freeze({expose,compare,illuminate,identify,weigh,analyze,verify,file,owns:key=>entries.has(key.slice(metalPrefix.length))})};
}
