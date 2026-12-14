import {systemAt} from './catalog.mjs';
import {fieldSites,fieldSite} from './field-research.mjs';
import {groundDistance} from './field-guide.mjs';
import {surfaceRegion} from './rover.mjs';
import {transect,wall,dating,landscape} from './strata-art.mjs';

const $=id=>document.getElementById(id);
const west='ochre:2';
const layers=['cap','bed','base'];
const labels={cap:'上层',bed:'中层',base:'底层',glass:'火山玻璃',impact:'冲击熔体'};
const questions={
  cap:'盖在砂岩上的薄层来自哪里？',
  bed:'砂岩里有没有留下搬运和沉积的痕迹？',
  base:'砂岩下面的碎岩是怎样破裂的？',
  glass:'火山玻璃冷却时，哪种信号被封存在里面？',
  impact:'角砾之间的熔脉是什么时候凝固的？'
};
const findings={
  cap:'薄灰层连续覆盖凹槽。玻屑有一组很窄的双峰，可与火山玻璃比对。',
  bed:'槽底切入旧岩层。磨圆的砾石同向叠压，向上渐变成细砂。水流搬运、减速沉积能同时解释这些特征。',
  base:'棱角分明的岩块被暗色熔脉胶结，熔脉截断在冲刷面下。可与盆地角砾岩比对。',
  glass:'玻璃淬冷后封闭计时。比对西壁上层的玻屑双峰，检查这次喷发是否也覆盖了槽口。',
  impact:'撞击时熔化的物质在裂隙中凝固。比对西壁底层的熔脉，检查冲刷面是否切进同一期角砾岩。'
};
const hypotheses=[
  ['wind','只有风蚀','风也能磨圆砂粒。检查凹槽底部的形状、砾石排列和粒径变化。'],
  ['reversed','落灰后河流才切入','如果流水晚于落灰，灰层也应被这次水流切断。'],
  ['water','河流切入后被灰层覆盖','检查凹槽切入了哪层岩石，又被哪一层连续覆盖。两处参照样本能否限定先后？'],
  ['built','人工开凿的水道','有水和有人修建水道需要不同的证据。剖面里有没有只能由施工留下的结构？']
];
const coords=n=>{
  const {lat,lon}=surfaceRegion('ochre',n);
  return Math.abs(lat).toFixed(3)+'°'+(lat<0?'S':'N')+'　'+Math.abs(lon).toFixed(3)+'°'+(lon<0?'W':'E');
};
const date=r=>r.age+' ± '+r.error+' Ma';
const ageRange=r=>(r.impact.age+r.impact.error)+' 至 '+(r.glass.age-r.glass.error)+' Ma';
const active=key=>' aria-pressed="'+key+'"';
const ids=site=>site===west?layers:[site==='ochre:3'?'glass':'impact'];
export function strataSummary(file){
  return file.solved?'已复原 · 回看地层':file.ready?'可核验形成历史':file.water?'流水线索 · 复查年代':
    Object.values(file.readings).some(Boolean)?'比对层位与年代':
    file.sites.some(s=>s.paired)?'返回地标复查':'ASTR-010 · 地层调查';
}
function missing(file){
  const r=file.readings,notes=[];
  const absent=layers.filter(k=>!r[k]);
  if(absent.length)notes.push('断层西壁的'+absent.map(k=>labels[k]).join('、'));
  if(!r.glass)notes.push('余烬火山的玻璃年龄');
  if(!r.impact)notes.push('星落盆地的熔脉年龄');
  return notes.length?'还需复查'+notes.join('，')+'。':'';
}

