import assert from 'node:assert/strict';
import {flightGalaxy,systemAt} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';
import {openBackup} from '../src/backup.mjs';
import {satelliteFieldSites} from '../src/field-research.mjs';
import {surfaceHeading} from '../src/rover.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer} from '../src/orbit.mjs';
import {createOrbitRecorder} from '../src/gold-orbit.mjs';
import {flightConfig} from '../src/tuning.mjs';

const account=r=>[r.earned,r.spent,r.balance];
const sites=id=>satelliteFieldSites.filter(s=>s.id===id);
const frame=({id,normal})=>({id,normal,forward:surfaceHeading(normal),phase:'drive',tick:60});
const scan=id=>({id,position:[0,0,0],tick:60});
function memory(initial){
  const db=new Map(initial);
  const storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)});
  const backup=()=>openBackup({storage,events:{}});
  function load(text){
    const b=backup(),view=b.preview(text);
    b.confirm();b.dispose();
    return view;
  }
  function play(){
    const d=createDiscovery(flightGalaxy,storage,{});
    const r=createResearch(d,storage,{},null);
    return {d,r,m:r.metals};
  }
  return {db,load,play,backup};
}
function pair({r,d},site){
  const f=frame(site);
  const gain=d.sample(f);
  r.collectField(f);
  const second=r.surveyField(f,65);
  assert.ok(r.field(site.key).paired);
  if(['gold','diamond'].includes(site.id))assert.equal(gain+second.points,0);
}

const captures=new Map();
function orbits(id){
  if(captures.has(id))return captures.get(id);
  const pilot=createOrbitComputer(flightGalaxy),recorder=createOrbitRecorder();
  const b=flightGalaxy.find(b=>b.id===id);
  const sim=createFlightSession({...flightConfig,bodies:flightGalaxy,velocity:[0,0,0],position:systemAt(b.position).position});
  const result=[4,12].map(height=>{
    const maneuver={kind:'orbit',height,id,direction:id==='gold'?1:-1};
    for(let i=0;i<320;i++){
      sim.advance(12/flightConfig.stepHz,()=>({mode:'explore',maneuver}));
      if(pilot.read(sim.snapshot(),maneuver).stable)break;
    }
    sim.advance(4,(_,s)=>{recorder.observe(s);return {}});
    const capture=recorder.capture(id,sim.snapshot());
    assert.ok(capture.ok,capture.message);
    return capture.record;
  });
  captures.set(id,result);
  return result;
}

export {account,sites,frame,scan,memory,pair,orbits};
