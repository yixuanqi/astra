import {layoutId} from './catalog.mjs';
import {flightConfig,mediumConfig} from './tuning.mjs';
import {arcProfile} from './lab-art.mjs';
import {createTiming} from './timing.mjs';

const Hz=flightConfig.stepHz;
const delta=(p,q)=>p.map((v,i)=>v-q[i]);
const len=p=>Math.hypot(...p);
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
function unit(p){
  const size=len(p);
  return size>1e-8?p.map(v=>v/size):null;
}
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const waypointKey='astra:waypoints:1:'+layoutId;
const suffix=i=>String(i).padStart(2,'0');

// The chart is an XZ projection. Preserve the Y coordinate from the same
// segment rather than silently creating the waypoint at the current height.
export function nearestLeg(trail,x,z,tolerance){
  let result=null,best=tolerance;
  for(let i=1;i<trail.length;i++){
    const a=trail[i-1],b=trail[i];
    if(!a||!b)continue; // disjoint flights and rescues leave explicit breaks
    const heading=delta(b,a),[dx,,dz]=heading;
    const size=dx*dx+dz*dz;
    if(size<1e-10)continue;
    const t=Math.min(1,Math.max(0,((x-a[0])*dx+(z-a[2])*dz)/size));
    const position=a.map((v,j)=>v+t*heading[j]);
    const d=Math.hypot(x-position[0],z-position[2]);
    if(d<=best){result={position,heading};best=d}
  }
  return result;
}

// A bearing is independent of a celestial target and never moves the ship.
// Only the waypoints persist, not an unfinished leg across a recovery.
export function createWaypointLog(storage=()=>localStorage){
  let points=[],selected=null,serial=0,persistent=true;
  let far=0,previous=null,resets,tick,done=false;
  const start=point=>{selected=point;far=0;previous=null;done=false};
  try {
    const raw=storage().getItem(waypointKey);
    if(raw){
      const saved=JSON.parse(raw);
      if(Array.isArray(saved.points)) for(const p of saved.points.slice(-12)){
        if(!Number.isSafeInteger(p?.number)||p.number<=serial||!vector(p.position)||
           !vector(p.heading)||Math.abs(len(p.heading)-1)>1e-7)continue;
        points.push(p);serial=p.number;
      }
      start(points.find(p=>p.number===saved.selected)??points.at(-1)??null);
    }
  }catch {persistent=false}
  function save(){
    try{storage().setItem(waypointKey,JSON.stringify({points,selected:selected?.number}))}
    catch{persistent=false}
  }
  function select(p){
    if(!points.includes(p))return;
    start(p);save();
  }
  function mark(position,motion){
    if(!vector(position)||!vector(motion))return;
    const heading=unit(motion);
    if(!heading)return;
    const near=points.find(p=>len(delta(position,p.position))<.1);
    if(near){select(near);return near}
    const p={number:++serial,position:position.slice(),heading};
    points.push(p);
    if(points.length>12)points.shift();
    select(p);return p;
  }
  function sample(s){
    if(!selected||done)return;
    const v=delta(s.position,selected.position),r=len(v);
    const cut=previous && (resets!==s.recoveries||s.tick<tick);
    resets=s.recoveries;tick=s.tick;
    if(cut){far=0;previous=v;return}
    // The outbound half-space is defined by the saved track direction.
    if(r>=8 && dot(v,selected.heading)>.35*r)far=Math.max(far,r);
    if(previous && far && !s.landed){
      const step=delta(v,previous),size=len(step);
      if(size>1e-8 && dot(step,selected.heading)<-.35*size){
        // Check the full display segment, even when the craft crosses a
        // waypoint at cruise between two WebGL frames.
        const t=Math.max(0,Math.min(1,-dot(previous,step)/(size*size)));
        const closest=previous.map((x,i)=>x+t*step[i]);
        if(len(closest)<=2){
          done=true;
          return {id:'space',tick:s.tick,position:selected.position.slice(),distance:far};
        }
      }
    }
    previous=v;
  }
  return {points,mark,select,sample,get current(){return selected},get far(){return far},
    get done(){return done},get persistent(){return persistent}};
}

