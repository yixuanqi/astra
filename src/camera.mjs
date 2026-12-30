import * as T from 'three';
import {flightConfig} from './tuning.mjs';
import {hasRift,nearRift,riftClearance} from './rift-hull.mjs';

export function createRig(bodies=[],mobile=false) {
  const rift=hasRift(bodies);
  const camera = new T.PerspectiveCamera(56,1,.006,8000);
  const chase = new T.PerspectiveCamera(39,1,.1,60);
  const ship = new T.Quaternion(), follow = new T.Quaternion(), swivel = new T.Quaternion();
  const relative = new T.Quaternion();
  const direction = new T.Vector3(), turn = new T.Quaternion();
  const local = new T.Vector3(), angles = new T.Euler(0,0,0,'YXZ');
  // Align the projected rocket axis with the nose reticle at rest.
  const base = new T.Vector3(0,13.85,7.15);
  let pitch = 0, yaw = 0, zoom = 1, reset = true, cockpit = false, fov = 56;
  let speed, slowSpeed, recoveries;
  let returning = false, offsetY = 0, aligning = false;
  function resize(width,height) {
    camera.aspect = chase.aspect = width / height;
    fov = T.MathUtils.clamp(T.MathUtils.radToDeg(2*Math.atan(.49/camera.aspect)),56,105);
    // Leave space under the exhaust for the portrait scan control.
    const offset = width <= 510 && height>width ? .124 : .165;
    offsetY = -offset*height;
    chase.setViewOffset(width,height,0,offsetY,width,height);
  }
  function center() {
    yaw = pitch = 0;
    zoom = 1;
    returning = false;
    reset = true;
  }
  // Sample the displayed view, including optical zoom and chase lag. Pointer
  // drags instead use the orientation at pointer-down to avoid a feedback loop.
  function ray(nx,ny,out = []) {
    return direction.set(nx,ny,.5).applyMatrix4(camera.projectionMatrixInverse)
      .normalize().applyQuaternion(camera.quaternion).toArray(out);
  }
  function dragRay(x,y,anchor,out = []) {
    turn.setFromEuler(angles.set(T.MathUtils.clamp(y*zoom,-1.55,1.55),-x*zoom,0,'YXZ'));
    return direction.set(0,0,-1).applyQuaternion(turn).applyQuaternion(anchor).toArray(out);
  }
  function recenter() {
    yaw = Math.atan2(Math.sin(yaw),Math.cos(yaw));
    returning = true;
  }
  // Bring the foreground perspective to the world lens without changing
  // the apparent size or position of the rocket centre. At the handoff
  // even off-centre points (feet, nozzle) now use the same projection.
  function alignChase(amount,depth,lift) {
    const range=chase.position.length();
    chase.position.addScaledVector(direction.set(0,lift,depth-range).applyQuaternion(chase.quaternion),amount);
    chase.zoom=T.MathUtils.lerp(1,depth/range,amount);
    if(chase.view)chase.view.offsetY=offsetY*(1-amount);
    chase.updateProjectionMatrix();
    aligning=true;
  }
  function update(s, dt, dynamic, photo) {
    if(aligning){
      chase.zoom=1;
      if(chase.view)chase.view.offsetY=offsetY;
      chase.updateProjectionMatrix();
      aligning=false;
    }
    const damping = 1 - Math.exp(-dt*13);
    ship.fromArray(s.quaternion);
    if (reset || cockpit || !dynamic || photo) follow.copy(ship);
    else follow.slerp(ship,damping);
    // Two response times isolate changes in actual speed. This gives a brief
    // pull on acceleration and compression on braking, with no drift at cruise.
    // Keep both histories through look resets, but never across a rescue.
    let travel = 0;
    if (dynamic && !photo) {
      const fraction = Math.min(1,Math.hypot(...s.velocity)/flightConfig.cruiseSpeed);
      if (speed === undefined || recoveries !== s.recoveries) speed = slowSpeed = fraction;
      speed += (fraction-speed)*(1-Math.exp(-dt*4));
      slowSpeed += (fraction-slowSpeed)*(1-Math.exp(-dt*1.5));
      const pulse = .12*Math.tanh(7*(speed-slowSpeed));
      travel = speed + pulse*T.MathUtils.smoothstep(speed,0,.22);
    } else speed = slowSpeed = undefined;
    recoveries = s.recoveries;
    reset = false;
    if (returning && !photo) {
      const decay = dynamic ? Math.exp(-12 * dt) : 0;
      pitch *= decay;
      yaw *= decay;
      if (Math.abs(pitch)+Math.abs(yaw) < .001) {
        pitch = yaw = 0;
        returning = false;
      }
    }
    swivel.setFromEuler(angles.set(pitch,yaw,0,'YXZ'));
    camera.position.fromArray(s.position);
    camera.quaternion.copy(follow).multiply(swivel);
    const targetFov = Math.min(115,(fov+travel*10)*zoom);
    // Tighten the frustum in interplanetary space without clipping spray,
    // ground or the inside of the giant's cloud deck on descent.
    let clearance=Infinity;
    for(const body of bodies) {
      if(!body.radius) continue;
      const [x,y,z]=body.position;
      clearance=Math.min(clearance,Math.hypot(x-s.position[0],y-s.position[1],z-s.position[2])-body.radius);
    }
    if(rift&&nearRift(s.position,24))clearance=Math.min(clearance,riftClearance(s.position));
    const near=.006+.194*T.MathUtils.smoothstep(clearance,1,12);
    if (Math.abs(camera.fov-targetFov) > .001 || camera.aspect !== camera.userData.aspect || camera.near!==near) {
      camera.near=near;
      camera.fov = targetFov;
      camera.userData.aspect = camera.aspect;
      camera.updateProjectionMatrix();
    }
    // Foreground model has its own artistic scale. Rotate the eye around the
    // local rocket, preserving the world-camera attitude error during turns.
    relative.copy(ship).invert().multiply(camera.quaternion);
    chase.position.copy(base).applyQuaternion(relative).multiplyScalar(mobile && !photo && !s.landed ? .89+travel*.06 : 1+travel*.15);
    chase.up.set(0,1,0).applyQuaternion(relative);
    chase.lookAt(0,0,0);
    local.set(0,0,-1).applyQuaternion(relative.invert());
    return local;
  }
  return {camera,chase,resize,center,recenter,ray,dragRay,update,alignChase,
    get swivel(){return swivel;},
    get yaw(){return yaw;}, get pitch(){return pitch;},
    get cockpit(){return cockpit;},
    get zoom(){return zoom;},
    get looking(){return Math.abs(yaw)+Math.abs(pitch)>.001 || Math.abs(zoom-1)>.001;},
    changeView(){cockpit = !cockpit; center();},
    look(x,y){returning = false; yaw = (yaw+x*zoom)%(2*Math.PI); pitch = T.MathUtils.clamp(pitch+y*zoom,-1.5,1.5);},
    magnify(scale){zoom = T.MathUtils.clamp(zoom*scale,.32,1.3);},
  };
}

