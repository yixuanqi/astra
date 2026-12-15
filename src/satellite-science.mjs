import {layoutId,workshop} from './catalog.mjs';
import {satelliteFieldSites} from './field-research.mjs';
import {surfaceRegion} from './rover.mjs';

// Case files cite the two independent field records at each stop. Readings
// are recomputed from the original sample position, never the chart pin.
const cases=new Map([
  ['kiln',{
    metric:'glass',label:'玻璃相',unit:'%',digits:1,
    question:'洼地里的岩石为什么像玻璃？',
    instruction:'标记玻璃相占比最高的样本，比较它和环缘的海拔。',
    clue:'玻璃相多的地方，岩石曾快速冷却。坑外岩屑能帮助判断热源。',
    answer:'impact',
    options:[
      ['lava','熔岩沿坡流进洼地','熔岩也会形成玻璃。但从破碎环缘向外放射的岩屑，是怎样越过高处的？'],
      ['impact','撞击熔化坑心，岩屑向外抛射'],
      ['weathering','缓慢风化在低处堆积碎屑','风化能破碎岩石。哪一种过程还能提供熔融和焊结所需的热量？']
    ],
    result:'坑心的玻璃相最丰富，高处有焊结角砾，外坡有放射状岩屑。一次高能撞击能够同时解释熔融和抛射。要判断撞击年代，还得另找定年证据。'
  }],
  ['rime',{
    metric:'bands',label:'可辨冰层',unit:' 层',digits:0,
    question:'裂谷和隆脊经历了同一种形变吗？',
    instruction:'标记层数最多的冰样。与平光原相比，层数增加时地表是抬升还是下陷？',
    clue:'以平光原的透明层冰作参照。裂壁上的霜晶能记录新暴露的表面。',
    answer:'compression',
    options:[
      ['fallout','整片冰面均匀积霜','均匀积霜应在平原上留下相近的厚层。隆脊处的揉皱从何而来？'],
      ['sublimation','谷底升华，山脊保留原有层数','升华可以加深谷地。请把隆脊的层数和未受挤压的平原对照。'],
      ['compression','冰面局部张裂，邻近冰层受挤叠起']
    ],
    result:'谷壁的霜晶和隆脊的揉皱冰片指向两种形变。高处层数超过平原，符合冰层挤压叠置。仅凭这三条剖面还无法判断开裂与挤压的先后。'
  }],
  ['shoal',{
    metric:'median',label:'中值粒径',unit:' mm',digits:2,minimum:true,
    question:'细粉为什么集中在暗色洼地？',
    instruction:'标记中值粒径最小的样本。按测点海拔排列三处样本，观察粒径变化。',
    clue:'中值粒径越小，样本总体越细。鞍部的混合颗粒介于两端之间吗？',
    answer:'sorting',
    options:[
      ['sorting','表层颗粒反复移动，细粉在低处汇集'],
      ['uniform','一层均匀的尘埃覆盖了整个表面','如果覆盖层一致，三处的粒径应很接近。再比一次两端的样本。'],
      ['boulders','大块岩石沿坡滚动，堆在最低处','沿坡滚动是可能的。但最低处样本的中值粒径应当更大还是更小？']
    ],
    result:'高处保留棱角砾，鞍部颗粒混杂，低处集中细粉。样本符合沿地势分选的解释。触发移动的原因仍需连续观测。'
  }]
]);
for(const study of cases.values()){
  study.options.forEach(Object.freeze);
  Object.freeze(study.options);
  Object.freeze(study);
}
export const satelliteIds=Object.freeze(workshop.bodies.filter(b=>cases.has(workshop.profile(b.id))).map(b=>b.id));
export const satellitePrefix='astra:research:1:satellite:'+layoutId+':';
export const satelliteKeys=Object.freeze(satelliteIds.map(id=>satellitePrefix+id));
const locations=new Map(satelliteIds.map(id=>[id,satelliteFieldSites.filter(s=>s.id===id)]));
const fail=message=>({ok:false,message});
function same(a,b){
  if(!b||typeof b!=='object')return a===b;
  return !!a&&typeof a==='object'&&Array.isArray(a)===Array.isArray(b)&&
    Object.keys(a).length===Object.keys(b).length&&
    Object.keys(b).every(k=>Object.hasOwn(a,k)&&same(a[k],b[k]));
}

