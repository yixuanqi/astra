import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {bodies} from '../src/catalog.mjs';
import {createRover} from '../src/rover.mjs';
import {createRocket} from '../src/rocket.mjs';
import {createGroundStage} from '../src/ground.mjs';
import {createRig} from '../src/camera.mjs';
import {contactRadius,elevationAt} from '../src/recovery.mjs';
import {createTracking} from '../src/orbit.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';

test('the world camera and the projected nozzle travel continuously from cruise to touchdown',t=>{
  const rig=createRig(bodies),rocket=createRocket(),ship=new T.Scene();
  ship.add(rocket.root);
  const stage=createGroundStage(bodies,rocket,ship);
  const nozzle=rocket.root.getObjectByName('nozzle-anchor');
  try {
    for(const [id,hz] of [['blue',30],['drift',60],['ochre',120]]){
      const body=bodies.find(b=>b.id===id),center=new T.Vector3(...body.position);
      const sim=createFlightSession({...flightConfig,bodies}),track=createTracking(bodies);
      const cmd={mode:'guided',maneuver:{kind:'land',id,height:4,direction:1},burn:true};
      rig.resize(1366,768);rig.center();
      let prior,landed,handovers=0,peak=0,turn=0,nozzleStep=0;
      for(let i=0;i<100*hz;i++){
        sim.advance(1/hz,(_,s)=>track(s,cmd));
        const s=sim.snapshot(),pos=new T.Vector3(...s.position);
        const gap=pos.distanceTo(center)-body.radius-elevationAt(body,s.position);
        if(gap>=2)continue;
        assert.equal(s.recoveries,0);
        s.gear=T.MathUtils.clamp((1.6-gap)/1.35,0,1);
        s.time=s.tick/flightConfig.stepHz;
        rig.update(s,1/hz,true,false);
        stage.update(s,rig,null,'low',true,false,true);
        if(!stage.shared)rocket.root.position.y=.034*(1-s.gear)*Math.sin(s.time*1.9);
        rocket.update(s.time,s);
        const view=stage.shared?rig.camera:rig.chase;
        view.updateMatrixWorld();
        const anchor=nozzle.getWorldPosition(new T.Vector3()).project(view);
        const offset=rig.camera.position.clone().sub(pos),q=rig.camera.quaternion.clone();
        if(prior){
          peak=Math.max(peak,offset.distanceTo(prior.offset));
          turn=Math.max(turn,q.angleTo(prior.q));
          if(prior.shared!==stage.shared){
            handovers++;
            nozzleStep=Math.hypot(anchor.x-prior.anchor.x,anchor.y-prior.anchor.y);
          }
        }
        prior={offset,q,anchor,shared:stage.shared};
        if(s.landed){landed=s.landed;break;}
      }
      t.diagnostic(id+' '+hz+' Hz: offset='+peak+' u, turn='+turn+' rad, nozzle='+nozzleStep+' NDC');
      assert.equal(landed,id);
      assert.equal(handovers,1);
      assert.ok(peak<1/hz,'world camera jumped relative to the ship');
      assert.ok(turn<2/hz,'camera turned abruptly');
      assert.ok(nozzleStep<.003,'perspective changed at the handoff');
      stage.reset();
    }
  } finally {stage.dispose();rocket.dispose();}
});

