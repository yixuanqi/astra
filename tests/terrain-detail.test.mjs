import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {terrainSites,reliefHeight,reliefNormal} from '../src/relief.mjs';
import {echoBayNormal} from '../src/echo-bay.mjs';
import {eachFormation} from '../src/landforms.mjs';
import {createTerrain} from '../src/terrain.mjs';

const body=id=>bodies.find(b=>b.id===id);
const part=(terrain,name)=>terrain.root.children.find(m=>m.geometry.name===name);
const mesh=(terrain,name)=>part(terrain,name).geometry;
const points=a=>a.array.subarray(0,a.itemSize);
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' != '+expected);

test('coastal blades, glacial slabs and volcanic joints stay confined to the right worlds',()=>{
  const terrain=createTerrain();
  try{
    for(const {id,kind,normal} of terrainSites) {
      for(const tier of ['high','low']){
        terrain.update(body(id),normal,normal,1,tier);
        const leaves=mesh(terrain,'rosette'),corals=mesh(terrain,'fan');
        const ice=mesh(terrain,'serac'),columns=mesh(terrain,'columns');
        if(id==='blue'){
          assert.ok(leaves.instanceCount>0);
          for(let i=0;i<leaves.instanceCount;i++)assert.ok(leaves.attributes.iRise.getX(i)>0);
          for(let i=0;i<corals.instanceCount;i++)assert.equal(corals.attributes.iRise.getX(i),0);
        }else assert.equal(leaves.instanceCount+corals.instanceCount,0);
        assert.equal(ice.instanceCount>0,id==='drift');
        if(id!=='ochre')assert.equal(columns.instanceCount,0);
        else if(kind===3)assert.ok(columns.instanceCount>0);
        for(const m of terrain.root.children) {
          const g=m.geometry;
          if(g.attributes.iSlope)assert.equal(m.visible,g.instanceCount>0,'empty terrain should skip uploads');
          assert.ok(g.instanceCount<=g.attributes.iSite.count);
          assert.ok(g.attributes.position.count && g.attributes.position.count%3===0);
          for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite));
        }
      }
    }
  }finally{terrain.dispose();}
});

test('both detail tiers keep every solid footprint, elevation and normal from the rover field',()=>{
  const terrain=createTerrain();
  try{
    for(const {id,normal} of terrainSites){
      const b=body(id),sites=[];
      eachFormation(b,normal,normal,2.04,(x,y,z,r)=>sites.push({n:[x,y,z],r}));
      assert.ok(sites.length>0);
      for(const tier of ['low','high']){
        terrain.update(b,normal,normal,2,tier);
        const g=mesh(terrain,'footprint');
        assert.equal(g.instanceCount,sites.length);
        const {iSite,iAxis,iRise,iSlope}=g.attributes;
        sites.forEach(({n,r},i)=>{
          const slope=reliefNormal(id,n);
          close(iAxis.getW(i),r);
          close(iRise.getX(i),reliefHeight(id,n));
          for(let j=0;j<3;j++){
            close(iSite.array[4*i+j],n[j]);
            close(iSlope.array[4*i+j],slope[j]);
          }
        });
      }
    }
  }finally{terrain.dispose();}
});

test('surface wind reuses stable stone anchors, respects reduced motion and releases its resources',()=>{
  const terrain=createTerrain();
  const wind=part(terrain,'wind'),stones=mesh(terrain,'pebble');
  const {geometry:g,material}=wind;
  const resources=new Set(terrain.root.children.flatMap(o=>[o.geometry,o.material]));
  const released=[];
  for(const item of resources)item.addEventListener('dispose',()=>released.push(item));
  try{
    const update=(time,motion,tier='high',clearance=.04)=>
      terrain.update(body('blue'),echoBayNormal,echoBayNormal,time,tier,clearance,motion);
    update(1,true);
    assert.ok(wind.visible);
    const count=g.instanceCount;
    assert.ok(count>0 && count===stones.instanceCount);
    for(const key of ['iSite','iSlope','iRise'])assert.equal(g.attributes[key],stones.attributes[key]);
    const version=g.attributes.iSite.version;
    const first=Array.from(points(g.attributes.iSite));
    update(2,false);
    assert.equal(wind.visible,false);
    assert.equal(material.uniforms.uMotion.value,false);
    update(3,true);
    assert.equal(wind.visible,true);
    assert.equal(material.uniforms.uTime.value,3);
    assert.equal(g.attributes.iSite.version,version);
    update(4,true,'low');
    assert.ok(g.instanceCount>0 && g.instanceCount<count);
    update(5,true,'high',1);
    assert.equal(wind.visible,false);
    assert.equal(g.instanceCount,0);
    update(6,true);
    assert.equal(g.instanceCount,count);
    assert.deepEqual(Array.from(points(g.attributes.iSite)),first);
  }finally{terrain.dispose();}
  assert.equal(terrain.root.children.length,0);
  assert.equal(released.length,resources.size);
  assert.equal(new Set(released).size,resources.size);
});
