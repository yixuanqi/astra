import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {bodies} from '../src/catalog.mjs';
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
