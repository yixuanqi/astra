import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bodies,expandLayout,layoutId} from '../src/catalog.mjs';
import {legacyBodies} from './fixtures.mjs';
import {flightConfig as config} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {firstContact} from '../src/recovery.mjs';

const reference=JSON.parse(readFileSync(new URL('../docs/v040/baseline.json',import.meta.url)));
const pos=objects=>Object.fromEntries(objects.map(b=>[b.id,b.position]));
const norm=p=>Math.hypot(...p);
const delta=(x,y)=>x.map((n,i)=>n-y[i]);

test('S01 / expand B1 from immutable offsets, retain angular and orbital scales',()=>{
  assert.equal(layoutId,'b1-01');
  const again=expandLayout();
  assert.deepEqual(again,bodies);
  const original=bodies.filter(b=>b.id!=='ochre');
  assert.deepEqual(pos(original),reference.candidate.positions);
  assert.equal(original.length,9);
  const rock=bodies.find(b=>b.id==='ochre');
  assert.deepEqual(rock.position,[-1214,456,-1725]);
  assert.deepEqual([rock.kind,rock.radius,rock.mu,rock.scanRange],['rock',8,5,45]);
  assert.equal(new Set(bodies.map(b=>b.group)).size,7);
  assert.deepEqual(pos(legacyBodies),reference.current.positions);
  assert.equal(firstContact(config.position,config.position,bodies),null);
  assert.equal(new Set(bodies.map(b=>b.id)).size,10);
  for(const [i,b] of bodies.entries()){
    assert.notEqual(again[i].position,b.position);
    const a=legacyBodies.find(a=>a.id===b.id);
    if (b.id!=='ochre') {
      assert.ok(a);
      for(const k of ['radius','mu','opticalRadius','period','axis','rings','obliquity','beamLength','diskTilt','diskRoll'])
      assert.deepEqual(b[k],a[k]);
    assert.equal(b.scanRange,b.id==='belt'?76:a.scanRange);
      assert.equal(b.audioRange??b.scanRange,a.scanRange);
    }
    for(const key of ['group','parent','companion','lightFrom']) if (b[key]) assert.ok(bodies.some(o=>o.id===b[key]));
    for(const other of bodies.slice(i+1)){
      const gap=norm(delta(b.position,other.position))-b.radius-other.radius;
      const planet=x=>['blue','rings','drift','ochre'].includes(x.id);
      assert.ok(gap>(planet(b)&&planet(other)?44:0));
    }
  }
  const sim=createFlightSession({...config,bodies});
  sim.advance(.8,()=>({scan:true}));
  assert.deepEqual(sim.snapshot().discoveries,['belt']);
});

test('S02 / exact fixed-direction direct approaches, first in-range tick and off-axis pulse flyby',()=>{
  assert.equal(config.cruiseSpeed,32);
  assert.equal(config.brakeAccel,13);
  for(const [id,min,max,cruise=true] of [['blue',6,10,false],['blue',3.5,5],['hole',10,15],
    ['drift',18,23],['rings',20,30],['dawn',35,50],['pulse',34,40]]){
    const target=bodies.find(b=>b.id===id);
    const command={aim:target.position,mode:'guided'};
    const sim=createFlightSession({...config,bodies});
    sim.advance(1.3,()=>command);
    Object.assign(command,{cruise,throttle:1});
    const s=sim.snapshot();
    let closest=Infinity,nearestTick,first,hit;
    for(let k=1;k<=90*config.stepHz;k++){
      sim.advance(1/config.stepHz,()=>command);
      sim.snapshot(s);
      if(s.contact){hit=k;break;}
      const d=norm(delta(s.position,target.position));
      if(d<=target.scanRange) first??=k;
      if(d<closest) {closest=d;nearestTick=k;}
    }
    const seconds=(hit??nearestTick)/config.stepHz;
    const result={id,cruise,hit,seconds,first,nearestTick,gap:closest-target.radius,kind:s.contact?.kind};
    console.log('S02',JSON.stringify(result));
    assert.ok(first>0 && seconds>=min && seconds<=max,JSON.stringify(result));
    if(id==='pulse') {
      assert.ok(!s.contact && !s.recoveries && result.gap>0 && result.gap<5);
    } else assert.equal(s.contact?.id,id);
  }
});

test('S04 / direct guided touchdown from B1 does not require orbit insertion',()=>{
  for(const id of ['blue','drift','ochre']) {
    const sim=createFlightSession({...config,bodies});
    const input={mode:'guided',burn:true,maneuver:{kind:'land',id,direction:1,height:4}};
    sim.advance(id==='blue'?14:id==='ochre'?103:40,()=>input);
    const arrival=sim.snapshot();
    assert.equal(arrival.landed,id);
    assert.equal(arrival.recoveries,0);
    assert.ok(arrival.contact.normalSpeed<.5);
  }
});
