import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,PerspectiveCamera,Color} from 'three';
import {flightGalaxy,satellites} from '../src/catalog.mjs';
import {eachFormation} from '../src/landforms.mjs';
import {reliefHeight,reliefNormal,satelliteTerrainSites,terrainKind} from '../src/relief.mjs';
import {createTerrain} from '../src/terrain.mjs';
import {createWorld} from '../src/world.mjs';

const surfaceTypes={kiln:'breccia',rime:'pressureIce',shoal:'rubble',gold:'goldCrystal',diamond:'prismatic'};
const bodyById=id=>flightGalaxy.find(b=>b.id===id);
const sitesOf=id=>satelliteTerrainSites.filter(s=>s.id===id);

test('satellite discs and lazy relief share landmarks, host sunlight and giant illumination without an atmosphere',()=>{
  const world=createWorld(flightGalaxy),{scene}=world;
  const camera=new PerspectiveCamera(56,16/9,.006,8000);
  const renderer={getDrawingBufferSize:v=>v.set(960,540)};
  function view(position,quality='high'){
    camera.position.copy(position);
    world.update(2,{},quality,false,camera);
    scene.updateMatrixWorld();
    scene.onBeforeRender(renderer,scene,camera);
  }
  let disposed=0;
  for(const [i,body] of satellites.entries()){
    const {id,radius}=body,center=new Vector3(...body.position);
    const toward=b=>new Vector3(...b.position).sub(center).normalize();
    const sites=sitesOf(id),n=new Vector3(...sites[0].normal);
    const above=d=>center.clone().addScaledVector(n,d);
    const disc=scene.getObjectByName(id),tiles=()=>scene.getObjectByName(id+'-relief');
    view(new Vector3());
    assert.equal(disc.visible,false);
    view(above(36*radius));
    assert.equal(disc.visible,true);
    assert.equal(tiles(),undefined);
    view(above(2.5*radius));
    const relief=tiles(),u=disc.material.uniforms;
    assert.ok(relief.visible&&relief.geometry.drawRange.count>0);
    assert.equal(relief.material.uniforms,u);
    assert.equal(relief.material.fragmentShader,disc.material.fragmentShader);
    assert.equal(relief.material.defines.SATELLITE,1);
    assert.equal(u.uSatellite.value,i+1);
    assert.ok(u.uSun.value.distanceTo(toward(bodyById(body.lightFrom)))<1e-9);
    const giant=bodyById(body.parent);
    assert.ok(u.uPrimary.value.distanceTo(toward(giant))<1e-9);
    assert.ok(u.uPrimaryColor.value.equals(new Color(giant.color)));
    for(const {kind,normal} of sites)assert.deepEqual(u['uSite'+kind].value.toArray(),normal);
    assert.equal(scene.children.filter(o=>o.material?.uniforms?.uEye===u.uEye).length,2);
    view(new Vector3());
    assert.equal(relief.visible,false);
    view(above(radius+reliefHeight(id,sites[0].normal)+.04),'low');
    assert.equal(tiles(),relief);
    assert.ok(relief.visible&&relief.geometry.drawRange.count>0);
    relief.geometry.addEventListener('dispose',()=>disposed++);
  }
  world.dispose();
  assert.equal(disposed,satellites.length);
});

test('all fifteen sites render the exact rover obstacles, slopes and heights at both quality levels',()=>{
  const terrain=createTerrain(flightGalaxy);
  const mesh=name=>terrain.root.children.find(o=>o.geometry.name===name);
  let disposed=0;
  for(const body of satellites){
    const {id}=body,type=surfaceTypes[id];
    assert.equal(mesh(type),undefined);
    for(const {normal} of sitesOf(id)){
      const rocks=[];
      eachFormation(body,normal,normal,2.04,(x,y,z,r)=>rocks.push({n:[x,y,z],r}));
      assert.ok(rocks.length>0);
      let lowCount;
      for(const tier of ['low','high']){
        terrain.update(body,normal,normal,2,tier,.04,true);
        const geometry=mesh(type).geometry,{iSite,iAxis,iRise,iSlope}=geometry.attributes;
        assert.equal(geometry.instanceCount,rocks.length);
        assert.ok(geometry.instanceCount<=iSite.count);
        assert.equal(mesh('wind').visible,false);
        for(const other of Object.values(surfaceTypes)){
          if(other!==type&&mesh(other))assert.equal(mesh(other).geometry.instanceCount,0);
        }
        const fine=mesh('pebble').geometry.instanceCount;
        if(tier==='low')lowCount=fine;
        else assert.ok(fine>lowCount&&lowCount>0);
        rocks.forEach(({n,r},i)=>{
          const point=new Vector3().fromBufferAttribute(iSite,i);
          const slope=new Vector3().fromBufferAttribute(iSlope,i);
          assert.ok(point.distanceTo(new Vector3(...n))<1e-6);
          assert.ok(slope.distanceTo(new Vector3(...reliefNormal(id,n)))<1e-6);
          assert.ok(Math.abs(iRise.getX(i)-reliefHeight(id,n))<1e-6);
          assert.ok(Math.abs(iAxis.getW(i)-r)<1e-6);
          assert.ok(point.dot(new Vector3(...normal))<Math.cos(.26/body.radius));
        });
      }
    }
    mesh(type).geometry.addEventListener('dispose',()=>disposed++);
  }
  terrain.update(bodyById('blue'),[1,0,0],[1,0,0],2,'high');
  for(const type of Object.values(surfaceTypes))assert.equal(mesh(type).geometry.instanceCount,0);
  assert.equal(mesh('pebble').material.uniforms.uSatellite.value,0);
  assert.equal(mesh('wind').visible,true);
  terrain.dispose();
  assert.equal(disposed,satellites.length);
});

test('melt, level ice, polished plates and pooled fines have smaller, sparser rocks than the adjacent coarse deposits',()=>{
  for(const body of satellites){
    const sizes=kind=>{
      const {normal}=sitesOf(body.id).find(s=>s.kind===kind);
      const result=[];
      eachFormation(body,normal,normal,1.3,(x,y,z,r)=>{
        if(terrainKind(body.id,[x,y,z])===kind)result.push(r);
      });
      return result;
    };
    if(body.id==='diamond'){
      assert.ok(sizes(3).length>0&&Math.max(...sizes(3))<.044);
      assert.ok(Math.max(...sizes(2))>.08&&Math.max(...sizes(4))>.07);
      continue;
    }
    const flat=sizes(body.id==='rime'?4:2),coarse=sizes(3);
    assert.ok(flat.length>0&&flat.length<coarse.length);
    assert.ok(Math.max(...flat)<=.02);
    assert.ok(Math.max(...coarse)>.06);
  }
});
