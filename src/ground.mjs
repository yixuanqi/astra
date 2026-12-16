import {workshop} from './catalog.mjs';
import * as T from 'three';
import {createBay,onRamp} from './bay.mjs';
import {flightConfig,recoveryConfig} from './tuning.mjs';
import {stance} from './rocket.mjs';
import {bayHeading} from './rover.mjs';
import {createBuggy} from './buggy.mjs';
import {createTerrain} from './terrain.mjs';
import {echoBayNormal} from './echo-bay.mjs';
import {canyonHome} from './rock.mjs';
import {reliefHeight,reliefNormal} from './relief.mjs';
import {createUnderwater} from './underwater.mjs';
import {createOutpostModel} from './outpost-model.mjs';
import {diveConfig} from './dive.mjs';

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
  // Compacted powder keeps its colour when the wheels leave the deposit.
  const deposits=new T.InstancedBufferAttribute(new Float32Array(count*2),1).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('deposit',deposits);
  const material=new T.ShaderMaterial({
    uniforms:{sea:{value:false}},transparent:true,depthWrite:false,
    vertexShader:`
      attribute float deposit;
      varying float substrate;
      varying vec2 mark;
      void main(){
        substrate=deposit;
        mark=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying float substrate;
      varying vec2 mark;
      uniform bool sea;
      void main(){
        vec2 uv=abs(mark);
        float strength=sea?.56*pow(max(0.,1.-length(mark)),1.35):
          .52*(1.-smoothstep(.57,1.,max(uv.x,uv.y)));
        vec3 ink=sea?vec3(.4,1.,.92):vec3(.005,.017,.048);
        if(substrate>.5){
          ink=mix(vec3(.92,.54,.09),vec3(.08,.032,.009),smoothstep(.44,.82,uv.x));
          strength*=1.46;
        }else if(substrate<-.5){
          strength*=.18;
        }
        gl_FragColor=vec4(ink,strength);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.InstancedMesh(geo,material,count*2);
  mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const pose=new T.Object3D();
  const stamp=new V(),last=new V(),slopeUp=new V();
  let cursor=0,prev=-1;
  function reset(){
    for(const mark of marks)mark.at=-Infinity;
    cursor=0;prev=-1;mesh.count=0;
  }
  function step(r,body) {
    if(!r || r.dive?.depth>0){reset();return;}
    if(r.phase==='recall' && r.fade===1){reset();return;}
    // Elevated wheels leave no tyre prints beneath the ramp.
    if(onRamp(r) && r.range<.084){prev=-1;return;}
    if(prev<0 || Math.abs(r.distance-prev)>.005){
      const n=stamp.fromArray(r.normal);
      if(prev>=0 && last.distanceTo(n)*body.radius>=.004){
        const mark=marks[cursor++%count];
        mark.normal.copy(n);mark.at=r.tick;
        mark.lift=reliefHeight(r.id,r.normal);
        mark.sea=r.water;
        mark.deposit=workshop.profile(r.id)==='gold'?(r.zone===4?1:r.zone===2?-1:0):0;
        basis(r.groundNormal?slopeUp.fromArray(r.groundNormal):n,r.forward,mark.q);
      }
      last.copy(n);prev=r.distance;
    }
  }
  const sideway=new V(),world=new V(),m=new T.Matrix4();
  function basis(up,heading,q){
    world.fromArray(heading).negate();
    sideway.crossVectors(up,world).normalize();
    world.crossVectors(sideway,up);
    return q.setFromRotationMatrix(m.makeBasis(sideway,up,world));
  }
  function draw(r,body) {
    mesh.count=0;
    mesh.visible=false;
    if(!r)return;
    mesh.position.fromArray(body.position);
    const sea=r.water;
    material.uniforms.sea.value=sea;
    for(const mark of marks){
      const t=(r.tick-mark.at)/(sea?172:1300);
      if(t<0 || t>=1 || mark.sea!==sea)continue;
      const width=1-t*t;
      const lift=mark.lift;
      for(const sign of [-1,1]){
        pose.quaternion.copy(mark.q);
        pose.position.copy(mark.normal).multiplyScalar(body.radius+.000075+lift)
          .addScaledVector(sideway.copy(X).applyQuaternion(mark.q),sign*(.0106+(sea?.038*t:0)));
        if(sea)pose.rotateY(.41*sign);
        pose.scale.set((sea?.012:.0037)*width,1,sea?.015:.0034*width);
        pose.updateMatrix();
        deposits.setX(mesh.count,mark.deposit);
        mesh.setMatrixAt(mesh.count++,pose.matrix);
      }
    }
    if(!mesh.count)return;
    mesh.visible=true;
    deposits.needsUpdate=true;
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

// V1 is a floating spar on water, a fixed wind vane on ice. Its axis is
// always the flow sampled by the instrument, independent of rover heading.
function createSurveyGear(scene){
  const pole=new T.Group();
  const ring=new T.Mesh(new T.RingGeometry(.95,1,80).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({color:0x8ff0ff,transparent:true,depthWrite:false}));
  const shell=new T.MeshStandardMaterial({color:0xf7eecf,roughness:.65});
  const signal=new T.MeshStandardMaterial({color:0xff5826,roughness:.4,metalness:.14,emissive:0x4c1007});
  const rubber=new T.MeshStandardMaterial({color:0x25304b,roughness:.74});
  const lamp=new T.MeshBasicMaterial({color:0x96fff5});
  function part(g,m,y,x=0){
    const node=new T.Mesh(g,m);
    node.position.set(x,y,0);pole.add(node);return node;
  }
  const float=part(new T.CylinderGeometry(.0047,.007,.005,16),signal,.002);
  const skirt=part(new T.TorusGeometry(.0065,.00095,6,16).rotateX(Math.PI/2),rubber,.00085);
  const band=part(new T.CylinderGeometry(.00564,.0061,.00084,16),shell,.00265);
  part(new T.CylinderGeometry(.00064,.00115,.026,7),shell,.013);
  part(new T.CylinderGeometry(.0013,.00154,.005,8),rubber,.0069);
  part(new T.CylinderGeometry(.002,.00145,.0034,7),signal,.0236);
  const light=part(new T.SphereGeometry(.002,8,6),lamp,.026);
  const vane=part(new T.ConeGeometry(.0034,.014,7).rotateZ(-Math.PI/2),signal,.019,.0085);
  const up=new V(),axis=new V(),side=new V(),frame=new T.Matrix4(),source=new V();
  let pulse=null;
  pole.visible=ring.visible=false;
  scene.add(pole,ring);
  function update(r,body,center,normal,motion,show){
    pole.visible=show && !!r?.beacon;
    ring.visible=show && motion && !!r?.echoPing;
    if(pole.visible){
      const {beacon,water,tick}=r;
      up.fromArray(beacon.normal);
      axis.fromArray(beacon.flow).projectOnPlane(up).normalize();
      side.crossVectors(axis,up);
      pole.quaternion.setFromRotationMatrix(frame.makeBasis(axis,up,side));
      const phase=tick*3.4/flightConfig.stepHz;
      const bob=water && motion ? .00075*Math.sin(phase) : 0;
      const lift=reliefHeight(r.id,beacon.normal);
      pole.position.copy(center).addScaledVector(up,body.radius+bob+lift);
      pole.scale.setScalar(smoothstep(body.radius*normal.distanceTo(up),.014,.032));
      vane.visible=!water;float.visible=skirt.visible=band.visible=water;
      light.scale.setScalar(motion?1.12+.26*Math.cos(phase):1);
    }
    if(ring.visible){
      if(pulse!==r.echoPing){
        pulse=r.echoPing;
        source.copy(normal);
        ring.quaternion.setFromUnitVectors(Y,source);
      }
      const age=clamp((r.tick-r.sonar.ping)/flightConfig.stepHz,0,1);
      const radius=.014+age*.10;
      const lift=reliefHeight(r.id,source.toArray());
      ring.position.copy(center).addScaledVector(source,Math.sqrt(body.radius**2-radius**2)+.0001+lift);
      ring.scale.setScalar(radius);
      ring.material.opacity=.62*(1-age)*(1-age);
    }
  }
  function dispose(){
    for(const p of pole.children)p.geometry.dispose();
    for(const res of [shell,signal,rubber,lamp,ring.geometry,ring.material])res.dispose();
  }
  return {update,dispose};
}

export function createGroundStage(bodies,rocket,ship,renderer){
  let prepared=false;
  const planets=bodies.filter(b=>b.kind==='rogue'||b.kind==='ocean'||b.kind==='rock');
  const scene=new T.Scene(),car=createBuggy(),terrain=createTerrain(bodies),tracks=createTracks();
  const gear=createSurveyGear(scene);
  const outposts=createOutpostModel(scene);
  let network;
  function setOutposts(value){network=value;outposts.hide();}
  const sun=new T.DirectionalLight(0xffead2,2.6),rim=new T.DirectionalLight(0x95d9ff,1.62);
  const fill=new T.HemisphereLight(0xfffaff,0x7f94bd,1.6);
  scene.add(terrain.root,tracks.mesh,car.root,sun,rim,fill);
  const bay=createBay(rocket),imprint=landingPrint();
  scene.add(bay.root,imprint);
  const root=rocket.root, normal=new V(),up=new V(),home=new V(),center=new V();
  const right=new V(),back=new V(),dir=new V(),look=new V(),offset=new V(),tmp=new V();
  const landingUp=new V(),wheelUp=new V(),slope=[];
  const base=new Q(),view=new Q(),q=new Q(),m=new T.Matrix4(),h=[],n=[],homeN=[];
  let active=false,shared=false,water;
  // 0..1 aligns the flight overlay, 1..2 settles the depth-tested model.
  let arrivalPhase=0,arrivalAltitude=0,arrivalTime=-Infinity;
  function surfaceFrame(normal,heading,out) {
    back.fromArray(heading).negate();
    right.crossVectors(normal,back).normalize();
    back.crossVectors(right,normal);
    return out.setFromRotationMatrix(m.makeBasis(right,normal,back));
  }
  function reset(){
    arrivalPhase=0;
    arrivalTime=-Infinity;
    hide();
  }
  function hide(){
    tracks.reset();bay.hide();
    outposts.hide();
    water?.hide();
    terrain.root.visible=true;
    if(shared){
      ship.add(root);
      root.position.set(0,0,0);root.scale.setScalar(1);root.quaternion.identity();root.visible=true;
    }
    shared=active=false;
  }
  function keepAboveGround(camera,body,parked){
    tmp.subVectors(camera.position,center);
    const radius=tmp.length();
    const floor=body.radius+reliefHeight(body.id,tmp.normalize().toArray(n))+.009;
    if(radius>=floor)return;
    camera.position.copy(center).addScaledVector(tmp,floor);
    // During the handoff the interpolated attitude is authoritative. A
    // lookAt here can abruptly flip a backwards-facing camera by 180°.
    if(parked){
      tmp.copy(camera.up);
      camera.up.copy(normal);
      camera.lookAt(look);
      camera.up.copy(tmp);
    }
  }
  function update(s,rig,r,tier,motion,photo,show,echoPose){
    const camera=rig.camera;
    let body=null,alt=3.2;
    for(const b of planets) {
      tmp.fromArray(s.position).sub(center.fromArray(b.position));
      const radial=tmp.length()-b.radius;
      // Queue just the shared terrain shaders before the first visible patch.
      // Do not wait for linking, populate sites or move the flight camera.
      if(!prepared && renderer && radial<14){
        renderer.compile(terrain.root,camera,scene);
        prepared=true;
      }
      if(radial>4)continue;
      tmp.normalize();
      const gap=radial-reliefHeight(b.id,tmp.toArray(n));
      if(gap>=alt)continue;
      body=b;alt=gap;
    }
    s.groundWeight=0;
    if(!body){
      arrivalPhase=0;
      arrivalTime=-Infinity;
      if(active)hide();
      return;
    }
    center.fromArray(body.position);
    home.fromArray(s.position).sub(center).normalize();
    home.toArray(homeN);
    const external=!rig.cockpit || photo || r;
    let phase;
    if(s.retreat){
      // Withdraw from the last visible pose over the whole rescue path.
      // Replaying only the .62 u descent window would whip the camera
      // around in the first fraction of a rapid climb.
      const span=Math.max(.01,recoveryConfig.localHeight-arrivalAltitude);
      const progress=clamp(Math.max((alt-arrivalAltitude)/span,s.retreatProgress??0),0,1);
      phase=external?arrivalPhase*(1-progress):0;
    }else{
      // A fast pass has too little time for a landing shot. Ignore outward
      // radial speed on launch but include lateral speed on grazing passes.
      dir.fromArray(s.velocity);
      const speed=dir.addScaledVector(home,-Math.max(0,dir.dot(home))).length();
      const allowance=1-smoothstep(speed,flightConfig.touchdownSpeed,recoveryConfig.hardNormal);
      const approach=2-smoothstep(alt,.62,1.6)-smoothstep(alt,.08,.62);
      phase=external?Math.min(approach,2*allowance):0;
      // At a skim the physics drops the inward velocity and a fraction
      // of lateral speed in one tick. Let the shot catch up on simulation
      // time, including the brief settling period after heavy braking.
      const elapsed=s.time-arrivalTime;
      if(!r && (s.sliding || (s.landed && s.contact?.kind==='skim')) && elapsed>=0){
        phase=Math.min(phase,arrivalPhase+2.4*elapsed);
      }
      arrivalPhase=phase;
      arrivalAltitude=alt;
      arrivalTime=s.time;
    }
    const weight=Math.max(0,phase-1);
    const groundRadius=body.radius+reliefHeight(body.id,homeN);
    const scale=landingScale(groundRadius);
    // A telephoto lens needs an excessively long chase arm. Ease back
    // to the normal flight lens while aligning, then honour surface zoom.
    if(phase>0 && phase<2 && camera.fov<56){
      camera.fov=lerp(camera.fov,56,Math.min(1,phase));
      camera.updateProjectionMatrix();
    }
    const tangent=Math.tan(degToRad(camera.fov*.5));
    const halfHeight=rig.chase.position.length()*scale*Math.tan(degToRad(rig.chase.fov*.5));
    const d=halfHeight/tangent,lift=rig.chase.projectionMatrix.elements[9]*halfHeight;
    if(phase>0 && !weight){
      camera.position.addScaledVector(offset.set(0,lift,d).applyQuaternion(camera.quaternion),phase);
      rig.alignChase(phase,d/scale,lift/scale);
      keepAboveGround(camera,body,false);
    }
    // The offset begins above the detail meshes. Keep the arch and canyon
    // visible at their previous ranges without drawing other terrain early.
    const detail=alt<.7 || ((body.id==='blue'||body.id==='ochre') &&
      home.dot(dir.fromArray(body.id==='ochre'?canyonHome:echoBayNormal))>=.958);
    if(!detail && !weight){
      if(active)hide();
      return;
    }
    active=true;
    root.position.fromArray(s.position);
    normal.copy(home);
    if(r)normal.fromArray(r.normal);
    const submerged=body.id==='blue' && r?.dive?.depth>0;
    terrain.root.visible=detail && !submerged;
    if(!submerged){
      water?.hide();
      if(detail)terrain.update(body,normal.toArray(n),homeN,s.time,tier,alt,motion);
    }
    tracks.draw(r,body);
    gear.update(r,body,center,normal,motion,show && !submerged);
    if(!weight){
      if(shared)hide();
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
    landingUp.fromArray(reliefNormal(body.id,homeN,slope));
    root.scale.setScalar(scale);
    root.visible=show;
    s.groundWeight=weight;
    bayHeading(body.id,homeN,r?.bay??s.forward,h);
    surfaceFrame(landingUp,h,base);
    // Pivot the model at the foot plane, leaving the simulated centre
    // radial. A tilted deck and the extended ramp then share one basis.
    if(weight>0){
      root.position.addScaledVector(landingUp,weight*recoveryConfig.contact)
        .addScaledVector(home,-weight*recoveryConfig.contact);
    }
    q.copy(rig.chase.quaternion).invert().premultiply(camera.quaternion);
    root.quaternion.copy(q).slerp(base,weight);
    const sea=body.kind==='ocean' && groundRadius===body.radius;
    imprint.visible=(!!s.landed || !!s.sliding) && show && !submerged;
    if(imprint.visible){
      imprint.scale.setScalar(scale);
      imprint.position.copy(center).addScaledVector(home,groundRadius+.00018);
      imprint.quaternion.copy(base);
      imprint.material.uniforms.age.value=s.time;
      imprint.material.uniforms.water.value=sea;
      imprint.material.uniforms.opacity.value=1;
    }
    car.root.visible=!!r && show;
    bay.root.position.copy(center).addScaledVector(home,groundRadius);
    bay.root.quaternion.copy(base);
    const ride=bay.update(r,groundRadius,s.landed,show && !submerged);
    if(r) {
      wheelUp.copy(normal);
      if(r.groundNormal)wheelUp.fromArray(r.groundNormal);
      surfaceFrame(wheelUp,r.forward,car.root.quaternion);
      car.root.position.copy(center).addScaledVector(normal,body.radius+(r.elevation??0));
      if(submerged){
        car.root.position.addScaledVector(normal,-r.dive.depth*diveConfig.scale);
        car.root.rotateX(r.dive.pitch);
      }else if(ride) {
        const blend=1-smoothstep(r.range,.052,.09);
        const angle=r.range/groundRadius;
        tmp.set(0,ride.up+groundRadius*(Math.cos(angle)-1),-groundRadius*Math.sin(angle))
          .applyQuaternion(base).add(bay.root.position);
        car.root.position.addScaledVector(landingUp,ride.up).lerp(tmp,blend);
        q.setFromAxisAngle(X,-angle).premultiply(base);
        car.root.quaternion.slerp(q,blend);
        car.root.rotateX(ride.pitch);
      }
      car.update(r,s.time,motion,ride,echoPose);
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
    const yaw=rig.yaw+(submerged?0:lerp(lerp(.36,side,reveal),1.31*close,chase));
    const down=submerged?clamp(.16-rig.pitch-.28*r.dive.pitch,-1.38,1.38):
      clamp(lerp(lerp(.245,.268,reveal),.311,chase)-rig.pitch,.055,1.35);
    const wide=.131+.082*narrow+.025*travel;
    const cameraRange=submerged?.089+.018*narrow:lerp(lerp(.237,wide,reveal),.108+.019*narrow+.044*close,pan);
    const fov=lerp(camera.fov,(53+15*narrow)*Math.max(.66,rig.zoom),weight);
    view.copy(base);
    if(r) {
      // Follow most of the incline while keeping a gravity reference.
      // Locking entirely to the chassis makes steep ramps look level.
      dir.copy(normal).lerp(wheelUp,.64).normalize();
      surfaceFrame(dir,r.forward,q);
      view.slerp(q,chase);
    }
    view.multiply(q.setFromAxisAngle(Y,yaw)).multiply(q.setFromAxisAngle(X,-down));
    camera.quaternion.slerp(view,weight);
    look.copy(root.position).addScaledVector(home,.012);
    if(r) {
      tmp.copy(bay.root.position).addScaledVector(home,lerp(.029,.024,travel))
        .addScaledVector(dir.fromArray(r.bay),lerp(.026,.053-.009*narrow,travel));
      look.lerp(tmp,reveal);
      look.lerp(tmp.copy(car.root.position).addScaledVector(normal,submerged?.01:.022),pan);
      if(!submerged)look.addScaledVector(dir,-.017*close*pan);
    }
    if(weight<1){
      // Interpolate around the hull, never through it on a steep descent.
      look.lerp(root.position,1-weight);
      offset.set(0,lerp(lift,0,weight),lerp(d,cameraRange,weight));
    }else offset.set(0,0,cameraRange);
    camera.position.copy(look).add(offset.applyQuaternion(camera.quaternion));
    // Looking uphill with a low chase camera must not put the eye inside the ridge.
    if(!submerged)keepAboveGround(camera,body,weight===1);
    camera.fov=fov;
    camera.near=lerp(camera.near,.0018,weight);
    camera.updateProjectionMatrix();
    if(!submerged && network?.stations.length){
      outposts.update(network,body,normal,r?car.root.position:root.position,camera,s.time,motion&&!photo);
    }else outposts.hide();
    if(submerged){
      water??=createUnderwater(scene);
      water.update(body,r,car.root,camera,look,normal,s.time,motion,show,tier);
    }
    // A player looking back through the launcher should still see the car.
    // Only cut away the nearby fuselage when it would mask that sight line.
    if(r && !loading && !submerged && r.range<.18){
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
    sun.color.set(submerged?0x8aecff:body.id==='amber'?0xffd59a:body.id==='prism'?0xc7e9ff:body.id==='ochre'?0xffdeb9:0xffead2);
    rim.color.set(submerged?0xa2f8ec:body.id==='amber'?0xffa54a:body.id==='prism'?0xce95ff:body.id==='ochre'?0xffbd89:0x95d9ff);
    if(body.satellite){
      const profile=workshop.profile(body.id);
      sun.color.set(profile==='diamond'?0xeffbff:profile==='gold'?0xfff2d4:profile==='rime'?0xe6faff:profile==='kiln'?0xffd8b4:0xffebc6);
      rim.color.set(profile==='diamond'?0xb68bff:profile==='gold'?0xffbb59:profile==='rime'?0x64dbff:profile==='kiln'?0xff814f:0xe9b781);
    }else if(body.system==='gloam'){
      sun.color.set(body.id==='brine'?0xd7fff5:body.id==='dune'?0xffd3ab:0xffc8a9);
      rim.color.set(body.id==='brine'?0x69f5d9:body.id==='dune'?0xff854c:0xff4739);
    }
  }
  function dispose(){
    reset();bay.dispose();car.dispose();tracks.dispose();terrain.dispose();gear.dispose();water?.dispose();
    outposts.dispose();
    for(const r of [imprint.geometry,imprint.material,sun,rim,fill])r.dispose();
    scene.clear();
  }
  return {update,reset,dispose,setOutposts,scene,contextRestored(){prepared=false;},step(r){tracks.step(r,planets.find(b=>b.id===r?.id));},
    get active(){return active;},get shared(){return shared;},get submerged(){return water?.active??false;}};
}
