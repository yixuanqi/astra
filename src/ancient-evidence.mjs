// Evidence is read from the validated science files, never from save flags.
// A tick identifies a reading within a flight. It cannot date a specimen or
// tell which of two readings from different flights was collected first.
import {iceDepths} from './ice-core.mjs';

const freeze=Object.freeze;
const groups=freeze([3,2]);
const codes={blue:'ASTR-001',drift:'ASTR-009',ochre:'ASTR-010'};
const name=(d,id)=>d.name?.(id)??codes[id];
const known=(d,id)=>d.info?.(id)?.scanned||d.info?.(id)?.landed;
const state=(ready,partial)=>ready?'ready':partial?'partial':'empty';

function waterRow(d,micro,ice){
  const samples=(d.evidence??[]).filter(e=>e.type==='sample'&&e.id==='blue');
  const rings=micro.observations.filter(o=>o.key.startsWith('sample:blue:')&&o.shape==='ring');
  // Other samples can be opened or verified later. Cite the pair actually
  // compared to the ice, even if another pair sorts first in the microscope.
  const pair=ice.water??micro.water;
  const key=pair??rings[0]?.key??samples[0]?.key;
  const sample=samples.find(s=>s.key===key);
  const slide=rings.find(o=>o.key===key);
  const site=sample?.site?sample.site+' · ':'';
  const detail=pair?site+'同份水样的两颗微粒都有内圈和点群。':
    slide?site+'已找到一颗环形微粒。':sample?site+'原样已留存。':'缺少原始水样。';
  const hint=pair?'':sample||slide?'用 B1 明暗场复查同一水样，找齐两颗环形微粒。':
    known(d,'blue')?'在水面降落，采集一份水样。':'先扫描 '+name(d,'blue')+'，寻找可取样的水面。';
  return freeze({id:'water',title:name(d,'blue')+' · 水样',state:state(pair,sample||slide),
    detail,age:'微粒形成时间未知',hint,tick:sample?.tick??slide?.source.tick??null});
}

function iceHint(d,ice,micro){
  if(ice.linked)return '';
  if(!ice.cores.length&&!known(d,'drift'))return '先扫描 '+name(d,'drift')+'，寻找分层取样点。';
  if(!ice.cores.length)return '到层冰台配对样本和剖面，分层取冰。';
  const missing=iceDepths.filter(depth=>!ice.cores.some(c=>c.depth===depth));
  if(missing.length)return '回层冰台，在同一孔位补采 '+missing.join('、')+' m 冰样。';
  if(!ice.ready)return '用 B1 补齐五层冰样的明暗场记录。';
  if(!ice.solved)return '在冰下世界标出点群集中层，对照表面和邻层后核验。';
  if(!micro.water)return '用 B1 复查同份水样的两颗环形微粒，再与冰芯比较。';
  if(!micro.sand)return '在地层调查读取中层，回舱用 B1 寻找细砂中的环状压印。';
  if(!micro.control)return '用 B1 记录内置封装气泡的明暗场。';
  return '在冰下世界对照水样、细砂和气泡，提出可检验的假说。';
}

function iceRow(d,ice,micro){
  const peak=ice.solved?ice.views.find(v=>v.depth===ice.marked):null;
  const detail=peak?'本孔仅 '+peak.depth+' m 见 '+peak.groups+' 个带点群的环，表面和邻层未见。':
    ice.cores.length?'已取 '+ice.cores.length+' 层冰样，完成 '+ice.views.length+' 层双场复查。':'尚无标明深度的冰样。';
  return freeze({id:'ice',title:name(d,'drift')+' · 冰芯',state:state(ice.linked,ice.cores.length),
    detail,age:'冰层封存年代未知',hint:iceHint(d,ice,micro),tick:peak?.source.tick??ice.cores[0]?.tick??null});
}

