import {echoSummary} from './echo-case.mjs';
import {skyTargets,bands} from './deep-space.mjs';
import {systems} from './catalog.mjs';
import {stageNames} from './survey.mjs';
import {createSpectralImage} from './spectral-image.mjs';
import {dustLane} from './stellar-art.mjs';

const $=id=>document.getElementById(id);
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
// Do not round a point just outside the near field down to "20.0 u".
function radioRange(range,inside){
  if(Math.abs(range-20)>.05)return range.toFixed(1)+' u';
  const value=range.toFixed(3);
  return !inside&&value==='20.000'?'> 20 u':value+' u';
}
const clamp=(n,l,h)=>Math.min(h,Math.max(l,n));
const tau=2*Math.PI;
const bearing=n=>Math.round(Math.atan2(n[0],-n[2])*360/tau+360)%360;
const localIds=['blue','drift','veil'];
const worldsOf=new Map(systems.filter(t=>t.id!=='home').map(t=>[t.id,t.planets]));
const labels={cinder:[-1,.18],blue:[-1,.46],veil:[-1,.79],signal:[1,.22],drift:[1,.55],frost:[1,.82]};
const dustLabels={...labels,gloam:[1,.13],signal:[1,.36],drift:[1,.585],frost:[1,.81]};
const icons={
  visible:'M2 12Q12 -2 22 12Q12 26 2 12ZM15 12a3 3 0 1 0 -6 0a3 3 0 1 0 6 0',
  ir:'M5 20c6-7-4-9 2-16M11 20c6-7-4-9 2-16M17 20c6-7-4-9 2-16',
  radio:'M4 6a10 10 0 0 0 0 12M8 9a5 5 0 0 0 0 6M16 9a5 5 0 0 1 0 6M20 6a10 10 0 0 1 0 12M12 11v2'
};
const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
const tag=(button,active)=>button.setAttribute('aria-pressed',String(active));

function fit(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const scale=clamp(devicePixelRatio||1,1.5,2);
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const c=canvas.getContext('2d');
  c.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
  return {c,w,h};
}
function line(c,points,color,width=1,dash=[]){
  c.beginPath();c.setLineDash(dash);
  for(const p of points)c.lineTo(...p);
  c.strokeStyle=color;c.lineWidth=width;c.stroke();c.setLineDash([]);
}
function glow(c,x,y,r,color){
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color);g.addColorStop(1,'transparent');
  c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);
}
function circle(c,[x,y],r,color,start=0,end=tau){
  c.beginPath();c.arc(x,y,r,start,end);c.strokeStyle=color;c.lineWidth=1;c.stroke();
}
// Display the original samples in the same range on every band, without
// normalizing away weak readings or fabricating extra peaks between points.
function trace(canvas,{values},color){
  const box=fit(canvas);
  if(!box)return;
  const {c,w,h}=box;
  for(let j=1;j<4;j++)line(c,[[0,j*h/4],[w,j*h/4]],'#a1bfd52a',1,[2,3]);
  for(let i=1;i<12;i++)line(c,[[i*w/12,0],[i*w/12,h]],'#a1bfd51f');
  const pts=Array.from(values,(v,i)=>[i*w/(values.length-1),h-4-v*(h-8)]);
  line(c,pts,color,1.6);
  const g=c.createLinearGradient(0,0,0,h);
  g.addColorStop(0,color+'91');g.addColorStop(1,color+'05');
  c.lineTo(w,h);c.lineTo(0,h);c.closePath();c.fillStyle=g;c.fill();
}

function star(c,p,color,selected,band){
  const [x,y]=p;
  const r=selected?10:6;
  glow(c,x,y,r*(band==='ir'?6:3.5),color+'9d');
  if(band==='radio')for(let i=1;i<=3;i++)circle(c,p,r+i*5,color+'62');
  if(selected)for(let i=0;i<4;i++)circle(c,p,17,color,tau*i/4+.34,tau*(i+1)/4-.34);
  line(c,[[x-r,y],[x+r,y]],color,1.4);
  line(c,[[x,y-r],[x,y+r]],color,1.4);
  glow(c,x,y,r*.7,'#ffffff');circle(c,p,1.9,'#fff');
}

