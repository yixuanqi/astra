import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {bodies} from '../src/catalog.mjs';
import {createRover} from '../src/rover.mjs';
import {createRocket} from '../src/rocket.mjs';
import {createGroundStage} from '../src/ground.mjs';
import {createRig} from '../src/camera.mjs';
import {contactRadius} from '../src/recovery.mjs';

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
