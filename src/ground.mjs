import * as T from 'three';
import {createBay,onRamp} from './bay.mjs';
import {recoveryConfig} from './tuning.mjs';
import {stance} from './rocket.mjs';
import {surfaceHeading} from './rover.mjs';
import {createBuggy} from './buggy.mjs';
import {createTerrain} from './terrain.mjs';

const V=T.Vector3, Q=T.Quaternion;
const {lerp,smoothstep,clamp,degToRad}=T.MathUtils;
const X=new V(1,0,0), Y=new V(0,1,0);
// Solve for the model scale where the underside centre of each foot is
// on the sphere. The flight centre stays exactly at the support height.
export function landingScale(radius) {
  const h=recoveryConfig.contact;
  const a=stance.sole**2+stance.radius**2, b=(radius+h)*stance.sole;
  const c=h*(2*radius+h);
  return c/(b+Math.sqrt(b*b-a*c));
}

// Short-lived, body-fixed pairs of tread marks or diverging wave crests.
// A fixed ring of records prevents a long traverse growing the scene.
function createTracks() {
  const count=108, marks=Array.from({length:count},()=>({normal:new V(),q:new Q(),at:-Infinity}));
  const geo=new T.PlaneGeometry(1,1);
  geo.rotateX(-Math.PI/2);
  const material=new T.ShaderMaterial({
    uniforms:{sea:{value:false}},transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 mark;
      void main(){
        mark=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 mark;
      uniform bool sea;
      void main(){
        vec2 uv=abs(mark);
        float strength=sea?.56*pow(max(0.,1.-length(mark)),1.35):
          .52*(1.-smoothstep(.57,1.,max(uv.x,uv.y)));
        gl_FragColor=vec4(sea?vec3(.4,1.,.92):vec3(.005,.017,.048),strength);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.InstancedMesh(geo,material,count*2);
  mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const pose=new T.Object3D();
  const stamp=new V(),last=new V();
  let cursor=0,prev=-1;
  function reset(){
    for(const mark of marks)mark.at=-Infinity;
    cursor=0;prev=-1;mesh.count=0;
  }
  function step(r,body) {
    if(!r){reset();return;}
    if(r.phase==='recall' && r.fade===1){reset();return;}
    // Elevated wheels leave no tyre prints beneath the ramp.
    if(onRamp(r) && r.range<.084){prev=-1;return;}
    if(prev<0 || Math.abs(r.distance-prev)>.005){
      const n=stamp.fromArray(r.normal);
      if(prev>=0 && last.distanceTo(n)*body.radius>=.004){
        const mark=marks[cursor++%count];
        mark.normal.copy(n);mark.at=r.tick;
        basis(n,r.forward,mark.q);
      }
      last.copy(n);prev=r.distance;
    }
  }
  const sideway=new V(),world=new V(),m=new T.Matrix4();
  function basis(up,heading,q){
    world.fromArray(heading).negate();
    sideway.crossVectors(up,world).normalize();
    return q.setFromRotationMatrix(m.makeBasis(sideway,up,world));
  }
  function draw(r,body) {
    mesh.count=0;
    if(!r)return;
    mesh.position.fromArray(body.position);
    const sea=r.id==='blue';
    material.uniforms.sea.value=sea;
    for(const mark of marks){
      const t=(r.tick-mark.at)/(sea?172:1300);
      if(t<0 || t>=1)continue;
      const width=1-t*t;
      for(const sign of [-1,1]){
        pose.quaternion.copy(mark.q);
        pose.position.copy(mark.normal).multiplyScalar(body.radius+.000075)
          .addScaledVector(sideway.copy(X).applyQuaternion(mark.q),sign*(.0106+(sea?.038*t:0)));
        if(sea)pose.rotateY(.41*sign);
        pose.scale.set((sea?.012:.0037)*width,1,sea?.015:.0034*width);
        pose.updateMatrix();
        mesh.setMatrixAt(mesh.count++,pose.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate=true;
  }
  return {mesh,reset,step,draw,dispose(){mesh.dispose();geo.dispose();material.dispose();}};
}

function landingPrint(){
  const material=new T.ShaderMaterial({
    uniforms:{water:{value:false},age:{value:0},opacity:{value:0}},
    transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 site;
      void main(){
        site=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 site;
      uniform bool water;
      uniform float age,opacity;
      float shadow(vec2 p,vec2 a,vec2 b,float w){
        vec2 d=b-a;
        float t=clamp(dot(p-a,d)/dot(d,d),0.,1.);
        return 1.-smoothstep(w*.36,w,length(p-a-d*t));
      }
      void main(){
        vec2 p=site;
        float hull=shadow(p,vec2(.14,-.08),vec2(.58,-.45),.84);
        float legs=0.,foam=0.;
        for(int i=0;i<3;i++){
          vec2 pad=i==1?vec2(0.,1.19):vec2(i==0?-1.08:1.08,-.5);
          legs+=shadow(p,pad,pad*.32+vec2(.38,-.24),.12);
          if(water){
            float r=length(p-pad);
            float wave=fract((r-age*.43)*2.1);
            foam+=exp(-30.*abs(wave-.5))*(1.-smoothstep(.12,.68,r));
          }
        }
        gl_FragColor=vec4(mix(vec3(.002,.011,.029),vec3(.45,.91,1.),foam),
          opacity*clamp(.66*hull+.5*legs+.83*foam,0.,.78));
        #include <colorspace_fragment>
      }`
  });
  return new T.Mesh(new T.PlaneGeometry(4,4).rotateX(-Math.PI/2),material);
}

export function createGroundStage(bodies,rocket,ship){
  const planets=bodies.filter(b=>b.kind==='rogue'||b.kind==='ocean');
  const scene=new T.Scene(),car=createBuggy(),terrain=createTerrain(),tracks=createTracks();
  const sun=new T.DirectionalLight(0xffead2,2.6),rim=new T.DirectionalLight(0x95d9ff,1.62);
  const fill=new T.HemisphereLight(0xfffaff,0x7f94bd,1.6);
  scene.add(terrain.root,tracks.mesh,car.root,sun,rim,fill);
  const bay=createBay(rocket),imprint=landingPrint();
  scene.add(bay.root,imprint);
  const root=rocket.root, normal=new V(),up=new V(),home=new V(),center=new V();
  const right=new V(),back=new V(),dir=new V(),look=new V(),offset=new V(),tmp=new V();
  const base=new Q(),view=new Q(),q=new Q(),m=new T.Matrix4(),h=[],n=[],homeN=[];
  let active=false,shared=false;
  function surfaceFrame(normal,heading,out) {
    back.fromArray(heading).negate();
    right.crossVectors(normal,back).normalize();
    return out.setFromRotationMatrix(m.makeBasis(right,normal,back));
  }
  function reset(){
    tracks.reset();bay.hide();
    if(shared){
      ship.add(root);
      root.position.set(0,0,0);root.scale.setScalar(1);root.quaternion.identity();root.visible=true;
    }
    shared=active=false;
  }
  function update(s,rig,r,tier,motion,photo,show){
    const camera=rig.camera;
    let body=null,alt=.7;
    for(const b of planets) {
      const gap=tmp.fromArray(s.position).distanceTo(center.fromArray(b.position))-b.radius;
      if(gap<alt){body=b;alt=gap;}
    }
    s.groundWeight=0;
    if(!body){
      if(active)reset();
      return;
    }
    active=true;
    center.fromArray(body.position);
    root.position.fromArray(s.position);
    home.subVectors(root.position,center).normalize();
    normal.copy(home);
    if(r)normal.fromArray(r.normal);
    terrain.update(body,normal.toArray(n),home.toArray(homeN),s.time,tier,alt);
    tracks.draw(r,body);
    const weight=1-smoothstep(alt,.08,.62);
    const external=!rig.cockpit || photo || r;
    if(!weight || !external){
      if(shared)reset();
      active=true;
      root.position.set(0,0,0);
      car.root.visible=imprint.visible=false;
      bay.hide();
      return;
    }
    // At the upper boundary the world pose matches the flight overlay's
    // projected size and screen offset. At contact it matches the support
    // triangle exactly. Both cases depth-test against the actual planet.
    if(!shared){scene.add(root);shared=true;}
    const scale=landingScale(body.radius);
    root.scale.setScalar(scale);
    root.visible=show;
    s.groundWeight=weight;
    surfaceHeading(homeN,r?.bay??s.forward,h);
    surfaceFrame(home,h,base);
    q.copy(rig.chase.quaternion).invert().premultiply(camera.quaternion);
    root.quaternion.copy(q).slerp(base,weight);
    const tangent=Math.tan(degToRad(camera.fov*.5));
    const d=rig.chase.position.length()*scale*Math.tan(degToRad(19.5))/tangent;
    const shift=-rig.chase.projectionMatrix.elements[9];
    const sea=body.kind==='ocean';
    imprint.visible=(!!s.landed || !!s.sliding) && show;
    if(imprint.visible){
      imprint.scale.setScalar(scale);
      imprint.position.copy(center).addScaledVector(home,body.radius+.00018);
      imprint.quaternion.copy(base);
      imprint.material.uniforms.age.value=s.time;
      imprint.material.uniforms.water.value=sea;
      imprint.material.uniforms.opacity.value=1;
    }
    car.root.visible=!!r && show;
    bay.root.position.copy(center).addScaledVector(home,body.radius);
    bay.root.quaternion.copy(base);
    const ride=bay.update(r,body.radius,s.landed,show);
    if(r) {
      surfaceFrame(normal,r.forward,car.root.quaternion);
      car.root.position.copy(center).addScaledVector(normal,body.radius);
      if(ride) {
        car.root.position.addScaledVector(home,ride.up);
        car.root.rotateX(ride.pitch);
      }
      car.update(r,s.time,motion,ride);
    }
    // One reversible tracking shot. Start at the parked view, see into
    // the aft hatch, truck alongside the axles, end at the driving view.
    // User look/zoom remain live, even with the simulation frozen.
    const loading=onRamp(r), t=loading?r.transfer:r?1:0;
    const reveal=smoothstep(t,0,.342), chase=smoothstep(t,.733,1);
    const narrow=smoothstep(1/camera.aspect,.92,2.05);
    const pan=lerp(chase,smoothstep(t,.847,1),narrow);
    const travel=loading?r.deployment:0;
    const close=r?1-smoothstep(r.range,.102,.20):0;
    const side=motion?lerp(2.29,1.954,travel):1.64;
    const yaw=rig.yaw+lerp(lerp(.36,side,reveal),1.31*close,chase);
    const down=clamp(lerp(lerp(.245,.268,reveal),.311,chase)-rig.pitch,.055,1.35);
    const wide=.131+.082*narrow+.025*travel;
    const cameraRange=lerp(lerp(.237,wide,reveal),.108+.019*narrow+.044*close,pan);
    const fov=lerp(camera.fov,(53+15*narrow)*Math.max(.66,rig.zoom),weight);
    view.copy(base);
    if(r) {
      surfaceFrame(normal,r.forward,q);
      view.slerp(q,chase);
    }
    view.multiply(q.setFromAxisAngle(Y,yaw)).multiply(q.setFromAxisAngle(X,-down));
    camera.quaternion.slerp(view,weight);
    look.copy(root.position).addScaledVector(home,.012);
    if(r) {
      tmp.copy(bay.root.position).addScaledVector(home,lerp(.029,.024,travel))
        .addScaledVector(dir.fromArray(r.bay),lerp(.026,.053-.009*narrow,travel));
      look.lerp(tmp,reveal);
      look.lerp(tmp.copy(car.root.position).addScaledVector(normal,.022),pan);
      look.addScaledVector(dir,-.017*close*pan);
    }
    if(weight<1){
      // Interpolate around the hull, never through it on a steep descent.
      look.lerp(root.position,1-weight);
      offset.set(0,lerp(-shift*tangent*d,0,weight),lerp(d,cameraRange,weight));
    }else offset.set(0,0,cameraRange);
    camera.position.copy(look).add(offset.applyQuaternion(camera.quaternion));
    camera.fov=fov;
    camera.near=lerp(camera.near,.0018,weight);
    camera.updateProjectionMatrix();
    // A player looking back through the launcher should still see the car.
    // Only cut away the nearby fuselage when it would mask that sight line.
    if(r && !loading && r.range<.18){
      dir.subVectors(camera.position,car.root.position);
      tmp.subVectors(root.position,car.root.position);
      const t=clamp(tmp.dot(dir)/dir.lengthSq(),0,1);
      if(tmp.addScaledVector(dir,-t).length()<.041 && t>.05)root.visible=imprint.visible=bay.root.visible=false;
    }
    up.copy(normal);
    right.copy(X).applyQuaternion(camera.quaternion);
    sun.position.copy(up).multiplyScalar(1.9).addScaledVector(right,-.85)
      .addScaledVector(tmp.subVectors(camera.position,look).normalize(),.98);
    rim.position.copy(up).addScaledVector(right,1.4).addScaledVector(tmp,-1.2);
    fill.position.copy(up);
    fill.intensity=sea?1.49:1.82;
  }
  function dispose(){
    reset();bay.dispose();car.dispose();tracks.dispose();terrain.dispose();
    for(const r of [imprint.geometry,imprint.material,sun,rim,fill])r.dispose();
    scene.clear();
  }
  return {update,reset,dispose,scene,step(r){tracks.step(r,planets.find(b=>b.id===r?.id));},
    get active(){return active;},get shared(){return shared;}};
}
