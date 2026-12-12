import * as T from 'three';
import {flightConfig} from './tuning.mjs';
const $ = id=>document.getElementById(id);
function write(id,text) {
  const node = $(id);
  if (node.textContent !== text) node.textContent = text;
}
export function instruments(bodies,rig) {
  const {camera} = rig;
  const hud = $('hud'), data = hud.dataset;
  const byId = new Map(bodies.map(b=>[b.id,b]));
  const v = new T.Vector3(), velocity = new T.Vector3();
  let expires = 0, pin = null, all = false, flown = false;
  const labels = bodies.map(body=>{
    const div = document.createElement('div');
    const arrow = document.createElement('i'), name = document.createElement('span');
    div.append(arrow,name);
    div.hidden = true;
    $('markers').append(div);
    return {body,div,arrow,name,x:0,y:0};
  });
  function locate() {
    for (const item of labels) {
      const {body,div,arrow,name} = item;
      const selected = body.id === pin;
      div.hidden = !all && !selected;
      if (div.hidden) continue;
      div.classList.toggle('pinned',selected);
      v.fromArray(body.position);
      const distance = v.distanceTo(camera.position);
      v.applyMatrix4(camera.matrixWorldInverse);
      const behind = v.z >= 0;
      v.z = -Math.max(.001,Math.abs(v.z));
      v.applyMatrix4(camera.projectionMatrix);
      const outside = behind || Math.abs(v.x)>.82 || Math.abs(v.y)>.64;
      const angle = Math.atan2(-v.y,v.x);
      if (outside) {
        const radius = 1/Math.max(Math.abs(Math.cos(angle))/.88,Math.abs(Math.sin(angle))/.62);
        v.x = Math.cos(angle)*radius; v.y = -Math.sin(angle)*radius;
      }
      arrow.textContent = outside ? '➜' : '◇';
      arrow.style.transform = 'rotate('+(outside?angle:0)+'rad)';
      name.textContent = body.name+' · '+Math.round(distance)+' u';
      let left = T.MathUtils.clamp((1+v.x)*innerWidth/2,82,innerWidth-82);
      const top = (1-v.y)*innerHeight/2-(outside?0:32);
      // Resolve crowded off-screen clusters without covering flight controls.
      if (!rig.cockpit && Math.abs(left-innerWidth/2)<125 && top>innerHeight*.55 && top<innerHeight*.82)
        left = T.MathUtils.clamp(innerWidth/2+(left<=innerWidth/2?-1:1)*154,82,innerWidth-82);
      let y = top;
      for (let step=0;step<18;step++) {
        y = top+Math.ceil(step/2)*(step%2?26:-26);
        if (y<66 || y>innerHeight-88) continue;
        let free = true;
        for (const prev of labels) {
          if (prev===item) break;
          if (!prev.div.hidden && Math.abs(prev.x-left)<150 && Math.abs(prev.y-y)<25) { free = false; break; }
        }
        if (free) break;
      }
      item.x = left; item.y = T.MathUtils.clamp(y,66,innerHeight-88);
      div.style.left = left+'px'; div.style.top = item.y+'px';
    }
  }
  function tell(text) { write('message',text); expires = performance.now()+2850; }
  function project(node,local,enabled) {
    node.hidden = !enabled || local.z>=0;
    if (node.hidden) return;
    local.applyMatrix4(camera.projectionMatrix);
    node.hidden = Math.abs(local.x)>.95 || Math.abs(local.y)>.9;
    node.style.left = (1+local.x)*50+'%';
    node.style.top = (1-local.y)*50+'%';
  }
  function update(s,command,nose,predict) {
    const speed = velocity.fromArray(s.velocity).length(), focus = byId.get(s.focusId);
    const known = focus && s.discoveries.includes(focus.id);
    const degrees = Math.round(T.MathUtils.radToDeg(Math.atan2(s.forward[0],-s.forward[2])));
    write('heading',String((degrees+360)%360).padStart(3,'0')+'°');
    write('speed',speed.toFixed(2));
    $('bar').firstElementChild.style.width = Math.min(100,speed/flightConfig.cruiseSpeed*100)+'%';
    write('motion',s.braking?'全向制动':s.cruise?'深空巡航':s.throttle>0?'主引擎推进':s.throttle<0?'逆向推进':speed>flightConfig.maxSpeed?'高速滑行':'惯性滑行');
    $('center').hidden = !rig.looking;
    write('target',focus?.name ?? '搜索信号');
    write('distance',focus ? v.fromArray(focus.position).distanceTo(camera.position).toFixed(1)+' u' : '朝向附近天体');
    write('action',known?'已记录':command.scan && focus?'扫描中':'按住扫描');
    $('scan').lastElementChild.style.width = known?'0':s.scanProgress*100+'%';
    if (command.scan && !focus) tell('将船头朝向天体，靠近后扫描');
    if (performance.now()>expires) write('message','');
    let warning = '';
    for (const b of bodies) {
      if (!b.radius) continue;
      v.fromArray(b.position).sub(camera.position);
      const gap = v.length()-b.radius, closing = v.normalize().dot(velocity);
      const stop = closing*closing/(2*flightConfig.brakeAccel);
      const miss = (gap+b.radius)*Math.sqrt(Math.max(0,1-(closing/Math.max(.001,speed))**2));
      if (gap<3 || (closing>0 && miss<b.radius+3 && gap<stop+closing*.9+2))
        warning = b.name+'　距边界 '+gap.toFixed(1)+' u　注意避让';
    }
    write('caution',warning);
    if (pin || all) locate();
    project($('aim'),nose,!rig.looking);
    project($('drift'),v.copy(velocity).transformDirection(camera.matrixWorldInverse),predict && speed>.01);
    if (!flown && s.throttle) flown = true;
    if (flown && s.tick>600) data.taught = 'true';
    data.tick = s.tick; data.throttle = command.throttle;
    data.x = s.position[0]; data.y = s.position[1]; data.z = s.position[2];
    data.recoveries = s.recoveries; data.focus = s.focusId ?? '';
    data.discoveries = s.discoveries.join(','); data.zoom = rig.zoom;
    data.view = rig.looking ? 'look' : rig.cockpit ? 'cockpit' : 'chase';
    data.cabin = rig.cockpit; data.danger = !!warning;
  }
  return {update,tell,get pin(){return pin;},get all(){return all;},
    select(id){pin=id; all=false; locate();},
    markers(){all=!all; pin=null; locate();}};
}
