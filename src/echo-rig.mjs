import * as T from 'three';

const {lerp,smoothstep}=T.MathUtils;
const ink=0x132744,rim=0x53637b,ceramic=0xfff4dc,amber=0xffad2e,coral=0xf34a3c;

// Bake the small fittings into their rigid parent, merging by vertex colour.
// The two wings share these buffers, including the unlit receiver windows.
function section(build){
  const position=[],normal=[],color=[],index=[],tint=new T.Color();
  function add(shape,paint,x,y,z){
    const base=position.length/3;
    shape.translate(x,y,z);
    const {position:p,normal:n}=shape.attributes;
    position.push(...p.array);normal.push(...n.array);
    tint.set(paint);
    for(let i=0;i<p.count;i++)color.push(tint.r,tint.g,tint.b);
    for(const i of shape.index.array)index.push(i+base);
    shape.dispose();
  }
  const block=(paint,x,y,z,w,h,d)=>add(new T.BoxGeometry(w,h,d),paint,x,y,z);
  const pin=(paint,x,y,z,r,h)=>add(new T.CylinderGeometry(r,r,h,12).rotateX(Math.PI/2),paint,x,y,z);
  const shell=(paint,y,z,top,base,h)=>add(new T.CylinderGeometry(top,base,h,8)
    .rotateY(Math.PI/8).scale(1,1,.54),paint,0,y,z);
  build(block,pin,shell);
  const geo=new T.BufferGeometry();
  for(const [name,array] of Object.entries({position,normal,color})){
    geo.setAttribute(name,new T.Float32BufferAttribute(array,3));
  }
  geo.setIndex(index);
  return geo;
}

// Buggy body coordinates. +Z is aft. The shoulder turns about its axle
// before the telescopic rail feeds the receiver out past the wheel track.
export function createEchoRig(){
  const root=new T.Group();
  root.name='echo-rig';root.visible=false;
  const paint=new T.MeshStandardMaterial({vertexColors:true,metalness:.21,roughness:.39});
  const idle=new T.Color(0x327189),listening=new T.Color(0x11e6ec),peak=new T.Color(0xd9ffff);
  const signal=new T.MeshBasicMaterial();
  const x=.90,y=1.47,z=1.19;
  const supports=section((block,pin)=>{
    for(const side of [-1,1]){
      block(ink,side*.66,1.36,1.11,.56,.155,.28);
      block(ceramic,side*.66,1.43,1.11,.56,.086,.292);
      block(amber,side*.624,1.373,1.26,.213,.068,.027);
      pin(ink,side*x,y,1.087,.177,.226);
      pin(amber,side*x,y,1.19,.162,.074);
    }
  });
  const rails=section((block,pin)=>{
    block(ink,0,.356,-.018,.238,.568,.126);
    for(const side of [-1,1]){
      block(amber,side*.098,.384,.033,.045,.493,.058);
      block(rim,side*.046,.362,.043,.042,.51,.041);
    }
    block(ceramic,0,.606,.012,.259,.058,.127);
    pin(ink,0,0,.085,.149,.135);
    pin(ceramic,0,0,.164,.125,.053);
    pin(amber,0,0,.199,.084,.029);
    block(ink,0,0,.214,.101,.031,.009);
  });
  const receiver=section((block,pin,shell)=>{
    block(rim,0,.126,.089,.138,.291,.068);
    shell(ink,.183,.13,.184,.113,.123);
    shell(amber,.251,.13,.198,.184,.055);
    shell(amber,.44,.13,.211,.198,.324);
    shell(ceramic,.627,.13,.207,.211,.05);
    shell(coral,.673,.13,.172,.207,.042);
    shell(ink,.706,.13,.117,.172,.026);
    block(ink,0,.431,.229,.263,.356,.048);
    for(const side of [-1,1])pin(rim,side*.122,.627,.21,.022,.027);
  });
  const windows=section(block=>{
    for(const offset of [-1,0,1])block(0xffffff,0,.431+.11*offset,.254,.205,.068,.033);
    block(0xffffff,0,.725,.13,.169,.023,.075);
  });
  root.add(new T.Mesh(supports,paint));
  const arms=[];
  for(const side of [-1,1]){
    const hinge=new T.Mesh(rails,paint),array=new T.Mesh(receiver,paint);
    hinge.position.set(side*x,y,z);
    // Leave headroom at the ramp crest, when the rear axle is still
    // on the platform and the nose has already pitched down.
    array.scale.y=.94;
    array.name=side<0?'echo-port':'echo-starboard';
    array.add(new T.Mesh(windows,signal));
    hinge.add(array);root.add(hinge);
    arms.push({side,hinge,array});
  }

  // Pure projection of this sample. Never advance a second animation clock
  // during photo mode, paused frames, camera changes or a reversed stroke.
  function update(pose){
    root.visible=!!pose?.installed;
    if(!root.visible)return;
    const angle=lerp(.236,1.375,smoothstep(pose.open,0,.72));
    const extension=.600*smoothstep(pose.open,.27,1);
    for(const {side,hinge,array} of arms){
      hinge.rotation.z=-side*angle;
      array.position.y=extension;
    }
    if(pose.active)signal.color.lerpColors(listening,peak,pose.motion?pose.pulse:0);
    else signal.color.copy(idle);
  }
  function dispose(){
    if(!root.children.length)return;
    root.removeFromParent();root.clear();
    for(const resource of [supports,rails,receiver,windows,paint,signal])resource.dispose();
  }
  return {root,update,dispose};
}
