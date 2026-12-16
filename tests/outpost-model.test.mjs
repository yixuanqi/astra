import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {flightGalaxy as galaxy} from '../src/catalog.mjs';
import {allTerrainSites,reliefHeight} from '../src/relief.mjs';
import {createRover,surfaceHeading} from '../src/rover.mjs';
import {createRocket} from '../src/rocket.mjs';
import {createGroundStage} from '../src/ground.mjs';
import {createRig} from '../src/camera.mjs';
import {contactRadius} from '../src/recovery.mjs';
import {outpostAnchor,createOutpostModel} from '../src/outpost-model.mjs';

const bodyFor=id=>galaxy.find(b=>b.id===id);
const v=n=>new T.Vector3(...n);
function build({id,kind,normal}){
  const anchor=outpostAnchor(bodyFor(id),normal,normal);
  return {id,key:id+':'+kind,level:1,stock:0,capacity:6,anchor};
}

test('deployment keeps anchors on land and within the saved site including the bay and rover fringes',()=>{
  for(const {id,normal} of allTerrainSites){
    const body=bodyFor(id),axis=v(normal);
    for(const offset of [0,.279,.387])for(let i=0;i<16;i++){
      const ray=v(surfaceHeading(normal)).applyAxisAngle(axis,i*Math.PI/8);
      const home=axis.clone().addScaledVector(ray,offset/body.radius).normalize().toArray();
      const forward=ray.applyAxisAngle(axis,i*Math.PI/4).toArray();
      const anchor=outpostAnchor(body,home,forward,offset===.279);
      assert.deepEqual(anchor,outpostAnchor(body,home,forward,offset===.279));
      assert.ok(Math.abs(Math.hypot(...anchor)-1)<1e-10);
      assert.ok(Math.acos(axis.dot(v(anchor)))*body.radius<=.51);
      assert.ok(v(home).distanceTo(v(anchor))*body.radius>.13);
      if(id==='blue')assert.ok(reliefHeight(id,anchor)>0);
    }
  }
});

test('all 39 survey domes project into the parked and deployed camera views with feet on the local relief',()=>{
  const rig=createRig(galaxy),rocket=createRocket(),ship=new T.Scene();
  ship.add(rocket.root);
  const stage=createGroundStage(galaxy,rocket,ship);
  const stations=allTerrainSites.map(build);
  assert.equal(stations.length,39);
  stage.setOutposts({stations,shipments:[]});
  let first;
  try{
    for(const [index,{id,normal}] of allTerrainSites.entries()){
      const body=bodyFor(id),center=v(body.position),{anchor,key}=stations[index];
      const s={position:center.clone().addScaledVector(v(normal),contactRadius(body,normal)).toArray(),
        velocity:[0,0,0],quaternion:[0,0,0,1],forward:normal,gear:1,landed:id,time:1};
      const rover=createRover(galaxy,()=>({getItem(){return null;}}));
      assert.ok(rover.deploy(s));
      for(let i=0;i<504;i++)rover.step();
      assert.equal(rover.state.phase,'drive');
      for(const r of [null,rover.state])for(const size of [[1280,720],[390,844]]){
        rig.resize(...size);rig.center();rig.update(s,0,true);
        stage.update(s,rig,r,'low',true,false,true);
        stage.scene.updateMatrixWorld(true);
        rig.camera.updateMatrixWorld(true);
        const model=stage.scene.getObjectByName('surface-outpost');
        first??=model;
        assert.equal(model,first);
        assert.ok(model.visible,key);
        assert.ok(model.position.clone().sub(center).normalize().distanceTo(v(anchor))<1e-10);
        const dome=new T.Vector3(0,3.4,0).applyMatrix4(model.matrixWorld).project(rig.camera);
        assert.ok(Math.abs(dome.x)<1 && Math.abs(dome.y)<1 && Math.abs(dome.z)<1,key);
      }
      const legs=first.getObjectByName('leveling-jacks'),matrix=new T.Matrix4();
      for(let i=0;i<legs.count;i++){
        legs.getMatrixAt(i,matrix);
        const foot=new T.Vector3(0,-.5,0).applyMatrix4(matrix).applyMatrix4(legs.matrixWorld).sub(center);
        const height=foot.length()-body.radius-reliefHeight(id,foot.normalize().toArray());
        assert.ok(height<0 && height>-.0016,key+' support height '+height);
      }
    }
    stage.reset();
    assert.equal(first.visible,false);
  }finally{stage.dispose();rocket.dispose();}
});

test('one lazy model tracks processing, antenna motion, shipping and cutaways without changing the simulation',()=>{
  const scene=new T.Scene(),model=createOutpostModel(scene);
  const site=allTerrainSites[0],station=build(site),body=bodyFor(site.id),normal=v(site.normal);
  const player=v(body.position).addScaledVector(normal,contactRadius(body,site.normal));
  const camera=new T.PerspectiveCamera();
  camera.position.copy(player).addScaledVector(normal,.3);
  const network={stations:[],shipments:[]};
  const update=(time,motion=true)=>model.update(network,body,normal,player,camera,time,motion);
  update(0);
  assert.equal(scene.children.length,0);
  network.stations.push(station);
  update(0);
  const root=scene.getObjectByName('surface-outpost'),antenna=root.getObjectByName('antenna');
  const second=root.getObjectByName('processing'),corer=root.getObjectByName('corer');
  const lights=root.getObjectByName('signal').material.color;
  const rest=antenna.quaternion.clone(),signal=lights.clone();
  assert.ok(root.visible && !second.visible);
  update(1);
  assert.ok(antenna.quaternion.angleTo(rest)>.1 && corer.position.y!==0);
  station.level=2;
  network.shipments.push({from:station.key,to:'prism:2'});
  const before=structuredClone(network);
  update(2,false);
  assert.ok(second.visible && antenna.quaternion.equals(rest) && !lights.equals(signal));
  assert.deepEqual(network,before);
  update(3,false);
  assert.ok(antenna.quaternion.equals(rest) && corer.position.y===0);
  station.stock=station.capacity;
  update(4);
  const parked=corer.position.y;
  update(5);
  assert.equal(corer.position.y,parked);
  camera.position.copy(root.position).addScaledVector(normal,.028);
  update(6);
  assert.equal(root.visible,false);
  let disposed=0;
  antenna.geometry.addEventListener('dispose',()=>disposed++);
  model.dispose();
  assert.equal(disposed,1);
  assert.equal(scene.children.length,0);
});
