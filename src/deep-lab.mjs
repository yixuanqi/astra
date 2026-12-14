import {cruiseStops} from './deep-space.mjs';
import {galaxy,systems} from './catalog.mjs';
import {longLeg} from './cruise.mjs';
import {instruments,cost} from './research.mjs';
import {glyph} from './lab-art.mjs';
import {stageNames} from './survey.mjs';

export const deepGuide={
  N3:['飞往远处的观测点，途中修正航向，接近目标时提前减速。','按 O 选巡航终点。引导模式按住 G，按 J 随时接管。完成至少 '+longLeg+' u 的航程可记录长程航迹。'],
  S3:['打开红外与射电波段。按 2 查看银河，新增三处中段星光。','对微弱光斑记录可见光和红外，定位第一处远星。再对「未知信号」记录红外和射电，取得 P3 研究依据。'],
  P3:['利用两次测向确定候选星或未知信号源的位置。','在太空选择已记录红外的短波候选星。记录首站，横向飞离至少 48 u，再测第二站。回声源需另行测向。'],
  S4:['分辨恒星旁的行星，穿透暗尘。银河星图可见更远的六组信号，并能提前分辨已定位星系的行星。','选择尘埃遮蔽的区域，记录红外后点「穿透尘埃」。也可给已定位的远星记录红外，点「分辨行星」。角距会收入科学档案。'],
};

export function deepHint(k,research){
  if(k==='N3'){
    if(!research.has('N1'))return '先安装 N1 航迹标定，实测一次复航或观测冰环，即可研究 N2。';
    if(!research.has('N2'))return '实测一次复航或观测冰环，在基础与专用中安装 N2 引力助航。';
    return '在 ASTR-004 附近完成一次引力偏转，或分别扫描 ASTR-007 和 ASTR-008。';
  }
  if(k==='S3')return !research.has('S1')?'先安装 S1 回声测绘。':'按住 F 扫描任一天体，或在同一地标采集资源并测地形。';
  if(k==='S4')return '安装 S3，给同一处微弱光斑记录可见光和红外。也可给已到访星系补录红外。';
  return !research.has('S3')?'先研究 S3 多谱成像。':deepGuide.S3[1];
}

const locateName=(id,d)=>cruiseStops.find(s=>s.id===id)?.name??d.name(id);
export function deepReport(e,d){
  if(e.tech==='S4')return galaxy.find(b=>b.id===e.id).name+' · 恒星角距 '+e.angle.toFixed(2)+'° · 距观测点 '+e.distance.toFixed(1)+' u';
  if(e.tech==='N3')return locateName(e.target,d)+' · '+e.distance.toFixed(1)+' u · '+e.time.toFixed(1)+' s';
  if(e.tech==='S3')return '红外 '+e.infrared+' · 射电 '+e.radio+' · 强度差 '+Math.abs(e.radio-e.infrared);
  return (e.id==='frost'?'霜白星系':'回声源')+' · 基线 '+e.baseline.toFixed(1)+' u · 夹角 '+e.angle.toFixed(1)+'° · 误差 '+e.error.toFixed(2)+' u'+
    '<br>坐标 '+e.position.map(n=>n.toFixed(1)).join(' / ');
}

export function deepNetwork(research,selected){
  const file=research.deep.caseFile;
  const node=k=>{
    const owned=research.has(k),done=research.evidence.some(r=>r.tech===k);
    const info=owned?(done?'已实测':'已安装'):cost(k)+' TP';
    return `<button data-tech="${k}" data-owned="${owned}" aria-pressed="${selected===k}">
      ${glyph(k)}<span><small>${k==='N1'?'N1 → N2':k}</small><b>${instruments[k].name}</b></span><em>${info}</em></button>`;
  };
  // Until N2 is visible in the base graph, link to N1 instead.
  const previous=research.visible('N2')?'N2':'N1';
  const sky=research.sky;
  const progress=systems.filter(s=>s.id!=='home'&&sky.status(s.id)!=='hidden').map(({id,planets})=>{
    const stage=sky.status(id),known=planets.filter(sky.known);
    const note=sky.independent(id)?'独立发现':known.length>1?known.length+' 颗行星':
      known.length?sky.label(known[0]):stageNames[stage];
    return `<button data-survey="${id}" data-stage="${stage}">
      <span>${sky.label(id)}　<b>${note}</b></span><small>${sky.hint(id)} ↗</small></button>`;
  }).join('');
  return `<div id="deepBoard"><div id="deepNetwork">
    <div>${node(previous)}<i aria-hidden="true"></i>${node('N3')}</div>
    <div>${node('S1')}<i aria-hidden="true"></i>${node('S3')}</div>
    <div><button id="openCase">${glyph('P1')}<span><small>科学档案 ↗</small><b>冰海回声</b></span>
      <em>${file.solved?'已验证':file.ready?'可验证':file.fix?'已定位':'查阅'}</em></button>${node('P3')}</div>
    <div><span class="opticLink">S3 · 红外记录</span><i aria-hidden="true"></i>${node('S4')}</div>
  </div><div id="skyProgress" aria-label="远星探测进度">${progress}</div></div>`;
}
