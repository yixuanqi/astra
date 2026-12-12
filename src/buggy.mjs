import * as T from 'three';
import {terrainHeight} from './landforms.mjs';

const V=T.Vector3;
const tau=2*Math.PI;
const unit=.01;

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
  const beacon=oval(mast,lamp,0,1.14,0,.106,.12,.106);
  const head=new T.Group();
  head.position.set(.38,1.28,.5);body.add(head);
  post(head,rim,0,.49,0,.095,.92);
  oval(head,enamel,0,1,0,.48,.292,.306);
  oval(head,ink,0,1,-.113,.432,.229,.288);
  // The rear of the optical pod carries a recessed instrument and a gold
  // lens, visible while driving away from the camera.
  oval(head,glass,0,1,.226,.317,.183,.118);
  round(head,gold,0,1,.329,.106,.024);
  oval(head,led,0,1,.348,.077,.077,.021);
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
  const skids=new T.Group();
  frame.add(skids);
  for(const side of [-1,1]){
    oval(body,led,side*.36,1.47,-1.238,.087,.139,.052);
    oval(body,ink,side*.741,.962,1.06,.198,.147,.12);
    oval(body,lamp,side*.74,.964,1.135,.15,.09,.084);
    oval(head,led,side*.183,1,-.371,.079,.083,.055);
    oval(skids,coral,side*1.04,.195,0,.364,.297,1.837);
    oval(skids,enamel,side*1.044,.256,0,.371,.228,1.756);
    oval(skids,gold,side*1.044,.277,1.669,.188,.152,.22);
    bar(bogies,rim,side*.935,.63,0,.172,.158,2.28);
    for(const z of [-1,0,1]){
      const mount=new T.Group();
      mount.position.set(side*1.066,.45,z*1.018);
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

  function update(s,time,motion){
    const water=s.id==='blue',speed=Math.min(1,Math.abs(s.speed)/.23);
    const roll=motion?speed:0,phase=s.progress;
    const action=phase>0?Math.min(1,phase*9):0;
    const rise=terrainHeight(s.id,s.normal);
    body.position.y=rise/unit*.46+roll*(.024*Math.sin(s.wheel*1.5)+.008*Math.sin(s.wheel*4));
    body.rotation.z=-roll*s.turn*.084;
    body.rotation.x=roll*.031*Math.cos(s.wheel)-(motion?s.bump*.14:0);
    skids.visible=water;
    bogies.position.y=water?.146:0;
    for(const {mount,tyre,z} of wheels){
      mount.rotation.y=s.turn*z*.28;
      tyre.rotation.x=-s.wheel;
    }
    head.rotation.y=phase?1.6+.26*Math.sin(time*5):-.19-s.turn*.65;
    mast.rotation.z=-.19+.044*roll*Math.sin(s.wheel*2);
    beacon.material=phase?led:lamp;
    boom.visible=halo.visible=!!phase;
    boom.rotation.y=(1-action)*1.72;
    drill.scale.y=.5+action*.86;drill.position.y=-.41*drill.scale.y;
    probe.position.y=-.82*drill.scale.y;
    halo.scale.setScalar(.68+.98*((phase*3)%1));
  }
  function dispose(){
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
