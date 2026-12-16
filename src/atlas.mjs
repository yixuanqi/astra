import {capability,systemAt,satellites} from './catalog.mjs';
import {riftEntry,riftExit,riftPaths} from './rift-hull.mjs';
import {profile} from './discovery.mjs';
import {contactRadius,elevationAt} from './recovery.mjs';
import {chartArt,starfield,dustLane} from './stellar-art.mjs';
import {nearestLeg} from './flight-lab.mjs';
import {createFog,signal} from './atlas-fog.mjs';
import {allFieldSites} from './field-research.mjs';
import {createDeepAtlas} from './deep-atlas.mjs';

const $=id=>document.getElementById(id);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
const signed=n=>(n>0?'+':'')+Math.round(n);
const tau=2*Math.PI;

// One world-space view for overview, group inspection and free panning.
// Never move the simulation or camera in response to a chart gesture.
export function createAtlas(bodies,d,mark) {
  const panel=$('atlas'),field=$('starField'),map=$('chart'),ctx=map.getContext('2d');
  const search=$('starSearch'),filter=$('starFilter'),results=$('starResults');
  const nodes=$('starNodes'),card=$('starCard'),hint=$('starHint'),facts=$('starFacts');
  const byId=new Map(bodies.map(b=>[b.id,b])),groups=new Map();
  for(const b of bodies){
    if(!groups.has(b.group)) groups.set(b.group,[]);
    groups.get(b.group).push(b);
  }
  const art=chartArt(),buttons=new Map(),touches=new Map();
  const plot=document.createElement('button');
  plot.id='starWaypoint';plot.hidden=true;
  panel.append(plot);
  let plotting=false;
  function waypointMode(enabled,message=''){
    plotting=enabled;
    plot.hidden=!view?.flightLab?.mapped;
    plot.setAttribute('aria-pressed',String(enabled));
    plot.textContent=message||(enabled?'选取青色航迹 · 取消':'◇  标定航点');
    field.classList.toggle('plotting',enabled);
  }
  plot.onclick=()=>{
    clearSelection();closeSearch();showGuide(false);waypointMode(!plotting);paint();
  };
  let angularBaseline=null;
  let sky,view,selected,detail=false,group=null,lastTap,dragged=false;
  const deep=createDeepAtlas(panel,bodies,d);
  function observe(target){
    closeSearch();hideHint();waypointMode(false);
    deep.open(view,sky,target);
  }
  $('deepSky').onclick=()=>observe();
  let w,h,cx,cz,scale,base,ox,oy,dirty=false,revision=-1;
  const X=p=>w/2+(p[0]-cx)*scale,Z=p=>h/2+(p[2]-cz)*scale;
  const gap=b=>Math.round(distance(view.s.position,b.position))+' u';
  // The infrared survey identifies all three worlds. Keep their names
  // searchable on arrival while reserving scan facts for actual scans.
  const resolved=b=>(b.generated||b.satellite||b.system==='gloam')&&view.research.sky.known(b.id);
  const bodyName=b=>resolved(b)?b.name:d.name(b.id);
  const landable=b=>!!capability(b).surface && (resolved(b)||d.info(b.id).scanned||d.info(b.id).landed);
  function allowed(b){
    if((b.system??'home')!==view.system.id)return false;
    if(b.system&&!view.research.sky.known(b.id))return false;
    const data=d.info(b.id);
    switch(filter.value){
      case 'new':return !data.scanned;
      case 'seen':return data.seen;
      case 'scanned':return data.scanned;
      case 'landable':return landable(b);
      case 'visited':return data.landed;
      default:return true;
    }
  }
  const destinations=$('starDestinations'),guide=$('starGuide'),sites=$('starSites');
  let fog=true,drawFog;
  const wide=()=>w>=1120&&h>=650;
  const known=b=>resolved(b)||d.info(b.id).scanned||d.info(b.id).landed;
  const veiled=b=>fog&&!known(b)&&distance(view.s.position,b.position)>b.scanRange;
  const sitesOf=b=>landable(b)?allFieldSites.filter(site=>site.id===b.id):[];
  function glyph(c,b,x,y,r){
    if(veiled(b))signal(c,x,y,r);
    else art(c,b,x,y,r);
  }
  const showRift=()=>filter.value==='all'&&view.system.id==='home'&&!view.rover.state;
  function riftDoor(id){
    const row=document.createElement('button');
    row.id=id;
    row.innerHTML='<span>断弦裂隙</span><span>入口 '+gap({position:riftEntry})+' ↗</span>';
    row.onclick=()=>view.menu('riftDesk');
    return row;
  }
  function showGuide(open){
    guide.setAttribute('aria-expanded',String(open));
    destinations.hidden=!open;
    if(!open)return;
    const near=b=>distance(view.s.position,b.position);
    const pool=bodies.filter(allowed).sort((a,b)=>near(a)-near(b));
    const list=[...pool.filter(landable),...pool.filter(b=>!known(b))].slice(0,3);
    const header=document.createElement('h2');
    header.textContent=list.length&&list.every(landable)?'可降落目标':list.some(landable)?'落点与附近信号':'附近信号';
    destinations.replaceChildren(header);
    for(const b of list){
      const option=document.createElement('button'),image=document.createElement('canvas');
      image.width=image.height=104;image.setAttribute('aria-hidden','true');
      glyph(image.getContext('2d'),b,52,52,veiled(b)?29:34);
      const name=document.createElement('strong'),range=document.createElement('span'),note=document.createElement('small');
      name.textContent=bodyName(b);range.textContent=gap(b);
      const places=sitesOf(b),pending=places.filter(site=>!view.research.field(site.key).paired);
      note.textContent=places.length?(pending.length?'待查 · '+pending[0].name+'　'+(places.length-pending.length)+'/'+places.length:'地标已配对 '+places.length+'/'+places.length):
        landable(b)?'可降落':near(b)>b.scanRange?'未扫描　·　接近辨认':'进入范围　·　对准扫描';
      option.append(image,name,range,note);option.dataset.destination=b.id;
      option.onclick=()=>{pick(b);$('starDetails').focus({preventScroll:true})};
      destinations.append(option);
    }
    const foot=document.createElement('p');
    foot.textContent=!list.length?'没有符合筛选的探索目标':list.some(landable)?
      '选中星球，查看地标与降落预览。':'选中信号并标记航向。靠近后，按住扫描以识别天体。';
    destinations.append(foot);
    if(!view.rover.state){
      const routes=document.createElement('button');
      routes.className='moreRoutes';routes.textContent='探索其他星系　↗';
      routes.onclick=()=>view.menu('routes');
      if(showRift())destinations.append(riftDoor('starRift'));
      if(filter.value==='all'){
        const other=satellites.filter(b=>b.system!==view.system.id&&view.research.sky.status(b.system)!=='hidden');
        const stops=document.createElement('div');
        stops.className='outerStops';
        const title=document.createElement('h3');
        title.textContent='远航线索';
        stops.append(title);
        for(const moon of other){
          const btn=document.createElement('button'),name=document.createElement('strong'),code=document.createElement('span');
          const identified=view.research.sky.known(moon.id);
          code.textContent='G'+moon.system.slice(2);
          name.textContent=identified?moon.name+' · '+moon.type:moon.signal;
          btn.dataset.stop=moon.system;
          btn.append(code,name,'↗');
          btn.onclick=()=>view.menu('galactic',moon.system);
          stops.append(btn);
        }
        destinations.append(stops);
      }
      destinations.append(routes);
    }
  }
  function showSites(b){
    const places=sitesOf(b);
    sites.hidden=!places.length;
    sites.replaceChildren();
    if(!places.length)return;
    const reason=view.rover.state?'收回探测车后可预览':view.s.landed&&view.s.landed!==b.id?'起飞后可预览其他星球':'';
    const heading=document.createElement('div');
    heading.textContent=reason||(view.s.landed?'选择地标预览转场':'选择地标预览降落');
    sites.append(heading);
    for(const site of places){
      const entry=view.research.field(site.key);
      const button=document.createElement('button'),note=document.createElement('small');
      button.dataset.sitePreview=site.key;
      button.textContent=site.name;
      note.textContent=entry.paired?'已配对':entry.sample?'缺剖面':entry.section?'缺样本':'待踏查';
      button.disabled=!!reason;
      button.append(note);
      button.onclick=()=>view.menu('planner',{id:b.id,site:site.key});
      sites.append(button);
    }
    if(b.satellite){
      const study=document.createElement('button');
      study.id='starSatelliteStudy';
      study.textContent=view.labBlock||(b.id==='diamond'?'晶光之境　·　转动光源　↗':b.id==='gold'?'黄金世界　·　对照证据　↗':'卫星调查　·　对照证据　↗');
      study.disabled=!!view.labBlock;
      study.onclick=()=>view.menu('research',b.id==='gold'||b.id==='diamond'?b.id:'satellites');
      sites.append(study);
    }
  }
  guide.onclick=()=>{
    const open=destinations.hidden;
    if(open){clearSelection();waypointMode(false)}
    showGuide(open);paint();
  };
  $('starFog').onclick=()=>{
    fog=!fog;
    $('starFog').setAttribute('aria-pressed',String(fog));
    if(!destinations.hidden)showGuide(true);
    displayCard();paint();
  };
  function description(b) {
    const state=d.info(b.id);
    if(state.scanned)return profile(b).access;
    return state.landed?'已着陆 · 未扫描':'未扫描';
  }
  const hideHint=()=>hint.hidden=true;
  function tooltip(b,x,y){
    if(!view || !results.hidden || touches.size) return;
    hint.textContent=bodyName(b)+'　'+gap(b)+'　·　'+description(b);
    hint.hidden=false;
    hint.style.left=clamp(x+14,8,w-hint.offsetWidth-8)+'px';
    hint.style.top=(y>92?y-hint.offsetHeight-20:y+25)+'px';
  }
  function fillResults(){
    const q=search.value.trim().toUpperCase().replace(/[\s·-]/g,'');
    if(!wide())showGuide(false);
    results.replaceChildren();
    for(const b of bodies){
      if(!allowed(b) || ![d.code(b.id),bodyName(b)].some(s=>s.toUpperCase().replace(/[\s·-]/g,'').includes(q)))continue;
      const row=document.createElement('button');
      row.dataset.body=b.id;
      const title=document.createElement('span'),note=document.createElement('span');
      title.textContent=bodyName(b);
      note.textContent=(d.info(b.id).scanned||resolved(b)?d.code(b.id):'未扫描')+'　'+gap(b);
      row.append(title,note);
      row.onclick=()=>{pick(b);$('starDetails').focus({preventScroll:true})};
      results.append(row);
    }
    if(q&&showRift()&&['断弦裂隙','星辰碎片'].some(name=>name.includes(q)))results.append(riftDoor('riftResult'));
    if(!results.childElementCount)results.textContent='没有匹配的编号或已知名称';
    results.hidden=false;results.scrollTop=0;hideHint();
  }
  function closeSearch(){
    results.hidden=true;search.value='';
    if(document.activeElement===search)search.blur();
  }
  function clearSelection(){
    selected=null;detail=false;card.hidden=true;delete card.dataset.body;
    delete panel.dataset.selected;hideHint();
  }
  function displayCard(){
    if(!selected)return;
    const b=selected,known=d.info(b.id);
    card.hidden=false;card.dataset.body=b.id;panel.dataset.selected=b.id;
    $('starName').textContent=bodyName(b);
    $('starDistance').textContent=gap(b)+'　 ΔY '+signed(b.position[1]-view.s.position[1]);
    const stage=view.research.sky.status(b.id)==='surveyed'?'已调查':'已定位';
    $('starStage').textContent=stage+' · '+(known.scanned ? d.code(b.id)+(stage===known.stage?'':' · '+known.stage) : description(b));
    if(b.satellite&&resolved(b))$('starStage').textContent=byId.get(b.parent).name+' · '+b.type+' · '+(known.scanned?'已扫描':'已定位');
    const portrait=$('starPortrait').getContext('2d');
    portrait.clearRect(0,0,240,160);glyph(portrait,b,120,80,!veiled(b)&&b.kind==='giant'?45:54);
    showSites(b);
    const others=$('starMembers');
    others.replaceChildren();
    for(const n of groups.get(b.group)){
      if(n===b || !allowed(n))continue;
      const el=document.createElement('button');
      el.dataset.body=n.id;el.textContent=(resolved(n)?'':'同组 · ')+bodyName(n);
      el.onclick=()=>pick(n,detail);
      others.append(el);
    }
    others.classList.toggle('cluster',others.childElementCount>1);
    $('starMark').textContent=b.id===view.pin?'取消标记':'标记航向';
    $('starDetails').textContent=detail?'收起':'详情';
    $('starDetails').setAttribute('aria-expanded',String(detail));
    facts.hidden=!detail;facts.replaceChildren();
    if(detail){
      const line=(str,cls='')=>{const row=document.createElement('div');row.className=cls;row.textContent=str;facts.append(row)};
      if(known.scanned){
        const p=profile(b);
        line(p.type+'　·　'+p.access,'arAccess');line(p.fact);
      }else{
        if(known.landed)line('已确认可降落','arAccess');
        line('接近并对准目标，按住扫描 0.8 秒。');
      }
      if(known.landed||known.samples||known.observations){
        line([known.landed?'已着陆':'',known.samples?'样本区域 '+known.samples:'',
          known.observations?'沿途观测 '+known.observations:''].filter(Boolean).join('　'),'arMeta');
        for(const e of d.evidence) {
          if(e.id!==b.id || e.type!=='sample')continue;
          line('◆ '+e.site+'　'+e.lat.toFixed(1)+'° / '+e.lon.toFixed(1)+'°','arMeta');
        }
      }
      // Angular size is observable from range alone. The reference stays local
      // to this flight, gives no research points and does not reveal geology.
      if(b.kind==='rock'){
        const range=distance(b.position,view.s.position);
        if(range>=45 && range<=1500){
          const diameter=360/Math.PI*Math.asin(b.radius/range);
          const button=document.createElement('button');
          button.id='measureDisk';
          const reference=angularBaseline?.id===b.id?angularBaseline:null;
          line('视直径 '+diameter.toFixed(2)+'°'+(reference?
            '　是上次的 '+(diameter/reference.diameter).toFixed(2)+' 倍':''),'arAccess');
          if(reference)line('上次 '+reference.diameter.toFixed(2)+'°　·　相距 '+Math.round(reference.range)+' u','arMeta');
          button.textContent=reference?'更新对照读数':'记下读数，近些再比较';
          button.onclick=()=>{
            angularBaseline={id:b.id,diameter,range};
            displayCard();
          };
          facts.append(button);
        }
      }
      const last=view.research?.latestFlyby;
      if(last?.id===b.id && view.flightLab?.mapped){
        line('偏转 '+last.turn.toFixed(1)+'°　最近高度 '+last.height.toFixed(2)+' u','arMeta');
        const button=document.createElement('button');
        button.id='markIngress';
        button.textContent='标定上次入射点';
        button.onclick=()=>{
          const p=view.flightLab.mark(last.entry.position,last.entry.velocity);
          if(p)button.textContent='◇ 航点 '+p.number+'　可在仪器内对准';
          paint();
        };
        facts.append(button);
      }
      if(known.scanned && b.radius && view.forecast.length){
        const nearest=Math.min(...view.forecast.map(p=>distance(p,b.position)-elevationAt(b,p)))-contactRadius(b);
        line('滑行预测 · 最近距离 '+Math.max(0,nearest).toFixed(1)+' u','arMeta');
      }
    }
    card.scrollTop=0;
  }
  function pick(b,expanded=false){
    waypointMode(false);
    showGuide(false);closeSearch();hideHint();selected=b;detail=expanded;d.see(b.id);displayCard();
    const x=X(b.position),y=Z(b.position),r=card.getBoundingClientRect();
    if(x<28||y<80||x>w-28||y>h-72||(x>r.left-20&&y>r.top-20&&y<r.bottom+20)){
      center(b.position[0],b.position[2],true);
    }
    paint();
  }
  function freeArea(reserve){
    const top=$('starBar').offsetHeight+16;
    let right=w, bottom=h-$('starDock').offsetHeight-28;
    if(reserve&&!card.hidden){
      const r=card.getBoundingClientRect();
      if(r.width>w*.7)bottom=r.top-4;
      else right=r.left-8;
    }
    const left=wide()&&!destinations.hidden?destinations.getBoundingClientRect().right:0;
    return {width:right-left,height:Math.max(80,bottom-top),x:(right+left)/2,y:(top+bottom)/2};
  }
  function center(x,z,reserve=false){
    const box=freeArea(reserve);
    cx=x-(box.x-w/2)/scale;cz=z-(box.y-h/2)/scale;
  }
  function bounds(points){
    const xs=points.map(p=>p[0]),zs=points.map(p=>p[2]);
    const x0=Math.min(...xs),z0=Math.min(...zs),x1=Math.max(...xs),z1=Math.max(...zs);
    return {x:(x0+x1)/2,z:(z0+z1)/2,width:x1-x0,height:z1-z0};
  }
  function overview(){
    closeSearch();clearSelection();group=null;lastTap=null;
    showGuide(wide()&&!plotting);
    const list=bodies.filter(allowed);
    const box=freeArea(false),area=bounds([...list.map(b=>b.position),view.s.position]);
    const cluster=view.system.planets.length>1;
    base=scale=Math.min((box.width-Math.min(box.width*.27,248))/Math.max(cluster?165:240,area.width),
      (box.height-Math.min(box.height*.32,108))/Math.max(cluster?126:170,area.height));
    center(area.x,area.z);
    ox=cx;oy=cz;
    paint();
  }
  function focus(){
    if(!selected)return;
    group=selected.group;detail=true;displayCard();hideHint();
    const area=bounds(groups.get(group).filter(allowed).map(b=>b.position)),box=freeArea(true);
    scale=Math.max(base*2.1,Math.min((box.width*.71)/Math.max(88,area.width*1.6),
      (box.height*.69)/Math.max(74,area.height*1.6)));
    center(area.x,area.z,true);paint();
  }
  function zoom(factor,x,y){
    const box=freeArea(!!selected);
    x??=box.x;y??=box.y;
    const next=clamp(scale*factor,base*.45,Math.max(48,base*120));
    cx+=(x-w/2)*(1/scale-1/next);
    cz+=(y-h/2)*(1/scale-1/next);
    scale=next;
    if(scale<base*1.45)group=null;
    hideHint();paint();
  }
  function pan(dx,dy){
    cx-=dx/scale;cz-=dy/scale;hideHint();
  }
  search.onfocus=search.oninput=search.onclick=fillResults;
  search.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter'||e.key==='ArrowDown'){
      e.preventDefault();
      const first=results.querySelector('button');
      if(e.key==='Enter')first?.click();else first?.focus();
    }else if(e.key==='Escape'){e.preventDefault();closeSearch();map.focus()}
  };
  results.onkeydown=e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      if(e.key==='ArrowDown')e.target.nextElementSibling?.focus();
      else (e.target.previousElementSibling||search).focus();
    }
  };
  filter.onchange=overview;
  $('starShowAll').onclick=()=>{filter.value='all';overview()};
  $('starDetails').onclick=()=>{detail=!detail;displayCard();if(group)center(selected.position[0],selected.position[2],true);paint()};
  $('starDismiss').onclick=()=>{clearSelection();paint();map.focus()};
  $('starMark').onclick=()=>mark(selected.id===view.pin?null:selected.id);
  $('starFocus').onclick=focus;
  $('globalMap').onclick=overview;
  $('localMap').onclick=()=>{
    clearSelection();closeSearch();showGuide(false);group=null;
    scale=Math.max(scale,base*3.6);
    center(view.s.position[0],view.s.position[2]);paint();
  };
  $('starOut').onclick=()=>zoom(.8);$('starIn').onclick=()=>zoom(1.25);
  panel.addEventListener('pointerdown',e=>{
    if(!e.target.closest('#starFinder')) closeSearch();
  });
  panel.addEventListener('focusout',e=>{
    if(!e.relatedTarget?.closest('#starFinder')) results.hidden=true;
  });
  $('panel').addEventListener('keydown',e=>{
    if(!view||deep.active||e.defaultPrevented||e.ctrlKey||e.metaKey||e.isComposing||e.target===search||e.target===filter)return;
    if(e.key==='0')overview();
    else if(['+','=','-'].includes(e.key))zoom(e.key==='-'?.8:1.25);
    else if(e.key.startsWith('Arrow')){
      pan(({ArrowRight:-60,ArrowLeft:60})[e.key]??0,({ArrowUp:60,ArrowDown:-60})[e.key]??0);
      paint();
    }else return;
    e.preventDefault();
  });
  field.addEventListener('wheel',e=>{
    if(e.ctrlKey)return;
    e.preventDefault();
    zoom(Math.exp(-clamp(e.deltaY,-110,110)*.003),e.clientX,e.clientY);
  },{passive:false});
  function midpoint(){
    const [a,b]=touches.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(a.x-b.x,a.y-b.y)};
  }
  field.onpointerdown=e=>{
    if(e.button!==0 || touches.size>=2)return;
    if(!touches.size)dragged=false;else dragged=true;
    touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    field.setPointerCapture(e.pointerId);hideHint();
  };
  field.onpointermove=e=>{
    const p=touches.get(e.pointerId);
    if(!p)return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(!dragged && Math.hypot(dx,dy)<5)return;
    dragged=true;field.classList.add('dragging');
    if(touches.size===2){
      const old=midpoint();
      p.x=e.clientX;p.y=e.clientY;
      const next=midpoint();
      pan(next.x-old.x,next.y-old.y);
      zoom(next.span/Math.max(old.span,1),next.x,next.y);
    }else{
      p.x=e.clientX;p.y=e.clientY;
      pan(dx,dy);paint();
    }
  };
  function up(e) {
    if(!touches.delete(e.pointerId))return;
    if(!touches.size)field.classList.remove('dragging');
    if(dragged||e.type!=='pointerup')return;
    if(plotting){
      const lab=view.flightLab;
      const x=cx+(e.clientX-w/2)/scale,z=cz+(e.clientY-h/2)/scale;
      const near=lab.waypoints.points.find(p=>Math.hypot(X(p.position)-e.clientX,Z(p.position)-e.clientY)<10);
      const leg=nearestLeg(view.trail,x,z,20/scale);
      if(near)lab.waypoints.select(near);
      const point=near||(leg&&lab.mark(leg.position,leg.heading));
      if(point)waypointMode(false,'◇ 航点 '+point.number+' · 仪器内对准');
      else waypointMode(true,'请点击青线 · 取消');
      paint();return;
    }
    const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-body]');
    // In compact overviews a pair of 44px touch areas can overlap. Resolve
    // against the projected centres, preserving the full text as a tap target.
    let id=el&&nodes.contains(el)?el.dataset.body:null;
    let best=22;
    for(const [key,button] of buttons){
      if(!button.isConnected)continue;
      const p=byId.get(key).position;
      const dist=Math.hypot(e.clientX-X(p),e.clientY-Z(p));
      if(dist<best){best=dist;id=key;}
    }
    if(id)choose(id,e.timeStamp);
    else {clearSelection();paint()}
  }
  field.onpointerup=field.onpointercancel=field.onlostpointercapture=up;
  function choose(id,time){
    const twice=lastTap?.id===id && time-lastTap.time<390;
    lastTap=twice?null:{id,time};
    pick(byId.get(id));
    if(twice)focus();
  }
  function marker(b) {
    if(buttons.has(b.id))return buttons.get(b.id);
    const el=document.createElement('button');
    el.dataset.body=b.id;
    const label=document.createElement('span');
    el.append(label);
    // Pointer gestures are resolved on release. Keyboard activation and
    // screen-reader clicks take the same selection path without a drag.
    el.onclick=e=>{if(!e.detail)choose(b.id,e.timeStamp)};
    el.onpointerenter=e=>{if(e.pointerType==='mouse')tooltip(b,e.clientX,e.clientY)};
    el.onpointerleave=el.onblur=hideHint;
    el.onfocus=()=>{if(el.matches(':focus-visible'))tooltip(b,X(b.position),Z(b.position))};
    buttons.set(b.id,el);return el;
  }
  function circle(x,y,r,color,weight=1){
    ctx.beginPath();ctx.arc(x,y,r,0,tau);
    ctx.lineWidth=weight;ctx.strokeStyle=color;ctx.stroke();
  }
  function arcPath(points,color) {
    let pen=false;
    ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=1.65;
    for(const p of points){
      if(!p){pen=false;continue}
      if(pen)ctx.lineTo(X(p),Z(p));else ctx.moveTo(X(p),Z(p));
      pen=true;
    }
    ctx.stroke();
  }
  function grid(){
    const goal=92/scale,unit=10**Math.floor(Math.log10(goal));
    const size=unit*[1,2,5,10].find(v=>v*unit>=goal);
    const step=size*scale;
    const startX=(w/2-cx*scale)%step,startY=(h/2-cz*scale)%step;
    ctx.lineWidth=.7;ctx.strokeStyle='#8cc3ed17';ctx.beginPath();
    for(let x=startX;x<w;x+=step){ctx.moveTo(x,0);ctx.lineTo(x,h)}
    for(let y=startY;y<h;y+=step){ctx.moveTo(0,y);ctx.lineTo(w,y)}
    ctx.stroke();
    ctx.strokeStyle='#96c1db44';ctx.beginPath();
    for(let x=startX;x<w;x+=step) for(let y=startY;y<h;y+=step){
      ctx.moveTo(x-2.5,y);ctx.lineTo(x+2.5,y);ctx.moveTo(x,y-2.5);ctx.lineTo(x,y+2.5);
    }
    ctx.stroke();
    const factor=step>146?4:2;
    $('starScale').querySelector('span').textContent=Number((size/factor).toPrecision(3))+' u';
    $('starScale').querySelector('i').style.width=step/factor+'px';
  }
  // Concentric distances are projected XZ separations, never flight times
  // or invented routes. Keep the unobstructed plain chart available too.
  function rangeRings(){
    if(!fog||scale>=base*1.45||h<480||w<620)return;
    const x=X(view.s.position),y=Z(view.s.position);
    const goal=Math.max(120,Math.min(w,h)*.135)/scale,unit=10**Math.floor(Math.log10(goal));
    const interval=unit*[1,2,5,10].find(n=>unit*n>=goal);
    const angle=x>w*.6?Math.PI*1.12:y<h*.45 ? .12*Math.PI:-.12*Math.PI;
    const dx=Math.cos(angle),dy=Math.sin(angle);
    ctx.save();ctx.translate(x,y);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='11px ui-monospace,monospace';
    for(let i=1;i<=8;i++){
      const r=interval*scale*i;
      if(r>Math.hypot(Math.max(x,w-x),Math.max(y,h-y)))break;
      ctx.strokeStyle='#a2dfff36';ctx.lineWidth=.8;ctx.setLineDash([3,6]);
      ctx.beginPath();ctx.arc(0,0,r,0,tau);ctx.stroke();ctx.setLineDash([]);
      ctx.beginPath();ctx.strokeStyle='#9bcffb64';
      for(let j=0;j<72;j++){
        const a=j*tau/72,u=Math.cos(a),v=Math.sin(a),s=j%3?2:5;
        ctx.moveTo(u*r,v*r);ctx.lineTo(u*(r+s),v*(r+s));
      }
      ctx.stroke();
      const px=dx*r,py=dy*r;
      if(y+py>102&&y+py<h-80){
        ctx.fillStyle='#09182bc4';ctx.fillRect(px-30,py-8,60,16);
        ctx.fillStyle='#8fbad5';ctx.fillText(interval*i+' u',px,py);
      }
    }
    ctx.restore();
  }
  function orbital(b,x,y,r){
    if(scale<base*1.45)return;
    ctx.setLineDash([3,6]);circle(x,y,b.scanRange*scale,'#b6e6ff58');ctx.setLineDash([]);
    if(veiled(b))return;
    if(b.kind==='belt'){
      const p=byId.get(b.parent).position;
      circle(X(p),Z(p),distance(b.position,p)*scale,b.color+'55',Math.min(12,b.visualRadius*scale));
    }
    if(b.kind==='nebula')circle(x,y,b.visualRadius*scale,b.color+'77');
    if(b.rings){
      const n=b.axis,norm=Math.hypot(...n);
      for(const edge of b.rings){
        const size=Math.max(r,b.radius*scale)*edge;
        ctx.beginPath();ctx.ellipse(x,y,size,size*Math.abs(n[1])/norm,Math.atan2(-n[0],n[2]),0,tau);
        ctx.strokeStyle=b.color+'88';ctx.lineWidth=1;ctx.stroke();
      }
    }
    if(landable(b))circle(x,y,Math.max(r+3,contactRadius(b)*scale),'#86ffdd',1.5);
  }
  function contacts(){
    const list=[],individual=scale>=base*1.55;
    for(const [id,g] of groups){
      const choices=g.filter(allowed);
      if(!choices.length)continue;
      const single=choices.find(b=>b===selected)??choices.find(b=>b.id===view.pin)??choices[0];
      const spread=(individual||view.system.id!=='home') && choices.every((b,i)=>choices.slice(i+1).every(o=>
        Math.hypot(X(o.position)-X(b.position),Z(o.position)-Z(b.position))>=(view.system.planets.length>1?35:48)));
      const visible=group===id || spread ? choices : [single];
      for(const b of visible){
        const x=X(b.position),y=Z(b.position);
        const size=w<540||h<460?11:Math.min(22,Math.max(16,h/52));
        const r=veiled(b)?size*.88:Math.max(size*(b.kind==='lens'?1.24:1),b.radius*scale);
        orbital(b,x,y,r);
        if(x<-r*2||x>w+r*2||y<-r*2||y>h+r*2)continue;
        list.push({b,x,y,r,n:choices.length-visible.length});
      }
    }
    for(const a of list){
      // Keep the original coordinates and hit area, reduce just the artwork.
      const sep=Math.min(...list.filter(m=>m!==a).map(m=>Math.hypot(a.x-m.x,a.y-m.y)));
      if(!individual&&sep<50)a.r=Math.min(a.r,Math.max(5,sep*.41));
      a.crowded=sep<23;
    }
    return list;
  }
  // Keep the first landing and one sample per surveyed region on the same
  // XZ projection, even when the planet glyph is enlarged for readability.
  function surfaceMarks(b,x,y,r) {
    const state=d.info(b.id);
    if(!state.landed && !state.samples)return;
    for(const e of d.evidence){
      if(e.id!==b.id)continue;
      if(e.type==='land' && e.position){
        const dx=e.position[0]-b.position[0],dz=e.position[2]-b.position[2];
        const len=Math.hypot(dx,e.position[1]-b.position[1],dz);
        // Keep legacy reference-sphere landings alongside raised sites.
        const h=len-contactRadius(b);
        if(Math.abs(h)>.2 && Math.abs(h-elevationAt(b,e.position))>.2)continue;
        const u=x+r*dx/len,v=y+r*dz/len;
        circle(u,v,6,'#05182e',4);circle(u,v,6,'#9affd7',2);
      }else if(e.type==='sample'){
        const u=x+r*e.normal[0],v=y+r*e.normal[2];
        ctx.save();ctx.translate(u,v);ctx.rotate(Math.PI/4);
        ctx.fillStyle='#ffdb91';ctx.strokeStyle='#07152c';ctx.lineWidth=1.5;
        ctx.fillRect(-3,-3,6,6);ctx.strokeRect(-3,-3,6,6);ctx.restore();
      }
    }
  }
  function layout(list,sx,sy){
    // All coordinates and collision checks here are in CSS pixels, including
    // the ship and the click area of each label. Never shift a world centre.
    const live=new Set(),occupied=list.map(m=>[m.x,m.y,m.r+6,m.r+6]);
    occupied.push([sx,sy,13,13]);
    const small=w<540||h<440;
    for(const {b,x,y,r,n,crowded} of list){
      const el=marker(b),label=el.firstElementChild;
      const pin=b.id===view.pin,chosen=selected===b;
      const name=(pin?'◆ ':'')+bodyName(b)+(n?'  +'+n:'')+
        (landable(b)&&!small?'  ·  可降落':'');
      el.dataset.veiled=String(veiled(b));
      el.classList.toggle('crowded',crowded);
      if(label.textContent!==name)label.textContent=name;
      el.setAttribute('aria-label',name+'，'+gap(b)+'，'+description(b));
      el.setAttribute('aria-pressed',String(chosen));
      el.classList.toggle('pinned',pin);
      el.classList.toggle('catalogued',d.info(b.id).scanned);
      el.style.left=x+'px';el.style.top=y+'px';
      el.style.width=el.style.height=Math.max(44,2*r)+'px';
      if(!el.isConnected)nodes.append(el);
      live.add(b.id);
      const spread=Math.min(88,r*(b.rings?1.72:1.15));
      if(pin||chosen) {
        ctx.setLineDash([6,5]);circle(x,y,r+10,pin?'#ffdb91':'#abf9ff',1.5);ctx.setLineDash([]);
      }
      if(landable(b)&&scale<base*1.45&&!crowded){
        circle(x,y,r+4,'#8df4dc91',1.3);
        ctx.save();ctx.translate(x,y);
        ctx.strokeStyle='#96ffde';ctx.lineWidth=2;ctx.beginPath();
        ctx.arc(0,0,r+4,Math.PI*.37,Math.PI*.63);ctx.stroke();ctx.restore();
      }
      glyph(ctx,b,x,y,r);
      if(scale>=base*1.45)surfaceMarks(b,x,y,r);
      const half=label.offsetWidth/2,side=x>w/2?-1:1;
      const offset=spread+half+(small?7:13),above=r+18;
      let found=false;
      const offsets=small?[[0,above],[0,-above]]:[];
      offsets.push([side*offset,0],[-side*offset,0],[0,above],[0,-above]);
      for(let i=1;i<=5;i++)for(const s of [side,-side]) offsets.push([s*offset,24*i],[s*offset,-24*i]);
      for(const [a,k] of offsets){
        const u=clamp(x+a,half+7,w-half-7),v=y+k;
        if(v<28||v>h-35||occupied.some(([px,py,pw,ph])=>Math.abs(px-u)<pw+half+3&&Math.abs(py-v)<ph+12))continue;
        if(Math.abs(u-x)>half+spread+4 || Math.abs(v-y)>above+2){
          const endX=clamp(x,u-half,u+half),endY=clamp(y,v-10,v+10);
          const angle=Math.atan2(endY-y,endX-x);
          ctx.strokeStyle=veiled(b)?'#95d5ff80':b.color+'87';ctx.lineWidth=.85;ctx.beginPath();
          ctx.moveTo(x+r*Math.cos(angle),y+r*Math.sin(angle));ctx.lineTo(endX,endY);ctx.stroke();
        }
        label.style.left='calc(50% + '+(u-x)+'px)';
        label.style.top='calc(50% + '+(v-y)+'px)';
        occupied.push([u,v,half,11]);found=true;break;
      }
      label.style.visibility=found?'visible':'hidden';
    }
    for(const [id,el] of buttons)if(!live.has(id))el.remove();
  }
  function paint(){
    if(!view||!w||!h)return;
    const local=scale>=base*1.45;
    map.dataset.scale=scale;
    map.dataset.mode=local?'local':'global';
    map.dataset.group=group??'';
    sky(ctx,w,h,(ox-cx)*scale*.032,(oy-cz)*scale*.032);
    if(view.system.id==='gloam'){
      const p=byId.get('gloam').position;
      ctx.save();ctx.globalAlpha=.38;
      dustLane(ctx,[X(p),Z(p)],Math.min(105*scale,w*.42,h*.45),false);
      ctx.restore();
    }
    if(fog){
      drawFog??=createFog();
      drawFog(ctx,w,h,X,Z,scale,view,bodies.filter(b=>(b.system??'home')===view.system.id&&known(b)));
    }
    grid();rangeRings();
    if(local&&showRift()&&scale>1.1){
      ctx.save();
      ctx.setLineDash([4,3]);
      arcPath(riftPaths.wide,'#ffc576af');arcPath(riftPaths.narrow,'#74ede5af');
      ctx.setLineDash([]);
      for(const p of [riftEntry,riftExit])circle(X(p),Z(p),3,'#d2eaff',1);
      ctx.restore();
    }
    arcPath(view.trail,'#76eaecbe');
    const flyby=local && view.research?.latestFlyby;
    if(flyby && allowed(byId.get(flyby.id))){
      const first=view.research.evidence.find(r=>r.tech==='N2');
      if(first&&first!==flyby){
        ctx.setLineDash([3,4]);arcPath(first.trace,'#e6b9f6ae');ctx.setLineDash([]);
      }
      arcPath(flyby.trace,'#e4a1fc');
      const p=flyby.entry.position;
      circle(X(p),Z(p),5,'#f9cbff',2);
    }
    if(view.predict||local){
      ctx.setLineDash([6,4]);arcPath(view.forecast,'#ffd184');ctx.setLineDash([]);
    }
    const list=contacts(),s=view.s;
    const x=X(s.position),y=Z(s.position);
    layout(list,x,y);
    if(view.flightLab?.mapped){
      if(plotting)arcPath(view.trail,'#7fffe9');
      const {points,current}=view.flightLab.waypoints;
      for(const p of points){
        const u=X(p.position),v=Z(p.position);
        ctx.save();ctx.translate(u,v);ctx.rotate(Math.PI/4);
        ctx.lineWidth=3;ctx.strokeStyle='#061425';ctx.strokeRect(-6,-6,12,12);
        ctx.lineWidth=1.8;ctx.strokeStyle=p===current?'#ffe09c':'#83e5ee';ctx.strokeRect(-6,-6,12,12);
        ctx.restore();
      }
    }
    const off=x<0||x>w||y<0||y>h;
    if(!off){
      ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(s.forward[0],-s.forward[2]));
      ctx.beginPath();ctx.moveTo(0,-11);ctx.lineTo(8,9);ctx.lineTo(0,5);ctx.lineTo(-8,9);ctx.closePath();
      ctx.lineWidth=3;ctx.strokeStyle='#061024';ctx.stroke();ctx.fillStyle='#fff';ctx.fill();ctx.restore();
    }
    $('legend').textContent=(off?'飞船在图外':'白箭 · 船首')+'　青线 · 航迹'+
      (view.predict||local?'　金线 · 8 秒预测':'')+(local?'　虚线 · 扫描范围':'')+(flyby&&allowed(byId.get(flyby.id))?'　紫线 · 掠行记录':'')+
      (fog&&!local&&h>=480&&w>=620?'　同心圈 · 平面距离':'')+
      (local&&list.some(m=>landable(m.b))?'　青圈 · 可着陆':'')+
      (local&&list.some(m=>d.info(m.b.id).landed)?'　○ 着陆点':'')+
      (local&&list.some(m=>d.info(m.b.id).samples)?'　◆ 采样点':'');
    const nearby=bodies.filter(b=>(b.system??'home')===view.system.id);
    $('starStatus').textContent=(local?'局部':view.system.name)+'　/　已扫描 '+nearby.filter(b=>d.info(b.id).scanned).length+' / '+nearby.length;
    $('starEmpty').hidden=bodies.some(allowed);
    revision=d.revision;
  }
  function resize(){
    if(!view || !map.clientWidth || !map.clientHeight)return;
    if(w===map.clientWidth&&h===map.clientHeight&&!dirty)return;
    touches.clear();lastTap=null;field.classList.remove('dragging');
    const first=dirty;
    dirty=false;w=map.clientWidth;h=map.clientHeight;
    const dpi=clamp(window.devicePixelRatio||1,1.5,2);
    map.width=Math.round(w*dpi);map.height=Math.round(h*dpi);
    ctx.setTransform(map.width/w,0,0,map.height/h,0,0);
    if(first||!selected && scale===base)overview();
    else if(group && selected)focus();
    else paint();
  }
  const observer=new ResizeObserver(resize);
  observer.observe(map);
  function refresh(){
    if(deep.active)deep.refresh();
    if(!view||revision===d.revision)return;
    if(selected&&!allowed(selected))clearSelection();
    if(!results.hidden)fillResults();
    if(!destinations.hidden)showGuide(true);
    displayCard();paint();
  }
  window.addEventListener('storage',refresh);
  function close(){
    deep.close();
    view=null;touches.clear();lastTap=null;field.classList.remove('dragging');
    waypointMode(false);
    closeSearch();clearSelection();
  }
  function open(data){
    view={...data,system:systemAt(data.s.position)};filter.value='all';dirty=true;
    waypointMode(false);
    sky??=starfield();
    resize();
  }
  return {open,observe,close,dispose(){
    deep.dispose();
    observer.disconnect();window.removeEventListener('storage',refresh);
  }};
}
