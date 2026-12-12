import * as T from 'three';
import {roverConfig as cfg} from './rover.mjs';

// Dimensions here are thousandths of a flight unit, measured in the
// launcher's tangent frame. The ramp runs down the -Z axis.
const {smoothstep:ease,lerp,clamp}=T.MathUtils;
const sill=19, toe=73, floor=24, run=toe-sill;
const tyre=cfg.wheelRadius*1000, axle=10.18;
const levels=[-1,0,1];
export const onRamp=s=>s?.phase==='deploy'||s?.phase==='dock';

export function mechanism(t,out={}) {
  // The ramp only passes the threshold with the door clear. The inboard
  // panel pivots first, then the outer sections slide to the ground.
  out.open=ease(t,.048,.207)*(1-ease(t,.833,.979));
  out.slide=ease(t,.168,.256)*(1-ease(t,.755,.866));
  out.pitch=ease(t,.194,.28)*(1-ease(t,.74,.82));
  out.power=ease(t,0,.061)*(1-ease(t,.948,1));
  return out;
}

// Centre height of a circular tyre, using the upper envelope of the
// platform edge, inclined deck and sphere. At the crest it rolls on a
// circular fillet, then loads the front, middle and rear axles in turn.
function wheelHeight(x,R,slope,secant) {
  if(x<=sill)return floor+tyre;
  const dx=x-sill;
  if(dx<tyre*slope/secant) return floor+Math.sqrt(tyre**2-dx**2);
  return Math.max(floor-dx*slope+tyre*secant,Math.sqrt((R+tyre)**2-x*x)-R);
}

export function solveRide(s,radius,out={axles:[]}) {
  const R=radius*1000, theta=s.range/radius, x=R*Math.sin(theta);
  const drop=floor+R-Math.sqrt(R*R-toe*toe);
  const slope=drop/run, secant=Math.hypot(1,slope);
  // Solve in the ship tangent plane for pitch, then convert each residual
  // to a local spring displacement. Keep the chassis rigid across knuckles.
  let pitch=0, front, rear;
  for(let i=0;i<5;i++){
    const at=x-tyre*Math.sin(pitch), span=axle*Math.cos(pitch);
    front=wheelHeight(at+span,R,slope,secant);
    rear=wheelHeight(at-span,R,slope,secant);
    pitch=Math.asin((front-rear)/(2*axle));
  }
  const centre=wheelHeight(x-tyre*Math.sin(pitch),R,slope,secant);
  const height=(front+rear+centre)/3-tyre*Math.cos(pitch);
  const air=1-ease(x,toe+axle,toe+axle+4);
  out.up=(height+R*(1-Math.cos(theta)))*.001*air;
  out.pitch=(pitch+theta)*air;
  for(const i of levels) {
    // The springs are chassis-local. Iterating the contact point accounts
    // for the small horizontal travel of a spring on an inclined chassis.
    const sn=Math.sin(pitch),cs=Math.cos(pitch);
    let length=tyre;
    for(let j=0;j<5;j++) {
      const y=wheelHeight(x-length*sn-i*axle*cs,R,slope,secant);
      length=(y-height+i*axle*sn)/cs;
    }
    out.axles[1+i]=(length-tyre)*.001*air;
  }
  out.bay=1-ease(x,34,49);
  out.wheel=s.wheel-clamp(toe-x,0,run)*(secant-1)/tyre;
  return out;
}

