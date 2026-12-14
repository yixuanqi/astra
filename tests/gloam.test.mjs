import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,galaxy,systems,gloamPlanets,layoutId} from '../src/catalog.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {spectrum} from '../src/deep-space.mjs';
import {deepNetwork} from '../src/deep-lab.mjs';
import {gloamFieldSites} from '../src/field-research.mjs';
import {grain} from '../src/lab-art.mjs';

const origin={position:[0,0,0],tick:35};
const star=galaxy.find(b=>b.id==='gloam');
const port=systems.find(s=>s.id==='gloam');
const frameKey=researchPrefix+'S4:dune';
const scanKey=researchPrefix+'deep:'+layoutId+':gloam:ir';
const names=/暮尘星|岚砂星|焰脊星|雾海星|长风沙垄|熔脉平原|碧盐浅滩/;
function game(blocked=false){
  const db=new Map(),events=new EventTarget();
  const storage=()=>{
    if(blocked)throw Error('storage denied');
    return {getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)};
  };
  function load(){
    const d=createDiscovery(galaxy,storage,events);
    return {d,r:createResearch(d,storage,events,null)};
  }
  const sync=key=>events.dispatchEvent(Object.assign(new Event('storage'),{key}));
  return {...load(),load,db,sync};
}
async function prepare({d,r},withS4=true){
  for(const {id} of bodies)d.scan({id,...origin});
  assert.ok(await r.install('S1'));assert.ok(await r.install('S3'));
  for(const band of ['visible','ir'])assert.ok(r.deep.observe('cinder',band,origin).ok);
  for(const band of ['ir','radio'])assert.ok(r.deep.observe('signal',band,origin).ok);
  if(withS4)assert.ok(await r.install('S4'));
}
function expose(r){
  assert.ok(r.deep.observe('gloam','ir',origin).ok);
  return r.sky.resolve('gloam',origin);
}
test('S3 alone cannot see through the dust or expose a destination by selecting a hidden ID',async()=>{
  const g=game(),{r}=g;
  await prepare(g,false);
  assert.equal(r.sky.status('gloam'),'hidden');
  for(const band of ['ir','visible','radio'])assert.equal(r.deep.observe('gloam',band,origin).ok,false);
  assert.ok(!r.sky.resolve('gloam',origin).ok);
  assert.doesNotMatch(deepNetwork(r,'S3'),names);
  assert.ok(await r.install('S4'));
  assert.equal(r.sky.status('gloam'),'anomaly');
  assert.equal(r.sky.label('gloam'),'暗尘带');
  for(const band of ['visible','radio'])assert.ok(r.deep.observe('gloam',band,origin).ok);
  assert.ok(!r.sky.resolve('gloam',origin).ok);
  assert.ok(r.deep.observe('gloam','ir',origin).ok);
  const resumed=g.load().r;
  assert.equal(resumed.sky.status('gloam'),'candidate');
  assert.ok(!resumed.sky.known('gloam'));
  for(const id of gloamPlanets)assert.equal(resumed.sky.status(id),'hidden');
  assert.doesNotMatch(deepNetwork(resumed,'S4'),names);
  assert.ok(spectrum('gloam','ir',origin).strength>10*spectrum('gloam','visible',origin).strength);
});
test('one infrared frame identifies three planets with real angles and no fabricated visit',async()=>{
  const g=game();await prepare(g);
  const {r}=g,initial=r.balance;
  assert.equal(expose(r).points,24);
  const fresh=g.load(),images=fresh.r.evidence.filter(e=>e.tech==='S4');
  assert.deepEqual(images.map(e=>e.id),gloamPlanets);
  assert.equal(images.reduce((p,e)=>p+e.points,0),24);
  assert.equal(fresh.r.balance,initial+24);
  assert.ok(!fresh.r.sky.arrivals.has('gloam'));
  assert.equal(fresh.r.sky.status('gloam'),'located');
  for(const e of images){
    const p=galaxy.find(b=>b.id===e.id).position;
    assert.ok(Math.abs(e.distance-Math.hypot(...p))<1e-8);
    assert.ok(e.angle>1&&e.angle<2.5&&Number.isFinite(e.orientation));
    assert.equal(fresh.r.sky.status(e.id),'located');
    assert.equal(fresh.d.info(e.id).seen,false);
    assert.equal(fresh.d.info(e.id).landed,false);
  }
  assert.equal(fresh.r.sky.resolve('gloam',origin).points,0);
  assert.equal(fresh.r.sky.resolve('cinder',origin).points,0);
  assert.equal(fresh.r.sky.sample(port.position),'gloam');
  assert.equal(fresh.r.sky.points,0);
  assert.ok(!fresh.r.deep.fix&&!fresh.r.sky.known('frost'));
});
test('invalid exposures grant nothing and leave neither a partial frame nor a selectable route',async()=>{
  const g=game(),{r,db}=g;await prepare(g);
  r.deep.observe('gloam','ir',origin);
  const initial=r.balance;
  for(const bad of [null,{...origin,tick:-1},{...origin,position:star.position},
    {...origin,position:[NaN,0,0]},{...origin,recoveryFailed:true}]){
    assert.equal(r.sky.resolve('gloam',bad).ok,false);
    assert.equal(r.sky.status('gloam'),'candidate');
    assert.ok(!db.has(frameKey));
  }
  expose(r);
  const data=JSON.parse(db.get(frameKey));
  db.set(frameKey,JSON.stringify({...data,angle:91,points:500}));
  assert.equal(g.load().r.balance,initial+24);
  assert.ok(g.load().r.evidence.find(e=>e.id==='dune').angle<2);
  db.set(frameKey,JSON.stringify({...data,position:star.position}));
  assert.equal(g.load().r.balance,initial);
  assert.ok(db.has(frameKey+':damaged'));
  db.set(frameKey,JSON.stringify(data));db.delete(scanKey);
  const lost=g.load().r;
  assert.equal(lost.sky.status('gloam'),'anomaly');
  assert.ok(!lost.evidence.some(e=>gloamPlanets.includes(e.id)));
});
test('a previous S4 observation, multiple tabs and a reopened chart cannot award a second 24 TP',async()=>{
  const g=game();await prepare(g);
  assert.equal(g.r.sky.resolve('cinder',origin).points,24);
  const peer=g.load().r,initial=peer.balance;
  assert.equal(expose(g.r).points,0);
  g.sync(frameKey);
  for(const r of [peer,g.load().r]){
    assert.equal(r.sky.status('gloam'),'located');
    assert.equal(r.evidence.filter(e=>e.tech==='S4').length,4);
    assert.equal(r.balance,initial);
    assert.equal(r.sky.resolve('gloam',origin).points,0);
  }
});
test('free flight and storage denial preserve all three discoveries for this session',async()=>{
  const g=game(true),{r}=g;
  assert.equal(r.sky.sample(port.position),'gloam');
  assert.equal(r.sky.points,8);
  assert.ok(r.sky.independent('brine'));
  for(const id of gloamPlanets)assert.equal(r.sky.status(id),'located');
  await prepare(g);
  assert.equal(expose(r).points,24);
  assert.equal(r.sky.sample(port.position),'');
  assert.equal(r.sky.points,8);
  assert.equal(r.persistent,false);
});
test('individual samples restore the host without claiming a survey on the remaining planets',async()=>{
  for(const id of gloamPlanets){
    const {d,r,load}=game();
    for(const b of bodies)d.scan({id:b.id,...origin});
    assert.ok(await r.install('B1'));
    const site=gloamFieldSites.find(s=>s.id===id);
    assert.equal(d.sample({id,normal:site.normal,tick:204}),5);
    const specimen=d.evidence.find(e=>e.type==='sample');
    assert.ok(grain(specimen,2).label);
    assert.equal(r.complete('B1',{id,tick:205,sample:specimen.key,particle:2}),16);
    const next=load().r;
    assert.equal(next.sky.status('gloam'),'surveyed');
    assert.equal(next.sky.points,0);assert.equal(next.balance,r.balance);
    for(const p of gloamPlanets)assert.equal(next.sky.status(p),p===id?'surveyed':'located');
    assert.match(next.sky.hint('gloam'),/1 \/ 3/);
  }
});
