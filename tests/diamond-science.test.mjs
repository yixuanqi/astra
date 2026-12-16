import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {researchPrefix as lab} from '../src/research.mjs';
import {metalPrefix as metal} from '../src/gold-science.mjs';
import {refraction,matchFace,beamPair} from '../src/diamond-science.mjs';
import {diamondAudit} from '../tools/workshop-budget.mjs';
import {account,sites,frame,scan,memory,pair,orbits} from './optical-study.mjs';

const id='diamond',key=metal+id+':',locations=sites(id);
const old=name=>readFileSync(new URL('fixtures/v0260-'+name+'.json',import.meta.url),'utf8');
function ground(game){
  const {d}=game;
  assert.equal(d.scan(scan(id)),4);
  assert.equal(d.land(id,{...scan(id),landed:id}),8);
  for(const site of locations)pair(game,site);
}
function expose(m){
  for(const a of [65,40])assert.ok(m.illuminate(a).ok);
  assert.equal(m.identify(4).points,8);
}

test('W3 / six more sites since the workshop with no pair inflation or new recurring equipment subsidy',()=>{
  const a=diamondAudit();
  assert.deepEqual([a.tech.length,a.cost,a.first,a.pairs.length,a.fieldPoints],[22,444,424,39,396]);
  assert.deepEqual(a.sites.map(s=>[s.balance,s.elementEvidence,s.gravityEvidence]),
    [[12,false,false],[12,true,false],[12,true,false]]);
  assert.deepEqual([a.scan,a.land,...a.angles,a.experiment,a.repeat,a.base,a.eligible,a.afterFirst,a.short],
    [4,8,0,0,0,8,0,20,true,4,36]);
});

test('W8 / different haze, incident angle and altered measurements change the result independently of landmark IDs',()=>{
  const [first,last]=[20,65].map(angle=>({angle,readings:[.08,.7,.14].map(h=>refraction(angle,h))}));
  assert.deepEqual([first.readings[0].inside,last.readings[0].inside],[8.1,22]);
  assert.equal(matchFace([first,last]).choice,4);
  assert.equal(beamPair([first,first]),null);
  assert.equal(refraction(45,.08),null);
  assert.equal(refraction(20,NaN),null);
  for(const b of [first,last])b.readings.push(b.readings.splice(1,1)[0]);
  assert.equal(matchFace([first,last]).choice,3);
  first.readings[1].scatter=21;
  assert.equal(matchFace([first,last]),null);
  first.readings[1]={inside:9.1,scatter:20};
  assert.equal(matchFace([first,last]).choice,3);
  first.readings[1].inside=9.2;
  assert.equal(matchFace([first,last]),null);
  for(const b of [first,last])b.readings=[b.readings[0],b.readings[0],b.readings[0]];
  assert.equal(matchFace([first,last]),null);
});

test('W8 / missing evidence, short aperture, wrong answer, peer submission and later reinspection',()=>{
  const store=memory(),game=store.play(),{m}=game;
  for(const s of locations.slice(0,2))pair(game,s);
  assert.equal(m.illuminate(20).ok,false);
  pair(game,locations[2]);
  assert.equal(m.illuminate(45).ok,false);
  for(const a of [20,20,40])assert.equal(m.illuminate(a).points,0);
  assert.equal(m.identify(4).ok,false);
  const partial=store.backup().exportFile(),next=memory();
  assert.equal(next.load(partial).diamondAngles,2);
  assert.equal(next.play().m.identify(4).ok,false);
  assert.ok(m.illuminate(65).ok);
  assert.equal(m.identify(3).ok,false);
  const peer=store.play();
  assert.equal(peer.m.identify(4).points,8);
  assert.equal(m.identify(4).points,0);
  assert.equal(store.play().r.balance,8);

  const another=memory(),start=another.play();
  ground(start);expose(start.m);
  assert.equal(start.m.illuminate(20).points,0);
  const f=another.play().m.file(id);
  assert.deepEqual([f.solved,f.face.first.angle,f.face.last.angle],[true,40,65]);
  assert.equal(another.load(another.backup().exportFile()).balance,20);
});

test('W3 / old gold save can fund D1 via a second world, E1 and D1 never pay twice',async()=>{
  const store=memory();
  store.load(old('orbit'));
  const game=store.play(),{r,m}=game;
  assert.equal(r.balance,39);
  assert.ok(m.weigh(orbits('gold')[1]).ok);
  assert.equal(await r.install('D1'),false);
  ground(game);expose(m);
  assert.equal(r.balance,59);
  assert.equal(m.analyze('E1',id,70).points,0);
  assert.deepEqual(m.file(id).elements.lines.map(l=>l.deviation<=3),[true,false,true]);
  assert.ok(await r.install('D1'));
  assert.equal(m.analyze('D1',id,80).ok,false);
  for(const arc of orbits(id))assert.ok(m.weigh(arc).ok);
  assert.equal(m.analyze('D1',id,90).points,4);
  assert.equal(m.analyze('D1','gold',91).points,0);
  assert.equal(r.balance,23);
  assert.ok(m.verify('surface').ok);
  const saved=store.backup().exportFile(),target=memory(),view=target.load(saved);
  assert.deepEqual([view.goldSolved,view.diamondSolved,view.diamondOrbits,view.balance],[true,true,2,23]);
  assert.deepEqual(account(target.play().r),account(r));
  assert.deepEqual(JSON.parse(target.backup().exportFile()).records,JSON.parse(saved).records);
});