test('a fast pass stays in flight view and a low-speed retreat reverses the existing pose',()=>{
  const rig=createRig(bodies),rocket=createRocket(),ship=new T.Scene();
  ship.add(rocket.root);
  const stage=createGroundStage(bodies,rocket,ship);
  const b=bodies.find(b=>b.id==='blue'),center=new T.Vector3(...b.position);
  rig.resize(844,390);
  function draw(gap,velocity,retreatProgress){
    const p=center.clone().add(new T.Vector3(0,0,b.radius+gap));
    const s={position:p.toArray(),velocity,quaternion:[0,0,0,1],forward:[0,0,-1],
      time:1,retreat:retreatProgress!==undefined,retreatProgress};
    rig.update(s,.025,false,false);
    stage.update(s,rig,null,'low',false,false,true);
    return {weight:s.groundWeight,offset:rig.camera.position.clone().sub(p),q:rig.camera.quaternion.clone()};
  }
  try{
    for(const v of [[0,0,-32],[6,0,-.1]]){
      for(const gap of [1.6,.9,.51,.151,.045]){
        const pose=draw(gap,v);
        assert.equal(stage.shared,false);
        assert.equal(pose.offset.length(),0);
        assert.equal(pose.q.angleTo(new T.Quaternion()),0);
      }
      assert.equal(draw(.045,[0,0,0],0).offset.length(),0);
      assert.equal(draw(.42,[0,0,0],.3).offset.length(),0);
    }
    for(const speed of [.5,.8,1.1]){
      let last=draw(.08,[0,0,-speed]);
      assert.ok(last.weight>0);
      // About 0.87 seconds to the local release height at 25 ms/frame.
      for(let i=0;i<=35;i++){
        const t=T.MathUtils.smoothstep(i,0,35),pose=draw(.08+2.42*t,[0,0,.35],t);
        if(i===0)assert.ok(pose.offset.distanceTo(last.offset)<1e-9);
        assert.ok(pose.weight<=last.weight);
        assert.ok(pose.q.angleTo(last.q)<.16);
        assert.ok(pose.offset.distanceTo(last.offset)<.045);
        last=pose;
      }
      assert.equal(last.offset.length(),0);
      assert.equal(stage.shared,false);
    }
  } finally {stage.dispose();rocket.dispose();}
});

test('water and ice skims settle continuously through the initial speed loss and hard braking',()=>{
  const rig=createRig(bodies),rocket=createRocket(),ship=new T.Scene();
  ship.add(rocket.root);
  const stage=createGroundStage(bodies,rocket,ship);
  rig.resize(844,390);
  try{
    for(const id of ['blue','drift']){
      const b=bodies.find(b=>b.id===id);
      const position=new T.Vector3(...b.position).add(new T.Vector3(0,0,b.radius+.043)).toArray();
      const sim=createFlightSession({bodies:[{...b,mu:0}],position,velocity:[1.25,0,-.2]});
      let previous,settled=false;
      for(let i=0;i<60;i++){
        if(i)sim.advance(.025,()=>({brake:i>1}));
        const s=sim.snapshot();
        s.time=s.tick/flightConfig.stepHz;
        rig.update(s,.025,true,false);
        stage.update(s,rig,null,'low',true,false,true);
        if(i===1)assert.equal(s.sliding,id);
        if(previous)assert.ok(previous.angleTo(rig.camera.quaternion)<.11);
        previous=rig.camera.quaternion.clone();
        if(s.landed===id && s.groundWeight===1){settled=true;break;}
      }
      assert.ok(settled);
      stage.reset();rig.center();
    }
  } finally {stage.dispose();rocket.dispose();}
});

test('a zoomed reverse view stays above the surface and nozzle illumination follows model scale',()=>{
  const rig=createRig(bodies),rocket=createRocket(),ship=new T.Scene();
  ship.add(rocket.root);
  const stage=createGroundStage(bodies,rocket,ship);
  const b=bodies.find(b=>b.id==='blue'),center=new T.Vector3(...b.position);
  const light=rocket.root.getObjectByName('nozzle-light');
  rig.resize(844,390);rig.look(Math.PI,.65);rig.magnify(.32);
  try {
    let previous,brightness,range;
    for(let i=0;i<=160;i++){
      const pos=center.clone().add(new T.Vector3(0,0,b.radius+1.64-i*.01));
      const s={position:pos.toArray(),velocity:[0,0,-.5],quaternion:[0,0,0,1],
        forward:[0,0,-1],time:i/50,throttle:.4};
      rig.update(s,.02,false,false);
      stage.update(s,rig,null,'low',false,false,true);
      rocket.update(0,s);
      const scale=rocket.root.scale.x;
      brightness??=light.intensity;
      range??=light.distance;
      assert.ok(Math.abs(light.intensity/scale**2-brightness)<1e-10);
      assert.ok(Math.abs(light.distance/scale-range)<1e-10);
      const eye=rig.camera.position,q=rig.camera.quaternion;
      assert.ok(eye.distanceTo(center)>b.radius+rig.camera.near);
      if(previous){
        assert.ok(eye.distanceTo(previous.eye)<.04);
        assert.ok(q.angleTo(previous.q)<.10);
      }
      previous={eye:eye.clone(),q:q.clone()};
    }
    assert.ok(stage.shared);
    assert.equal(rig.zoom,.32);
  } finally {stage.dispose();rocket.dispose();}
});

