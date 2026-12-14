import {flightGalaxy as galaxy,flightSystems as systems} from './catalog.mjs';
import {chartArt,starfield} from './stellar-art.mjs';
import {stationRules,studyReward} from './outposts.mjs';

const {period,capacity,lot,limit,upgradeCost,studyCost}=stationRules;

const $=id=>document.getElementById(id);
const world=id=>galaxy.find(b=>b.id===id);
const title=s=>s.world+' · '+s.name;
const pct=n=>Math.min(100,Math.max(0,Math.round(100*n)));
const disabled=when=>when?' disabled':'';
const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';

// A cutaway of the station's dome, antenna, panel rack and extraction rig.
// All paint servers are scoped to the single illustration on this desk.
const station=`<svg class="postDrawing" viewBox="0 0 312 174" aria-hidden="true">
  <defs>
    <linearGradient id="opShell"><stop stop-color="#94b5cd"/><stop offset=".42" stop-color="#ebfafb"/><stop offset=".68" stop-color="#8aa9bd"/><stop offset="1" stop-color="#344861"/></linearGradient>
    <linearGradient id="opSide" x1="0" y1="0" x2=".4" y2="1"><stop stop-color="#6b8fa7"/><stop offset="1" stop-color="#17283f"/></linearGradient>
    <radialGradient id="opGlass" cx=".32" cy=".28" r=".76"><stop stop-color="#edfffe"/><stop offset=".15" stop-color="#83e3f9"/><stop offset=".7" stop-color="#2d839d"/><stop offset="1" stop-color="#12365a"/></radialGradient>
    <pattern id="opCells" width="12" height="10" patternUnits="userSpaceOnUse"><rect width="12" height="10" fill="#244b86" stroke="#9bbfe5" stroke-width=".8"/></pattern>
  </defs>
  <ellipse cx="152" cy="134" rx="144" ry="30" stroke="currentColor" stroke-opacity=".37" stroke-dasharray="3 7" />
  <ellipse cx="155" cy="134" rx="114" ry="19" fill="#020b19" fill-opacity=".65" stroke="currentColor" stroke-opacity=".22"/>
  <path stroke="#557691" stroke-width="5" d="M154 126h56l25-12M137 121H70l-14 12M238 125l19 15"/>
  <g fill="#293f55" stroke="#8ba9b9" stroke-width="2">
    <path d="M79 133V44l-8 86h15l-7-86m-6 53 11 11-12 10 13 11M79 54V15"/>
    <path d="M90 40q-9 28-25-5z" fill="url(#opShell)" transform="rotate(-36 79 44)"/>
    <path d="M75 45 65 28"/>
  </g>
  <circle cx="79" cy="15" r="8" fill="#ffd789" opacity=".14"/><circle cx="79" cy="15" r="2.4" fill="#ffdb8e"/>
  <path d="M99 137h82l-8-9h-66z" fill="#26394c" stroke="#6f91ac"/>
  <path d="M108 119l-8 16m70-16 8 16" stroke="#a2b8ce" stroke-width="7"/>
  <path d="M94 88q46 12 92 0v32q-46 15-92 0z" fill="url(#opShell)" stroke="#24394e"/>
  <path d="M94 114q46 12 92 0v8q-46 11-92 0z" fill="#ffaf54"/>
  <path d="M94 91a46 45 0 0 1 92 0q-46 12-92 0" fill="url(#opGlass)" stroke="#b2ebfc" stroke-width="2"/>
  <path d="M100 71q41 16 80 0M140 46q-26 11-24 49m24-49q26 11 24 49m-24-47v48" stroke="#d4f6ff" opacity=".7"/>
  <path d="M94 93q46 12 92 0" stroke="#162f4f" stroke-width="6"/>
  <rect x="130" y="103" width="20" height="26" rx="4" fill="#21374a" stroke="#4f6a7b"/>
  <path d="M135 108h10" stroke="#77dce7" stroke-width="3"/>
  <path d="M130 128h20l8 10h-36z" fill="url(#opSide)" stroke="#adcedf"/>
  <path d="M125 135h30m-28-4h26" stroke="#819bb4"/>
  <path d="M204 139l25-65 24 65M213 111h32l-28-14h21l-15-11h11m-24 38h39" stroke="#d18b45" stroke-width="4"/>
  <path d="M229 69v65" stroke="#9bb6c0" stroke-width="5"/>
  <path d="M223 118l12-4m-12 12 12-4m-12 12 12-4" stroke="#36516a" stroke-width="4"/>
  <path d="M221 62h16v19h-16z" fill="#ffc067" stroke="#ece7d7"/>
  <path d="M219 64h20m-9-5V43" stroke="#caddde" stroke-width="3"/>
  <path d="M45 137v-21m32 24v-19" stroke="#a7afbb" stroke-width="4"/>
  <path d="M28 102l67 5-11 25-72-5z" fill="url(#opCells)" stroke="#bbd4e6" stroke-width="2"/>
  <path d="M244 137v-19h28l9 5v16l-29 3z" fill="url(#opSide)" stroke="#7e9bad"/>
  <path d="M244 118l9 5h28m-28 0v18" stroke="#92b7cc"/><path d="M262 124v14" stroke="#e7ab63" stroke-width="5"/>
</svg>`;

