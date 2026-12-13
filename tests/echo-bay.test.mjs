import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createRover,roverConfig,surfaceRegion} from '../src/rover.mjs';
import {bayNormal,bayReading,bayReefs,echoBayNormal,bayRight,bayForward} from '../src/echo-bay.mjs';
import {eachFormation} from '../src/landforms.mjs';

const blue=bodies.find(b=>b.id==='blue');
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b);
function deploy(ship) {
  const rover=createRover(bodies,()=>({getItem:()=>null,setItem:()=>{}}));
  assert.ok(rover.deploy(ship));
  for(let i=0;i<roverConfig.transferSeconds*flightConfig.stepHz;i++)rover.step();
  assert.equal(rover.state.phase,'drive');
  return rover;
}
function dock(rover) {
  assert.ok(rover.recall());
  for(let i=0;i<20*flightConfig.stepHz && rover.state;i++)rover.step();
  assert.equal(rover.state,null);
}

test('bay coordinates align with a stable sill, upwelling and two independent sample regions',()=>{
  const sites=new Set();
  for(const [x,y] of [[-.22,-.22],[0,-.36],[0,.13],[0,.28],[0,.48],[0,.71],[0,.87]]) {
    const n=bayNormal(x,y),read=bayReading(n);
    close(read.x,x);close(read.y,y);close(Math.hypot(...n),1);
    assert.ok(read.inBay);
    sites.add(surfaceRegion('blue',n).zone);
  }
  assert.ok(sites.size>=2);
  const shallow=bayReading(bayNormal(0,0));
  const plume=bayReading(bayNormal(0,.13));
  const deep=bayReading(bayNormal(0,.5));
  assert.ok(plume.speed>shallow.speed+1);
  assert.ok(deep.depth-shallow.depth>30);
  assert.equal(bayReading(bayNormal(0,.28)).label,'海床陡坎');
  assert.equal(bayReading(bayNormal(0,.65)).label,'海蚀拱门');
  assert.equal(bayReading(bayNormal(0,.87)).label,'海沟口');
  assert.equal(bayReading(echoBayNormal.map(v=>-v)).inBay,false);
});

test('current vectors are tangent and instruments read valid depths globally',()=>{
  const out={};
  for(let i=-200;i<=200;i++) {
    const n=[Math.sin(i)*Math.cos(.23*i),Math.sin(.23*i),Math.cos(i)*Math.cos(.23*i)];
    const data=bayReading(n,out);
    close(Math.hypot(...data.flow),1);
    close(dot(n,data.flow),0);
    assert.ok(data.speed>=.3 && data.speed<=2.1);
    assert.ok(data.depth>=8 && data.depth<=76);
    assert.ok(data.current>=0 && data.current<=1);
    assert.ok(surfaceRegion('drift',n).thickness>0);
  }
});

test('real descents reach a clear route through the arch and return without a forced recall',()=>{
  for(const [wait,mode] of [[0,'guided'],[3,'explore'],[12,'guided'],[20,'explore']]) {
    const sim=createFlightSession({...flightConfig,bodies});
    sim.advance(wait);
    sim.advance(20,()=>({mode,burn:true,maneuver:{id:'blue',kind:'land',height:4,direction:1}}));
    const rover=deploy(sim.snapshot()), s=rover.state;
    const initial=bayReading(s.normal);
    assert.ok(initial.inBay && initial.y<0 && Math.abs(initial.x)<.01);
    const seen=new Set();
    for(let i=0;i<flightConfig.stepHz*6;i++){
      rover.step({drive:1});
      seen.add(s.feature);
      assert.equal(s.contact,null);
    }
    for(const name of ['上涌流带','海床陡坎','海蚀拱门','海沟口'])
      assert.ok(seen.has('回声湾 · '+name),mode+' '+name);
    assert.ok(bayReading(s.normal).x>.02,'flow should affect steering');
    for(let i=0;i<flightConfig.stepHz;i++)rover.step({brake:true});
    const stopped=s.normal.slice();
    for(let i=0;i<flightConfig.stepHz;i++)rover.step();
    assert.deepEqual(s.normal,stopped);
    dock(rover);
  }
});

test('reef footprints block a boat, clear the launch pad, and preserve both arch supports together',()=>{
  const found=[];
  eachFormation(blue,echoBayNormal,null,1,(x,y,z,r,id,kind)=>found.push({x,y,z,r,id,kind}));
  for(const reef of bayReefs){
    assert.ok(found.some(f=>f.id===reef.id && f.kind===reef.kind));
    eachFormation(blue,reef.normal,reef.normal,.4,(x,y,z,r,id)=>assert.notEqual(id,reef.id));
  }
  // Aim straight across the lagoon at the tower in the lee of the current.
  const rock=bayReefs.find(reef=>reef.kind===4 && reef.normal[0]<bayNormal(0,-.2)[0] && dot(reef.normal,bayRight)>.05);
  const target=bayReading(rock.normal);
  const home=bayNormal(target.x-.38,target.y);
  const ship={landed:'blue',position:home.map((v,i)=>blue.position[i]+v*(blue.radius+.04)),forward:rock.normal};
  const rover=deploy(ship);
  for(let i=0;i<flightConfig.stepHz*3;i++)rover.step({drive:1});
  assert.equal(rover.state.contact?.id,rock.id);
  assert.ok(rover.state.range<.38);
  assert.ok(dot(rover.state.forward,bayRight)>.9);
  close(dot(bayRight,bayForward),0);
  dock(rover);
});
