import * as T from 'three';

const $=id=>document.getElementById(id);
const {lerp,smootherstep:smooth}=T.MathUtils;
const duration=9,launchDuration=1.1;

// A moving observer in the real world and a second, short-range camera
// for the same rocket used in flight. Neither owns a second scene or model.
export function createOpening({renderer,world,sky,ship,rocket,rig,hole,bodies,quality,key,rim,ambient,
  audioUI,prefs,discovery,anchor,menu,launch,prepareDisplay,tapTap=false}) {
  const root=$('opening'),nav=$('titleNav'),skip=$('skipIntro'),panel=$('panel');
  const camera=new T.PerspectiveCamera(54,1,.02,8000);
  const portrait=new T.PerspectiveCamera(39,1,.1,120);
  const planet=bodies.find(b=>b.id==='blue');
  const center=new T.Vector3().fromArray(planet.position);
  const sight=new T.Vector3(),down=new T.Vector3(),target=new T.Quaternion();
  const identity=new T.Quaternion();
  const drive={throttle:0,cruise:0};
  let stage,introId=0,clock=0,elapsed=0,returning=false,selected,still=false;
  const resume=$('continueFlight'),start=$('startFlight');
  if (anchor) {
    resume.hidden=false;
    const at=anchor.bodyId ? discovery.name(anchor.bodyId) : null;
    $('titleAnchor').textContent=at??'安全航迹';
    start.querySelector('span').textContent='从起点出发';
  }
  const choices=Array.from(nav.querySelectorAll('button:not([hidden])'));
  const buttons=[...choices,$('titleSound'),$('replayIntro')].filter(button=>!button.disabled);
  function highlight(button) {
    if (!choices.includes(button)) return;
    selected=button;
    for (const item of choices) item.setAttribute('aria-current',String(item===button));
  }
  for (const b of choices) {
    b.onpointerenter=b.onfocus=()=>highlight(b);
  }
  function show(next) {
    stage=root.dataset.stage=next;
    elapsed=0;
    nav.inert=next!=='menu';
    still=false;
    if (next==='menu' || next==='intro') highlight(choices[0]);
  }
  show(prefs.motion?'intro':'menu');
  root.hidden=false;

  function finishIntro(e) {
    if (stage!=='intro') return;
    clock=duration;
    show('menu');
    if(e && e.code!=='Escape') audioUI.engage(e);
  }
  function begin(e,fromSave) {
    if (stage!=='menu') return;
    returning=fromSave;
    // Commit the launch before invoking optional host APIs inside the gesture.
    show('enter');
    try { audioUI.engage(e); } catch(error) { console.warn('Audio unavailable',error); }
    try { prepareDisplay(); } catch(error) { console.warn('Display unavailable',error); }
    document.activeElement?.blur();
  }
  // Start, skip, replay and the sound toggle already handle their own gesture.
  function firstTap(e) {
    if(!e.isTrusted)return;
    window.removeEventListener('click',firstTap,true);
    if(e.target.closest?.('#startFlight,#continueFlight,#skipIntro,#replayIntro,#titleSound'))return;
    audioUI.engage(e);
  }
  if(tapTap)window.addEventListener('click',firstTap,true);
  // The buttons become actionable as soon as they fade into view.
  function acceptEarlyChoice() {
    if (stage==='intro' && !nav.inert) finishIntro();
  }
  nav.addEventListener('click',acceptEarlyChoice,true);
  start.onclick=e=>begin(e,false);
  resume.onclick=e=>begin(e,true);
  skip.onclick=finishIntro;
  $('titleLog').onclick=()=>menu('book');
  $('titleSettings').onclick=()=>menu('guide');
  $('replayIntro').onclick=e=>{
    if (stage!=='menu') return;
    audioUI.engage(e);
    introId++;
    clock=0;
    show('intro');
    skip.focus({preventScroll:true});
  };

  // Keep all keys out of the live pilot until the camera handoff ends.
  // Native button activation and dialog tab order are left intact.
  function keyboard(e) {
    if (e.metaKey || e.altKey || e.ctrlKey || e.isComposing) return;
    if (panel.open) return;
    if (e.target===$('wideStart') && ['Enter','Space'].includes(e.code)) return;
    e.stopImmediatePropagation();
    if (e.repeat || stage==='enter') {e.preventDefault();return;}
    if (['ArrowUp','ArrowDown','Enter','Space'].includes(e.code) && e.target!==skip) acceptEarlyChoice();
    if (e.code==='KeyU') $('titleSound').click();
    else if (stage==='intro') {
      if (e.code==='Escape' || (['Enter','Space'].includes(e.code) && e.target!==$('titleSound'))) finishIntro(e);
      else return;
    } else if (e.code==='ArrowUp' || e.code==='ArrowDown') {
      const i=buttons.indexOf(document.activeElement);
      const index=i<0 ? choices.indexOf(selected) : i;
      buttons[(index+(e.code==='ArrowUp'?-1:1)+buttons.length)%buttons.length].focus();
    } else if (['Space','Enter'].includes(e.code) && !buttons.includes(e.target)) {
      if (selected===start || selected===resume) begin(e,selected===resume);
      else selected.click();
    } else return;
    e.preventDefault();
  }
  window.addEventListener('keydown',keyboard,true);

  const prop=(id,value)=>root.style.setProperty('--'+id,String(value));
  // Aim the camera so the chosen sunlit point stays exactly on the limb.
  // Offset the observer by the angular radius of the sphere at this range.
  function orbit(t,u,portraitMode,w,h,idle) {
    const glide=smooth(t,0,8.1);
    const small=portraitMode?1:0;
    const aspect=w/h;
    camera.aspect=aspect;
    camera.fov=lerp(lerp(61,53,glide)+small*15,rig.camera.fov,u);
    // The extra resume row raises the title on short portrait screens.
    // Keep the lens above the lettering while preserving the planet's limb.
    const clearance=portraitMode && anchor ? .115*(1-smooth(h,568,740)) : 0;
    camera.rotation.set(lerp(.06,-.15-clearance,glide)+.004*Math.sin(idle*.18),
      lerp(.14,portraitMode?-.75:-.56,glide)+.006*Math.sin(idle*.13),
      lerp(-.19,.075,glide),'YXZ');
    const x=lerp(.54,.81-small*.03,glide)+.003*Math.sin(idle*.29);
    const y=lerp(.65,.68-small*.32,glide)+.004*Math.sin(idle*.21);
    const distance=lerp(11.45,18.3+small*3,glide);
    const radius=Math.asin(planet.radius/distance);
    const scale=Math.tan(camera.fov*Math.PI/360);
    sight.set((2*x-1)*scale*aspect,(1-2*y)*scale,-1).normalize();
    down.set(lerp(-.25,.49,glide),-1,0);
    down.addScaledVector(sight,-sight.dot(down)).normalize();
    sight.multiplyScalar(Math.cos(radius)).addScaledVector(down,Math.sin(radius));
    camera.position.copy(center).addScaledVector(sight.applyQuaternion(camera.quaternion),-distance);
    camera.position.lerp(rig.camera.position,u);
    camera.quaternion.slerp(rig.camera.quaternion,u);
    camera.updateProjectionMatrix();
    prop('sun-x',100*x+'%');prop('sun-y',100*y+'%');
  }

  function fly(t,u,portraitMode,w,h,idle) {
    const pass=smooth(t,2.1,6.6),settle=smooth(t,4.75,8.65);
    const arrival=smooth(t,1.65,5.12);
    const bob=Math.sin(idle*.9);
    const heroX=portraitMode?.66:lerp(.785,.715,smooth(w/h,.8,1.4));
    const heroY=portraitMode?.225:.428;
    let x=lerp(-.17,heroX,pass)+.095*Math.sin(Math.PI*settle);
    let y=lerp(.83,heroY,pass)-.075*Math.sin(Math.PI*settle);
    x+=.006*Math.sin(idle*.48);y+=.012*bob;
    const distance=lerp(32,5.2,arrival)+settle*(portraitMode?8.4:4.1);
    const position=rocket.root;
    position.rotation.set(Math.PI/2-.32+.44*Math.sin(pass*Math.PI)+.052*bob,
      -.52+.33*settle+.09*Math.sin(idle*.56),-1.17+.5*pass+.065*Math.sin(idle*.63),'ZYX');
    target.copy(rig.chase.quaternion).invert();
    position.quaternion.slerp(target,u);
    const offset=rig.chase.view;
    portrait.setViewOffset(w,h,lerp(w*(.5-x),offset.offsetX,u),lerp(h*(.5-y),offset.offsetY,u),w,h);
    portrait.position.z=lerp(distance+.11*bob,rig.chase.position.length(),u);
    const thrust=1-.53*settle+.065*Math.cos(idle*1.8);
    drive.throttle=thrust*(1-u);
    drive.cruise=.83*(1-settle);
    rocket.update(idle,drive);
    // Transform the lights into the same chase-camera frame as the model.
    target.slerp(identity,1-u);
    key.position.set(5,6,lerp(4,-1,u)).applyQuaternion(target);
    rim.position.set(-4,1,-3).applyQuaternion(target);
    ambient.position.set(0,1,0).applyQuaternion(target);
    rim.intensity=lerp(3.7,2.5,u);
  }
  function draw(dt,state,dirty=false) {
    if (still && !dirty && !prefs.motion) return;
    elapsed+=dt;
    if (stage==='intro' && elapsed>=duration) finishIntro();
    if (stage==='enter' && (tapTap || elapsed>=launchDuration || !prefs.motion)) {
      root.hidden=true;
      stage=root.dataset.stage='flight';
      dispose();
      rocket.root.quaternion.identity();
      key.position.set(5,6,-1);
      ambient.position.set(0,1,0);
      rim.position.set(-4,1,-3);
      rim.intensity=2.5;
      launch(returning);
      return;
    }
    if (stage==='intro') clock=Math.min(duration,elapsed);
    else if (prefs.motion) clock+=dt;
    const t=stage==='intro'?elapsed:duration;
    still=!prefs.motion && stage==='menu';
    if (stage==='intro' && t>=8.1) nav.inert=false;
    const idle=prefs.motion||stage==='intro'?clock:duration;
    const enter=stage==='enter'?elapsed/launchDuration:0;
    const u=returning?0:smooth(enter,0,1);
    const reveal=1-smooth(enter,0,.48);
    prop('night',Math.max(1-smooth(t,0,1.25),returning?smooth(enter,.12,.95):0));
    prop('glow',smooth(t,.4,2.55)*(1-.78*smooth(t,3,7.5))*(1-u));
    prop('wash',smooth(t,4.85,7.85)*reveal);
    prop('logo',smooth(t,5.72,7.6)*reveal);
    prop('list',smooth(t,7.5,9)*reveal);
    const w=innerWidth,h=innerHeight,vertical=w/h<=.8;
    rig.update(state,0,false,false);
    orbit(t,u,vertical,w,h,idle);
    fly(t,u,vertical,w,h,idle);
    // Arrive at the simulation's initial sky phase without winding back
    // however long the player spent choosing an option.
    const epoch=t-duration;
    renderer.info.reset();
    world.update(epoch,null,quality.tier,false,camera);
    renderer.clear();
    sky.render(renderer,camera,epoch,hole,quality.tier,null,prefs.motion);
    renderer.render(world.scene,camera);
    renderer.clearDepth();
    renderer.render(ship,portrait);
  }
  function dispose() {
    window.removeEventListener('click',firstTap,true);
    window.removeEventListener('keydown',keyboard,true);
    nav.removeEventListener('click',acceptEarlyChoice,true);
    for (const b of choices) b.onpointerenter=b.onfocus=null;
    for (const b of [...choices,skip,$('replayIntro')]) b.onclick=null;
  }
  return {draw,dispose,get introId(){return introId;},get active(){return stage!=='flight';},get resting(){return stage==='menu';}};
}