// Group repeated stations into a single planet glyph for each star system.
// Only sites supplied by the simulation may appear here, including the
// current survey site when a deployment is in preparation.
function chart(){
  const canvas=$('postSky'),surface=canvas.getContext('2d'),art=chartArt();
  let stars,groups=[],lines=[],selected='';
  const layouts=[[],[[.5,.45]],[[.23,.60],[.77,.32]],
    [[.18,.62],[.5,.26],[.82,.62]],[[.22,.24],[.75,.24],[.26,.68],[.78,.68]]];
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h||$('outposts').hidden)return;
    const d=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
    const c=surface;c.setTransform(d,0,0,d,0,0);
    stars??=starfield();stars(c,w,h,0,0);
    if(!groups.length)return;
    const r=Math.max(8,Math.min(78,h*.18,w*.13)*(groups.length===1?1.45:groups.length===2?.88:.62));
    const points=layouts[groups.length]??groups.map((_,i)=>{
      const a=2*Math.PI*i/groups.length-Math.PI/2;
      return [.5+.39*Math.cos(a),.45+.32*Math.sin(a)];
    });
    const nodes=points.map(([x,y])=>[x*w,y*h]);
    const point=key=>nodes[groups.findIndex(g=>g.stations.some(s=>s.key===key))];
    const tau=2*Math.PI;
    // Put opposite directions on opposite arcs. Automated links without
    // cargo are dashed. The courier's position follows the frozen clock.
    for(const line of lines){
      const a=point(line.from),b=point(line.to);
      if(!a||!b||a===b)continue;
      const dx=b[0]-a[0],dy=b[1]-a[1],bend=Math.min(.24,h*.27/Math.hypot(dx,dy));
      const p=[(a[0]+b[0])/2+dy*bend,(a[1]+b[1])/2-dx*bend];
      const moving=line.duration>0;
      c.lineWidth=moving?2:1.5;c.setLineDash(moving?[]:[6,6]);
      c.strokeStyle=moving?'#ffc47d':'#7bdeed';
      c.beginPath();c.moveTo(...a);c.quadraticCurveTo(...p,...b);c.stroke();c.setLineDash([]);
      const margin=Math.min(.42,(r+17)/Math.hypot(dx,dy));
      const t=moving?margin+(1-2*margin)*(1-line.remaining/line.duration):.54, u=1-t;
      const pos=a.map((v,i)=>u*u*v+2*u*t*p[i]+t*t*b[i]);
      const dir=a.map((v,i)=>u*(p[i]-v)+t*(b[i]-p[i]));
      c.save();c.translate(...pos);c.rotate(Math.atan2(dir[1],dir[0]));
      c.fillStyle=moving?'#ffdfad':'#83dcec';c.shadowColor='#ffc070';c.shadowBlur=moving?8:0;
      c.beginPath();c.moveTo(8,0);c.lineTo(-6,-5);c.lineTo(-3,0);c.lineTo(-6,5);c.fill();c.restore();
    }
    groups.forEach((group,i)=>{
      const [x,y]=nodes[i],body=world(group.representative.id),color=body.color;
      c.strokeStyle=color+'42';c.lineWidth=1;c.beginPath();c.ellipse(x,y,r*1.96,r*.77,-.34,0,tau);c.stroke();
      art(c,body,x,y,r);
      c.beginPath();c.arc(x,y,r+5,0,tau);c.strokeStyle=selected===group.id?'#fdd193':color+'78';c.stroke();
      group.stations.forEach((s,j)=>{
        if(!s.level)return;
        const angle=-.78+j*tau/group.stations.length;
        c.beginPath();c.arc(x+(r+5)*Math.cos(angle),y+(r+5)*Math.sin(angle),s.level===2?4:3,0,tau);
        c.fillStyle='#f7f6e2';c.fill();
      });
      const button=$('postHubs').children[i];
      button.style.cssText='left:'+x+'px;top:'+y+'px;--radius:'+r+'px';
    });
  }
  new ResizeObserver(draw).observe(canvas);
  return (sites,key,shipments)=>{
    groups=systems.map(s=>{
      const stations=sites.filter(t=>t.system===s.id);
      return {id:s.id,name:s.name,stations,representative:stations.find(t=>t.key===key)??stations[0]};
    }).filter(g=>g.stations.length);
    selected=sites.find(s=>s.key===key)?.system;
    lines=sites.filter(s=>s.route&&!shipments.some(m=>m.from===s.key&&m.to===s.route))
      .map(s=>({from:s.key,to:s.route})).concat(shipments);
    $('postHubs').innerHTML=groups.map(g=>`<button data-hub="${g.representative.key}"
      aria-pressed="${selected===g.id}"><span>${g.name}</span></button>`).join('');
    draw();
  };
}

