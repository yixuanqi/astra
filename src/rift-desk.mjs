import {systemAt} from './catalog.mjs';
import {createRiftPlan,readRift,riftRocks,riftPaths,riftLocal,riftEntry,riftExit} from './rift.mjs';
import {measureRift,riftProfiles,riftSight,riftStations} from './rift-study.mjs';

const $=id=>document.getElementById(id);
const names={entry:'入口',wide:'左壁',narrow:'悬岩',exit:'对岸'};
const colors={wide:'#ffc576',narrow:'#74ede5'};
const paths=Object.fromEntries(Object.entries(riftPaths).map(([key,path])=>[key,path.map(riftLocal)]));
const rocks=riftRocks.map(rock=>({
  id:rock.id,vertices:rock.vertices.map(riftLocal),faces:rock.faces
}));

// Intersect the actual edges with a slicing plane. Sorting by angle only
// works because these are the *convex* collision hulls. Coordinates in
// the returned section are longitudinal distance and transverse offset.
function section(rock,distance,axis){
  const vertices=rock.vertices,d=vertices.map(distance),points=[];
  for(const face of rock.faces)for(let j=0;j<face.length;j++){
    const a=face[j],b=face[(j+1)%face.length];
    if(d[a]<0||d[b]>=0)continue;
    const t=d[a]/(d[a]-d[b]);
    const mix=k=>vertices[a][k]+t*(vertices[b][k]-vertices[a][k]);
    points.push([mix(2),mix(axis)]);
  }
  if(points.length<3)return [];
  const cx=points.reduce((s,p)=>s+p[0],0)/points.length;
  const cy=points.reduce((s,p)=>s+p[1],0)/points.length;
  const angle=p=>Math.atan2(p[1]-cy,p[0]-cx);
  return points.sort((a,b)=>angle(a)-angle(b));
}

function clip(poly,x,sign){
  const cut=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length];
    const inside=(a[0]-x)*sign>=0;
    if(inside)cut.push(a);
    if(inside!==((b[0]-x)*sign>=0))cut.push([x,a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0])]);
  }
  return cut;
}

const px=z=>64+z*11,py=x=>192+x*11,height=y=>81-y*9;
const point=(x,y)=>x.toFixed(2)+','+y.toFixed(2);
const above=([x,,z])=>point(px(z),py(x));
const dot=(position,r,stroke,fill='#06182a')=>
  `<circle cx="${px(position[2])}" cy="${py(position[0])}" r="${r}" stroke="${stroke}" fill="${fill}" stroke-width="2"/>`;

function sideView(route){
  const path=paths[route];
  let walls='';
  for(let i=1;i<path.length;i++){
    const [x,,z]=path[i-1],[x1,,z1]=path[i];
    for(const rock of rocks){
      // A vertical curtain folded at every bend of the selected line.
      const cut=section(rock,p=>p[0]-x-(x1-x)*(p[2]-z)/(z1-z),1);
      const shape=clip(clip(cut,z,1),z1,-1);
      if(shape.length>=3)walls+='M'+shape.map(([d,y])=>point(px(d),height(y))).join('L')+'Z';
    }
  }
  return `<svg viewBox="0 0 634 162" role="img" aria-label="沿参考线纵切，高度向上">
    <rect width="634" height="162" fill="url(#riftGrid)"/>
    <path d="M64 81H570" stroke="#91bcdd" stroke-dasharray="3 6"/>
    <path d="${walls}" fill="url(#riftOre)" stroke="#63839f"/>
    <polyline points="${path.map(([,y,z])=>point(px(z),height(y))).join(' ')}" stroke="${colors[route]}" stroke-width="3"/>
    <g fill="#b4cde2"><text x="9" y="35">+6</text><text x="13" y="87">0</text><text x="9" y="143">−6</text>
    <text x="582" y="88">u</text></g></svg>`;
}