test('the three actual foot pad soles touch the planet at every compression, pole and camera angle',()=>{
  const rig=createRig(bodies),rocket=createRocket(),ship=new T.Scene();
  ship.add(rocket.root);
  const ground=createGroundStage(bodies,rocket,ship);
  const feet=rocket.root.getObjectByName('footpads');
  const matrix=new T.Matrix4(),p=new T.Vector3();
  try {
    for(const b of bodies.filter(b=>['drift','blue'].includes(b.id))){
      const center=new T.Vector3(...b.position);
      for(const up of [new T.Vector3(0,1,0),new T.Vector3(0,-1,0),new T.Vector3(.51,.38,-.44).normalize()]){
        const s={position:center.clone().addScaledVector(up,contactRadius(b)).toArray(),
          velocity:[0,0,0],quaternion:[0,0,0,1],forward:up.toArray(),gear:1,landed:b.id};
        rig.resize(1040,853);rig.center();
        for(const time of [0,.09,.4,1.1]){
          s.time=time;
          rig.look(1.2,.3);
          rig.update(s,0,true);
          ground.update(s,rig,null,'high',true,false,true);
          rocket.update(time,s);
          ground.scene.updateMatrixWorld(true);
          assert.ok(ground.shared && rocket.root.parent===ground.scene);
          assert.ok(rig.camera.position.distanceTo(center)>b.radius+rig.camera.near);
          assert.equal(s.groundWeight,1);
          for(let i=0;i<feet.count;i++){
            feet.getMatrixAt(i,matrix);
            p.set(0,-feet.geometry.parameters.height/2,0).applyMatrix4(matrix).applyMatrix4(feet.matrixWorld);
            assert.ok(Math.abs(p.distanceTo(center)-b.radius)<1e-7,'sole floats on '+b.id);
          }
        }
        s.landed=null;
        s.position=center.clone().addScaledVector(up,b.radius+2).toArray();
        rig.update(s,0,true);ground.update(s,rig,null,'high',true,false,true);
        assert.equal(ground.active,false);
        assert.ok(rocket.root.parent===ship && rocket.root.scale.x===1 && !rocket.root.position.length());
        rocket.update(2,{});
      }
    }
  } finally {ground.dispose();rocket.dispose();}
});


