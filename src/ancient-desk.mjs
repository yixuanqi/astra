import {sourceRange,weakSlots} from './ancient.mjs';
import {ring} from './micro-art.mjs';
import {periods} from './deep-space.mjs';

const icons={
  water:'M18 4C14 11 8 17 8 22a10 10 0 0 0 20 0C28 17 21 9 18 4ZM12 22q0 5 5 6',
  ice:'M4 12 18 5l14 7-14 7ZM4 18l14 7 14-7M4 24l14 7 14-7M18 12v13',
  rock:'M3 14l9-8 9 5 12-3M3 19l9-7 9 5 12-4M3 25l12-6 6 4 12-4M3 31l12-6 6 4 12-4',
  echo:'M2 18h5l2-6 3 12 5-20 4 27 4-19 3 10 2-4h4'
};
const labels={water:'显微复查',ice:'冰下世界',rock:'时间的痕迹',echo:'冰海回声'};
const slots=[1,2,3,4,5,6,7];
const strength=values=>weakSlots(values).join('、');
const signed=n=>(n>=0?'+':'')+n.toFixed(3)+' s';
const asSeconds=ms=>(ms/1000).toFixed(3);

function timeline(f){
  const lines=f.rows.map(({id,title,detail,state,age,hint,tick})=>`
    <article data-line="${id}" data-state="${state}">
      <svg viewBox="0 0 36 36" aria-hidden="true"><path d="${icons[id]}"/></svg>
      <div><header><b>${title}</b><button data-origin="${id}">${labels[id]} ↗</button></header>
      <div>${detail}</div><small>${age}${tick===null?'':'　·　T '+tick}</small>
      ${hint?' <div class="aeHint">'+hint+'</div>':''}</div>
    </article>`).join('');
  return `<div class="aeHistory"><h3>证据时间线</h3>
    <small>按来源归档。T 为各航次的观测帧，不能跨航次定年。Ma 为百万年前。</small>
    ${f.rows.some(row=>row.id==='rock'&&row.state==='ready')?
      '<div class="aeEpoch">较早 · 撞击<span>河床沉积</span>火山灰 · 较晚</div>':''}
    ${lines}
    ${f.ready?'<p>地层约束了沉积的先后。其他样本与信号尚未定年，无法排列跨星事件的顺序。</p>':''}</div>`;
}
function lens(particle,sand){
  return `<svg viewBox="4 4 92 92" aria-hidden="true" fill="none" stroke="currentColor">
    <circle cx="50" cy="50" r="45" stroke-opacity=".22"/>${ring(particle,true,sand,false)}</svg>`;
}
function pattern(f,slides){
  if(!f.pattern)return `<div class="aeQuestion"><svg viewBox="0 0 360 98" aria-hidden="true">
    ${Array.from({length:8},(_,i)=>`<path opacity="${(i+1)/10}" d="M0 ${53+i} Q54 ${10+i*9} 110 50 T220 46 T360 ${32+i*4}"/>`).join('')}
    <circle cx="180" cy="49" r="38"/><circle cx="180" cy="49" r="31" stroke-dasharray="2 6"/></svg>
    <b>一滴水，能留下多远的痕迹？</b>
    <p>把水样、冰芯和细砂放在一起看。有没有能在其他观测中检验的排列？</p></div>`;
  return `<div class="aePattern">
    <div>${lens(slides[0].particle,false)}水样</div>
    <div>${lens(slides[2].particle,true)}细砂</div>
    <p>内圈三点，隔开一段，再有两点。<br>假如每个点对应一拍强信号，每组后留一拍弱信号，哪两拍会减弱？</p></div>`;
}
function trace(values,id,marks){
  return `<div data-trace="${id}"><b>${id==='source'?'源方向':'旁向参照'}</b>　弱峰 ${strength(values)}
    <svg viewBox="0 0 420 56" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 28H420" stroke="currentColor" stroke-opacity=".4" stroke-dasharray="3 4"/>
    ${values.map((v,i)=>`<g transform="translate(${i*60} 0)">
      ${marks.includes(i+1)?'<rect x="3" width="54" height="55" fill="#efb565" stroke="#efb565" stroke-opacity=".8" fill-opacity=".14"/>':''}
      <path d="M0 53L13 52 17 53 Q24 54 27 ${53-v*42}Q30 ${53-v*58} 33 ${53-v*42} Q36 53 43 53 L48 52 60 53"
        fill="none" stroke="currentColor" stroke-width="1.8"/>
    </g>`).join('')}</svg>
    <div class="aeSeven">${values.map(v=>`<span data-amplitude="${v}">${v.toFixed(2)}</span>`).join('')}</div></div>`;
}
function plot(sample){
  const {source,control,forecast,clock,rawMs,pose}=sample,marks=forecast?.marks??[];
  const shift=Math.round(clock.correction*1000);
  return `<div class="aePlot" ${forecast?'id="ancientPlot"':''}>
    <small>第 ${sample.seq} 次记录 · ${sourceRange(pose).toFixed(3)} u · 间隔 ${periods.signal} s · 低于 0.50 为弱峰</small>
    ${forecast?'<div class="aeHint">预测弱峰 '+marks.join('、')+'　·　图中金色列</div>':''}
    ${trace(source,'source',marks)}${trace(control,'control',marks)}
    <details><summary>校时明细 · T ${pose.tick} · P2 ${signed(clock.correction)}</summary>
      <table><thead><tr><th>拍</th><th>船钟 / s</th><th>校正 / s</th><th>源</th><th>旁向</th></tr></thead>
      <tbody>${rawMs.map((t,i)=>`<tr><td>${i+1}</td><td>${asSeconds(t)}</td><td>${asSeconds(t+shift)}</td>
        <td>${source[i].toFixed(2)}</td><td>${control[i].toFixed(2)}</td></tr>`).join('')}</tbody></table>
    </details></div>`;
}
export function createAncientDesk({research,state,sound,page,show,menu,markEcho,select,micro,echo,changed}){
  const {ancient,deep}=research;
  let draft=[],channel='',message='',revision='';
  function summary(){
    const f=ancient.file;
    return f.solved?'预测吻合 · 来源未明':f.sample?'双路复测 · 待判断':f.plan?'已预测 · 待近场复测':
      f.ready?'可记录预测':f.prior?'预测前观测 · 证据时间线':'第一章 · 证据时间线';
  }
  function render(){
    const f=ancient.file,near=deep.nearby(state),marked=deep.target==='signal';
    const key=JSON.stringify([f.ready,f.plan?.seq,f.plan?.marks,f.sample?.seq,f.solved]);
    if(key!==revision){
      if(revision)message='档案已更新，请核对最新记录。';
      revision=key;draft=[...(f.plan?.marks??[])];channel='';
    }
    const dirty=String(draft)!==String(f.plan?.marks??[]);
    const audible=sound.enabled&&sound.volumes.environment>0;
    const disabled=!near||!f.timing||dirty;
    const cal=f.timing?'P2 校正 '+signed(f.timing.correction):
      research.has('P2')?'在仪器中选择授时，在脉冲源附近相隔至少 12 u 实测两站。':'先用 P1 提取稳定周期，再用 P2 测定船钟偏差。';
    const clock=deep.fix?cal+'　·　'+(near?'近场内':'近场外')+' '+sourceRange(state).toFixed(3)+' u':cal;
    return `<section id="ancientDesk" data-ready="${f.ready}" data-planned="${!!f.plan}" data-observed="${!!f.sample}" data-solved="${f.solved}">
      <header><button id="ancientBack">‹ 科学档案</button><div><small>第一章　/　一滴海水</small><h2>远古回声</h2></div></header>
      <div class="aeColumns">${timeline(f)}<div class="aeInstrument">
        <h3>${f.ready?'七拍预测':'寻找可以验证的规律'}</h3>${pattern(f,research.ice.file.basis)}
        ${f.ready?`<div class="aeSeven" role="group" aria-label="选出两拍弱信号">
          ${slots.map(i=>`<button data-pulse="${i}" aria-label="第 ${i} 拍" aria-pressed="${draft.includes(i)}">${i}</button>`).join('')}
        </div><div class="aeActions"><button id="ancientPredict" ${draft.length===2&&dirty?'':'disabled'}>${f.plan?'修改预测':'记录预测'}</button>
        <span>${f.plan?'已记下 '+f.plan.marks.join('、')+' 拍'+(dirty?' · 修改后需重测':''):'选两拍，再独立采样'}</span></div>`:
        '<p>复查四处来源后可记录预测。先采集的读数只供回看。</p>'}
        <h3>近场双路采样</h3><p>${clock}</p>
        <small>在距交点 20 u 内，模拟同步接收源方向与旁向各七拍。普通射电记录可在星图回看。</small>
        <div class="aeActions">
          ${!f.timing?'<button id="ancientClock">查看授时</button>':''}
          ${deep.fix?`<button id="ancientMark" aria-pressed="${marked}">${marked?'取消标记':'标记回声源'}</button>`:''}
          <button id="ancientSky">深空星图 ↗</button>
          <button id="ancientCapture" ${disabled?'disabled':''}>${f.sample?'重新采集':f.plan?'采集七拍':'预测前采集'}</button>
        </div>
        ${f.plan&&!near?'<small>抵达后回到科研舱 → 科学档案 → 远古回声。标记只指示方向。</small>':''}
        ${f.sample?plot(f.sample)+'<p>哪一路支持你的预测？选择通道再核验。</p>'+`<div class="aeActions">
          <button data-channel="source" aria-pressed="${channel==='source'}">源方向</button>
          <button data-channel="control" aria-pressed="${channel==='control'}">旁向参照</button>
          <button id="ancientVerify" ${!channel||dirty?'disabled':''}>核验判断</button></div>`:''}
        <div id="ancientMessage" role="status">${message||(!research.persistent?'仅本次会话':'')}</div>
        ${f.solved?`<div id="ancientConclusion"><b>同一组空隙</b>
          <p>水样、冰芯和古河床细砂的点群让你预测第 ${f.plan.marks.join('、')} 拍减弱。源方向吻合，旁向在第 ${strength(f.sample.control)} 拍减弱。基础周期仍为 ${periods.signal} 秒。</p>
          <p>一次吻合仍可能出于巧合，无法证明生命同源或信号的来历。</p>
          <strong>若换一处冰孔，同一深度还会出现这样的点群吗？</strong>
          <button id="ancientOrigin" aria-haspopup="dialog">生命之源 · 追查旁孔 ↗</button>
          <button id="ancientListen" ${audible?'':'disabled'}>${audible?'返回驾驶并听回声 · 36 倍速':'开启环境音后可听回声'}</button></div>`:''}
        ${f.prior?'<div id="ancientPrior"><h3>预测前观测 · 仅供回看</h3>'+plot(f.prior)+'</div>':''}
      </div></div></section>`;
  }
  function open(){revision=message='';show()}
  function handle(b){
    if(b.id==='ancientListen'){
      const {solved,sample}=ancient.file;
      if(solved){menu();sound.replayEcho(sample.source,periods.signal/36)}
      return;
    }
    if(b.id==='ancientBack')return show('archive');
    if(b.dataset.origin)return ({water:micro,ice:()=>menu('book','ice'),rock:()=>menu('book','strata'),echo})[b.dataset.origin]();
    if(b.id==='ancientSky')return menu('atlas',{echo:'signal'});
    if(b.id==='ancientClock')return select(research.visible('P2')?'P2':'P1');
    const top=page.scrollTop;
    let result;
    message='';
    if(b.id==='ancientMark')markEcho();
    else if(b.dataset.pulse){
      const i=+b.dataset.pulse;
      if(draft.includes(i))draft=draft.filter(n=>n!==i);
      else if(draft.length<2)draft=[...draft,i].sort((a,b)=>a-b);
      else message='先点选一个已标记的位置，取消后可重选。';
    }else if(b.id==='ancientPredict')result=ancient.predict(draft);
    else if(b.id==='ancientCapture')result=ancient.capture(state);
    else if(b.dataset.channel)channel=b.dataset.channel;
    else if(b.id==='ancientVerify')result=ancient.verify(channel);
    else return;
    if(result){message=result.message;revision='';changed()}
    const selector=b.id?'#'+b.id:b.dataset.pulse?'[data-pulse="'+b.dataset.pulse+'"]':'[data-channel="'+channel+'"]';
    show();page.scrollTop=top;
    page.querySelector(selector)?.focus({preventScroll:true});
    if(result)page.querySelector(result.ok&&b.id==='ancientVerify'?'#ancientConclusion':
      result.ok&&b.id==='ancientCapture'?'#ancientPlot, #ancientPrior':'#ancientMessage')?.scrollIntoView({block:'nearest'});
  }
  return {summary,render,open,handle};
}