function deployment(candidate,hint){
  const sampled=candidate?.sample,measured=candidate?.section;
  const step=(met,name,note)=>`<li data-ready="${!!met}"><span>${met?'✓':'○'}</span><div><b>${name}</b><p>${note}</p></div></li>`;
  return `<div class="postHeading"><small>${candidate?candidate.systemName+'　/　'+candidate.world:'地表建设'}</small>
    <h2>${candidate?candidate.name:'部署科研站'}</h2></div>
    <p class="postLead">科研站自动开采${candidate?candidate.resource:'地标资源'}，离开星球后仍会工作。一级站每 ${period} 秒生产 1 份，最多存放 ${capacity} 份。</p>
    <ol class="postSteps">
      ${step(candidate,'抵达地标',candidate?title(candidate):'按 O 选地标降落，按 E 放下探测车。')}
      ${step(sampled,'采集当地资源',sampled?candidate.resource:'在地标附近停稳，按住 F 两秒。')}
      ${step(measured,'记录地形剖面',measured?'测线已归档':'驾驶探测车时按 N 测地形。')}
    </ol>
    <button id="postBuild" class="postMain"${disabled(!candidate||hint)}>部署科研站</button>
    <p>${hint||'免费部署，保留原有样本和剖面。'}</p>`;
}

function warehouse(s){
  const full=s.stock>=s.capacity;
  const count=Array.from({length:s.capacity},(_,i)=>`<i style="--fill:${i<s.stock?100:i===s.stock?pct(s.progress):0}%"></i>`).join('');
  return `<div class="postHeading">${station}
      <small>${s.systemName}　 /　${s.world}</small><h2>${s.name}</h2><b>${s.level} 级科研站</b></div>
    <div class="postRow"><h3>自动开采</h3><span>${s.period} 秒 / 份</span></div>
    <div class="postRow postStock"><b>${s.resource}</b><span><strong>${s.stock}</strong> / ${s.capacity}</span></div>
    <div class="postSlots">${count}</div>
    <p>${full?'本站已满，腾出空间后继续开采。':'下一份还需 '+Math.ceil((1-s.progress)*s.period)+' 秒'}</p>`;
}

