import assert from 'node:assert/strict';
import test from 'node:test';
import {PerspectiveCamera,Vector3} from 'three';
import {galaxy} from '../src/catalog.mjs';
import {allTerrainSites,reliefHeight,reliefNormal} from '../src/relief.mjs';
import {eachFormation} from '../src/landforms.mjs';
import {createTerrain} from '../src/terrain.mjs';
import {createWorld} from '../src/world.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createJournal} from '../src/journal.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createRover} from '../src/rover.mjs';
import {createMechanics} from '../src/mechanics.mjs';
import {flightConfig} from '../src/tuning.mjs';

const body=id=>galaxy.find(b=>b.id===id);
const worlds=['amber','prism'];
const sites=allTerrainSites.filter(s=>worlds.includes(s.id));
const center=b=>new Vector3().fromArray(b.position);
const star=b=>center(body(b.system)).sub(center(b)).normalize();
const renderer={getDrawingBufferSize:v=>v.set(960,540)};
const camera=new PerspectiveCamera(56,16/9,.006,8000);
const storage=()=>({getItem:()=>null,setItem(){}});

test('passage over Prism and both single stars never claims the local aurora or binary measurements',()=>{
  const discovery=createDiscovery(galaxy,storage,{});
  const journal=createJournal(galaxy,storage,entry=>discovery.observe(entry));
  for(const id of ['cinder','frost','prism','drift']){
    const b=body(id),axis=new Vector3(...(b.axis??[0,1,0])).normalize();
    const tangent=axis.clone().cross(new Vector3(1,0,0)).normalize();
    const n=axis.multiplyScalar(.78).addScaledVector(tangent,Math.sqrt(1-.78**2));
    const position=center(b).addScaledVector(n,b.radius+.81).toArray();
    const sim=createFlightSession({...flightConfig,bodies:galaxy,position,velocity:[0,0,0]});
    sim.advance(.10);
    const s=sim.snapshot();
    assert.equal(s.recoveries,0);
    assert.equal(s.fields.stream.seenTick,0);
    assert.equal(s.fields.eclipse.seenTick,0);
    assert.equal(s.fields.aurora.seenTick>0,id==='drift');
    if(b.kind==='star')assert.ok(s.environment.heat>.9);
    journal.sample(s);
    assert.equal(discovery.points,id==='drift'?8:0);
  }
  assert.deepEqual(journal.observations.map(r=>[r.id,r.kind]),[['drift','aurora']]);
});

test('touchdown, ramp contact, sampling and rolling sounds agree on each remote surface',()=>{
  const param=()=>({setTargetAtTime(v){assert.ok(Number.isFinite(v));}});
  const node=()=>({gain:param(),pan:param(),playbackRate:param(),connect:n=>n,start(){},stop(){}});
  const ctx={currentTime:0,createGain:node,createStereoPanner:node,createBufferSource:node,
    createBuffer:()=>({copyToChannel(){}})};
  const ground={amber:['rock','sand','dune','wall','salt'],prism:['frost','sheet','ice','crystal','well']};
  for(const id of worlds){
    const b=body(id),n=sites.find(s=>s.id===id&&s.kind===2).normal;
    const position=center(b).addScaledVector(new Vector3(...n),b.radius+reliefHeight(id,n)+.04).toArray();
    const ship={position,tick:0,recoveries:0,engine:[0,0,0],forward:[1,0,0],records:[],gear:1,strafe:0};
    const events=[],sound=createMechanics(ctx,node(),n=>n,()=>{},cue=>events.push(cue));
    const rover=createRover(galaxy,storage);
    function drive(ticks,command){
      for(let i=0;i<ticks;i++){
        rover.step(command);
        ctx.currentTime+=1/flightConfig.stepHz;
        ship.tick++;
        if(i%6===5||i===ticks-1)sound.update(ship,rover.state);
      }
    }
    try{
      sound.update(ship);
      ship.tick++;ship.landed=id;
      sound.update(ship);
      assert.ok(rover.deploy(ship));
      sound.update(ship,rover.state);
      drive(5*flightConfig.stepHz,{});
      drive(3*flightConfig.stepHz,{scan:true});
      const medium=id==='amber'?'rock':'ice';
      assert.deepEqual(events.filter(k=>/Land$|Touch$|Sample$/.test(k)),['Land','Touch','Sample'].map(k=>medium+k));
      drive(40,{drive:1});
      assert.equal(sound.metrics.mechGround,ground[id][rover.state.zone]);
      assert.ok(sound.metrics.mechGround);
    }finally{sound.dispose();}
  }
});

