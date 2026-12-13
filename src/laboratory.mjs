import {instruments,codes,cost,reward} from './research.mjs';
import {starfield} from './stellar-art.mjs';
import {hub,plate,glyph,grain,arcProfile} from './lab-art.mjs';

const $=id=>document.getElementById(id);
const guide={
  N1:['给走过的路留下坐标。','飞行时按 I 标定航点，或在星图选择过去的航迹。飞离至少 8 u，再从反方向回到 2 u 内。'],
  N2:['借引力转向，留下实测曲线。','低速掠过带环行星时松开推力，仪器自动记录完整偏转。按 O 预览掠行路线，按 I 回看实测。'],
  S1:['把回声变成一张剖面图。','在探测车上按 G 开启测绘。横穿海床、冰层或岩层厚度发生突变的区域，留意回波变化。'],
  M1:['比较外壳在不同高度承受的载荷。','在大气层外按 I 开始记录，缓慢下降，取得两个高度的读数。发现危险就及时拉升。'],
  V1:['让浮标和风标告诉你流向。','在探测车上按 I 投放信标，观察漂移方向。沿着横穿流带或风带的路线行驶。'],
  B1:['放大观察水样、冰样与岩样。','调出一份已采集的样本，切换明场与暗场，再选取一颗微粒。以往保存的样本也能使用。'],
  P1:['从背景噪声中找出有规律的信号。','飞行时按 I 追踪信号。减速，调节监听窗口，对齐波峰。连续测足三次脉冲后提取周期。'],
  V2:['潜到测过的岩架，看看拱门下面。','海面按 V 下潜。调整压载，从水下拱洞一侧穿到另一侧，测出两端深差。'],
  P2:['用同一束脉冲校准船钟。','飞行按 I 选「授时」。在同一信号源附近相隔至少 12 u 的两处减速观测，修正船钟偏差。'],
};
const alternate=['N1','M1','B1','S1','V1','P1'];
const labels={blue:'水样',drift:'冰样',ochre:'岩样'};
const format=n=>n.toFixed(1);
const name=k=>instruments[k].name;
const rows=content=>'<div class="labRows">'+content+'</div>';
const row=(title,info,value='')=>'<div class="labRow"><div><b>'+title+'</b><span>'+info+'</span></div><strong>'+value+'</strong></div>';

