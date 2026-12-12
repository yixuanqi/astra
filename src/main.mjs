import * as THREE from 'three';
import {createFlightSession} from './flight.mjs';
import {createRocket} from './rocket.mjs';
import {createWorld} from './world.mjs';
import {createSky} from './sky.mjs';

const $ = id => document.getElementById(id);
const hud = $('hud'), canvas = $('space'), panel = $('panel');
const params = new URLSearchParams(location.search);
const journalKey = 'astra:aurora:1';
const hole = {
  id:'hole', name:'暮光黑洞', position:[13,3,-53], mu:14, radius:5, scanRange:52,
  lensing: params.get('lens') !== 'off',
  note:'暗影上方浮起一道金弧。黑洞弯折了光路，连吸积盘远侧的光也能绕到眼前。试着从盘面上方再看一次。',
};
const bodies = [
  {id:'blue', name:'沧蓝星', position:[-20,2,-31], mu:6, radius:10, scanRange:43,
    note:'沿着晨昏线飞行，云海逐渐沉入暗面。薄薄的大气仍在散射来自恒星的光。'},
  {id:'belt', name:'倾斜碎星带', position:[0,-4.5,-21], mu:0, radius:0, visualRadius:2.6, scanRange:30,
    note:'近处的岩块一闪而过，远处的星光几乎不动。转个方向，从侧面看这条环绕沧蓝星的薄带。'},
  hole,
];
const byId = new Map(bodies.map(b => [b.id, b]));
let persistent = true;
function readJournal() {
  try {
    const data = JSON.parse(localStorage.getItem(journalKey) || '[]');
    if (!Array.isArray(data)) return [];
    const seen = new Set();
    return data.filter(r => r && byId.has(r.id) && !seen.has(r.id)
      && Number.isSafeInteger(r.tick) && Array.isArray(r.position)
      && r.position.length === 3 && r.position.every(Number.isFinite) && seen.add(r.id));
  } catch { persistent = false; return []; }
}
function save(records) {
  try {
    localStorage.setItem(journalKey, JSON.stringify(records.map(r => ({version:'0.1.0', ...r}))));
    persistent = true;
  } catch { persistent = false; }
}
const sim = createFlightSession({
  position:[0,0,0], velocity:[0,0,-.23], bodies, records:readJournal(),
  stepHz:120, thrustAccel:4.5, maxSpeed:13, turnRate:1.18, scanSeconds:.8,
});
function renderJournal() {
  const {records} = sim.snapshot();
  $('storage').textContent = persistent ? '记录保存在这台设备的浏览器中。' : '浏览器存储不可用，记录仅在本次飞行保留。';
  const entries = $('entries');
  entries.replaceChildren();
  if (!records.length) entries.textContent = '还没有观测记录。将船头朝向感兴趣的天体，接近后按住扫描。';
  for (const r of records.slice().reverse()) {
    const item = byId.get(r.id);
    const row = document.createElement('article');
    const h = document.createElement('h2'), note = document.createElement('p'), pos = document.createElement('small');
    h.textContent = item.name;
    note.textContent = item.note;
    pos.textContent = 'XYZ　' + r.position.map(n => n.toFixed(2)).join('　') + '　·　T+' + (r.tick/120).toFixed(1) + 's';
    row.append(h, note, pos);
    entries.append(row);
  }
}

let audio, sound = false;
function chime() {
  if (!sound || !audio) return;
  for (const [index, hz] of [523.25, 784, 1046.5].entries()) {
    const t = audio.currentTime + index * .12;
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(.035, t+.025);
    gain.gain.exponentialRampToValueAtTime(.0001, t+.8);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t+.82);
  }
}

