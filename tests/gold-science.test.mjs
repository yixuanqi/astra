import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {flightGalaxy,systemAt} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix as lab} from '../src/research.mjs';
import {metalPrefix as metal} from '../src/gold-science.mjs';
import {openBackup} from '../src/backup.mjs';
import {satelliteFieldSites} from '../src/field-research.mjs';
import {surfaceHeading} from '../src/rover.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer} from '../src/orbit.mjs';
import {createOrbitRecorder} from '../src/gold-orbit.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {goldAudit} from '../tools/workshop-budget.mjs';

const old=name=>readFileSync(new URL('fixtures/v0250-'+name+'.json',import.meta.url),'utf8');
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
  if(site.id==='gold')assert.equal(gain+second.points,0);
}
function ground(game){
  const {d,m}=game;
  assert.equal(d.scan(scan('gold')),4);
  assert.equal(d.land('gold',{...scan('gold'),landed:'gold'}),8);
  for(const site of sites('gold'))pair(game,site);
  for(const angle of [15,70])assert.equal(m.expose(angle).points,0);
  assert.equal(m.compare('texture').points,8);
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

test('W3 / separate the historical 33 pairs from the incremental three and their free experiment',()=>{
  const a=goldAudit();
  assert.deepEqual([a.tech.length,a.cost,a.first,a.pairs.length,a.fieldPoints],[22,444,424,36,396]);
  assert.deepEqual(a.sites.map(s=>[s.balance,s.elementEvidence,s.gravityEvidence]),
    [[12,false,false],[12,true,false],[12,true,false]]);
  assert.deepEqual([a.scan,a.land,...a.angles,a.experiment,a.repeat,a.base,a.eligible,a.afterFirst,a.short],
    [4,8,0,0,8,0,20,true,4,36]);
});

test('W3 / spend exactly 20, exit before the first result and close a 36 TP gap without repeating prizes',async()=>{
  const store=memory(),game=store.play();
  ground(game);
  const {r,m}=game;
  assert.deepEqual(account(r),[20,0,20]);
  const [lo,hi]=orbits('gold');
  assert.ok(m.weigh(lo).ok);
  assert.equal(m.weigh(lo).ok,false);
  assert.equal(r.requirements('D1')[0].met,false);
  assert.ok(m.weigh(hi).ok);
  assert.ok(m.file('gold').pair.ok);
  assert.equal(r.requirements('D1')[0].met,true);
  assert.equal(await r.install('D1'),false);
  const peer=store.play();
  assert.ok(await r.install('E1'));
  assert.equal(await peer.r.install('E1'),false);
  assert.deepEqual(account(store.play().r),[20,20,0]);
  assert.equal(peer.m.analyze('E1','gold',90).points,4);
  assert.equal(m.analyze('E1','gold',91).points,0);
  assert.equal(m.compare('texture').points,0);
  assert.equal(m.verify('surface').ok,false);
  assert.equal(await r.install('D1'),false);
  assert.deepEqual(account(r),[24,20,4]);
  for(const id of ['blue','belt','ochre','rings','drift','dawn','dusk','pulse','veil']){
    assert.equal(game.d.scan(scan(id)),4);
    assert.equal(game.d.scan(scan(id)),0);
  }
  assert.deepEqual(account(r),[60,20,40]);
  assert.ok(await r.install('D1'));
  assert.equal(m.analyze('D1','gold',92).points,4);
  assert.equal(m.analyze('D1','gold',93).points,0);
  for(const choice of ['whole','coating','unknown'])assert.equal(m.verify(choice).ok,false);
  assert.equal(m.verify('surface').points,0);
  assert.ok(store.play().m.file('gold').solved);
  assert.deepEqual(account(store.play().r),[64,60,4]);
});

test('W8 / high balance cannot substitute for a missing surface or a second independent altitude',async()=>{
  const store=memory();
  store.load(old('solved'));
  const game=store.play(),{r,m}=game;
  assert.equal(await r.install('E1'),false);
  assert.equal(await r.install('D1'),false);
  const [a,b,c]=sites('gold');
  pair(game,a);
  pair(game,sites('shoal')[0]);
  assert.equal(r.requirements('E1')[0].met,false);
  pair(game,c);
  assert.ok(await r.install('E1'));
  assert.equal(m.analyze('E1','gold',60).ok,false);
  assert.equal(m.expose(70).ok,false);
  pair(game,b);
  assert.equal(m.analyze('E1','gold',70).points,4);
  assert.equal(m.expose(45).ok,false);
  assert.ok(m.expose(70).ok);
  assert.equal(m.compare('texture').ok,false);
  assert.ok(m.expose(15).ok);
  assert.equal(m.compare('purity').ok,false);
  assert.equal(m.compare('texture').points,8);
  const {angles,elements}=m.file('gold');
  const diff=angles[0].readings.map((n,i)=>n-angles[1].readings[i]);
  assert.ok(diff[0]>diff[1]&&diff[1]>diff[2]);
  assert.ok(elements.lines.every(line=>line.deviation<=3));
  assert.ok(m.weigh(orbits('gold')[0]).ok);
  assert.ok(m.weigh(orbits('shoal')[0]).ok);
  assert.equal(await r.install('D1'),false);
  assert.ok(m.weigh(orbits('shoal')[1]).ok);
  assert.ok(await r.install('D1'));
  assert.equal(m.analyze('D1','gold',80).ok,false);
  assert.equal(m.analyze('D1','shoal',80).points,4);
  for(const site of sites('shoal').slice(1))pair(game,site);
  assert.equal(m.analyze('E1','shoal',90).points,0);
  assert.ok(m.file('shoal').elements.lines.every(line=>line.deviation>3));
  assert.equal(m.verify('surface').ok,false);
  assert.ok(m.weigh(orbits('gold')[1]).ok);
  assert.equal(m.analyze('D1','gold',100).points,0);
  assert.ok(m.file('gold').pair.density>2*m.file('shoal').pair.density);
  assert.ok(m.verify('surface').ok);
  const target=memory(),preview=target.load(store.backup().exportFile());
  assert.deepEqual([preview.goldOrbits,preview.shoalOrbits,preview.goldSolved],[2,2,true]);
  assert.deepEqual(account(target.play().r),account(r));
  assert.ok(target.play().r.ancient.file.solved);
});

async function solved(){
  const store=memory();
  store.load(old('plan'));
  const game=store.play(),{r,m}=game;
  ground(game);
  for(const arc of orbits('gold'))assert.ok(m.weigh(arc).ok);
  for(const tech of ['E1','D1']){
    assert.ok(await r.install(tech));
    assert.equal(m.analyze(tech,'gold',600).points,4);
  }
  assert.ok(m.verify('surface').ok);
  return store;
}

test('W4/W8 / refuse forged prices, answers, instruments and orbit frames atomically',async()=>{
  const source=await solved(),text=source.backup().exportFile();
  const target=memory();
  target.load(old('ice'));
  const original=new Map(target.db);
  for(const corrupt of [
    r=>r[metal+'15'].readings[0]++,
    r=>delete r[lab+'field:gold:2:section'],
    r=>delete r[metal+'contrast'],
    r=>r[metal+'case'].choice='whole',
    r=>r[metal+'case'].exposures[0]++,
    r=>r[metal+'gold:b'].frames[6].velocity[1]+=.1,
    r=>r[metal+'gold:b']=r[metal+'gold:a'],
    r=>r[metal+'gold:a'].id='shoal',
    r=>r[lab+'D1:gold'].basis.reverse(),
    r=>r[lab+'E1:gold'].basis[0].sample.normal=[1,0,0],
    r=>r[lab+'E1:gold'].points=500,
    r=>r[lab+'installed'].pop(),
    r=>r[metal+'contrast'].tp=8,
    (r,file)=>file.version='0.25.0'
  ]){
    const copy=JSON.parse(text);
    corrupt(copy.records,copy);
    assert.throws(()=>target.backup().preview(JSON.stringify(copy)),Error,corrupt.toString());
    assert.deepEqual(target.db,original);
  }
  const legacy=JSON.parse(old('plan'));
  legacy.records['astra:aurora:1']=[scan('gold')];
  assert.throws(()=>target.backup().preview(JSON.stringify(legacy)));
  const view=target.load(text);
  assert.deepEqual([view.goldSolved,view.balance,view.ancientPlan],[true,79,true]);
  assert.deepEqual(JSON.parse(target.backup().exportFile()).records,JSON.parse(text).records);
});

test('W8 / cross-page withdrawal and exact field repair require new observation and a new verdict',async()=>{
  const store=await solved(),{m,r}=store.play(),site=sites('gold')[2];
  store.db.delete(lab+'field:'+site.key+':section');
  assert.equal(m.verify('surface').ok,false);
  let f=m.file('gold');
  assert.ok(!f.solved&&!f.compared&&!f.elements&&f.density);
  assert.equal(r.surveyField(frame(site),65).points,0);
  f=store.play().m.file('gold');
  assert.ok(f.ready&&!f.solved&&!f.elements&&!f.compared&&f.density);
  assert.equal(m.analyze('E1','gold',700).points,4);
  for(const angle of [15,70])assert.ok(m.expose(angle).ok);
  assert.equal(m.compare('texture').points,8);
  assert.ok(!store.play().m.file('gold').solved);
  assert.ok(m.verify('surface').ok);
  assert.equal(store.play().r.balance,79);
});

test('W8 / withdrawal of one coast leaves reflectance intact and requires a new measurement',async()=>{
  const store=await solved(),{m}=store.play();
  store.db.delete(metal+'gold:b');
  assert.equal(m.verify('surface').ok,false);
  const f=m.file('gold');
  assert.ok(f.elements&&f.compared&&!f.solved&&!f.density&&f.orbits.length===1);
  assert.ok(m.weigh(orbits('gold')[1]).ok);
  const next=store.play();
  assert.ok(!next.m.file('gold').density);
  assert.ok(!next.m.file('gold').solved);
  assert.equal(next.m.analyze('D1','gold',800).points,4);
  assert.ok(next.m.verify('surface').ok);
  assert.equal(store.play().r.balance,79);
});

for(const [id,n,flags] of [
  ['ice',16,[false,false,false,false]],
  ['prior',86,[true,false,false,false]],
  ['plan',87,[true,true,false,false]],
  ['sample',88,[true,true,true,false]],
  ['solved',89,[true,true,true,true]]
])test('W4 / genuine v0.25.0 '+id+' preserves exact evidence, logistics and the available wallet',()=>{
  const source=old(id),original=JSON.parse(source),store=memory();
  assert.equal(original.version,'0.25.0');
  assert.equal(Object.keys(original.records).length,n);
  const b=store.backup(),initial=new Map(store.db),view=b.preview(source);
  assert.deepEqual([view.ancientPrior,view.ancientPlan,view.ancientSample,view.ancientSolved],flags);
  assert.deepEqual([view.goldCompared,view.goldSolved,view.goldOrbits,view.shoalOrbits],[false,false,0,0]);
  b.cancel();
  assert.throws(()=>b.confirm());
  assert.deepEqual(store.db,initial);
  store.load(source);
  for(let i=0;i<2;i++){
    const {m,r}=store.play();
    assert.deepEqual(account(r),id==='ice'?[12,12,0]:[311,200,111]);
    assert.ok(!r.has('E1')&&!r.has('D1')&&!m.file('gold').ready);
    const next=store.backup().exportFile();
    assert.deepEqual(JSON.parse(next).records,original.records);
    store.load(next);
  }
});
