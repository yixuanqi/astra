// Pointer owners are independent. Losing a thrust contact must not cancel steering.
const thrust = new Set(['KeyW','KeyS','KeyA','KeyD','KeyX','KeyZ','Space',
  'ControlLeft','ControlRight','ShiftLeft','ShiftRight']);
const keys = new Set([...thrust,'KeyQ','KeyE','KeyF','KeyG',
  'ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);

// Only a player gesture requests fullscreen. Keep the ordinary page playable
// in a restricted iframe and on phones without element fullscreen support.
function bindFullscreen(release) {
  const root = document.documentElement;
  const button = document.getElementById?.('fullscreen');
  if (!button) return;
  const notice = document.getElementById('screenNotice');
  const active = () => (document.fullscreenElement || document.webkitFullscreenElement) === root;
  function sync() {
    release();
    button.setAttribute('aria-pressed',String(active()));
    button.textContent = active() ? '退出全屏' : '全屏';
    notice.textContent = '';
  }
  function unavailable() {
    sync();
    notice.textContent = active() ? '请用浏览器的退出全屏功能。' : '无法全屏，可在当前页面继续驾驶。';
  }
  button.onclick = async () => {
    notice.textContent = '';
    try {
      if (active()) {
        await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        const request = root.requestFullscreen || root.webkitRequestFullscreen;
        if (!request || (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) === false)
          return unavailable();
        await request.call(root,{navigationUI:'hide'});
      }
    } catch { unavailable(); }
  };
  for (const name of ['fullscreenchange','webkitfullscreenchange']) document.addEventListener(name,sync);
  for (const name of ['fullscreenerror','webkitfullscreenerror']) document.addEventListener(name,unavailable);
  document.getElementById('panel').addEventListener('close',()=>{notice.textContent = '';});
}

export function createInput(canvas, pad, actions, mode) {
  const keyboard = new Set(), contacts = new Map(), look = new Map();
  const target = [0,0,-1], tapRay = [0,0,-1], {rig} = actions;
  const held = Object.create(null);
  const doubleTapMs = 340;
  let owner, dx = 0, dy = 0, span = 0, tapTimer, tapAt = -Infinity, tapX = 0, tapY = 0, aiming = false;
  const command = {};
  const on = code => keyboard.has(code) || held[code] > 0;
  const onSurface = () => actions.rover?.() || actions.grounded?.();
  function clearAim() {
    clearTimeout(tapTimer);
    aiming = false;
    command.aim = null;
  }
  function activate(key) {
    if (!actions.rover?.() && thrust.has(key) && (key !== 'KeyZ' || command.mode === 'manual')) actions.override?.(key);
    if (key.startsWith('Arrow')) clearAim();
  }
  function release() {
    clearAim();
    tapAt = -Infinity;
    keyboard.clear();
    for (const [id,button] of contacts) {
      if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
      button.classList.remove('pressed');
      held[button.dataset.key] = 0;
    }
    contacts.clear();
    for (const [id,point] of look) {
      if (point.temporary) rig.recenter();
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
    look.clear();
    span = dx = dy = 0;
    if (owner!==undefined && pad.hasPointerCapture(owner)) pad.releasePointerCapture(owner);
    owner = undefined;
    pad.firstElementChild.style.transform = '';
    // The frame loop and fixed steps share this object. Invalidate the
    // live command too, including any maneuver and delayed tap target.
    // Subsequent key repeats and old pointer moves cannot arm it again.
    read(command.mode,command.epoch);
  }
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.altKey || e.isComposing || e.defaultPrevented ||
        e.target?.isContentEditable || e.target?.tagName==='TEXTAREA' ||
        ['text','search','email','url'].includes(e.target?.type) ||
        e.target?.tagName==='SELECT' && e.code!=='Escape') return;
    if (keys.has(e.code)) {
      if (mode() === 'fly' && !(e.code === 'Space' && document.activeElement instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (!e.repeat) {
          if (!e.ctrlKey || e.code.startsWith('Control')) actions.engage?.(e);
            if ((e.code === 'KeyE' && onSurface() || e.code === 'KeyG' && actions.rover?.()) && actions.key(e.code)) return;
          activate(e.code);
          keyboard.add(e.code);
        }
      }
    } else if (!e.ctrlKey && !e.repeat) {
      if (mode()==='fly' && ['KeyH','KeyB','KeyV','KeyC'].includes(e.code)) actions.engage?.(e);
      if (actions.key(e.code)) e.preventDefault();
    }
  });
  window.addEventListener('keyup', e => keyboard.delete(e.code));
  window.addEventListener('blur', release);
  window.addEventListener('resize', release);
  // Mobile browser chrome may resize just the visual viewport. Drop captured
  // contacts before the pads move, even when layout dimensions do not change.
  window.visualViewport?.addEventListener('resize', release);
  window.screen?.orientation?.addEventListener('change', release);
  window.addEventListener('pagehide', release);
  bindFullscreen(release);
  function separation() {
    const it = look.values(), a = it.next().value, b = it.next().value;
    return Math.hypot(a.x-b.x,a.y-b.y);
  }
  function pointRay(x,y,out) {
    const r = canvas.getBoundingClientRect();
    rig.ray(2*(x-r.left)/r.width-1,1-2*(y-r.top)/r.height,out);
  }
  function aim() {
    aiming = true;
    rig.recenter();
    actions.aimed?.(target);
  }
  function point(dir) {
    if (mode() !== 'fly') return;
    clearAim();
    tapAt = -Infinity;
    for (let i=0;i<3;i++) target[i] = dir[i];
    aim();
  }
  // Touch activation can arrive on release. Retry on the same control
  // without changing pointer ownership or consuming the driving gesture.
  window.addEventListener('pointerup',e=>{
    if (e.pointerType==='mouse' || mode()!=='fly') return;
    if (owner===e.pointerId || contacts.has(e.pointerId) || look.has(e.pointerId)) actions.engage?.(e);
  },true);
  canvas.oncontextmenu = e => e.preventDefault();
  canvas.onpointerdown = e => {
    if (mode() === 'paused' || (e.button !== 0 && e.button !== 2) || look.size >= 2) return;
    if (mode()==='fly') actions.engage?.(e);
    clearTimeout(tapTimer);
    const steering = mode() === 'fly' && !onSurface() && e.button === 0 && e.pointerType !== 'touch';
    const {width,height} = canvas.getBoundingClientRect();
    canvas.setPointerCapture(e.pointerId);
    look.set(e.pointerId,{x:e.clientX,y:e.clientY,originX:e.clientX,originY:e.clientY,travel:0,
      sensitivity:Math.min(.008,4.2/Math.min(width,height)),
      anchor:steering ? rig.camera.quaternion.clone() : null,
      temporary:mode() === 'fly' && e.button === 2});
    if (look.size === 2) {
      span = separation();
      tapAt = -Infinity;
      for (const point of look.values()) { point.travel = Infinity; point.anchor = null; }
    }
  };
  canvas.onpointermove = e => {
    const contact = look.get(e.pointerId);
    if (!contact) return;
    const x = e.clientX - contact.x, y = e.clientY - contact.y;
    contact.travel += Math.hypot(x,y);
    contact.x = e.clientX;
    contact.y = e.clientY;
    if (look.size === 2) {
      const next = separation();
      if (next > 8 && span > 8) actions.zoom(span/next);
      span = next;
    } else if (contact.anchor) {
      if (contact.travel >= 4) {
        rig.dragRay((e.clientX-contact.originX)*contact.sensitivity,
          (contact.originY-e.clientY)*contact.sensitivity,contact.anchor,target);
        aim();
      }
    } else {
      actions.look(-x*contact.sensitivity,-y*contact.sensitivity);
    }
  };
  function endLook(e) {
    if (look.get(e.pointerId)?.temporary) rig.recenter();
    look.delete(e.pointerId);
  }
  canvas.onpointerup = e => {
    const point = look.get(e.pointerId);
    if (point?.anchor && point.travel < 4 && mode() === 'fly' && !onSurface() && !actions.clean?.()) {
      pointRay(e.clientX,e.clientY,target);
      aim();
    } else if (point?.travel < 9 && e.pointerType === 'touch') {
      if (e.timeStamp - tapAt < doubleTapMs && Math.hypot(e.clientX-tapX,e.clientY-tapY)<24) {
        actions.doubleTap();
        tapAt = -Infinity;
      }
      else {
        tapAt = e.timeStamp;
        tapX = e.clientX;
        tapY = e.clientY;
        if (mode() === 'fly' && !onSurface() && !actions.clean?.()) {
          // Preserve the ray that was visible at release. A second tap must
          // recenter the camera without nudging the ship or detaching a plan.
          pointRay(tapX,tapY,tapRay);
          tapTimer = setTimeout(() => {
            if (mode() !== 'fly' || onSurface() || actions.clean?.()) return;
            for (let i=0;i<3;i++) target[i]=tapRay[i];
            aim();
          },doubleTapMs);
        }
      }
    }
    endLook(e);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = endLook;
  canvas.addEventListener('wheel', e => {
    if (mode() === 'paused' || e.ctrlKey) return;
    e.preventDefault();
    actions.zoom(Math.exp(Math.sign(e.deltaY)*.13));
  }, {passive:false});

  for (const button of document.querySelectorAll('[data-key]')) {
    const key = button.dataset.key;
    button.onpointerdown = e => {
      if (mode() !== 'fly' || e.button !== 0) return;
      e.preventDefault();
      actions.engage?.(e);
      activate(key);
      button.setPointerCapture(e.pointerId);
      contacts.set(e.pointerId,button);
      held[key] = (held[key] ?? 0) + 1;
      button.classList.add('pressed');
    };
    function end(e) {
      if (contacts.get(e.pointerId) !== button) return;
      contacts.delete(e.pointerId);
      if (!--held[key]) button.classList.remove('pressed');
    }
    button.onlostpointercapture = button.onpointercancel = button.onpointerup = end;
    button.onpointermove = e => {
      if (contacts.get(e.pointerId) !== button) return;
      const r = button.getBoundingClientRect(), margin = 12;
      if (e.clientX < r.left-margin || e.clientX > r.right+margin ||
          e.clientY < r.top-margin || e.clientY > r.bottom+margin) end(e);
    };
  }
  function steer(e) {
    if (owner !== e.pointerId) return;
    const r = pad.getBoundingClientRect(), radius = r.width*.31;
    const x = (e.clientX-r.left-r.width/2)/radius, y = (e.clientY-r.top-r.height/2)/radius;
    const length = Math.hypot(x,y), scale = Math.max(1,length);
    const stick = Math.max(0,(Math.min(1,length)-.11)/.89);
    const gain = stick*(.45+.55*stick)/Math.max(.001,length);
    dx = x*gain; dy = y*gain;
    if (dx || dy) clearAim();
    pad.firstElementChild.style.transform = 'translate('+x*radius/scale+'px,'+y*radius/scale+'px)';
  }
  pad.onpointerdown = e => {
    if (owner !== undefined || mode() !== 'fly' || e.button !== 0) return;
    actions.engage?.(e);
    pad.setPointerCapture(e.pointerId);
    owner = e.pointerId;
    steer(e);
  };
  pad.onpointermove = steer;
  pad.onpointerup = pad.onlostpointercapture = pad.onpointercancel = e => {
    if (owner !== e.pointerId) return;
    owner = undefined;
    dx = dy = 0;
    pad.firstElementChild.style.transform = '';
  };
  function read(pilotMode = 'guided',epoch) {
    command.epoch = epoch;
    command.mode = pilotMode;
    command.burn = on('KeyG');
    command.brake = on('KeyX');
    command.slow = !command.brake && on('KeyS');
    const stop = command.brake || command.slow;
    const reverse = pilotMode === 'manual' && on('KeyZ');
    command.cruise = !stop && !reverse && (on('ShiftLeft') || on('ShiftRight'));
    command.throttle = stop ? 0 : reverse ? -1 : Number(on('KeyW') || command.cruise);
    command.strafe = stop ? 0 : Number(on('KeyD')) - Number(on('KeyA'));
    command.lift = stop ? 0 : Number(on('Space')) - Number(on('ControlLeft') || on('ControlRight'));
    command.yaw = Number(on('ArrowRight')) - Number(on('ArrowLeft')) + dx;
    command.pitch = Number(on('ArrowUp')) - Number(on('ArrowDown')) - dy;
    if (command.yaw || command.pitch) clearAim();
    command.aim = aiming ? target : null;
    command.up = null;
    command.maneuver = null;
    command.roll = Number(on('KeyE')) - Number(on('KeyQ'));
    command.scan = on('KeyF');
    // A vehicle can reverse while turning. Shift only changes its speed
    // limit. Keep these axes independent of the flight throttle mixer.
    command.drive = Number(on('KeyW')) - Number(on('KeyS')) + command.pitch;
    command.turn = Number(on('KeyD')) - Number(on('KeyA')) + command.yaw;
    command.boost = on('ShiftLeft') || on('ShiftRight');
    if (actions.rover?.()) {
      command.burn = command.slow = command.cruise = false;
      command.throttle = command.strafe = command.lift = command.roll = command.pitch = command.yaw = 0;
      command.aim = null;
    }
    return command;
  }
  return {release,read,clearAim,point};
}