test('W4 / withdrawing a section retires only its dependent beams and answer, identical repair needs a new decision',()=>{
  const store=memory();store.load(old('solved'));
  const game=store.play(),{r,m}=game;
  ground(game);expose(m);m.analyze('E1',id,80);
  store.db.delete(lab+'field:diamond:3:section');
  assert.equal(m.identify(4).ok,false);
  assert.equal(m.file(id).beams.filter(Boolean).length,0);
  assert.ok(m.file('gold').solved);
  assert.equal(r.balance,19);
  assert.equal(r.surveyField(frame(locations[1]),65).points,0);
  const next=store.play();
  assert.ok(next.m.file(id).ready);
  assert.ok(!next.m.file(id).elements&&!next.m.file(id).solved);
  assert.ok(!store.db.has(key+'face'));
  expose(next.m);assert.equal(next.r.balance,27);
  assert.equal(next.m.analyze('E1',id,90).points,0);
  assert.equal(store.play().r.balance,27);
});

test('W4 / reject changes to a validated ray, citation, inferred face or version without touching the destination',()=>{
  const store=memory(),game=store.play();ground(game);expose(game.m);
  const source=store.backup().exportFile(),target=memory();
  target.load(old('solved'));const before=new Map(target.db);
  for(const corrupt of [
    r=>r[key+'beam:65'].readings[1].inside--,
    r=>r[key+'beam:40'].basis[1].key='gold:3',
    r=>r[key+'face'].first.readings[0].scatter=0,
    r=>r[key+'face'].choice=3,
    r=>r[key+'face'].tp=8,
    r=>delete r[lab+'field:diamond:2:sample'],
    r=>delete r[key+'beam:65'],
    (r,file)=>file.version='0.26.0'
  ]){
    const copy=JSON.parse(source);corrupt(copy.records,copy);
    assert.throws(()=>target.backup().preview(JSON.stringify(copy)),Error,corrupt.toString());
    assert.deepEqual(target.db,before);
  }
  const older=JSON.parse(old('partial'));
  older.records['astra:aurora:1']=[scan('diamond')];
  assert.throws(()=>target.backup().preview(JSON.stringify(older)));
  assert.deepEqual(target.db,before);
});

for(const [name,n,balance,goldCompared,goldOrbits,goldSolved] of [
  ['partial',34,47,false,0,false],['optics',43,55,true,0,false],
  ['orbit',45,39,true,1,false],['solved',54,7,true,2,true]
])test('W4 / v0.26.0 '+name+' is restored exactly, without granting a diamond record',()=>{
  const store=memory(),src=old(name),records=JSON.parse(src).records;
  assert.equal(Object.keys(records).length,n);
  const b=store.backup(),view=b.preview(src);
  assert.deepEqual([view.version,view.balance,view.goldCompared,view.goldOrbits,view.goldSolved],
    ['0.26.0',balance,goldCompared,goldOrbits,goldSolved]);
  assert.deepEqual([view.diamondAngles,view.diamondOrbits,view.diamondSolved],[0,0,false]);
  b.cancel();assert.throws(()=>b.confirm());assert.equal(store.db.size,0);
  store.load(src);
  assert.ok(!store.play().m.file(id).ready);
  for(let i=0;i<2;i++){
    const next=store.backup().exportFile();
    assert.deepEqual(JSON.parse(next).records,records);
    assert.equal(store.load(next).balance,balance);
  }
});

for(const failed of [key+'face',key+'beam:40',lab+'installed',lab+'E1:diamond']){
  test('S2 / quota at '+failed+' cannot leave an unfunded purchase or orphaned measurement',async()=>{
    const store=memory(),game=store.play(),{r,m}=game;
    ground(game);
    const put=store.db.set.bind(store.db);
    store.db.set=(k,v)=>{
      if(k===failed)throw new Error('QuotaExceededError');
      return put(k,v);
    };
    expose(m);
    assert.ok(await r.install('E1'));
    assert.equal(m.analyze('E1',id,75).points,4);
    assert.equal(r.balance,4);
    assert.equal(r.persistent,false);
    assert.equal(m.identify(4).points,0);
    const exported=store.backup().exportFile();
    const fresh=memory(),view=fresh.load(exported);
    assert.equal(view.diamondSolved,failed.startsWith(lab+'installed')||failed===lab+'E1:diamond');
    assert.equal(view.balance,failed===lab+'E1:diamond'?0:failed===lab+'installed'?20:12);
    assert.equal(fresh.play().r.has('E1'),failed===lab+'E1:diamond');
    assert.ok(!fresh.play().m.file(id).elements);
  });
}
