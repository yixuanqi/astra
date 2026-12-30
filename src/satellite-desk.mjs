import {satellites,flightGalaxy,systemAt,workshop} from './catalog.mjs';
import {satelliteIds} from './satellite-science.mjs';
import {chartArt} from './stellar-art.mjs';

const $=id=>document.getElementById(id);
const paint=chartArt();
const palette=['#82eee0','#ffce87','#c5b4ff'];
const number=['①','②','③'];
const altitude=v=>v.toFixed(3)+' u';
const code=b=>'G'+b.system.slice(2);

function comparison({sites,study,id},mark){
  const missing=sites.filter(s=>!s.paired).map(s=>s.site.name+s.missing);
  if(missing.length)return missing.join('，')+'。';
  const point=sites.find(s=>s.site.key===mark);
  if(!point)return study.instruction;
  const profile=workshop.profile(id);
  const reference=profile==='rime'?4:3;
  const other=sites.find(s=>s.site.kind===(point.site.kind===reference?2:reference));
  const height=point.section.h-other.section.h;
  const delta=point.value-other.value;
  const metric=profile==='kiln'?'玻璃相占比'+(delta>0?'高':'低')+' '+Math.abs(delta).toFixed(1)+' 个百分点':
    profile==='rime'?'冰样'+(delta>0?'多':'少')+' '+Math.abs(delta)+' 层':
    '中值粒径'+(delta>0?'大':'小')+' '+Math.abs(delta).toFixed(2)+' mm';
  return point.site.name+'比'+other.site.name+(height>0?'高':'低')+' '+altitude(Math.abs(height))+'，'+metric+'。';
}