// Relative shell load, not an acceleration or a pressure in SI units.
// Density loads the entire hull; the incident flow also loads its windward side.
export function readHull(s,bodies){
  const {pressure,atmosphere}=s.environment;
  const body=bodies.find(b=>b.id===(atmosphere?'blue':pressure?'rings':''));
  if(!body||s.landed||s.sliding)return null;
  const height=len(delta(s.position,body.position))-body.radius;
  const top=body.id==='blue'?mediumConfig.airHeight:mediumConfig.giantCloudTop;
  if(height<.05 || height>=top)return null;
  const density=atmosphere||pressure,flow=unit(s.velocity);
  const axial=flow?dot(flow,s.forward):0;
  const q=density*len(s.velocity)**2;
  const dynamic=.65*q/(1+q),base=.35*density;
  const load=k=>Math.round(100*(base+dynamic*k));
  const part=height/top;
  return {id:body.id,height,nose:load(Math.max(axial,0)),tail:load(Math.max(-axial,0)),
    side:load(Math.sqrt(Math.max(0,1-axial**2))),level:load(1),
    band:part>=.53?'high':part<=.42?'low':null};
}

export function createLoadMonitor(){
  let armed=false,pair={},result=null;
  function begin(){pair={};armed=true;result=null}
  function sample(s,reading){
    if(!armed||!reading?.band)return;
    const {id,band}=reading;
    if(pair.id!==id)pair={id};
    if(!pair[band])pair[band]=reading;
    if(pair.high && pair.low){
      armed=false;
      result={id,tick:s.tick,low:pair.low.level,high:pair.high.level,
        lowHeight:pair.low.height,highHeight:pair.high.height};
      return result;
    }
  }
  return {begin,stop(){armed=false},sample,get armed(){return armed},get pair(){return pair},get result(){return result}};
}

// One reference arrival per magnetic rotation. The local medium supplies
// the signal envelope, so the beam needn't strike the ship directly.
export function createPulseMeter(source){
  const period=Math.round(source.period*Hz);
  let last=-1,arrivals=[],windowTenths=36,first=0,signal=false,extracted=false;
  function clear(){arrivals=[];signal=false;last=-1;extracted=false}
  function sample(s){
    if(!s.environment.pulse || len(delta(s.position,source.position))>=source.scanRange*4){
      clear();return;
    }
    const t=s.tick;
    if(last>t||t-last>Hz && last>=0)clear();
    if(!signal){signal=true;first=t}
    const phase=t%period,ref=Math.round(windowTenths*Hz/10);
    const zero=first-first%period;
    const peak=t-phase,guide=t-(t-zero)%ref;
    const incoming=peak>=first && peak>last;
    if(incoming){
      arrivals.push(peak);
      if(arrivals.length>3)arrivals.shift();
    }
    const reference=guide>last;
    last=t;
    return {incoming,reference};
  }
  function extract(s){
    if(!this.ready||extracted)return;
    extracted=true;
    return {id:source.id,tick:s.tick,period:(arrivals[2]-arrivals[0])/(2*Hz)};
  }
  return {sample,clear,extract,
    tune(step){windowTenths=Math.max(28,Math.min(68,windowTenths+2*step))},
    get seconds(){return windowTenths/10},get signal(){return signal},get count(){return arrivals.length},
    get ready(){return arrivals.length===3 && Math.abs((arrivals[2]-arrivals[0])/(2*Hz)-windowTenths/10)<.05},
    get phase(){return (last%period)/period},
    get extracted(){return extracted}};
}