// Match the local atlas's −Z-up projection. A bearing is an angular
// observation only. Never use an unknown source's range for framing,
// drawing, labels or click targets before the two rays have been solved.
function drawMap({canvas,bodies,sky,s,deep,survey,pins,chosen,band}){
  const box=fit(canvas);
  if(!box)return;
  const {c,w,h}=box;
  sky(c,w,h,0,0);
  const visible=bodies.filter(b=>!b.system||survey.known(b.id));
  const measuring=chosen==='frost';
  const bearings=measuring?survey.bearings(chosen):deep.bearings;
  const fix=measuring?survey.fix(chosen):deep.fix;
  const points=[s.position,...visible.map(b=>b.position),...bearings.map(b=>b.position)];
  if(deep.fix)points.push(deep.fix.position);
  const range=j=>{
    const v=points.map(p=>p[j]);
    return [Math.min(...v),Math.max(...v)];
  };
  const [x0,x1]=range(0),[z0,z1]=range(2);
  const pad=clamp(w*.17,86,140);
  const k=Math.min((w-2*pad)/(x1-x0),(h-85)/(z1-z0));
  if(!(k>0))return;
  const project=p=>[w/2+(p[0]-(x1+x0)/2)*k,h/2+(p[2]-(z1+z0)/2)*k];
  const [ox,oy]=project([0,0,0]),ship=project(s.position);
  const small=w<550||h<350;
  const tint=band.id==='visible'?'#7cc7ff':band.color;
  glow(c,ox,oy,Math.min(w,h)*.64,tint+'24');
  const step=10**Math.floor(Math.log10(68/k));
  const unit=[1,2,5,10].find(v=>v*step*k>=68)*step;
  const stride=k*unit;
  for(let i=1;i*stride<Math.hypot(w,h);i++)circle(c,[ox,oy],i*stride,'#a8d4ff1d');
  line(c,[[ox,0],[ox,h]],'#c6ddff38',1,[3,5]);
  line(c,[[0,oy],[w,oy]],'#c6ddff38',1,[3,5]);
  const r=2200*k;
  c.setLineDash([3,4]);circle(c,[ox,oy],r,'#b1dff36b');c.setLineDash([]);
  if(!small){
    c.fillStyle='#b0cade';c.font='12px system-ui';
    c.fillText('本地星域',ox-r,oy-r*.88);
  }
  const dust=visible.find(b=>b.id==='gloam');
  if(dust)dustLane(c,project(dust.position),small?34:64,band.id==='ir');
  for(const b of visible){
    const [x,y]=project(b.position);
    c.fillStyle=b.color;c.beginPath();c.arc(x,y,small?1.5:2.5,0,tau);c.fill();
    glow(c,x,y,9,b.color+'a9');
  }
  const target=deep.destinations.find(t=>t.id===deep.target);
  if(target){
    const dst=project(target.position);
    line(c,[ship,dst],'#ffcb75',1.4,[3,3]);
    circle(c,dst,9,'#ffcb75');
  }
  const showDust=!!pins.get('gloam')?.parentElement;
  const anchors=showDust?dustLabels:labels;
  const extent=Math.hypot(w,h);
  const ray=(p,a,len)=>[p[0]+len*Math.cos(a),p[1]+len*Math.sin(a)];
  bearings.forEach(({position,direction:n},i)=>{
    const p=project(position),a=Math.atan2(n[2],n[0]);
    const col=i?'#84e5ff':'#ffd388';
    line(c,[p,fix?project(fix.position):ray(p,a,extent)],col,1.6,i?[4,3]:[]);
    circle(c,p,6,col);
    if(!small){
      c.fillStyle=col;c.font='bold 12px ui-monospace,monospace';
      c.fillText(i?'B':'A',p[0]-17,p[1]+(i?-8:14));
    }
  });
  // Plot a patch of sky along a ray, at a display radius unrelated to range.
  // The sector narrows as the anomaly becomes a candidate.
  function uncertain(t,selected){
    const n=deep.preview(t.id,band.id,s).direction,a=Math.atan2(n[2],n[0]);
    const spread=t.id==='signal'?.13:survey.status(t.id)==='candidate'?.075:.18;
    const limits=[Math.cos(a),Math.sin(a)].map((v,i)=>{
      if(!v)return Infinity;
      const inset=i?32:13;
      return ((v>0?[w,h][i]-inset:inset)-ship[i])/v;
    });
    const reach=t.id==='signal'&&showDust ? .24 : .39;
    const radius=Math.min(reach*Math.min(w,h),...limits),p=ray(ship,a,radius);
    const tint=t.color;
    if(selected){
      c.beginPath();c.moveTo(...ship);c.arc(...ship,extent,a-spread,a+spread);
      const g=c.createRadialGradient(...ship,0,...ship,Math.max(radius*1.7,1));
      g.addColorStop(0,tint+'0a');g.addColorStop(.64,tint+'40');g.addColorStop(1,tint+'09');
      c.fillStyle=g;c.fill();
      line(c,[ship,ray(ship,a,extent)],tint+'ab',1,[6,5]);
    }
    if(t.id==='gloam')dustLane(c,p,small?34:64,band.id==='ir');
    glow(c,...p,selected?36:21,tint+(selected?'76':'46'));
    for(const offset of [0,7,16])circle(c,ship,radius+offset,tint,a-spread,a+spread);
    return p;
  }
  for(const t of skyTargets){
    if(!pins.get(t.id).parentElement)continue;
    const selected=t.id===chosen;
    const location=t.id==='signal'?deep.fix?.position:
      worldsOf.has(t.id)&&!survey.known(t.id)?null:t.position;
    const p=location?project(location):uncertain(t,selected);
    const [side,y]=anchors[t.id];
    const el=pins.get(t.id),pw=el.offsetWidth,ph=el.offsetHeight;
    const start=side<0?clamp(p[0]-pw-42,8,w/2-pw-12):clamp(p[0]+42,w/2+12,w-pw-8);
    const py=clamp(y*h,ph/2+4,h-ph/2-23);
    el.style.left=start+'px';el.style.top=py+'px';
    const end=start+(side<0?pw:0);
    line(c,[p,[end-side*10,py],[end,py]],t.color+(selected?'dc':'76'),selected?1.4:1);
    if(location)star(c,p,t.color,selected,band.id);
  }
  c.save();c.translate(...ship);c.rotate(Math.atan2(s.forward[0],-s.forward[2]));
  c.beginPath();c.moveTo(0,-9);c.lineTo(-6,7);c.lineTo(0,4);c.lineTo(6,7);c.closePath();
  c.lineWidth=3;c.strokeStyle='#040c1d';c.stroke();c.fillStyle='white';c.fill();c.restore();
  const measure=stride>100?unit/2:unit;
  c.fillStyle='#b6d0ec';c.font='11px ui-monospace, monospace';
  c.fillText(measure+' u',14,h-14);
  line(c,[[14,h-10],[14,h-7],[14+k*measure,h-7],[14+k*measure,h-10]],'#b6d0ec');
  c.textAlign='right';c.fillText('−Z ↑    +X →',w-14,h-10);
}


