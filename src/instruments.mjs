import * as T from 'three';
import {flightConfig} from './tuning.mjs';
import {capability} from './catalog.mjs';
import {riftSector} from './rift-study.mjs';
import {profile} from './discovery.mjs';
import {systemAt} from './catalog.mjs';
import {cruiseStops} from './deep-space.mjs';
import {contactRadius, elevationAt, firstContact} from './recovery.mjs';
const $ = id=>document.getElementById(id);
function write(id,text) {
  const node = $(id);
  if (node.textContent !== text) node.textContent = text;
}
const cause = {rift:'触及裂隙碎岩',capture:'黑洞捕获 · 信号重连',pressure:'深层超压',thermal:'高温救援',impact:'高速撞击',hard:'硬接触'};
const rescue = {trail:'已回到安全航迹',local:'已就近脱险',spawn:'已返回初始航迹',landed:'已回到着陆点',orbit:'已回到安全轨道',saved:'已回到安全航迹'};
const hazards = {pressure:'深层高压',capture:'捕获边界',thermal:'高温区'};
const fields = {
  heat:'热流', pressure:'压力', tide:'潮汐', beam:'辐射', stream:'物质流', eclipse:'食分',
  ring:'冰环', belt:'碎石', dust:'尘埃', aurora:'极光', cloud:'云量', pulse:'脉冲', atmosphere:'大气',
};
const fieldOrder = Object.keys(fields);
// The receiver follows the nose, including when the pilot looks away. Its
// sweep and the result lifetime both use simulation time, not CSS timers.
const scanHint='将船头朝向天体，靠近后扫描';
function createReceiver(hud,discovery) {
  const sweep=document.createElement('div');
  sweep.id='scanSweep';
  sweep.setAttribute('aria-hidden','true');
  sweep.hidden=true;
  $('aim').append(sweep);
  const result=document.createElement('section');
  result.id='scanResult';
  result.setAttribute('role','status');
  result.setAttribute('aria-atomic','true');
  result.hidden=true;
  result.innerHTML=`
    <div class="scanHeader">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V4h5m8 0h5v5m0 6v5h-5M8 20H3v-5M8 12l3 3 5-6"/></svg>
      <span id="scanResultStatus"></span>
      <span id="scanResultCode"></span>
      <span id="scanResultReward"></span>
    </div>
    <div class="scanIdentity"><b id="scanResultTitle"></b><span id="scanResultType"></span></div>
    <div id="scanResultAccess"></div>
    <div id="scanResultFact"></div>`;
  hud.append(result);
  let until=null, held=false, shown=null;
  function show(body,award,persistent,review=false) {
    const {type,access,fact}=profile(body);
    result.style.setProperty('--target-tint',body.color);
    write('scanResultStatus',review?'扫描记录':'扫描完成');
    write('scanResultCode',discovery.code(body.id));
    write('scanResultReward',[award>0?'+'+award+' TP':'',persistent?'':'仅本次'].filter(Boolean).join(' · '));
    write('scanResultTitle',body.name);
    write('scanResultType',type);
    write('scanResultAccess',access);
    write('scanResultFact',fact);
    result.hidden=false;
    if ($('message').textContent===scanHint) write('message','');
    shown=body.id;
    until=null;
  }
  function update(s,command,focus,rift) {
    const missed=command.scan && !held && !focus && !rift && result.hidden;
    const scanned=focus && discovery.info(focus.id).scanned;
    const reading=!!(command.scan && focus && !scanned);
    if (command.scan && !held && scanned && (result.hidden || shown!==focus.id))
      show(focus,0,discovery.persistent,true);
    held=!!command.scan;
    if (!result.hidden) {
      until??=s.tick+5*flightConfig.stepHz;
      if (s.tick>=until || reading || hud.classList.contains('roving')) result.hidden=true;
    }
    if (reading && $('message').textContent===scanHint) write('message','');
    if (!result.hidden && !focus && !rift) write('distance','');
    const progress=reading ? s.scanProgress : 0;
    sweep.hidden=!reading;
    if (reading) sweep.style.setProperty('--sweep',progress*360+'deg');
    $('scan').classList.toggle('reading',reading);
    $('scan').lastElementChild.style.width=progress*100+'%';
    const action=rift?'实测视线':scanned?'查阅记录':reading?'扫描 '+Math.floor(progress*100)+'%':'按住扫描';
    write('action',action);
    const label=rift?'实测视线':scanned?'查阅扫描记录':'按住扫描';
    if ($('scan').getAttribute('aria-label')!==label) $('scan').setAttribute('aria-label',label);
    return missed;
  }
  return {show,update,close(){result.hidden=true;}};
}

