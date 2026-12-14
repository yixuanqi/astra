import {remoteFieldSites} from './field-research.mjs';

// Each site supplies one dedicated component. Quantities, labels, prices,
// spent stock and scientific conclusions are never trusted to a save file.
export const voyageTech=Object.freeze({
  A4:{name:'蜂巢推力室',result:'沙丘与长壁',cost:20,reward:16,
    effect:'星际加速度 84 → 120 u/s²',sites:['amber:2','amber:3'],
    use:'将琥珀砂烧成衬层，以蜂巢砂岩作骨架，减轻推力室的质量。'},
  C4:{name:'霜晶制动器',result:'冰原与晶脊',cost:20,reward:16,
    effect:'自动制动 64 → 80 u/s²',sites:['prism:2','prism:3'],
    use:'用银辉霜粒包覆六棱晶簇，让制动器更快散热，缩短自动减速距离。'},
  N4:{name:'双星巡航芯',result:'盐洼与冰井',cost:32,reward:24,parents:['A4','C4'],
    effect:'星际极速 240 → 320 u/s',sites:['amber:4','prism:4'],
    use:'用盐晶校准光路，以深井蓝冰冷却芯体，让飞船在长航段维持更高速度。'}
});
export const voyageCodes=Object.keys(voyageTech);
const components={
  'amber:2':'陶瓷衬层','amber:3':'蜂巢骨架','amber:4':'盐晶透镜',
  'prism:2':'霜粒涂层','prism:3':'晶簇散热片','prism:4':'蓝冰冷芯'
};
export const materials=new Map(remoteFieldSites.map(site=>[site.key,Object.freeze({
  ...site,part:components[site.key],world:site.id==='amber'?'珀沙星':'晶潮星',
  tech:voyageCodes.find(k=>voyageTech[k].sites.includes(site.key))
})]));

// Both traverses cover 2.4 u at the same sampling interval, irrespective
// of the planet radius or heading. Compare local relief, not orbital radii.
export function profileStats(section){
  const values=section.profile,step=2.4/(values.length-1);
  let grade=0;
  for(let i=1;i<values.length;i++)grade=Math.max(grade,Math.abs(values[i]-values[i-1])/step);
  return {relief:section.high-section.low,slope:Math.atan(grade)*180/Math.PI,
    depth:section.high-section.h};
}

export function createVoyage({field,has,reported,prefix,read,write,changed}){
  const processed=new Set();
  const slot=key=>prefix+'refined:'+key;
  const stock=key=>{
    const site=materials.get(key);
    if(!site||!field(key).paired)return 'missing';
    if(has(site.tech))return 'used';
    return processed.has(key)?'ready':'raw';
  };
  function restore(){
    for(const key of materials.keys()){
      if(stock(key)!=='raw')continue;
      const {sample}=field(key);
      if(read(slot(key),v=>v?.site===key&&v.tick===sample.tick)){
        processed.add(key);changed();
      }
    }
  }
  function refine(key){
    if(stock(key)!=='raw')return false;
    processed.add(key);
    write(slot(key),{site:key,tick:field(key).sample.tick});
    changed();
    return true;
  }
  function requirements(k){
    const t=voyageTech[k];
    return [
      ...(t.parents??[]).map(tech=>({tech,label:voyageTech[tech].result+'报告',met:has(tech)&&reported(tech)})),
      ...t.sites.map(site=>({site,label:materials.get(site).part,met:processed.has(site)&&field(site).paired}))
    ];
  }
  function lines(keys){
    if(!keys.every(key=>materials.has(key)&&field(key).paired))return null;
    return keys.map(key=>({label:materials.get(key).name,section:field(key).section}));
  }
  // Pending reports are parsed before the installation ledger is replayed.
  // The ledger alone decides whether a valid observation may award TP.
  function measurement(tech,r){
    if(!voyageCodes.includes(tech)||r?.id!=='space'||!Number.isSafeInteger(r.tick)||r.tick<0)return null;
    const pair=lines(voyageTech[tech].sites);
    if(!pair)return null;
    return {tech,id:'space',tick:r.tick,stats:pair.map(line=>profileStats(line.section))};
  }
  return {restore,requirements,measurement,book:Object.freeze({stock,refine,lines})};
}