function chart(route,level,sample){
  const top=rocks.map(rock=>{
    const poly=section(rock,p=>p[1]-level,0);
    if(!poly.length)return '';
    const points=poly.map(([z,x])=>point(px(z),py(x))).join(' ');
    return `<polygon points="${points}" fill="url(#riftOre)" stroke="#6786a7"/>
      <polygon points="${points}" fill="url(#riftHatch)" stroke="#8fb5d643" stroke-width="6"/>`;
  }).join('');
  const pos=sample?.position??riftEntry;
  const rays=[riftEntry,riftExit].map(target=>{
    const {hit}=riftSight(pos,target);
    const end=riftLocal(hit?.position??target),color=hit?'#ff907f':'#d5f7ff';
    const [x,,z]=end;
    return `<path d="M${above(riftLocal(pos))}L${above(end)}" stroke="${color}" stroke-width="2.5" stroke-dasharray="5 5"/>
      ${hit?`<path transform="translate(${px(z)} ${py(x)})" d="M-6 -6L6 6M-6 6L6 -6" stroke="${color}" stroke-width="3"/>`:''}`;
  }).join('');
  const traces=Object.entries(paths).map(([key,path])=>{
    const active=key===route,tint=colors[key],label=key==='wide'?'宽道':'窄道';
    return `<g opacity="${active?1:.62}">
      <polyline points="${path.map(above).join(' ')}" stroke="#041023" stroke-width="6"/>
      <polyline points="${path.map(above).join(' ')}" stroke="${tint}" stroke-width="${active?3:2}" stroke-dasharray="${active?'none':'7 6'}"/>
      ${dot(riftLocal(riftStations[key]),6,tint)}
      <text x="317" y="${key==='wide'?83:295}" text-anchor="middle" fill="${tint}">${label}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 634 384" role="img" aria-label="俯视裂隙。左侧入口，右侧对岸，直线被中央岩脊阻挡。">
    <defs>
      <pattern id="riftGrid" width="55" height="55" patternUnits="userSpaceOnUse" x="9" y="27">
        <path d="M55 0H0V55" stroke="#4979a850"/><path d="M0 3V0H3" stroke="#89b7c4"/>
      </pattern>
      <pattern id="riftHatch" width="8" height="8" patternUnits="userSpaceOnUse">
        <path d="M0 8L8 0" stroke="#91bad420"/>
      </pattern>
      <linearGradient id="riftOre" x2=".24" y2="1"><stop stop-color="#425977"/><stop offset="1" stop-color="#172c46"/></linearGradient>
    </defs>
    <rect width="634" height="384" fill="url(#riftGrid)"/>${top}${traces}${rays}
    ${dot(riftLocal(riftEntry),6,'#cef2ff')}${dot(riftLocal(riftExit),6,'#cef2ff')}
    ${sample?dot(riftLocal(pos),12,'#fff','none')+dot(riftLocal(pos),3,'#fff','#fff'):''}
    <g fill="#e3f5ff"><text x="5" y="199">入口</text><text x="588" y="199">对岸</text>
    <text x="317" y="199" text-anchor="middle">岩脊</text>
    <path d="M20 359v6h55v-6" stroke="#b7d4e4" stroke-width="2"/><text x="85" y="371">5 u</text></g></svg>`;
}

// Keep the orientation identical to the paused chart, including on return.
const equator=rocks.map(r=>section(r,p=>p[1],0)).filter(a=>a.length);
export function drawRiftDial(canvas,position,plan){
  const ctx=canvas.getContext('2d'),size=canvas.width;
  ctx.setTransform(size/64,0,0,size/64,size/2,size/2);
  ctx.clearRect(-32,-32,64,64);
  ctx.beginPath();ctx.arc(0,0,30,0,Math.PI*2);
  ctx.fillStyle='#061428';ctx.fill();
  ctx.strokeStyle='#94c4e477';ctx.lineWidth=.5;ctx.stroke();
  ctx.fillStyle='#304861';
  for(const shape of equator){
    ctx.beginPath();for(const [z,x] of shape)ctx.lineTo(z-23,x);ctx.fill();
  }
  ctx.strokeStyle=colors[plan.route];ctx.lineWidth=1.3;ctx.beginPath();
  for(const [x,,z] of paths[plan.route])ctx.lineTo(z-23,x);
  ctx.stroke();
  const [x,,z]=riftLocal(position);
  ctx.beginPath();ctx.arc(Math.max(-27,Math.min(27,z-23)),Math.max(-17,Math.min(17,x)),2.1,0,Math.PI*2);
  ctx.fillStyle='#fff';ctx.fill();
  ctx.lineWidth=.7;ctx.strokeStyle='#0c1e38';ctx.stroke();
}

const chips=Object.entries(riftProfiles).map(([key,{length,gap}])=>
  `<button data-rift-route="${key}"><b>${key==='wide'?'左壁宽道':'悬岩窄道'}</b>
  <span>${length.toFixed(1)} u · 余隙 ${gap.toFixed(2)}</span></button>`).join('');
const stops={riftApproach:'entry',riftMid:'mid',riftCross:'exit',riftReturn:'entry',riftHome:'home'};
const modeHints={guided:'按住点火或 G 至停稳，松开滑行。',explore:'选定目的地后自动点火，推进或制动接管。',manual:'菱形只指路。自行调整推力和姿态，X 制动。'};

function explain(data){
  const {rays,sector,both}=data;
  const side=sector==='wide'||sector==='narrow';
  if(both&&side&&rays[sector==='wide'?'narrow':'wide'].hit)
    return '两端都看得见，另一条路却隐在岩脊后。试着从另一侧回望。';
  if(both)return '这里能同时看见两端。连起两段视线，能绕开中央的岩脊。';
  if(!rays.entry.hit||!rays.exit.hit)return '换个角度，试试从侧面同时望见两端。';
  return '两端都在岩影里。沿岩壁移到开阔处，再测一次。';
}

export function createRiftDesk({state,study,navigation,menu}){
  const desk=$('riftDesk');
  let route='wide',view='live',level=0;
  desk.innerHTML=`<header><div><small>本地星系　 /　 星辰碎片</small><h1>断弦裂隙</h1></div>
    <button id="riftPlanner">机动面板</button></header>
    <div class="riftBody">
      <div class="riftSurvey">
        <div class="riftSub"><span>俯视 · 水平切层</span><output id="riftLevel"></output></div>
        <div id="riftChart"></div>
        <div class="riftSlice"><label for="riftSlice">切层高度</label><input id="riftSlice" type="range" min="-8" max="8" value="0" step=".1">
          <button id="riftReset">归零</button></div>
        <div class="riftSub"><span id="riftTrace"></span><span>实线为参考航迹</span></div>
        <div id="riftProfile"></div>
        <p id="riftHint"></p>
      </div>
      <div class="riftControl">
        <div id="riftRoutes" role="group" aria-label="选择参考线">${chips}</div>
        <div id="riftModes"></div><p id="riftHelp"></p>
        <div id="riftActions"><button id="riftApproach">接近入口</button><button id="riftReturn">返回入口</button>
          <button id="riftCross">飞往对岸</button><button id="riftMid">停在弯道</button><button id="riftHome">返回起点</button></div>
        <p id="riftLock" role="status" hidden></p>
        <div class="riftSub"><span id="riftStation"></span><button id="riftObserve">实测视线</button></div>
        <div id="riftReading" aria-live="polite"></div>
        <div id="riftRecords" aria-label="回看实测">
          <button data-rift-record="live">现在</button>
          ${Object.keys(names).map(key=>`<button data-rift-record="${key}">${names[key]}</button>`).join('')}
        </div>
        <p id="riftNote" role="status"></p>
      </div>
    </div>`;
  const layer=$('riftSlice'),plans={};
  function chartAt(sample){
    $('riftLevel').textContent=(level>0?'+':'')+level.toFixed(1)+' u';
    $('riftChart').innerHTML=chart(route,level,sample);
  }
  function sample(){return view==='live'?measureRift(state.position):study.read(view)}
  function updateStudy(){
    const live=measureRift(state.position);
    const saved=view==='live'?null:study.read(view);
    if(!saved)view='live';
    const data=saved??live;
    desk.dataset.view=view;
    const observing=view==='live'&&!!live;
    $('riftObserve').disabled=!observing;
    $('riftObserve').textContent=observing&&study.read(live.sector)?'原区复测':'实测视线';
    $('riftStation').textContent=data?(view==='live'?'船位':'回看')+' · '+names[data.sector]:'入口视线预览';
    const sight=k=>{
      const ray=data.rays[k];
      return names[k]+' '+(ray.hit?'遮挡':ray.passable?'可见':'可见但过窄')+' '+ray.range.toFixed(1)+' u';
    };
    $('riftReading').textContent=data?sight('entry')+'　'+sight('exit')+' · 余隙 '+data.gap.toFixed(2)+' u':
      '入口与对岸相距 46 u，直线在 '+riftSight(riftEntry,riftExit).range.toFixed(1)+' u 处被岩脊挡住。';
    for(const button of $('riftRecords').children){
      const key=button.dataset.riftRecord;
      button.hidden=key!=='live'&&!study.read(key);
      button.setAttribute('aria-pressed',String(view===key));
    }
    $('riftRecords').hidden=!study.count;
    $('riftNote').textContent=(study.persistent?'':'仅本次保留。')+
      (data?explain(data):'进入裂隙，在这里实测。飞行时没有锁定天体，也可点按扫描或按 F 记录视线。')+
      (view!=='live'?' 回看不会移动飞船。':'');
    chartAt(data);
  }
  function help(){
    $('riftHelp').textContent=modeHints[navigation.mode]+' 结束机动按 J。';
  }
  function refresh(){
    $('logRift').querySelector('span').textContent=study.count?'回看 '+study.count+' 处视线':'断弦裂隙';
    if($('panel').dataset.section!=='riftDesk'||(!$('panel').open&&desk.hidden))return;
    desk.dataset.line=route;
    for(const button of $('riftRoutes').children)button.setAttribute('aria-pressed',String(button.dataset.riftRoute===route));
    $('riftTrace').textContent=(route==='wide'?'左壁宽道':'悬岩窄道')+' · 纵剖面';
    $('riftProfile').innerHTML=sideView(route);
    $('riftHint').textContent=(route==='wide'?'沿左壁爬升，越过下方岩台。':'从悬岩下方穿过，再抬头越过岩齿。')+
      '余隙取全程最小值。虚线为另一航路，白线为视线，红叉标出遮挡。';
    $('riftMid').textContent=route==='wide'?'停在左壁':'停在悬岩下';
    const local=systemAt(state.position).id==='home';
    const lock=state.landed||state.sliding?'请先起飞。已放车时，需先收车。':!local?'在星际航线中返回本地星系，再接近裂隙。':'';
    const near=!!measureRift(state.position);
    $('riftApproach').hidden=near;
    $('riftReturn').hidden=!near;
    let blocked=0;
    for(const [id,to] of Object.entries(stops)){
      const button=$(id);
      plans[id]=lock?null:createRiftPlan(state.position,to,route);
      const result=plans[id]&&readRift(state,plans[id]);
      button.disabled=!result||!!result.blocked||result.arrived;
      if(result?.blocked&&!button.hidden)blocked++;
      button.title=result?.blocked?'航路受阻，先制动绕行':result?.arrived?'已抵达':result?'距目标 '+result.remaining.toFixed(1)+' u':lock;
    }
    const message=lock||(blocked?'部分航线受阻。请先制动，绕开岩壁或天体再试。':'');
    $('riftLock').textContent=message;
    $('riftLock').hidden=!message;
    $('riftPlanner').textContent=!local?'星际航线':'机动面板';
    $('riftPlanner').disabled=!!state.landed&&$('hud').classList.contains('roving');
    $('riftPlanner').onclick=()=>menu(local?'planner':'routes');
    help();
    updateStudy();
  }
  function setLevel(y){
    layer.value=String(y);
    level=Number(layer.value);
    chartAt(sample());
  }
  layer.oninput=()=>setLevel(layer.value);
  $('riftReset').onclick=()=>setLevel(0);
  for(const button of $('riftRoutes').children)button.onclick=()=>{
    route=button.dataset.riftRoute;
    refresh();
  };
  for(const button of $('riftRecords').children)button.onclick=()=>{
    view=button.dataset.riftRecord;
    updateStudy();
    const observation=sample();
    setLevel(observation?riftLocal(observation.position)[1]:0);
    $('riftReading').scrollIntoView({block:'nearest'});
  };
  for(const id of Object.keys(stops))$(id).onclick=()=>{
    if(!navigation.flyRift(plans[id]))refresh();
  };
  $('riftObserve').onclick=()=>{
    if(view!=='live'||!study.record(state))return;
    refresh();
    $('riftNote').textContent=(study.persistent?'已记录。':'')+$('riftNote').textContent;
    $('riftNote').scrollIntoView({block:'nearest'});
  };
  $('riftDoor').onclick=$('riftHud').onclick=$('logRift').onclick=()=>menu('riftDesk');
  $('riftModes').addEventListener('click',help);
  refresh();
  return {
    refresh,
    measureInFlight(tell){
      const data=measureRift(state.position);
      if(!data||!study.record(state))return;
      refresh();
      tell(names[data.sector]+' · '+(data.both?'两端可见':
        data.rays.entry.hit&&data.rays.exit.hit?'两端遮挡':data.rays.entry.hit?'入口遮挡':'对岸遮挡')+
        (study.persistent?' · 已记录':' · 仅本次')+' · 3 回看');
    },
    open(){
      view='live';
      $('riftModes').append($('modes'));
      for(const node of desk.querySelectorAll('.riftSurvey,.riftControl,.riftBody'))node.scrollTop=0;
      const data=sample();
      level=data?Math.round(riftLocal(data.position)[1]*10)/10:0;
      layer.value=String(level);
      refresh();
    }
  };
}
