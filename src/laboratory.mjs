import {createRigDesk} from './rig-desk.mjs';
import {instruments,codes,cost,reward} from './research.mjs';
import {flightSystems,workshop} from './catalog.mjs';
import {studyReward} from './outposts.mjs';
import {starfield} from './stellar-art.mjs';
import {hub,plate,glyph,grain,arcProfile,fieldComparison} from './lab-art.mjs';
import {branches,allFieldSites as fieldSites,pairReward} from './field-research.mjs';
import {deepGuide,deepHint,deepReport,deepNetwork} from './deep-lab.mjs';
import {createMicroDesk,microSummary} from './micro-desk.mjs';
import {createGoldDesk,metalNetwork} from './gold-desk.mjs';
import {createAncientDesk} from './ancient-desk.mjs';
import {createSatelliteDesk} from './satellite-desk.mjs';
import {iceSummary} from './ice-desk.mjs';
import {strataSummary} from './strata-desk.mjs';
import {deepCase,echoSummary,compareHypothesis,missingEvidence,bindTimeRuler} from './echo-case.mjs';
import {voyageCodes,voyageTech,materials} from './voyage.mjs';
import {voyageNetwork,voyageDetail,voyageReport,crossLab,bindCrossLab} from './voyage-lab.mjs';

const $=id=>document.getElementById(id);
const guide={
  ...deepGuide,
  E1:['照亮样本，比较三道元素响应。','在同一调查天体完成两处配对即可安装。取得三处样本和剖面后，在物质与引力实验台对照标准片。'],
  D1:['从实飞轨迹复核平均密度。','在物质与引力实验台免费记录两档稳定轨道，再安装仪器复核误差。缺科研点时可以首扫新天体，或在有配对奖励的地标首次取样测绘。'],
  N1:['给走过的路留下坐标。','飞行时按 I 标定航点，或在星图选择过去的航迹。飞离至少 8 u，再从反方向回到 2 u 内。'],
  N2:['借引力转向，留下实测曲线。','低速掠过带环行星时松开推力，仪器自动记录完整偏转。按 O 预览掠行路线，按 I 回看实测。'],
  S1:['把回声变成一张剖面图。','放车后按 G 或点「回声测绘」展开车尾阵列。横穿冰脊或断层，沧蓝星需先驶入海面。'],
  M1:['比较外壳在不同高度承受的载荷。','在大气层外按 I 开始记录，缓慢下降，取得两个高度的读数。发现危险就及时拉升。'],
  V1:['用信标追踪水流、气流或近地漂尘。','在探测车上按 I 投放信标，观察漂移方向。横穿流带、风带或漂尘带。'],
  B1:['放大观察水样、冰样与岩样。','调出一份已采集的样本，切换明场与暗场，再选取一颗微粒。以往保存的样本也能使用。'],
  P1:['从背景噪声中找出有规律的信号。','飞行时按 I 追踪信号。减速，调节监听窗口，对齐波峰。连续测足三次脉冲后提取周期。'],
  V2:['潜到测过的岩架，看看拱门下面。','海面按 V 下潜。调整压载，从水下拱洞一侧穿到另一侧，测出两端深差。'],
  P2:['用同一束脉冲校准船钟。','飞行按 I 选「授时」。在同一信号源附近相隔至少 12 u 的两处减速观测，修正船钟偏差。'],
  G3:['叠加三颗星球的首测剖面，比较同一距离内的高差。','在下方生成对比图。按 O 选择地标，还可预览落点周围 0.28 u 内的起伏和最大坡度。'],
};
for(const b of branches)guide[b.code]=[b.benefit,'安装后在该星球任一地标放车，按 N 重新测量。'];
for(const k of voyageCodes)guide[k]=[voyageTech[k].use,voyageTech[k].effect];
const alternate=['N1','M1','B1','S1','V1','P1'];
const labels={blue:'水样',drift:'冰样',ochre:'岩样',amber:'砂岩与盐晶',prism:'冰晶样本',dune:'风磨砂岩',caldera:'火山岩样',brine:'盐湖沉积',kiln:'玻璃岩样',rime:'冰层样本',shoal:'碎砾样本',gold:'金属样本',diamond:'晶体样本'};
const format=n=>n.toFixed(1);
const name=k=>instruments[k].name;
const rows=content=>'<div class="labRows">'+content+'</div>';
const row=(title,info,value='')=>'<div class="labRow"><div><b>'+title+'</b><span>'+info+'</span></div><strong>'+value+'</strong></div>';

