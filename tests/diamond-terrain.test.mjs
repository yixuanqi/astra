import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {flightGalaxy,flightSystems} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createTerrain} from '../src/terrain.mjs';
import {createRover,roverConfig,surfaceRegion,crystalIndex} from '../src/rover.mjs';
import {terrainKind,reliefHeight} from '../src/relief.mjs';
import {fieldSite} from '../src/field-research.mjs';
import {grain} from '../src/lab-art.mjs';
import {grove,mist,steps} from '../src/satellite-data.mjs';

const id='diamond',sites=[grove,mist,steps],hz=flightConfig.stepHz;
const port=flightSystems.find(b=>b.id==='gx05'),body=flightGalaxy.find(b=>b.id===id);
const towards=key=>new Vector3(...flightGalaxy.find(b=>b.id===key).position).sub(new Vector3(...body.position)).normalize();

test('default descent reaches the grove, and each of the three crystal beds has different rolling resistance',()=>{
  const coasts=[];
  for(const [i,f] of sites.entries()){
    const sim=createFlightSession({...flightConfig,bodies:flightGalaxy,position:[...port.position],velocity:[0,0,0]});
    const maneuver={id,kind:'land',height:4,direction:1};
    if(i)maneuver.site=f.center;
    sim.advance(30,()=>({mode:'guided',burn:true,maneuver}));
    const s=sim.snapshot(),rover=createRover(flightGalaxy,()=>({getItem:()=>null}));
    assert.equal(s.landed,id);
    assert.equal(s.recoveries,0);
    assert.ok(rover.deploy(s));
    const car=rover.state;
    function go(seconds,cmd){for(let j=0;j<Math.round(seconds*hz);j++)rover.step(cmd)}
    go(roverConfig.transferSeconds);
    assert.equal(car.phase,'drive');
    for(const n of [car.home,car.normal]){
      assert.equal(fieldSite(id,n).kind,i+2);
      assert.ok(towards('gx05').dot(new Vector3(...n))>.61);
      assert.ok(towards('gx05a').dot(new Vector3(...n))>.1);
    }
    assert.equal(car.tractionHint,['硬晶浅纹','碎晶增阻','断面易滑'][i]);
    go(.6,{drive:1,boost:true});
    const speed=car.speed;
    go(.18);
    coasts.push(car.speed/speed);
  }
  assert.ok(coasts[0]>.63&&coasts[0]<.83&&coasts[1]<.12&&coasts[2]>.86);
});

test('grove is enclosed, mist follows an open trough and the cleavage site has two parallel steps',()=>{
  const h=(f,u=0,v=0)=>reliefHeight(id,f.offset(u,v));
  for(const sign of [-1,1]){
    assert.ok(h(grove,sign*.88)>h(grove)+.16);
    assert.ok(h(grove,0,sign*.88)>h(grove)+.16);
    assert.ok(h(mist,sign*.88)>h(mist)+.20);
    assert.ok(h(mist,0,sign*.88)<h(mist)+.06);
    assert.ok(sign*(h(steps,sign*.88)-h(steps))>.14);
    assert.ok(Math.abs(h(steps,0,sign*.88)-h(steps))<.004);
  }
  const labels=[];
  for(const [i,f] of sites.entries()){
    const specimen=surfaceRegion(id,f.center);
    assert.ok(specimen.reading.includes((100*specimen.haze).toFixed(1)+'%'));
    assert.ok(i===1?specimen.haze>.64:specimen.haze<.16);
    labels.push(grain({id,key:'sample:diamond:'+(i+2)},0).label);
  }
  assert.deepEqual(labels,['透明长柱','分散微粒','平行片纹']);
});

test('prismatic mesh passes the index at the actual foot of every column to both detail tiers',()=>{
  const terrain=createTerrain(flightGalaxy);
  try{
    for(const f of sites){
      const kind=terrainKind(id,f.center);
      let first;
      for(const tier of ['low','high']){
        terrain.update(body,f.center,f.center,0,tier,.04,false);
        const mesh=terrain.root.children.find(x=>x.geometry.name==='prismatic');
        assert.ok(mesh.material.uniforms.sun.value.distanceTo(towards(body.system))<1e-10);
        const g=mesh.geometry,{iSite,iScale,iAxis,iSlope}=g.attributes;
        for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite));
        const pieces=[];
        for(let j=0;j<g.instanceCount;j++){
          const pos=new Vector3().fromBufferAttribute(iSite,j).toArray();
          const sample=surfaceRegion(id,pos);
          assert.equal(iScale.getZ(j),sample.zone);
          assert.ok(Math.abs(iSlope.getW(j)-crystalIndex(sample.haze))<1e-5);
          if(sample.zone!==kind)continue;
          if(kind===3)assert.ok(iScale.getX(j)<.10&&iSlope.getW(j)<1.72);
          if(iScale.getW(j)===6){
            if(kind===2)assert.ok(iScale.getX(j)>3*iAxis.getW(j));
            if(kind===4)assert.ok(iScale.getY(j)<.4*iAxis.getW(j));
          }
          pieces.push([...pos,iScale.getX(j),iScale.getY(j),iSlope.getW(j)]);
        }
        assert.ok(pieces.length>=12);
        first??=pieces;
        assert.deepEqual(pieces,first);
      }
    }
  }finally{terrain.dispose()}
});
