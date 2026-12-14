import test from 'node:test';
import assert from 'node:assert/strict';
import {Color,PerspectiveCamera,Vector3} from 'three';
import {flightGalaxy,sector} from '../src/catalog.mjs';
import {createWorld} from '../src/world.mjs';

const center=b=>new Vector3(...b.position);
const somewhere=f=>sector.bodies.find(f);
const planet=somewhere(b=>b.kind==='giant'&&b.ring);
const distance=(a,b)=>a.distanceTo(b);
function visit(run){
  const world=createWorld(flightGalaxy);
  const camera=new PerspectiveCamera(56,16/9,.006,8000);
  const renderer={getDrawingBufferSize:s=>s.set(960,540)};
  const at=id=>world.scene.getObjectByName(id);
  function view(position,time=12,motion=true,quality='high'){
    camera.position.copy(position);
    world.update(time,{},quality,motion,camera);
    world.scene.updateMatrixWorld();
    world.scene.onBeforeRender(renderer,world.scene,camera);
  }
  try{run(view,at)}finally{world.dispose()}
}

test('outer worlds share one distant batch, materialize at the correct offset and survive a reversal',()=>{
  visit((view,at)=>{
    const lights=at('unresolved').geometry.attributes;
    const index=flightGalaxy.filter(b=>b.radius>0).indexOf(planet);
    const approach=d=>view(center(planet).add(new Vector3(0,0,d)));
    approach(9100);
    assert.equal(at(planet.id),undefined);
    assert.equal(lights.position.getZ(index),-9100);
    assert.ok(lights.strength.getX(index)>0);
    approach(2100);
    const root=at(planet.id),disk=root.children[0],coarse=disk.geometry;
    assert.ok(root.visible);
    assert.deepEqual(new Vector3().setFromMatrixPosition(disk.matrixWorld),center(planet));
    assert.equal(lights.strength.getX(index),0);
    approach(110);
    const fine=disk.geometry;
    assert.ok(fine.index.count>4*coarse.index.count);
    approach(9100);
    assert.equal(root.visible,false);
    approach(2100);
    assert.equal(at(planet.id),root);
    assert.equal(disk.geometry,coarse);
    approach(110);
    assert.equal(disk.geometry,fine);
  });
});

test('every generated system lights its own planets, with seeded storms and rings only on ringed bodies',()=>{
  visit((view,at)=>{
    const weather=new Set(),hues=new Set();
    const oldRing=at('rings').children.find(m=>m.geometry.type==='RingGeometry');
    const legacyGlobe=at('rings').children[0];
    assert.equal(legacyGlobe.material.defines.GALACTIC_GIANT,undefined);
    for(const system of sector.systems){
      const berth=center(system);
      view(berth);
      const star=at(system.id);
      assert.ok(star.visible);
      assert.ok(star.children[0].material.uniforms.uColor.value.equals(new Color(system.color)));
      for(const id of system.planets){
        const b=somewhere(t=>t.id===id),root=at(id);
        assert.ok(root.visible);
        const globe=root.children[0],uniforms=globe.material.uniforms;
        assert.equal(globe.geometry,star.children[0].geometry);
        assert.equal(globe.material.defines.GALACTIC_GIANT,1);
        assert.equal(globe.scale.x,b.radius);
        assert.ok(distance(uniforms.uEye.value,berth.clone().sub(center(b)))<1e-9);
        const sun=star.position.clone().sub(center(b)).normalize();
        assert.ok(distance(uniforms.uSun.value,sun)<1e-12);
        assert.ok(uniforms.uPigment.value.equals(new Color(b.color)));
        const spot=uniforms.uCyclone.value;
        assert.ok(Math.abs(spot.length()-1)<1e-10);
        assert.ok(Math.abs(spot.dot(uniforms.uAxis.value))<.7);
        assert.ok(spot.dot(sun)>0 && spot.dot(uniforms.uEye.value)>0);
        const ring=root.children.find(m=>m.geometry.type==='RingGeometry');
        assert.equal(!!ring,b.ring);
        assert.equal(uniforms.uBands.value.w,Number(b.ring));
        if(ring){
          assert.ok(distance(new Vector3(0,0,1).applyQuaternion(ring.quaternion),uniforms.uAxis.value)<1e-10);
          assert.deepEqual(uniforms.uRings.value.toArray(),b.rings);
          if(b.rings.join()===oldRing.material.uniforms.uRings.value.toArray().join())
            assert.equal(ring.geometry,oldRing.geometry);
        }
        weather.add(uniforms.uBands.value.toArray().slice(0,3).join());
        hues.add(uniforms.uPigment.value.getHex());
      }
    }
    assert.equal(weather.size,sector.bodies.filter(b=>b.kind==='giant').length);
    assert.ok(hues.size>1);
  });
});

test('near pressure boundaries keep double precision, freeze motion and release shared geometry just once',()=>{
  let ringReleases=0,sphereReleases=0;
  visit((view,at)=>{
    const p=center(planet).add(new Vector3(0,0,planet.radius+.041));
    view(p);
    const objects=at(planet.id).children;
    const deck=objects.find(m=>m.material.defines.GIANT_CLOUDS);
    const ring=objects.find(m=>m.geometry.type==='RingGeometry');
    const u=deck.material.uniforms;
    deck.geometry.addEventListener('dispose',()=>sphereReleases++);
    ring.geometry.addEventListener('dispose',()=>ringReleases++);
    assert.equal(deck.visible,true);
    assert.ok(Math.abs(u.uEye.value.length()-planet.radius-.041)<1e-10);
    view(p,35,false,'low');
    assert.equal(u.uTime.value,12);
    view(p,36,true,'high');
    assert.equal(u.uTime.value,36);
    view(p.add(new Vector3(0,0,110)));
    assert.equal(deck.visible,false);
  });
  assert.equal(ringReleases,1);
  assert.equal(sphereReleases,1);
});