export function createBay(rocket) {
  const root=new T.Group(),door=new T.Group(),bridge=new T.Group(),cabin=new T.Group();
  root.name='cargo-bay';door.name='cargo-door';bridge.name='ramp';
  root.scale.setScalar(.001);
  root.add(door,bridge,cabin);
  door.position.set(0,48.8,-19);
  bridge.position.set(0,floor,-sill);
  const paint=(color,metalness=.24)=>new T.MeshStandardMaterial({color,metalness,roughness:.38});
  const cream=paint(0xffefd9),red=paint(0xe84842),brass=paint(0xfbbd56,.55);
  const slate=paint(0x27374c),grip=paint(0x162639),steel=paint(0x58697f,.51);
  const lamps=new T.MeshBasicMaterial({color:0xffedaf});
  const light=new T.MeshBasicMaterial({color:0x80f6fa});
  const cube=new T.BoxGeometry(),rod=new T.CylinderGeometry(1,1,1,18);
  function block(parent,mat,x,y,z,w,h,d,g=cube) {
    const o=new T.Mesh(g,mat);
    o.position.set(x,y,z);o.scale.set(w,h,d);parent.add(o);return o;
  }
  function spindle(parent,mat,x,y,z,length,radius) {
    block(parent,mat,x,y,z,radius,length,radius,rod).rotation.z=Math.PI/2;
  }
  function panel(parent,mat,w,h,r,y,z) {
    const rect=new T.Shape(),x=w/2,v=h/2;
    rect.moveTo(-x+r,-v);
    rect.lineTo(x-r,-v);rect.quadraticCurveTo(x,-v,x,-v+r);
    rect.lineTo(x,v-r);rect.quadraticCurveTo(x,v,x-r,v);
    rect.lineTo(-x+r,v);rect.quadraticCurveTo(-x,v,-x,v-r);
    rect.lineTo(-x,-v+r);rect.quadraticCurveTo(-x,-v,-x+r,-v);
    const mesh=new T.ExtrudeGeometry(rect,{depth:.65,bevelThickness:.3,bevelSize:.36,bevelSegments:3});
    return block(parent,mat,0,y,z,1,1,1,mesh);
  }
  // Pressure door and insulated underside. The original red fin lifts
  // with this hatch. The bay is open geometry, not a painted dark patch.
  panel(door,brass,31.6,26.7,3.6,-13.35,-1.2);
  panel(door,cream,30.3,25.4,3,-13.35,-1.96);
  panel(door,slate,27.3,23.8,2,-13.2,-.49);
  for(const side of [-1,1]) {
    block(door,light,side*10.8,-13,.45,1,14,.24);
    block(door,red,side*11.7,-18,-2.37,1.6,6,.33);
    spindle(root,brass,side*10,48.8,-19,6,1.4);
    block(cabin,cream,side*14.95,35.5,-12.7,2.6,26,12.3);
    block(cabin,brass,side*16.32,35.4,-16.92,.19,25,1.2);
    for(const y of [29,31.5,34])block(cabin,slate,side*16.3,y,-13,.2,.9,4);
    spindle(cabin,brass,side*16.4,42.2,-13.5,.46,2.75);
    spindle(cabin,slate,side*16.7,42.2,-13.5,.31,2.15);
    spindle(cabin,light,side*16.92,42.2,-13.5,.16,1.18);
    block(cabin,slate,side*13.52,36,-9,.5,24,19.9);
    block(cabin,brass,side*14.85,35.7,-18.92,1.55,24,.55);
    block(cabin,lamps,side*14.85,39,-19.26,1.02,9,.23);
  }
  spindle(root,slate,0,48.8,-19,13,1.16);
  // A pair of sleeved gas springs support the canopy. Each follows its
  // own two pin centres, even while reversing the stroke midway.
  const struts=[];
  for(const side of [-1,1]) {
    const shoe=new T.Group();
    root.add(shoe);
    shoe.position.set(side*14.67,31,-19.9);
    spindle(shoe,slate,0,0,0,2.1,1.29);
    block(shoe,red,0,2.85,0,.99,5.7,.99,rod);
    const piston=block(shoe,brass,0,0,0,.64,1,.64,rod);
    spindle(shoe,brass,0,5.7,0,2.32,1);
    spindle(door,brass,side*14.67,-11.3,0,2.21,1.19);
    struts.push({shoe,piston});
  }
  block(cabin,slate,0,22.93,-3.8,29,2.14,30.4);
  block(cabin,cream,0,48.6,-12.8,26,1.7,12.4);
  block(cabin,lamps,0,47.67,-14,17,.33,1.1);
  block(cabin,brass,0,23,-19,30,1.33,.7);
  // Three nesting leaves. Small height offsets keep the seams clean at
  // all angles. The rails run outside the tyre contact patches.
  const leaves=[];
  for(let i=0;i<3;i++){
    const leaf=new T.Group();
    leaf.name='ramp-leaf-'+i;
    bridge.add(leaf);leaves.push(leaf);
    const half=13.6+i*.35;
    block(leaf,steel,0,-.66,0,half*2,1.18,20.2);
    block(leaf,slate,0,-.025,0,half*2-1,.12,19.5);
    for(const side of [-1,1]) {
      block(leaf,grip,side*10.5,.063,0,4.5,.072,18.8);
      block(leaf,brass,side*half,-.15,0,.95,1.6,20.1);
      block(leaf,light,side*half*1.006,.68,0,.63,.1,13);
      block(leaf,lamps,side*half,-.07,-8.7,1.08,1.33,1.34);
      for(let j=-1;j<=1;j++)block(leaf,steel,side*2.24,.13,j*5,4.9,.18,.79).rotation.y=-side*.41;
    }
  }
  spindle(leaves[2],brass,0,-.85,-9.64,29.3,.82);
  const footprint=new T.Mesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),
    new T.ShaderMaterial({
      vertexShader:`varying vec2 point;
        void main(){ point=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader:`varying vec2 point;
        void main(){gl_FragColor=vec4(.003,.01,.025,.4*(1.-smoothstep(.48,1.,max(abs(point.x),abs(point.y)))));}`,
      transparent:true,depthWrite:false
    }));
  root.add(footprint);
  // A soft contact patch first appears at the wheel touching down. Two
  // fine expanding rings at the floats make the change to water readable.
  const contact=new T.Mesh(new T.PlaneGeometry(86,86).rotateX(-Math.PI/2),
    new T.ShaderMaterial({
      uniforms:{wet:{value:false},travel:{value:0},age:{value:0}},
      vertexShader:`varying vec2 point;
        void main(){point=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`
        varying vec2 point;
        uniform bool wet;
        uniform float travel,age;
        void main(){
          vec2 p=vec2(abs(point.x)-10.7,point.y);
          float y=p.y+travel-83.;
          float shade=(1.-smoothstep(2.,8.,abs(p.x)))*
            (1.-smoothstep(9.,19.,abs(y)))*smoothstep(59.,72.,travel)*(1.-smoothstep(83.,89.,travel));
          float wake=0.;
          if(wet){
            float d=length(p*vec2(1.,.74));
            for(int i=0;i<2;i++){
              float u=age-.24*float(i);
              float width=abs(d-3.-22.*u);
              wake+=(1.-smoothstep(.22,1.4,width))*smoothstep(0.,.16,u)*(1.-smoothstep(.4,1.,u));
            }
          }
          gl_FragColor=vec4(mix(vec3(.002,.009,.03),vec3(.47,.99,1.),wake),.48*shade+.67*wake);
          #include <colorspace_fragment>
        }`,transparent:true,depthWrite:false
    }));
  root.add(contact);
  contact.position.set(0,.12,-83);
  const state={}, ride={axles:[]};
  function set(t,radius){
    const {open,slide,pitch,power}=mechanism(t,state);
    const R=radius*1000, drop=floor+R-Math.sqrt(R*R-toe*toe);
    const length=Math.hypot(run,drop);
    door.rotation.x=open*1.845;
    rocket.hatch(door.rotation.x);
    const dy=17.8-11.3*Math.cos(door.rotation.x), dz=.9-11.3*Math.sin(door.rotation.x);
    const extension=Math.hypot(dy,dz);
    for(const {shoe,piston} of struts) {
      shoe.rotation.x=Math.atan2(dz,dy);
      piston.scale.y=extension;
      piston.position.y=extension/2;
    }
    bridge.visible=footprint.visible=slide>0;
    bridge.rotation.x=-pitch*Math.atan2(drop,run);
    for(let i=0;i<3;i++){
      const end=lerp(0,20+(length-20)*i/2,slide);
      leaves[i].position.set(0,-i*.05,10.1-end);
    }
    footprint.scale.set(39,1,run*slide+6);
    footprint.position.set(1,.21,-sill-.5*run*slide);
    lamps.color.setRGB(.24+.76*power,.12+.73*power,.032+.37*power);
    light.color.setRGB(.04+.34*power,.15+.78*power,.22+.78*power);
  }
  function hide(){
    root.visible=false;
    rocket.hatch(0);
  }
  function update(s,radius,landed,show) {
    if(!landed || !show){hide();return;}
    root.visible=true;
    const loading=onRamp(s);
    set(loading?s.transfer:0,radius);
    contact.visible=loading && s.range>.059;
    if(contact.visible){
      const u=contact.material.uniforms;
      u.wet.value=s.water;
      u.travel.value=1000*s.range;
      u.age.value=s.phase==='deploy'?(s.transfer-.586)*3.28:(.743-s.transfer)*5.37;
    }
    if(loading)return solveRide(s,radius,ride);
  }
  function dispose(){
    hide();
    const owned=new Set();
    root.traverse(o=>{if(o.geometry)owned.add(o.geometry);if(o.material)owned.add(o.material);});
    for(const obj of owned)obj.dispose();
    root.removeFromParent();root.clear();
  }
  return {root,update,hide,dispose};
}
