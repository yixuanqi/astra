import * as T from 'three';
import {createEchoRig} from './echo-rig.mjs';
import {terrainHeight} from './landforms.mjs';

const tau=2*Math.PI;
const unit=.01;
const {smoothstep,lerp}=T.MathUtils;
const axleSpacing=1.018;
const pulse=(x,start,peak,end)=>smoothstep(x,start,peak)*(1-smoothstep(x,peak,end));

// The axle centres, tyres and camera all use the surface frame (+Y up,
// -Z driving direction). Roll comes from integrated arc length, not time.
export function createBuggy(){
  const root=new T.Group(),frame=new T.Group(),body=new T.Group(),bogies=new T.Group();
  root.name='astra-surveyor';
  frame.scale.setScalar(unit);
  root.add(frame);frame.add(body,bogies);
  const paint=(color,metalness=.16,roughness=.37)=>new T.MeshStandardMaterial({color,metalness,roughness});
  const enamel=paint(0xfff5de),coral=paint(0xff5143),gold=paint(0xf3b94e,.6,.28);
  const ink=paint(0x111e34,.21,.61),rim=paint(0x48546a,.4,.44),glass=paint(0x142950,.52,.17);
  const lamp=new T.MeshBasicMaterial({color:0xfff2ae}),led=new T.MeshBasicMaterial({color:0x94ffff});
  const beaconLight=lamp.clone();
  const dark=new T.Color(0x253345),warm=lamp.color.clone(),cool=led.color.clone();
  const ball=new T.SphereGeometry(1,28,18);
  function part(parent,shape,material,x=0,y=0,z=0){
    const obj=new T.Mesh(shape,material);
    parent.add(obj);obj.position.set(x,y,z);
    return obj;
  }
  const oval=(p,m,x,y,z,a,b,c)=>{
    const o=part(p,ball,m,x,y,z);
    o.scale.set(a,b,c);return o;
  };
  const bar=(p,m,x,y,z,a,b,c)=>part(p,new T.BoxGeometry(a,b,c),m,x,y,z);
  const post=(p,m,x,y,z,r,h)=>part(p,new T.CylinderGeometry(r,r,h,16),m,x,y,z);
  const round=(p,m,x,y,z,r,t)=>part(p,new T.TorusGeometry(r,t,8,32),m,x,y,z);
  // A round cream pressure vessel, gold piping, two glass optics and the
  // four-point star from the ship's porthole on the rear instrument cover.
  oval(body,ink,0,.77,0,1.04,.51,1.48);
  oval(body,coral,0,.94,0,1.09,.47,1.57);
  oval(body,enamel,0,1.08,0,1.04,.62,1.49);
  oval(body,glass,0,1.37,-.37,.89,.61,.98);
  oval(body,enamel,0,1.78,-.31,.8,.29,.86);
  oval(body,coral,0,1.86,-.33,.78,.27,.83);
  oval(body,ink,0,1.25,1.36,.47,.465,.23);
  round(body,gold,0,1.255,1.547,.314,.055);
  const star=new T.Shape();
  for(let i=0;i<8;i++){
    const a=i*tau/8,r=i%2?.091:.239;
    star[i?'lineTo':'moveTo'](r*Math.cos(a),r*Math.sin(a));
  }
  star.closePath();
  part(body,new T.ShapeGeometry(star),lamp,0,1.25,1.60);
  const mast=new T.Group();
  mast.position.set(-.52,1.38,.66);
  body.add(mast);
  post(mast,gold,0,.48,0,.052,.96);
  post(mast,ink,0,.2,0,.096,.44);
  oval(mast,coral,0,1.03,0,.18,.18,.18);
  const beacon=oval(mast,beaconLight,0,1.14,0,.106,.12,.106);
  const head=new T.Group();
  head.position.set(.38,2.28,.5);body.add(head);
  const column=post(body,rim,.38,1.77,.5,.095,.92);
  oval(head,enamel,0,0,0,.48,.292,.306);
  oval(head,ink,0,0,-.113,.432,.229,.288);
  // The rear of the optical pod carries a recessed instrument and a gold
  // lens, visible while driving away from the camera.
  oval(head,glass,0,0,.226,.317,.183,.118);
  round(head,gold,0,0,.329,.106,.024);
  oval(head,led,0,0,.348,.077,.077,.021);
  const wheels=[],grousers=new T.BoxGeometry(.375,.067,.104),axle=new T.Group();
  axle.rotation.z=Math.PI/2;
  axle.add(new T.Mesh(new T.CylinderGeometry(.422,.422,.356,28),ink));
  const tread=new T.InstancedMesh(grousers,rim,14);
  const o=new T.Object3D();
  for(let i=0;i<tread.count;i++){
    const a=tau*i/tread.count;
    o.rotation.set(a,0,0);o.position.set(0,.416*Math.cos(a),.416*Math.sin(a));
    o.updateMatrix();tread.setMatrixAt(i,o.matrix);
  }
  const wheel=new T.Group();
  wheel.add(tread,axle);
  const hub=post(wheel,coral,0,0,0,.299,.385);
  hub.rotation.z=Math.PI/2;
  const cap=post(wheel,gold,0,0,0,.16,.398);cap.rotation.z=Math.PI/2;
  bar(wheel,ink,0,.045,0,.412,.106,.047);
  const skids=new T.Group(),links=[];
  const strut=new T.BoxGeometry(.172,.158,1);
  const jets=new T.Group(),rotors=[];
  frame.add(skids,jets);
  jets.visible=false;
  for(const side of [-1,1]){
    // Paired floodable pods pivot out of the wheel wells. The aft rings
    // frame the impellers, the illuminated windows face the seabed.
    const x=side*1.064;
    oval(jets,ink,x,.84,0,.326,.34,1.275);
    oval(jets,enamel,x,.89,-.14,.318,.318,1.13);
    oval(jets,led,x,.83,-1.207,.19,.19,.091);
    const fin=bar(jets,coral,side*1.376,.79,.525,.437,.066,.56);
    fin.rotation.y=.38*side;
    oval(jets,ink,x,.84,1.17,.248,.248,.105);
    round(jets,gold,x,.84,1.233,.247,.055);
    round(jets,led,x,.84,1.243,.18,.017);
    const fan=new T.Group();
    jets.add(fan);rotors.push(fan);
    fan.position.set(x,.84,1.281);
    for(let j=0;j<3;j++){
      const a=j*tau/3;
      const blade=oval(fan,rim,.09*Math.cos(a),.09*Math.sin(a),0,.091,.045,.026);
      blade.rotation.z=a+.34;
    }
    oval(fan,gold,0,0,.04,.057,.057,.034);
    oval(body,led,side*.36,1.47,-1.238,.087,.139,.052);
    oval(body,ink,side*.741,.962,1.06,.198,.147,.12);
    oval(body,lamp,side*.74,.964,1.135,.15,.09,.084);
    oval(head,led,side*.183,0,-.371,.079,.083,.055);
    oval(skids,coral,side*1.04,.195,0,.364,.297,1.837);
    oval(skids,enamel,side*1.044,.256,0,.371,.228,1.756);
    oval(skids,gold,side*1.044,.277,1.669,.188,.152,.22);
    for(let i=0;i<2;i++){
      const link=part(bogies,strut,rim,side*.935,.63,(i-.5)*axleSpacing);
      links.push({link,i});
    }
    for(const z of [-1,0,1]){
      const mount=new T.Group();
      mount.name='suspension-'+side+'-'+z;
      mount.position.set(side*1.066,.45,z*axleSpacing);
      bogies.add(mount);
      const tyre=wheels.length?wheel.clone():wheel;
      mount.add(tyre);
      wheels.push({mount,tyre,z});
    }
  }
  // A retractable sampling lance. Its luminous head reaches the ice/water
  // while the spectrometer turns to the sample site.
  const boom=new T.Group();
  boom.position.set(.746,1.24,.627);
  body.add(boom);
  oval(boom,gold,0,0,0,.14,.14,.14);
  bar(boom,rim,.47,0,.04,.905,.099,.1);
  const drill=post(boom,gold,.88,-.41,.05,.068,.82);
  const probe=oval(boom,led,.88,-.81,.05,.135,.114,.135);
  const halo=round(frame,led,1.624,.018,.677,.29,.022);halo.rotation.x=-Math.PI/2;
  const disk=new T.CircleGeometry(1,36);
  const colors=new Float32Array(disk.attributes.position.count*4);
  for(let i=0;i<colors.length;i+=4)colors.set([1,1,1,i?0:1],i);
  disk.setAttribute('color',new T.BufferAttribute(colors,4));
  const shade=part(frame,disk,new T.MeshBasicMaterial({transparent:true,vertexColors:true,
    depthWrite:false,color:0x020710,opacity:.94}),0,.009,0);
  shade.rotation.x=-Math.PI/2;shade.scale.set(1.85,2.12,1);

  // Keep the base vehicle lean until S1 is first fitted. On save changes
  // reuse the same buffers and hide the whole attachment in one operation.
  let echo;
  function update(s,time,motion,ride,pose){
    if(pose?.installed&&!echo){
      echo=createEchoRig();body.add(echo.root);
    }
    echo?.update(pose);
    const water=s.water,speed=Math.min(1,Math.abs(s.speed)/.23);
    // The same extension coordinate runs backwards during retrieval. Never
    // integrate a second clock here: a pause or reversal must keep this pose.
    const transfer=s.phase==='deploy'||s.phase==='dock';
    const travel=transfer?s.range:.09;
    const t=transfer?(s.transfer??s.deployment):1;
    const angle=ride?.wheel??s.wheel;
    const lift=ride?.axles;
    const clear=smoothstep(travel,.039,.061);
    const ground=smoothstep(travel,.083,.089);
    const roll=motion&&!transfer?speed:0,phase=s.progress;
    const action=phase>0?Math.min(1,phase*9):0;
    // Each contact at the ramp toe loads the spring on that axle. Only
    // the sprung mass pitches; tyre centres remain on the measured profile.
    const front=motion?pulse(travel,.060,.064,.070):0;
    const middle=motion?pulse(travel,.070,.074,.079):0;
    const rear=motion?pulse(travel,.080,.084,.088):0;
    const settle=motion?pulse(t,.65,.72,.83):0;
    const rise=terrainHeight(s.id,s.normal)*ground;
    body.position.y=rise/unit*.46+roll*(.024*Math.sin(angle*1.5)+.008*Math.sin(angle*4))
      -.046*(front+middle+rear)+(water?.045:.019)*settle;
    body.rotation.z=-roll*s.turn*.084;
    body.rotation.x=roll*.031*Math.cos(angle)-(motion?s.bump*.14:0)+.042*(rear-front);
    // Opening the side packs precedes lowering the floats. The wheels
    // only retract when the rear axle is clear of the deck.
    const retract=water&&s.dive?smoothstep(Math.max(s.dive.depth/2.6,s.dive.ballast),0,1):0;
    const inflate=water?smoothstep(travel,.063,.083)*(1-retract):0;
    const launch=water?smoothstep(travel,.073,.088)*(1-retract):0;
    frame.position.y=-.011*retract;
    jets.visible=retract>0;
    jets.scale.x=lerp(.55,1,retract);
    jets.scale.y=lerp(.12,1,retract);
    jets.position.y=.81*(1-jets.scale.y);
    for(let i=0;i<rotors.length;i++)rotors[i].rotation.z=motion?(i?-1:1)*(angle*2+time*3):0;
    skids.visible=inflate>0;
    skids.scale.set(lerp(.57,1,inflate),lerp(.12,1,launch),lerp(.52,1,inflate));
    skids.position.y=.47*(1-launch);
    bogies.position.y=water?.146*ground+.23*retract:0;
    bogies.scale.x=lerp(1,.52,retract);
    bogies.visible=retract<1;
    shade.material.opacity=.94*ground*(1-(ride?.bay??0))*(s.dive?.depth>0?0:1);
    shade.visible=shade.material.opacity>0;
    for(const {mount,tyre,z} of wheels){
      mount.position.y=.45+(lift?.[z+1]??0)/unit;
      mount.rotation.y=s.turn*z*.28;
      tyre.rotation.x=-angle;
    }
    for(const {link,i} of links){
      const a=(lift?.[i]??0)/unit,b=(lift?.[i+1]??0)/unit;
      link.position.y=.63+(a+b)*.5;
      link.rotation.x=-Math.atan2(b-a,axleSpacing);
      link.scale.z=Math.hypot(axleSpacing,b-a)+.115;
    }
    // The pod telescopes out of its well once the rear bumper has cleared
    // the door. The mast folds aft independently of the optical swivel.
    const antenna=smoothstep(travel,.042,.075)*(1-retract);
    const swivel=motion?pulse(t,.53,.65,.78)-.68*pulse(t,.69,.8,.94):0;
    column.scale.y=lerp(.34,1,clear)*(1-.7*retract);
    column.position.y=1.31+.46*column.scale.y;
    head.position.y=1.36+.92*column.scale.y;
    head.rotation.order='YXZ';
    head.rotation.x=-.29*(1-clear)+.12*settle;
    head.rotation.y=phase?1.6+(motion?.26*Math.sin(time*5):0):(-.19-s.turn*.65)*clear+.84*swivel;
    mast.rotation.x=.93*(1-antenna);
    mast.scale.y=lerp(.77,1,antenna);
    mast.rotation.z=lerp(.13,-.19,antenna)+.044*roll*Math.sin(angle*2)-.07*settle;
    const power=smoothstep(t,.15,.34);
    const signal=motion?pulse(t,.55,.63,.71)+pulse(t,.74,.81,.91):0;
    lamp.color.lerpColors(dark,warm,power);
    led.color.lerpColors(dark,cool,power);
    beaconLight.color.lerpColors(lamp.color,led.color,phase?1:signal);
    beacon.scale.set(.106,.12,.106).multiplyScalar(1+.34*signal);
    boom.visible=halo.visible=!!phase;
    boom.rotation.y=(1-action)*1.72;
    drill.scale.y=.5+action*.86;drill.position.y=-.41*drill.scale.y;
    probe.position.y=-.82*drill.scale.y;
    halo.scale.setScalar(.68+.98*((phase*3)%1));
  }
  function dispose(){
    echo?.dispose();
    const resources=new Set();
    root.traverse(o=>{
      if(o.isInstancedMesh)resources.add(o);
      if(o.geometry)resources.add(o.geometry);
      if(o.material)resources.add(o.material);
    });
    for(const r of resources)r.dispose();
    root.removeFromParent();root.clear();
  }
  return {root,update,dispose};
}
