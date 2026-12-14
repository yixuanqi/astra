// The archive and logbook read the same validated observations as the chart.
// A recorded sample is reconstructed at its original position and tick, never
// at the pilot's current location. A missing reading has no waveform.
import {flightConfig} from './tuning.mjs';

const sources=[
  ['blue','海洋背景','ASTR-001'],
  ['drift','冰层背景','ASTR-009'],
  ['signal','信号初测','未知信号'],
  ['near','近场复测','回声源'],
];
const hypotheses=[
  ['ocean','海洋背景','如果来自海洋，信号应与海洋背景的周期和来向相符。'],
  ['ice','冰层背景','如果来自冰层，信号应与冰层回波的周期和来向相符。'],
  ['remote','独立的远端信号','如果是独立信号，交点应在两处背景之外，节律也应不同。'],
];
const coord=p=>p.map(n=>n.toFixed(1)).join(' / ');
const time=r=>(r.tick/flightConfig.stepHz).toFixed(2)+' s';
const instrument=(tech,text)=>`<button data-inspect="${tech}">${text} ↗</button>`;
const review=(id,text)=>`<button data-review="${id}"${id==='signal'?' data-open-sky':''}>${text} ↗</button>`;
const period=sample=>sample.period.toFixed(1)+' s';

export function echoSummary(file){
  const status=file.solved?'已验证':file.ready?'可验证假说':file.fix?'已定位，待补背景':
    file.bearings.length?'已记录首站':file.traces.signal?'已记录周期，待定位':'查看射电线索';
  return status+(file.visited?' · 已近测':file.fix?' · 未近测':'');
}

// Both evidence axes are optional. In particular, a near-field visit cannot
// stand in for a missing background or a choice by the player.
export function missingEvidence(file){
  const {hasS3,hasP3,infrared,traces,fix,bearings}=file;
  const rows=[];
  if(!hasS3)rows.push('用 S3 多谱成像接收红外和射电。');
  const absent=[];
  if(!infrared)absent.push('红外');
  if(!traces.signal)absent.push('射电');
  if(absent.length)rows.push('未知信号缺少'+absent.join('、')+'记录。');
  if(hasS3&&!absent.length&&!file.multispectral)
    rows.push('缺少 S3 波段差异图，请在未知信号再测一次红外或射电。');
  if(!fix)rows.push(!hasP3?'待用 P3 双站测向定位。':!bearings.length?'尚缺首站和第二站测向。':
    '尚缺有效第二站，横向飞离首站至少 48 u，避开平行方向。');
  if(!traces.blue||!traces.drift){
    const names=sources.slice(0,2).filter(([id])=>!traces[id]).map(([,label,code])=>code+' '+label);
    rows.push('还需记录 '+names.join('、')+' 的射电。');
  }
  return rows.join('');
}

function traceRow(file,[id,label,code]){
  const sample=id==='near'?file.near:file.traces[id];
  const found=!!sample;
  const path=found?sample.values.map((v,i)=>(i?'L':'M')+(432*i/(sample.values.length-1)).toFixed(1)+' '+(32-29*v).toFixed(2)).join(''):'';
  const canReview=file.hasS3&&(id!=='near'||file.fix);
  return `<div class="signalTrace" data-clue="${id}" data-found="${found}">
    <b>${label}<small>${id==='signal'&&file.fix?'回声源':code}</small></b>
    <svg viewBox="0 0 432 36" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 32H432" stroke-dasharray="2 5" opacity=".42"/>
      ${found?'<path d="'+path+'" vector-effect="non-scaling-stroke"/><line y1="0" y2="36" vector-effect="non-scaling-stroke"/>':''}
    </svg><span>${found?period(sample)+'<output for="caseTime"></output>':'未记录'}</span>
    ${canReview?review(id,found?'复查':'去观测'):'<small>需 S3</small>'}
  </div>`;
}

function provenance(file){
  const lines=[];
  for(const [id,label] of sources){
    const r=id==='near'?file.near:file.traces[id];
    if(!r)continue;
    lines.push(`<div><b>${label} · 强度 ${r.strength} / 100</b>
      <span>XYZ　${coord(r.position)} u　·　T+${time(r)}（第 ${r.tick} 步）</span></div>`);
  }
  if(!lines.length)return '';
  return `<details id="caseSources"><summary>查看原始测点与强度</summary>
    <label class="sampleRuler">时间尺<input type="range" id="caseTime" min="0" step="1" aria-label="各段波形内的相对时间">
      <output id="caseTimeValue" for="caseTime"></output></label>
    <small>拖动或用方向键逐点查看幅值（满量程百分比）。各段从自己的起点计时。</small>
    ${lines.join('')}<small>S3 射电 · T+ 为各次航行的模拟时间，重新出发后会重新计时。</small></details>`;
}

