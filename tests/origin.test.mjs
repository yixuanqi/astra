import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {flightGalaxy} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';
import {fieldSites} from '../src/field-research.mjs';
import {icePrefix} from '../src/ice-core.mjs';
import {microPrefix} from '../src/micro.mjs';
import {createRover,surfaceHeading} from '../src/rover.mjs';
import {originDepths,originKeys as keys,originProfile,originRange} from '../src/origin.mjs';

const centre=fieldSites.find(s=>s.key==='drift:4').normal;
const planet=flightGalaxy.find(b=>b.id==='drift');
const lights=['light','dark'];
const good=result=>assert.ok(result.ok,result.message);
const refused=result=>assert.equal(result.ok,false,result.message);
const ledger=r=>[r.earned,r.spent,r.balance];

function pose(distance=.20){
  const a=distance/planet.radius,tangent=surfaceHeading(centre);
  const normal=centre.map((x,i)=>x*Math.cos(a)+tangent[i]*Math.sin(a));
  return {id:'drift',phase:'drive',normal,forward:surfaceHeading(normal),speed:0,turn:0,tick:120};
}

function archive(name='linked'){
  const {records}=JSON.parse(readFileSync(new URL('fixtures/v0290-'+name+'.json',import.meta.url),'utf8'));
  const db=new Map(Object.entries(records).map(([k,v])=>[k,JSON.stringify(v)]));
  let refusal;
  const storage=()=>({
    getItem:k=>db.get(k)??null,
    setItem(k,v){if(k===refusal)throw Error('quota');db.set(k,v)},
    removeItem:k=>db.delete(k)
  });
  function open(events={}){
    return createResearch(createDiscovery(flightGalaxy,storage,events),storage,events,null);
  }
  return {open,db,refuse:k=>{refusal=k}};
}
function study(r,choice='depth'){
  const a=r.origin;
  good(a.predict(choice));good(a.take(pose()));
  for(const d of [6,10,0])good(a.inspect(d,500+d,lights));
  return a;
}

test('N7 / no side bore from centre-only evidence, no prior choice from chapter one',()=>{
  const store=archive('solved'),r=store.open(),a=r.origin,before=new Map(store.db);
  assert.ok(r.ice.file.linked&&r.ancient.file.solved);
  assert.deepEqual(a.file,{plan:null,bore:null,views:[],ready:false,solved:false});
  for(const choice of [null,undefined,0,'kin','deposit','Depth',{},[]])refused(a.predict(choice));
  refused(a.take(pose()));
  refused(a.inspect(10,100,lights));
  refused(a.verify('band'));
  assert.deepEqual(store.db,before);
  for(const key of ['mark','case','core:3','view:10']){
    const partial=archive();
    partial.db.delete(icePrefix+key);
    const o=partial.open().origin;
    refused(o.predict('band'));
    refused(o.take(pose()));
    assert.ok(!partial.db.has(keys.plan));
  }
});

test('N7 / closed distance window and stopped rover require a real pose at the plateau',()=>{
  const {open}=archive(),a=open().origin;
  good(a.predict('band'));
  assert.equal(originRange(null),null);
  assert.equal(originRange({...pose(),id:'ochre'}),null);
  for(const d of [.14,.2,.26]){
    assert.ok(Math.abs(originRange(pose(d))-d)<1e-12);
    assert.ok(a.at(pose(d)));
  }
  for(const d of [0,.09,.139999,.260001,.29,1])refused(a.take(pose(d)));
  for(const patch of [{id:'blue'},{phase:'return'},{phase:'deploy'},{phase:'recall'},{dive:{}},
    {turn:1e-7},{speed:-.001},{slip:.001},{tick:-1},{tick:1.2},{tick:Infinity},
    {normal:[1,1,1]},{forward:[NaN,0,1]},{forward:pose().normal},{forward:[0,0,0]}]){
    const car={...pose(),...patch};
    assert.equal(a.at(car),false);
    refused(a.take(car));
  }
  assert.equal(a.file.bore,null);
  const car=pose(.14),normal=car.normal.slice();
  good(a.take(car));
  car.normal[0]=0;
  assert.deepEqual(a.file.bore.normal,normal);
  assert.throws(()=>{a.file.bore.forward[0]=0},TypeError);
  assert.throws(()=>{a.file.bore.signature.push(1)},TypeError);
});

