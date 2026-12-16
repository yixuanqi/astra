import {systems,systemAt} from './catalog.mjs';
import {readTransit,transitPlan,transitProfile,transitLimits} from './transit.mjs';
import {starfield,chartArt,dustLane} from './stellar-art.mjs';
import {allFieldSites} from './field-research.mjs';
import {stageNames} from './survey.mjs';

export {arrivalLog} from './arrivals.mjs';

const $=id=>document.getElementById(id);
const gap=(p,q)=>Math.hypot(...p.map((n,i)=>n-q[i]));
const blurb={
  home:'沧蓝星、静夜流浪星与赭岩星。返回初始航点后，可在本地星图继续查阅十个天体。',
  cinder:'橙红星光掠过起伏的沙丘，越过风蚀长壁，可以看见盐晶铺成的低地。',
  frost:'冰原上长出成排的六棱晶脊。观察井缘的明暗变化，寻找深层蓝冰。'
};
const firstChart={home:[.48,.59],cinder:[.21,.24],frost:[.79,.32]};
const extendedChart={home:[.31,.615],cinder:[.205,.19],frost:[.705,.19],gloam:[.79,.615]};
const stages=Object.entries(stageNames).filter(([id])=>id!=='hidden');
const tint={anomaly:'#a5c3ed',candidate:'#ead3ad'};

// Only schematic screen positions are used for unresolved sources. Never
// project their range, planet colours, orbital geometry or actual bearings.
function mist(c,x,y,r,stage){
  const color=tint[stage],candidate=stage==='candidate';
  c.save();c.translate(x,y);c.rotate(-.43);
  const fog=c.createRadialGradient(0,0,0,0,0,r);
  fog.addColorStop(0,color+'5a');fog.addColorStop(.38,color+'20');fog.addColorStop(1,color+'00');
  c.fillStyle=fog;c.scale(1.36,.75);c.fillRect(-r,-r,r*2,r*2);
  // A diffuse contour narrows as a candidate is confirmed.
  const width=candidate?.49:.76;
  for(let j=0;j<3;j++){
    c.beginPath();
    for(let i=0;i<=160;i++){
      const a=i*Math.PI/80;
      const d=r*width*(.68+.26*j+.08*Math.sin(3*a+j)+.045*Math.cos(7*a+2*j)+.025*Math.sin(11*a));
      c.lineTo(Math.cos(a)*d,Math.sin(a)*d);
    }
    c.closePath();c.setLineDash(j===0?[4,5]:[]);
    c.strokeStyle=color+['6c','33','1c'][j];c.stroke();
  }
  c.restore();
}

function signalPortrait(c,color){
  c.save();c.translate(94,94);
  const glow=c.createRadialGradient(0,0,0,0,0,90);
  glow.addColorStop(0,color+'66');glow.addColorStop(1,color+'00');
  c.fillStyle=glow;c.fillRect(-90,-90,180,180);
  for(const r of [45,72,87]){
    c.strokeStyle=color+'65';c.lineWidth=1.6;
    c.setLineDash(r===87?[3,5]:[]);
    c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.stroke();
  }
  c.setLineDash([]);c.strokeStyle=color;c.lineWidth=3;c.beginPath();
  for(let i=-81;i<=81;i+=9){
    const h=4+Math.exp(-i*i/1200)*(16+28*Math.cos(i*.23)**2);
    c.moveTo(i,-h);c.lineTo(i,h);
  }
  c.stroke();c.restore();
}