export function createSatelliteScience({field,read,write,retire,refresh,persistent,changed}){
  const verdicts=new Map(),detached=new Set(),session=new Map();
  function file(id){
    if(!locations.has(id))return null;
    const study=cases.get(workshop.profile(id));
    const sites=locations.get(id).map(site=>{
      const {sample,section,paired}=field(site.key);
      const value=sample?surfaceRegion(id,sample.normal)[study.metric]:null;
      const reading=Number.isFinite(value)?value.toFixed(study.digits)+study.unit:'';
      const missing=paired?'':sample?'缺剖面':section?'缺样本':'缺样本和剖面';
      return {site,sample,section,paired,value,reading,missing};
    });
    const ready=sites.length===3&&sites.every(e=>e.paired&&Number.isFinite(e.value));
    const verdict=verdicts.get(id);
    return {id,study,sites,ready,solved:!!verdict,marked:verdict?.marked,choice:verdict?.choice};
  }
  function finding(f){
    if(!f.ready)return null;
    const {study,sites,id}=f;
    const extremum=study.minimum?Math.min:Math.max;
    const best=extremum(...sites.map(s=>s.value));
    const matches=sites.filter(s=>s.value===best);
    if(matches.length!==1)return null;
    // The test is meaningful only if the field sections actually show the
    // expected topography. Profiles can be taken independently of the samples.
    const byHeight=sites.slice().sort((a,b)=>a.section.h-b.section.h);
    const target=matches[0];
    if(byHeight[0].section.h>=byHeight[1].section.h||byHeight[1].section.h>=byHeight[2].section.h||
       target!==byHeight[workshop.profile(id)==='rime'?2:0])return null;
    if(workshop.profile(id)==='shoal'&&byHeight[1].value>=byHeight[2].value)return null;
    return {v:1,id,marked:target.site.key,choice:study.answer,basis:sites.map(({site,sample,section})=>({
      site:site.key,sample:{tick:sample.tick,normal:sample.normal},
      section:{normal:section.normal,forward:section.forward}
    }))};
  }
  function restore(reset){
    if(reset){verdicts.clear();detached.clear();changed()}
    for(const id of satelliteIds){
      if(verdicts.has(id))continue;
      const valid=raw=>{
        const expected=finding(file(id));
        if(!expected||!same(raw,expected)){detached.add(id);return false}
        detached.delete(id);
        verdicts.set(id,expected);changed();
        return true;
      };
      if(session.has(id)){
        if(session.get(id))valid(session.get(id));
      }else read(satellitePrefix+id,valid);
    }
  }
  // Never turn a replacement exposure into a new player decision.
  function repair(id){
    if(!detached.delete(id))return;
    if(session.has(id)||!persistent())session.set(id,null);
    else retire(satellitePrefix+id);
  }
  function verify(id,marked,choice){
    if(!locations.has(id))return fail('请先选择调查目标。');
    const previous=finding(file(id));
    refresh();
    const current=file(id),{study,sites}=current;
    const missing=sites.filter(s=>!s.paired).map(s=>s.site.name+s.missing);
    if(missing.length)return fail(missing.join('，')+'。');
    const next=finding(current);
    if(!next)return fail('当前读数与剖面不支持预期的高低关系，暂时无法判断。');
    if(!same(previous,next))return fail('现场记录已变化，请复核后重新判断。');
    const point=sites.find(e=>e.site.key===marked);
    if(!point)return fail(study.instruction);
    if(marked!==next.marked)return fail(point.site.name+'的'+study.label+'为 '+point.reading+'。'+study.instruction);
    const option=study.options.find(([key])=>key===choice);
    if(!option)return fail('请选择能解释这组读数的假说。');
    if(choice!==next.choice)return fail(option[2]);
    const points=current.solved?0:workshop.rewards(id).experiment;
    if(!current.solved){
      repair(id);
      if(!persistent()||!write(satellitePrefix+id,next))session.set(id,next);
      else session.delete(id);
      verdicts.set(id,next);changed();
    }
    return {ok:true,points,message:study.result+(points?'　+'+points+' TP':'')+(session.has(id)?' 本次判断仅在此会话保留。':'')};
  }
  return {restore,repair,
    get points(){return [...verdicts.keys()].reduce((sum,id)=>sum+workshop.rewards(id).experiment,0)},
    book:{file,verify},get persistent(){return !session.size}};
}