test('N7 / drive, coast and brake using real rover steps before sampling a second location',()=>{
  const {open}=archive(),r=open(),a=r.origin;
  const car=createRover(flightGalaxy,()=>null);
  assert.ok(car.deploy({landed:planet.id,tick:50,forward:surfaceHeading(centre),
    position:centre.map((v,i)=>planet.position[i]+v*(planet.radius+.04))}));
  good(a.predict('depth'));
  for(let i=0;i<600;i++)car.step({});
  assert.equal(car.state.phase,'drive');
  refused(a.take(car.state));
  for(let i=0;i<90;i++)car.step({drive:1});
  assert.ok(originRange(car.state)>.14&&originRange(car.state)<.26);
  refused(a.take(car.state));
  for(let i=0;i<60;i++)car.step({brake:true});
  const parked=structuredClone(car.state);
  good(a.take(car.state));
  assert.deepEqual(car.state,parked);
  const {bore}=a.file;
  assert.ok(Math.abs(originRange(bore)-.175745)<1e-5);
  assert.equal(bore.tick,parked.tick);
  assert.deepEqual(bore.forward,parked.forward);
  assert.deepEqual(bore.normal,parked.normal);
  car.recall();car.step({});
  assert.deepEqual(open().origin.file.bore,bore);
});

test('N7 / revision before drilling is allowed, after drilling keep the prediction and correct the interpretation',()=>{
  const {db,open}=archive('solved'),r=open(),a=r.origin,before=ledger(r);
  good(a.predict('band'));good(a.predict('depth'));
  assert.equal(open().origin.file.plan.choice,'depth');
  good(a.take(pose()));
  refused(a.predict('band'));
  const {bore}=a.file;
  assert.deepEqual([bore.reference,bore.band,bore.signature],[10,6,[1,3,1]]);
  assert.equal(bore.plan.choice,'depth');
  assert.deepEqual(bore.plan.basis,r.ice.file.views);
  assert.equal(a.file.views.length,0);
  assert.equal(a.file.ready,false);
  for(const [d,t,lights] of [[6,0,[]],[6,0,['dark']],[6,1,['dark','dark']],[6,1,['light','other']],
    [0,1,['light','dark','dark']],[10,-1,['light','dark']],[3,1,['light','dark']],['6',1,['light','dark']]])
    refused(a.inspect(d,t,lights));
  good(a.inspect(6,50,['dark','light']));
  good(a.inspect(10,51,lights));
  assert.match(a.verify('band').message,/表面/);
  good(a.inspect(0,52,lights));
  assert.ok(a.file.ready);
  for(const choice of ['depth','kin','inconclusive','invalid',null])refused(a.verify(choice));
  assert.ok(!a.file.solved&&!db.has(keys.case));
  good(a.verify('band'));
  const after=new Map(db);
  good(a.take(pose(.25)));good(a.predict('depth'));
  for(const d of originDepths)good(a.inspect(d,750,lights));
  good(a.verify('band'));
  assert.deepEqual(db,after);
  assert.deepEqual(ledger(open()),before);
  const replay=open();
  assert.ok(replay.origin.file.solved&&replay.ancient.file.solved);
  assert.equal(replay.origin.file.plan.choice,'depth');
  assert.deepEqual(replay.origin.file.bore,bore);
});

test('N7 / dual-light reads are independent of which prediction the pilot saved',()=>{
  const a=study(archive().open(),'band'),b=study(archive().open(),'depth');
  assert.deepEqual(a.file.views,b.file.views);
  assert.deepEqual(a.file.views.map(v=>[v.depth,v.rings,v.groups]),[[0,2,0],[6,4,3],[10,3,0]]);
  assert.equal(originProfile(14),null);
  for(const o of [a,b]){
    assert.match(o.verify('depth').message,/10 m.*6 m/);
    assert.match(o.verify('kin').message,/不能证明/);
    good(o.verify('band'));
  }
});