// The same x sample compares equal distance along each *local* survey.
// Keep a common height axis including zero instead of normalising the lines.
function profiles(sites){
  const lines=sites.filter(s=>s.section);
  if(!lines.length)return null;
  const low=Math.min(0,...lines.map(s=>s.section.low));
  const high=Math.max(.01,...lines.map(s=>s.section.high));
  const y=h=>(112-94*(h-low)/(high-low)).toFixed(2);
  const x=i=>64+i*3;
  const grid=[high,(high+low)/2,low].map(h=>
    `<path d="M64 ${y(h)}h360"/><text x="56" y="${Number(y(h))+4}" text-anchor="end">${h.toFixed(3)}</text>`).join('');
  const curves=sites.map(({site,section},i)=>{
    if(!section)return '';
    const points=section.profile.map((h,j)=>x(j)+','+y(h)).join(' ');
    return `<polyline fill="none" stroke="${palette[i]}" stroke-width="2.3" stroke-dasharray="${['none','8 3','2 3'][i]}"
      points="${points}"><title>${site.name} · 测点 ${altitude(section.h)}</title></polyline>`;
  }).join('');
  return {
    image:`<svg id="moonPlot" viewBox="0 0 442 140" role="img" aria-label="已记录的地形剖面，横轴为沿车头方向的距离，纵轴为海拔，单位 u">
      <g class="moonGrid">${grid}<path d="M64 14v104M244 14v104M424 14v104"/>
        <text x="64" y="134">−1.2 u</text><text x="244" y="134" text-anchor="middle">测点</text>
        <text x="424" y="134" text-anchor="end">+1.2 u</text></g>
      ${curves}<g id="moonCursor"></g></svg>`,
    read(index){
      $('moonCursor').innerHTML=`<path d="M${x(index)} 8v110" stroke="#e7efff99"/>`+
        sites.map(({site,section},i)=>{
          if(!section)return '';
          const height=section.profile[index];
          $('read-'+site.key).textContent=altitude(height);
          return `<circle r="4" cx="${x(index)}" cy="${y(height)}" fill="${palette[i]}" stroke="#0d233a" stroke-width="1.5"/>`;
        }).join('');
      const dx=(index-60)*.02;
      $('moonOffset').textContent=dx===0?'测点':(dx>0?'前方 ':'后方 ')+Math.abs(dx).toFixed(2)+' u';
    }
  };
}
export function createSatelliteDesk({research,state,page,menu,show,changed}){
  const {file,verify}=research.satellites;
  const options=()=>satellites.filter(b=>satelliteIds.includes(b.id)&&research.sky.status(b.system)!=='hidden');
  const known=b=>research.sky.known(b.id);
  const here=()=>systemAt(state.position).id;
  const started=b=>file(b.id).sites.some(s=>s.sample||s.section);
  let body,mark='',choice='',index=60,plot;
  function summary(){
    const solved=options().filter(b=>file(b.id).solved);
    if(solved.length)return solved.map(b=>b.name).join('、')+' · 已判读';
    const saved=options().find(started);
    return saved?saved.name+' · 查看测线与样本':'从银河星图找寻落点';
  }
  function select(b){
    body=b;
    mark=choice='';index=60;
    show();
  }
  function open(){
    select(options().find(b=>b.system===here())??options().find(b=>started(b)&&!file(b.id).solved)
      ??options().find(known)??options()[0]);
  }
  function render(){
    const visibleBodies=options();
    if(!visibleBodies.includes(body)){
      body=visibleBodies[0];mark=choice='';index=60;
    }
    const local=body.system===here(),visible=known(body),id=body.id;
    const {sites,ready,solved,study,marked,choice:savedChoice}=file(id);
    if(solved){mark=marked;choice=savedChoice}
    if(!sites.some(s=>s.site.key===mark&&s.sample))mark='';
    const tabs=visibleBodies.map(b=>`<button data-moon="${b.id}" aria-pressed="${b===body}">${code(b)}
      ${known(b)?b.name:'信号'}${file(b.id).solved?' ✓':''}</button>`).join('');
    const start=`<div id="satelliteDesk" data-body="${id}" data-ready="${ready}" data-solved="${solved}">
      <div class="moonBar"><button id="moonBack">‹ 科学档案</button>
      <div role="group" aria-label="切换卫星调查">${tabs}</div></div>`;
    plot=null;
    if(!visible){
      const located=research.sky.known(body.system);
      return start+`<div class="moonUnknown"><span>卫星调查　/　${code(body)}</span>
        <h2>${located?'近看这束星光':'寻找行星旁的微光'}</h2>
        <p>${located?'已定位恒星。前往该星系，打开当地星图，查看行星附近是否有可降落的伴随天体。':
          '从银河星图选中这束信号，采集星光、拟合光谱，确定它所在的星系。也可以在自由飞行途中亲自靠近。'}</p>
        <button class="labPrimary" id="moonRoute">银河星图 · ${code(body)} ↗</button></div></div>`;
    }
    const parent=flightGalaxy.find(b=>b.id===body.parent);
    plot=profiles(sites);
    const route=local&&(!state.landed||state.landed===body.id);
    const panels=sites.map(({site,sample,section,reading,missing},i)=>
      `<div class="moonSite" style="--trace:${palette[i]}" data-site="${site.key}">
        <strong>${number[i]} ${site.name}</strong>
        <span>${sample?site.resource:'尚未采样'}</span>
        <b>${reading||'—'}</b>
        <span>测点 ${section?altitude(section.h):'—'}</span>
        <small>${missing||'已配对'}</small>
        ${route?`<button data-moon-plan="${site.key}">预览落点</button>`:''}
      </div>`).join('');
    const cursor=plot?`${plot.image}
      <label for="moonTrace">沿车头方向移动游标 <output id="moonOffset"></output></label>
      <input id="moonTrace" type="range" min="0" max="120" value="${index}" step="1">
      <div class="moonReadings">${sites.map(({site,section},i)=>`<span style="color:${palette[i]}">${number[i]}
        <output id="read-${site.key}">${section?altitude(section.h):'—'}</output></span>`).join('')}</div>`:
      '<p>在地标点「测地形」，记录车身前后各 1.2 u 的剖面。第一条测线会出现在这里。</p>';
    const missing=sites.filter(s=>!s.paired).map(s=>s.site.name+s.missing).join('，');
    return start+`<div class="moonIntro">
      <canvas id="moonPortrait" width="166" height="148" aria-hidden="true"></canvas>
      <div><span>${code(body)}　/　${parent.name}附近　·　${body.name}　${body.type}</span>
        <h2>${study.question}</h2></div><button id="moonRoute">银河星图 ↗</button>
      </div>
      <div class="moonColumns">
        <section><h3>${study.label}与地形</h3>
          <div class="moonSites">${panels}</div>
          <p>${route?'选择落点只会打开预览。':state.landed?'前往其他天体前请先起飞。':'先从银河星图前往该星系。'}放车停稳后，按住「采集」取样，点「测地形」记录剖面，顺序不限。</p>
          <div class="moonGraph">${cursor}</div>
        </section>
        <section><h3>标记样本</h3><p>${study.instruction}</p>
          <div class="moonMarks">${sites.map(({site,sample})=>`<button data-mark-site="${site.key}" aria-pressed="${mark===site.key}" ${!sample||solved?'disabled':''}>${site.name}</button>`).join('')}</div>
          <h3>哪种解释更合适？</h3><p>${study.clue}</p>
          <div class="moonChoices">${study.options.map(([key,text])=>`<button data-explain="${key}" aria-pressed="${choice===key}" ${solved?'disabled':''}>${text}</button>`).join('')}</div>
          <button class="labPrimary" id="moonVerify" ${solved?'disabled':''}>${solved?'已归档':'用实测记录检验'}</button>
          <p id="moonFeedback" role="status">${solved?study.result:missing?missing+'。':'各地标的样本和剖面均已配对。'}</p>
        </section>
      </div></div>`;
  }
  function bind(){
    const art=$('moonPortrait');
    if(art)paint(art.getContext('2d'),body,83,74,53);
    if(!plot)return;
    const slider=$('moonTrace');
    slider.oninput=()=>{index=Number(slider.value);plot.read(index)};
    plot.read(index);
  }
  function handle(button){
    const {moon,moonPlan,markSite,explain}=button.dataset;
    if(button.id==='moonBack')return show('archive');
    if(moon)return select(options().find(b=>b.id===moon));
    if(button.id==='moonRoute')return menu('galactic',body.system);
    if(moonPlan)return menu('planner',{id:body.id,site:moonPlan});
    if(markSite||explain){
      if(markSite)mark=markSite;
      else choice=explain;
      for(const b of page.querySelectorAll(markSite?'[data-mark-site]':'[data-explain]'))
        b.setAttribute('aria-pressed',String(b===button));
      $('moonFeedback').textContent=comparison(file(body.id),mark);
      return;
    }
    if(button.id==='moonVerify'){
      const result=verify(body.id,mark,choice);
      const top=page.scrollTop;
      show();changed();page.scrollTop=top;
      const feedback=$('moonFeedback');
      if(!feedback)return;
      feedback.textContent=result.message;
      feedback.tabIndex=-1;
      feedback.focus({preventScroll:true});
      feedback.scrollIntoView({block:'nearest'});
    }
  }
  return {open,render,bind,handle,summary};
}
