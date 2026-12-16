import * as T from 'three';
import {createBuggy} from './buggy.mjs';
import {createEchoDrive} from './echo-drive.mjs';
import {flightConfig} from './tuning.mjs';

const $=id=>document.getElementById(id);
const hz=flightConfig.stepHz;

// Private display stand. No flight camera, survey state or audio is borrowed.
function createStand(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  const camera=new T.OrthographicCamera(-1,1,1,-1,.001,.4);
  const scene=new T.Scene(),car=createBuggy();
  const key=new T.DirectionalLight(0xffeed6,2.5),rim=new T.DirectionalLight(0x94daff,3);
  key.position.set(-3,5,4);
  rim.position.set(4,3,-4);
  scene.add(car.root,key,rim,new T.HemisphereLight(0xe1f4ff,0x7396cb,1.55));

  // Graduated turntable in the same vehicle frame, below the tyre contacts.
  const points=[];
  function mark(angle,r){
    points.push(r*Math.sin(angle),-.00015,r*Math.cos(angle));
  }
  for(let i=0;i<120;i++){
    const angle=i*Math.PI/60;
    mark(angle,i%10?.027:.026);mark(angle,.0276);
    for(const r of [.025,.0285]){
      mark(angle,r);mark(angle+Math.PI/60,r);
    }
  }
  const marks=new T.BufferGeometry();
  marks.setAttribute('position',new T.Float32BufferAttribute(points,3));
  const line=new T.LineBasicMaterial({color:0x78caef,transparent:true,opacity:.42});
  scene.add(new T.LineSegments(marks,line));
  let width,height;
  function draw(s,pose,yaw){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    if(width!==w||height!==h){
      width=w;height=h;
      renderer.setSize(w,h,false);
      const half=Math.max(.021,.031*h/w);
      camera.top=half;camera.bottom=-half;
      camera.right=half*w/h;camera.left=-camera.right;
      camera.updateProjectionMatrix();
    }
    camera.position.set(.1*Math.sin(yaw),.046,.1*Math.cos(yaw));
    camera.lookAt(0,.011,0);
    car.update(s,0,false,null,pose);
    renderer.render(scene,camera);
  }
  function dispose(){
    car.dispose();marks.dispose();line.dispose();
    renderer.dispose();renderer.forceContextLoss();
  }
  return {draw,dispose};
}

export function createRigDesk(research,motion){
  const desk=$('rigDesk'),demo=$('rigDemo'),bare=$('rigBare'),phase=$('rigPhase');
  const error=$('rigError'),angles=desk.querySelectorAll('[data-rig-angle]');
  const names={absent:'原车对照',opening:'正在展开',stowed:'阵列收拢',measuring:'模拟测绘',closing:'正在收拢'};
  let canvas,stand,observer,frame,drag,yaw,drive,s,last,elapsed;
  const pressed=(button,yes)=>button.setAttribute('aria-pressed',String(yes));
  function angle(view){
    for(const b of angles)pressed(b,b.dataset.rigAngle===view);
    yaw=view==='rear'?0:view==='side'?Math.PI/2:.57;
  }
  function paint(now=performance.now()){
    cancelAnimationFrame(frame);
    if(!stand||document.hidden||!desk.open)return;
    const moving=motion();
    elapsed+=Math.max(0,Math.min(now-last,100));
    last=now;
    s.tick=Math.floor(elapsed*hz/1000);
    if(s.sonar)s.sonar.ping+=hz*Math.floor((s.tick-s.sonar.ping)/hz);
    const pose=drive.sample(s,bare.getAttribute('aria-pressed')==='false',moving);
    if(phase.textContent!==names[pose.phase]){
      phase.textContent=names[pose.phase];
      desk.dataset.phase=pose.phase;
    }
    stand.draw(s,pose,yaw);
    if(moving&&(pose.active||pose.open))frame=requestAnimationFrame(paint);
  }
  function toggle(on){
    // Advance to this instant before reversing a partially extended boom.
    paint();
    s.sonar=on?{ping:s.tick}:null;
    pressed(demo,on);
    demo.textContent=on?'收起阵列':'展开演示';
    paint();
  }
  function refresh(){
    if(!desk.open)return;
    $('rigStatus').textContent=research.has('S1')?'已装配　·　探测车':'装配预览　·　未安装';
  }
  function open(){
    if(desk.open)return;
    canvas=$('rigCanvas');
    desk.showModal();
    refresh();
    angle();
    pressed(bare,false);bare.textContent='对比原车';
    pressed(demo,false);demo.textContent='展开演示';
    error.hidden=true;
    try{stand=createStand(canvas)}
    catch{error.hidden=false}
    for(const button of [demo,bare,...angles])button.disabled=!stand;
    if(!stand)return;
    drive=createEchoDrive();
    s={id:'ochre',phase:'drive',normal:[0,1,0],progress:0,turn:0,bump:0,wheel:0,speed:0,tick:0};
    last=performance.now();elapsed=0;
    canvas.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      canvas.setPointerCapture(e.pointerId);
      drag={x:e.clientX,start:yaw,id:e.pointerId};
    };
    canvas.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return;
      for(const b of angles)pressed(b,false);
      yaw=drag.start+(drag.x-e.clientX)*Math.PI*2/canvas.clientWidth;
      paint();
    };
    canvas.onlostpointercapture=()=>{drag=null};
    canvas.addEventListener('webglcontextlost',e=>{
      if(!desk.open||e.target!==canvas)return;
      error.hidden=false;
      cancelAnimationFrame(frame);
      for(const button of [demo,bare,...angles])button.disabled=true;
    });
    observer=new ResizeObserver(()=>paint());
    observer.observe(canvas);
    document.addEventListener('visibilitychange',resume);
    paint();
  }
  function resume(){last=performance.now();paint()}
  function close(){
    if(!desk.open)return;
    desk.close();
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange',resume);
    observer?.disconnect();
    stand?.dispose();
    canvas.replaceWith(canvas.cloneNode(false));
    observer=canvas=drag=stand=null;
    $('rigDoor')?.focus({preventScroll:true});
  }
  for(const button of angles)button.onclick=()=>{angle(button.dataset.rigAngle);paint()};
  demo.onclick=()=>toggle(!s.sonar);
  bare.onclick=()=>{
    const original=bare.getAttribute('aria-pressed')==='false';
    pressed(bare,original);
    bare.textContent=original?'查看阵列':'对比原车';
    demo.disabled=original;
    toggle(false);
  };
  $('rigClose').onclick=close;
  desk.oncancel=e=>{e.preventDefault();close()};
  return {open,refresh,close};
}
