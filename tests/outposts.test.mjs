import test from 'node:test';
import assert from 'node:assert/strict';
import {flightGalaxy as galaxy} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {surfaceHeading} from '../src/rover.mjs';
import {allFieldSites} from '../src/field-research.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {outpostKey} from '../src/outposts.mjs';

const hz=flightConfig.stepHz;
const sand='amber:2',ice='prism:2',reef='blue:3';
const site=key=>allFieldSites.find(s=>s.key===key);
function frame(key){
  const {id,normal}=site(key);
  return {id,normal,phase:'drive',dive:false,tick:60,forward:surfaceHeading(normal)};
}
async function accepted(command){
  const result=await command;
  assert.equal(result.ok,true,result.message);
}
async function denied(command){
  const result=await command;
  assert.equal(result.ok,false,result.message);
  assert.ok(result.message);
}

function session({db=new Map(),blocked=false,quota=false,locks=null}={}){
  const store=()=>{
    if(blocked)throw Error('private mode');
    return {getItem:k=>db.get(k)??null,setItem(k,v){
      if(quota&&k===outpostKey)throw Error('quota');
      db.set(k,v);
    }};
  };
  function open(){
    const events=new EventTarget(),d=createDiscovery(galaxy,store,events);
    const r=createResearch(d,store,events,locks),net=r.outposts,ship={};
    let car=null;
    net.connect(ship,()=>car,(body,normal)=>normal.slice());
    function land(key,vehicle=true){
      const p=frame(key),body=galaxy.find(b=>b.id===p.id);
      ship.landed=p.id;ship.forward=p.forward;
      ship.position=body.position.map((x,i)=>x+body.radius*p.normal[i]);
      car=vehicle?p:null;
      return car;
    }
    function measure(key){
      const p=frame(key);
      assert.equal(r.collectField(p).points,0);
      assert.equal(r.surveyField(p,65).points,['gold','diamond'].includes(p.id)?0:12);
    }
    async function build(...keys){
      for(const key of keys){
        land(key);measure(key);
        assert.equal(net.here,key);
        assert.equal(net.buildHint,'');
        await accepted(net.build());
      }
    }
    const post=key=>net.stations.find(s=>s.key===key);
    const goods=(key,from)=>post(key).imports.find(c=>c.from===from)?.quantity??0;
    const sync=()=>events.dispatchEvent(Object.assign(new Event('storage'),{key:outpostKey}));
    return {r,net,ship,land,measure,build,post,goods,sync};
  }
  return {db,open};
}

test('all 39 real sites on thirteen worlds accept their own survey and preserve the original evidence',async()=>{
  const {open}=session(),a=open();
  assert.equal(allFieldSites.length,39);
  assert.equal(new Set(allFieldSites.map(s=>s.id)).size,13);
  assert.equal(a.r.balance,0);
  for(const {key,resource} of allFieldSites){
    await a.build(key);
    assert.equal(a.post(key).resource,resource);
    assert.ok(a.r.field(key).paired);
    assert.equal(a.r.surveyField(frame(key),71).points,0);
    assert.equal(a.r.collectField(frame(key)),null);
    await denied(a.net.build());
  }
  assert.equal(a.r.balance,33*12);
  assert.equal(new Set(a.net.stations.map(p=>p.system)).size,9);
  assert.equal(a.r.voyage.stock(sand),'raw');
  const b=open();
  assert.equal(b.net.stations.length,39);
  assert.deepEqual(b.net.stations,a.net.stations);
  assert.equal(b.r.balance,33*12);
  assert.equal(b.r.voyage.stock(ice),'raw');
});

test('a pair must match the current landmark, with no construction in flight, on a slide or during submersion',async()=>{
  const {r,net,ship,land}=session().open();
  await denied(net.build());
  const wall='amber:3';
  land(sand);await denied(net.build());
  r.collectField(frame(sand));
  r.surveyField(frame(wall),70);
  assert.equal(net.buildSite.section,false);
  await denied(net.build());
  land(wall);
  assert.equal(net.buildSite.sample,false);
  await denied(net.build());
  assert.equal(r.collectField(frame(wall)).points,12);
  const car=land(sand);
  await denied(net.build());
  assert.equal(r.surveyField(frame(sand),75).points,12);
  for(const patch of [{phase:'deploy'},{dive:{}},{id:'drift'},{normal:[0,1,0]}]){
    Object.assign(car,frame(sand),patch);
    assert.equal(net.here,'');await denied(net.build());
  }
  Object.assign(car,frame(sand));
  ship.sliding=true;await denied(net.build());ship.sliding=false;
  ship.recoveryFailed=true;await denied(net.build());ship.recoveryFailed=false;
  // The rover can deploy far from the parked rocket. Docked pilots can use the landing site too.
  Object.assign(car,frame(wall));await accepted(net.build());
  assert.deepEqual(net.stations[0].anchor,site(wall).normal);
  land(sand,false);await accepted(net.build());
  assert.deepEqual(net.stations.map(s=>s.key),[wall,sand]);
  assert.equal(r.balance,24);
});