function markup(){
  return `<header id="deepHead">
    <button id="deepBack">${icon('M14 5l-7 7 7 7')}星图</button>
    <h2>深空观测</h2><span>ASTRA　/　DEEP SKY</span>
    <button id="skyCase">冰海回声 ↗</button>
  </header>
  <div id="deepBody">
    <div id="deepField" role="group" aria-label="深空目标">
      <canvas id="deepChart" aria-label="深空俯视图，白箭为飞船，虚线圈为本地星域，扇区和弧线仅表示来向"></canvas>
    </div>
    <div id="deepDesk">
      <section aria-labelledby="deepName">
        <div id="deepTitle"><h3 id="deepName"></h3><span id="deepStage" hidden></span><span id="deepRange"></span></div>
        <div id="deepBands" role="group" aria-label="选择观测波段">${bands.map(({id,name})=>
          '<button data-band="'+id+'">'+icon(icons[id])+name+'<i></i></button>').join('')}</div>
        <div id="deepTrace">
          <div><b id="deepPower"></b><span id="deepPeriod"></span></div>
          <div id="deepPlot">
            <canvas id="deepImage" hidden aria-label="模拟图"></canvas>
            <canvas id="deepSpectrum" aria-label="当前波段的信号采样"></canvas>
          </div>
        </div>
        <p id="deepHint"></p>
        <div id="deepActions">
          <button id="deepObserve"></button>
          <button id="deepLocate">记录测向</button>
          <button id="deepResolve" hidden>分辨行星 · S4</button>
        </div>
        <p id="deepStatus" role="status"></p>
        <p id="deepProof"></p>
        <p id="deepPlanet"></p>
        <button id="deepTravel" hidden></button>
        <p id="deepNext"></p>
      </section>
      <section aria-labelledby="deepRoute">
        <div id="deepRoute"><b>飞行目标</b><span id="deepDistance"></span></div>
        <div id="deepStops" role="group" aria-label="选择测站或信号源"></div>
        <p id="deepPilot"></p>
      </section>
    </div>
  </div>`;
}

