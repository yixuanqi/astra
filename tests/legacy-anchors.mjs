import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {flightGalaxy,layoutId} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';

const safe='astra:safe:1';
const old=()=>JSON.parse(readFileSync(new URL('./fixtures/v0260-solved.json',import.meta.url),'utf8'));
const prior=flightGalaxy.filter(b=>b.id!=='diamond');
const body=id=>flightGalaxy.find(b=>b.id===id);

// Reproduce a real free-flight checkpoint captured in the v0.26 solver.
// The new world occupies a previously safe piece of interplanetary space.
function crossing(id,bodies){
  const sim=createFlightSession({...flightConfig,bodies,layoutId,
    position:body(id).position.slice(),velocity:[0,0,0]});
  sim.advance(7,()=>({mode:'manual',strafe:.005}));
  const [a]=sim.safeAnchors();
  assert.equal(a.kind,'recent');
  assert.ok(Math.hypot(...a.position.map((v,i)=>v-body(id).position[i]))<body(id).radius);
  return a;
}
function mixed(){
  const file=old(),[landed,orbit]=file.records[safe];
  file.records[safe]=[orbit,crossing('diamond',prior),landed];
  return file;
}
export {safe,old,prior,body,crossing,mixed};