function provenance(site,reading){
  const {sample,section,resource}=site;
  if(!sample&&!section)return '';
  return `<details id="rockSources">
    <summary>首样与原始测线${section?' · '+section.profile.length+' 点':''}</summary>
    ${sample?'<p>'+resource+'　'+coords(sample.normal)+'<br>采集于第 '+sample.tick+' 步</p>':''}
    ${section?transect(section)+'<p>车下 '+coords(section.normal)+'<br>高程 '+section.low.toFixed(3)+' ～ '+section.high.toFixed(3)+' u</p>':''}
    ${reading?'<p>复查点 '+coords(reading.normal)+' · 第 '+reading.tick+' 步</p>':''}
    <small>模拟步数随航次重置。地层年代另由样本测定。</small></details>`;
}
function specimen(site,file,id,canRead){
  const r=file.readings[id],isWall=site.key===west;
  const physical=isWall?wall(file.readings,id):
    r?dating(r):site.section?transect(site.section):'';
  return `<div class="strataField">
    <h3>${isWall?'西壁剖面':site.resource} <small>${isWall?(layers.every(k=>file.readings[k])?'分层示意 · 点击选层':'分层示意 · 斜线待测'):r?'母体剩余比例':'待测年'}</small></h3>
    ${physical}
    ${isWall?'<div class="strataLayers" role="group" aria-label="选择层位">'+layers.map(k=>
      '<button data-layer="'+k+'"'+active(k===id)+'>'+labels[k]+(file.readings[k]?' · 已读':'')+'</button>').join('')+'</div>':''}
    <div class="rockFinding"><b>${r?labels[id]+(r.marker?'　'+r.marker:' · 砂砾层')+(r.age?'　'+date(r):''):questions[id]}</b>
      <p>${r?findings[id]:isWall?'选中一层，在西壁读取纹理和接触关系。':'用当地样本测量封闭后经过的时间，寻找能对上西壁的标记。'}</p>
      ${r&&id==='bed'?'<small>这份细砂已可复查。收车回舱后，在「生命微光」中用 B1 查看。</small>':''}
      ${r?.age?'<small>模拟同位素钟 · 半衰期 100 Ma · 1 Ma 为一百万年</small>':''}
    </div>
    <button id="readStrata"${canRead?'':' disabled'}>${r?'现场复核':isWall?'读取'+labels[id]:'测定'+labels[id]+'年龄'}</button>
    <div id="rockReceipt" role="status"></div>
    ${provenance(site,r)}
  </div>`;
}

function correlations(file){
  const r=file.readings;
  const row=(key,ref,place,linked)=>{
    const layer=r[key],clock=r[ref];
    return `<div class="rockPair" data-linked="${linked}"><div>西壁${labels[key]}<b>${layer?.marker??'未读取'}</b></div>
      <span>${linked?'吻合':'待比对'}</span>
      <div>${place}<b>${clock?clock.marker+' · '+date(clock):'未测年'}</b></div></div>`;
  };
  return `<h3>跨地标比对 <small>距今 · 百万年</small></h3>
    ${row('cap','glass','余烬火山',file.upper)}
    <div class="rockMiddle">${r.bed?'中层 · 冲刷面、叠瓦圆砾与渐细层理':'中层 · 搬运方式待查'}</div>
    ${row('base','impact','星落盆地',file.lower)}
    <p class="rockInference">${file.ready?'标记吻合。计入测年误差，槽内沉积发生在距今 '+ageRange(r)+' 之间。':
      file.upper&&file.lower?'上下界都有参照。中层还缺少能说明搬运方式的证据。':
      file.upper?'上层来自已测年的喷发。下伏砂岩应更早形成。':
      file.lower?'底层与盆地的熔脉标记吻合，上覆砂岩应更晚形成。':
      '同一事件在不同地点留下的标记，可以把西壁的一层和一份测年联系起来。'}</p>`;
}
function interpretation(file,choice,epoch){
  if(file.solved){
    const r=file.readings;
    const stages=[
      ['撞击','距今 '+date(r.impact)+'，角砾岩与熔脉成为后来的河床基底。'],
      ['河流','水流切入角砾岩，较重的砾石先沉积，水流减弱后覆上细砂。'],
      ['覆灰','距今 '+date(r.glass)+'，火山灰铺过槽口。后来的剥蚀让岩层重新出露。']
    ];
    return `<section id="strataReconstruction" data-epoch="${epoch}"><h3>古河床复原 <small>已核验 · 示意</small></h3>
      ${landscape(epoch)}
      <div class="strataLayers" role="group" aria-label="复原时期">${stages.map(([title],i)=>
        '<button data-epoch="'+i+'"'+active(i===epoch)+'>'+title+'</button>').join('')}</div>
      <p>${stages[epoch][1]}</p>
      <b>这里曾有液态水活动。</b>
      <p>两次测年限定了先后，无法测出河流持续了多久。没有足够证据推断生命或文明。</p>
      <p>可重访断层西壁中层。细砂里还保存了什么？</p></section>`;
  }
  return `<h3>什么留下了这道槽？</h3><div class="rockChoices" role="group" aria-label="选择形成历史">
    ${hypotheses.map(([key,title])=>'<button data-history="'+key+'"'+active(choice===key)+'>'+title+'</button>').join('')}
    </div><p id="rockPrediction">${hypotheses.find(([k])=>k===choice)?.[2]??'可先选一种解释，再返回现场查证。'}</p>
    <button id="verifyHistory"${choice?'':' disabled'}>核验形成历史</button>`;
}

