// Keep direction independent of fullscreen. A pilot may want to stay in
// fullscreen while turning the phone upright to read the archive.
export function createDisplay({doc=document,win=window,onChange=()=>{},timeout=5000}={}) {
  const root=doc.documentElement;
  const active=()=>(doc.fullscreenElement||doc.webkitFullscreenElement)===root;
  const standalone=()=>win.navigator?.standalone===true||!!win.matchMedia?.('(display-mode: standalone)')?.matches;
  const orientation=win.screen?.orientation;
  const rotate=()=>win.innerWidth>win.innerHeight?'已横屏，方向随设备旋转。':'请解除竖屏锁定后横握手机。';
  let task=null,locked=false,notice='',disposed=false;
  let reported;
  function notify() {
    if(disposed)return;
    const state=[active(),locked,!!task,notice];
    if(reported&&state.every((value,i)=>reported[i]===value))return;
    reported=state;
    onChange();
  }

  // A browser can report completion by event, by promise or both. Only the
  // current step can advance. Bound the wait for legacy event-only browsers.
  function begin() {
    let resolve;
    const done=new Promise(finish=>{resolve=finish});
    notice='';
    task={done,resolve};
    return task;
  }
  function finish(t,message='') {
    if(task!==t)return;
    clearTimeout(t.timer);
    task=null;
    notice=message;
    t.resolve();
    notify();
  }
  function arm(t,phase) {
    clearTimeout(t.timer);
    t.phase=phase;
    t.timer=setTimeout(()=>fail(t,phase,true),timeout);
  }
  function release() {
    locked=false;
    try {orientation.unlock()} catch {/* The OS may have already released it. */}
  }
  function fail(t,phase,expired=false) {
    if(task!==t||t.phase!==phase)return;
    if(phase==='lock') {
      if(expired||t.lateGrant)release();
      finish(t,rotate());
    } else if(phase==='exit')finish(t,active()?'请用浏览器的退出全屏功能。':'');
    else finish(t,t.cancel?'':'无法全屏，可在当前页面继续驾驶。'+
      (t.landscape&&win.innerWidth<=win.innerHeight?rotate():''));
  }
  function lock(t) {
    if(!t.landscape||locked||doc.hidden)return finish(t);
    if(!orientation?.lock||!orientation.unlock)return finish(t,rotate());
    arm(t,'lock');
    try {
      Promise.resolve(orientation.lock('landscape')).then(()=>{
        if(task!==t) {
          // A late success must not restore a cancelled lock or release a
          // newer one acquired by another click.
          if(task?.phase==='lock')task.lateGrant=true;
          else if(!locked)release();
          return;
        }
        if(doc.hidden||(!active()&&!standalone()))release();
        else locked=true;
        finish(t);
      },()=>fail(t,'lock'));
    } catch {fail(t,'lock')}
  }
  function change(t,phase) {
    const entering=phase==='enter';
    arm(t,phase);
    try {
      const allowed=doc.fullscreenEnabled??doc.webkitFullscreenEnabled;
      const request=root.requestFullscreen||root.webkitRequestFullscreen;
      const leave=doc.exitFullscreen||doc.webkitExitFullscreen;
      if(entering&&(!request||allowed===false))return fail(t,phase);
      const result=entering?
        (root.requestFullscreen?request.call(root,{navigationUI:'hide'}):request.call(root)):
        leave.call(doc);
      // Older WebKit returns void. Its fullscreenchange event can arrive later.
      const done=()=>{
        if(task===t&&t.phase===phase&&active()===entering)changed();
      };
      if(result?.then)result.then(done,()=>fail(t,phase));
      else done();
    } catch {fail(t,phase)}
  }
  function changed() {
    const t=task;
    if(t?.phase==='enter') {
      if(!active())return fail(t,'enter');
      if(t.cancel)change(t,'exit');
      else lock(t);
      if(task!==t)return;
    } else if(!active()) {
      if(t?.phase==='exit')return finish(t);
      if(locked||notice||t?.phase==='lock')return unlock();
    }
    notify();
  }
  function failed() {
    if(task&&task.phase!=='lock')fail(task,task.phase);
  }
  function enter({landscape=true}={}) {
    if(disposed)return Promise.resolve();
    if(task)return task.done;
    const t=begin();
    t.landscape=landscape;
    // Call synchronously from the click to retain transient user activation.
    if(active()||(landscape&&standalone()))lock(t);
    else change(t,'enter');
    if(task===t)notify();
    return t.done;
  }
  function unlock() {
    if(task?.phase==='enter')task.landscape=false;
    if(!locked&&!notice&&task?.phase!=='lock')return;
    if(locked||task?.phase==='lock')release();
    if(task?.phase==='lock')return finish(task);
    notice='';
    notify();
  }
  function exit() {
    if(disposed)return Promise.resolve();
    if(task?.phase==='exit')return task.done;
    if(task?.phase==='enter') {
      const t=task;
      t.cancel=true;
      if(active())change(t,'exit');
      return t.done;
    }
    if(locked||task)unlock();
    if(!active())return Promise.resolve();
    const t=begin();
    change(t,'exit');
    if(task===t)notify();
    return t.done;
  }
  const hidden=()=>{if(doc.hidden)unlock()};
  const listeners=[
    [doc,'fullscreenchange',changed],[doc,'webkitfullscreenchange',changed],
    [doc,'fullscreenerror',failed],[doc,'webkitfullscreenerror',failed],
    [doc,'visibilitychange',hidden],[win,'pagehide',unlock]
  ];
  for(const [target,name,handler] of listeners)target.addEventListener?.(name,handler);
  return {
    enter,exit,unlock,
    get active(){return active()},get standalone(){return standalone()},
    get pending(){return !!task},get locked(){return locked},get notice(){return notice},
    clearNotice(){if(notice){notice='';notify()}},
    dispose(){
      disposed=true;
      for(const [target,name,handler] of listeners)target.removeEventListener?.(name,handler);
      unlock();
      if(task)finish(task);
    }
  };
}
