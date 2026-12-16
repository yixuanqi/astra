import {systemAt} from './catalog.mjs';
import {fieldSites} from './field-research.mjs';
import {citedSlides,references} from './ice-art.mjs';
import {originDepths,originRange,originProfile,originMin,originMax} from './origin.mjs';
import {comparison,locator,lens,sketch} from './origin-art.mjs';

const $=id=>document.getElementById(id);
const site=fieldSites.find(s=>s.key==='drift:4');
const pressed=b=>' aria-pressed="'+!!b+'"';
const disabled=b=>b?' disabled':'';
const label=d=>d===0?'表面':d+' m';
const prediction=choice=>choice==='band'?'随暗带输入':'同深独立形成';
const goto=(tab,title)=>`<button class="orNext" data-origin-go="${tab}">${title}　→</button>`;

function sourcePanel(ice,micro,reason){
  const slides=citedSlides(ice,micro),hasRefs=ice.solved||slides.length;
  const missing=[!micro.water&&'同份水样的两颗环形微粒',!micro.sand&&'中层细砂的环状压印',!micro.control&&'封装气泡'].filter(Boolean);
  const hint=!ice.solved?'在冰下世界，找出中心孔里点群集中的一层。':
    missing.length?'显微参照还缺'+missing.join('、')+'。仍可先取旁孔。':
    !ice.linked?'参照已备齐。回「冰下世界」提出可以检验的沉积假说。':
    '水样与冰芯有内圈和两组亮点，细砂只留残弧和小坑。气泡虽圆，内缘却很平滑。';
  return `<div class="orCard">
    <div class="orOver">${hasRefs?'暗场　/　已留存的参照':'层位对照　/　示意图'}</div>
    ${hasRefs?`<div class="orRefs">${references(ice,slides)}</div>`:
      sketch()}
    <p>${hint}</p>
    <div class="orTools"><button data-or-source="ice">冰下世界 ↗</button>
      ${micro.sand?'':'<button data-or-source="strata">时间的痕迹 ↗</button>'}
      <button data-or-source="micro"${disabled(reason)}>生命微光 ↗</button></div>
    ${reason?`<small>${reason}，再进入显微仪</small>`:''}
  </div>`;
}
function planPanel(file,ice,micro,reason){
  const {plan,bore}=file;
  const hypotheses=[
    ['band','随暗带输入','如果点群与暗色颗粒一起沉降，就该跟着暗带改变深度。'],
    ['depth','同深独立形成','如果是相同埋深的环境使它们分别形成，点群就该停在原深度。']
  ];
  return `<div class="orGrid">
    <section><div class="orOver">${bore?'封存前的预测':plan?'已预测 · 取芯前可改选':'选择一个可检验的预测'}</div>
    <h3>换个位置，痕迹还会在原来的深度吗？</h3>
    <p>${ice.solved?`中心孔 ${ice.marked} m 处的亮点三颗挨着，另两颗隔开。若附近的沉积层倾斜，两种解释就会给出不同的预测。`:
      '不同地方的微小结构可能有共同来源，也可能各自形成。先查看旧样本，找出可以追踪的特征。'}</p>
    <div class="orIdeas">${hypotheses.map(([id,name,detail])=>`<button data-origin-plan="${id}"${pressed(plan?.choice===id)}${disabled(!ice.solved||bore)}>
      <b>${name}</b><span>${detail}</span></button>`).join('')}</div>
    ${plan?goto(bore?'scope':'field',bore?'查看旁孔':'查看取芯位置'):''}
    </section>${sourcePanel(ice,micro,reason)}</div>`;
}

