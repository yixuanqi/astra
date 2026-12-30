import {flightConfig} from './tuning.mjs';
import {readRift,riftClearance,riftSkin} from './rift.mjs';
import {drawRiftDial} from './rift-desk.mjs';
import {flybyFailureText} from './flyby.mjs';
import {createFlybyPlanner} from './flyby-planner.mjs';
import * as T from 'three';
import {transitPlan,readTransit,transitLimits} from './transit.mjs';
import {capability,systemAt,localTargets,satellites} from './catalog.mjs';
import {reliefHeight} from './relief.mjs';
import {allFieldSites as fieldSites,siteForecast} from './field-research.mjs';
import {elevationAt} from './recovery.mjs';
import {createOrbitComputer, createTracking, orbitLimits} from './orbit.mjs';
import {cruisePlan,cruiseRecorder,readCruise,longLeg} from './cruise.mjs';

// Predict only the final short coast. At altitude, low speed alone cannot promise a soft landing.
export function approachPrompt(state,b,o,sim) {
  if (state.sliding || o.type!=='impact' || o.radial>=-.1 ||
      o.brakingDistance-.9*o.radial+3<=o.clearance) return '';
  const speed=Math.hypot(...state.velocity.map((v,i)=>v-(b.velocity?.[i]??0)));
  const slow=capability(b).surface && speed<flightConfig.touchdownSpeed;
  if (!slow || state.warning) return '　·　建议制动';
  const hit=o.clearance<.75 ? sim.forecastContact({},1.5) : null;
  if (hit && hit.kind!=='land') return '　·　建议制动';
  return hit?.id===b.id ? '　·　预计平稳着陆' : '';
}