const option=(s,key,extra='')=>`<option value="${s.key}"${s.key===key?' selected':''}>${title(s)}${extra}</option>`;
function transport(s,target,stations,shipments,duration){
  const find=k=>stations.find(t=>t.key===k);
  const routes=stations.filter(t=>t.system!==s.system);
  const out=shipments.find(m=>m.from===s.key);
  const orders=shipments.filter(m=>m.from===s.key||m.to===s.key);
  const link=find(s.route);
  const space=target?limit-(target.imports.find(x=>x.from===s.key)?.quantity??0):0;
  const stop=link&&link===target;
  const reason=out?'上批补给仍在航行':s.stock<lot?'本站库存不足 '+lot+' 份':space<lot?'收货站同源库存剩余空间不足':'';
  return `<section class="postSection">
    <div class="postRow"><h3>跨星系补给</h3><span>${target?'每批 '+lot+' 份 · '+Math.ceil(duration)+' 秒':'每批 '+lot+' 份'}</span></div>
    <select id="postDestination" aria-label="收货科研站"${disabled(!target)}>
      ${target?routes.map(t=>option(t,target.key)).join(''):'<option>暂无异星系科研站</option>'}</select>
    <div class="postButtons">
      <button id="postSend" class="postMain"${disabled(!target||reason)}>发出 ${lot} 份</button>
      <button id="postLink" aria-pressed="${!!stop}"${disabled(!target)}>${stop?'取消自动补给':link?'改送至此站':'开启自动补给'}</button>
    </div>
    <p>${!target?'在另一个星系部署科研站后，两站即可互送资源。':
      (link?'自动补给 → '+title(link)+'。':'自动补给会在备足 '+lot+' 份时发货。')+
      (reason?' '+reason+'。':'')}</p>
    <div id="postTraffic">${orders.map(m=>`<div data-from="${m.from}" data-to="${m.to}">
      <div class="postRow"><b>${m.from===s.key?'发往 '+title(find(m.to)):'来自 '+title(find(m.from))}</b><span>在途 · ${Math.ceil(m.remaining)} 秒</span></div>
      <div class="postTrack"><i style="width:${pct(1-m.remaining/m.duration)}%"></i></div>
      <p>${find(m.from).resource} × ${lot}　抵达后自动入库</p></div>`).join('')}</div></section>`;
}

function research(s,source,stations){
  const find=k=>stations.find(t=>t.key===k);
  const goods=s.imports.filter(g=>g.quantity>0);
  const upgraded=s.level>1,complete=upgraded&&s.studied;
  const choice=goods.map(g=>option(find(g.from),source?.from,' · '+find(g.from).resource)).join('');
  const action=(id,label,cost,done,from)=>`<div class="postRow postProject">
    <span>${done?'已用 '+find(from).resource+' · '+find(from).name:'本站 × '+cost+' ＋ 外来 × 1'}
      <b>${id==='postResearch'?'科研奖励 +'+studyReward+' TP':'产量和仓容翻倍'}</b></span>
    <button id="${id}"${disabled(done||!source||s.stock<cost)}>${done?'已'+(id==='postResearch'?'研究':'升级'):label}</button></div>`;
  return `<section class="postSection">
    <div class="postRow"><h3>外来库存</h3><span>每个来源上限 ${limit} 份</span></div>
    <div id="postCargo">${goods.length?goods.map(g=>`<div data-from="${g.from}" data-quantity="${g.quantity}" class="postRow">
      <span>${find(g.from).name} · ${find(g.from).resource}</span><b>${g.quantity} / ${limit}</b></div>`).join(''):
      complete?'<p>外来资源已用于升级与联合研究。</p>':'<p>暂无库存。选择异星系的站点，向本站发送资源。</p>'}</div>
    <select id="postSource" aria-label="消耗的外来资源来源"${disabled(!source||complete)}${complete?' hidden':''}>
      ${choice||'<option>等待外来资源</option>'}</select>
    ${action('postUpgrade','升至二级',upgradeCost,upgraded,s.upgradedFrom)}
    ${action('postResearch','联合研究',studyCost,s.studied,s.studiedFrom)}
    <p>${complete?'本站已完成升级和联合研究。':'每站可升级和研究各一次，消耗所选来源的外来资源。'}</p></section>`;
}