function fieldPanel(file,known,car,state,at){
  const {plan,bore}=file;
  const range=originRange(car),local=range!==null,pointing=car?.destination?.key===site.key;
  const route=!car&&(!state.landed||state.landed==='drift')&&systemAt(state.position).id==='home';
  const hint=!known?'先在本地星系扫描 ASTR-009 或尝试着陆。':
    !plan?'先核验中心孔的异常层，再回到起源假说记下预测。':
    !local?car?'先收车，返回层冰台。':state.landed==='drift'?'在层冰台附近放车。离中心太远时，可先用机动面板转场。':
      route?'选择层冰台着陆，按 E 放车。':'返回本地星系，前往层冰台。':
    car.phase!=='drive'?'等探测车出舱并停稳。':
    at?'位置合适，探测车已停稳。三个层位将来自同一个旁孔。':
    range<originMin?'离中心太近。沿远离中心的方向轻推，进入绿环就按住制动。':
    range>originMax?'沿指引靠近中心，进入绿环即制动。不要开到中心。':
    '已在绿环内。松开转向，按住制动（X），停稳后再打开日志。';
  const where=local?`距中心 ${range.toFixed(3)} u`:'等待探测车';
  return `<div class="orGrid"><section class="orCard">
    ${bore?comparison({views:plan.basis},file,'surface'):locator(car,site.normal,range,originMin,originMax)}
    <div class="orLegend">${bore?'金线 · 暗带纹层　　虚线 · 相同埋深':'十字 · 中心孔　　绿环 · 取芯区　　▲ 车头朝上'}</div>
    </section><section>
    <div class="orOver">${known?'层冰台':'ASTR-009'}　/　${bore?'旁孔已封存':'选取旁孔'}</div>
    <h3 id="originRange">${bore?`孔距 ${originRange(bore).toFixed(3)} u`:where}</h3>
    ${bore?`<p>两孔里都能辨出「窄、宽、窄」的三道暗纹。中心孔在 ${bore.reference} m，旁孔在 ${bore.band} m。纹层可以比对，点群还要逐层看。</p>
      <p>你预测的是「${prediction(plan.choice)}」。${car?'请先收回探测车，再进 B1。':'对照暗带、原深度与表面。'}</p>
      ${goto('scope','显微复查')}`:
      `<p>取芯区距中心孔 <strong>${originMin}～${originMax} u</strong>。关闭日志后驾驶，在车上查看距离。</p>
        <p>${hint}</p>`}
    <div class="orTools">
      <button id="originTake" class="orPrimary"${disabled(!plan||bore||!at)}>${bore?'已封存':'取旁孔冰芯'}</button>
      ${!bore&&route?`<button id="originRoute">${known?'预览落点':'查看航路'} ↗</button>`:''}
      ${!bore&&local&&car.phase==='drive'?`<button id="originBeacon"${pressed(pointing)}>${pointing?'取消指向':'指向中心孔'}</button>`:''}
      ${!bore&&car?'<button id="originDrive">返回驾驶</button>':''}
    </div>
    ${!plan?goto('plan','查看预测'):''}</section></div>`;
}

function scopePanel(file,reason,depth,dark,seen){
  const {bore,views}=file;
  if(!bore)return `<div class="orPrompt"><h3>等待旁孔冰芯</h3><p>中心孔的旧图不能代替新样本。先记下预测，到实地取芯。</p>${goto(file.plan?'field':'plan',file.plan?'查看取芯位置':'起源假说')}</div>`;
  const record=views.find(v=>v.depth===depth);
  const visible=record||(!reason&&originProfile(depth));
  const tip=!visible?reason+'。已归档的图像仍可回看。':
    !dark?`视野中有 ${visible.rings} 个圆环。暗场下，环里还看得见什么？`:
    visible.groups?`${visible.groups} 个环里出现细边和两组亮点，三颗密排，两颗分开。`:'轮廓仍在，环内没有成组亮点。';
  const next=originDepths.find(d=>!views.some(v=>v.depth===d));
  return `<div class="orGrid"><div class="orCard orSlide">
    <div class="orOver">B1　/　旁孔 · ${label(depth)}</div>
    ${lens(visible,dark,depth)}
    <div class="orTools">${['light','dark'].map((key,i)=>`<button data-origin-mode="${key}"${pressed(dark===!!i)}${disabled(!visible)}>${i?'暗场':'明场'}${seen.has(key)?' ✓':''}</button>`).join('')}</div>
    </div><section><div class="orOver">分层复查　/　${views.length} 张双场记录</div>
    <h3>哪一层保留了两组亮点？</h3>
    <div class="orLayers">${originDepths.map(d=>{
      const v=views.find(v=>v.depth===d);
      return `<button data-origin-depth="${d}"${pressed(depth===d)}><b>${label(d)}</b>
        <span>${d===0?'表面对照':d===bore.band?'暗带层':'同深对照'}</span>
        <small>${v?`${v.groups} 个点群环`:'未复查'}</small></button>`;
    }).join('')}</div>
    <p>${tip}</p>
    <div class="orTools"><button id="originInspect" class="orPrimary"${disabled(record||reason||seen.size!==2)}>${record?'已归档':'记录双场'}</button>
      ${file.ready?goto('compare','比对两孔'):record?`<button data-or-next="${next}">查看${label(next)} →</button>`:''}
    </div>
    <small>表面用于检查沾染。逐层切换明暗场，取芯前的预测不会改变图像。</small>
    </section></div>`;
}