export function createLaboratory(research,discovery,state,menu,changed,markEcho,sound,orbitLog,motion,originDesk) {
  const rigDesk=createRigDesk(research,motion);
  const page=$('labPage'),status=$('labStatus'),tabs=$('labTabs');
  const samples=()=>discovery.evidence.filter(e=>e.type==='sample').reverse();
  let tab='tree',selected='N1',confirming=false,open=false,skyReady=false,busy=false;
  let requestedSlide=null;
  const currentSlide=()=>samples().find(s=>s.key===requestedSlide)?.key??samples()[0]?.key;
  const micro=createMicroDesk({research,discovery,state,samples,page,changed,
    show(next,message){tab=next;confirming=false;render(message)},
    install:()=>select('B1'),strata:()=>menu('book','strata'),ice:()=>menu('book','ice')});
  const goldDesk=createGoldDesk({research,page,state,orbitLog,menu,changed,select,
    show(next='gold'){tab=next;confirming=false;render()}});
  const ancientDesk=createAncientDesk({research,state,sound,page,menu,markEcho,select,changed,
    micro:()=>micro.open(),show(next='ancient'){tab=next;confirming=false;render()},
    echo(){tab='archive';render();$('deepCase').open=true;$('deepCase').scrollIntoView({block:'start'})}});
  const satelliteDesk=createSatelliteDesk({research,state,page,menu,changed,
    show(next='satellites'){tab=next;confirming=false;render()}});
  // Keep a tentative choice when visiting a measurement and returning.
  // Only a verified interpretation belongs in the persistent science record.
  let echoChoice='';
  function compareChoice(){
    if(!$('caseChoices')){echoChoice='';return}
    if(!echoChoice)return;
    for(const option of page.querySelectorAll('[data-hypothesis]'))
      option.setAttribute('aria-pressed',String(option.dataset.hypothesis===echoChoice));
    $('verifyHypothesis').disabled=false;
    $('deepCase').dataset.choice=echoChoice;
    $('caseFeedback').textContent=compareHypothesis(echoChoice);
  }
  const achieved=k=>research.evidence.some(e=>e.tech===k);
  // Raw surface specimens carry a body ID without an instrument code.
  const localName=e=>instruments[e.tech]?.voyageTech?'星际科研':instruments[e.tech]?.deepTech?'深空研究':
    e.tech==='G3'?'三颗星球':e.id==='space'?'自由航迹':discovery.name(e.id);
  const available=()=>research.available(selected);
  const completeText=k=>achieved(k)?'已记录':'首次 +'+reward(k)+' TP';
  const paired=site=>research.field(site.key).paired;
  function comparison(){
    return fieldComparison(branches.map(({code})=>{
      const e=research.evidence.find(r=>r.tech===code);
      return {code,label:e.section.title,section:e.section};
    }));
  }
  function flybyReport(r,label){
    const arc=arcProfile(r,244,60),pair=p=>p.map(v=>v.toFixed(2)).join(',');
    const trace=arc?'<svg class="labProfile" viewBox="0 0 244 60" role="img" aria-label="实测航迹，金点为近点">'+
      '<polyline points="'+arc.points.map(pair).join(' ')+'"/><circle cx="'+arc.peri[0].toFixed(2)+
      '" cy="'+arc.peri[1].toFixed(2)+'" r="3" fill="#ffda99" stroke="none"/></svg>':'';
    const stats=t=>'偏转 '+format(t.turn)+'° · 近点高度 '+t.height.toFixed(2)+' u · '+format(t.time)+' s';
    return label+'　'+stats(r)+(r.planned?'<br>预计　'+stats(r.planned):'')+
      (r.exitError!=null?'<br>与预计出口方向相差 '+format(r.exitError)+'°':'')+trace;
  }
  function report(e){
    if(instruments[e.tech].voyageTech)return voyageReport(research,e);
    if(instruments[e.tech].deepTech)return deepReport(e,discovery);
    switch(e.tech){
      case 'E1':return e.lines.map(l=>'〔'+l.spectrum.join(' / ')+'〕').join('　');
      case 'D1':return 'μ/R³ '+e.estimate.density.toFixed(6)+' · 双轨相对差 '+(e.estimate.error*100).toFixed(3)+'%';
      case 'G3':return comparison();
      case 'B2':case 'S2':case 'M2':return e.section.title+' · '+e.reading;
      case 'N2':{
        const last=research.latestFlyby;
        return flybyReport(e,'首次')+(last&&last!==e?'<br>'+flybyReport(last,'最近'):'');
      }
      case 'P2':{
        const ms=t=>(t>0?'+':'')+Math.round(t*1000)+' ms';
        return '相距 '+format(e.distance)+' u　·　传播时差 '+ms(e.delay)+'　·　校时 '+ms(e.correction)+
          '<br>A　'+e.a.arrival.toFixed(3)+' s　→　B　'+e.b.arrival.toFixed(3)+' s　·　间隔 '+(e.b.cycle-e.a.cycle)+' 个周期';
      }
      case 'V2':{
        const drops=[e.from,e.to].map(v=>v.toFixed(1)+' m');
        return drops.join(' → ')+'　·　两侧深差 '+format(Math.abs(e.to-e.from))+' m'+
          '<br>穿洞深度 '+format(e.depth)+' m　·　测线 '+e.distance.toFixed(2)+' u　·　地表日志可查看路线';
      }
      case 'S1':case 'V1':{
        const unit=e.tech==='S1'?' m':' m/s';
        const span=format(e.from)+unit+' → '+format(e.to)+unit+'　·　测线 '+e.distance.toFixed(2)+' u';
        if(!e.trace)return span;
        const min=Math.min(...e.trace),range=Math.max(...e.trace)-min;
        const points=e.trace.map((v,i)=>(240*i/(e.trace.length-1)).toFixed(1)+','+(5+37*(v-min)/range).toFixed(1)).join(' ');
        return span+'<svg class="labProfile" viewBox="0 0 240 48" role="img" aria-label="实测回波剖面，横轴为采样顺序，向下增深"><polygon points="0,48 '+points+' 240,48" fill="#7ae5e724" stroke="none"/><polyline points="'+points+'"/></svg>';
      }
      case 'P1':return '周期 '+e.period.toFixed(2)+' s';
      case 'N1':return '航点 '+e.position.map(format).join(' / ')+'　·　飞离 '+format(e.distance)+' u';
      case 'M1':return '高层 '+e.highHeight.toFixed(2)+' u　'+e.high+'%　·　低层 '+e.lowHeight.toFixed(2)+' u　'+e.low+'%';
      case 'B1':{
        const s=samples().find(r=>r.key===e.sample);
        return s?s.material+'　·　'+grain(s,e.particle).label:'已记录颗粒形态';
      }
    }
  }
  function addResults(){
    $('logMicro').querySelector('span').textContent=microSummary(research.micro.file);
    $('logGold').hidden=!goldDesk.visible().length;
    $('logGold').querySelector('span').textContent=$('logGold').hidden?'':goldDesk.summary();
    $('logAncient').querySelector('span').textContent=ancientDesk.summary();
    $('logOrigin').querySelector('span').textContent=originDesk.summary();
    $('logCase').querySelector('span').textContent=echoSummary(research.deep.caseFile);
    $('tpTotal').textContent=research.balance+' TP';
    $('labSummary').textContent='累计获得 '+research.earned+' TP　·　研究支出 '+research.spent+' TP';
    const history=$('tpHistory');
    if(research.outposts.points){
      const line=document.createElement('div'),value=document.createElement('b');
      value.textContent='+'+research.outposts.points;
      line.append('前哨联合研究',value);history.prepend(line);
    }
    if(research.sky.points){
      const line=document.createElement('div'),value=document.createElement('b');
      value.textContent='+'+research.sky.points;
      line.append('独立发现星系',value);history.prepend(line);
    }
    if(research.experimentPoints){
      const line=document.createElement('div'),value=document.createElement('b');
      value.textContent='+'+research.experimentPoints;
      line.append('反光比较与卫星调查',value);history.prepend(line);
    }
    if(fieldSites.some(paired)){
      const line=document.createElement('div'),value=document.createElement('b');
      value.textContent='+'+research.fieldPoints;
      line.append('地标资源与剖面配对',value);
      history.prepend(line);
    }
    for(const r of research.evidence.filter(e=>e.points)){
      const line=document.createElement('div'),value=document.createElement('b');
      value.textContent='+'+r.points;
      line.append(localName(r)+' · '+instruments[r.tech].result,value);
      history.prepend(line);
    }
    for(const k of research.installed){
      const line=document.createElement('div'),value=document.createElement('b');
      value.textContent='−'+cost(k);
      line.append('研究 · '+name(k),value);
      history.prepend(line);
    }
  }
  function totals(message){
    $('labBalance').textContent=research.balance;
    status.textContent=(!research.persistent?'仅本次保存　·　':'')+
      (message||((state.landed?'地表停泊':'飞行暂停')+'　/　已安装 '+research.installed.length+' 件设备'));
  }
  function baseNetwork(){
    const links=alternate.map((k,i)=>{
      const y=[19,50,81][i%3],x=i<3?20:80;
      const active=k===selected||instruments[selected].parent===k?'active':research.has(k)?'ready':'';
      return '<path class="'+active+'" d="M50 50 L'+(i<3?34:66)+' '+y+' H'+x+'"/>';
    }).join('');
    const buttons=alternate.map(k=>{
      const child=codes.find(c=>!instruments[c].fieldTech&&!instruments[c].deepTech&&instruments[c].parent===k&&research.visible(c));
      const node=t=>'<button class="labNode" data-tech="'+t+'" aria-pressed="'+(t===selected)+'" data-owned="'+research.has(t)+'">'+
        glyph(t)+'<span><small>'+t+'　'+instruments[t].field+'</small><b>'+name(t)+'</b><em>'+(research.has(t)?'✓ 已安装':cost(t)+' TP')+'</em></span></button>';
      return child?'<div class="labBranch">'+node(k)+node(child)+'</div>':node(k);
    }).join('');
    return '<div id="labNetwork"><svg id="labLinks" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'+links+'</svg>'+
      hub()+buttons+'</div>';
  }
  function fieldNetwork(){
    const node=(k,caption,info='')=>{
      const owned=research.has(k);
      const tag=owned?(achieved(k)?'已实测':'已安装'):cost(k)+' TP';
      return `<button data-tech="${k}" data-owned="${owned}" aria-pressed="${k===selected}">
        ${glyph(k)}<span><small>${k}　${caption}</small><b>${name(k)}</b></span>
        <em>${tag}${info?'<small>'+info+'</small>':''}</em></button>`;
    };
    const lines=branches.map(b=>{
      const ready=b.sites.some(paired);
      return `<div data-branch="${b.code}" data-done="${achieved(b.code)}">
        ${node(b.parent,'基础')}<i aria-hidden="true"></i>
        ${node(b.code,discovery.name(b.id),ready?'已配对':'待配对')}</div>`;
    }).join('');
    return `<div id="fieldNetwork">${lines}${node('G3','联合研究','三项实测')}</div>`;
  }
  function diagram(){
    const field=!!instruments[selected].fieldTech,deep=!!instruments[selected].deepTech;
    const voyage=!!instruments[selected].voyageTech,metal=!!instruments[selected].metalTech;
    return `<div id="labTree"><div id="labBranches">
      <nav id="treeSwitch" aria-label="研究方向">
        <button id="baseTree" aria-pressed="${!field&&!deep&&!voyage&&!metal}">基础与专用</button>
        <button id="fieldTree" aria-pressed="${field}">地貌研究</button>
        <button id="deepTree" aria-pressed="${deep}">深空研究</button>
        <button id="voyageTree" aria-pressed="${voyage}">星际科研</button>
        ${goldDesk.visible().length?'<button id="metalTree" aria-pressed="'+metal+'">物质与引力</button>':''}
      </nav>
      ${metal?metalNetwork(research,selected):voyage?voyageNetwork(research,selected):deep?deepNetwork(research,selected):field?fieldNetwork():baseNetwork()}</div>
      <aside id="labDetail" aria-label="设备详情"></aside></div>`;
  }
  function siteTable(branch){
    const entries=branch.sites.map(({name,key,resource})=>{
      const {sample,section}=research.field(key);
      return `<tr data-site="${key}" data-sampled="${!!sample}" data-measured="${!!section}">
        <td>${name}</td><td>${resource}</td>
        <td>${sample?'✓':'–'}</td><td>${section?'✓':'–'}</td></tr>`;
    }).join('');
    return `<table id="fieldSites"><thead><tr><th>地标</th><th>资源</th><th>采集 F</th><th>剖面 N</th></tr></thead>
      <tbody>${entries}</tbody></table>`;
  }
  function detail(){
    const k=selected,t=instruments[k],installed=research.has(k);
    if(t.voyageTech){
      $('labDetail').innerHTML=voyageDetail(research,k,confirming,busy);
      $('labDetail').scrollTop=0;
      return;
    }
    const conditions=research.requirements(k),missing=conditions.find(r=>!r.met);
    const branch=branches.find(b=>b.code===k),joint=k==='G3',compared=joint&&achieved(k);
    const action=installed?(t.metalTech?'打开实验台':k==='B1'?'打开显微仪':joint&&!compared?'生成对比图':
      t.deepTech?(k==='N3'?'规划巡航':'打开深空星图'):'返回驾驶'):
      (confirming?'确认安装':missing?'待取得依据':available()?'研究并安装':'还差 '+(cost(k)-research.balance)+' TP');
    const hints={
      N2:['先安装航迹标定。','标定后沿原航向飞离至少 8 u，再反向回访至 2 u 内。也可在飞行中实测冰环。'],
      V2:['先研究回声测绘，再用声呐寻找落差。','用探测车在海面按住 F 两秒，带回一份水样。','海面按 G 开启测绘，横穿陡坎。测出 9 m 的海床落差。'],
      P2:['先研究周期监听。','按 I 打开脉冲仪，接近信号源后减速，对齐波峰并提取周期。']
    };
    const desc=confirming?'本次消耗 '+cost(k)+' TP，安装后剩余 '+(research.balance-cost(k))+' TP。科学依据会保留。':
      t.metalTech?guide[k][1]:
      t.deepTech&&missing?deepHint(k,research):
      joint&&missing?'各分支安装后，在对应星球任一地标放车，按 N 取得实测。':
      compared?'三条曲线采用同一比例。按 O 选择地标，可预览落点附近的地势起伏和最大坡度。':
      branch&&!installed?(branch.sites.some(paired)?
        (research.has(branch.parent)?'已有配对依据。':'点击左侧 '+branch.parent+' 研究前置设备。')+guide[k][1]:
        '按 O 选 '+discovery.name(branch.id)+'，着陆后按 O 转场。按 E 放车，同一地标按住 F 两秒、按 N 测剖面。首次配对 +'+pairReward+' TP。'):
      missing?hints[k][conditions.indexOf(missing)]:guide[k][1];
    const title=installed?'设备已安装':confirming?'确认研究':t.metalTech?'物质研究':t.deepTech?'深空研究':joint?'联合研究':branch?'地貌研究':t.parent?'专用研究':'基础研究';
    const proof=conditions.length&&!installed&&!confirming?
      '<div class="labProof">'+conditions.map(r=>'<span class="'+(r.met?'met':'pending')+'">'+(r.met?'✓ ':'○ ')+r.label+'</span>').join('')+'</div>':'';
    const graphic=branch?siteTable(branch):joint?(compared?comparison():''):plate(k);
    $('labDetail').innerHTML=`<div class="labCaption"><span>${k}　/　${branch?discovery.name(branch.id):t.field}</span><span>${title}</span></div>
      <h2>${t.name}</h2><div class="labLead">${guide[k][0]}</div>${graphic}
      <div class="labFinding"><span>${t.result}</span><b>${completeText(k)}</b></div>
      ${proof}<p>${desc}</p>
      <div class="labActions">${confirming?'<button id="labCancel">取消</button>':''}
      ${k==='S1'&&!confirming?'<button id="rigDoor" aria-haspopup="dialog" aria-controls="rigDesk">星际工坊 ↗</button>':''}
      <button id="labAction" class="labPrimary" ${!installed&&!available()||busy?'disabled':''}>${action}${!installed&&available()?'　·　'+cost(k)+' TP':''}</button></div>`;
    $('labDetail').scrollTop=0;
  }
  function gear(){
    return '<div class="labList"><h2>设备管理</h2>'+codes.filter(research.visible).map(k=>`<button data-inspect="${k}" class="labEquipment">
      ${glyph(k)}<span><b>${name(k)}</b><small>${guide[k][1]}</small></span><strong>${research.has(k)?(k==='B1'?'打开显微仪':'已安装'):'查看研究'} ↗</strong></button>`).join('')+'</div>';
  }
  function archive(){
    let html='<div class="labList"><h2>科学档案</h2>'+
      '<button id="openStrata"><b>时间的痕迹</b><span>'+strataSummary(research.strata.file)+'</span>↗</button>'+
      '<button id="openMicro"><b>生命微光</b><span>'+microSummary(research.micro.file)+'</span>↗</button>'+
      '<button id="openIce"><b>冰下世界</b><span>'+iceSummary(research.ice.file)+'</span>↗</button>'+
      '<button id="openOrigin" aria-controls="originDesk" aria-haspopup="dialog"><b>生命之源</b><span>'+originDesk.summary()+'</span>↗</button>'+
      '<button id="openAncient"><b>远古回声</b><span>'+ancientDesk.summary()+'</span>↗</button>'+
      (research.sky.known('diamond')?'<button id="openDiamond"><b>晶光之境</b><span>'+goldDesk.diamondSummary()+'</span>↗</button>':'')+
      (goldDesk.visible().length?'<button id="openGold"><b>物质与引力</b><span>'+goldDesk.summary()+'</span>↗</button>':'')+
      '<button id="openSatellites"><b>卫星调查</b><span>'+satelliteDesk.summary()+'</span>↗</button>'+
      deepCase(research,state)+'<h3>实测成果</h3>';
    const results=research.evidence.map(e=>{
      const result=(e.tech==='S1'&&({ochre:'岩层剖面',amber:'砂层剖面',prism:'冰层剖面',dune:'砂层剖面',caldera:'熔岩剖面',brine:'盐壳剖面',kiln:'岩壳剖面',rime:'冰层剖面',shoal:'碎砾剖面',gold:'金属剖面',diamond:'晶层剖面'})[workshop.profile(e.id)])||
        (e.tech==='V1'&&({kiln:'近地漂尘图',rime:'冰尘漂移图',shoal:'近地漂尘图',gold:'近地漂尘图',diamond:'近地漂尘图'})[workshop.profile(e.id)])||instruments[e.tech].result;
      return row(localName(e)+' · '+result,report(e),e.tech);
    }).join('');
    html+=results?rows(results):'<p>安装设备并完成测量后，实测成果会保存在这里。</p>';
    const field=fieldSites.map(site=>{
      const {sample,section,paired}=research.field(site.key);
      if(!sample&&!section)return '';
      const status=(sample?site.resource:'待采集 '+site.resource)+' · '+
        (section?'剖面高差 '+(section.high-section.low).toFixed(3)+' u':'待测剖面');
      const amount=workshop.rewards(site.id).pair;
      const credit=paired?(amount?'已配对 · +'+amount+' TP':'已配对 · 已存证'):'待配对';
      return row(discovery.name(site.id)+' · '+site.name,status,
        site.code?`<button data-inspect="${site.code}">${paired?'已配对':'待配对'} ↗</button>`:
          materials.has(site.key)?`<button data-inspect="${materials.get(site.key).tech}">${credit} ↗</button>`:
          credit);
    }).join('');
    if(field)html+='<h3>地标资源与剖面</h3>'+rows(field);
    const spectra=flightSystems.filter(s=>s.generated).map(s=>{
      const fit=research.sky.spectrum(s.id);
      if(!fit)return '';
      const fixed=research.sky.known(s.id);
      const label=fixed?s.name:'G'+s.id.slice(2)+' · 候选恒星';
      const detail=fit.temperature+' K · '+(fixed?s.spectral+' 型 · 观测时距恒星 '+fit.range.toFixed(1)+' u':'待拟合光谱');
      return row(label,detail,'<button data-spectrum="'+s.id+'">银河星图 ↗</button>');
    }).join('');
    if(spectra)html+='<h3>银河测光</h3>'+rows(spectra);
    const posts=research.outposts.stations;
    if(posts.length){
      const height=key=>{
        const {high,low}=research.field(key).section;
        return (high-low).toFixed(3)+' u';
      };
      html+='<h3>星际前哨 · 联合研究</h3>'+rows(posts.map(p=>{
        const source=posts.find(q=>q.key===p.studiedFrom);
        const detail=source?
          p.resource+' · 剖面高差 '+height(p.key)+'　／　'+source.world+' · '+source.name+' · '+
          source.resource+' · 剖面高差 '+height(source.key)+'　+'+studyReward+' TP':
          '运入另一星系的资源，与本站的'+p.resource+'配对研究';
        return row(p.world+' · '+p.name+'　Lv.'+p.level,detail,
          '<button data-outpost="'+p.key+'">查看前哨 ↗</button>');
      }).join(''));
    }
    html+='<h3>区域样本</h3>';
    const specimens=samples().map(s=>row(localName(s)+' · '+s.site,s.material+'　·　'+s.reading,
      research.has('B1')?'<button data-sample="'+s.key+'">显微观察</button>':labels[workshop.profile(s.id)])).join('');
    html+=specimens?rows(specimens):'<p>在探测车上按住采样，带回水样、冰样或岩样。</p>';
    return html+'<h3>飞行与环境观测</h3><button id="labBook">查看完整观测日志 ↗</button></div>';
  }
  function ledger(){
    const independent=research.sky.points?row('独立发现星系',
      flightSystems.map(s=>s.id).filter(research.sky.independent).map(research.sky.label).join(' · '),'+'+research.sky.points+' TP'):'';
    const stations=research.outposts.stations.filter(p=>p.studied).map(p=>
      row('前哨联合研究',p.world+' · '+p.name,'+'+studyReward+' TP')).join('');
    const spend=research.installed.map(k=>row(name(k),instruments[k].field,'−'+cost(k)+' TP')).join('');
    const awards=research.evidence.map(r=>row(instruments[r.tech].result,localName(r),r.points?'+'+r.points+' TP':'补充依据')).join('');
    const totals={scan:0,land:0,sample:0,observe:0};
    for(const e of discovery.evidence)totals[e.type]+=e.points;
    const sources='扫描 '+totals.scan+' · 着陆 '+totals.land+' · 采样 '+totals.sample+' · 观测 '+totals.observe;
    const pairs=fieldSites.filter(paired);
    const field=row('地标配对',pairs.length?pairs.map(s=>s.name+' +'+workshop.rewards(s.id).pair).join(' · '):
      '在同一地标采集资源并测剖面，每处仅首次计分','+'+research.fieldPoints+' TP');
    const experiments=research.experimentPoints?row('反光比较与卫星调查','首次完成判读','+'+research.experimentPoints+' TP'):'';
    return '<div class="labList"><h2>研究记录</h2><p>累计获得 '+research.earned+' TP　·　研究支出 '+research.spent+' TP　·　可用 '+research.balance+' TP</p>'+
      rows(row('基础发现',sources,'+'+discovery.points+' TP')+field+experiments+independent+stations+awards)+
      '<h3>已完成研究</h3>'+(spend?rows(spend):'<p>尚未安装设备。基础研究每项消耗 12 TP。</p>')+'</div>';
  }
  function render(message){
    totals(message);
    for(const el of tabs.children)el.setAttribute('aria-pressed',String(el.dataset.tab===(tab==='scope'?'gear':tab==='micro'||tab==='satellites'||tab==='ancient'||tab==='gold'?'archive':tab==='cross'?'tree':tab)));
    const viewing=tab==='scope'||tab==='micro';
    page.innerHTML=viewing?micro.render(tab):({tree:diagram,gear,ledger,archive,gold:goldDesk.render,ancient:ancientDesk.render,satellites:satelliteDesk.render,cross:()=>crossLab(research)})[tab]();
    if(viewing)micro.bind();
    if(tab==='satellites')satelliteDesk.bind();
    if(tab==='archive'){
      bindTimeRuler(page,research.deep.caseFile);
      compareChoice();
    }
    if(tab==='cross')bindCrossLab(page,research);
    if(tab==='tree')detail();
    page.scrollTop=0;
  }
  function select(k,showDetail=true){
    selected=k;tab='tree';confirming=false;render();
    const node=page.querySelector('[data-tech="'+k+'"]'),tree=$('labBranches');
    node.focus({preventScroll:true});
    // Re-rendering replaces the scroller. Keep a selected lower branch in
    // sight on short screens without scrolling the detail pane away.
    if(tree.scrollHeight>tree.clientHeight)node.scrollIntoView({block:'nearest'});
    if(showDetail&&$('labDetail').offsetTop>tree.offsetTop+tree.offsetHeight)
      $('labDetail').scrollIntoView({block:'nearest'});
  }
  tabs.onclick=e=>{
    if(!e.target.dataset.tab||busy)return;
    tab=e.target.dataset.tab;confirming=false;render();
  };
  page.onclick=async e=>{
    const b=e.target.closest('button');
    if(!b||busy)return;
    if(b.id==='rigDoor')return rigDesk.open();
    if(b.id==='openDiamond')return goldDesk.open('diamond');
    if(b.id==='openGold')return goldDesk.open();
    if(b.id==='metalTree')return select('E1',false);
    if(tab==='gold')return goldDesk.handle(b);
    if(b.id==='openOrigin'||b.id==='ancientOrigin')return originDesk.open(b);
    if(b.id==='openAncient')return ancientDesk.open();
    if(tab==='ancient')return ancientDesk.handle(b);
    if(b.id==='openSatellites')return satelliteDesk.open();
    if(tab==='satellites')return satelliteDesk.handle(b);
    if(b.dataset.spectrum)return menu('galactic',b.dataset.spectrum);
    if(b.dataset.outpost)return menu('outposts',b.dataset.outpost);
    if(tab==='scope'||tab==='micro'||b.id==='openMicro')return micro.handle(b);
    const {tech,inspect,sample}=b.dataset;
    if(b.id==='voyageTree'){
      if(!instruments[selected].voyageTech){
        const k=state.landed==='prism'?'C4':'A4';
        select(!achieved(k)?k:voyageCodes.find(c=>!achieved(c))??'N4',false);
      }
      return;
    }
    if(b.id==='compareWorlds'){
      confirming=false;tab='cross';render();return;
    }
    if(b.dataset.refine){
      const key=b.dataset.refine;
      if(!research.voyage.refine(key))return;
      const top=page.scrollTop,inside=$('labDetail').scrollTop;
      render(materials.get(key).part+' 已入库　·　原始样本保留');
      page.scrollTop=top;$('labDetail').scrollTop=inside;
      changed();return;
    }
    if(b.id==='fieldTree'||b.id==='baseTree'||b.id==='deepTree'){
      if(b.getAttribute('aria-pressed')==='true')return;
      if(b.id==='deepTree')return select(selected==='N2'?'N3':'S3',false);
      const local=branches.find(r=>r.id===state.landed);
      if(b.id==='fieldTree'){
        const topic=local??branches.find(r=>r.parent===selected)??branches.find(r=>research.available(r.code))??branches[0];
        return select(topic.code,false);
      }
      return select(branches.find(r=>r.code===selected)?.parent??'N1',false);
    }
    if(tech)return select(tech);
    if(inspect)return inspect==='B1'&&research.has(inspect)?micro.slide(currentSlide()):select(inspect);
    if(b.id==='openIce')return menu('book','ice');
    if(b.id==='openStrata')return menu('book','strata');
    if(b.id==='openCase'){
      tab='archive';confirming=false;render();
      $('deepCase').open=true;
      $('deepCase').querySelector('summary').focus({preventScroll:true});
      return;
    }
    if(b.dataset.survey)return menu('atlas',b.dataset.survey);
    if(b.id==='caseMark'){
      markEcho();
      if(!research.deep.fix){render('交点需要重新测向');$('deepCase').open=true;return}
      const active=research.deep.target==='signal';
      b.setAttribute('aria-pressed',String(active));
      b.textContent=active?'取消标记':'标记回声源';
      return;
    }
    if(b.dataset.review)return menu('atlas',{echo:b.dataset.review});
    if(b.hasAttribute('data-open-sky')||b.id==='labAction'&&research.has(selected)&&['S3','P3','S4'].includes(selected)){
      menu('atlas');$('deepSky').click();return;
    }
    if(b.dataset.hypothesis){
      echoChoice=b.dataset.hypothesis;
      compareChoice();
      $('caseFeedback').scrollIntoView({block:'nearest'});
      return;
    }
    if(b.id==='verifyHypothesis'){
      const pick=page.querySelector('[data-hypothesis][aria-pressed=true]');
      if(!pick)return;
      const before=research.deep.caseFile;
      const {ok,message}=research.deep.verify(pick.dataset.hypothesis);
      const current=research.deep.caseFile;
      if(ok||current!==before){
        const sources=$('caseSources')?.open;
        render(message);changed();
        $('deepCase').open=true;
        if(sources&&$('caseSources'))$('caseSources').open=true;
        $('caseFeedback').tabIndex=-1;
        $('caseFeedback').focus({preventScroll:true});
      }
      if(!ok&&!current.solved)$('caseFeedback').textContent=current.ready?message:
        '现有记录还不能检验这个解释。'+missingEvidence(current);
      $('caseFeedback').scrollIntoView({block:'nearest'});
      return;
    }
    if(sample)return micro.slide(sample);
    if(b.id==='labBook')return menu('book');
    if(b.id==='labCancel'){confirming=false;detail();$('labAction').focus();return}
    if(b.id!=='labAction')return;
    const k=selected;
    if(instruments[k].metalTech&&research.has(k))return goldDesk.open();
    if(instruments[k].voyageTech&&research.has(k)&&!achieved(k)){
      const gain=research.complete(k,{id:'space',tick:state.tick});
      render(instruments[k].result+'已归档'+(gain?'　+'+gain+' TP':''));
      $('labDetail').querySelector('.comparisonPlot')?.scrollIntoView({block:'nearest'});
      changed();return;
    }
    if(k==='N3'&&research.has(k))return menu('planner');
    if(k==='G3'&&research.has(k)&&!achieved(k)){
      const gain=research.complete(k,{id:'space',tick:state.tick});
      render('已记录三星地貌对比'+(gain?'　+'+gain+' TP':''));
      $('fieldComparison')?.scrollIntoView({block:'nearest'});
      changed();return;
    }
    if(research.has(k))return k==='B1'?micro.slide(currentSlide()):menu();
    if(!confirming){confirming=true;detail();$('labCancel').focus();return}
    busy=true;b.disabled=true;
    let ok;
    try{ok=await research.install(k,()=>open&&confirming&&selected===k)}
    finally{busy=false;confirming=false}
    if(!open)return;
    render(ok?(k==='S1'?'车尾回声阵列已安装':name(k)+'已安装')+'　·　−'+cost(k)+' TP':'研究状态已更新');
    changed();$('labAction')?.focus({preventScroll:!instruments[k].voyageTech});
  };
  $('labExit').onclick=()=>menu();
  return {
    open(target){
      if(!skyReady){const c=$('labSky');starfield()(c.getContext('2d'),c.width,c.height,0,0);skyReady=true}
      requestedSlide=target?.slide??null;
      selected=state.landed?'S1':state.focusId==='pulse'?'P1':samples().length?'B1':'N1';
      open=true;confirming=false;
      if(target==='gold'||target==='diamond'||target==='metals')return goldDesk.open(target);
      if(target==='ancient')return ancientDesk.open();
      if(target==='satellites')return satelliteDesk.open();
      if(target==='B1')return select('B1');
      if(requestedSlide && samples().some(s=>s.key===requestedSlide))return micro.slide(requestedSlide);
      if(target==='micro')return micro.open();
      tab=target==='echo'?'archive':'tree';render();
      if(target==='echo')$('deepCase').open=true;
    },
    summary:addResults,
    back(){
      if(tab==='cross'){tab='tree';render();return true}
      if(confirming){confirming=false;detail();return true}
      if(tab==='scope'){micro.back();return true}
      if(tab==='gold'||tab==='ancient'||tab==='micro'||tab==='satellites'){tab='archive';render();return true}
      return false;
    },
    refresh(){
      if(!open)return;
      rigDesk.refresh();
      if(tab==='scope'||tab==='micro'){
        if(!micro.refresh(tab))totals();
        return;
      }
      const top=page.scrollTop,expanded=$('deepCase')?.open,sources=$('caseSources')?.open;
      confirming=false;render();
      if(tab==='gold'||tab==='ancient'||tab==='satellites')page.scrollTop=top;
      if(tab==='archive'){
        $('deepCase').open=expanded;
        if(sources&&$('caseSources'))$('caseSources').open=true;
        page.scrollTop=top;
      }
    },
    close(){rigDesk.close();open=false;confirming=false;page.replaceChildren()},
  };
}
