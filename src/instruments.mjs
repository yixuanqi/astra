import * as T from 'three';
import {flightConfig,recoveryConfig} from './tuning.mjs';
import {orbitLimits} from './orbit.mjs';
import {capability} from './catalog.mjs';
import {contactRadius, firstContact} from './recovery.mjs';
const $ = id=>document.getElementById(id);
function write(id,text) {
  const node = $(id);
  if (node.textContent !== text) node.textContent = text;
}
const cause = {capture:'黑洞捕获 · 信号重连',pressure:'深层超压',heat:'高温救援',impact:'高速撞击'};
const rescue = {trail:'已回到安全航迹',local:'已就近脱险',spawn:'已返回初始航迹'};
const fields = {
  heat:'热流', pressure:'压力', tide:'潮汐', beam:'辐射', stream:'物质流', eclipse:'食分',
  ring:'冰环', belt:'碎石', dust:'尘埃', aurora:'极光', cloud:'云量', pulse:'脉冲', atmosphere:'大气',
};
const fieldOrder = Object.keys(fields);
// X cancels the whole velocity vector, so compare distances along that
// vector. Include an extra second of powered flight before the pilot reacts.
export function approachWarning(s,command,bodies,safeBody,out={}) {
  const [vx,vy,vz] = s.velocity, speed = Math.hypot(vx,vy,vz);
  out.body = null;
  if (s.landed || speed<.12) return out;
  const a = command.cruise ? flightConfig.cruiseAccel : Math.abs(command.throttle || 0)*flightConfig.thrustAccel;
  const cap = command.cruise ? flightConfig.cruiseSpeed : Math.max(speed,flightConfig.maxSpeed);
  const nextSpeed = Math.min(cap,speed+a);
  let nearest = Infinity;
  for (const b of bodies) {
    if (!b.radius || b.id===safeBody || b.id===s.sliding) continue;
    const radius = contactRadius(b);
    const x = b.position[0]-s.position[0], y = b.position[1]-s.position[1], z = b.position[2]-s.position[2];
    const d = Math.hypot(x,y,z), along = (x*vx+y*vy+z*vz)/speed;
    const gap = d-radius, closing = along*speed/d;
    if (closing<=0 || (capability(b).surface && speed<flightConfig.touchdownSpeed)) continue;
    const gravity = (b.mu ?? 0)/(radius*radius);
    if (command.maneuver?.id===b.id && s.piloting && closing*closing < 2*(orbitLimits.accel-gravity)*gap) continue;
    const pad = Math.min(recoveryConfig.clearance,.25*speed);
    const chord2 = (radius+pad)**2 - Math.max(0,d*d-along*along);
    if (chord2<0 && gap>=pad) continue;
    const entry = Math.max(0,along-Math.sqrt(Math.max(0,chord2)));
    const decel = Math.max(.01,flightConfig.brakeAccel-gravity);
    const stop = speed*speed/(2*decel);
    if (entry>nextSpeed+nextSpeed*nextSpeed/(2*decel) || entry>=nearest) continue;
    nearest = entry;
    out.body = b;
    out.gap = gap;
    out.closing = closing;
    out.stop = stop;
    out.margin = entry-stop;
  }
  return out;
}
export function instruments(bodies,rig) {
  const {camera} = rig;
  const hud = $('hud'), data = hud.dataset;
  const byId = new Map(bodies.map(b=>[b.id,b]));
  const v = new T.Vector3(), velocity = new T.Vector3();
  const eye = [], direction = [], alert = {};
  let expires = 0, pin = null, all = false, flown = false, contactTick = -1;
  const labels = bodies.map(body=>{
    const div = document.createElement('div');
    const arrow = document.createElement('i'), name = document.createElement('span');
    div.append(arrow,name);
    div.hidden = true;
    $('markers').append(div);
    return {body,div,arrow,name,x:0,y:0};
  });
  function locate() {
    const beacon = $('beacon');
    beacon.hidden = true;
    $('align').hidden = !pin;
    data.pin = pin ?? '';
    if (!pin) data.range = data.closing = data.occluded = '';
    camera.position.toArray(eye);
    for (const item of labels) {
      const {body,div,arrow,name} = item;
      const selected = body.id === pin;
      div.hidden = !all && !selected;
      div.classList.toggle('pinned',selected);
      if (div.hidden) continue;
      v.fromArray(body.position);
      const distance = v.distanceTo(camera.position);
      const covered = firstContact(eye,body.position,bodies,body,null,false);
      div.classList.toggle('occluded',!!covered);
      const closing = distance ? ((v.x-eye[0])*velocity.x+(v.y-eye[1])*velocity.y+
        (v.z-eye[2])*velocity.z)/distance : 0;
      v.applyMatrix4(camera.matrixWorldInverse);
      const behind = v.z >= 0;
      v.z = -Math.max(.001,Math.abs(v.z));
      v.applyMatrix4(camera.projectionMatrix);
      const outside = behind || Math.abs(v.x)>.82 || Math.abs(v.y)>.64;
      if (selected && !behind && Math.abs(v.x)<.96 && Math.abs(v.y)<.94) {
        beacon.hidden = false;
        beacon.style.left = (1+v.x)*50+'%';
        beacon.style.top = (1-v.y)*50+'%';
        beacon.classList.toggle('occluded',!!covered);
      }
      // The warning already gives name, range to contact and closing
      // speed. Keep the precise reticle, or just an arrow if off-screen.
      const duplicate = selected && alert.body===body;
      name.hidden = duplicate;
      if (duplicate && !beacon.hidden) div.hidden = true;
      if (outside) {
        const radius = Math.max(Math.abs(v.x)/.88,Math.abs(v.y)/.62);
        if (radius<1e-6) v.y = -.62;
        else {v.x/=radius;v.y/=radius;}
      }
      const angle = Math.atan2(-v.y*innerHeight,v.x*innerWidth);
      arrow.textContent = outside ? '➜' : covered ? '◌' : '◇';
      arrow.style.transform = 'rotate('+(outside?angle:0)+'rad)';
      let text = body.name+' · '+Math.round(distance)+' u';
      if (selected) {
        if (covered) text+='\n'+covered.name+' 遮挡';
        else if (Math.abs(closing)>.5) text+='\n'+(closing>0?'接近 ':'远离 ')+Math.abs(closing).toFixed(1)+' u/s';
        data.range = distance.toFixed(3);
        data.closing = closing.toFixed(3);
        data.occluded = covered?.id ?? '';
      }
      if (name.textContent!==text) name.textContent = text;
      let left = T.MathUtils.clamp((1+v.x)*innerWidth/2,82,innerWidth-82);
      const top = (1-v.y)*innerHeight/2-(outside?0:selected?46:32);
      // Resolve crowded off-screen clusters without covering flight controls.
      if (!rig.cockpit && Math.abs(left-innerWidth/2)<125 && top>innerHeight*.55 && top<innerHeight*.82)
        left = T.MathUtils.clamp(innerWidth/2+(left<=innerWidth/2?-1:1)*154,82,innerWidth-82);
      let y = top;
      for (let step=0;step<30;step++) {
        y = top+Math.ceil(step/2)*(step%2?26:-26);
        if (y<86 || y>innerHeight-78) continue;
        if (selected && left>innerWidth-180 && y<135) continue;
        if (left<172 && y<(innerHeight<600?165:222) && (innerWidth<761 || innerHeight<520)) continue;
        let free = true;
        for (const prev of labels) {
          if (prev===item) break;
          if (!prev.div.hidden && Math.abs(prev.x-left)<163 && Math.abs(prev.y-y)<25) { free = false; break; }
        }
        if (free) break;
      }
      item.x = left; item.y = T.MathUtils.clamp(y,66,innerHeight-88);
      div.style.left = left+'px'; div.style.top = item.y+'px';
    }
  }
  function tell(text) { write('message',text); expires = performance.now()+2850; }
  function recovered(s) {
    const event = s.contact;
    if (!event || event.kind==='manual') return tell('已返回初始航迹　·　日志已保留');
    tell((cause[event.kind] ?? '航迹恢复')+'　'+(rescue[event.source] ?? '已脱险')+'　·　日志已保留');
  }
  function reportContact(s) {
    const e = s.contact;
    if (!e || e.tick===contactTick) return;
    contactTick = e.tick;
    data.contact = e.kind;
    data.contactTick = e.tick;
    data.contactBody = e.id ?? '';
    data.contactSource = e.source ?? '';
    data.normalSpeed = e.normalSpeed;
    data.tangentSpeed = e.tangentSpeed;
    const body = byId.get(e.id);
    if (!body) return;
    const water = capability(body).surface==='water';
    if (e.kind==='skim') tell(water?'擦水滑行　·　空格或升空可离水':'冰面滑行　·　可制动或升空');
    if (e.kind==='hard') tell('硬接触　·　下沉 '+e.normalSpeed.toFixed(1)+' u/s');
    if (e.kind==='land') tell(body.name+(water?'　·　平稳溅落':'　·　冰面着陆'));
  }
  function environment(field,peaks) {
    const gauge = $('environment');
    // One compact readout, with hazards taking priority over ambient effects.
    const key = field && fieldOrder.find(k=>(peaks?.[k] ?? field[k])>.015);
    const level = key ? peaks?.[key] ?? field[key] : 0;
    gauge.hidden = !key;
    data.field = key ?? '';
    data.level = key ? level.toFixed(3) : '';
    if (!key) return;
    const value = Math.round(level*100)+'%';
    write('medium',fields[key]);
    write('level',value);
    gauge.style.setProperty('--level',value);
  }
  function project(node,local,enabled,edge = false) {
    node.hidden = !enabled || (!edge && local.z>=0);
    if (node.hidden) return;
    const behind = local.z>=0;
    local.z = -Math.max(.0001,Math.abs(local.z));
    local.applyMatrix4(camera.projectionMatrix);
    const radius = Math.max(Math.abs(local.x)/.9,Math.abs(local.y)/.69);
    const outside = behind || radius>1;
    node.hidden = !edge && outside;
    node.classList.toggle('edge',outside);
    if (outside && edge) {
      if (radius<.0001) {local.x=0;local.y=-.69;}
      else local.multiplyScalar(1/radius);
      node.style.setProperty('--angle',Math.atan2(-local.y*innerHeight,local.x*innerWidth)+'rad');
    }
    node.style.left = (1+local.x)*50+'%';
    node.style.top = (1-local.y)*50+'%';
  }
  function update(s,command,nose,safeBody) {
    reportContact(s);
    environment(s.environment,s.peaks);
    data.sliding = s.sliding ?? '';
    const speed = velocity.fromArray(s.velocity).length(), focus = byId.get(s.focusId);
    const known = focus && s.discoveries.includes(focus.id);
    const degrees = Math.round(T.MathUtils.radToDeg(Math.atan2(s.forward[0],-s.forward[2])));
    write('heading',String((degrees+360)%360).padStart(3,'0')+'°');
    write('speed',speed.toFixed(2));
    $('bar').firstElementChild.style.width = Math.min(100,speed/flightConfig.cruiseSpeed*100)+'%';
    write('motion',s.landed?'已着陆':s.braking?'全向制动':s.slowing?'精细减速':
      s.sliding?(capability(byId.get(s.sliding)).surface==='water'?'擦水滑行':'冰面滑行'):
      s.piloting?(command.mode==='explore'?'自动机动':'引导点火'):s.approachId?'接近辅助':
      s.cruise?'深空巡航':s.throttle>0?'主引擎推进':s.throttle<0?'逆向推进':
      command.lift?'垂直推进':command.strafe?'侧向推进':speed>flightConfig.maxSpeed?'高速滑行':'惯性滑行');
    $('center').hidden = !rig.looking;
    write('target',focus?.name ?? '搜索信号');
    const signal = s.environment?.signal ?? 1;
    data.signal = signal.toFixed(3);
    const strength = signal<.995 ? '信号 '+Math.round(100*signal)+'%' : '';
    write('distance',focus ? v.fromArray(focus.position).distanceTo(camera.position).toFixed(1)+' u '+strength :
      strength || '朝向附近天体');
    write('action',known?'已记录':command.scan && focus?'扫描中':'按住扫描');
    $('scan').lastElementChild.style.width = known?'0':s.scanProgress*100+'%';
    if (command.scan && !focus) tell('将船头朝向天体，靠近后扫描');
    if (performance.now()>expires) write('message','');
    approachWarning(s,command,bodies,safeBody,alert);
    data.threat = alert.body?.id ?? '';
    data.brakeDistance = alert.body ? alert.stop.toFixed(2) : '';
    data.brakeMargin = alert.body ? alert.margin.toFixed(2) : '';
    const warning = alert.body ? alert.body.name+'　'+alert.gap.toFixed(1)+' u · 接近 '+
      alert.closing.toFixed(1)+' u/s　制动距 '+alert.stop.toFixed(1)+' u　'+(alert.margin<0?'紧急避让':'请制动') : '';
    write('caution',warning);
    if (pin || all) locate();
    project($('aim'),nose,true,true);
    project($('drift'),v.copy(velocity).transformDirection(camera.matrixWorldInverse),speed>.01,true);
    if (command.aim && !command.maneuver) {
      project($('sight'),v.fromArray(command.aim).transformDirection(camera.matrixWorldInverse),v.z>-.9998);
    } else $('sight').hidden = true;
    if (!flown && s.throttle) flown = true;
    if (flown && s.tick>600) data.taught = 'true';
    data.yaw = degrees; data.lift = command.lift; data.strafe = command.strafe;
    data.tick = s.tick; data.throttle = command.throttle;
    data.x = s.position[0]; data.y = s.position[1]; data.z = s.position[2];
    data.recoveries = s.recoveries; data.focus = s.focusId ?? '';
    data.discoveries = s.discoveries.join(','); data.zoom = rig.zoom;
    data.view = rig.looking ? 'look' : rig.cockpit ? 'cockpit' : 'chase';
    data.cabin = rig.cockpit; data.danger = !!warning;
  }
  function point() {
    const target = byId.get(pin);
    if (!target) return tell('打开星图，点选天体名称标记方向');
    v.fromArray(target.position).sub(camera.position);
    if (v.lengthSq()>1e-12) api.onPoint(v.normalize().toArray(direction));
  }
  $('align').onclick = point;
  const api = {update,tell,recovered,point,get pin(){return pin;},get all(){return all;},
    select(id){pin=id; all=false; locate();},
    markers(){all=!all; pin=null; locate();}};
  return api;
}
