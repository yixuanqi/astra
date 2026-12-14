import {flightSystems,flightGalaxy,systemAt,localTargets,satellites} from './catalog.mjs';
import {stageNames} from './survey.mjs';
import {transitPlan,readTransit} from './transit.mjs';
import {chartArt} from './stellar-art.mjs';

const $=id=>document.getElementById(id);
const tau=2*Math.PI;
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const tint={anomaly:'#bad7fa',candidate:'#ffcc83'};
const arms=['第一旋臂','第二旋臂','第三旋臂'];
const bodies=new Map(flightGalaxy.map(b=>[b.id,b]));
const home=flightSystems[0];
const icon=d=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
function random(seed){
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
}
function disk(c,x,y,r,fill){
  c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=fill;c.fill();
}
function glow(c,x,y,r,color){
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color);g.addColorStop(.36,color.slice(0,7)+'48');g.addColorStop(1,color.slice(0,7)+'00');
  c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);
}

// Schematic coordinates only. Hidden bodies, ranges, lights and actual
// bearings never participate in the backing image or the signal geometry.
function armPoint(arm,r,offset=0){
  const a=-.4+tau*arm/3+3.56*(r-.535)+offset;
  const x=r*Math.cos(a);
  return [x,.9*r*Math.sin(a)-.22*x];
}
const inner={home:[0,0],cinder:[-.24,.1],frost:[.24,.21],gloam:[.085,-.276]};
const slot=s=>s.generated?armPoint(s.arm,.535+.162*Math.floor(s.index/3)):inner[s.id];

// Bake the disk once when first opened. Clustered star populations follow
// the same three spiral arms as the stations, with darker lanes just inside.
function spiral(){
  const el=document.createElement('canvas'),c=el.getContext('2d'),r=random(52879);
  el.width=1500;el.height=1200;
  const spread=()=>r()+r()+r()-1.5;
  c.translate(750,600);c.scale(560,453);
  c.globalCompositeOperation='lighter';
  c.save();c.transform(1,-.22,0,.9,0,0);glow(c,0,0,1.21,'#23518a9e');c.restore();
  for(let arm=0;arm<3;arm++){
    for(let j=0;j<240;j++){
      const d=.08+r()*1.12,[x,y]=armPoint(arm,d,.07*spread());
      const strength=Math.min(1,(1.2-d)*2.9);
      c.globalAlpha=strength*(.035+.09*r());
      glow(c,x,y,.08+.165*r(),d<.37?'#ffd188':r()<.3?'#976af2':'#409fed');
    }
    // Star forming knots with pink emission regions and blue associations.
    for(let j=0;j<180;j++){
      const d=.18+r()*.935,[x,y]=armPoint(arm,d,.26*spread());
      const radius=.008+.048*r(),pink=r()<.2;
      c.globalAlpha=.18*r();glow(c,x,y,2*radius,pink?'#fc6f9f':'#70ceff');
      c.fillStyle=pink?'#f8bde0':'#b8dfff';
      c.globalAlpha=.24;
      for(let i=0;i<60;i++)c.fillRect(x+spread()*radius,y+spread()*radius,.002,.002);
    }
    c.globalCompositeOperation='source-over';
    for(let j=0;j<330;j++){
      const d=.1+r()*1.02,[x,y]=armPoint(arm,d,-.21+.09*spread()+.055*Math.sin(d*33));
      c.globalAlpha=.09+.32*r();glow(c,x,y,.02+.075*r(),'#03091b');
    }
    c.globalCompositeOperation='lighter';
    for(let i=0;i<19500;i++){
      const d=.045+r()*1.127,k=r();
      const [x,y]=armPoint(arm,d,spread()*(k>.78?1.5:.19+.48*k)+.04*Math.cos(59*d));
      const width=.001+r()**4*.003;
      c.globalAlpha=(.25+.72*r())*Math.min(1,(1.17-d)*3.25,d*1.78);
      c.fillStyle=d<.35?'#fdd5a2':k>.78?'#a398ba':'#b7deff';
      c.fillRect(x,y,width,width);
    }
  }
  c.save();c.transform(1.1,-.28,.11,.63,0,0);c.globalAlpha=.73;
  for(const d of [.54,.24,.115])glow(c,0,0,d,'#ffbf78');
  for(let j=0;j<4100;j++){
    const size=.001+r()**3*.0023;
    c.fillRect(.32*spread(),.32*spread(),size,size);
  }
  c.restore();
  return el;
}

