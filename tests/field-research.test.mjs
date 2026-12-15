import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {surfaceHeading} from '../src/rover.mjs';
import {section,createFieldGuide} from '../src/field-guide.mjs';
import {reliefHeight} from '../src/relief.mjs';
import {branches,fieldSites,fieldSite,siteForecast} from '../src/field-research.mjs';
import {codes,createResearch,researchPrefix,cost,reward} from '../src/research.mjs';
import {createDiscovery} from '../src/discovery.mjs';

function world(count=10,unavailable=false){
  const db=new Map(),events=new EventTarget();
  const store=()=>{if(unavailable)throw Error('private');
    return {getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)};};
  const d=createDiscovery(bodies,store,events);
  for(const {id} of bodies.slice(0,count))d.scan({id,position:[1,2,3],tick:30});
  return {db,d,store,open:legacy=>createResearch(d,store,events,null,legacy),
    sync(key){events.dispatchEvent(Object.assign(new Event('storage'),{key}));}};
}
const site=k=>fieldSites.find(s=>s.key===k);
const frame=({id,normal})=>({phase:'drive',id,normal,tick:60,forward:surfaceHeading(normal,[0,1,0])});
const [reef,ice,rock]=branches.map(b=>site(b.id+':3'));
function pair(r,s){
  assert.equal(r.collectField(frame(s)).points,0);
  assert.equal(r.surveyField(frame(s),66).points,12);
}
test('the three paired branches extend the original nine devices without repricing them',()=>{
  assert.equal(codes.length,22);
  assert.deepEqual(['E1','D1'].map(k=>[cost(k),reward(k)]),[[20,4],[40,4]]);
  assert.deepEqual(codes.filter(k=>!['N3','S3','P3','S4','A4','C4','N4','E1','D1'].includes(k)).sort(),
    ['B1','B2','G3','M1','M2','N1','N2','P1','P2','S1','S2','V1','V2']);
  for(const k of ['B1','V1','N1','S1','P1','M1'])assert.deepEqual([cost(k),reward(k)],[12,16]);
  for(const k of ['N2','P2','V2','G3'])assert.deepEqual([cost(k),reward(k)],[24,24]);
  assert.equal(new Set(fieldSites.map(s=>s.resource)).size,9);
  for(const b of branches){
    assert.equal(b.sites.length,3);
    assert.deepEqual([cost(b.code),reward(b.code)],[16,20]);
    for(const s of b.sites){
      assert.equal(fieldSite(s.id,s.normal),s);
      const p=siteForecast(s),height=reliefHeight(s.id,s.normal);
      assert.ok(p.low<=height&&height<=p.high&&p.high>p.low);
      assert.ok(p.maxSlope>0&&p.maxSlope<90);
      assert.equal(siteForecast(s),p);
    }
  }
});
test('same planet is insufficient, matching site and installed parent are both necessary',async()=>{
  const {open}=world(),r=open();
  r.collectField(frame(reef));
  const second=site('blue:2');
  assert.equal(r.surveyField(frame(second),0).points,0);
  assert.equal(await r.install('B1'),true);
  assert.equal(await r.install('B2'),false);
  assert.equal(r.collectField(frame(second)).points,12);
  assert.equal(await r.install('B2',()=>false),false);
  assert.equal(r.spent,12);
  assert.equal(await r.install('B2'),true);
  assert.equal(r.surveyField(frame(reef),22).points,32);
  assert.equal(r.surveyField(frame(second),23).points,0);
  assert.equal(r.fieldPoints,24);
  assert.equal(r.balance,40+24+20-28);
  assert.equal(open().balance,r.balance);
  assert.equal(open().evidence.length,2);
  assert.equal(open().field(second.key).paired,true);
});
test('even a pair does not bypass funding, the first survey can come before the specimen',async()=>{
  const {open,d}=world(0),r=open();
  pair(r,ice);
  assert.ok(!await r.install('S2'));
  assert.ok(await r.install('S1'));
  assert.ok(!await r.install('S2'));
  assert.equal(r.balance,0);
  d.land('drift');
  assert.equal(r.surveyField(frame(site('drift:4')),23).points,0);
  assert.equal(r.collectField(frame(site('drift:4'))).points,12);
  assert.ok(await r.install('S2'));
  assert.equal(r.balance,4);
});
for(const order of ['012','021','102','120','201','210']){
  test('all branches in order '+order+' support replay and comparison with no repeat awards',async()=>{
    const {open}=world(4);
    let r=open();
    for(const i of order){
      const {code,parent}=branches[i],s=[reef,ice,rock][i];
      pair(r,s);
      assert.equal(await r.install(code),false);
      assert.ok(await r.install(parent));
      assert.ok(await r.install(code));
      assert.equal(await r.install('G3'),false);
      assert.equal(r.complete('G3',{id:'space',tick:0}),0);
      const analysis=r.surveyField(frame(s),70);
      assert.equal(analysis.points,20);
      assert.match(analysis.reading,[/陆地/,/冰面高差/,/前方最陡/][i]);
      assert.equal(r.surveyField(frame(s),74).points,0);
      assert.equal(r.collectField(frame(s)),null);
      r=open();
      assert.equal(r.evidence.find(e=>e.tech===code).reading,analysis.reading);
    }
    assert.ok(await r.install('G3'));
    assert.equal(r.complete('G3',{id:'ochre',tick:0}),0);
    assert.equal(r.complete('G3',{id:'space',tick:0}),24);
    const after=open();
    assert.equal(after.complete('G3',{id:'space',tick:1}),0);
    assert.equal(after.fieldPoints,36);
    assert.equal(after.balance,16+36+60-84);
    assert.equal(after.evidence.length,4);
    assert.equal(after.spent,108);
    assert.deepEqual(after.installed,r.installed);
  });
}
test('location, body, heading and site key are recomputed, synthetic values cannot pay',async()=>{
  const {db,open}=world();
  const a=frame(ice),r=open();
  for(const bad of [null,{...a,phase:'return'},{...a,dive:{}},{...a,tick:-3},{...a,normal:[1,2,3]}])
    assert.equal(r.collectField(bad),null);
  for(const bad of [{...a,forward:a.normal},{...a,normal:[0,1,0]},{...a,id:'pulse'}])
    assert.equal(r.surveyField(bad,1),null);
  pair(r,ice);await r.install('S1');await r.install('S2');
  assert.equal(r.complete('S2',frame(rock)),0);
  r.surveyField(frame(ice),99);
  const id=researchPrefix+'S2:drift:3';
  db.set(id,JSON.stringify({...JSON.parse(db.get(id)),reading:'bad',profile:[77],points:99999}));
  const restored=open();
  assert.equal(restored.balance,r.balance);
  assert.deepEqual(restored.evidence[0].section.profile,section(a).profile);
  assert.notEqual(restored.evidence[0].reading,'bad');
  const bad=researchPrefix+'field:drift:3:sample';
  db.set(bad,JSON.stringify({...frame(rock),paired:true}));
  const missing=open();
  assert.ok(db.has(bad+':damaged'));
  assert.equal(missing.fieldPoints,0);
  assert.deepEqual(missing.installed,['S1']);
  assert.equal(missing.evidence.length,0);
});
test('legacy import preserves old sections and rock specimens, never turns water into island minerals',()=>{
  const {open,store}=world();
  const guide=createFieldGuide(store);
  for(const s of [reef,rock])guide.measure(frame(s));
  const legacy={sections:guide.entries,samples:[frame(reef),frame(rock)]};
  const r=open(legacy);
  assert.equal(r.field(reef.key).sample,null);
  assert.ok(r.field(reef.key).section);
  assert.ok(r.field(rock.key).paired);
  assert.equal(r.fieldPoints,12);
  for(let i=0;i<44;i++){
    const a=i*.12;
    guide.measure({phase:'drive',id:'drift',normal:[Math.sin(a),0,Math.cos(a)],forward:[0,1,0]});
  }
  assert.equal(guide.entries.length,36);
  assert.ok(!guide.entries.some(e=>e.id==='ochre'));
  assert.equal(open().fieldPoints,12);
  assert.ok(open().field(reef.key).section);
});
test('independent tabs merge two halves and deduplicate rewards and installations',async()=>{
  const {open,sync}=world(),a=open(),b=open();
  a.collectField(frame(rock));
  assert.equal(b.surveyField(frame(rock),1).points,12);
  sync(researchPrefix+'field:ochre:3:section');
  assert.equal(a.fieldPoints,12);
  assert.equal(b.fieldPoints,12);
  assert.ok(await a.install('M1'));
  assert.equal(await b.install('M1'),false);
  assert.ok(await b.install('M2'));
  sync(researchPrefix+'installed');
  assert.equal(a.surveyField(frame(rock),55).points,20);
  assert.equal(b.surveyField(frame(rock),56).points,0);
  assert.equal(b.balance,a.balance);
  assert.equal(a.balance,44);
});
test('all field research stays usable during a blocked storage session',async()=>{
  const {open}=world(10,true),r=open();
  for(const {code,parent,sites} of branches){
    pair(r,sites[0]);
    assert.ok(await r.install(parent));assert.ok(await r.install(code));
    assert.equal(r.surveyField(frame(sites[0]),12).points,20);
  }
  assert.ok(await r.install('G3'));
  assert.equal(r.persistent,false);
  assert.equal(r.complete('G3',{id:'space',tick:12}),24);
  assert.equal(r.balance,52);
});
