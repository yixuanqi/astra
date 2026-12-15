import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearch,cost,codes,reward,researchPrefix} from '../src/research.mjs';
import {materials,voyageTech,voyageCodes,profileStats} from '../src/voyage.mjs';
import {remoteFieldSites} from '../src/field-research.mjs';
import {surfaceHeading} from '../src/rover.mjs';
import {transitProfile,transitLimits} from '../src/transit.mjs';

function session({blocked=false,locks}={}){
  const db=new Map(),events=new EventTarget();
  const store=()=>{
    if(blocked)throw Error('storage disabled');
    return {getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)};
  };
  const open=()=>createResearch({points:0,persistent:!blocked,evidence:[]},store,events,locks);
  const sync=suffix=>events.dispatchEvent(Object.assign(new Event('storage'),{key:researchPrefix+suffix}));
  return {db,open,sync};
}
const keys=[...materials.keys()];
const record={id:'space',tick:10};
function pose(key){
  const {normal,id}=materials.get(key);
  return {normal,id,tick:12,phase:'drive',forward:surfaceHeading(normal,[0,1,0])};
}
function collect(r,key){
  const p=pose(key);
  assert.ok(r.collectField(p));
  assert.equal(r.surveyField(p,15).points,12);
}
function prepare(r,key){
  collect(r,key);
  assert.equal(r.voyage.stock(key),'raw');
  assert.ok(r.voyage.refine(key));
  assert.equal(r.voyage.stock(key),'ready');
}
function prepareAll(r){for(const key of keys)prepare(r,key)}

