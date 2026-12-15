import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {flightGalaxy,flightSystems} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {contactRadius} from '../src/recovery.mjs';
import {createRover,roverConfig,surfaceRegion} from '../src/rover.mjs';
import {goldPlain,goldCanyon,goldDust} from '../src/satellite-data.mjs';
import {satelliteTerrainSites,reliefHeight,terrainKind} from '../src/relief.mjs';
import {fieldSite} from '../src/field-research.mjs';
import {createGroundStage} from '../src/ground.mjs';
import {createRig} from '../src/camera.mjs';
import {createRocket} from '../src/rocket.mjs';
import {createTerrain} from '../src/terrain.mjs';
import {glyph,plate,grain} from '../src/lab-art.mjs';

const sites=satelliteTerrainSites.filter(s=>s.id==='gold'),hz=flightConfig.stepHz;
const body=flightGalaxy.find(b=>b.id==='gold');
const towards=id=>new Vector3(...flightGalaxy.find(b=>b.id===id).position).sub(new Vector3(...body.position)).normalize();
function deploy(state){
  const rover=createRover(flightGalaxy,()=>({getItem:()=>null}));
  assert.ok(rover.deploy(state));
  for(let i=0;i<Math.round(hz*roverConfig.transferSeconds);i++)rover.step();
  assert.equal(rover.state.phase,'drive');
  return rover;
}

test('G04 default descent and ramp reach the illuminated mirror without specifying a landmark',()=>{
  const port=flightSystems.find(s=>s.id==='gx04');
  const sim=createFlightSession({...flightConfig,bodies:flightGalaxy,position:[...port.position],velocity:[0,0,0]});
  sim.advance(30,()=>({mode:'guided',burn:true,maneuver:{id:'gold',kind:'land',height:4,direction:1}}));
  const state=sim.snapshot();
  assert.equal(state.landed,'gold');
  assert.equal(state.recoveries,0);
  assert.equal(state.contact.kind,'land');
  const rover=deploy(state);
  for(const normal of [rover.state.home,rover.state.normal]){
    assert.equal(fieldSite('gold',normal)?.key,'gold:2');
    assert.ok(surfaceRegion('gold',normal).specular>.82);
  }
  for(const {normal} of sites){
    assert.ok(towards('gx04').dot(new Vector3(...normal))>.7);
    assert.ok(towards('gx04a').dot(new Vector3(...normal))>.36);
  }
});

test('the level mirror, high cut and dust swale have separate relief and repeatable readings',()=>{
  const height=(f,u,v)=>reliefHeight('gold',f.offset(u,v));
  const limits=[[.82,.90],[.47,.57],[.10,.18]];
  for(const [i,f] of [goldPlain,goldCanyon,goldDust].entries()){
    const h=height(f,0,0);
    for(const sign of [-1,1]){
      assert.ok(height(f,.78*sign,0)>h+.12);
      if(i===0)assert.ok(height(f,0,.9*sign)>h+.12);
      else assert.ok(height(f,0,.9*sign)<h-.09);
      for(let j=-12;j<=12;j++){
        const n=f.offset(j/50,.11*sign),p=surfaceRegion('gold',n);
        assert.equal(fieldSite('gold',n)?.kind,i+2);
        assert.equal(p.zone,i+2);
        assert.ok(p.specular>=limits[i][0]&&p.specular<=limits[i][1]);
        assert.ok(p.reading.includes((100*p.specular).toFixed(1)+'%'));
      }
    }
  }
});

test('crystals rise above both banks, leaving the middle passable with the same silhouettes at both quality levels',()=>{
  const terrain=createTerrain(flightGalaxy),n=goldCanyon.center;
  try{
    let first;
    for(const tier of ['low','high']){
      terrain.update(body,n,n,0,tier,.04,false);
      const mesh=terrain.root.children.find(o=>o.geometry.name==='goldCrystal');
      const {iSite,iScale,iRise}=mesh.geometry.attributes;
      assert.ok(mesh.material.uniforms.sun.value.distanceTo(towards(body.system))<1e-10);
      for(const a of Object.values(mesh.geometry.attributes))assert.ok(a.array.every(Number.isFinite));
      const tall=[];
      for(let i=0;i<mesh.geometry.instanceCount;i++){
        const normal=new Vector3().fromBufferAttribute(iSite,i);
        assert.equal(iScale.getZ(i),terrainKind('gold',normal.toArray()));
        if(iScale.getW(i)!==6)continue;
        assert.ok(iRise.getX(i)>.244&&iScale.getX(i)>.095);
        tall.push(normal.dot(new Vector3(...goldCanyon.east))*body.radius);
      }
      assert.ok(tall.some(x=>x<-.39)&&tall.some(x=>x>.39));
      first??=tall;
      assert.deepEqual(tall,first);
    }
  }finally{terrain.dispose()}
});

test('coast and tread deposition follow the material, then reset on return to a legacy world',()=>{
  const rocket=createRocket(),ship=new Scene(),rig=createRig(flightGalaxy);
  ship.add(rocket.root);
  const stage=createGroundStage(flightGalaxy,rocket,ship);
  const tracks=stage.scene.children.find(o=>o.geometry?.attributes.deposit);
  const coast=[];
  try{
    rig.resize(640,360);
    for(const {id,normal,kind} of [...sites,satelliteTerrainSites.find(s=>s.id==='kiln')]){
      const b=flightGalaxy.find(b=>b.id===id);
      const s={position:b.position.map((x,i)=>x+normal[i]*contactRadius(b,normal)),
        velocity:[0,0,0],quaternion:[0,0,0,1],forward:normal,gear:1,landed:id,time:1,tick:120};
      const rover=deploy(s),car=rover.state;
      const run=(seconds,cmd)=>{
        for(let i=0;i<Math.round(seconds*hz);i++){rover.step(cmd);stage.step(car)}
      };
      run(.6,{drive:1,boost:true});
      const speed=car.speed;
      run(.18);
      coast.push(car.speed/speed);
      rig.center();rig.update(s,0,true);
      stage.update(s,rig,car,'low',false,false,true);
      assert.ok(tracks.count>=8&&tracks.count%2===0);
      const expected=id!=='gold'?0:kind-3;
      for(let i=0;i<tracks.count;i++)assert.equal(tracks.geometry.attributes.deposit.getX(i),expected);
      stage.reset();
      assert.equal(tracks.count,0);
    }
    assert.ok(coast[0]>.8&&coast[1]>.2&&coast[1]<.65&&coast[2]<.1);
  }finally{stage.dispose();rocket.dispose()}
});

test('element and orbit plates are distinct from fallback art and sample illustrations give no verdict',()=>{
  assert.notEqual(glyph('E1'),glyph('D1'));
  assert.notEqual(plate('E1'),plate('D1'));
  for(const id of ['E1','D1']){
    assert.doesNotMatch(glyph(id)+plate(id),/undefined|NaN|Infinity|纯金/);
    assert.notEqual(plate(id),plate('B1'));
  }
  const labels=new Set(sites.map(s=>grain({id:'gold',key:'sample:gold:'+s.kind},0).label));
  assert.equal(labels.size,3);
  for(const label of labels)assert.doesNotMatch(label,/黄金|纯金|含量/);
});