test('both stellar discs and coronae resolve near the planets and share a host direction with the surface',()=>{
  const world=createWorld(galaxy);
  try{
    for(const id of worlds){
      const b=body(id),host=body(b.system);
      camera.position.copy(center(b)).addScaledVector(star(b),b.radius+2);
      world.update(14,{position:camera.position.toArray()},'high',true,camera);
      world.scene.onBeforeRender(renderer,world.scene,camera);
      const sun=world.scene.getObjectByName(host.id);
      assert.ok(sun.visible && sun.children.length>=2);
      assert.deepEqual(sun.position.toArray(),host.position);
      assert.equal(sun.children[0].scale.x,host.radius);
      const surface=world.scene.getObjectByName(id);
      const terrain=world.scene.getObjectByName(id+'-relief');
      assert.ok(surface.visible && terrain.visible);
      assert.equal(surface.material.defines.REMOTE,1);
      const u=surface.material.uniforms;
      assert.ok(u.uSun.value.distanceTo(star(b))<1e-10);
      assert.equal(u.uRock.value,id==='amber');
      assert.equal(u.uWeatherTime.value,14);
      assert.equal(terrain.material.uniforms.uEye,u.uEye);
      assert.equal(terrain.material.uniforms.uSun,u.uSun);
      world.update(19,{position:camera.position.toArray()},'low',false,camera);
      assert.equal(u.uWeatherTime.value,14);
    }
  }finally{world.dispose();}
});

test('remote terrain keeps local camera precision at six sites and merges back to the orbital sphere',()=>{
  const world=createWorld(galaxy);
  try{
    assert.equal(sites.length,6);
    for(const {id,normal,kind} of sites){
      const b=body(id),n=new Vector3(...normal),h=reliefHeight(id,normal);
      const tile=world.scene.getObjectByName(id+'-relief');
      const g=tile.geometry;
      for(const tier of ['high','low']){
        camera.position.copy(center(b)).addScaledVector(n,b.radius+h+.04);
        world.update(0,{},tier,false,camera);
        world.scene.onBeforeRender(renderer,world.scene,camera);
        assert.ok(tile.visible && g.drawRange.count>0);
        assert.ok(Math.abs(tile.material.uniforms.uEye.value.length()-b.radius-h-.04)<1e-9);
        const {position,region}=g.attributes;
        const point=new Vector3();
        let min=Infinity,weight=0;
        for(let k=0;k<g.drawRange.count;k++){
          const i=g.index.getX(g.drawRange.start+k);
          point.fromBufferAttribute(position,i);
          const delta=point.normalize().distanceTo(n);
          if(delta<min){min=delta;weight=region.getComponent(i,kind-1);}
        }
        assert.ok(min*b.radius<.01 && weight>.99,id+' '+kind+' '+tier);
      }
      camera.position.copy(center(b)).addScaledVector(n,b.radius*50);
      world.update(0,{},'high',false,camera);
      world.scene.onBeforeRender(renderer,world.scene,camera);
      assert.ok(!tile.visible && world.scene.getObjectByName(id).visible);
    }
  }finally{world.dispose();}
});

test('yardangs and six-sided crystal clusters follow the collision positions and do not survive a world change',()=>{
  const field=createTerrain(galaxy);
  const geo=name=>field.root.children.find(m=>m.geometry.name===name).geometry;
  try{
    for(const {id,normal} of sites){
      const b=body(id),marks=[];
      eachFormation(b,normal,normal,2.04,(x,y,z,r,seed,kind)=>{
        if(kind===6)marks.push({n:[x,y,z],r});
      });
      assert.ok(marks.length);
      for(const tier of ['low','high']){
        field.update(b,normal,normal,5,tier);
        const mesh=geo(id==='amber'?'yardang':'geode');
        assert.equal(geo(id==='amber'?'geode':'yardang').instanceCount,0);
        assert.equal(mesh.instanceCount,marks.length);
        const {iSite,iSlope,iRise,iAxis}=mesh.attributes;
        for(const [i,{n,r}] of marks.entries()){
          assert.ok(new Vector3().fromBufferAttribute(iSite,i).distanceTo(new Vector3(...n))<1e-6);
          assert.ok(new Vector3().fromBufferAttribute(iSlope,i).distanceTo(new Vector3(...reliefNormal(id,n)))<1e-6);
          assert.ok(Math.abs(iAxis.getW(i)-r)<1e-6);
          assert.ok(Math.abs(iRise.getX(i)-reliefHeight(id,n))<1e-6);
        }
        for(const m of field.root.children){
          assert.ok(m.geometry.instanceCount<=m.geometry.attributes.iSite.count);
          if(m.material.uniforms.sun)assert.ok(m.material.uniforms.sun.value.distanceTo(star(b))<1e-9);
        }
      }
    }
    field.update(body('blue'),[0,1,0],[0,1,0],7,'high');
    assert.equal(geo('yardang').instanceCount+geo('geode').instanceCount,0);
  }finally{field.dispose();}
});