// Model the inside of the rocket's brass porthole, with a recessed attitude
// instrument. Limit parallax so the lip stays around the viewport while looking.
export function createCabin() {
  const scene = new T.Scene(), view = new T.PerspectiveCamera(60,1,.05,20);
  const frame = new T.Group(), consoleGroup = new T.Group();
  frame.add(consoleGroup);
  scene.add(frame);
  const metal = new T.MeshStandardMaterial({color:0x27354a,metalness:.52,roughness:.32});
  const black = new T.MeshStandardMaterial({color:0x101927,metalness:.28});
  const gold = new T.MeshStandardMaterial({color:0xd5a26a,metalness:.44,roughness:.36});
  const ice = new T.MeshBasicMaterial({color:0x96ecf9});
  const amber = new T.MeshBasicMaterial({color:0xffae63});
  const mesh = (geo,mat,x=0,y=0,z=0,parent=frame) => {
    const item = new T.Mesh(geo,mat);
    item.position.set(x,y,z);
    parent.add(item);
    return item;
  };
  const ring = (radius,tube,material,z) => mesh(new T.TorusGeometry(radius,tube,10,120),material,0,.08,z);
  ring(1.51,.30,black,-2.07);
  ring(1.265,.126,metal,-2.06);
  ring(1.125,.017,gold,-2.065);
  ring(1.118,.005,ice,-1.99);
  const bolt = new T.CylinderGeometry(.023,.023,.023,6);
  bolt.rotateX(Math.PI/2);
  for (let i=0;i<24;i++) {
    const a = Math.PI*i/12;
    mesh(bolt,gold,1.167*Math.sin(a),.08+1.167*Math.cos(a),-1.945);
  }
  for (const sign of [-1,1]) {
    const brace = mesh(new T.BoxGeometry(.82,.23,.38),metal,sign*.7,-.812,-1.81);
    brace.rotation.z = sign*.23;
    mesh(new T.BoxGeometry(.72,.016,.01),black,0,.064,.195,brace);
    const light = new T.BoxGeometry(.05,.014,.013);
    for (let i=0;i<7;i++) mesh(light,i<5?ice:amber,(i-3)*.078,-.025,.195,brace);
  }
  const panel = mesh(new T.BoxGeometry(1.25,.45,.45),black,0,-.928,-1.82);
  panel.rotation.x = -.16;
  function gauge(x,r) {
    const body = mesh(new T.TorusGeometry(r,.016,8,64),gold,x,-.753,-1.54,consoleGroup);
    mesh(new T.CircleGeometry(r,64),black,0,0,-.001,body);
    return body;
  }
  const attitude = gauge(0,.106);
  const horizon = new T.Group();
  attitude.add(horizon);
  for(const side of [-1,1]) {
    mesh(new T.BoxGeometry(.064,.006,.004),ice,side*.065,0,.01,horizon);
    const dial = gauge(side*.32,.092);
    for(let i=0;i<11;i++) {
      const a = (i-5)*.34;
      mesh(new T.BoxGeometry(.005,.014,.004),i>8?amber:ice,.065*Math.sin(a),.065*Math.cos(a),.01,dial).rotation.z = -a;
    }
  }
  const pointers = [-1,1].map(sign=>mesh(new T.BoxGeometry(.005,.059,.005).translate(0,.029,0),amber,.32*sign,-.753,-1.52,consoleGroup));
  mesh(new T.OctahedronGeometry(.018),amber,0,-.753,-1.51,consoleGroup);
  const key = new T.DirectionalLight(0xffe3c4,3.4);
  key.position.set(-3,4,2);
  scene.add(key,new T.HemisphereLight(0x9bd9ff,0x5e7fc1,2.8));
  const up = new T.Vector3(), q = new T.Quaternion();
  function render(renderer,rig,s) {
    const aspect = rig.camera.aspect;
    if (view.aspect !== aspect) {
      view.aspect = aspect;
      frame.scale.x = aspect;
      consoleGroup.scale.x = T.MathUtils.clamp(1/aspect,.48,1.18);
      view.updateProjectionMatrix();
    }
    view.quaternion.identity().slerp(rig.swivel,.07);
    up.set(0,1,0).applyQuaternion(q.fromArray(s.quaternion).invert());
    horizon.rotation.z = -Math.atan2(up.x,up.y);
    horizon.position.y = -.036*s.forward[1];
    pointers[0].rotation.z = 1.7-3.4*Math.min(1,Math.hypot(...s.velocity)/flightConfig.cruiseSpeed);
    pointers[1].rotation.z = -1.7*s.throttle;
    renderer.render(scene,view);
  }
  function dispose() {
    const resources = new Set([black,metal,gold,ice,amber]);
    frame.traverse(o=>{ if (o.geometry) resources.add(o.geometry); });
    for (const resource of resources) resource.dispose();
    scene.clear();
  }
  return {render,dispose};
}