// The network is schematic. Route distance, obstructions, timing and the
// ship's progress always use the same 3D points as the actual flight.
export function createRoutes(bodies,state,discovery,navigation,menu,research){
  const page=$('routes'),survey=research.sky,log=survey.arrivals;
  const byId=new Map(bodies.map(b=>[b.id,b]));
  const node=s=>(survey.status('gloam')==='hidden'?firstChart:extendedChart)[s.id];
  const known=s=>s.id==='home'||survey.known(s.id);
  const stage=s=>survey.status(s.id);
  page.innerHTML=`<header><button id="routeBack">‹　星图</button><h1>星际航线</h1><small>ASTRA　/　INTERSTELLAR</small><button id="routeGalaxy" aria-keyshortcuts="2">银河 ↗</button></header>
    <div id="routeLayout">
      <div id="routeField"><canvas id="routeCanvas" aria-hidden="true"></canvas>
        <div id="routeCaption">航线示意图　·　选择目的地</div>
      </div>
      <section id="routeDesk" aria-label="航线规划">
        <div id="routeOrigin"></div>
        <div id="routeHeading"><div><small id="routeIndex"></small><h2 id="routeNameText"></h2></div>
          <canvas width="188" height="188" id="routePortrait" aria-hidden="true"></canvas></div>
        <div id="routeMetrics"><span>航程 <b id="routeLength"></b></span><span>预计用时 <b id="routeTime"></b></span></div>
        <div id="routeGear" role="group" aria-label="远航装备"></div>
        <ol id="routeProgress" aria-label="发现进度">
          ${stages.map(([id,name])=>`<li data-phase="${id}">${name}</li>`).join('')}
        </ol>
        <div id="routePlanets" role="group" aria-label="抵达后标记的行星" hidden></div>
        <div id="routeWorld"></div><p id="routeStory"></p>
        <div id="routeSites"></div>
        <div id="travelModes" class="segments" role="group" aria-label="航行模式">
          <button data-travel="guided">引导航行</button><button data-travel="explore">智能航行</button>
        </div>
        <button id="routeSurvey">前往深空观测　↗</button>
        <p id="routeRule"></p>
        <button id="travelStart"></button>
        <button id="nearbyPlan">轨道与着陆</button>
      </section>
    </div>`;
  const canvas=$('routeCanvas'),panel=$('routeField'),art=chartArt();
  const choices=new Map();
  const modes=Array.from(page.querySelectorAll('[data-travel]'));
  let target,origin,mode,sky,planet;
  function draw(){
    const w=panel.clientWidth,h=panel.clientHeight;
    if(!w||!h||!target)return;
    const density=Math.min(devicePixelRatio||1,2);
    canvas.width=w*density;canvas.height=h*density;
    const c=canvas.getContext('2d');
    c.setTransform(density,0,0,density,0,0);
    sky??=starfield();sky(c,w,h,0,0);
    const pixel=s=>[node(s)[0]*w,node(s)[1]*h];
    for(const s of systems){
      if(stage(s)==='hidden')continue;
      const [x,y]=pixel(s);
      const r=Math.min(w,h)*.32;
      if(s.id==='gloam')dustLane(c,[x,y],r*.51,stage(s)!=='anomaly');
      if(!known(s)){
        mist(c,x,y,r,stage(s));
        continue;
      }
      const glow=c.createRadialGradient(x,y,0,x,y,r);
      glow.addColorStop(0,s.color+'61');glow.addColorStop(.4,s.color+'16');glow.addColorStop(1,s.color+'00');
      c.fillStyle=glow;c.fillRect(x-r,y-r,r*2,r*2);
      for(let i=1;i<=3;i++){
        c.beginPath();c.ellipse(x,y,r*.32*i,r*.15*i,-.44,0,Math.PI*2);
        c.strokeStyle=s.color+(i===1?'58':'29');c.lineWidth=1;c.stroke();
      }
    }
    const visible=systems.filter(known);
    for(const [i,u] of visible.entries())for(const v of visible.slice(i+1)){
      const active=(origin===u&&target===v)||(origin===v&&target===u);
      const [x,y]=pixel(u),[xx,yy]=pixel(v);
      const bend=u.id==='cinder'?-.21:v.id==='gloam'?.23:.13;
      c.beginPath();c.moveTo(x,y);c.quadraticCurveTo((x+xx)/2,(y+yy)/2+h*bend,xx,yy);
      c.setLineDash(active?[]:[5,6]);c.strokeStyle=active?target.color:'#9ebad678';
      c.lineWidth=active?2:1;c.stroke();
      if(active){
        const dx=(xx-x)*(origin===u?1:-1),dy=(yy-y)*(origin===u?1:-1);
        c.save();c.translate((x+xx)/2,(y+yy+h*bend)/2);c.rotate(Math.atan2(dy,dx));
        c.beginPath();c.moveTo(10,0);c.lineTo(-6,-6);c.lineTo(-3,0);c.lineTo(-6,6);c.closePath();
        c.fillStyle='#fff';c.fill();c.restore();
      }
    }
  }
  new ResizeObserver(draw).observe(panel);
  function updateCard(system){
    const level=stage(system),id=system.id;
    let button=choices.get(id);
    if(level==='hidden'){
      button?.remove();choices.delete(id);
      return;
    }
    if(!button){
      button=document.createElement('button');
      button.dataset.system=id;
      button.innerHTML='<i aria-hidden="true"></i><b></b><small></small>';
      button.onclick=()=>{
        target=system;refresh();$('routeDesk').scrollTop=0;
      };
      choices.set(id,button);panel.append(button);
    }
    const [x,y]=node(system);
    button.style.left=x*100+'%';button.style.top=y*100+'%';
    button.style.setProperty('--star',tint[level]??system.color);
    button.dataset.stage=level;
    button.setAttribute('aria-pressed',String(system===target));
    button.querySelector('b').textContent=id==='home'?system.name:survey.label(id);
    button.querySelector('small').textContent=system===origin?'当前星系':
      log.has(id)?'曾抵达':stageNames[level];
  }
  function listPlanets(show){
    const tray=$('routePlanets');
    tray.hidden=!show;
    if(!show){tray.replaceChildren();return}
    if(!tray.childElementCount)for(const id of target.planets){
      const b=byId.get(id),button=document.createElement('button');
      button.dataset.planet=id;
      button.textContent=b.name;
      button.style.setProperty('--planet',b.color);
      button.onclick=()=>{planet=b;refresh()};
      tray.append(button);
    }
    for(const button of tray.children){
      button.setAttribute('aria-pressed',String(planet.id===button.dataset.planet));
    }
  }
  function refresh(){
    if(!target)return;
    if(stage(target)==='hidden')target=systems[0];
    if(!target.planets.includes(planet?.id))planet=byId.get(target.planet);
    const home=target.id==='home';
    const level=stage(target),available=known(target);
    const resolved=home||(available&&survey.resolved(planet.id));
    const multiple=resolved&&target.planets.length>1;
    listPlanets(multiple);
    const color=tint[level]??target.color;
    page.style.setProperty('--route',color);
    page.dataset.stage=level;
    const flight=available?transitPlan(state,target,research):null;
    const result=flight&&readTransit(bodies,state,flight);
    const km=available?gap(state.position,target.position):Infinity,here=km<.1;
    const grounded=!!state.landed||!!state.sliding;
    const obstruction=result?.blocked;
    const obstacleName=obstruction==='rift'?'断弦裂隙':obstruction&&(survey.known(obstruction)?survey.label(obstruction):'未知天体');
    const near=origin===target;
    const detour=obstruction&&!near&&!origin?.generated&&origin?.planets.length>1&&transitPlan(state,origin,research);
    const viaPort=detour&&readTransit(bodies,state,detour);
    for(const s of systems)updateCard(s);
    $('routeCaption').textContent=available?'航线示意图　·　选择目的地':'虚线表示信号范围　·　位置尚未确定';
    $('routeOrigin').textContent='出发地　'+(origin&&known(origin)?origin.name:'星际空间');
    $('routeIndex').textContent=home?(near?'本星系接近点':'返航接近点'):
      stageNames[level]+(survey.independent(target.id)?'　·　独立发现':'');
    $('routeNameText').textContent=home?target.name:survey.label(target.id);
    $('routeLength').textContent=available?km.toFixed(1)+' u':'未知';
    $('routeTime').textContent=here?'已抵达':!result||obstruction?'—':'约 '+Math.ceil(result.eta)+' 秒';
    $('routeGear').hidden=!available;
    $('routeProgress').hidden=home||resolved;
    let reached=true;
    for(const item of $('routeProgress').children){
      const current=item.dataset.phase===level;
      item.setAttribute('aria-current',current?'step':'false');
      item.classList.toggle('reached',reached);
      if(current)reached=false;
    }
    const limits=flight?.limits??transitProfile(research);
    const stat=(code,label,key,unit)=>{
      const active=limits[key]>transitLimits[key];
      return `<span data-gear="${code}" data-installed="${active}">${active?'✓ '+code:'标配'} ${label}
        <b>${limits[key]} ${unit}</b></span>`;
    };
    $('routeGear').innerHTML=stat('A4','加速','accel','u/s²')+stat('C4','制动','brake','u/s²')+
      stat('N4','极速','speed','u/s');
    const ctx=$('routePortrait').getContext('2d');ctx.clearRect(0,0,188,188);
    if(resolved)art(ctx,planet,94,94,76);
    else signalPortrait(ctx,color);
    $('routeWorld').textContent=home?'本地星域 · 3 颗可着陆行星':
      !available?(level==='anomaly'?'尚未识别信号源':'正在确认天体位置'):
      !resolved?'星系接近点已定位':
      discovery.code(planet.id)+'　'+planet.name+'　·　'+(discovery.info(planet.id).landed?'已着陆':'可着陆');
    $('routeStory').textContent=resolved?(multiple?planet.note:blurb[target.id]):survey.hint(available?planet.id:target.id);
    $('routeSites').replaceChildren();
    for(const site of allFieldSites.filter(s=>!home&&resolved&&s.id===planet.id)){
      const row=document.createElement('div'),mark=document.createElement('span');
      const data=research.field(site.key);
      const stock=research.voyage?.stock(site.key);
      const status=stock==='used'?'已装配':stock==='ready'?'已精炼':stock==='raw'?'已配对 · 可精炼':
        data.paired?'已配对':data.sample?'待测量':data.section?'待采集':'';
      const station=research.outposts?.stations.find(p=>p.key===site.key);
      mark.textContent=site.resource+(status?' · '+status:'')+(station?' · 前哨 Lv.'+station.level:'');
      row.append(site.name,mark);$('routeSites').append(row);
    }
    for(const b of modes)b.setAttribute('aria-pressed',String(b.dataset.travel===mode));
    $('travelModes').hidden=!available||grounded||here;
    $('routeRule').textContent=!available?'定位后即可规划航线。自行飞抵也会留下永久记录。':
      grounded?'先收车并起飞。在太空中按 Y 重新规划航线。':
      here?'已在接近点，按 O 可选择行星与落点。':
      viaPort&&!viaPort.blocked&&!viaPort.arrived?obstacleName+' 遮挡航路。可先选「'+origin.name+'」飞回接近点，再前往'+target.name+'。':
      obstruction?obstacleName+' 遮挡航路，请先向侧方绕行。':
      multiple?'三颗行星共用接近点。抵达后标记'+planet.name+'，按 O 选择落点。'+(mode==='guided'?'按住 G 点火。':'可按 J 接管。'):
      mode==='guided'?'按住 G 或「点火」前进，松开退出高速档。J 接管，X 制动。':
      '自动点火并减速，停在星系接近点。J 接管，X 制动。';
    const go=$('travelStart');
    go.hidden=!available||grounded||here;
    go.disabled=go.hidden||!flight||!!obstruction;
    go.textContent=!available?'待定位':obstruction?'航线受阻':(mode==='guided'?'准备航行':'自动启航')+'　↗';
    const observe=$('routeSurvey');
    observe.hidden=available&&(resolved||!research.has('S4'));
    observe.textContent=available?'分辨行星 · S4　↗':'前往深空观测　↗';
    if(available)go.after(observe);
    else $('routeRule').before(observe);
    $('nearbyPlan').textContent=grounded?'返回起飞面板':near&&multiple?'为'+planet.name+'选择落点':near?'选择着陆目标':'查看当前星系的轨道与着陆';
    draw();
  }
  for(const b of modes)b.onclick=()=>{mode=b.dataset.travel;refresh()};
  $('travelStart').onclick=()=>{if(known(target))navigation.travel(target,mode,planet.id)};
  $('routeSurvey').onclick=()=>{if(stage(target)!=='hidden')menu('atlas',target.id)};
  $('routeGalaxy').onclick=()=>menu('galactic',origin?.generated?origin.id:undefined);
  $('routeBack').onclick=()=>menu('atlas');
  $('nearbyPlan').onclick=()=>menu('planner',origin===target&&target.planets.length>1?planet.id:undefined);
  return {
    sample:()=>survey.sample(state.position),
    refresh,
    open(preferred){
      log.restore();survey.sample(state.position);
      origin=systemAt(state.position);
      if(!known(origin)||origin.id==='home'&&Math.hypot(...state.position)>2550)origin=null;
      target=systems.find(s=>s.id===preferred&&stage(s)!=='hidden')??
        (origin===systems[0]?systems.find(s=>s!==origin&&stage(s)!=='hidden'):null)??systems[0];
      planet=null;
      mode=navigation.mode==='explore'?'explore':'guided';
      refresh();$('routeDesk').scrollTop=0;
    }
  };
}