function guidance(r,deep,id,radio,discovery){
  if(!r.has('S3'))return '红外和射电需 S3。按 K 安装 S1，再凭一次扫描或地标配对研究 S3。';
  if(!deep.has('signal','ir')||!deep.has('signal','radio'))
    return '选择未知信号，分别记录红外、射电读数，再按 K 研究 P3。';
  if(!deep.caseFile.multispectral)return '波段差异图缺失，选择未知信号，复测一次红外或射电。';
  if(!r.has('P3'))return '多谱成像已完成。按 K 研究 P3，在太空中对未知信号做两站测向。';
  if(!deep.fix){
    if(id!=='signal'||!radio)return '选择未知信号的射电波段，用 P3 进行测向。';
    return deep.bearings.length?'横向飞离首站至少 48 u 后再次测向。可选另一测站。':'在太空记录第一站测向，再横向飞离至少 48 u。';
  }
  const file=deep.caseFile;
  const missing=['blue','drift'].filter(k=>!file.traces[k]);
  if(missing.length)return '补测 '+missing.map(k=>discovery.name(k)).join('、')+' 的射电背景，回科研舱对比周期。';
  const next=file.ready&&!file.solved?'在「冰海回声」中检验你的解释。':
    file.visited?'在档案中对照两次射电。':'在距源不超过 20 u 处再记录一次射电。';
  return echoSummary(file)+'。'+next;
}