export function createOutpostDesk(network){
  const page=$('outposts');
  page.innerHTML=`<header>${icon('M3 20h18M5 20v-7a7 7 0 0 1 14 0v7M2 13h20M9 20v-4h6v4M12 6V2')}
    <h1>星际前哨</h1><small>ASTRA　/　OUTPOSTS</small>
    <span>已暂停 · 关闭面板后继续生产和运输</span></header>
    <div id="postLayout">
      <div id="postNetwork">
        <div id="postGraph">
          <canvas id="postSky" aria-hidden="true"></canvas>
          <div id="postHubs"></div><div id="postPreview"></div>
          <div id="postLegend"></div>
        </div>
        <div id="postFleet"><div class="postRow"><h3>科研站</h3><span id="postCounts"></span></div>
          <div id="postRoster" aria-label="科研站列表"></div></div>
      </div>
      <aside><div id="postWarning" hidden>存储不可用，前哨进度仅本次保留</div>
      <div id="postMessage" role="status"></div><div id="postDetail"></div></aside>
    </div>`;
  const detail=$('postDetail'),rail=$('postRoster'),message=$('postMessage'),draw=chart();
  let selected='',destination='',from='',busy=false,version=0;
  function render(reset=false){
    if(page.hidden)return;
    const stations=network.stations,flights=network.shipments;
    const candidate=network.buildSite;
    const sites=stations.slice();
    if(candidate&&!stations.some(s=>s.key===candidate.key))sites.unshift(candidate);
    if(!sites.some(s=>s.key===selected))selected=sites[0]?.key??'';
    const current=stations.find(s=>s.key===selected);
    const active=document.activeElement,focusId=active?.id;
    const detailTop=detail.scrollTop;
    const openSites=stations.filter(s=>s.system!==current?.system);
    const target=openSites.find(s=>s.key===destination)??openSites.find(s=>s.key===current?.route)??openSites[0];
    destination=current&&target?target.key:'';
    const goods=current?.imports.filter(g=>g.quantity>0)??[];
    const source=goods.find(g=>g.from===from)??goods[0];
    from=source?.from??'';
    $('postWarning').hidden=network.persistent;
    $('postCounts').textContent=stations.length+' 座已建　·　'+flights.length+' 批在途';
    const noStations=stations.length===0;
    $('postPreview').innerHTML=noStations?station:'';
    $('postLegend').textContent=noStations?'地表科研站　/　结构示意':
      flights.length?'橙色实线 · 在途补给':stations.some(s=>s.route)?'青色虚线 · 自动补给':'星系补给网';
    const accent=world(current?.id??candidate?.id)?.color??'#87e4de';
    page.style.setProperty('--accent',accent);
    rail.innerHTML=sites.map(s=>`<button data-post="${s.key}" aria-pressed="${s.key===selected}"
      style="--planet:${world(s.id).color}"><b>${s.name}</b>
      <span>${s.world}${network.here===s.key?' · 当前':''}</span>
      <strong>${s.level?s.stock+' / '+s.capacity:'建站'}</strong></button>`).join('');
    $('postFleet').hidden=!sites.length;
    draw(noStations?[]:sites,selected,flights);
    Object.assign(detail.dataset,{key:selected,level:current?.level??0,stock:current?.stock??0,
      capacity:current?.capacity??0,route:current?.route??'',studied:!!current?.studied});
    detail.innerHTML=current?warehouse(current)+
      transport(current,target,stations,flights,target?network.duration(selected,destination):0)+
      research(current,source,stations):deployment(candidate,network.buildHint);
    detail.scrollTop=reset?0:detailTop;
    const card=rail.querySelector('[aria-pressed=true]');
    if(reset&&card){
      // A keyboard shortcut initializes the desk before showModal().
      const reveal=()=>card.scrollIntoView({block:'nearest',inline:'nearest'});
      if($('panel').open)reveal();
      else requestAnimationFrame(reveal);
    }
    if(focusId&&$(focusId))$(focusId).focus({preventScroll:true});
    else if(active?.dataset?.post)card?.focus({preventScroll:true});
    else if(active?.dataset?.hub)$('postHubs').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  }
  function open(preferred){
    version++;message.textContent='';
    selected=preferred||network.here||network.buildSite?.key||'';
    destination=from='';
    render(true);
  }
  page.addEventListener('change',e=>{
    if(e.target.id==='postDestination')destination=e.target.value;
    else if(e.target.id==='postSource')from=e.target.value;
    else return;
    message.textContent='';render();
  });
  page.addEventListener('click',async e=>{
    const b=e.target.closest('button');
    if(!b||b.disabled||busy)return;
    const pick=b.dataset.post??b.dataset.hub;
    if(pick){open(pick);return}
    const commands={
      postBuild:()=>network.build(),
      postSend:()=>network.send(selected,destination),
      postLink:()=>network.link(selected,detail.dataset.route===destination?'':destination),
      postUpgrade:()=>network.upgrade(selected,from),
      postResearch:()=>network.study(selected,from)
    };
    if(!commands[b.id])return;
    const stamp=version;
    busy=true;
    try{
      const result=await commands[b.id]();
      if(stamp!==version||page.hidden||!$('panel').open)return;
      message.dataset.ok=result.ok;
      message.textContent=result.message;
      render(b.id==='postBuild');
    }finally{busy=false}
  });
  return {open,refresh(){if($('panel').open)render()}};
}
