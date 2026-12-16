import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Raycaster,Vector3} from 'three';
import {bodies,flightGalaxy} from '../src/catalog.mjs';
import {riftRocks,riftPaths,riftRay} from '../src/rift-hull.mjs';
import {createWorld} from '../src/world.mjs';

test('visible faces cover every static contact plane with matching winding and no displaced edges',()=>{
  const world=createWorld(flightGalaxy);
  try{
    const mesh=world.scene.getObjectByName('rift-walls');
    const {position,normal,corner}=mesh.geometry.attributes;
    const point=i=>new Vector3().fromBufferAttribute(position,i);
    let start=0;
    for(const rock of riftRocks){
      rock.faces.forEach((indices,face)=>{
        const plane=rock.planes[face],n=new Vector3(...plane.normal);
        const center=new Vector3();
        for(const i of indices)center.add(new Vector3(...rock.vertices[i]));
        center.divideScalar(indices.length);
        for(let i=0;i<indices.length;i++){
          const p=point(start),a=point(start+1),b=point(start+2);
          assert.ok(p.distanceTo(center)<1e-5);
          assert.ok(a.distanceTo(new Vector3(...rock.vertices[indices[i]]))<1e-5);
          assert.ok(b.distanceTo(new Vector3(...rock.vertices[indices[(i+1)%indices.length]]))<1e-5);
          assert.ok(a.sub(p).cross(b.sub(p)).dot(n)>0,rock.id+' face '+face);
          assert.ok(new Vector3().fromBufferAttribute(normal,start).distanceTo(n)<1e-6);
          assert.ok(corner.getW(start)>0);
          assert.equal(corner.getW(start+1),0);
          assert.equal(corner.getW(start+2),0);
          start+=3;
        }
      });
    }
    assert.equal(position.count,start);
    assert.equal(mesh.material.depthWrite,true);
    assert.equal(mesh.material.transparent,false);
  }finally{world.dispose()}
});

test('both branches and all fragment centres have the same first blocker in the mesh and simulation',()=>{
  const world=createWorld(bodies);
  try{
    const mesh=world.scene.getObjectByName('rift-walls');
    const ray=new Raycaster();
    const stops=[...new Set([...riftPaths.wide,...riftPaths.narrow])];
    const targets=[...stops,...riftRocks.map(r=>r.center)];
    let clear=0,blocked=0;
    for(const a of stops){
      for(const b of targets){
        if(a===b)continue;
        const origin=new Vector3(...a),direction=new Vector3(...b).sub(origin);
        ray.far=direction.length();
        ray.set(origin,direction.normalize());
        const hit=ray.intersectObject(mesh,false)[0],contact=riftRay(a,b);
        assert.equal(!!hit,!!contact);
        if(hit){
          assert.ok(Math.abs(hit.distance-ray.far*contact.t)<.0001,contact.id);
          blocked++;
        }else clear++;
      }
    }
    assert.ok(clear>=2*(stops.length-1));
    assert.ok(blocked>=stops.length*riftRocks.length);
  }finally{world.dispose()}
});

test('routes reuse opaque hulls, borrowed noise and fixed dust through quality switches and departure',()=>{
  const world=createWorld(flightGalaxy);
  const camera=new PerspectiveCamera(56,16/9,.006,8000);
  const rock=world.scene.getObjectByName('rift-walls'),dust=world.scene.getObjectByName('rift-dust');
  const resources=[rock.geometry,dust.geometry,rock.material,dust.material,rock.material.uniforms.uField.value];
  assert.equal(dust.material.uniforms.uField.value,resources[4]);
  assert.equal(dust.material.depthWrite,false);
  const releases=[];
  for(const resource of resources)resource.addEventListener('dispose',()=>releases.push(resource));
  const vertices=rock.geometry.attributes.position.array.slice();
  function draw(time,place,quality,motion){
    camera.position.fromArray(place);
    world.update(time,{position:place},quality,motion,camera);
    assert.equal(rock.geometry,resources[0]);assert.equal(dust.geometry,resources[1]);
    assert.deepEqual(rock.geometry.attributes.position.array,vertices);
    return dust.geometry.instanceCount;
  }
  const high=draw(1,riftPaths.wide[2],'high',true);
  const low=draw(2,riftPaths.narrow[3],'low',false);
  assert.ok(rock.visible&&dust.visible&&low>0&&low<high);
  draw(600,[2400,13,-25],'low',false);
  assert.equal(dust.visible,false);
  assert.equal(draw(800,riftPaths.wide[2],'high',false),high);
  assert.equal(dust.visible,true);
  world.dispose();
  assert.equal(releases.length,resources.length);
  assert.equal(new Set(releases).size,resources.length);
  const laboratory=createWorld(bodies.filter(b=>b.id==='blue'));
  try{
    assert.equal(laboratory.scene.getObjectByName('rift-walls'),undefined);
    assert.equal(laboratory.scene.getObjectByName('rift-dust'),undefined);
  }finally{laboratory.dispose()}
});