export function createDeepAtlas(panel,bodies,discovery){
  const trigger=document.createElement('button');
  trigger.id='deepSky';trigger.textContent='深空';
  trigger.title='打开深空星图和多谱观测';
  trigger.setAttribute('aria-controls','deepAtlas');
  trigger.setAttribute('aria-expanded','false');
  $('starTitle').append(trigger);
  const page=document.createElement('section');
  page.id='deepAtlas';page.hidden=true;page.setAttribute('aria-label','深空观测');
  page.innerHTML=markup();
  panel.append(page);
  const pins=new Map(),stops=new Map();
  let view,sky,id='signal',band=bands[0];
  const canvas=$('deepChart'),spectrum=$('deepSpectrum');
  const image=createSpectralImage($('deepImage'));
  const observe=$('deepObserve'),locate=$('deepLocate'),resolve=$('deepResolve'),feedback=$('deepStatus');
  for(const t of skyTargets){
    const pin=document.createElement('button');
    pin.dataset.sky=t.id;pin.style.setProperty('--star',t.color);
    pin.innerHTML='<b></b><span></span>';
    pin.onclick=()=>{
      if(!view||worldsOf.has(t.id)&&view.research.sky.status(t.id)==='hidden')return;
      id=t.id;refresh();
      $('deepDesk').scrollTop=0;
    };
    pins.set(t.id,pin);
  }
  const bandButtons=Array.from($('deepBands').children);
  for(const button of bandButtons)button.onclick=()=>{
    band=bands.find(b=>b.id===button.dataset.band);
    refresh();
  };
  observe.onclick=()=>refresh(view.research.deep.observe(id,band.id,view.s));
  locate.onclick=()=>refresh(id==='frost'?view.research.sky.locate(id,view.s):view.research.deep.locate(view.s));
  resolve.onclick=()=>{
    const result=view.research.sky.resolve(id,view.s);
    if(result.ok)band=bands.find(b=>b.id==='ir');
    refresh(result);
  };

  function routes(deep,s){
    for(const [id,b] of stops)if(!deep.destinations.some(d=>d.id===id)){
      b.remove();stops.delete(id);
    }
    for(const t of deep.destinations){
      if(!stops.has(t.id)){
        const b=document.createElement('button');
        b.dataset.stop=t.id;b.textContent=t.name;
        b.onclick=()=>{
          const dest=deep.target===t.id?'':t.id;
          if(deep.select(dest))refresh({ok:true,message:dest?'已选 '+t.name+'，返回驾驶后可对准。':'已取消目标'});
        };
        stops.set(t.id,b);$('deepStops').append(b);
      }
      tag(stops.get(t.id),deep.target===t.id);
    }
    const dst=deep.destinations.find(t=>t.id===deep.target);
    const range=dst&&distance(s.position,dst.position);
    $('deepDistance').textContent=dst?'相距 '+(dst.id==='signal'?radioRange(range,deep.nearby(s)):range.toFixed(1)+' u'):'';
    $('deepPilot').textContent=dst?(view.research.has('N3')?'返回驾驶按 O 规划巡航，或按 B 对准后自行推进。':'返回驾驶按 B 或点「对准」，Shift 推进，X 制动。'):
      '选择测站可辅助测向，也可自行选择观测地点。';
  }
  function paint(){
    if(!view)return;
    const s=view.s,deep=view.research.deep;
    const sample=deep.preview(id,band.id,s);
    drawMap({canvas,bodies,sky,s,deep,pins,chosen:id,survey:view.research.sky,band});
    trace(spectrum,sample,band.color);
  }
  function refresh(result){
    if(!view)return;
    const {s,research:r}=view,deep=r.deep,survey=r.sky;
    if(!r.has('S3'))band=bands[0];
    if(worldsOf.has(id)&&survey.status(id)==='hidden')id='signal';
    const radio=band.id==='radio',source=id==='signal';
    const worlds=worldsOf.get(id)??[],planet=worlds[0],stage=planet?survey.status(id):'';
    const known=planet&&survey.known(id);
    const fix=source?deep.fix:id==='frost'?survey.fix(id):null;
    const bearings=source?deep.bearings:id==='frost'?survey.bearings(id):[];
    const sample=deep.preview(id,band.id,s);
    const target=skyTargets.find(t=>t.id===id);
    const position=source?fix?.position:planet&&!known?null:target.position;
    const range=position?distance(s.position,position):null;
    // Use the survey's exact radius, not a rounded intersection or label.
    const near=source&&deep.nearby(s);
    page.style.setProperty('--band',band.color);
    for(const t of skyTargets){
      const pin=pins.get(t.id),remote=worldsOf.has(t.id);
      const status=remote?survey.status(t.id):'';
      if(status==='hidden'){pin.remove();continue}
      if(!pin.parentElement)$('deepField').append(pin);
      pin.dataset.stage=status;
      tag(pin,t.id===id);
      pin.firstElementChild.textContent=remote?survey.label(t.id):localIds.includes(t.id)?discovery.name(t.id):
        t.id==='signal'&&deep.fix?'回声源':t.name;
      pin.lastElementChild.textContent=remote?stageNames[status]:t.id==='signal'&&!deep.fix?'仅示方向':
        deep.has(t.id,band.id)?'已记录':localIds.includes(t.id)?'本地星域':'远端';
    }
    const travel=$('deepTravel');
    travel.disabled=travel.hidden=$('starRoutes').hidden||!known;
    travel.dataset.system=travel.hidden?'':id;
    travel.textContent=travel.hidden?'':'规划航线 · '+survey.label(id)+' ↗';
    page.dataset.stage=stage;
    page.style.setProperty('--source',target.color);
    $('deepStage').hidden=!planet;
    $('deepStage').textContent=stageNames[stage]??'';
    $('deepName').textContent=pins.get(id).firstElementChild.textContent;
    const rangeLabel=source&&fix?radioRange(range,near):position?range.toFixed(1)+' u':'距离未知';
    $('deepRange').textContent='方位 '+bearing(sample.direction)+'° · '+rangeLabel;
    for(const b of bandButtons){
      const key=b.dataset.band;
      tag(b,key===band.id);
      b.disabled=key!=='visible'&&!r.has('S3');
      b.lastElementChild.textContent=deep.has(id,key)?'✓':'';
    }
    const scans=known?r.evidence.filter(e=>e.tech==='S4'&&worlds.includes(e.id)):[];
    const dust=id==='gloam',thermal=band.id==='ir'&&scans.length>0;
    image(id,band,scans);
    page.dataset.dust=dust&&thermal?'resolved':'';
    const power=$('deepPower');
    if(thermal)power.textContent='S4 热像 · '+(scans.length>1?scans.length+' 颗行星':'角距 '+scans[0].angle.toFixed(2)+'°');
    else power.textContent=($('deepImage').hidden?'':'模拟图 · ')+'强度 '+sample.strength+' / 100';
    $('deepPeriod').textContent=sample.period?'周期 '+sample.period+' s':'未检出周期';
    $('deepHint').textContent=dust&&thermal?'最亮的光斑是恒星。周围的三个热源已分离。':
      source&&radio&&!fix?'重复窄脉冲。先用双站测向确定来向与距离。':
      source&&radio&&near&&r.ancient.file.plan?'已在近场。七拍双路采样在 K → 科学档案 → 远古回声。':
      source&&radio&&deep.visited?'近场读数已归档。可在冰海回声中比较初测与复测。':
      source&&radio&&!near?'已定位。进入距源不超过 20 u 的近场后再测射电。':
      source&&radio&&near&&!deep.visited?'已在近场，选择「近场记录」保存这一段射电读数。':sample.hint;
    observe.textContent=near&&radio&&!deep.visited?'近场记录':(deep.has(id,band.id)?'再测':'记录')+band.name;
    locate.hidden=source?!radio||!!fix:id!=='frost'||stage!=='candidate';
    locate.disabled=locate.hidden||!r.has('P3');
    locate.textContent=!r.has('P3')?'需 P3 测向':bearings.length?'第二站测向':'首站测向';
    resolve.hidden=(!known&&!dust)||!r.has('S4')||survey.imaged(planet);
    resolve.disabled=resolve.hidden||!deep.has(id,'ir');
    resolve.textContent=resolve.disabled?'需红外记录':dust?'穿透尘埃 · S4':'分辨行星 · S4';
    const list=$('deepPlanet');
    list.replaceChildren();
    if(known){
      if(!survey.resolved(planet))list.textContent='候选行星　·　尚未分辨';
      else if(worlds.length===1)list.textContent=survey.label(planet)+'　·　'+stageNames[survey.status(planet)]+(survey.imaged(planet)?'　·　S4 热像':'');
      else for(const world of worlds){
        const row=document.createElement('span'),reading=document.createElement('span');
        const scan=scans.find(e=>e.id===world);
        row.dataset.world=world;
        row.style.setProperty('--world',bodies.find(b=>b.id===world).color);
        reading.textContent=scan?'角距 '+scan.angle.toFixed(2)+'°':'';
        row.append(survey.label(world),reading,stageNames[survey.status(world)]);
        list.append(row);
      }
    }
    const proof=fix?'基线 '+fix.baseline.toFixed(1)+' u · 夹角 '+fix.angle.toFixed(1)+'° · 误差 '+fix.error.toFixed(2)+' u':
      bearings.length?'距首站 '+distance(s.position,bearings[0].position).toFixed(1)+' u':'';
    $('deepProof').textContent=proof;
    feedback.textContent=result?.message?result.message+(result.points?'　+'+result.points+' TP':''):'';
    feedback.classList.toggle('warning',result?.ok===false);
    $('deepNext').textContent=known&&!dust&&survey.resolved(planet)?
      (survey.status(planet)==='surveyed'?'调查资料已归档，可在科研舱查看。':'靠近行星后按住 F 扫描，记录环境与地貌。'):
      planet?survey.hint(id):near&&!deep.visited?
      '已到回声源附近，选择射电再记录一次近场读数。':guidance(r,deep,id,radio,discovery);
    routes(deep,s);paint();
  }
  function close(){
    if(!view)return;
    page.hidden=true;panel.classList.remove('observing');
    trigger.setAttribute('aria-expanded','false');
    view=null;
  }
  $('deepBack').onclick=()=>{close();trigger.focus({preventScroll:true})};
  const observer=new ResizeObserver(paint);
  observer.observe(canvas);observer.observe(spectrum);
  return {
    open(data,background,review){
      view=data;sky=background;
      if(review){
        id=review==='blue'||review==='drift'?review:'signal';
        band=bands.find(b=>b.id===(review==='ir'?'ir':'radio'));
      }
      page.hidden=false;panel.classList.add('observing');trigger.setAttribute('aria-expanded','true');
      refresh();
      $('deepBody').scrollTop=$('deepDesk').scrollTop=0;
      $('deepBack').focus({preventScroll:true});
    },
    get active(){return !!view},refresh,close,dispose(){observer.disconnect()}
  };
}