test('the bay opens clear of all six tyre paths and actually carries the rover both ways',t=>{
  const rig=createRig(bodies), rocket=createRocket(), ship=new T.Scene();
  ship.add(rocket.root);
  const stage=createGroundStage(bodies,rocket,ship);
  const bay=stage.scene.getObjectByName('cargo-bay');
  const ramp=bay.getObjectByName('ramp'), door=bay.getObjectByName('cargo-door');
  const car=stage.scene.getObjectByName('astra-surveyor');
  const wheels=[];
  car.traverse(o=>{if(o.name.startsWith('suspension-')) wheels.push(o);});
  assert.equal(wheels.length,6);
  const point=new T.Vector3(),prior=new T.Vector3(),view=new T.Vector3();
  const end=new T.Vector3(), frame=new T.Matrix4(),oldView=new T.Quaternion();
  const storage={getItem(){return null;}};
  let maxGap=0,maxMotion=0;
  try {
    for(const id of ['blue','drift']){
      const b=bodies.find(body=>body.id===id),R=b.radius*1000;
      const center=new T.Vector3(...b.position),up=new T.Vector3(.3,.8,.44).normalize();
      const s={position:center.clone().addScaledVector(up,contactRadius(b)).toArray(),
        velocity:[0,0,0],quaternion:[0,0,0,1],forward:[1,0,0],gear:1,landed:id};
      const rover=createRover(bodies,()=>storage);
      rig.resize(...(id==='drift'?[1040,853]:[390,844]));
      rig.center();
      const draw=(r,time)=>{
        s.time=time;
        rig.update(s,0,true);
        stage.update(s,rig,r,'high',true,false,true);
        rocket.update(time,s);
        stage.scene.updateMatrixWorld(true);
        rig.camera.updateMatrixWorld(true);
      };
      draw(null,0);draw(null,2);
      assert.ok(rover.deploy(s));
      const poses=[];
      for(let i=0;i<=1008;i++) {
        const r=i?rover.step():rover.state;
        if(i===504) {
          assert.equal(r.phase,'drive');
          assert.ok(rover.dock());
          assert.equal(rover.step().phase,'dock');
        }
        draw(r,2+i/120);
        assert.equal(!!r,car.visible);
        if(!r) {
          assert.equal(i,1008);
          assert.equal(door.rotation.x,0);
          assert.ok(!ramp.visible);
          break;
        }
        frame.copy(bay.matrixWorld).invert();
        point.copy(car.position).applyMatrix4(frame);
        const pose=[point.x,point.y,point.z,door.rotation.x,ramp.rotation.x,...car.quaternion.toArray()];
        if(i<504) poses.push(pose);
        if(i>504) poses[1008-i].forEach((v,j)=>assert.ok(Math.abs(v-pose[j])<1e-7));
        if(i>0){
          maxMotion=Math.max(maxMotion,point.distanceTo(prior));
          assert.ok(oldView.angleTo(rig.camera.quaternion)<.025,'camera snapped');
        }
        oldView.copy(rig.camera.quaternion);
        prior.copy(point);
        if(!r.deployment) assert.ok(Math.abs(point.y-24)<1e-6);
        if(r.deployment>0 && r.deployment<1){
          assert.ok(ramp.visible && door.rotation.x>Math.PI/2);
          assert.equal(door.rotation.x,rocket.root.getObjectByName('aft-hinge').rotation.x);
          const lip=bay.getObjectByName('ramp-leaf-2');
          end.set(0,.1,-10.1).applyMatrix4(lip.matrixWorld);
          assert.ok(Math.abs(end.distanceTo(center)-b.radius)<1e-8,'ramp misses ground');
          view.copy(car.position).addScaledVector(up,.011).project(rig.camera);
          assert.ok(Math.abs(view.x)<.81 && Math.abs(view.y)<.68,'payload left frame');
          for(const wheel of wheels) {
            wheel.getWorldPosition(point).applyMatrix4(frame);
            assert.ok(Math.abs(point.x)<13.2);
            // Distance to the nearest of the cabin floor, finite ramp and
            // local sphere. Sea suspension lifts after the float deploys.
            if(id==='blue' && r.range>.083)continue;
            const x=-point.z,y=point.y;
            const deck=Math.hypot(Math.max(0,x-19),y-24);
            const h=24+R-Math.sqrt(R**2-73**2);
            const k=T.MathUtils.clamp(((x-19)*54-(y-24)*h)/(54**2+h*h),0,1);
            const bridge=Math.hypot(x-19-k*54,y-24+k*h);
            const ground=Math.hypot(point.x,x,R+y)-R;
            const error=Math.abs(Math.min(deck,bridge,ground)-4.5);
            maxGap=Math.max(maxGap,error);
          }
        }
      }
    }
    t.diagnostic(JSON.stringify({maxGap,maxMotion,unit:'0.001 u'}));
    assert.ok(maxMotion<.51,'discontinuous rover translation');
    assert.ok(maxGap<.045,'wheel contact differs by over one percent of tyre radius');
  } finally {stage.dispose();rocket.dispose();}
});