function rockRow(d,strata){
  const {cap,bed,base,glass,impact}=strata.readings;
  const first=bed??base??cap??impact??glass;
  const started=first||strata.sites.some(s=>s.sample||s.section);
  const detail=strata.solved?'撞击形成底层 → 流水沉砂 → 火山灰覆盖。':
    bed?'槽底切入旧岩层，圆砾向上渐变为细砂。':first?'层位关系待复核。':'缺少层位读数。';
  const dates=[];
  if(impact)dates.push('熔体 '+impact.age+' ± '+impact.error+' Ma');
  if(glass)dates.push('玻璃 '+glass.age+' ± '+glass.error+' Ma');
  if(strata.ready)dates.push('推断中层沉积于距今 '+(impact.age+impact.error)+' 至 '+(glass.age-glass.error)+' Ma');
  const hint=strata.solved?'':!started&&!known(d,'ochre')?'先扫描 '+name(d,'ochre')+'，寻找岩层露头。':
    !bed||!base||!cap?'到断层西壁配对样本和剖面，读取上、中、底层。':
    !impact?'到星落盆地测定冲击熔体年代。':!glass?'到余烬火山测定火山玻璃年代。':
    '在时间的痕迹比对标记，核验地层形成顺序。';
  return freeze({id:'rock',title:name(d,'ochre')+' · 地层',state:state(strata.solved,started),
    detail,age:dates.join(' · ')||'沉积年代未知',hint,tick:first?.tick??null});
}

function echoRow(d,deep,timing){
  const {signal,blue,drift}=deep.traces;
  const periods=[];
  if(signal)periods.push('信号 '+signal.period+' s');
  if(blue)periods.push(name(d,'blue')+' '+blue.period+' s');
  if(drift)periods.push(name(d,'drift')+' '+drift.period+' s');
  const detail=periods.length?(deep.solved?'独立来向 · ':'周期 · ')+periods.join(' / '):'缺少射电记录。';
  const steps={
    S3:'安装 S3，在深空星图选择未知信号。',
    ir:'在深空星图记录未知信号的红外。',
    signal:'在深空星图记录未知信号的射电。',
    P3:deep.multispectral?'安装 P3 双站测向。':'回到未知信号复测红外或射电，补齐 S3 波段差异图。',
    first:'在太空测量未知信号的第一站方位。',
    second:'横向飞离首站至少 48 u，再做第二站测向。',
    blue:'在深空星图补录 '+name(d,'blue')+' 的射电背景。',
    drift:'在深空星图补录 '+name(d,'drift')+' 的射电背景。'
  };
  const hint=!deep.solved?steps[deep.missing[0]]??'在冰海回声比对双站来向和三条周期，核验解释。':
    !timing?'用 P2 脉冲授时实测两站时差。':!deep.visited?'可前往交点附近复测射电。':'';
  return freeze({id:'echo',title:'深空 · 射电',state:state(deep.solved,deep.infrared||periods.length),
    detail,age:'信号起始年代未知',hint,tick:signal?.tick??blue?.tick??drift?.tick??null});
}

// A prediction cites these immutable observations. Extra slides, timing and
// later near-field recordings must not rewrite its original references.
function citations(ice,strata,deep){
  const pose=({position,tick})=>freeze({position,tick});
  const {signal,blue,drift}=deep.traces;
  return freeze({
    slides:ice.basis,depth:ice.marked,slices:ice.views,layers:strata.readings,
    stations:freeze([pose(deep.fix.a),pose(deep.fix.b)]),
    radio:freeze({signal:pose(signal),blue:pose(blue),drift:pose(drift)})
  });
}

export function ancientEvidence({discovery,micro,ice,strata,deep,timing}){
  const rows=freeze([waterRow(discovery,micro,ice),iceRow(discovery,ice,micro),
    rockRow(discovery,strata),echoRow(discovery,deep,timing)]);
  const ready=ice.linked&&strata.solved&&deep.solved;
  return freeze({rows,ready,pattern:ice.linked?groups:null,basis:ready?citations(ice,strata,deep):null});
}