test('six dedicated parts, prices, rewards and the existing sixteen devices are distinct',()=>{
  assert.deepEqual(codes.slice(-5),['A4','C4','N4','E1','D1']);
  assert.equal(new Set(codes).size,22);
  assert.ok(codes.includes('S4'));
  assert.deepEqual(voyageCodes.flatMap(k=>voyageTech[k].sites).sort(),remoteFieldSites.map(s=>s.key).sort());
  assert.equal(new Set(keys.map(k=>materials.get(k).part)).size,6);
  for(const tech of voyageCodes){
    assert.deepEqual([cost(tech),reward(tech)],tech==='N4'?[32,24]:[20,16]);
    for(const k of voyageTech[tech].sites)assert.equal(materials.get(k).tech,tech);
  }
});
test('no equipment or samples are required to travel and no orphaned stock creates a device',async()=>{
  const {db,open}=session();
  db.set(researchPrefix+'installed','["N4","C4","A4"]');
  db.set(researchPrefix+'refined:amber:2','{"site":"amber:2","tick":12}');
  const r=open();
  for(const k of [...keys,'blue:2','amber:1','missing','__proto__']){
    assert.equal(r.voyage.stock(k),'missing');
    assert.equal(r.voyage.refine(k),false);
  }
  for(const k of voyageCodes){
    assert.ok(r.visible(k));
    assert.ok(!await r.install(k));
    assert.equal(r.complete(k,record),0);
  }
  assert.equal(r.balance,0);
  assert.equal(transitProfile(r),transitLimits);
});
test('both kinds of evidence must match, refinement is idempotent and cannot consume evidence',async()=>{
  const {open}=session(),r=open(),a='amber:2',b='amber:3';
  r.collectField(pose(a));r.surveyField(pose(b),15);
  assert.equal(r.voyage.lines([a,b]),null);
  for(const s of [a,b])assert.equal(r.voyage.refine(s),false);
  r.surveyField(pose(a),15);r.collectField(pose(b));
  const sample=r.field(a);
  assert.ok(r.voyage.refine(a));
  assert.ok(!r.voyage.refine(a)&&!await r.install('A4'));
  assert.equal(r.balance,24);
  assert.ok(r.voyage.refine(b));
  assert.ok(!await r.install('A4',()=>false));
  assert.equal(r.spent,0);
  assert.equal(r.voyage.stock(a),'ready');
  assert.ok(await r.install('A4'));
  assert.equal(r.field(a),sample);
  assert.ok(!r.voyage.refine(a)&&!await r.install('A4'));
  assert.equal(r.voyage.stock(b),'used');
  assert.equal(r.balance,4);
  assert.equal(r.collectField(pose(a)),null);
  assert.equal(r.surveyField(pose(a),24).points,0);
  assert.equal(open().balance,4);
});
test('equipment cannot be purchased on credit even if both components are ready',async()=>{
  const r=session().open();
  for(const k of voyageTech.C4.sites)prepare(r,k);
  assert.ok(await r.install('B1'));
  assert.ok(!await r.install('C4'));
  assert.equal(r.voyage.stock('prism:3'),'ready');
  collect(r,'amber:4');
  assert.ok(await r.install('C4'));
});
for(const order of [['A4','C4'],['C4','A4']]){
  test('replay unfinished science, two independent branches then joint research in order '+order,async()=>{
    const {open}=session();
    let r=open();prepareAll(r);
    assert.equal(r.balance,72);
    assert.ok(!await r.install('N4'));
    for(const tech of order){
      assert.ok(await r.install(tech));
      r=open();
      assert.ok(!await r.install('N4'));
      for(const bad of [null,{id:'prism',tick:8},{id:'space',tick:1.5},{id:'space',tick:-1}])
        assert.equal(r.complete(tech,bad),0);
      assert.equal(r.complete(tech,record),16);
      assert.equal(r.complete(tech,record),0);
      r=open();
    }
    assert.ok(await r.install('N4'));
    assert.equal(r.complete('N4',record),24);
    const restored=open();
    assert.equal(restored.balance,56);
    assert.deepEqual(restored.installed,[...order,'N4']);
    assert.equal(restored.spent,72);
    assert.equal(restored.evidence.length,3);
    assert.equal(transitProfile(restored).speed,320);
    for(const e of restored.evidence){
      assert.deepEqual(e.stats,voyageTech[e.tech].sites.map(k=>profileStats(r.field(k).section)));
      assert.equal(restored.complete(e.tech,record),0);
    }
    for(const k of keys)assert.equal(restored.voyage.stock(k),'used');
  });
}
test('free comparison allows all nine pairs and uses the measured 121 samples, without TP',()=>{
  const r=session().open();
  keys.forEach(k=>collect(r,k));
  for(const a of voyageTech.A4.sites.concat('amber:4')){
    for(const b of voyageTech.C4.sites.concat('prism:4')){
      const lines=r.voyage.lines([a,b]);
      for(const [i,k] of [a,b].entries()){
        assert.equal(lines[i].section,r.field(k).section);
        assert.equal(lines[i].section.profile.length,121);
        const {relief,slope,depth}=profileStats(lines[i].section);
        assert.ok(relief>0&&depth>=0&&depth<=relief&&slope>0&&slope<90);
      }
    }
  }
  assert.equal(r.balance,72);
  assert.deepEqual(r.evidence,[]);
  assert.deepEqual(profileStats({high:2.4,low:0,h:1.2,profile:[0,1.2,2.4]}),{relief:2.4,slope:45,depth:1.2});
});
test('v0.15 evidence is usable directly, forging derived values and mismatched parts gives no extra TP',async()=>{
  const {db,open}=session();
  let r=open();
  keys.forEach(k=>collect(r,k));
  assert.ok(await r.install('N1'));
  r=open();assert.equal(r.balance,60);
  assert.ok(keys.every(key=>r.voyage.stock(key)==='raw'));
  keys.forEach(k=>r.voyage.refine(k));
  assert.ok(await r.install('A4'));r.complete('A4',record);
  assert.ok(await r.install('C4'));r.complete('C4',record);
  assert.ok(await r.install('N4'));r.complete('N4',record);
  const saved=researchPrefix+'A4:space',part=researchPrefix+'refined:amber:3';
  const prev=JSON.parse(db.get(saved));
  assert.deepEqual(Object.keys(prev).sort(),['at','id','tick']);
  db.set(saved,JSON.stringify({...prev,points:1e9,stats:[{},{}]}));
  assert.equal(open().balance,44);
  assert.equal(open().evidence[0].stats[0].slope,r.evidence[0].stats[0].slope);
  for(const forged of ['{bad','{"site":"prism:3","tick":12}','{"site":"amber:3","tick":13}']){
    db.set(part,forged);
    const clean=open();
    assert.equal(db.get(part+':damaged'),forged);
    assert.deepEqual(clean.installed,['N1','C4']);
    assert.equal(clean.balance,56);
    assert.equal(clean.voyage.stock('amber:3'),'raw');
    assert.equal(clean.voyage.stock('amber:2'),'ready');
    assert.equal(clean.voyage.stock('prism:4'),'ready');
    assert.equal(transitProfile(clean).speed,240);
  }
});
test('a missing field invalidates the related report and joint device on reload',async()=>{
  const {open,db}=session(),r=open();prepareAll(r);
  for(const k of voyageCodes){
    assert.ok(await r.install(k));r.complete(k,record);
  }
  db.delete(researchPrefix+'field:prism:2:section');
  const clean=open();
  assert.deepEqual(clean.installed,['A4']);
  assert.equal(clean.balance,56);
  assert.equal(clean.evidence.length,1);
  assert.equal(clean.voyage.stock('prism:2'),'missing');
});
test('tabs merge independent components, serialize purchases and cannot both claim the first report',async()=>{
  let pending=Promise.resolve();
  const locks={request(_,f){return pending=pending.then(f)}};
  const {open,sync}=session({locks}),a=open();
  ['amber:2','amber:3'].forEach(k=>collect(a,k));
  const b=open();
  a.voyage.refine('amber:2');b.voyage.refine('amber:3');
  sync('refined:amber:3');
  assert.ok(a.available('A4')&&b.available('A4'));
  assert.deepEqual(await Promise.all([a.install('A4'),b.install('A4')]),[true,false]);
  assert.equal(a.complete('A4',record),16);
  assert.equal(b.complete('A4',record),0);
  sync('A4:space');
  assert.equal(a.balance,20);assert.equal(b.balance,20);assert.equal(open().balance,20);
});
test('storage denial retains local progress for this session including all equipment',async()=>{
  const r=session({blocked:true}).open();prepareAll(r);
  for(const k of voyageCodes){
    assert.ok(await r.install(k));assert.equal(r.complete(k,record),reward(k));
  }
  assert.equal(r.persistent,false);
  assert.equal(r.balance,56);
  assert.equal(transitProfile(r).speed,320);
});
