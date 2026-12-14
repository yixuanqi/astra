import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {bodies} from '../src/catalog.mjs';
import {reliefHeight,hasRelief} from '../src/relief.mjs';
import {cubeDirection,createCubeSphere} from '../src/cube-sphere.mjs';

test('all six oriented faces close on shared cube edges and corners',()=>{
  const points=new Map();
  for(let face=0;face<6;face++)for(let u=-1;u<=1;u+=.125)for(let v=-1;v<=1;v+=.125) {
    if(Math.abs(u)!==1 && Math.abs(v)!==1)continue;
    const n=cubeDirection(face,u,v);
    assert.ok(Math.abs(Math.hypot(...n)-1)<1e-12);
    const key=n.join(',');
    points.set(key,1+(points.get(key)??0));
  }
  assert.equal(points.size,12*15+8);
  assert.equal([...points.values()].filter(i=>i===3).length,8);
  assert.ok([...points.values()].every(i=>i===2||i===3));
});

for(const body of bodies.filter(hasRelief)){
  test(body.id+' reuses a bounded quadtree, resolves the actual wheel surface and closes across LOD changes',()=>{
    const group=createCubeSphere(body,new T.MeshBasicMaterial());
    const {mesh}=group,geo=mesh.geometry,vertex=geo.attributes.position;
    mesh.updateMatrixWorld();
    const eye=new T.Vector3(),center=mesh.position,down=new T.Vector3(),ray=new T.Raycaster();
    let best=0,peak;
    for(let i=0;i<2500;i++){
      const y=2*(i+.5)/2500-1, r=Math.sqrt(1-y*y);
      const p=[r*Math.cos(2.4*i),y,r*Math.sin(2.4*i)];
      const h=reliefHeight(body.id,p);
      if(h>best){best=h;peak=p;}
    }
    assert.ok(best>.05);
    const position=(n,d)=>eye.fromArray(n).multiplyScalar(body.radius+reliefHeight(body.id,n)+d).add(center);
    position(peak,body.radius*8);
    group.update({position:eye},'high');
    const coarse=geo.drawRange.count;
    assert.ok(coarse>0);
    for(const tier of ['low','high']) {
      for(const n of [peak,cubeDirection(0,1,1),cubeDirection(3,.99,1),cubeDirection(5,0,0)]) {
        position(n,.044);
        group.update({position:eye},tier);
        assert.ok(mesh.visible && geo.drawRange.count>coarse);
        const version=vertex.data.version;
        group.update({position:eye},tier);
        assert.equal(vertex.data.version,version);
        assert.equal(geo.attributes.position,vertex);
        assert.ok(geo.drawRange.count<=geo.index.count);
        assert.ok(vertex.array.every(Number.isFinite));
        ray.set(eye,down.fromArray(n).negate());
        const hit=ray.intersectObject(mesh)[0];
        assert.ok(hit && Math.abs(hit.distance-.044)<.0015,'local radial mesh error '+hit?.distance);
      }
    }
    position(peak,body.radius*40);
    group.update({position:eye},'low');
    assert.equal(mesh.visible,false);
    mesh.geometry.dispose();mesh.material.dispose();
  });
}