export function instruments(bodies,rig,discovery) {
  const {camera} = rig;
  const hud = $('hud'), data = hud.dataset;
  const receiver = createReceiver(hud,discovery);
  const byId = new Map(bodies.map(b=>[b.id,b]));
  const v = new T.Vector3(), velocity = new T.Vector3();
  const eye = [], direction = [];
  const touch = matchMedia('(pointer:coarse),(max-width:760px)');
  let expires = 0, pin = null, all = false, flown = false, contactSeq = -1;
  const labels = [...bodies,...cruiseStops].map(body=>{
    const div = document.createElement('div');
    const arrow = document.createElement('i'), name = document.createElement('span');
    div.append(arrow,name);
    div.hidden = true;
    $('markers').append(div);
    return {body,div,arrow,name,station:!byId.has(body.id),x:0,y:0};
  });
  function locate() {
    const beacon = $('beacon');
    beacon.hidden = true;
    $('align').hidden = !pin;
    data.pin = pin ?? '';
    if (!pin) data.range = data.closing = data.occluded = '';
    camera.position.toArray(eye);
    const local=systemAt(eye).id;
    for (const item of labels) {
      const {body,div,arrow,name} = item;
      const selected = body.id === pin;
      div.hidden = (!all || item.station || local!==(body.system??'home') || data.threat===body.id) && !selected;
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
      const duplicate = selected && data.threat===body.id;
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
      const label = item.station?body.name:discovery.name(body.id);
      let text = label+' · '+Math.round(distance)+' u';
      if (selected) {
        const gap = item.station?distance:Math.max(0,distance-contactRadius(body)-elevationAt(body,eye));
        const distanceText = gap<10 ? gap.toFixed(1) : Math.round(gap);
        const forecast = covered ? '被'+(covered.id==='rift'?'断弦裂隙':discovery.name(covered.id))+'遮挡' : closing<0 ? '正在远离' :
          closing<.5 ? '低速' : '约 '+Math.ceil(gap/closing)+' s';
        text = label+' · '+distanceText+' u\n'+(closing<0?'远离 ':'接近 ')+
          Math.abs(closing).toFixed(1)+' u/s · '+(closing<0 && !covered ? '无到达时间' : forecast);
        data.range = gap;
        data.closing = closing;
        data.occluded = covered?.id ?? '';
      }
      if (name.textContent!==text) name.textContent = text;
      let left = T.MathUtils.clamp((1+v.x)*innerWidth/2,82,innerWidth-82);
      let top = (1-v.y)*innerHeight/2-(outside?0:selected?46:32);
      // Resolve crowded off-screen clusters without covering flight controls.
      if (!rig.cockpit && Math.abs(left-innerWidth/2)<125 && top>innerHeight*.55 && top<innerHeight*.82)
        left = T.MathUtils.clamp(innerWidth/2+(left<=innerWidth/2?-1:1)*154,82,innerWidth-82);
      // The short landscape HUD has telemetry above the stick and two
      // columns of thrusters on the right. Keep the two-line label inside
      // both banks and above the scan button, even after a cluster fallback.
      const compactPin = selected && touch.matches && innerWidth>=511 && innerHeight<=500;
      if (compactPin) {
        // Below the horizon, the rocket occupies the gap between the pads.
        // Move the tag into the side margin while keeping the bearing arrow.
        if (outside && top>innerHeight*.5) {
          left = left<innerWidth/2 ? 202 : innerWidth-212;
          top = innerHeight*.49;
        } else left = T.MathUtils.clamp(left,232,innerWidth-274);
      }
      // In cockpit view #scan sits 20% above the lower edge.
      const bottom = compactPin && rig.cockpit ? innerHeight*.8-82 : innerHeight-(compactPin?120:88);
      let y = top;
      for (let step=0;step<30;step++) {
        y = top+Math.ceil(step/2)*(step%2?26:-26);
        if (y<86 || y>(compactPin?bottom:innerHeight-78)) continue;
        if (selected && left>innerWidth-180 && y<135) continue;
        // On desktop the bottom-left corner houses pilot mode and speed.
        if (selected && !touch.matches && innerHeight>500 && left<270 && y>innerHeight-190) continue;
        if (left<172 && y<(innerHeight<600?165:222) && (innerWidth<761 || innerHeight<520)) continue;
        let free = true;
        for (const prev of labels) {
          if (prev===item) break;
          if (!prev.div.hidden && Math.abs(prev.x-left)<163 && Math.abs(prev.y-y)<25) { free = false; break; }
        }
        if (free) break;
      }
      item.x = left; item.y = T.MathUtils.clamp(y,66,bottom);
      div.style.left = left+'px'; div.style.top = item.y+'px';
    }
  }
  function tell(text,duration=2850) { write('message',text); expires = performance.now()+duration; }
  function safe(point) {
    $('safeReturn').disabled = !point;
    const kind = {landed:'着陆点',orbit:'稳定轨道',recent:'安全飞行'};
    write('safeInfo',point ? (byId.has(point.bodyId)?discovery.name(point.bodyId):'')+' '+(kind[point.kind] ?? '来路')+
      ' · 距此 '+point.distance.toFixed(1)+' u' : '尚无可用的安全点');
  }
  function recovered(s) {
    receiver.close();
    const event = s.contact;
    if (s.recoveryFailed) return tell('暂无安全位置，飞行已暂停');
    if (!event) return tell('已返回初始航迹　·　日志已保留');
    const reason = event.kind==='manual' ? '' : (cause[event.kind] ?? '航迹恢复')+'　';
    const destination = event.kind==='pressure' && event.source==='local' ? '已撤至云层上方' :
      event.kind==='rift'&&event.source==='local'?'已撤离岩壁':event.source==='local' ? '已回到近地上空' : rescue[event.source] ?? '已脱险';
    const target=byId.get(event.bodyId);
    if(target&&capability(target).surface&&(event.kind==='impact'||event.kind==='hard')){
      const speed=Math.hypot(event.normalSpeed,event.tangentSpeed);
      return tell(reason+speed.toFixed(1)+' u/s · '+(event.velocityAdjusted?'救援已减速':destination)+
        ' · 着陆需低于 '+flightConfig.touchdownSpeed+' u/s');
    }
    tell(reason+destination+(event.velocityAdjusted?'　·　救援已减速':'　·　日志已保留'));
  }
  function reportContact(s) {
    const e = s.contact;
    if (!e || e.seq===contactSeq) return;
    contactSeq = e.seq;
    data.eventSeq = e.seq;
    data.contact = e.kind;
    data.contactTick = e.tick;
    data.contactBody = e.id ?? '';
    data.contactSource = e.source ?? '';
    data.normalSpeed = e.normalSpeed;
    data.tangentSpeed = e.tangentSpeed;
    const body = byId.get(e.id);
    if (!body) return;
    const water = capability(body).surface==='water';
    if (e.kind==='skim') tell(water?'擦水滑行　·　按升空可离水':(capability(body).surface==='rock'?'岩地滑行':'冰面滑行')+'　·　可制动或升空');
  }
  function landed(id,gain) {
    const status=capability(byId.get(id)).surface==='water'?'平稳溅落':capability(byId.get(id)).surface==='rock'?'岩地着陆':'冰面着陆';
    tell((touch.matches?'':discovery.name(id)+'　·　')+status+(gain?'　+'+gain+' TP':''));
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
    const top = (1-local.y)*50+'%';
    node.style.top = outside && edge ? 'max(var(--edge-clearance,0px),'+top+')' : top;
  }
  // A hidden page cannot repaint. Publish the authoritative frozen state
  // even if the last simulation tick was between two paced WebGL draws.
  function syncMotion(s,command) {
    data.tick = s.tick; data.throttle = command.throttle;
    data.x = s.position[0]; data.y = s.position[1]; data.z = s.position[2];
  }
  function update(s,command,nose,reentry,hold=0) {
    reportContact(s);
    environment(s.environment,s.peaks);
    data.sliding = s.sliding ?? '';
    const speed = velocity.fromArray(s.velocity).length(), focus = byId.get(s.focusId);
    const degrees = Math.round(T.MathUtils.radToDeg(Math.atan2(s.forward[0],-s.forward[2])));
    write('heading',String((degrees+360)%360).padStart(3,'0')+'°');
    write('speed',speed.toFixed(2));
    $('bar').firstElementChild.style.width = Math.min(100,speed/flightConfig.cruiseSpeed*100)+'%';
    write('motion',reentry?'救援回撤中':s.landed?'已着陆':s.braking?'全向制动':s.slowing?'精细减速':
      s.sliding?(capability(byId.get(s.sliding)).surface==='water'?'擦水滑行':capability(byId.get(s.sliding)).surface==='rock'?'岩地滑行':'冰面滑行'):
      s.piloting?(command.mode==='explore'?'自动机动':'引导点火'):s.approachId?'接近辅助':
      hold>.85?(s.cruise?'巡航稳速 · 32':'推进限速 · 可巡航'):
      s.cruise?'深空巡航':s.throttle>0?'主引擎推进':s.throttle<0?'逆向推进':
      command.lift?'垂直推进':command.strafe?'侧向推进':speed>flightConfig.maxSpeed?'高速滑行':'惯性滑行');
    $('center').hidden = !rig.looking;
    write('target',focus ? discovery.name(focus.id) : '搜索信号');
    const signal = s.environment?.signal ?? 1;
    data.signal = signal;
    for (const k of fieldOrder) data[k] = s.environment[k];
    [data.vx,data.vy,data.vz] = s.velocity;
    [data.fx,data.fy,data.fz] = s.forward;
    const strength = signal<.995 ? '信号 '+Math.round(100*signal)+'%' : '';
    write('distance',focus && focus.id===s.landed ? (capability(focus).surface==='water'?'海面停泊':capability(focus).surface==='rock'?'岩地驻停':'冰面驻停') :
      focus ? v.fromArray(focus.position).distanceTo(camera.position).toFixed(1)+' u '+strength :
      strength || '朝向附近天体');
    if(reentry){
      write('target','正在回撤');
      write('distance','操纵即可接管');
    }
    const sector=!focus&&!s.landed&&!s.sliding&&!reentry&&riftSector(s.position);
    if(sector){
      write('target','断弦裂隙');
      write('distance','裂隙图 · 查看切层');
    }
    const missed=receiver.update(s,command,focus,sector);
    if (missed && !s.warning && !s.landed && !reentry) tell(scanHint);
    if (performance.now()>expires) write('message','');
    const risk = s.warning, threat = byId.get(risk?.id);
    const shard=risk?.id==='rift';
    data.threat = shard?'rift':threat?.id ?? '';
    data.brakeDistance = risk?.stop ?? '';
    data.brakeMargin = risk?.margin ?? '';
    data.urgent = !!risk?.urgent;
    const action = risk?.urgent ? '转向外侧' : touch.matches || document.documentElement.classList.contains('touchUI') ? '按住制动' : 'X 制动';
    const hazard = threat && discovery.info(threat.id).scanned && hazards[capability(threat).hazard];
    const warning = (threat||shard) ? (shard?'裂隙碎岩':discovery.name(threat.id))+(hazard?' · '+hazard:'')+'　'+risk.gap.toFixed(1)+' u · 接近 '+
      risk.closing.toFixed(1)+' u/s　'+action : '';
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
    syncMotion(s,command);
    data.recoveries = s.recoveries; data.focus = s.focusId ?? '';
    data.discoveries = s.discoveries.join(','); data.zoom = rig.zoom;
    data.view = rig.looking ? 'look' : rig.cockpit ? 'cockpit' : 'chase';
    data.cabin = rig.cockpit; data.danger = !!warning;
  }
  function point() {
    const target = byId.get(pin)??cruiseStops.find(s=>s.id===pin);
    if (!target) return tell('打开星图，选择天体并标记方向');
    v.fromArray(target.position).sub(camera.position);
    if (v.lengthSq()>1e-12) api.onPoint(v.normalize().toArray(direction));
  }
  $('align').onclick = point;
  function riftMarker(position){
    const node=$('riftAim');
    if(!position){node.hidden=true;return}
    const eye=camera.position.toArray();
    project(node,v.fromArray(position).applyMatrix4(camera.matrixWorldInverse),
      !firstContact(eye,position,bodies,null,null,false),true);
  }
  const api = {update,syncMotion,tell,riftMarker,landed,recovered,safe,point,scanned:receiver.show,get pin(){return pin;},get all(){return all;},
    select(id){pin=id; all=false; locate();},
    markers(){all=!all; pin=null; locate();}};
  return api;
}