function mapView(select,survey){
  const field=$('galaxyField'),canvas=$('galaxyCanvas'),c=canvas.getContext('2d');
  const buttons=new Map(),pointers=new Map();
  let diskArt,target,origin,zoom=1,panX=0,panY=0,drag=false;
  function paint(){
    const w=field.clientWidth,h=field.clientHeight;
    if(!w||!h||!target||$('galactic').hidden)return;
    diskArt??=spiral();
    const dp=Math.min(devicePixelRatio,2);
    if(canvas.width!==Math.round(w*dp)||canvas.height!==Math.round(h*dp)){
      canvas.width=Math.round(w*dp);canvas.height=Math.round(h*dp);
    }
    c.setTransform(dp,0,0,dp,0,0);
    c.fillStyle='#020717';c.fillRect(0,0,w,h);
    const rnd=random(9431);
    for(let n=0;n<1300;n++){
      const x=w*rnd(),y=h*rnd(),s=.3+rnd()**6*1.6;
      c.globalAlpha=.18+.66*rnd();
      c.fillStyle=n%6?'#bee5ff':'#ffe0b8';c.fillRect(x,y,s,s);
      if(s>1.75)glow(c,x,y,5,'#a9daff9d');
    }
    c.globalAlpha=1;
    const compact=w<620||h<490,mid=compact?19:23;
    const sx=Math.max(72,(w-2*mid)*.488)*zoom,sy=Math.max(53,(h-(compact?94:146))*.535)*zoom;
    panX=clamp(panX,-sx,sx);panY=clamp(panY,-sy,sy);
    const x0=w*.5+panX,y0=h*.5+panY;
    const xy=s=>{const [x,y]=slot(s);return [x0+x*sx,y0+y*sy]};
    const dx=sx*750/560,dy=sy*600/453;
    c.globalAlpha=.82;c.drawImage(diskArt,x0-dx,y0-dy,2*dx,2*dy);c.globalAlpha=1;
    // Sparse graticule and radial tick marks.
    c.save();c.translate(x0,y0);c.scale(sx,sy);c.transform(1,-.22,0,.9,0,0);
    c.lineWidth=.85/Math.max(sx,sy);
    for(const radius of [.36,.69,1.015]){
      c.beginPath();c.arc(0,0,radius,0,tau);
      c.strokeStyle='#b5dfff38';c.stroke();
    }
    for(let i=0;i<120;i++){
      const t=tau*i/120,x=Math.cos(t),y=Math.sin(t),r=i%10?.995:.977;
      c.beginPath();c.moveTo(r*x,r*y);c.lineTo(x*1.015,y*1.015);
      c.strokeStyle=i%10?'#c2efff40':'#c2efffa0';c.stroke();
    }
    c.restore();
    if(origin&&target!==origin&&buttons.has(origin.id)&&survey.known(target.id)){
      const [x,y]=xy(origin),[a,b]=xy(target),vx=a-x,vy=b-y;
      const cx=(x+a)*.5+.18*vy,cy=(y+b)*.5-.18*vx;
      c.save();c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(cx,cy,a,b);
      c.lineWidth=4;c.strokeStyle='#031831aa';c.stroke();
      c.lineWidth=1.6;c.strokeStyle='#ffd18a';c.stroke();
      c.translate(.5*cx+.25*(x+a),.5*cy+.25*(y+b));c.rotate(Math.atan2(vy,vx));
      c.beginPath();c.moveTo(8,0);c.lineTo(-5,5);c.lineTo(-2,0);c.lineTo(-5,-5);
      c.fillStyle='#fff2c4';c.fill();c.restore();
    }
    const nodes=Array.from(buttons.values(),item=>{
      const [x,y]=xy(item.system);
      item.style.left=x+'px';item.style.top=y+'px';
      const pad=compact?14:19;
      item.hidden=x<pad||x>w-pad||y<pad||y>h-pad;
      return {item,x,y};
    }).filter(t=>!t.item.hidden);
    // Prioritise the selected label. Never place text over another star.
    const priority=b=>b.system===target?0:b.system===origin?1:2;
    nodes.sort((a,b)=>priority(a.item)-priority(b.item));
    const boxes=nodes.map(({x,y})=>[x-mid,y-mid,x+mid,y+mid]);
    const gap=compact?20:23;
    for(const {item,x,y} of nodes){
      const b=item.querySelector('b'),width=b.textContent.length*(compact?12:14)+18;
      b.hidden=true;
      for(const [u,v] of [[-width*.5,gap],[-width*.5,-gap-23],[gap,-11],[-gap-width,-11]]){
        const l=x+u,r=l+width,t=y+v,bottom=t+23;
        if(l<2||r>w-2||t<2||bottom>h-2||boxes.some(([a,b,c,d])=>l<c&&r>a&&t<d&&bottom>b))continue;
        boxes.push([l,t,r,bottom]);
        b.style.left='calc(50% + '+u+'px)';b.style.top='calc(50% + '+v+'px)';
        b.style.width=width+'px';b.hidden=false;break;
      }
    }
    $('galaxyZoom').textContent=Math.round(zoom*100)+'%';
    $('galaxyIn').disabled=zoom>=4;$('galaxyOut').disabled=zoom<=.8;
  }
  const reset=()=>{zoom=1;panX=panY=0;paint()};
  function scale(factor,x=0,y=0){
    const z=clamp(zoom*factor,.8,4);
    panX=x+(panX-x)*z/zoom;panY=y+(panY-y)*z/zoom;zoom=z;paint();
  }
  $('galaxyIn').onclick=()=>scale(1.3);
  $('galaxyOut').onclick=()=>scale(1/1.3);
  $('galaxyReset').onclick=reset;
  field.addEventListener('wheel',e=>{
    e.preventDefault();
    const rect=field.getBoundingClientRect();
    scale(Math.exp(-clamp(e.deltaY,-250,250)*.002),e.clientX-rect.x-rect.width/2,e.clientY-rect.y-rect.height/2);
  },{passive:false});
  const center=()=>{
    const [a,b=a]=pointers.values(),rect=field.getBoundingClientRect();
    return [(a.x+b.x-rect.width)/2-rect.x,(a.y+b.y-rect.height)/2-rect.y,Math.hypot(a.x-b.x,a.y-b.y)];
  };
  field.onpointerdown=e=>{
    if(e.button!==0)return;
    drag=pointers.size>0;
    pointers.set(e.pointerId,e);
    (e.target.closest('[data-gx]')||field).setPointerCapture(e.pointerId);
  };
  field.onpointermove=e=>{
    const start=pointers.get(e.pointerId);
    if(!start||(!drag&&Math.hypot(start.x-e.x,start.y-e.y)<4))return;
    drag=true;
    const [u,v,d]=center();pointers.set(e.pointerId,e);
    const [x,y,r]=center();
    panX+=x-u;panY+=y-v;scale(d&&r?r/d:1,x,y);
  };
  field.onpointercancel=field.onpointerup=field.onlostpointercapture=e=>pointers.delete(e.pointerId);
  field.onclick=e=>{
    const button=e.target.closest('[data-gx]');
    if(button&&(!drag||!e.detail))select(button.system);
  };
  new ResizeObserver(()=>{
    if(pointers.size){drag=true;pointers.clear()}
    paint();
  }).observe(field);
  return {reset,render(visible,selected,here){
    target=selected;origin=here;
    for(const [id,item] of buttons){
      if(!visible.includes(item.system)){item.remove();buttons.delete(id)}
    }
    for(const system of visible){
      const {id}=system;
      let item=buttons.get(id);
      if(!item){
        item=document.createElement('button');
        item.innerHTML='<i></i><b></b>';item.dataset.gx=id;item.system=system;
        buttons.set(id,item);field.append(item);
      }
      const stage=survey.status(id),label=survey.label(id);
      const title=system.generated&&!survey.known(id)?'G'+id.slice(2):label;
      item.style.setProperty('--sun',tint[stage]??system.color);
      item.dataset.stage=stage;
      item.toggleAttribute('data-here',system===origin);
      item.setAttribute('aria-pressed',String(system===target));
      item.setAttribute('aria-label',title+(title===label?'':' · '+label)+(system===origin?' · 当前星系':''));
      item.querySelector('b').textContent=title;
    }
    paint();
  }};
}