function comparePanel(file,ice,micro,align,choice,reason){
  const {plan,bore,views,solved}=file;
  const statements=[['depth','原深度形成的预测成立'],['kin','几处痕迹已证实生命同源'],
    ['band','更支持同批沉积输入'],['inconclusive','两种预测无法区分']];
  const evidence=bore?`<div class="orCard">
    <div class="orTools orAlign">${['surface','band'].map((k,i)=>`<button data-origin-align="${k}"${pressed(k===align)}>${i?'对齐暗带':'对齐冰面'}</button>`).join('')}</div>
    ${comparison(ice,file,align)}
    <div class="orLegend">${align==='band'?`旁孔向下平移 ${bore.reference-bore.band} m · 层位数字仍为原埋深`:'金线 · 暗带纹层　　虚线 · 相同埋深'}</div>
    <details><summary>取样与显微记录</summary>
      <p>孔距 ${originRange(bore).toFixed(3)} u · 旁孔取样步 ${bore.tick}<br>停车法线 ${bore.normal.map(n=>n.toFixed(4)).join(' / ')}</p>
      ${[['中心孔',ice.views],['旁孔',views]].map(([name,list])=>`<p>${name} · 显微步<br>${list.map(v=>label(v.depth)+' / '+v.tick).join('　')||'暂无'}</p>`).join('')}
      <small>模拟步只标识记录，不能比较沉积年代。</small>
    </details>
    </div>`:sourcePanel(ice,micro,reason);
  const peak=views.find(v=>v.groups);
  return `<div class="orGrid orFind">${evidence}
    <section><div class="orOver">${plan?'取芯前预测　/　'+prediction(plan.choice):'对照与反例'}</div>
      <h3>哪个解释经得住复查？</h3>
      <p>${!bore?'需要一处独立孔位，比较点群与沉积纹层。':!file.ready?'未复查的切片没有读数，不能算作没有点群。':
        '分别对齐冰面与暗带，观察两孔的点群何时落在同一条线上。'}</p>
      ${!file.ready?goto(bore?'scope':plan?'field':'plan',bore?'继续复查':plan?'旁孔取芯':'起源假说'):''}
      ${file.ready&&!ice.linked?'<button data-origin-go="plan">查看缺少的跨星参照 →</button>':''}
      <div class="orAnswers">${statements.map(([id,text])=>`<button data-origin-choice="${id}"${pressed(choice===id)}>${text}</button>`).join('')}</div>
      <button class="orPrimary" id="originVerify"${disabled(!choice)}>核验判断</button>
      ${solved?`<div id="originConclusion"><b>两处冰孔，一条暗带</b>
        <p>${plan.choice==='depth'?'原先的同深预测遇到了反例。':'两孔的结果符合你对暗带的预测。'}中心孔 ${bore.reference} m、旁孔 ${peak.depth} m 都有点群，旁孔 ${bore.reference} m 和表面却没有。相似结构更像是随这层沉积一起到达。</p>
        <p>沉积在同一层，仍不足以证明同源。还需排查取样污染和非生物成因，也不能排除独立演化。水样、细砂和冰芯之间的迁徙方向仍然未知。</p></div>`:''}
    </section></div>`;
}

