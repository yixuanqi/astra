import * as T from 'three';
import {capability} from './catalog.mjs';
import {createOrbitComputer, createTracking, orbitLimits} from './orbit.mjs';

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
  const r = body.radius+o.altitude, target = body.radius+o.height;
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

export function createNavigation(bodies,state,ui,menu,discovery) {
  const planets = bodies.filter(b=>capability(b).orbit);
  const find = id=>planets.find(b=>b.id===id);
  const computer = createOrbitComputer(bodies);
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
  const hud = $('hud').dataset;
  $('planHelp').setAttribute('aria-live','polite');
  const warning = o=>o.blocked ? discovery.name(o.blocked)+' 遮挡航路，请绕行' : o.warning;
  hud.plan = hud.destination = hud.landed = '';
  hud.stable = hud.piloting = 'false';
  function stop(announce = true) {
    if (!plan) return;
    plan = null; track = false; ring.visible = false;
    $('flightPlan').hidden = true;
    $('plan').setAttribute('aria-pressed','false');
    hud.plan = hud.destination = '';
    hud.stable = hud.piloting = 'false';
    hud.orbit = hud.altitude = hud.radial = hud.engine = '';
    if (announce) ui.tell('机动已结束　·　自由驾驶');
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
    write('modeHelp',modes[mode][1]);
    if ($('panel').dataset.section==='planner') preview();
  }
  function preview() {
    const b = find(draft.id);
    const info = discovery.info(b.id);
    const confirmed = info.scanned || info.landed || state.landed===b.id;
    const o = computer.read(state,draft,draftReading);
    plot($('preview'),b,state,o);
    for (const button of $('destinations').children) {
      button.textContent = discovery.name(button.dataset.id);
      button.setAttribute('aria-pressed',String(button.dataset.id===b.id));
      button.disabled = Boolean(state.landed && state.landed!==button.dataset.id);
    }
    write('routeType',o.type==='impact' && (!confirmed || !capability(b).surface) ? '预计接触' : types[o.type]);
    write('distanceInfo','高度 '+fixed(o.altitude)+' u　升降 '+signed(o.radial)+' u/s');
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
    $('landStart').hidden = !!state.landed || (confirmed && !canLand);
    write('landStart',confirmed ? prefix+'降落' : '尝试降落');
    const hint = !confirmed ? '未扫描，着陆条件未知。' : canLand ? '' : '气态行星仅支持环绕。';
    write('planHelp',warning(o) || hint+modes[mode][1]);
  }
  function show(section) {
    if (section==='guide') $('guideModes').append($('modes'));
    if (section!=='planner') return;
    $('missionModes').append($('modes'));
    draft.id = state.landed || plan?.id || find(ui.pin)?.id || find(state.focusId)?.id || nearest().id;
    draft.kind = state.landed ? 'launch' : 'orbit';
    if (plan) { draft.height = plan.height; draft.direction = plan.direction; }
    preview();
  }
  function nearest() {
    let best = Infinity, b;
    for (const planet of planets) {
      const p=planet.position, x=state.position;
      const gap = Math.hypot(p[0]-x[0],p[1]-x[1],p[2]-x[2])-planet.radius;
      if (gap<best) {best = gap; b = planet;}
    }
    return b;
  }
  function start(kind) {
    if (kind==='land' && !capability(find(draft.id)).surface) {
      write('planHelp','未找到可锁定的着陆航路。可先入轨，对准目标后按住扫描。');
      return;
    }
    plan = {...draft,kind,epoch:state.inputEpoch};
    body = find(plan.id);
    lastTick = -Infinity;
    track = mode!=='manual';
    hud.plan = kind; hud.destination = body.id;
    $('plan').setAttribute('aria-pressed','true');
    $('flightPlan').hidden = false;
    $('burn').hidden = mode!=='guided';
    write('routeName',discovery.name(body.id));
    write('message','');
    if (ui.pin || ui.all) ui.select(null);
    menu();
  }
  for (const b of planets) {
    const button = document.createElement('button');
    button.textContent=discovery.name(b.id); button.dataset.id=b.id;
    button.onclick=()=>{draft.id=b.id; preview();};
    $('destinations').append(button);
  }
  for (const b of $('modes').children) b.onclick=()=>setMode(b.dataset.mode);
  $('height').oninput=e=>{draft.height=Number(e.target.value);preview();};
  $('direction').onclick=()=>{draft.direction*=-1;preview();};
  $('orbitStart').onclick=()=>start(state.landed?'launch':'orbit');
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
    if (plan && track) followHorizon(s,command);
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
    const nearby = o.altitude<8 || (o.altitude<26 && o.radial<-.5 && o.periapsis<9);
    $('approach').hidden = !nearby && !state.landed;
    if (state.landed) {
      write('approach',discovery.name(b.id)+'　已着陆　·　打开机动起飞');
    } else if (nearby) {
      const approaching = o.radial<-.1;
      const status = o.type==='orbit' ? '环绕' : approaching ? '接近 '+fixed(-o.radial)+' u/s' :
        o.type==='flyby' ? '飞掠' : '低空';
      const prompt = o.type==='impact' && approaching && o.brakingDistance+.9*(-o.radial)+3>o.altitude
        ? '　·　建议制动' : '';
      write('approach',discovery.name(b.id)+'　高度 '+fixed(o.altitude)+' u　·　'+status+prompt);
    }
  }
  function gear() {
    let clearance = Infinity;
    const p = state.position;
    for (const b of planets) {
      if (!capability(b).surface) continue;
      const c=b.position;
      clearance = Math.min(clearance,Math.hypot(p[0]-c[0],p[1]-c[1],p[2]-c[2])-b.radius);
    }
    return clamp((1.6-clearance)/1.35,0,1);
  }
  function draw(visible,showPath) {
    ring.visible = !!plan && visible && showPath && plan.kind!=='land';
    hud.landed = state.landed || '';
    hud.piloting = String(!!state.piloting && !!plan);
    // Keep captured touch targets in place through liftoff and touchdown.
    // Hiding one under a finger can send the release click to a neighbor.
    $('liftOff').hidden = !state.landed && !state.sliding && !$('liftOff').classList.contains('pressed');
    if (!visible) return;
    if (!plan) { notice();return; }
    $('approach').hidden = true;
    const o = computer.read(state,plan,dial);
    updateClearance(o,body);
    const grounded = state.landed && plan.kind!=='launch';
    hud.orbit = o.type; hud.stable = String(o.stable);
    hud.altitude = o.altitude.toFixed(4);
    hud.radial = o.radial.toFixed(4);
    hud.engine = Math.hypot(...state.engine).toFixed(4);
    if (state.tick-lastTick>=6) {
      lastTick = state.tick;
      if (ring.visible) {
        const count = computer.preview(state,plan,positions);
        ring.position.fromArray(body.position);
        for (let i=0;i<count*3;i++) coords[i] = positions[i]-body.position[i%3];
        path.setDrawRange(0,count);
        path.attributes.position.needsUpdate = true;
      }
      if (!folded) plot($('dial'),body,state,o);
    }
    write('routeName',discovery.name(body.id));
    write('phase',grounded?'已着陆':o.phase);
    $('burn').hidden = mode!=='guided' || (!!grounded && !$('burn').classList.contains('pressed'));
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
    const instruction = grounded?'可下放探测车，或选择起飞':
      o.stable ? (mode==='explore'?'自动维持轨道，可随时接管':'已入轨，可松手滑行') :
      mode==='manual'?o.advice :
      mode==='guided' && !state.piloting ? '按住点火，松开滑行' :
      o.advice;
    write('advice',warning(o) || instruction);
    write('replan',grounded?'起飞':'调整');
  }
  return {prepare,control,ring,draw,show,stop,gear,
    detach(){track = false;},
    follow(){if (plan && mode!=='manual') track = true;},
    takeover(){if (mode!=='manual') stop();},
    get mode(){return mode;}, get safeBody(){return safeBody;}, get active(){return !!plan;},
    dispose(){ring.removeFromParent(); path.dispose();ring.material.dispose();},
  };
}