// Instruments are mounted only after a technology has been installed. No
// new control captures pointer input in a v0.6 save before its first study.
const $=id=>document.getElementById(id);
const tools={N1:'航点',N2:'掠行',M1:'载荷',P1:'脉冲',P2:'授时'};
const status=(id,text)=>{const node=$(id);if(node.textContent!==text)node.textContent=text};
function instrumentPanel(){
  const dock=document.createElement('section');
  dock.id='flightLab';dock.hidden=true;
  dock.innerHTML=`
    <button id="flightLabKey" aria-controls="flightLabPanel" aria-expanded="false" aria-keyshortcuts="I">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h5l3-9 4 18 3-9h5"/></svg>
      <span id="flStatus">飞行仪器</span><kbd>I</kbd>
    </button>
    <div id="flightLabPanel" hidden>
      <div id="flightLabTabs">
        ${Object.entries(tools).map(([id,label])=>'<button hidden data-device="'+id+'">'+label+'</button>').join('')}
        <button id="labFold" aria-label="收起飞行仪器">×</button>
      </div>
      <div class="flRead"><span id="flTitle"></span><output id="flValue"></output></div>
      <canvas id="flTrace" width="520" height="104" aria-hidden="true"></canvas>
      <div id="flTip"></div>
      <div id="flWaypoint" class="flActions" hidden>
        <button id="flMark">在此标定</button>
        <button id="flNext" aria-label="下一个航点">切换</button>
        <button id="flAim">对准</button>
      </div>
      <div id="flFlyby" class="flActions" hidden>
        <button id="flCompare" hidden>看首次</button>
        <button id="flInbound" hidden>对准入口</button>
      </div>
      <div id="flHull" class="flActions" hidden>
        <button id="flRecord">开始记录</button>
      </div>
      <div id="flPulse" class="flActions" hidden>
        <button id="flLess" aria-label="监听窗口减小 0.2 秒">−</button>
        <button id="flMore" aria-label="监听窗口增大 0.2 秒">+</button>
        <button id="flExtract">追踪信号</button>
      </div>
      <div id="flTiming" class="flActions" hidden>
        <button id="flTimeReset">重选 A</button>
        <button id="flTimeTrack">追踪信号</button>
        <button id="flTimeRecord">记录 A</button>
        <button id="flEarlier" aria-label="船钟减慢 50 毫秒">−</button>
        <button id="flLater" aria-label="船钟调快 50 毫秒">+</button>
        <button id="flCalibrate">校准船钟</button>
      </div>
    </div>`;
  $('hud').append(dock);
  return dock;
}