// A small, stable portrait of the selected world, separate from flight meshes.
function giant(c,body){
  const rnd=random(body.seed);
  c.save();c.translate(60,48);c.rotate((body.axis?.[0]??.28)*-.9);
  const arc=front=>{
    if(!body.ring)return;
    for(const [r,l] of [[47,4],[51,1],[54,2]]){
      c.beginPath();c.ellipse(0,0,r,r*.27,0,front?0:Math.PI,front?Math.PI:tau);
      c.strokeStyle=body.color+'dd';c.lineWidth=l;c.stroke();
    }
  };
  arc(false);
  c.save();disk(c,0,0,33,body.color);c.clip();
  for(let y=-33;y<33;y+=1+rnd()*5){
    c.beginPath();c.moveTo(-36,y);c.quadraticCurveTo(0,y+9,36,y);
    c.lineWidth=rnd()*5;c.strokeStyle=rnd()>.5?'#fffad856':'#31244b55';c.stroke();
  }
  const shade=c.createRadialGradient(-13,-16,2,-13,-16,51);
  shade.addColorStop(0,'#ffffed80');shade.addColorStop(.45,'#12223613');shade.addColorStop(.93,'#041329fa');
  c.fillStyle=shade;c.fillRect(-34,-34,68,68);
  c.restore();arc(true);c.restore();
}
function spectrum(canvas,data,star,color){
  const c=canvas.getContext('2d');
  c.clearRect(0,0,600,190);
  c.save();c.translate(102,94);
  glow(c,0,0,94,color+'77');
  if(star){
    const g=c.createRadialGradient(-18,-22,10,0,0,53);
    g.addColorStop(0,'#fffdeb');g.addColorStop(.77,color);g.addColorStop(1,'#ffefde');
    disk(c,0,0,53,g);
    const rnd=random(star.temperature);
    for(let i=0;i<780;i++){
      const a=rnd()*tau,r=Math.sqrt(rnd())*51;
      disk(c,r*Math.cos(a),r*Math.sin(a),rnd()*2.7,i%2?'#ffffff44':'#ae4b291b');
    }
  }else{
    c.strokeStyle=color;c.setLineDash([4,8]);c.lineWidth=2;
    for(const r of [38,62,80]){c.beginPath();c.arc(0,0,r,0,tau);c.stroke()}
    glow(c,0,0,41,color);disk(c,0,0,9,'#fff');
  }
  c.restore();
  if(!data)return;
  const palette=['#78b6ff','#72e4c2','#ff9296','#e299f4'],labels=['蓝','绿','红','近红外'];
  c.lineWidth=1;c.strokeStyle='#a3bed94f';
  for(let i=0;i<=4;i++){const y=19+i*28;c.beginPath();c.moveTo(217,y);c.lineTo(590,y);c.stroke()}
  c.font='22px system-ui';c.textAlign='center';
  data.bands.forEach((value,i)=>{
    const x=261+i*94,h=Math.round(value*112);
    const g=c.createLinearGradient(0,131-h,0,132);g.addColorStop(0,palette[i]);g.addColorStop(1,palette[i]+'34');
    c.fillStyle=g;c.fillRect(x-21,131-h,42,h);c.fillStyle=palette[i];c.fillText(labels[i],x,168);
  });
}

