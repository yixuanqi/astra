// Run in the v0.3.0 tree with a copy of this file, or pass that checkout as argv[2].
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root = process.argv[2] ? pathToFileURL(resolve(process.argv[2])+'/') : new URL('../../',import.meta.url);
const {createFlightSession} = await import(new URL('src/flight.mjs',root));
const {bodies} = await import(new URL('src/catalog.mjs',root));
const {flightConfig} = await import(new URL('src/tuning.mjs',root));
const {version} = JSON.parse(readFileSync(new URL('package.json',root),'utf8'));
const stats = s => ({tick:s.tick,position:s.position,velocity:s.velocity,forward:s.forward,recoveries:s.recoveries});
const runs = [30,60,120].map(hz=>{
  const sim=createFlightSession({...flightConfig,bodies});
  for(let i=0;i<5*hz;i++) sim.advance(1/hz,k=>({throttle:k<200?1:0,yaw:k>=200&&k<310?.28:0,brake:k>=540}));
  return stats(sim.snapshot());
});
for(const run of runs) assert.deepEqual(run,runs[0]);
const shot=createFlightSession({velocity:[0,0,-1200],bodies:[
  {id:'far',position:[0,0,-6],radius:1},{id:'near',position:[0,0,-3],radius:1},
]});
shot.advance(.1,()=>({throttle:1}));
const hit=shot.snapshot();
console.log(JSON.stringify({version,stepHz:flightConfig.stepHz,positions:Object.fromEntries(bodies.map(b=>[b.id,b.position])),
  rates:[30,60,120],flight:runs[0],sweep:{...stats(hit),contact:hit.contact??null}},null,2));