export function createOriginDesk({research,discovery,state,rover,menu,enterLab,researchBlock}){
  const desk=$('originDesk'),page=$('originPage'),book=research.origin;
  let tab,depth,dark,seen,align,choice,signature,opener;
  function summary(){
    const f=book.file;
    return f.solved?'重看两孔比对':f.ready?'比对暗带与深度':f.bore?'旁孔双场 '+f.views.length+'/3':
      f.plan?'回访取芯':research.ice.file.solved?'预测旁孔层位':'微小结构从何而来？';
  }
  function resetScope(d){
    depth=d;dark=false;seen=new Set();
  }
  function select(next){
    tab=next;
    page.scrollTop=0;
    if(tab==='scope'){
      const views=book.file.views;
      resetScope(originDepths.find(d=>!views.some(v=>v.depth===d))??0);
    }
  }
  function render(message='',focus=''){
    const f=book.file,ice=research.ice.file,micro=research.micro.file,car=rover.state;
    const info=discovery.info('drift'),known=info.scanned||info.landed||state.landed==='drift'||ice.solved;
    const reason=researchBlock();
    signature=JSON.stringify([f,ice,micro]);
    Object.assign(desk.dataset,{solved:f.solved,tab});
    $('originSource').textContent=f.solved?'两孔比对 · 已核验':f.bore?'旁孔显微 · '+f.views.length+'/3':
      f.plan?'已预测 · 待取芯':'沉积与起源';
    $('originKeep').textContent=research.persistent?'':'仅本次会话';
    for(const b of desk.querySelectorAll('[data-origin-tab]'))b.setAttribute('aria-pressed',String(b.dataset.originTab===tab));
    if(tab==='scope'&&f.bore&&(!reason||f.views.some(v=>v.depth===depth)))seen.add(dark?'dark':'light');
    const scroll=page.scrollTop;
    const expanded=page.querySelector('details')?.open;
    if(tab==='plan')page.innerHTML=planPanel(f,ice,micro,reason);
    if(tab==='field')page.innerHTML=fieldPanel(f,known,car,state,book.at(car));
    if(tab==='scope')page.innerHTML=scopePanel(f,reason,depth,dark,seen);
    if(tab==='compare')page.innerHTML=comparePanel(f,ice,micro,align,choice,reason);
    $('originStatus').textContent=message||({
      plan:f.bore?'取样前的预测已保留。最终判断可以和它不同。':'预测不消耗科研点，封存旁孔前可以改选。',
      field:f.bore?'可以离开此处，随时回看。':'日志打开时驾驶暂停。',
      scope:f.bore&&reason?reason+'，再使用 B1。':'明场看轮廓，暗场看内部。',
      compare:f.solved?'已核验 · 仍需新的证据追查来源。':'切换对齐方式只改变观察角度。'
    })[tab];
    if(expanded&&page.querySelector('details'))page.querySelector('details').open=true;
    page.scrollTop=scroll;
    if(focus)page.querySelector(focus)?.focus({preventScroll:true});
  }
  function open(button){
    if(desk.open)return;
    opener=button.id;
    const f=book.file;
    align='surface';choice=f.solved?'band':'';
    resetScope(0);
    select(f.ready?'compare':f.bore?'scope':f.plan?'field':'plan');
    render();
    desk.showModal();
    page.scrollTop=0;
  }
  function close(){
    if(!desk.open)return;
    desk.close();
    page.replaceChildren();
    for(const el of document.querySelectorAll('#openOrigin span,#logOrigin span'))el.textContent=summary();
    $(opener)?.focus({preventScroll:true});
  }
  function refresh(){
    if(!desk.open)return;
    if(signature===JSON.stringify([book.file,research.ice.file,research.micro.file]))return;
    choice='';align='surface';resetScope(0);
    render('来源记录已更新，请按现有证据重新核对。');
  }
  // Keep a scrolled result readable when turning a phone. The game remains
  // paused and the same prediction, fields and reference frame stay selected.
  window.addEventListener('resize',()=>{
    if(!desk.open)return;
    const note=$('originConclusion');
    if(note&&note.getBoundingClientRect().top<page.getBoundingClientRect().bottom)
      note.scrollIntoView({block:'nearest'});
  });
  $('logOrigin').onclick=e=>open(e.currentTarget);
  $('iceDesk').addEventListener('click',e=>{
    if(e.target.id==='iceOriginNext')open(e.target);
  });
  $('originClose').onclick=close;
  desk.oncancel=e=>{e.preventDefault();close()};
  desk.onclick=e=>{
    const b=e.target.closest('button');
    if(!desk.open||!b||b.disabled)return;
    const {originTab,originGo,originPlan,originDepth,originMode,originAlign,originChoice,orSource}=b.dataset;
    if(orSource==='ice'||orSource==='strata')return menu('book',orSource);
    if(orSource==='micro'&&!researchBlock())return enterLab('micro');
    if(originTab||originGo){select(originTab||originGo);return render()}
    const car=rover.state;
    if(b.id==='originDrive')return menu();
    if(b.id==='originRoute'){
      const info=discovery.info('drift');
      return menu('planner',{id:'drift',site:info.scanned||info.landed||state.landed==='drift'?site.key:null});
    }
    if(b.id==='originBeacon'&&car?.id==='drift'&&car.phase==='drive'){
      car.destination=car.destination?.key===site.key?null:site;
      return render(car.destination?'车头指引已指向中心孔。到达绿环即可停车。':'已取消指向。','#originBeacon');
    }
    if(originDepth!==undefined||b.dataset.orNext!==undefined){
      resetScope(Number(originDepth??b.dataset.orNext));
      return render('',`[data-origin-depth="${depth}"]`);
    }
    if(originMode){
      dark=originMode==='dark';
      return render('',`[data-origin-mode="${originMode}"]`);
    }
    if(originAlign){
      align=originAlign;
      return render('',`[data-origin-align="${align}"]`);
    }
    if(originChoice){
      choice=originChoice;
      return render('',`[data-origin-choice="${choice}"]`);
    }
    const result=originPlan?book.predict(originPlan):
      b.id==='originTake'?book.take(car):
      b.id==='originInspect'&&!researchBlock()?book.inspect(depth,state.tick,[...seen]):
      b.id==='originVerify'?book.verify(choice):null;
    if(!result)return;
    if(originPlan)choice='';
    render(result.message,originPlan?`[data-origin-plan="${originPlan}"]`:'#'+b.id);
    if(b.id==='originInspect'&&result.ok)page.scrollTop=0;
    if(b.id==='originVerify'&&result.ok)$('originConclusion')?.scrollIntoView({block:'nearest'});
  };
  return {open,close,refresh,summary};
}