export function createGalacticDesk({state,research,discovery,navigation,menu}){
  const page=$('galactic'),survey=research.sky,art=chartArt();
  page.innerHTML=`
    <header>
      <button id="galaxyBack">${icon('M15 5l-7 7 7 7')}星图</button>
      <h1>银河星图</h1><small>ASTRA　/　GALAXY</small>
      <button id="galaxyHome">${icon('M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10')}本地星系</button>
    </header>
    <div id="galaxyLayout">
      <section id="galaxyMap" aria-label="银河旋臂示意图">
        <div id="galaxyField"><canvas id="galaxyCanvas" aria-hidden="true"></canvas></div>
        <div id="galaxyStatus"><span id="galaxyOrigin"></span><span id="galaxyCount"></span></div>
        <div id="galaxyTools">
          <select id="galaxyPicker" aria-label="选择星系或信号"></select>
          <span>旋臂示意图　·　拖动平移</span>
          <div role="group" aria-label="缩放星图">
            <button id="galaxyOut" aria-label="缩小">${icon('M5 12h14')}</button>
            <button id="galaxyReset" aria-label="复位星图" title="复位星图"><span id="galaxyZoom">100%</span></button>
            <button id="galaxyIn" aria-label="放大">${icon('M5 12h14M12 5v14')}</button>
          </div>
        </div>
      </section>
      <section id="galaxyDetail" aria-label="星系与航行">
        <div id="galaxyScroll">
          <div id="galaxyStage"></div><h2 id="galaxyTitle"></h2>
          <div id="galaxySignal">
            <canvas id="galaxySpectrum" width="600" height="190" aria-hidden="true"></canvas>
            <div id="galaxyBands"></div>
          </div>
          <div id="galaxyMetrics"></div>
          <div id="galaxyPlanets" role="group" aria-label="选择行星"></div>
          <strong id="galaxyWorld"></strong>
          <p id="galaxyHint"></p>
          <p id="galaxyScope"></p>
        </div>
        <div id="galaxyActions">
          <div id="galaxyNotice" role="status"></div>
          <button id="galaxyObserve"></button>
          <button id="galaxyTravel"></button>
          <button id="galaxyPlanner"></button>
          <button id="galaxyRoutes">查看星际航线　↗</button>
        </div>
      </section>
    </div>`;
  const map=mapView(select,survey);
  let target=home,planet=null;
  const control=$('galaxyPicker'),detail=$('galaxyDetail');
  const title=s=>survey.known(s.id)||!s.generated?survey.label(s.id):'G'+s.id.slice(2)+' · '+survey.label(s.id);
  function select(system){
    target=system;planet=null;
    $('galaxyNotice').textContent='';
    detail.scrollTop=0;
    $('galaxyScroll').scrollTop=0;
    refresh();
  }
  function worlds(list){
    const tray=$('galaxyPlanets');
    const focus=document.activeElement?.dataset?.gp;
    tray.replaceChildren();tray.hidden=!list.length;
    for(const p of list){
      const btn=document.createElement('button');
      if(p.satellite)btn.dataset.satellite=p.id;
      else btn.dataset.gp=p.id;
      btn.setAttribute('aria-pressed',String(p===planet));
      btn.innerHTML='<canvas width="120" height="96" aria-hidden="true"></canvas><span></span>';
      const c=btn.firstChild.getContext('2d');
      if(p.generated)giant(c,p);
      else art(c,p,60,48,33);
      btn.lastChild.textContent=p.name;
      if(p.satellite){
        const tag=document.createElement('small');
        tag.textContent='可降落';
        btn.append(tag);
        btn.setAttribute('aria-label',p.name+' · '+p.type+' · 可降落');
      }
      btn.style.setProperty('--orb',p.color);
      btn.onclick=()=>{planet=p;refresh()};
      tray.append(btn);
      if(p.id===focus)btn.focus({preventScroll:true});
    }
  }

  function refresh(){
    if(page.hidden)return;
    const visible=flightSystems.filter(s=>survey.status(s.id)!=='hidden');
    const current=systemAt(state.position);
    const local=current===home&&Math.hypot(...state.position)>2550?null:current;
    const known=visible.filter(s=>survey.known(s.id));
    if(!visible.includes(target))target=home;
    const {id,generated}=target,stage=survey.status(id),located=survey.known(id);
    const near=target===local,grounded=state.landed||state.sliding||state.recoveryFailed;
    const color=tint[stage]??target.color;
    const plan=located?transitPlan(state,target,research):null;
    const flight=plan&&readTransit(flightGalaxy,state,plan);
    const list=located?localTargets(target).filter(key=>survey.known(key)).map(key=>bodies.get(key)):[];
    if(!list.includes(planet))planet=list[0];
    const spec=generated?survey.spectrum(id):null;
    const star=located&&generated?bodies.get(id):null;
    const present=located&&(survey.arrivals.has(id)||survey.independent(id));
    page.style.setProperty('--gx',color);
    detail.dataset.key=id;detail.dataset.stage=stage;
    $('galaxyOrigin').textContent='当前　'+(local&&survey.known(local.id)?local.name:'星际空间');
    $('galaxyCount').textContent='已定位 '+known.length+'　·　待定位 '+(visible.length-known.length);
    control.replaceChildren(...visible.map(s=>new Option(title(s),s.id,false,s===target)));
    map.render(visible,target,local);
    $('galaxyTitle').textContent=title(target);
    $('galaxyStage').textContent=(generated?arms[target.arm]+(located?'　/　G'+id.slice(2):''):'近邻星区')+'　·　'+stageNames[stage]+
      (near?'　·　当前':present?'　·　曾抵达':'');
    $('galaxySignal').hidden=!generated;
    if(generated){
      spectrum($('galaxySpectrum'),spec,star,color);
      $('galaxyBands').textContent=spec?'四波段相对强度　·　'+(located?target.spectral+' 型　':'')+spec.temperature+' K':
        located?target.spectral+' 型恒星　·　'+target.temperature+' K':'等待采集星光';
      $('galaxySignal').classList.toggle('sampled',!!spec);
    }
    const metrics=$('galaxyMetrics');
    metrics.hidden=!located;
    metrics.innerHTML=located?`<span>接近点距离<b>${Math.hypot(...target.position.map((v,i)=>v-state.position[i])).toFixed(1)} u</b></span>
      <span>预计航时<b>${flight?.arrived?'已抵达':!flight||flight.blocked?'—':'约 '+Math.ceil(flight.eta)+' 秒'}</b></span>`:'';
    worlds(list);
    const moon=satellites.find(b=>b.system===id);
    const stop=moon&&survey.known(moon.id);
    const access=planet?.satellite?bodies.get(planet.parent).name+'旁的'+planet.type:generated?'可环绕':'可着陆';
    $('galaxyWorld').textContent=planet?planet.name+'　·　'+access+
      (discovery.info(planet.id).scanned?'　·　已扫描':''):star?star.name:'';
    $('galaxyHint').textContent=target===home?'在本地星图查看已记录的天体。选取旋臂上的信号，可采集遥远恒星的星光。':
      planet?.satellite?planet.note+'　按 M 选地标，回舱后到科研舱的科学档案复查。':
      (planet&&generated?planet.note+' ':'')+(moon&&!stop?'附近有一束'+moon.signal+'，抵达后可查找落点。':'')+survey.hint(id);
    $('galaxyScope').textContent=!research.has('S3')?'按 K 研究 S3 多谱成像，接收更远的星光。':
      !research.has('S4')?'S4 红外望远镜可看见外缘星光，并在启航前分辨行星。':
      'S4 红外望远镜已就绪　·　可分辨远处的行星';
    const observe=$('galaxyObserve'),go=$('galaxyTravel'),planner=$('galaxyPlanner');
    observe.hidden=located;
    observe.textContent=!generated?'前往深空观测　↗':stage==='anomaly'?'采集星光':'拟合光谱';
    go.hidden=!located||!!flight?.arrived;
    go.disabled=go.hidden||!!grounded||!flight||!!flight.blocked;
    go.textContent=grounded?'先返回太空':flight?.blocked?'航线受阻':near?'飞回接近点　↗':
      target===home?'自动返航　↗':'自动启航　↗';
    planner.hidden=!near||!planet||!!grounded;
    planner.textContent=planet?(planet.satellite?'预览降落　·　':generated?'环绕':'轨道与着陆　·　')+planet.name+'　↗':'';
    $('galaxyRoutes').hidden=!!generated||!!state.landed;
    $('galaxyNotice').textContent=located?(grounded?'请先起飞，再选择星际航线。':
      flight?.blocked?'沿途有天体遮挡，请先调整出发位置。':near?(stop?'选择「'+moon.name+'」可预览降落，按 M 查看地标。':'按 O 选择行星，按 B 对准并按住 F 扫描。'):'自动点火，停在星系接近点。按 J 可接管。'):'';
  }
  control.onchange=()=>{select(flightSystems.find(s=>s.id===control.value));map.reset()};
  $('galaxyHome').onclick=()=>{select(home);map.reset()};
  $('galaxyBack').onclick=()=>menu('atlas');
  $('galaxyObserve').onclick=()=>{
    if(!target.generated)return menu('atlas',target.id);
    const answer=survey.observeSector(target.id,state);
    refresh();
    $('galaxyNotice').textContent=answer.message;
  };
  $('galaxyTravel').onclick=()=>{
    if(!survey.known(target.id)||state.landed)return;
    if(!navigation.travel(target,'explore',planet?.id??target.planet))refresh();
  };
  $('galaxyPlanner').onclick=()=>{if(!state.landed&&planet)menu('planner',planet.id)};
  $('galaxyRoutes').onclick=()=>{if(!target.generated&&!state.landed)menu('routes',target.id)};
  return {refresh,open(preferred){
    survey.arrivals.restore();
    const here=systemAt(state.position);
    select(flightSystems.find(s=>s.id===preferred)??(here.generated?here:
      flightSystems.find(s=>s.generated&&['anomaly','candidate'].includes(survey.status(s.id)))??here));
    map.reset();
  }};
}