test('N7 / missing off-world control withdraws only the interpretation and cannot later restore it by itself',()=>{
  for(const slot of ['control:0','sand:0','sample:blue:4:2','sample:blue:4:5']){
    const {open,db}=archive();
    const o=study(open());
    good(o.verify('band'));
    const sample=microPrefix+slot,last=db.get(sample),link=db.get(icePrefix+'link');
    assert.ok(last&&link);
    db.delete(sample);
    const changed=open();
    assert.ok(!changed.ice.file.linked&&changed.origin.file.ready&&!changed.origin.file.solved);
    assert.equal(db.has(keys.case),false);
    db.set(sample,last);
    const restored=open();
    assert.ok(restored.origin.file.ready&&!restored.origin.file.solved);
    assert.ok(restored.ice.file.linked);
    good(restored.origin.verify('band'));
  }
});

test('N7 / one invalid side slide cannot poison its neighbours or automatically reinstate a verdict',()=>{
  const {open,db}=archive(),o=study(open());
  good(o.verify('band'));
  const raw=JSON.parse(db.get(keys.view0));
  raw.groups=3;
  db.set(keys.view0,JSON.stringify(raw));
  const replay=open().origin;
  assert.deepEqual(replay.file.views.map(v=>v.depth),[6,10]);
  assert.equal(replay.file.ready,false);
  assert.ok(db.has(keys.view0+':damaged')&&!db.has(keys.case));
  good(replay.inspect(0,500,lights));
  assert.ok(open().origin.file.ready&&!open().origin.file.solved);
  good(open().origin.verify('band'));
});

test('N7 / cross-tab race preserves the first valid bore and rejects stale prediction and stale slides',()=>{
  const {open,db}=archive();
  const left=open().origin,right=open().origin;
  good(left.predict('band'));
  assert.match(right.take(pose()).message,/已更新/);
  good(right.predict('depth'));
  assert.match(left.take(pose()).message,/已更新/);
  good(left.take(pose(.18)));
  assert.match(right.take(pose(.21)).message,/已更新/);
  assert.deepEqual(left.file.bore,right.file.bore);
  db.delete(keys.bore);
  assert.match(right.inspect(0,500,lights).message,/已更新/);
  assert.ok(!right.file.bore&&!db.has(keys.view0));
  assert.ok(right.file.plan);
});

test('N7 / local hypotheses are available before the cross-world link, including after a cold reopen',()=>{
  const {open}=archive('ice'),r=open(),before=ledger(r);
  const o=study(r);
  assert.ok(r.ice.file.solved&&!r.ice.file.linked);
  assert.match(o.verify('band').message,/水样.*细砂.*气泡/);
  const cold=open();
  assert.ok(cold.origin.file.ready&&!cold.origin.file.solved);
  assert.deepEqual(ledger(cold),before);
});

test('N7 / quota failure isolates transient records, while external control withdrawal still invalidates the verdict',()=>{
  for(const key of Object.values(keys)){
    const {open,db,refuse}=archive();
    refuse(key);
    const r=open(),o=study(r);
    assert.match(o.verify('band').message,/仅本次会话/);
    assert.ok(o.file.solved&&!r.persistent);
    assert.ok(!db.has(key)&&!db.has(keys.case));
    const cold=open();
    assert.equal(cold.origin.file.solved,false);
    db.delete(microPrefix+'control:0');
    refused(o.verify('band'));
    assert.equal(o.file.solved,false);
    assert.ok(o.file.ready);
  }
});

test('N7 / a failed centre re-mark does not erase a different tab’s durable comparison',()=>{
  const {open,refuse}=archive();
  const r=open(),o=study(r);
  good(o.verify('band'));
  refuse(icePrefix+'mark');
  good(r.ice.mark(6));
  assert.equal(o.file.plan,null);
  assert.equal(o.file.solved,false);
  assert.ok(!r.persistent&&open().origin.file.solved);
});
