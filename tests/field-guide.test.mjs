import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer} from '../src/orbit.mjs';
import {contactRadius} from '../src/recovery.mjs';
import {terrainSites,reliefHeight,legacyReliefHeight} from '../src/relief.mjs';
import {surfaceHeading} from '../src/rover.mjs';
import {section,groundDistance,createFieldGuide} from '../src/field-guide.mjs';

const sim=opts=>createFlightSession({...flightConfig,bodies,...opts});
const command=plan=>()=>({mode:'guided',burn:true,maneuver:plan});
const db=()=>{
  const map=new Map();
  return ()=>({getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)});
};
const frame=site=>({...site,phase:'drive',forward:surfaceHeading(site.normal,[0,1,0])});
function check(s,b,site){
  assert.equal(s.landed,b.id);
  assert.equal(s.recoveries,0);
  assert.equal(s.contact.kind,'land');
  const v=s.position.map((x,i)=>x-b.position[i]),n=v.map(x=>x/Math.hypot(...v));
  assert.ok(groundDistance(b.id,n,site.normal)<.002,site.name);
  assert.ok(Math.abs(contactRadius(b,n)-Math.hypot(...v))<1e-7);
}

for(const id of ['blue','drift','ochre']){
  const sites=terrainSites.filter(s=>s.id===id),b=bodies.find(x=>x.id===id);
  test(id+' reaches all marked locations via continuous flight and settles without another launch',()=>{
    const craft=sim(),computer=createOrbitComputer(bodies);
    for(const site of sites){
      const prior=craft.snapshot();
      const plan={kind:'land',id,height:4,direction:1,site:site.normal};
      if(prior.landed)plan.from=prior.position.slice();
      const start=computer.read(prior,plan);
      assert.ok(start.siteRange>0);
      assert.equal(!!start.transferring,!!prior.landed);
      const cmd=command(plan);
      craft.advance(.25,cmd);
      const moving=craft.snapshot();
      assert.ok(!moving.landed);
      assert.ok(Math.hypot(...moving.position.map((x,i)=>x-prior.position[i]))<.5);
      craft.advance(prior.landed?26:126,cmd);
      const s=craft.snapshot();
      check(s,b,site);
      craft.advance(2,cmd);
      assert.deepEqual(craft.snapshot().position,s.position);
      assert.equal(craft.snapshot().piloting,false);
      assert.equal(computer.read(s,plan).phase,'已着陆');
    }
  });
  test(id+' restores the actual v0.11 pad and rejects nearby invented positions',()=>{
    const p=sites.find(t=>Math.abs(legacyReliefHeight(id,t.normal)-reliefHeight(id,t.normal))>.001);
    assert.ok(p);
    const ship=sim(),n=p.normal;
    ship.advance(130,command({id,kind:'land',site:n}));
    const anchor=ship.safeAnchors().find(a=>a.kind==='landed');
    assert.ok(anchor);
    const position=anchor.normal.map((x,i)=>b.position[i]+x*(contactRadius(b)+legacyReliefHeight(id,anchor.normal)));
    const restored=sim({anchors:[{...anchor,position}]});
    assert.ok(restored.recoverRecent());
    assert.ok(Math.hypot(...restored.snapshot().position.map((x,i)=>x-anchor.position[i]))<1e-6);
    position[0]+=.003;
    assert.equal(sim({anchors:[{...anchor,position}]}).recentSafe(),null);
  });
}

test('a paused or manually overridden burn never steers a landmark transfer',()=>{
  const site=terrainSites[0],plan={kind:'land',id:site.id,site:site.normal};
  for(const command of [{mode:'guided',burn:false},{mode:'manual',burn:true},{mode:'guided',burn:true,brake:true}]){
    const craft=sim();
    craft.advance(.5,()=>({...command,maneuver:plan}));
    assert.equal(craft.snapshot().piloting,false);
  }
});
test('geodesic sections store calibrated data, coalesce repeats and preserve crossing directions',()=>{
  const storage=db(),guide=createFieldGuide(storage);
  for(const site of terrainSites){
    const s=frame(site),first=guide.measure(s);
    assert.equal(first.profile.length,121);
    assert.equal(first.title,site.name);
    assert.equal(first.kind,site.kind);
    assert.equal(first.profile[60],reliefHeight(site.id,site.normal));
    assert.ok(first.high-first.low>.002);
    assert.deepEqual(first,guide.measure(s));
    const [x,y,z]=s.normal,[a,b,c]=s.forward;
    const other=guide.measure({...s,forward:[y*c-z*b,z*a-x*c,x*b-y*a]});
    assert.notDeepEqual(first.profile,other.profile);
    assert.equal(guide.measure({...s,dive:{depth:1}}),null);
    assert.equal(guide.measure({...s,phase:'return'}),null);
  }
  assert.equal(guide.entries.length,terrainSites.length*2);
  assert.deepEqual(createFieldGuide(storage).entries,guide.entries);
});
test('invalid frames and storage failures do not create fictional survey readings',()=>{
  for(const n of [[],[NaN,1,0],[1,0,0],null])assert.equal(section({id:'blue',normal:n,forward:[1,0,0]}),null);
  const guide=createFieldGuide(()=>{throw Error('privacy')});
  assert.ok(guide.measure(frame(terrainSites[0])));
  assert.equal(guide.entries.length,1);
  assert.equal(guide.persistent,false);
});
