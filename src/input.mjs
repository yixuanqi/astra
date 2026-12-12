// Pointer owners are independent. Losing a thrust contact must not cancel steering.
const keys = new Set(['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','KeyF',
  'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight']);
export function createInput(canvas, pad, actions, mode) {
  const keyboard = new Set(), contacts = new Map(), look = new Map();
  const held = Object.create(null);
  let owner, dx = 0, dy = 0, span = 0, tapAt = -Infinity;
  const command = {};
  const on = code => keyboard.has(code) || held[code] > 0;
  function release() {
    keyboard.clear();
    for (const button of contacts.values()) {
      button.classList.remove('pressed');
      held[button.dataset.key] = 0;
    }
    contacts.clear();
    look.clear();
    span = dx = dy = 0;
    owner = undefined;
    pad.firstElementChild.style.transform = '';
  }
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (keys.has(e.code)) {
      if (mode() === 'fly' && !(e.code === 'Space' && document.activeElement instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (!e.repeat) keyboard.add(e.code);
      }
    } else if (!e.repeat && actions.key(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', e => keyboard.delete(e.code));
  window.addEventListener('blur', release);
  window.addEventListener('resize', release);
  function separation() {
    const it = look.values(), a = it.next().value, b = it.next().value;
    return Math.hypot(a.x-b.x,a.y-b.y);
  }
  canvas.onpointerdown = e => {
    if (mode() === 'paused' || e.button !== 0 || look.size >= 2) return;
    canvas.setPointerCapture(e.pointerId);
    look.set(e.pointerId,{x:e.clientX,y:e.clientY,travel:0});
    if (look.size === 2) {
      span = separation();
      for (const point of look.values()) point.travel = Infinity;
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
    } else {
      const sensitivity = Math.min(.008, 4.2 / Math.min(innerWidth,innerHeight));
      actions.look(-x*sensitivity,-y*sensitivity);
    }
  };
  canvas.onpointerup = e => {
    if (look.get(e.pointerId)?.travel < 9 && e.pointerType === 'touch') {
      if (e.timeStamp - tapAt < 340) { actions.doubleTap(); tapAt = -Infinity; }
      else tapAt = e.timeStamp;
    }
    look.delete(e.pointerId);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = e => look.delete(e.pointerId);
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
    pad.firstElementChild.style.transform = 'translate('+x*radius/scale+'px,'+y*radius/scale+'px)';
  }
  pad.onpointerdown = e => {
    if (owner !== undefined || mode() !== 'fly' || e.button !== 0) return;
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
  function read(assist) {
    command.assist = assist;
    command.brake = on('Space');
    command.cruise = on('ShiftLeft') || on('ShiftRight');
    command.throttle = command.brake ? 0 : Number(on('KeyW') || command.cruise) - Number(on('KeyS'));
    if (on('KeyS') && command.cruise && !command.brake) command.throttle = -1;
    command.yaw = Number(on('KeyD') || on('ArrowRight')) - Number(on('KeyA') || on('ArrowLeft')) + dx;
    command.pitch = Number(on('ArrowUp')) - Number(on('ArrowDown')) - dy;
    command.roll = Number(on('KeyE')) - Number(on('KeyQ'));
    command.scan = on('KeyF');
    return command;
  }
  return {release,read};
}