function route(state,car,site){
  if(car?.id==='ochre'&&site&&car.phase==='drive'){
    const marked=car.destination?.key===site.key;
    const distance=groundDistance('ochre',car.normal,site.normal);
    return `<button id="strataBeacon"${active(marked)}>${marked?'取消指向':'指向地标'} · ${distance.toFixed(2)} u</button>`;
  }
  if(car)return '<span>收车后可规划落点</span>';
  if(state.landed&&state.landed!=='ochre')return '<span>升空后可查看航路</span>';
  if(systemAt(state.position).id!=='home')return '<span>请先返回本地星系</span>';
  return '<button id="strataPlan">'+(site?'预览落点':'查看航路')+' ↗</button>';
}

function fieldHint(site,car,here){
  if(!car||car.id!=='ochre')return '在地标附近放车（E），采样并测地形，停稳后从日志复查。';
  if(site.key!==here)return '当前不在此地标。可让探测车指向这里，或收车后从机动面板转场。';
  if(car.phase!=='drive'||car.speed!==0||car.turn!==0)return '等探测车完全停稳，再打开本页。';
  if(site.paired)return '可现场复查 · 沿用首样与测线';
  return (!site.sample?'按住采集（F）两秒，取得'+site.resource+'。':'')+
    (!site.section?'按测地形（N）留下剖面。':'')+'完成后从日志返回。';
}
export function createStrataDesk({research,discovery,state,rover,menu}){
  const button=$('bookStrata'),root=$('strataDesk'),panel=$('panel');
  const book=research.strata;
  const confirmed=()=>{
    const info=discovery.info('ochre');
    return info.landed||info.scanned||state.landed==='ochre';
  };
  let displayed;
  let key=west,layer='bed',choice='',epoch=1;
  function header(){
    const expanded=!root.hidden;
    button.setAttribute('aria-expanded',String(expanded));
    button.innerHTML=expanded?'<b>‹　观测日志</b><span>时间的痕迹</span>':
      '<b>时间的痕迹</b><span>'+strataSummary(book.file)+'</span><i aria-hidden="true">↗</i>';
  }
  function render(focus){
    const file=book.file,car=rover.state;
    const info=discovery.info('ochre');
    // The log also receives other tabs' scans and supply ticks. Do not
    // replace focused controls or feedback unless this evidence changed.
    const signature=[info.scanned,confirmed(),research.persistent,file.solved,
      ...file.sites.flatMap(s=>[s.sample,s.section]),...Object.values(file.readings)];
    if(focus===null&&displayed&&signature.every((item,i)=>item===displayed[i]))return;
    displayed=signature;
    const known=confirmed()||file.sites.some(s=>s.sample||s.section);
    const here=car?.id==='ochre'?fieldSite(car.id,car.normal)?.key:'';
    const site=file.sites.find(s=>s.key===key);
    const target=fieldSites.find(s=>s.key===key);
    const sources=$('rockSources')?.open&&root.dataset.site===key;
    const picked=ids(key).includes(layer)?layer:ids(key)[0];
    const title=info.scanned?'赭岩星 · ASTR-010':'ASTR-010';
    const names=Object.keys(file.readings).filter(k=>file.readings[k]);
    if(file.solved)choice='';
    Object.assign(root.dataset,{solved:file.solved,ready:file.ready,water:file.water,
      upper:file.upper,lower:file.lower,readings:names.join(','),site:key});
    header();
    if(!known){
      root.innerHTML=`<div class="rockIntro">
        <small>ASTR-010　/　地层调查</small><h2>岩石记得什么？</h2>
        <p>同一块石头，能否讲出它落在这里以前的故事？</p>
        <p>在本地星系扫描 ASTR-010 或尝试降落。确认地表后，可在机动面板选择地标，放车采样、测地形。停稳后从日志返回这里。</p>
        ${route(state,car)}
      </div>`;
      return;
    }
    root.innerHTML=`<div class="strataTitle"><h2>地层与年代</h2><small>${title}${research.persistent?'':' · 仅本次保留'}</small></div>
      <div class="rockTabs" role="group" aria-label="选择地标">
        ${file.sites.map(s=>`<button data-strata-site="${s.key}"${active(key===s.key)}><b>${s.name}</b>
          <small>${here===s.key?'所在位置':s.paired?'已配对':s.sample?'缺剖面':s.section?'缺样本':s.resource}</small></button>`).join('')}
      </div>
      <div class="rockLocation"><p>${confirmed()?fieldHint(site,car,here):'旧测线仍可查阅。请先扫描 ASTR-010 或尝试降落，再选择落点。'}</p>${route(state,car,confirmed()?target:null)}</div>
      <div class="strataColumns">
        ${specimen(site,file,picked,site.paired&&book.at(car)===key)}
        <div class="strataCompare">${correlations(file)}${interpretation(file,choice,epoch)}
          <p id="strataMessage" role="status" tabindex="-1"></p>
        </div>
      </div>`;
    if(sources&&$('rockSources'))$('rockSources').open=true;
    if(focus)root.querySelector(focus)?.focus({preventScroll:true});
  }
  function open(){
    const car=rover.state;
    const here=car?.id==='ochre'?fieldSite(car.id,car.normal):null;
    if(here)key=here.key;
    root.hidden=false;
    panel.classList.add('readingRock');
    panel.setAttribute('aria-label','时间的痕迹');
    render();
    root.scrollTop=0;
    panel.scrollTop=0;
    button.focus({preventScroll:true});
  }
  function close(){
    if(root.hidden)return;
    root.hidden=true;
    root.replaceChildren();
    panel.classList.remove('readingRock');
    header();
    if(panel.dataset.section==='book')panel.setAttribute('aria-label','观测日志');
  }
  button.onclick=()=>{
    if(root.hidden)return open();
    close();
    menu('book');
    button.focus();
  };
  root.onclick=e=>{
    const b=e.target.closest('button,[data-rock]');
    if(!b||b.disabled)return;
    const {strataSite,rock,history}=b.dataset;
    if(strataSite){
      key=strataSite;
      render('[data-strata-site="'+key+'"]');
    }else if(b.dataset.layer||rock){
      layer=b.dataset.layer||rock;
      render('[data-layer="'+layer+'"]');
    }else if(b.id==='strataPlan'){
      menu('planner',{id:'ochre',site:confirmed()?key:null});
    }else if(b.id==='strataBeacon'){
      const car=rover.state;
      if(car?.id!=='ochre'||car.phase!=='drive')return;
      car.destination=car.destination?.key===key?null:fieldSites.find(s=>s.key===key);
      render('#strataBeacon');
    }else if(b.id==='readStrata'){
      const result=book.measure(key===west?layer:ids(key)[0],rover.state);
      render('#readStrata');
      const receipt=$('rockReceipt');
      if(!receipt)return;
      receipt.textContent=result.message+(research.persistent?'':' · 仅本次保留');
      receipt.scrollIntoView({block:'nearest'});
    }else if(history){
      choice=history;
      render('[data-history="'+choice+'"]');
      $('verifyHistory').scrollIntoView({block:'nearest'});
    }else if(b.id==='verifyHistory'){
      const result=book.verify(choice);
      render();
      const feedback=$('strataMessage');
      if(!feedback)return;
      feedback.textContent=book.file.ready?result.message:missing(book.file);
      const node=$('strataReconstruction')??feedback;
      node.tabIndex=-1;
      node.focus({preventScroll:true});
      node.scrollIntoView({block:'nearest'});
    }else if(b.hasAttribute('data-epoch')){
      epoch=Number(b.dataset.epoch);
      render('[data-epoch="'+epoch+'"][aria-pressed]');
    }
  };
  return {open,close,refresh(){if(root.hidden)header();else render(null)}};
}