test('only different systems trade, even with different worlds or different landmarks',async()=>{
  const {build,net}=session().open();
  await build(reef,'drift:4',sand,'amber:4','brine:3','dune:4');
  net.step(60*hz);
  for(const [a,b] of [[reef,reef],[reef,'drift:4'],[sand,'amber:4'],['brine:3','dune:4'],[sand,ice]]){
    await denied(net.send(a,b));await denied(net.link(a,b));
    await denied(net.upgrade(a,b));await denied(net.study(a,b));
  }
  assert.ok(net.stations.every(s=>s.stock===3&&!s.route));
  assert.equal(net.shipments.length,0);
  await accepted(net.send(reef,sand));
  await accepted(net.send(sand,reef));
  assert.equal(net.shipments.length,2);
});

test('one unit per 20 active seconds, no banking time in full storage or while paused',async()=>{
  const {open}=session(),a=open();
  await a.build(sand,ice);
  const {net,post}=a;
  for(const dt of [0,-1,NaN,Infinity,.5])assert.equal(net.step(dt),0);
  net.step(20*hz-1);assert.equal(post(sand).stock,0);
  net.step(1);assert.equal(post(sand).stock,1);
  await denied(net.send(sand,ice));
  net.step(5000*hz+135);
  assert.equal(post(sand).stock,6);assert.equal(post(sand).progress,0);
  await accepted(net.send(sand,ice));assert.equal(post(sand).stock,4);
  net.step(20*hz-1);assert.equal(post(sand).stock,4);
  net.flush();
  const b=open();
  assert.equal(b.post(sand).stock,4);
  b.net.step(1);assert.equal(b.post(sand).stock,5);
});

test('manual dispatch moves exactly two units once and retains the remaining flight time on reload',async()=>{
  const {open}=session(),a=open();
  await a.build(sand,ice,reef);
  a.net.step(80*hz);
  assert.equal(a.net.duration(sand,ice),32);
  await accepted(a.net.send(sand,ice));
  assert.equal(a.post(sand).stock,2);
  await denied(a.net.send(sand,reef));await denied(a.net.send(sand,ice));
  assert.equal(a.net.step(13*hz),0);a.net.flush();
  const b=open();
  assert.equal(b.net.shipments.length,1);assert.equal(b.net.shipments[0].remaining,19);
  assert.equal(b.net.step(19*hz-1),0);
  assert.equal(b.goods(ice,sand),0);
  await denied(b.net.upgrade(ice,sand));
  await denied(b.net.study(ice,sand));
  assert.equal(b.net.step(1),1);
  assert.equal(b.net.shipments.length,0);assert.equal(b.goods(ice,sand),2);
  assert.equal(b.goods(ice,reef),0);assert.equal(b.goods(sand,ice),0);
  const c=open();
  assert.equal(c.net.step(100*hz),0);assert.equal(c.goods(ice,sand),2);
  assert.equal(c.r.balance,36);
});

test('automatic routes wait for production, persist, reroute future departures and never recall a cargo',async()=>{
  const {open}=session(),a=open();
  await a.build(sand,ice,reef);
  await accepted(a.net.link(sand,ice));
  await denied(a.net.link(sand,ice));
  a.net.step(40*hz-1);a.net.flush();
  assert.equal(a.net.shipments.length,0);
  const b=open();
  assert.equal(b.post(sand).route,ice);
  b.net.step(1);assert.equal(b.net.shipments[0].to,ice);
  assert.equal(b.post(sand).stock,0);
  await accepted(b.net.link(sand,reef));
  assert.equal(b.net.step(40*hz),1);assert.equal(b.goods(ice,sand),2);
  assert.equal(b.net.shipments[0].to,reef);
  await accepted(b.net.link(sand,''));
  await denied(b.net.link(sand,''));
  const c=open();
  assert.equal(c.post(sand).route,'');assert.equal(c.net.shipments.length,1);
  assert.equal(c.net.step(200*hz),1);
  assert.equal(c.goods(reef,sand),2);assert.equal(c.goods(ice,sand),2);
  assert.equal(c.post(sand).stock,6);
  await accepted(c.net.link(sand,ice));
  assert.equal(c.post(sand).stock,4);assert.equal(c.net.shipments[0].to,ice);
});