let error = false;
function fallback(message) {
  error = true;
  sim.setPaused(true);
  if (panel.open) panel.close();
  hud.hidden = true;
  $('show').hidden = true;
  $('boot').hidden = false;
  $('boot').textContent = message + '　日志中有 ' + sim.snapshot().records.length + ' 条观测记录。';
  const reload = document.createElement('button');
  reload.textContent = '重新加载';
  reload.style.margin = '15px auto';
  reload.onclick = () => location.reload();
  $('boot').append(reload);
}
function start() {
  const context = canvas.getContext('webgl2', {alpha:false, antialias:false, powerPreference:'high-performance'});
  if (!context) return fallback('请在支持 WebGL 2 的浏览器中启用硬件加速。');
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    fallback('图形连接中断，飞行已暂停。');
  });
  const renderer = new THREE.WebGLRenderer({canvas, context});
  renderer.autoClear = false;
  const world = createWorld(bodies), sky = createSky();
  const camera = new THREE.PerspectiveCamera(56, 1, .02, 5000);
  const ship = new THREE.Scene(), chase = new THREE.PerspectiveCamera(39, 1, .1, 60);
  const rocket = createRocket();
  const key = new THREE.DirectionalLight(0xffead6, 1.9);
  key.position.set(5,6,-1);
  const rim = new THREE.DirectionalLight(0x80caff, 2.5);
  rim.position.set(-4,1,-3);
  ship.add(rocket.root, key, rim, new THREE.HemisphereLight(0xf7fbff,0x939ec6,1.25));

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const info = context.getExtension('WEBGL_debug_renderer_info');
  const software = info && /swiftshader|llvmpipe/i.test(context.getParameter(info.UNMASKED_RENDERER_WEBGL));
  let quality = params.get('quality') || (software || matchMedia('(pointer:coarse)').matches ? 'low':'high');
  if (quality !== 'low') quality = 'high';
  function resize() {
    const w = innerWidth, h = innerHeight, aspect = w / h;
    const maxPixels = quality === 'high' ? 2300000 : software ? 280000 : 760000;
    renderer.setPixelRatio(Math.min(devicePixelRatio, Math.sqrt(maxPixels / (w*h))));
    renderer.setSize(w,h,false);
    camera.aspect = chase.aspect = aspect;
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2*Math.atan(.47/aspect)),56,102);
    camera.updateProjectionMatrix();
    chase.setViewOffset(w,h,0,-.185*h,w,h);
    $('detail').textContent = '画质 · ' + (quality === 'high' ? '精细' : '流畅');
    hud.dataset.quality = quality;
  }
  resize();
  window.addEventListener('resize', resize);

  const pressed = new Set(), fingers = new Map();
  let yaw = 0, pitch = 0, drag, stick, dx = 0, dy = 0, last = 0, paused = false;
  let messageUntil = 0, showMarkers = false;
  function tell(message) {
    $('message').textContent = message;
    messageUntil = performance.now()+3250;
  }
  function release() {
    pressed.clear();
    fingers.clear();
    document.querySelectorAll('.pressed').forEach(b => b.classList.remove('pressed'));
    drag = stick = undefined;
    dx = dy = 0;
    $('stick').firstElementChild.style.transform = '';
  }
  function center() { yaw = pitch = 0; drag = undefined; }
  function toggle(section) {
    release();
    last = 0;
    paused = Boolean(section);
    sim.setPaused(paused);
    hud.dataset.paused = String(paused);
    if (!paused) {
      panel.close();
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
      return;
    }
    $('book').hidden = section !== 'book';
    $('guide').hidden = section !== 'guide';
    if (section === 'book') renderJournal();
    if (!panel.open) panel.showModal();
  }
  function toggleHud() {
    if (paused) toggle();
    hud.hidden = !hud.hidden;
    $('show').hidden = !hud.hidden || !matchMedia('(pointer:coarse),(max-width:760px)').matches;
    release();
  }
  function markers() {
    showMarkers = !showMarkers;
    $('markers').hidden = !showMarkers;
    $('nav').setAttribute('aria-pressed', String(showMarkers));
  }
  function recover() {
    if (paused) toggle();
    sim.recover();
    // Avoid releasing a new input again on the next frame.
    previous = sim.snapshot();
    tell('已返回初始航迹　·　日志已保留');
    center();
    release();
  }
  $('log').onclick = () => toggle('book');
  $('pause').onclick = () => toggle('guide');
  $('resume').onclick = $('close').onclick = () => toggle();
  panel.oncancel = event => { event.preventDefault(); toggle(); };
  $('return').onclick = recover;
  $('hide').onclick = $('show').onclick = toggleHud;
  $('nav').onclick = markers;
  $('detail').onclick = () => {
    quality = quality === 'low' ? 'high' : 'low';
    resize();
  };
  $('sound').onclick = async () => {
    try {
      audio ??= new AudioContext();
      await audio.resume();
      sound = !sound;
      $('sound').setAttribute('aria-pressed', String(sound));
      chime();
    } catch { $('sound').textContent = '音频不可用'; }
  };
  $('center').onclick = center;
  const flightKeys = new Set(['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','KeyF','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
  window.addEventListener('keydown', e => {
    if (error || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (flightKeys.has(e.code)) {
      if (!paused) {
        e.preventDefault();
        if (!e.repeat) pressed.add(e.code);
      }
      return;
    }
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyL') {
      e.preventDefault();
      toggle(paused ? null : e.code === 'KeyL' ? 'book' : 'guide');
    } else if (e.code === 'KeyR') recover();
    else if (!paused && e.code === 'KeyH') toggleHud();
    else if (!paused && e.code === 'KeyC') center();
    else if (!paused && e.code === 'KeyN') markers();
  });
  window.addEventListener('keyup', e => pressed.delete(e.code));
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => {
    release();
    last = 0;
    if (document.hidden && !paused && !error) toggle('guide');
  });
  canvas.onpointerdown = e => {
    if (!drag && !paused && e.button === 0) {
      canvas.setPointerCapture(e.pointerId);
      drag = {id:e.pointerId, x:e.clientX, y:e.clientY, yaw, pitch};
    }
  };
  canvas.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    yaw = drag.yaw - (e.clientX-drag.x)*.006;
    pitch = THREE.MathUtils.clamp(drag.pitch - (e.clientY-drag.y)*.006, -1.44, 1.44);
  };
  canvas.onlostpointercapture = e => { if (drag?.id === e.pointerId) drag = undefined; };
  for (const b of document.querySelectorAll('[data-key]')) {
    b.onpointerdown = e => {
      if (paused || e.button !== 0) return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, b.dataset.key);
      b.classList.add('pressed');
    };
    b.onlostpointercapture = b.onpointercancel = b.onpointerup = e => {
      fingers.delete(e.pointerId);
      if (![...fingers.values()].includes(b.dataset.key)) b.classList.remove('pressed');
    };
    b.onpointermove = e => {
      if (!fingers.has(e.pointerId)) return;
      const r = b.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        b.releasePointerCapture(e.pointerId);
    };
  }
  const pad = $('stick');
  function steer(e) {
    if (e.pointerId !== stick) return;
    const rect = pad.getBoundingClientRect(), range = rect.width*.31;
    dx = (e.clientX - rect.left - rect.width/2)/range;
    dy = (e.clientY - rect.top - rect.height/2)/range;
    const length = Math.max(1, Math.hypot(dx,dy));
    dx /= length; dy /= length;
    pad.firstElementChild.style.transform = 'translate('+dx*range+'px,'+dy*range+'px)';
  }
  pad.onpointerdown = e => {
    if (stick !== undefined) return;
    pad.setPointerCapture(e.pointerId);
    stick = e.pointerId;
    steer(e);
  };
  pad.onpointermove = steer;
  pad.onlostpointercapture = pad.onpointercancel = pad.onpointerup = e => {
    if (e.pointerId !== stick) return;
    stick = undefined; dx = dy = 0;
    pad.firstElementChild.style.transform = '';
  };
  function commands() {
    const held = new Set([...pressed,...fingers.values()]);
    const on = (...codes) => Number(codes.some(c => held.has(c)));
    return {
      throttle:on('KeyW') - on('KeyS'),
      yaw:on('KeyD','ArrowRight') - on('KeyA','ArrowLeft') + dx,
      pitch:on('ArrowUp') - on('ArrowDown') - dy,
      roll:on('KeyE') - on('KeyQ'), scan:held.has('KeyF'),
    };
  }

  const labels = bodies.map(body => {
    const label = document.createElement('div');
    const arrow = document.createElement('i');
    const name = document.createElement('span');
    label.append(arrow, name);
    $('markers').append(label);
    return {body,label,arrow,name};
  });
  const temp = new THREE.Vector3();
  function locate() {
    for (const {body,label,arrow,name} of labels) {
      temp.fromArray(body.position);
      const distance = temp.distanceTo(camera.position);
      temp.applyMatrix4(camera.matrixWorldInverse);
      const behind = temp.z >= 0;
      temp.z = -Math.max(.001, Math.abs(temp.z));
      temp.applyMatrix4(camera.projectionMatrix);
      const outside = behind || Math.abs(temp.x) > .83 || Math.abs(temp.y) > .68;
      const angle = Math.atan2(-temp.y,temp.x);
      let x = temp.x, y = temp.y;
      if (outside) {
        const length = 1 / Math.max(Math.abs(Math.cos(angle))/.88, Math.abs(Math.sin(angle))/.67);
        x = Math.cos(angle)*length; y = -Math.sin(angle)*length;
      }
      arrow.textContent = outside ? '➜' : '◇';
      arrow.style.transform = 'rotate(' + (outside ? angle : 0) + 'rad)';
      name.textContent = body.name + ' · ' + Math.round(distance) + ' u';
      label.style.left = THREE.MathUtils.clamp((1+x)*innerWidth/2,74,innerWidth-74)+'px';
      label.style.top = ((1-y)*innerHeight/2 - (outside ? 0 : 32))+'px';
    }
  }
  function instruments(s, command, looking) {
    const speed = Math.hypot(...s.velocity);
    const focus = byId.get(s.focusId);
    const known = focus && s.discoveries.includes(focus.id);
    const degrees = Math.round(THREE.MathUtils.radToDeg(Math.atan2(s.forward[0],-s.forward[2])));
    $('heading').textContent = String((degrees + 360)%360).padStart(3,'0')+'°';
    $('speed').textContent = speed.toFixed(2);
    $('bar').firstElementChild.style.width = Math.min(100,speed/13*100)+'%';
    $('motion').textContent = command.throttle > 0 ? '主引擎推进' : command.throttle < 0 ? '逆向推进' : '惯性滑行';
    $('center').hidden = !looking;
    $('target').textContent = focus?.name ?? '搜索信号';
    $('distance').textContent = focus ? temp.fromArray(focus.position).distanceTo(camera.position).toFixed(1)+' u' : '朝向附近天体';
    $('action').textContent = known ? '已记录' : command.scan && focus ? '扫描中' : '按住扫描';
    $('scan').querySelector('i').style.width = known ? '0' : s.scanProgress*100+'%';
    if (command.scan && !focus) tell('将船头朝向天体，靠近后扫描');
    if (performance.now() > messageUntil) $('message').textContent = '';
    let warning = '';
    for (const b of bodies) {
      if (!b.radius) continue;
      const r = temp.fromArray(b.position).sub(camera.position);
      const gap = r.length()-b.radius;
      const closing = r.normalize().dot(new THREE.Vector3(...s.velocity));
      if (gap < 3 || (closing > 0 && gap < closing*2+2 && gap < b.radius+14))
        warning = b.name + '　距边界 ' + gap.toFixed(1) + ' u　注意避让';
    }
    $('caution').textContent = warning;
    if (showMarkers) locate();
    Object.assign(hud.dataset, {
      tick:s.tick, x:s.position[0], y:s.position[1], z:s.position[2], throttle:command.throttle,
      focus:s.focusId ?? '', discoveries:s.discoveries.join(','), view:looking?'look':'chase', paused,
    });
  }

  const swivel = new THREE.Quaternion(), axis = new THREE.Euler(0,0,0,'YXZ');
  let previous = sim.snapshot();
  function frame(now) {
    if (error) return;
    requestAnimationFrame(frame);
    if (paused || document.hidden) return;
    const dt = last ? Math.min(.1,(now-last)/1000) : 0;
    last = now;
    let command = commands();
    sim.advance(dt, () => command);
    const s = sim.snapshot(), seconds = s.tick / 120;
    if (s.records.length > previous.records.length) {
      save(s.records);
      const discovered = byId.get(s.records.at(-1).id);
      tell(discovered.name + (persistent ? '　已写入观测日志' : '　仅本次飞行保留'));
      chime();
    }
    if (s.recoveries !== previous.recoveries) {
      center();
      release();
      command = commands();
      tell('已返回初始航迹　·　日志已保留');
    }
    previous = s;

    const looking = Math.abs(yaw)+Math.abs(pitch) > .001;
    swivel.setFromEuler(axis.set(pitch,yaw,0,'YXZ'));
    camera.position.fromArray(s.position);
    camera.quaternion.fromArray(s.quaternion).multiply(swivel);
    chase.position.set(1.1, 13.7, 7.3).applyQuaternion(swivel);
    chase.lookAt(0,0,0);
    rocket.root.position.y = reduced ? 0 : .042*Math.sin(seconds*1.9);
    rocket.update(seconds, command);
    world.update(seconds);
    renderer.clear();
    sky.render(renderer, camera, seconds, hole, quality);
    renderer.render(world.scene, camera);
    renderer.clearDepth();
    renderer.render(ship, chase);
    instruments(s, command, looking);
  }
  hud.hidden = false;
  $('boot').hidden = true;
  requestAnimationFrame(frame);
}
try { start(); } catch (err) {
  console.error(err);
  fallback('星域初始化失败，请检查浏览器的 WebGL 2 支持。');
}