const ice='#91ebee',gold='#ffd78b',grid='#87bade38';
function line(c,color,x1,y1,x2,y2,w=1){
  c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();
}
function drawHull(c,h,pair){
  c.font='11px sans-serif';
  ['nose','side','tail'].forEach((key,i)=>{
    const y=i*16+10,amount=h?.[key]??0;
    c.fillStyle='#b2cde0';c.fillText(['船首','侧壁','船尾'][i],0,y+3);
    line(c,grid,31,y,209,y,5);
    if(amount)line(c,i===1?gold:ice,31,y,31+1.78*amount,y,5);
    c.fillText(amount+'%',217,y+3);
  });
  for(const p of [pair.high,pair.low]){
    if(p)line(c,p.band==='high'?gold:ice,31+p.level*1.78,3,31+p.level*1.78,49);
  }
}
function drawPulse(c,pulse,period){
  const span=14;
  for(const [seconds,y,color] of [[period,20,ice],[pulse.seconds,45,gold]]){
    line(c,grid,0,y,260,y);
    if(!pulse.signal && color===ice)continue;
    c.beginPath();c.strokeStyle=color;c.lineWidth=1.7;
    for(let x=0;x<=260;x++){
      const time=(x-13)*span/260,dist=time-Math.round(time/seconds)*seconds;
      const value=Math.exp(-85*dist*dist)-.24*Math.exp(-100*(dist-.19)**2);
      c.lineTo(x,y-16*value);
    }
    c.stroke();
  }
  if(pulse.signal)for(let i=0;i<3;i++){
    const x=13+260*period*(pulse.phase+i)/span;
    if(x<=260)line(c,'#e9ffff70',x,1,x,51);
  }
}
const ms=n=>(Math.round(n)>0?'+':'')+Math.round(n)+' ms';
function shipTime(tick){
  const t=Math.floor(tick/Hz);
  return suffix(Math.floor(t/3600))+':'+suffix(Math.floor(t/60)%60)+':'+suffix(t%60);
}
function drawTiming(c,view,clock,fixed){
  c.font='14px sans-serif';
  if(!fixed&&clock.b){
    // Gold is measured arrival minus whole rotations. Cyan is the expected
    // propagation time at each position, on the same scale for both sites.
    [clock.a,clock.b].forEach((s,i)=>{
      const y=13+i*26;
      c.fillStyle='#d5e9f5';
      c.fillText((i?'B  ':'A  ')+s.arrival.toFixed(3)+' s',1,y+5,92);
      const target=180+(i?1:-1)*clock.delay*32;
      line(c,grid,101,y,259,y,3);
      line(c,ice,target,y-10,target,y+10,2);
      const x=target+clock.error*.064;
      c.beginPath();c.arc(x,y,4,0,2*Math.PI);c.fillStyle=clock.error?gold:ice;c.fill();
    });
    return;
  }
  if(!fixed&&clock.a&&!clock.active){
    [['距 A',view.separation,12],['径向差',Math.abs(view.radial),4]].forEach(([name,n,goal],i)=>{
      const y=13+i*26,color=n>=goal?ice:gold;
      c.fillStyle='#d5e9f5';c.fillText(name,1,y+5);
      line(c,grid,54,y,159,y,5);
      if(n)line(c,color,54,y,54+105*Math.min(1,n/goal),y,5);
      c.fillStyle=color;c.fillText((Math.floor(n*10)/10).toFixed(1)+' / '+goal+' u',170,y+5,89);
    });
    return;
  }
  const phase=view.phase-Math.floor(view.phase);
  line(c,grid,0,30,260,30);
  for(let i=0;i<21;i++)line(c,grid,10+i*12,44,10+i*12,i%5?47:51);
  if(!view.signal)return;
  line(c,gold,130,1,130,43);
  c.beginPath();c.strokeStyle=ice;c.lineWidth=2;
  for(let x=0;x<=260;x++){
    const cycles=(x-130)/240+phase,delta=cycles-Math.round(cycles);
    c.lineTo(x,30-25*Math.exp(-850*delta**2)+9*Math.exp(-1800*(delta-.065)**2));
  }
  c.stroke();
}
function paintTiming(trace,state,clock,fixed){
  const view=clock.read(state,fixed?.a),{active,a,b,error}=clock;
  const adjusting=!fixed&&!!b,site=a?'B':'A';
  $('flTimeReset').hidden=!!fixed||!a||!!b||active;
  $('flTimeTrack').hidden=adjusting||active||(!fixed&&!a&&view.signal);
  $('flTimeTrack').disabled=!!state.landed;
  $('flTimeRecord').hidden=!!fixed||adjusting||!view.signal;
  $('flTimeRecord').disabled=!active&&!!view.reason;
  $('flEarlier').hidden=$('flLater').hidden=$('flCalibrate').hidden=!adjusting;
  $('flEarlier').disabled=clock.correction<=-350;
  $('flLater').disabled=clock.correction>=350;
  status('flTimeRecord',active?'停止接收':'记录 '+site);
  status('flTimeTrack',view.signal&&!fixed?(view.backAway?'背向':'朝向')+'信号':'追踪信号');
  let title,value,tip;
  if(fixed){
    title='船钟 '+shipTime(state.tick);
    value=view.signal?'下一峰 '+view.next.toFixed(1)+' s':'已校时';
    tip=view.signal?'相对 A 站 · 实时差 '+ms(view.lag*1000):
      '基线 '+ms(fixed.delay*1000)+' · 接近信号源可读实时差。';
  }else if(adjusting){
    title='时差 '+ms(clock.delay*1000);value='校正 '+ms(clock.correction);
    tip=error?'船钟'+(error>0?'快 ':'慢 ')+Math.abs(error)+' ms，按 '+(error>0?'−':'+')+' 让金点对齐青线。':
      '两站已对齐，确认校准船钟。';
  }else{
    title=active?site+' 站 · '+clock.peaks+' / 2 峰':a?'A 到达 '+a.arrival.toFixed(3)+' s':'P2 · 脉冲授时';
    value=view.signal?(Math.ceil(view.speed*10)/10).toFixed(1)+' u/s':'无信号';
    const hints={range:state.landed?'升空后追踪周期信号。':'追踪同一信号，接近后减速至 0.5 u/s 内。',
      danger:'请先飞离危险区，再减速观测。',near:'向信号源靠近或远离至少 12 u，再减速。',
      radial:'与信号源的距离需改变至少 4 u。',speed:'减速至 0.5 u/s 内，再记录 '+site+' 站。'};
    tip=active?'保持低速，连续接收两峰。':hints[view.reason]||'点「记录 '+site+'」，保持低速接收两峰。';
  }
  status('flTitle',title);status('flValue',value);status('flTip',tip);
  drawTiming(trace,view,clock,fixed);
}
function drawFlyby(c,arc){
  if(!arc)return;
  const {points,peri}=arc;
  line(c,grid,...points[0],...points.at(-1));
  c.beginPath();
  for(const p of points)c.lineTo(...p);
  c.strokeStyle=ice;c.lineWidth=1.6;c.stroke();
  for(const p of [points[0],peri,points.at(-1)]){
    c.beginPath();c.arc(...p,p===peri?3.6:2.4,0,2*Math.PI);
    c.fillStyle=p===peri?gold:ice;c.fill();
  }
}
function drawCourse(c,state,current,trail){
  // Orthographic XZ trace with height provided as a separate readout.
  const p=state.position;
  const span=Math.max(16,current?len(delta(current.position,p)):0);
  const x=v=>130+Math.max(-120,Math.min(120,(v[0]-p[0])*90/span));
  const y=v=>26+Math.max(-21,Math.min(21,(v[2]-p[2])*21/span));
  line(c,grid,0,26,260,26);line(c,grid,130,0,130,52);
  c.strokeStyle=ice;c.lineWidth=1.3;c.beginPath();
  let segment=false;
  for(let i=Math.max(0,trail.length-65);i<trail.length;i++){
    const v=trail[i];
    if(!v||len(delta(v,p))>span*1.4){segment=false;continue}
    if(!segment)c.moveTo(x(v),y(v));else c.lineTo(x(v),y(v));
    segment=true;
  }
  if(segment)c.lineTo(130,26);
  c.stroke();
  if(current){
    const q=current.position;
    line(c,gold,130,26,x(q),y(q));
    c.save();c.translate(x(q),y(q));c.rotate(Math.PI/4);
    c.strokeStyle=gold;c.lineWidth=1.5;c.strokeRect(-5,-5,10,10);c.restore();
  }
  c.save();c.translate(130,26);c.rotate(Math.atan2(state.forward[0],-state.forward[2]));
  c.fillStyle='white';c.beginPath();c.moveTo(0,-6);c.lineTo(-4,4);c.lineTo(4,4);c.fill();c.restore();
}