test('imports cap at six per origin, resume in full lots, and consume only the selected source',async()=>{
  const {build,net,post,goods,r}=session().open();
  await build(sand,ice,reef);
  await accepted(net.link(sand,ice));await accepted(net.link(reef,ice));
  assert.equal(net.step(1200*hz),6);
  for(const source of [sand,reef]){
    assert.equal(goods(ice,source),6);
    assert.equal(post(source).stock,6);
    await denied(net.send(source,ice));
  }
  await accepted(net.study(ice,sand));
  assert.equal(goods(ice,sand),5);assert.equal(goods(ice,reef),6);
  assert.equal(net.shipments.length,0);assert.equal(r.balance,44);
  await denied(net.study(ice,reef));
  await accepted(net.upgrade(ice,sand));
  assert.equal(goods(ice,sand),4);assert.equal(post(ice).stock,3);
  assert.equal(net.shipments.length,1);assert.equal(post(sand).stock,4);
  await denied(net.upgrade(ice,reef));
  assert.equal(net.step(300*hz),1);assert.equal(goods(ice,sand),6);
  assert.equal(goods(ice,reef),6);assert.equal(post(ice).stock,12);
  assert.equal(post(ice).progress,0);
});

test('level two costs 2+1, studies cost 1+1, and the 8 TP reward can fund a saved purchase exactly once',async()=>{
  const {open}=session(),a=open();
  await a.build(sand,ice);
  assert.ok(await a.r.install('S1'));
  assert.equal(await a.r.install('S3'),false);
  a.net.step(48*hz);await accepted(a.net.send(sand,ice));
  a.net.step(32*hz);
  await accepted(a.net.upgrade(ice,sand));
  assert.equal(a.r.balance,12);
  assert.equal(a.post(ice).stock,2);assert.equal(a.goods(ice,sand),1);
  assert.equal(a.post(ice).capacity,12);assert.equal(a.post(ice).period,10);
  await accepted(a.net.study(ice,sand));
  assert.equal(a.post(ice).stock,1);assert.equal(a.goods(ice,sand),0);
  assert.equal(a.r.earned,32);assert.equal(a.net.points,8);
  a.net.step(10*hz-1);assert.equal(a.post(ice).stock,1);
  a.net.step(1);assert.equal(a.post(ice).stock,2);
  a.net.flush();
  assert.ok(await a.r.install('S3'));
  for(let i=0;i<3;i++){
    const b=open();
    assert.equal(b.post(ice).level,2);assert.equal(b.post(ice).stock,2);
    assert.equal(b.post(ice).studiedFrom,sand);assert.equal(b.post(ice).upgradedFrom,sand);
    await denied(b.net.study(ice,sand));await denied(b.net.upgrade(ice,sand));
    assert.equal(b.r.balance,4);assert.equal(b.r.spent,28);assert.ok(b.r.has('S3'));
  }
});

test('single ticks, mixed intervals and one long step produce identical automatic manifests',async()=>{
  const {open,db}=session(),a=open();
  await a.build(sand,ice,reef);
  for(const [from,to] of [[sand,ice],[ice,reef],[reef,sand]])await accepted(a.net.link(from,to));
  function run(strides){
    const copy=new Map(db),{net}=session({db:copy}).open();
    let remaining=147*hz+43,deliveries=0,i=0;
    while(remaining){
      const dt=Math.min(remaining,strides[i++%strides.length]);
      deliveries+=net.step(dt);remaining-=dt;
    }
    net.flush();
    return {deliveries,stations:net.stations,shipments:net.shipments,events:JSON.parse(copy.get(outpostKey)).events};
  }
  const expected=run([1]);
  assert.ok(expected.deliveries>0&&expected.shipments.length>0);
  assert.deepEqual(run([13,1700,24,119,3333]),expected);
  assert.deepEqual(run([300*hz]),expected);
});

