import {cruiseStops,periods} from './deep-space.mjs';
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

function clues(deep){
  return [
    {id:'blue',label:'海洋背景',found:deep.has('blue','radio')},
    {id:'drift',label:'冰层背景',found:deep.has('drift','radio')},
    {id:'signal',label:'未知信号',found:!!deep.fix}
  ];
}

export function deepNetwork(research,selected){
  const ready=clues(research.deep).filter(c=>c.found).length;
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
      <em>${research.deep.solved?'已验证':ready+' / 3'}</em></button>${node('P3')}</div>
    <div><span class="opticLink">S3 · 红外记录</span><i aria-hidden="true"></i>${node('S4')}</div>
  </div><div id="skyProgress" aria-label="远星探测进度">${progress}</div></div>`;
}

// All rows span the same interval. A blank trace must not disclose a
// period that has yet to be measured by the player.
function signalTrace({id,label,found}){
  const p=periods[id],width=432;
  let line='';
  if(found)for(let t=0;t<=width;t++){
    const phase=2*Math.PI*(t/20-.65)/p;
    const y=24-18*(.5+.5*Math.cos(phase))**14+1.6*Math.sin(phase);
    line+=(t?'L':'M')+t+' '+y.toFixed(1);
  }
  return `<div class="signalTrace" data-clue="${id}" data-found="${found}">
    <b>${label}</b>
    <svg viewBox="0 0 432 32" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 24H432" stroke-dasharray="2 6" opacity=".45"/>
      ${found?'<path d="'+line+'" vector-effect="non-scaling-stroke"/>':''}
    </svg><span>${found?p.toFixed(1)+' s':id==='signal'?'待定位':'待观测'}</span></div>`;
}

export function deepCase(research){
  const deep=research.deep,lines=clues(deep),evidence=lines.filter(c=>c.found);
  const ready=lines.every(c=>c.found),missing=lines.slice(0,2).filter(c=>!c.found);
  const required=missing.length?'S3':'P3';
  const clue=missing.length?'用 S3 在深空星图对 '+missing.map(c=>c.id==='blue'?'ASTR-001':'ASTR-009').join('、')+' 记录射电背景。':
    '用 P3 在太空从两处位置进行射电测向，定位未知信号。';
  const action=research.has(required)?'<button data-open-sky>深空星图 ↗</button>':
    '<button data-inspect="'+required+'">查看研究 ↗</button>';
  const options=[['ocean','海洋背景'],['ice','冰层背景'],['remote','独立的远端信号']];
  const explanation='测向交点与两处背景的位置不同，周期也都不吻合。它是独立的远端信号。成因仍然未知，尚无证据能证明它来自生命。';
  const visit=deep.visited?'近场射电记录 · 周期仍为 '+periods.signal.toFixed(1)+' 秒，未发现可见天体。':
    deep.fix?'可飞到距信号源 20 u 内，再做一次射电观测。':'';
  const related=research.evidence.filter(e=>['B2','S2'].includes(e.tech)).map(e=>e.section.title);
  return `<details id="deepCase" data-solved="${deep.solved}" ${evidence.length||research.has('S3')?'open':''}>
    <summary><span>冰海回声</span><small>${deep.solved?'已验证':ready?'可以验证':'证据 '+evidence.length+' / 3'}</small></summary>
    <div class="caseBody">
      <p>这段周期信号来自海洋、冰层，还是更远的地方？</p>
      <div class="caseTraces">${lines.map(signalTrace).join('')}<small>按实测周期模拟波形 · 同一时间尺度</small></div>
      ${!ready?`<div class="caseNext"><p>${clue}</p>${action}</div>`:deep.solved?'':
        `<div id="caseChoices" role="group" aria-label="选择信号来源">
          ${options.map(([id,label])=>`<button data-hypothesis="${id}" aria-pressed="false">${label}</button>`).join('')}
          <button id="verifyHypothesis" disabled>验证假说</button></div>`}
      <p id="caseFeedback" role="status">${deep.solved?explanation:''}</p>
      ${visit?`<div class="caseNext"><p>${visit}</p>${ready?action:''}</div>`:''}
      ${related.length?`<p class="caseRelated">相关地表测线 · ${related.join('、')}。这些剖面记录了地形，射电周期需要另行观测。</p>`:''}
    </div></details>`;
}