function stations(file,marked){
  const {bearings,fix}=file;
  const positions=bearings.map(({position},i)=>
    `<span>${i?'第二站':'首站'}　${coord(position)} u</span>`).join('');
  const info=fix?`<b>交点　${coord(fix.position)} u</b>
    <span>基线 ${fix.baseline.toFixed(1)} u　·　夹角 ${fix.angle.toFixed(1)}°　·　误差 ${fix.error.toFixed(3)} u</span>`:
    '<span>尚无有效交点</span>';
  return `<div id="caseBearings"><div><small>P3 · 双站测向　/　XYZ</small>${positions}${info}</div>
    ${file.hasP3?review('bearing',fix?'查看交点':bearings.length?'第二站测向':'首站测向'):''}
    ${fix?'<button id="caseMark" aria-pressed="'+marked+'">'+(marked?'取消标记':'标记回声源')+'</button>':''}
  </div>`;
}

function followUp(file,deep,state){
  if(!file.fix)return '';
  const here=deep.nearby(state);
  const text=file.visited?
    '近场射电记录 · 距源 '+file.near.distance.toFixed(3)+' u。初测与复测的周期相同，信号最强处没有可见天体。':
    here?'已进入 20 u 近场。用 S3 再记录一次射电，才能留下近场读数。':
      '距回声源不超过 20 u 时，再记录一次射电。标记只显示方向，不会点火。';
  return '<div class="caseNext"><p>'+text+'</p></div>';
}

export function deepCase(research,state){
  const deep=research.deep,file=deep.caseFile;
  const {solved,ready,visited,fix,hasS3,hasP3,traces}=file;
  const show=hasS3||!!fix||!!file.bearings.length;
  const missing=ready?'':missingEvidence(file);
  const actions=[];
  if(!hasS3)actions.push(instrument('S3','查看 S3 研究'));
  else {
    if(!file.infrared||!file.multispectral&&traces.signal)actions.push(review('ir',file.infrared?'复测红外':'记录红外'));
    if(!hasP3&&file.multispectral)actions.push(instrument('P3','查看 P3 研究'));
  }
  const related=research.evidence.filter(e=>['B2','S2'].includes(e.tech)).map(e=>e.section.title);
  const reason=solved?'双站交点位于两处背景之外。'+period(traces.signal)+' 的周期与海洋的 '+period(traces.blue)+
    '、冰层的 '+period(traces.drift)+' 都不吻合。证据支持独立的远端信号。':'';
  const unknown=visited?'没有可见天体，是什么在维持这段稳定的节律？来源仍然未知。':
    '靠近交点后还能测到相同的节律吗？信号成因仍然未知。';
  return `<details id="deepCase" data-solved="${solved}" data-ready="${ready}" data-visited="${visited}" ${show?'open':''}>
    <summary><span>冰海回声</span><small>${echoSummary(file)}</small></summary>
    <div class="caseBody">
      <p>这一串脉冲来自海面、冰层，还是更远的地方？</p>
      <div class="caseTraces"><div class="caseScale"><span>S3 · 射电</span><span>0 s</span><span>6 s</span><span>12 s</span><span>周期</span></div>
        ${sources.filter(([id])=>id!=='near'||fix).map(row=>traceRow(file,row)).join('')}
        <small>各次记录的 12 秒波形，按相同强度刻度回放。</small>
      </div>
      ${provenance(file)}${stations(file,deep.target==='signal')}
      ${missing?`<div id="caseMissing"><p>${missing}</p>${actions.join('')}</div>`:''}
      ${solved?'':`<div id="caseChoices" role="group" aria-label="选择信号来源">
        ${hypotheses.map(([id,label])=>`<button data-hypothesis="${id}" aria-pressed="false">${label}</button>`).join('')}
        <button id="verifyHypothesis" disabled>验证假说</button></div>`}
      <p id="caseFeedback" role="status">${reason}</p>
      ${solved?'<p id="caseUnknown">'+unknown+'</p>':''}
      ${followUp(file,deep,state)}
      ${related.length?`<p class="caseRelated">相关地表测线 · ${related.join('、')}。剖面描述地形，射电周期需要另行观测。</p>`:''}
    </div></details>`;
}

export function compareHypothesis(choice){
  return hypotheses.find(([id])=>id===choice)?.[2]??'';
}

export function bindTimeRuler(root,file){
  const slider=root.querySelector('#caseTime');
  if(!slider)return;
  const readout=root.querySelector('#caseTimeValue');
  const rows=sources.flatMap(([id])=>{
    const trace=id==='near'?file.near:file.traces[id];
    if(!trace)return [];
    const row=root.querySelector('[data-clue="'+id+'"]');
    return [{trace,bar:row.querySelector('line'),value:row.querySelector('output')}];
  });
  slider.max=rows[0].trace.values.length-1;
  slider.value=Math.floor(Number(slider.max)/2);
  const update=()=>{
    const index=slider.valueAsNumber,fraction=index/Number(slider.max);
    const text='+'+(12*fraction).toFixed(2)+' s';
    readout.value=text;
    slider.setAttribute('aria-valuetext',text);
    for(const {trace,bar,value} of rows){
      const x=(432*fraction).toFixed(1);
      bar.setAttribute('x1',x);bar.setAttribute('x2',x);
      value.value=(trace.values[index]*100).toFixed(1)+'%';
    }
  };
  slider.oninput=update;
  update();
}