const touchUI=()=>document.documentElement.classList.contains('touchUI');
const $ = id => document.getElementById(id);
function write(id,value) {
  const el = $(id);
  if (el.textContent !== value) el.textContent = value;
}
const modes = {
  explore:['智能','选择机动后自动点火。随时用推进、平移或制动接管。自由飞行时会辅助接近减速。'],
  guided:['引导','按住「点火」或 G 执行机动，松开就滑行。自由驾驶时，推进会逐渐修正侧滑。'],
  manual:['手动','机动只显示轨迹与参考数据。自己调整姿态和推力，用 Z 逆推，S 轻减速，X 急停。'],
};
const types = {flyby:'飞掠',impact:'预计触及地表',orbit:'环绕',landed:'已着陆'};
const fixed = n => Number.isFinite(n) ? (Math.abs(n)<.005?0:n).toFixed(Math.abs(n)<10 ? 2 : 1) : '∞';
const signed = n => (n>.005?'+':'')+fixed(n);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const tau = Math.PI*2;
const clamp = (n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const altitudeText = n => n < 0 ? '越界' : fixed(n);

// Draw the instantaneous two-body conic in its own plane. The central
// disc clips the curve on impact. The 3D coast line uses full gravity.
function plot(canvas,body,s,o) {
  const ctx = canvas.getContext('2d'), half = canvas.width/2;
  ctx.setTransform(half/100,0,0,half/100,half,half);
  ctx.clearRect(-100,-100,200,200);
  const r = body.radius+o.datum, target = body.radius+o.height;
  const scale = 84/Math.max(r,target*1.26);
  const arc = (radius,color,width=1) => {
    ctx.beginPath();ctx.arc(0,0,radius,0,tau);
    ctx.strokeStyle = color;ctx.lineWidth = width;ctx.stroke();
  };
  const n = o.up, t = o.tangent;
  let a = Math.atan2(t[0],n[0]);
  if (Math.abs(t[0])+Math.abs(n[0])<.01) a = Math.atan2(t[2],n[2]);
  const at = -a, dir = dot(s.velocity,t)<0 ? -1 : 1;
  ctx.save();
  arc(94,'#b5e5ff46');arc(71,'#73aec029');arc(47,'#73aec029');
  ctx.strokeStyle = '#9ed4ef61';
  ctx.beginPath();
  for (let j=0;j<36;j++) {
    const x=Math.sin(tau*j/36), y=Math.cos(tau*j/36);
    const inner = j%3===0 ? 87 : 91;
    ctx.moveTo(inner*x,inner*y);ctx.lineTo(94*x,94*y);
  }
  ctx.stroke();
  ctx.beginPath();ctx.arc(0,0,94,0,tau);ctx.clip();
  const disk = body.radius*scale;
  ctx.setLineDash([4,4]);
  arc(target*scale,'#83ecffce',1.7);
  ctx.setLineDash([]);
  const tint = body.color;
  const grad = ctx.createRadialGradient(-disk*.62,-disk*.46,0,0,0,disk*1.08);
  grad.addColorStop(0,tint);grad.addColorStop(.65,tint+'85');grad.addColorStop(1,'#0c1e33');
  arc(disk,tint+'b0',1);ctx.fillStyle = grad;ctx.fill();
  const p = r*r*o.tangential**2/body.mu;
  const ec = p/r-1, es = r*o.tangential*o.radial/body.mu;
  ctx.beginPath();ctx.moveTo(r*scale*Math.cos(at),r*scale*Math.sin(at));
  if (o.type!=='landed') {
    if (p<.001) {
      const end = o.radial>0 ? 110 : disk;
      ctx.lineTo(end*Math.cos(at),end*Math.sin(at));
    } else {
      for (let i=1;i<=320;i++) {
        const angle = tau*i/320;
        const denom = 1+ec*Math.cos(angle)-es*Math.sin(angle);
        if (denom<=0) break;
        const d = scale*p/denom, theta = at+dir*angle;
        ctx.lineTo(Math.max(d,disk)*Math.cos(theta),Math.max(d,disk)*Math.sin(theta));
        if (d<disk || (d>100 && o.type==='flyby')) break;
      }
    }
  }
  ctx.strokeStyle='#ffcb76';ctx.lineWidth=2;ctx.stroke();
  ctx.rotate(at);ctx.translate(r*scale,0);
  ctx.beginPath();ctx.arc(0,0,5,0,tau);ctx.fillStyle='#f9fcff';ctx.fill();
  ctx.lineWidth=2;ctx.strokeStyle='#0b1d31';ctx.stroke();
  ctx.restore();
}

// Ring fill is progress towards the stand-off point. The gold notch starts
// the predicted braking segment, recalculated from the current speed.
function cruiseDial(o,total,transit){
  const canvas=$('dial'),ctx=canvas.getContext('2d');
  const progress=clamp(1-o.remaining/total,0,1);
  const start=-Math.PI*.5;
  ctx.setTransform(canvas.width/200,0,0,canvas.height/200,0,0);
  ctx.clearRect(0,0,200,200);
  ctx.beginPath();ctx.arc(100,100,79,0,tau);ctx.strokeStyle='#77cee43d';ctx.lineWidth=12;ctx.stroke();
  ctx.beginPath();ctx.arc(100,100,79,start,start+tau*progress);
  ctx.strokeStyle=o.blocked?'#ff846e':'#72ece2';ctx.stroke();
  const tick=start+tau*clamp(1-o.brake/total,0,1);
  ctx.beginPath();ctx.moveTo(100+66*Math.cos(tick),100+66*Math.sin(tick));
  ctx.lineTo(100+91*Math.cos(tick),100+91*Math.sin(tick));
  ctx.strokeStyle='#ffca80';ctx.lineWidth=5;ctx.stroke();
  ctx.font='600 38px system-ui';ctx.textAlign='center';
  ctx.fillStyle='#e4faff';ctx.fillText(Math.round(progress*100)+'%',100,106);
  ctx.font='20px system-ui';ctx.fillStyle='#ffca80';ctx.fillText(transit?'航线':'N3',100,134);
}

export function createNavigation(bodies,state,ui,menu,discovery,sim,research,flightLab) {
  const planets = bodies.filter(b=>capability(b).orbit);
  const find = id=>planets.find(b=>b.id===id);
  const computer = createOrbitComputer(bodies);
  const riftReading={},steering={};
  const obstacle=id=>id==='rift'?'断弦裂隙':discovery.name(id);
  const dial = {}, draftReading = {}, flyby = {};
  const draft = {id:planets[0].id,kind:'orbit',height:orbitLimits.height,direction:1};
  const approach = {kind:'orbit',height:orbitLimits.height,direction:1};
  const followHorizon = createTracking(bodies);
  let safeBody = null;
  const coords = new Float32Array(129*3);
  const positions = new Float64Array(coords.length);
  const path = new T.BufferGeometry();
  path.setAttribute('position',new T.BufferAttribute(coords,3).setUsage(T.DynamicDrawUsage));
  const ring = new T.Line(path,new T.LineBasicMaterial({color:0x86edff,transparent:true,opacity:.55,depthWrite:false}));
  ring.frustumCulled = false;
  ring.visible = false;
  let mode = 'guided', plan = null, body = null, track = false, lastTick = -Infinity, folded = false;
  try {
    const value = localStorage.getItem('astra:pilot:1');
    if (Object.hasOwn(modes,value)) mode = value;
  } catch { /* Settings are optional. */ }
  let liveArc=null;
  const comparison=createFlybyPlanner(sim,find('rings'),arc=>start('flyby',arc.maneuver));
  const hud = $('hud').dataset;
  const cruiseBox=document.createElement('div');
  cruiseBox.id='cruiseBox';cruiseBox.hidden=true;
  cruiseBox.innerHTML='<label for="cruiseTarget">N3 深空巡航</label><select id="cruiseTarget"></select>'+
    '<button id="cruiseStart"></button><small id="cruiseSummary"></small>';
  $('destinations').after(cruiseBox);
  const destination=$('cruiseTarget'),ignite=$('cruiseStart'),cruiseReading={},aim=[];
  const dialLabels=$('orbitData').querySelectorAll('.readings span');
  let targets=[],leg=null,award=0;
  const stopAt=b=>satellites.find(m=>m.system===b.id);
  const nearby=b=>(b.system??'home')===systemAt(state.position).id&&(!b.system||research.sky.known(b.id));
  function targetName(t){
    if((t.generated||t.satellite||t.system==='gloam')&&research.sky.known(t.id))return t.name;
    return bodies.includes(t)?discovery.name(t.id):t.name;
  }
  function overview(){
    if(cruiseBox.hidden)return;
    const target=targets.find(t=>t.id===destination.value);
    const route=cruisePlan(state,target);
    ignite.disabled=!route;
    if(!route)return;
    const o=readCruise(bodies,state,route);
    ignite.disabled=o.arrived;
    write('cruiseStart',o.arrived?'已抵达':mode==='manual'?'查看航线':mode==='explore'?'自动巡航':'准备巡航');
    const approach=target.radius?'距地表约 14 u':'停在目标附近';
    const hint=mode==='guided'?'按住点火':mode==='explore'?'自动点火':'仅供参考';
    write('cruiseSummary',o.blocked?obstacle(o.blocked)+' 遮挡航线，请制动绕行':
      fixed(o.remaining)+' u · '+approach+' · '+hint+'，可随时结束机动');
  }
  function listTargets(){
    cruiseBox.hidden=!research.has('N3')||!!state.landed||!!state.sliding;
    if(cruiseBox.hidden)return;
    const deep=research.deep;
    targets=[...deep.destinations,...bodies.filter(nearby)];
    destination.replaceChildren(...targets.map(t=>new Option(targetName(t),t.id)));
    destination.value=deep.target||ui.pin||plan?.id||draft.id;
    if(!destination.value)destination.selectedIndex=0;
  }
  function refreshEcho(){
    if(!research.deep.fix&&plan?.kind==='cruise'&&plan.id==='signal'){
      stop(false);
      ui.tell('测向依据已变化，回声源巡航已结束');
    }
    if(!$('panel').open||$('panel').dataset.section!=='planner')return;
    if(!cruiseBox.hidden&&research.has('N3')&&
      targets.some(t=>t.id==='signal')===!!research.deep.fix)return;
    const previous=destination.value;
    listTargets();
    if(cruiseBox.hidden)return;
    // Losing the selected source must not silently substitute a different body.
    destination.value=previous;
    if(destination.value)overview();
    else{
      destination.selectedIndex=-1;
      ignite.disabled=true;
      write('cruiseSummary','测向依据已变化，请重新选择巡航目标。');
    }
  }
  destination.onchange=overview;
  ignite.onclick=()=>{
    if(!research.has('N3')||ignite.disabled)return;
    const route=cruisePlan(state,targets.find(t=>t.id===destination.value));
    if(!route)return;
    if(!research.deep.select(bodies.includes(route.target)?'':route.id)||!research.has('N3')){
      if(ui.pin==='signal')ui.select(null);
      refreshEcho();return;
    }
    start('cruise',route);
  };
  $('planHelp').setAttribute('aria-live','polite');
  const warning = o=>o.blocked ? obstacle(o.blocked)+' 遮挡航路，请绕行' : o.warning;
  hud.plan = hud.destination = hud.landed = '';
  hud.stable = hud.piloting = 'false';
  function stop(announce = true, reason = 'abort') {
    if (!plan) return;
    let notice='';
    if(plan.kind==='flyby'){
      if(state.flybyPhase!=='done'){
        const failure=state.flybyFailure||reason;
        notice=flybyFailureText(failure);
        flightLab.noteInterruption(notice);
        sim.cancelFlyby(failure);
      }
    }
    liveArc=null;
    leg=null;
    hud.cruisePhase=hud.cruiseRemaining=hud.cruiseBrake=hud.cruiseBlocked=hud.transitEta='';
    if(plan?.autoLand) write('pilotLabel',modes[mode][0]+'驾驶');
    plan = null; track = false; ring.visible = false;
    $('flightPlan').hidden = true;
    $('plan').setAttribute('aria-pressed','false');
    hud.plan = hud.destination = '';
    hud.riftRoute=hud.riftPhase='';
    $('riftAim').hidden=true;
    hud.stable = hud.piloting = 'false';
    hud.orbit = hud.altitude = hud.radial = hud.engine = '';
    if (announce) ui.tell(notice||'机动已结束　·　自由驾驶');
  }
  function setMode(value) {
    if (mode!==value) {
      stop(false);
      mode = value;
      try { localStorage.setItem('astra:pilot:1',mode); } catch { /* session only */ }
    }
    for (const b of $('modes').children) b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
    hud.mode = mode; hud.assist = String(mode!=='manual');
    write('pilotLabel',modes[mode][0]+'驾驶');
    const touchHelp={
      explore:'选好机动后自动点火，靠近天体时自动减速。按推进或制动接管。',
      guided:'按住点火执行机动。推进到 13 后按巡航可达 32，松手继续滑行。',
      manual:'自行转向和控制推力。松手不刹车，按减速微调，按制动急停。'
    };
    write('modeHelp',touchUI()?touchHelp[mode]:modes[mode][1]);
    if ($('panel').dataset.section==='planner') preview();
  }
  const picker=$('landingSite');
  let selectedSite=null;
  function showSites(b,confirmed){
    const sites=fieldSites.filter(site=>site.id===b.id);
    const visible=!!(confirmed||b.system) && sites.length>0;
    $('sitePicker').hidden=!visible;
    if(!visible || selectedSite?.id!==b.id)selectedSite=null;
    // Keep undiscovered bodies anonymous until contact or a scan.
    const key=visible?b.id+Boolean(state.landed):'';
    if(picker.dataset.body!==key){
      picker.dataset.body=key;
      picker.replaceChildren();
      if(!visible)return;
      picker.add(new Option(state.landed?'留在原地 / 选择转场':'沿当前方向降落',''));
      for(const site of sites)picker.add(new Option(site.name,site.name));
    }
    if(!visible)return;
    picker.value=selectedSite?.name??'';
    if(!selectedSite){
      write('siteInfo','地标附近放车采集资源、测量剖面，可用于科研。可随时结束机动。');
      return;
    }
    const {sample,section,paired}=research.field(selectedSite.key);
    const hint=paired?'已配对':sample?'点「测地形」补测剖面':section?'按住「采集」补采':'按住「采集」，再点「测地形」';
    let info='海拔 '+reliefHeight(b.id,selectedSite.normal).toFixed(3)+' u · '+selectedSite.resource+' · '+hint;
    if(research.has('G3')){
      const {high,low,maxSlope}=siteForecast(selectedSite);
      info+='　G3 预报 · 起伏 '+(high-low).toFixed(3)+' u · 最大坡度 '+Math.round(maxSlope)+'°';
    }
    write('siteInfo',info);
  }
  picker.onchange=()=>{
    selectedSite=fieldSites.find(t=>t.id===draft.id&&t.name===picker.value)??null;
    preview();
  };
  function preview() {
    const b = find(draft.id);
    overview();
    const info = discovery.info(b.id);
    const pin=bodies.find(p=>p.id===ui.pin && p.id!==b.id);
    const point=flightLab.waypoints.current;
    const goal=pin?{name:discovery.name(pin.id),position:pin.position}:
      point?{name:'航点 '+point.number,position:point.position}:null;
    const knownPass=info.scanned || info.observations || research.latestFlyby ||
      Math.hypot(...b.position.map((v,i)=>v-state.position[i]))-b.radius<=75;
    comparison.reset(b.id==='rings' && !!knownPass && !state.landed && !state.sliding && research.has('N2'),goal,mode);
    const confirmed = info.scanned || info.landed || state.landed===b.id || !!b.system;
    showSites(b,confirmed);
    const o = computer.read(state,draft,draftReading);
    plot($('preview'),b,state,o);
    for (const button of $('destinations').children) {
      const mission=find(button.dataset.id);
      button.hidden=!nearby(mission);
      const multi=!button.hidden&&(mission.generated||mission.satellite||mission.system==='gloam');
      if(multi)button.dataset.code=discovery.code(mission.id);
      else delete button.dataset.code;
      button.textContent = button.hidden?'':multi?mission.name:mission.system?discovery.code(mission.id)+' · '+mission.name:discovery.name(mission.id);
      button.setAttribute('aria-pressed',String(button.dataset.id===b.id));
      button.disabled = Boolean(state.landed && state.landed!==button.dataset.id);
    }
    write('routeType',o.type==='impact' && (!confirmed || !capability(b).surface) ? '预计接触' : types[o.type]);
    write('distanceInfo','高度 '+fixed(o.clearance)+' u　升降 '+signed(o.radial)+' u/s');
    write('apsides','近点 '+altitudeText(o.periapsis)+'　远点 '+fixed(o.apoapsis)+' u');
    write('speedInfo','横速 '+fixed(o.tangential)+'　目标 '+fixed(o.targetSpeed)+' u/s');
    $('height').value = draft.height;
    write('heightLabel',fixed(draft.height)+' u');
    write('direction',draft.direction>0?'顺行 ↻':'逆行 ↺');
    const prefix = mode==='manual'?'查看':mode==='guided'?'准备':'自动';
    write('orbitStart',prefix+(state.landed?'起飞':'入轨'));
    const canLand = !!capability(b).surface;
    // Outside the scanner's range a blind landing is still a valid choice.
    // Neither the button nor the route description gives away the surface.
    const transfer=!!state.landed && !!selectedSite;
    $('landStart').hidden = (!!state.landed && !transfer) || (confirmed && !canLand);
    const here=transfer && Math.hypot(...state.position.map((x,i)=>x-b.position[i]-
      selectedSite.normal[i]*(b.radius+orbitLimits.contact+reliefHeight(b.id,selectedSite.normal))))<.03;
    $('autoLand').hidden=$('landStart').hidden || !!here;
    write('autoLand',(transfer?'自动转场':'自动降落')+' · '+(selectedSite?.name??targetName(b))+(confirmed?'':'（尝试）'));
    $('landStart').disabled=!!here;
    write('landStart',here?'已在此处':transfer?prefix+'转场':confirmed ? prefix+'降落' : '尝试降落');
    const hint = !confirmed ? '未扫描，着陆条件未知。' : canLand ? '' : '气态行星仅支持环绕。';
    write('planHelp',warning(o) || hint+$('modeHelp').textContent);
  }
  function show(section,preferred) {
    if (section==='guide') $('guideModes').append($('modes'));
    comparison.close();
    if (section!=='planner') return;
    $('missionModes').append($('modes'));
    $('autoLand').classList.toggle('fromTrail',!!preferred?.trail);
    selectedSite=null;
    const local=systemAt(state.position);
    $('destinations').classList.toggle('remote',local.id!=='home');
    $('destinations').classList.toggle('multi',localTargets(local).length>1);
    // Field notes may preselect a known landing site. They never start a maneuver.
    const visit=fieldSites.find(site=>site.key===preferred?.site);
    draft.id = state.landed || [preferred?.id??preferred,plan?.id,ui.pin,state.focusId].find(id=>find(id)&&nearby(find(id))) ||
      (local.id==='home'?nearest().id:local.planet);
    if(visit?.id===draft.id)selectedSite=visit;
    draft.kind = state.landed ? 'launch' : 'orbit';
    if (plan && plan.kind!=='flyby' && plan.kind!=='rift' && !leg) { draft.height = plan.height; draft.direction = plan.direction; }
    listTargets();
    if(preferred?.id===draft.id&&!cruiseBox.hidden)destination.value=draft.id;
    preview();
  }
  function nearest() {
    let best = Infinity, b;
    for (const planet of planets) {
      if(!nearby(planet))continue;
      const p=planet.position, x=state.position;
      const gap = Math.hypot(p[0]-x[0],p[1]-x[1],p[2]-x[2])-planet.radius;
      if (gap<best) {best = gap; b = planet;}
    }
    return b;
  }
  function start(kind,selected,arrivalPlanet,autoLand=false) {
    if (kind==='land' && !capability(find(draft.id)).surface) {
      if(autoLand) write('autoLand','无法锁定着陆航路 · 请先扫描');
      write('planHelp','未找到可锁定的着陆航路。可先入轨，对准目标后按住扫描。');
      return;
    }
    if(plan?.autoLand||plan?.kind==='flyby'||plan?.kind==='rift'||leg)stop(false);
    liveArc=null;
    plan = selected??{...draft,kind,epoch:state.inputEpoch,autoLand};
    comparison.close();
    if(kind==='land' && selectedSite?.id===draft.id) {
      plan.site=selectedSite.normal;
      plan.siteName=selectedSite.name;
      if(state.landed)plan.from=Array.from(state.position);
    }
    leg=kind==='cruise'?cruiseRecorder(plan):kind==='transit'?{finished:false,arrival:find(arrivalPlanet)}:null;
    if(leg){safeBody=null;award=0;hud.cruisePhase='ready';}
    const fault=kind==='rift';
    $('replan').hidden=fault;
    $('riftHud').hidden=!fault;
    const labels=fault?['剩余','余隙','速率','偏离']:leg?['剩余','接近','速率','制动距']:['高度','升降','横速','圆速'];
    dialLabels.forEach((label,i)=>{label.textContent=labels[i];});
    $('dial').setAttribute('aria-label',fault?'裂隙航路与船位':leg?'巡航进度与预计制动点':'目标轨道与预计航迹');
    body = fault?{id:plan.to,name:{entry:'裂隙入口',exit:'裂隙对岸',mid:plan.route==='wide'?'左壁高台':'悬岩下方',home:'本地起点'}[plan.to]}:leg?plan.target:find(plan.id);
    if(fault){safeBody=null;hud.riftRoute=plan.route;hud.riftPhase='ready';}
    lastTick = -Infinity;
    track = autoLand || mode!=='manual';
    if(autoLand) write('pilotLabel','自动降落');
    hud.plan = kind; hud.destination = body.id;
    $('plan').setAttribute('aria-pressed','true');
    $('flightPlan').hidden = false;
    $('burn').hidden = autoLand || mode!=='guided' && kind!=='flyby';
    write('routeName',targetName(body));
    write('message','');
    if (kind==='flyby') flightLab.prepareFlyby();
    else if (ui.pin || ui.all) ui.select(null);
    menu();
  }
  for (const b of planets) {
    const button = document.createElement('button');
    button.textContent=discovery.name(b.id); button.dataset.id=b.id;
    button.onclick=()=>{if(nearby(b)){draft.id=b.id;destination.value=b.id;preview()}};
    $('destinations').append(button);
  }
  for (const b of $('modes').children) b.onclick=()=>setMode(b.dataset.mode);
  $('height').oninput=e=>{draft.height=Number(e.target.value);preview();};
  $('direction').onclick=()=>{draft.direction*=-1;preview();};
  $('orbitStart').onclick=()=>start(state.landed?'launch':'orbit');
  $('autoLand').onclick=()=>start('land',null,null,true);
  $('landStart').onclick=()=>start('land');
  $('plan').onclick=$('replan').onclick=()=>menu('planner');
  $('abort').onclick=()=>stop();
  $('fold').onclick=()=>{
    folded = !folded;
    $('flightPlan').classList.toggle('folded',folded);
    $('fold').setAttribute('aria-expanded',String(!folded));
    $('fold').setAttribute('aria-label',folded?'展开机动仪表':'收起机动仪表');
    write('fold',folded?'+':'−');
  };
  setMode(mode);

  // A pilot may turn away and inspect the scene without cancelling a burn.
  function prepare(command) {
    command.maneuver = plan;
    if (command.yaw || command.pitch || command.aim) track = false;
  }
  function control(s,command) {
    if(plan?.kind==='rift'){
      if(track){
        const o=readRift(s,plan,steering);
        command.aim=o.arrived||o.blocked?null:o.aim;
      }
    }else if(leg){
      const powered=mode==='explore'||(mode==='guided'&&command.burn);
      if(plan.kind==='transit'){
        if(!leg.finished&&s.inputEpoch===plan.epoch&&s.piloting&&readTransit(bodies,s,plan,cruiseReading).arrived){
          leg.finished=true;
          research.deep.select('');
          ui.select(leg.arrival.id);
          ui.tell('抵达'+body.name+' · 已标记 '+targetName(leg.arrival)+(stopAt(body)?' · 在星图中探访'+stopAt(body).name:body.generated?' · 在机动中选择环绕':' · 在机动中选择落点'));
        }
      }else{
        const result=leg.step(s,powered);
        if(result){
          award=research.complete('N3',result);
          ui.tell('已抵达 '+targetName(body)+(award?' · 长程航迹 +'+award+' TP':''));
        }
      }
      if(leg.finished)command.maneuver=null;
      else if(track){
        for(let i=0;i<3;i++)aim[i]=body.position[i]-s.position[i];
        const length=Math.hypot(...aim);
        if(length>.12){
          for(let i=0;i<3;i++)aim[i]/=length;
          command.aim=aim;
        }else command.aim=null;
      }
    }else if (plan && track) followHorizon(s,command);
    return command;
  }
  function updateClearance(o,b) {
    safeBody = o.type==='orbit' && o.apoapsis<=orbitLimits.localHeight ? b.id : null;
  }
  function notice() {
    const b = nearest();
    approach.id = b.id;
    const o = computer.read(state,approach,flyby);
    updateClearance(o,b);
    const nearby = o.clearance<8 || (o.clearance<26 && o.radial<-.5 && o.periapsis<9);
    $('approach').hidden = !nearby && !state.landed;
    if (state.landed) {
      write('approach',discovery.name(b.id)+'　已着陆　·　打开机动起飞');
    } else if (nearby) {
      const approaching = o.radial<-.1;
      const status = o.type==='orbit' ? '环绕' : approaching ? '接近 '+fixed(-o.radial)+' u/s' :
        o.type==='flyby' ? '飞掠' : '低空';
      const prompt=approachPrompt(state,b,o,sim);
      write('approach',discovery.name(b.id)+'　高度 '+fixed(o.clearance)+' u　·　'+status+prompt);
    }
  }
  function gear(p=state.position) {
    let clearance = Infinity;
    for (const b of planets) {
      if (!capability(b).surface) continue;
      const c=b.position;
      const h=Math.hypot(p[0]-c[0],p[1]-c[1],p[2]-c[2])-b.radius;
      if(h<3)clearance=Math.min(clearance,h-elevationAt(b,p));
    }
    return clamp((1.6-clearance)/1.35,0,1);
  }
  function drawCruise(visible){
    const transit=plan.kind==='transit';
    const o=(transit?readTransit:readCruise)(bodies,state,plan,cruiseReading);
    hud.transitEta=transit?String(leg.finished?0:Math.ceil(o.eta)):'';
    // A render may coincide with the last integration step, just before
    // the recorder consumes that step. Announce only an archived arrival.
    const phase=leg.finished?'arrived':o.blocked?'blocked':!state.piloting?'ready':
      o.arrived?'brake':o.phase;
    hud.cruisePhase=phase;hud.cruiseRemaining=o.remaining.toFixed(4);
    hud.cruiseBrake=o.brake.toFixed(4);hud.cruiseBlocked=o.blocked;
    hud.engine=Math.hypot(...state.engine).toFixed(4);
    if(!visible)return;
    $('approach').hidden=true;
    $('burn').hidden=mode!=='guided'||(leg.finished&&!$('burn').classList.contains('pressed'));
    $('burn').classList.toggle('lit',state.piloting);
    $('flightPlan').classList.toggle('stable',leg.finished);
    write('routeName',targetName(body));
    write('phase',({arrived:'已抵达',ready:mode==='manual'?'手动':'待点火',blocked:'受阻',coast:'巡航',accelerate:'修正',brake:'制动'})[phase]);
    write('altitude',fixed(o.remaining));write('vertical',signed(o.closing));
    write('lateral',fixed(o.speed));write('extra',fixed(o.brake));
    write('prediction',transit?(leg.finished?'已抵达 · 已标记 '+targetName(leg.arrival):
      o.blocked?'航线受阻，请手动绕行':
        (plan.limits.speed>transitLimits.speed?'N4 巡航':'星际航行')+' · 金色刻度为制动点'):
      leg.finished?(award?'长程航迹已记录 · +'+award+' TP':'已停推 · 自由滑行'):
      plan.range>=longLeg?'长程航迹 · 金色刻度为制动点':'航程不足 '+longLeg+' u · 可短途巡航');
    write('advice',transit&&leg.finished?(stopAt(body)?'星图选卫星落点 · 机动 · 结束机动接管':body.generated?'环绕 · 银河 · 返航':'机动选择落点 · 返航'):leg.finished?'机动选下一站 · 结束机动':
      o.blocked?obstacle(o.blocked)+' 遮挡 · 制动后绕行':
      mode==='manual'?'手动控制 · 制动':
      mode==='guided'&&!state.piloting?'按住点火至停稳 · 松开滑行':
      transit?Math.ceil(o.remaining)+' u · '+Math.ceil(o.eta)+' s · 结束机动接管':'自动减速 · 制动接管 · 结束机动');
    write('replan',transit&&leg.finished?(stopAt(body)?'机动面板':body.generated?'轨道面板':'着陆面板'):'调整');
    if(!folded&&state.tick-lastTick>=6){
      lastTick=state.tick;cruiseDial(o,Math.max(.01,plan.range),transit);
    }
  }
  function drawFault(visible){
    const o=readRift(state,plan,riftReading);
    const phase=o.arrived?'arrived':o.blocked?'blocked':state.piloting||o.speed>.25?'flying':'ready';
    hud.riftPhase=phase;
    hud.stable=String(o.arrived);
    hud.engine=Math.hypot(...state.engine).toFixed(4);
    if(!visible)return;
    $('approach').hidden=true;
    $('burn').classList.toggle('lit',state.piloting);
    $('flightPlan').classList.toggle('stable',o.arrived);
    const gap=Math.max(0,riftClearance(state.position)-riftSkin);
    write('phase',o.arrived?'抵达':o.blocked?'受阻':mode==='manual'?'手动':state.piloting?'引航':'待点火');
    write('altitude',fixed(o.remaining));
    write('vertical',fixed(gap));
    write('lateral',fixed(o.speed));
    write('extra',fixed(o.miss));
    write('prediction',o.blocked?obstacle(o.blocked)+' 遮挡 · 先制动':
      o.arrived?(plan.to==='home'?'已回到本地起点':plan.to==='mid'?'从弯道望向两端':'直线有岩脊 · 试试绕行'):
      (plan.route==='wide'?'左壁宽道':'悬岩窄道')+' · 离岩 '+fixed(gap)+' u');
    write('advice',o.blocked?'制动 · 绕开后重选':
      o.arrived?(plan.to==='home'?'结束机动 · 自由飞行':'裂隙图实测或换线 · 结束机动'):
      mode==='manual'?'菱形指路 · 制动':mode==='guided'?'按住点火至停稳 · 松开滑行':'自动减速 · 制动接管 · 结束机动');
    if(!folded&&state.tick-lastTick>=6){
      lastTick=state.tick;
      drawRiftDial($('dial'),state.position,plan);
    }
  }
  function draw(visible,showPath) {
    // A released burn invalidates the prior estimate. Copy the refreshed
    // curve only once, never rewrite the flight computer's command object.
    if(plan?.kind==='flyby'){
      if(!state.flybyExpected||state.flybyPhase==='cancelled')liveArc=null;
      else if(liveArc?.tick!==state.flybyExpected.tick){
        liveArc={...plan,tick:state.flybyExpected.tick,trace:sim.flybyTrace()};
        lastTick=-Infinity;
      }
    }
    ring.visible = !!plan && plan.kind!=='rift' && !leg && visible && showPath && plan.kind!=='land' &&
      (plan.kind!=='flyby'||!!liveArc);
    hud.landed = state.landed || '';
    hud.piloting = String(!!state.piloting && !!plan);
    // Keep captured touch targets in place through liftoff and touchdown.
    // Hiding one under a finger can send the release click to a neighbor.
    $('liftOff').hidden = !state.landed && !state.sliding && !$('liftOff').classList.contains('pressed');
    if(plan?.kind==='rift'){drawFault(visible);return;}
    if(leg){drawCruise(visible);return;}
    if(plan?.kind==='flyby'&&state.flybyFailure)flightLab.noteInterruption(flybyFailureText(state.flybyFailure));
    if (!visible) return;
    if (!plan) { notice();return; }
    $('approach').hidden = true;
    const o = computer.read(state,plan,dial);
    updateClearance(o,body);
    const grounded = state.landed && plan.kind!=='launch' && !o.transferring;
    hud.orbit = o.type; hud.stable = String(o.stable);
    hud.altitude = o.altitude.toFixed(4);
    hud.radial = o.radial.toFixed(4);
    hud.engine = Math.hypot(...state.engine).toFixed(4);
    if (state.tick-lastTick>=6) {
      lastTick = state.tick;
      if (ring.visible) {
        const count = computer.preview(state,liveArc??plan,positions);
        ring.position.fromArray(body.position);
        for (let i=0;i<count*3;i++) coords[i] = positions[i]-body.position[i%3];
        path.setDrawRange(0,count);
        path.attributes.position.needsUpdate = true;
      }
      if (!folded) plot($('dial'),body,state,o);
    }
    write('routeName',plan.siteName || targetName(body));
    write('phase',grounded?'已着陆':o.phase);
    $('burn').hidden = plan.autoLand || (mode!=='guided' && plan.kind!=='flyby') || (!!grounded && !$('burn').classList.contains('pressed'));
    $('burn').classList.toggle('lit',state.piloting);
    $('flightPlan').classList.toggle('stable',o.stable || !!grounded);
    write('altitude',fixed(o.altitude));
    write('vertical',signed(o.radial));
    write('lateral',fixed(o.tangential));
    write('extraLabel',plan.kind==='land'?'制动距':'圆速');
    write('extra',fixed(plan.kind==='land'?o.brakingDistance:o.targetSpeed));
    write('prediction',grounded?'已接地　·　可垂直升空':
      plan.kind==='land'?'软着陆　·　接地速度低于 0.5 u/s':
      '近点 '+altitudeText(o.periapsis)+'　远点 '+fixed(o.apoapsis)+'　目标 '+fixed(o.height));
    const instruction = grounded?'放车 · 机动选择地貌转场':
      o.stable ? (mode==='explore'?'自动维持轨道，可随时接管':'已入轨，可松手滑行') :
      plan.autoLand?'自动降落 · 推进或制动接管':
      mode==='manual'?o.advice :
      mode==='guided' && !state.piloting ? '按住点火，松开滑行' :
      o.advice;
    if(body.kind==='rock' && !o.blocked && o.altitude>=50 && o.altitude<=1450){
      const diameter=360/Math.PI*Math.asin(body.radius/(body.radius+o.datum));
      write('prediction','视直径 '+diameter.toFixed(2)+'°　·　星图详情可对比');
    }
    if (plan.site && !grounded)write('prediction','距落点 '+o.siteRange.toFixed(2)+' u　·　地表弧长');
    write('advice',warning(o) || instruction);
    if(plan.kind==='flyby'){
      const coasting=state.flybyPhase==='coast',ended=['done','cancelled'].includes(state.flybyPhase);
      const estimate=liveArc&&state.flybyExpected;
      const decelerating=state.piloting && dot(state.velocity,state.engine)<-1;
      write('phase',ended?(state.flybyPhase==='done'?'已离场':'已中止'):
        coasting?'滑行实测':decelerating?'入射减速':state.piloting?'修正入射':'准备掠行');
      write('extraLabel','偏转');
      write('extra',estimate?estimate.turn.toFixed(1)+'°':'—');
      write('prediction',estimate?'预计近点 '+estimate.height.toFixed(2)+' u　滑行 '+estimate.time.toFixed(1)+' s':
        ended?'本次修正已停止':'点火时按当前船况重算');
      write('advice',ended?(state.flybyPhase==='done'?'已记录 · 在仪器中回看或 结束机动':flybyFailureText(state.flybyFailure)||'请重选航线'):
        coasting?'已停推，保持滑行 · 制动接管':'按住点火至入射，松开可滑行');
      $('burn').hidden=(coasting||ended)&&!$('burn').classList.contains('pressed');
    }
    write('replan',grounded?'起飞':'调整');
  }
  return {prepare,control,ring,draw,show,stop,gear,refreshEcho,
    get riftTarget(){return plan?.kind==='rift'&&!riftReading.arrived&&!riftReading.blocked?riftReading.next:null},
    flyRift(route){
      if(state.landed||state.sliding||!route||readRift(state,route).blocked)return false;
      research.deep.select('');
      start('rift',{...route,epoch:state.inputEpoch});
      return true;
    },
    travel(target,pilotMode,arrivalPlanet=target.planet){
      if(!research.sky.known(target.id))return false;
      // The ship still travels to the common port. Only its arrival marker
      // and the next in-system manoeuvre depend on the selected planet.
      if(!localTargets(target).includes(arrivalPlanet)||!find(arrivalPlanet))return false;
      if(!research.sky.known(arrivalPlanet)&&
        (target.generated?arrivalPlanet!==target.planet:target.planets.length>1))return false;
      const route=transitPlan(state,target,research);
      if(!route||!['guided','explore'].includes(pilotMode))return false;
      const readout=readTransit(bodies,state,route);
      if(readout.blocked||readout.arrived)return false;
      setMode(pilotMode);
      research.deep.select('');
      start('transit',route,arrivalPlanet);
      return true;
    },
    detach(){track = false;},
    finishLanding(){if(plan?.autoLand) stop(false);},
    follow(){if (plan && (plan.autoLand || mode!=='manual')) track = true;},
    takeover(key){if (plan?.autoLand || mode!=='manual') stop(true,key==='KeyX'||key==='KeyS'?'brake':'thrust');},
    get mode(){return plan?.autoLand?'explore':mode;}, get safeBody(){return safeBody;}, get active(){return !!plan;},
    dispose(){comparison.close();ring.removeFromParent(); path.dispose();ring.material.dispose();},
  };
}