test('forged balances and inventories are ignored, illegal transactions are quarantined',async()=>{
  const {open,db}=session(),a=open();
  await a.build(sand,ice);
  a.net.step(40*hz);await accepted(a.net.send(sand,ice));
  a.net.step(32*hz);await accepted(a.net.study(ice,sand));
  const original=db.get(outpostKey);
  const raw=JSON.parse(original);
  db.set(outpostKey,JSON.stringify({...raw,points:999,stations:[{key:ice,stock:400,level:2}]}));
  const b=open();
  assert.equal(b.r.balance,32);assert.equal(b.post(ice).level,1);
  assert.equal(b.post(ice).stock,2);assert.equal(b.goods(ice,sand),1);
  for(const damage of [
    s=>s.events.push(s.events.at(-1)),
    s=>s.events[0][3]=site('amber:3').normal,
    s=>s.events[1][2]=sand,
    s=>s.events[2][0]=1,
    s=>s.events[3][0]--,
    s=>s.events[3][3]=reef,
    s=>s.links=[[sand,sand]],
    s=>s.links=[[sand,ice],[sand,ice]],
    s=>s.now=-1,
    s=>s.rev=.5
  ]){
    const record=JSON.parse(original);
    damage(record);
    const bad=JSON.stringify(record);
    db.set(outpostKey,bad);
    const c=open();
    assert.equal(c.r.balance,24);
    assert.equal(c.net.stations.length,0);
    assert.equal(c.net.persistent,false);
    assert.equal(db.get(outpostKey+':damaged'),bad);
  }
  db.set(outpostKey,original);
  db.delete(researchPrefix+'field:'+ice+':section');
  const missing=open();
  assert.equal(missing.net.stations.length,0);assert.equal(missing.r.balance,12);
  assert.equal(db.get(outpostKey+':damaged'),original);
});

test('blocked storage, full quota and malformed JSON preserve a playable session',async()=>{
  for(const options of [{blocked:true},{quota:true},{db:new Map([[outpostKey,'{broken']])}]){
    const {open,db}=session(options),a=open();
    await a.build(sand,ice);
    assert.equal(a.net.persistent,false);assert.equal(a.r.persistent,false);
    await accepted(a.net.link(sand,ice));a.net.step(80*hz);
    await accepted(a.net.study(ice,sand));
    await accepted(a.net.upgrade(ice,sand));
    assert.equal(a.r.balance,32);assert.equal(a.post(ice).level,2);
    if(options.db){
      assert.equal(db.get(outpostKey),'{broken');
      assert.equal(db.get(outpostKey+':damaged'),'{broken');
    }
  }
});

test('tabs serialize departures and research, merge newer activity and never add their clocks together',async()=>{
  const names=[];
  let queue=Promise.resolve();
  const locks={request(name,perform){
    names.push(name);
    return queue=queue.then(perform);
  }};
  const {open}=session({locks}),a=open(),b=open();
  await a.build(sand,ice);
  b.sync();
  assert.equal(b.r.balance,24);assert.equal(b.net.stations.length,2);
  a.net.step(60*hz);b.net.step(80*hz);
  a.net.flush();b.net.flush();a.sync();
  assert.equal(a.post(sand).stock,4);
  assert.equal(b.post(sand).stock,4);
  const once=async(left,right)=>{
    const results=await Promise.all([left,right]);
    assert.equal(results.filter(r=>r.ok).length,1);
    a.sync();b.sync();
  };
  await once(a.net.send(sand,ice),b.net.send(sand,ice));
  assert.equal(a.post(sand).stock,2);assert.equal(b.net.shipments.length,1);
  b.net.step(32*hz);a.sync();
  assert.equal(a.goods(ice,sand),2);
  await once(b.net.study(ice,sand),a.net.study(ice,sand));
  await once(a.net.upgrade(ice,sand),b.net.upgrade(ice,sand));
  for(const tab of [a,b,open()]){
    assert.equal(tab.r.balance,32);assert.equal(tab.goods(ice,sand),0);
    assert.equal(tab.post(ice).level,2);assert.equal(tab.post(ice).stock,2);
  }
  assert.ok(names.length>=8&&names.every(name=>name===outpostKey));
});

test('a pending build cannot silently follow the rover while it waits for another tab',async()=>{
  let resume;
  const locks={request(name,perform){return new Promise(resolve=>{resume=()=>resolve(perform())})}};
  const {net,measure,land}=session({locks}).open();
  measure(sand);measure(ice);
  land(sand);
  const command=net.build();
  land(ice);
  resume();
  await denied(command);
  assert.equal(net.stations.length,0);
});