export function createLaboratory(research,discovery,state,menu,changed) {
  const page=$('labPage'),status=$('labStatus'),tabs=$('labTabs');
  const samples=()=>discovery.evidence.filter(e=>e.type==='sample').reverse();
  let tab='tree',selected='N1',confirming=false,open=false,skyReady=false,busy=false;
  let sampleKey,illumination,compared,choice;
  const achieved=k=>research.evidence.some(e=>e.tech===k);
  const localName=e=>e.id==='space'?'自由航迹':discovery.name(e.id);
  const available=()=>research.available(selected);
  const owner=()=>samples().find(s=>s.key===sampleKey);
  const completeText=k=>achieved(k)?'已记录':'首次 +'+reward(k)+' TP';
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
    switch(e.tech){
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
    $('tpTotal').textContent=research.balance+' TP';
    $('labSummary').textContent='累计获得 '+research.earned+' TP　·　研究支出 '+research.spent+' TP';
    const history=$('tpHistory');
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
  function diagram(){
    const links=alternate.map((k,i)=>{
      const y=[19,50,81][i%3],x=i<3?20:80;
      const active=k===selected||instruments[selected].parent===k?'active':research.has(k)?'ready':'';
      return '<path class="'+active+'" d="M50 50 L'+(i<3?34:66)+' '+y+' H'+x+'"/>';
    }).join('');
    const buttons=alternate.map(k=>{
      const child=codes.find(c=>instruments[c].parent===k&&research.visible(c));
      const node=t=>'<button class="labNode" data-tech="'+t+'" aria-pressed="'+(t===selected)+'" data-owned="'+research.has(t)+'">'+
        glyph(t)+'<span><small>'+t+'　'+instruments[t].field+'</small><b>'+name(t)+'</b><em>'+(research.has(t)?'✓ 已安装':cost(t)+' TP')+'</em></span></button>';
      return child?'<div class="labBranch">'+node(k)+node(child)+'</div>':node(k);
    }).join('');
    return '<div id="labTree"><div id="labNetwork"><svg id="labLinks" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'+links+'</svg>'+
      hub()+buttons+'</div><aside id="labDetail" aria-label="设备详情"></aside></div>';
  }
  function detail(){
    const k=selected,t=instruments[k],installed=research.has(k);
    const conditions=research.requirements(k),missing=conditions.find(r=>!r.met);
    const action=installed?(k==='B1'?'打开显微仪':'返回驾驶'):(confirming?'确认安装':missing?'待取得依据':available()?'研究并安装':'还差 '+(cost(k)-research.balance)+' TP');
    const hints={
      N2:['先安装航迹标定。','标定后沿原航向飞离至少 8 u，再反向回访至 2 u 内。也可在飞行中实测冰环。'],
      V2:['先研究回声测绘，再用声呐寻找落差。','用探测车在海面按住 F 两秒，带回一份水样。','海面按 G 开启测绘，横穿陡坎。测出 9 m 的海床落差。'],
      P2:['先研究周期监听。','按 I 打开脉冲仪，接近信号源后减速，对齐波峰并提取周期。']
    };
    const desc=confirming?'本次消耗 '+cost(k)+' TP，安装后剩余 '+(research.balance-cost(k))+' TP。科学依据会保留。':
      missing?hints[k][conditions.indexOf(missing)]:guide[k][1];
    const title=installed?'设备已安装':confirming?'确认研究':t.parent?'专用研究':'基础研究';
    const proof=conditions.length&&!installed&&!confirming?
      '<div class="labProof">'+conditions.map(r=>'<span class="'+(r.met?'met':'pending')+'">'+(r.met?'✓ ':'○ ')+r.label+'</span>').join('')+'</div>':'';
    $('labDetail').innerHTML=`<div class="labCaption"><span>${k}　/　${t.field}</span><span>${title}</span></div>
      <h2>${t.name}</h2><div class="labLead">${guide[k][0]}</div>${plate(k)}
      <div class="labFinding"><span>${t.result}</span><b>${completeText(k)}</b></div>
      ${proof}<p>${desc}</p>
      <div class="labActions">${confirming?'<button id="labCancel">取消</button>':''}
      <button id="labAction" class="labPrimary" ${!installed&&!available()||busy?'disabled':''}>${action}${!installed&&available()?'　·　'+cost(k)+' TP':''}</button></div>`;
    $('labDetail').scrollTop=0;
  }
  function gear(){
    return '<div class="labList"><h2>设备管理</h2>'+codes.filter(research.visible).map(k=>`<button data-inspect="${k}" class="labEquipment">
      ${glyph(k)}<span><b>${name(k)}</b><small>${guide[k][1]}</small></span><strong>${research.has(k)?(k==='B1'?'打开显微仪':'已安装'):'查看研究'} ↗</strong></button>`).join('')+'</div>';
  }
  function archive(){
    let html='<div class="labList"><h2>科学档案</h2><h3>实测成果</h3>';
    const results=research.evidence.map(e=>{
      const result=e.tech==='S1'&&e.id==='ochre'?'岩层剖面':instruments[e.tech].result;
      return row(localName(e)+' · '+result,report(e),e.tech);
    }).join('');
    html+=results?rows(results):'<p>安装设备并完成测量后，实测成果会保存在这里。</p>';
    html+='<h3>区域样本</h3>';
    const specimens=samples().map(s=>row(localName(s)+' · '+s.site,s.material+'　·　'+s.reading,
      research.has('B1')?'<button data-sample="'+s.key+'">显微观察</button>':labels[s.id])).join('');
    html+=specimens?rows(specimens):'<p>在探测车上按住采样，带回水样、冰样或岩样。</p>';
    return html+'<h3>飞行与环境观测</h3><button id="labBook">查看完整观测日志 ↗</button></div>';
  }
  function ledger(){
    const spend=research.installed.map(k=>row(name(k),instruments[k].field,'−'+cost(k)+' TP')).join('');
    const awards=research.evidence.map(r=>row(instruments[r.tech].result,localName(r),r.points?'+'+r.points+' TP':'补充依据')).join('');
    return '<div class="labList"><h2>研究记录</h2><p>累计获得 '+research.earned+' TP　·　研究支出 '+research.spent+' TP　·　可用 '+research.balance+' TP</p>'+
      rows(row('基础发现','首次扫描、着陆、采样与环境观测','+'+discovery.points+' TP')+awards)+
      '<h3>已完成研究</h3>'+(spend?rows(spend):'<p>尚未安装设备。基础研究每项消耗 12 TP。</p>')+'</div>';
  }
  function slide(s){
    sampleKey=s?.key;illumination='light';compared=false;choice=null;
    tab='scope';render();
  }
  function scope(){
    const specimens=samples(),s=owner();
    if(!s)return '<div class="labList"><h2>样本显微</h2><p>样本架还是空的。驾驶探测车，停稳后按住 F 两秒采样。</p><button id="labReturn">返回设备</button></div>';
    const grains=Array.from({length:6},(_,i)=>{
      const g=grain(s,i);
      return '<button aria-label="观察颗粒 '+(i+1)+'" data-grain="'+i+'" aria-pressed="'+(choice===i)+'" style="left:'+g.x+'%;top:'+g.y+'%">'+g.svg+'</button>';
    }).join('');
    const prior=research.evidence.find(e=>e.sample===s.key);
    const options=specimens.map(r=>'<option value="'+r.key+'" '+(r===s?'selected':'')+'>'+localName(r)+' · '+r.material+'</option>').join('');
    const instruction=!compared?'切换至暗场，对照颗粒边缘。':choice===null?'在视野中选择一颗微粒。':'已选中　'+grain(s,choice).label;
    return `<div id="labScope" data-material="${s.id}" data-mode="${illumination}"><div id="labOptics">
      <div id="labSlide" aria-label="显微视野">${grains}</div></div>
      <div id="labScopeControls"><div class="labCaption">B1　/　生命科学</div><h2>样本显微</h2>
      <select id="labSpecimen" aria-label="选择样本">${options}</select>
      <p>${s.site}　·　${s.reading}</p><div class="labActions">
      <button data-light="light" aria-pressed="${illumination==='light'}">明场</button>
      <button data-light="dark" aria-pressed="${illumination==='dark'}">暗场</button></div>
      <p id="labObservation" role="status">${instruction}</p>
      ${prior?'<p>已归档　'+grain(s,prior.particle).label+'</p>':''}
      <div class="labActions"><button id="labReturn">返回</button><button id="labRecord" class="labPrimary" ${prior||!compared||choice===null?'disabled':''}>${prior?'已记录':'记录形态'}</button></div></div></div>`;
  }
  function render(message){
    totals(message);
    for(const el of tabs.children)el.setAttribute('aria-pressed',String(el.dataset.tab===(tab==='scope'?'gear':tab)));
    page.innerHTML=({tree:diagram,gear,ledger,archive,scope})[tab]();
    if(tab==='tree')detail();
    if(tab==='scope'&&$('labSpecimen'))$('labSpecimen').onchange=e=>slide(samples().find(s=>s.key===e.target.value));
    page.scrollTop=0;
  }
  function select(k){
    selected=k;tab='tree';confirming=false;render();
    page.querySelector('[data-tech="'+k+'"]').focus({preventScroll:true});
  }
  tabs.onclick=e=>{
    if(!e.target.dataset.tab||busy)return;
    tab=e.target.dataset.tab;confirming=false;render();
  };
  page.onclick=async e=>{
    const b=e.target.closest('button');
    if(!b||busy)return;
    const {tech,inspect,sample,grain:pick,light}=b.dataset;
    if(tech)return select(tech);
    if(inspect)return inspect==='B1'&&research.has(inspect)?slide(samples()[0]):select(inspect);
    if(sample)return slide(samples().find(s=>s.key===sample));
    if(light||pick!=null){
      if(light){compared||=light!==illumination;illumination=light}
      if(pick!=null)choice=Number(pick);
      const scroll=page.scrollTop,inner=$('labScopeControls').scrollTop;
      render();
      page.scrollTop=scroll;$('labScopeControls').scrollTop=inner;
      page.querySelector(light?'[data-light="'+light+'"]':'[data-grain="'+pick+'"]').focus({preventScroll:true});
      return;
    }
    if(b.id==='labRecord'){
      const s=owner();
      if(!s||!compared||choice===null)return;
      const points=research.complete('B1',{id:s.id,tick:state.tick,sample:s.key,particle:choice});
      render('已记录微观形态'+(points?'　+'+points+' TP':''));
      changed();return;
    }
    if(b.id==='labReturn')return select('B1');
    if(b.id==='labBook')return menu('book');
    if(b.id==='labCancel'){confirming=false;detail();$('labAction').focus();return}
    if(b.id!=='labAction')return;
    const k=selected;
    if(research.has(k))return k==='B1'?slide(samples()[0]):menu();
    if(!confirming){confirming=true;detail();$('labCancel').focus();return}
    busy=true;b.disabled=true;
    let ok;
    try{ok=await research.install(k,()=>open&&confirming&&selected===k)}
    finally{busy=false;confirming=false}
    if(!open)return;
    render(ok?name(k)+'已安装　·　−'+cost(k)+' TP':'研究状态已更新');
    changed();$('labAction')?.focus({preventScroll:true});
  };
  $('labExit').onclick=()=>menu();
  return {
    open(){
      if(!skyReady){const c=$('labSky');starfield()(c.getContext('2d'),c.width,c.height,0,0);skyReady=true}
      selected=state.landed?'S1':state.focusId==='pulse'?'P1':samples().length?'B1':'N1';
      open=true;confirming=false;tab='tree';render();
    },
    summary:addResults,
    back(){
      if(confirming){confirming=false;detail();return true}
      if(tab==='scope'){select('B1');return true}
      return false;
    },
    refresh(){if(open){confirming=false;render()}},
    close(){open=false;confirming=false;page.replaceChildren()},
  };
}