export function createFlightLab({bodies,discovery,research,state,journal,ui,sound}){
  const source=bodies.find(b=>b.id==='pulse');
  const meter=source?createPulseMeter(source):null,waypoints=createWaypointLog(),loads=createLoadMonitor();
  const timing=createTiming();
  let fixed,firstPass,pass,profile,showFirst=false,interruption='';
  let open=false,device,available='',enabled=false,dock,trace,lastDraw=-1,revision=-1;
  const channels=new Set();
  function ping(freq){
    const bus=sound?.scienceBus;
    if(!bus||bus.context.state!=='running')return;
    const ctx=bus.context,at=ctx.currentTime;
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.frequency.value=freq;gain.gain.setValueAtTime(.0001,at);
    gain.gain.linearRampToValueAtTime(.085,at+.009);
    gain.gain.exponentialRampToValueAtTime(.0001,at+.24);
    osc.connect(gain).connect(bus);
    channels.add(osc);
    osc.onended=()=>{osc.disconnect();gain.disconnect();channels.delete(osc)};
    osc.start(at);osc.stop(at+.25);
  }
  function report(tech,result,title){
    if(!result)return;
    const gain=research.complete(tech,result);
    ui.tell(title+(gain?'　+'+gain+' TP':''));
  }
  function activate(next){
    if(device==='P1' && next!=='P1')meter.clear();
    if(device==='P2' && next!=='P2')timing.stop();
    device=next;
    dock.dataset.device=next;
    for(const tab of dock.querySelectorAll('[data-device]')){
      tab.hidden=!available.includes(tab.dataset.device);
      tab.setAttribute('aria-pressed',String(tab.dataset.device===next));
    }
    $('flWaypoint').hidden=next!=='N1';
    $('flFlyby').hidden=next!=='N2';
    $('flHull').hidden=next!=='M1';
    $('flPulse').hidden=next!=='P1';
    $('flTiming').hidden=next!=='P2';
    lastDraw=-1;
  }
  function toggle(){
    open=!open;
    if(!open){meter?.clear();timing.stop()}
    $('flightLabKey').setAttribute('aria-expanded',String(open));
    $('flightLabPanel').hidden=!open;
    $('flightLabKey').hidden=open;
    lastDraw=-1;
  }
  function mark(position,heading){
    if(!research.has('N1'))return;
    const p=waypoints.mark(position,heading);
    if(p){
      ui.tell('已标定航点 '+suffix(p.number)+(waypoints.persistent?'':' · 仅本次'));
      if(dock)activate('N1');
    }
    return p;
  }
  function orient(position){
    const dir=unit(delta(position,state.position));
    if(!dir||state.landed)return;
    ui.onPoint(dir);ui.tell('正在对准 · 自行控制推力');
  }
  function mount(){
    dock=instrumentPanel();
    trace=$('flTrace').getContext('2d');
    trace.setTransform(2,0,0,2,0,0);
    $('flightLabKey').onclick=$('labFold').onclick=toggle;
    for(const tab of dock.querySelectorAll('[data-device]'))tab.onclick=()=>activate(tab.dataset.device);
    $('flMark').onclick=()=>mark(state.position,len(state.velocity)>.06?state.velocity:state.forward);
    $('flNext').onclick=()=>{
      const list=waypoints.points;
      if(list.length)waypoints.select(list[(list.indexOf(waypoints.current)+1)%list.length]);
    };
    $('flAim').onclick=()=>{if(waypoints.current)orient(waypoints.current.position)};
    $('flCompare').onclick=()=>{showFirst=!showFirst;lastDraw=-1};
    $('flInbound').onclick=()=>{if(pass)orient(pass.entry.position)};
    $('flRecord').onclick=()=>loads.armed?loads.stop():loads.begin();
    $('flLess').onclick=()=>meter.tune(-1);
    $('flMore').onclick=()=>meter.tune(1);
    $('flExtract').onclick=()=>{
      if(!meter.signal)orient(source.position);
      else report('P1',meter.extract(state),'已提取稳定周期');
    };
    $('flTimeTrack').onclick=()=>{
      const away=!fixed&&timing.a&&timing.read(state).backAway;
      orient(away?state.position.map((v,i)=>2*v-source.position[i]):source.position);
    };
    $('flTimeRecord').onclick=()=>timing.active?timing.stop():timing.begin(state);
    $('flTimeReset').onclick=timing.reset;
    $('flEarlier').onclick=()=>timing.tune(-1);
    $('flLater').onclick=()=>timing.tune(1);
    $('flCalibrate').onclick=()=>{
      const result=timing.calibrate(state);
      if(result)report('P2',result,'船钟已校准 · 已建立时差基线');
      else ui.tell('两站尚未对齐 · '+(timing.error>0?'按 − 调慢':'按 + 调快')+'船钟');
    };
  }
  function paintFlyby(){
    if(interruption&&$('message')?.textContent===interruption)ui.tell('');
    const last=research.latestFlyby;
    const r=showFirst?firstPass:last;
    if(pass!==r){
      pass=r;
      profile=r?arcProfile(r,260,52):null;
    }
    $('flCompare').hidden=!last||last===firstPass;
    $('flInbound').hidden=!r;
    $('flInbound').disabled=!r||!!state.landed||len(delta(state.position,r.entry.position))<.05;
    $('flTrace').hidden=!r;
    if(!r){
      status('flTitle','N2 · 引力助航');
      status('flValue',interruption?'已中止':'自动记录');
      status('flTip',interruption?interruption+'。在机动面板重新选线。':'扫描或靠近带环行星，在机动面板比较路线。滑行至离场。');
      return;
    }
    status('flCompare',showFirst?'看最近':'看首次');
    status('flTitle',(r===firstPass?'首次':'最近')+' · '+discovery.name(r.id));
    status('flValue','偏转 '+r.turn.toFixed(1)+'°');
    status('flTip',(interruption?'上次尝试 · '+interruption+'。 ':'')+'近点 '+r.height.toFixed(2)+' u · '+r.time.toFixed(1)+' s'+
      (r.exitError!=null?' · 出口误差 '+r.exitError.toFixed(1)+'°':r.planned?' · 预计 '+r.planned.turn.toFixed(1)+'°':' · 自由掠行'));
    drawFlyby(trace,profile);
  }
  function paint(hull){
    trace.clearRect(0,0,260,52);
    if(device!=='N2')$('flTrace').hidden=false;
    if(device==='N2'){
      paintFlyby();
    }else if(device==='N1'){
      const p=waypoints.current,diff=p&&delta(p.position,state.position);
      const distance=p?len(diff):0;
      status('flTitle',p?'航点 '+suffix(p.number)+' · ΔY '+(Math.round(diff[1]*10)/10).toFixed(1):'N1 · 航迹标定');
      status('flValue',p?distance.toFixed(1)+' u':'未标定');
      $('flNext').disabled=waypoints.points.length<2;
      $('flAim').disabled=!p||state.landed||distance<.05;
      status('flTip',!p?'标定当前位置，或在星图选取一段航迹。':
        waypoints.done?'已取得复航基线 · 可继续标定。':
        waypoints.far?'对准航点，反向回访至 2 u 内。':'沿标定时的航向飞离至少 8 u。');
      drawCourse(trace,state,p,journal.trail);
    }else if(device==='M1'){
      const {pair,result,armed}=loads;
      status('flTitle',hull?discovery.name(hull.id)+' · 相对载荷':'M1 · 船壳载荷');
      status('flValue',hull?'高度 '+hull.height.toFixed(2)+' u':'无气流');
      status('flTip',result?'载荷曲线 · 高层 '+result.high+'% / 低层 '+result.low+'%':
        !armed?'先启动记录，缓降穿过两层大气。':
        !pair.id?'正在记录 · 缓慢穿过同一天体的大气层。':
        discovery.name(pair.id)+(pair.high?' · 已测高层，继续缓降。':' · 已测低层，升高复测。'));
      status('flRecord',armed?'停止记录':result?'重新测量':'开始记录');
      drawHull(trace,hull,pair);
    }else if(device==='P2'){
      paintTiming(trace,state,timing,fixed);
    }else{
      status('flTitle',meter.signal?'已接收 '+meter.count+' / 3 峰':'P1 · 搜寻周期信号');
      status('flValue','窗口 '+meter.seconds.toFixed(1)+' s');
      status('flTip',!meter.signal?'对准信号源后推进，收到脉冲请减速。':
        meter.extracted?'已记录稳定周期 '+source.period.toFixed(1)+' 秒。':
        meter.ready?'双峰对齐 · 可提取稳定周期。':'调节金色波形间隔，对齐青色实测波峰。');
      status('flExtract',meter.signal?'提取周期':'追踪信号');
      $('flExtract').disabled=meter.signal?(!meter.ready||meter.extracted):!!state.landed;
      $('flLess').disabled=!meter.signal||meter.seconds<=2.8;
      $('flMore').disabled=!meter.signal||meter.seconds>=6.8;
      drawPulse(trace,meter,source.period);
    }
  }
  function update(active){
    if(!active){
      enabled=false;
      if(dock&&!dock.hidden)dock.hidden=true;
      return;
    }
    if(revision!==research.revision){
      revision=research.revision;
      const ids=Object.keys(tools).filter(id=>research.has(id)&&(id[0]!=='P'||meter));
      const upgraded=device==='P1'&&ids.includes('P2')&&!available.includes('P2');
      if(ids.includes('P2'))fixed=research.evidence.find(r=>r.tech==='P2');
      if(ids.includes('N2')){
        firstPass=research.evidence.find(r=>r.tech==='N2');
        if(pass!==research.latestFlyby)showFirst=false;
      }
      available=ids.join();
      if(available){
        if(!dock)mount();
        activate(upgraded?'P2':ids.includes(device)?device:ids[0]);
      }
    }
    enabled=!!available;
    if(!enabled)return;
    if(dock.hidden)dock.hidden=false;
    if(available.includes('N1'))report('N1',waypoints.sample(state),'已建立复航基线');
    const hull=available.includes('M1')&&(loads.armed||open&&device==='M1')?readHull(state,bodies):null;
    if(loads.armed)report('M1',loads.sample(state,hull),'已记录载荷曲线');
    if(!fixed&&available.includes('P2')){
      const event=timing.sample(state);
      if(event==='peak'||event==='A'||event==='B')ping(622.25);
      if(event==='lost')ui.tell('接收中断 · 稳定后重新记录本站');
      if(event==='reset')ui.tell('航迹变更 · 请重新选取授时位置');
    }
    if(!open){
      status('flStatus',loads.armed?'载荷记录中':device==='P2'&&fixed?'船钟 '+shipTime(state.tick):'飞行仪器');
      return;
    }
    if(device==='P1'){
      const beat=meter.sample(state);
      if(beat?.incoming)ping(622.25);
      if(beat?.reference)ping(311.13);
    }
    if(lastDraw<0||Math.abs(state.tick-lastDraw)>=4){
      paint(hull);lastDraw=state.tick;
    }
  }
  // A failed attempt is a session-only hint, never a research record.
  function noteInterruption(text){
    if(text!==interruption){interruption=text;lastDraw=-1}
  }
  function prepareFlyby(){
    noteInterruption('');
    // Fold the waypoint display so it cannot cover the ship on a phone.
    // A running timing or load observation is independent of navigation.
    if(!dock||!available.includes('N2')||!['N1','N2'].includes(device))return;
    if(open)toggle();
    activate('N2');
  }
  return {update,mark,waypoints,prepareFlyby,noteInterruption,get mapped(){return research.has('N1')},
    key(code){
      if(code!=='KeyI'||!enabled||!dock)return false;
      toggle();return true;
    },
    dispose(){
      for(const osc of channels)osc.stop();
      dock?.remove();
    }};
}
