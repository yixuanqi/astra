import test from 'node:test';
import assert from 'node:assert/strict';
import {flightGalaxy,flightSystems,systemAt} from '../src/catalog.mjs';
import {createGravity} from '../src/orbit.mjs';
import {verifyLandings} from './expansion-flight.mjs';

verifyLandings({id:'diamond',host:'gx05',parent:'gx05a',serial:'023',offset:[-5,60,54]});

test('W1 / only the G05 berth senses the new mass, with the expected inverse-square pull',t=>{
  const before=flightGalaxy.filter(b=>b.id!=='diamond'),body=flightGalaxy.find(b=>b.id==='diamond');
  const prior=createGravity(before),current=createGravity(flightGalaxy);
  for(const s of flightSystems){
    const a=[],b=[];
    prior(s.position,a);
    current(s.position,b);
    if(s!==systemAt(body.position)){
      assert.deepEqual(b,a,s.id);
      continue;
    }
    const offset=body.position.map((x,i)=>x-s.position[i]),r=Math.hypot(...offset);
    const added=b.map((x,i)=>x-a[i]);
    offset.forEach((x,i)=>assert.ok(Math.abs(added[i]-x*body.mu/r**3)<1e-14));
    t.diagnostic(JSON.stringify({berth:s.id,added,acceleration:Math.hypot(...added)}));
  }
});
