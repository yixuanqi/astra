import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies,galaxy,systems,layoutId} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix,cost,reward} from '../src/research.mjs';
import {remoteFieldSites} from '../src/field-research.mjs';
import {stageNames} from '../src/survey.mjs';
import {deepNetwork} from '../src/deep-lab.mjs';
import {voyageNetwork,voyageDetail,crossLab} from '../src/voyage-lab.mjs';

const A={position:[0,0,0],tick:0},B={position:[0,0,-180],tick:456};
const body=id=>galaxy.find(b=>b.id===id);
const port=id=>systems.find(s=>s.id===id).position;
const prefix=researchPrefix+'survey:'+layoutId+':';
function fixture({funded=true,blocked=false}={}){
  const db=new Map(),events=new EventTarget();
  const storage=()=>{
    if(blocked)throw Error('denied');
    return {getItem:key=>db.get(key)??null,setItem:(key,value)=>db.set(key,value)};
  };
  const fresh=()=>{
    const d=createDiscovery(galaxy,storage,events);
    if(funded)for(const {id} of bodies)d.scan({id,...A});
    return {d,r:createResearch(d,storage,events,null)};
  };
  const sync=key=>events.dispatchEvent(Object.assign(new Event('storage'),{key,newValue:db.get(key)}));
  return {db,fresh,sync,...fresh()};
}
async function optics(r){
  assert.ok(await r.install('S1'));
  assert.ok(await r.install('S3'));
}
async function receiver(r){
  await optics(r);
  r.deep.observe('signal','ir',A);r.deep.observe('signal','radio',A);
  assert.ok(await r.install('P3'));
}
function cinder(r){
  assert.ok(r.deep.observe('cinder','visible',A).ok);
  assert.ok(r.deep.observe('cinder','ir',A).ok);
}
function frost(r){
  assert.ok(r.deep.observe('frost','ir',A).ok);
  assert.ok(r.sky.locate('frost',A).ok);
  assert.ok(r.sky.locate('frost',B).ok);
}

test('the physical catalogue is complete but a new chart reveals no remote names or deposits',()=>{
  const {r}=fixture({funded:false}),sky=r.sky;
  assert.equal(galaxy.length,18);
  assert.equal(r.balance,0);
  assert.equal(Object.keys(stageNames).length,5);
  for(const b of bodies)assert.equal(sky.status(b.id),'located');
  for(const id of ['amber','prism','frost','gloam','dune','caldera','brine','bogus'])assert.equal(sky.status(id),'hidden');
  assert.equal(sky.status('cinder'),'anomaly');
  assert.ok(!sky.known('cinder')&&!sky.known('prism')&&sky.known('home'));
  assert.ok(!r.deep.observe('frost','visible',A).ok);
  assert.ok(!r.sky.resolve('cinder',A).ok&&!r.sky.locate('frost',A).ok);
  const text=deepNetwork(r,'S3')+voyageNetwork(r,'A4')+crossLab(r)+
    ['A4','C4','N4'].map(k=>voyageDetail(r,k,false,false)).join('');
  for(const word of ['烬红星','霜白星','晶潮星','珀沙星',...remoteFieldSites.flatMap(s=>[s.name,s.resource])])
    assert.ok(!text.includes(word),word);
});
test('optical candidates persist; installation alone reveals no distances or planetary identity',async()=>{
  const {r,fresh}=fixture();
  assert.ok(r.deep.observe('cinder','visible',A).ok);
  assert.equal(fresh().r.sky.status('cinder'),'candidate');
  await optics(r);
  assert.equal(r.sky.status('frost'),'anomaly');
  assert.equal(r.sky.status('cinder'),'candidate');
  assert.equal(r.sky.status('amber'),'hidden');
  assert.ok(!await r.install('S4'));
  assert.ok(r.deep.observe('cinder','ir',A).ok);
  assert.equal(r.sky.status('cinder'),'located');
  assert.equal(r.sky.status('amber'),'candidate');
  assert.ok(!r.sky.known('amber'));
  assert.equal(r.sky.label('cinder'),'烬红星系');
  assert.equal(fresh().r.sky.status('cinder'),'located');
});
test('spectral identification works in either order without advancing the echo case',async()=>{
  const {r}=fixture();await optics(r);
  r.deep.observe('cinder','ir',A);
  assert.equal(r.sky.status('cinder'),'candidate');
  r.deep.observe('cinder','radio',A);
  assert.ok(!r.sky.known('cinder')&&!r.available('P3'));
  r.deep.observe('cinder','visible',B);
  assert.ok(r.sky.known('cinder'));
  assert.equal(r.evidence.length,0);
  assert.equal(r.balance,12);
});
test('P3 needs a distinct baseline for each source, tolerates reloading and rejects unsafe readings',async()=>{
  const {r,fresh}=fixture();await receiver(r);
  assert.ok(!r.sky.locate('frost',A).ok);
  r.deep.observe('frost','ir',A);
  assert.equal(r.sky.status('frost'),'candidate');
  for(const bad of [null,{...A,warning:{}},{...A,landed:'blue'},{...A,sliding:'blue'},
    {...A,recoveryFailed:true},{...A,position:body('frost').position}]){
    assert.ok(!r.sky.locate('frost',bad).ok);
  }
  assert.ok(!r.sky.locate('cinder',A).ok);
  assert.ok(r.sky.locate('frost',A).ok);
  const next=fresh().r;
  assert.equal(next.sky.bearings('frost').length,1);
  assert.deepEqual(next.deep.bearings,[]);
  for(const position of [[0,0,47.99],body('frost').position.map(x=>x/2)])
    assert.ok(!next.sky.locate('frost',{...B,position}).ok);
  assert.equal(next.sky.locate('frost',B).points,24);
  assert.equal(next.sky.bearings('frost').length,2);
  const fix=next.sky.fix('frost');
  assert.equal(fix.baseline,180);
  assert.ok(fix.error<.01&&Math.hypot(...fix.position.map((x,i)=>x-body('frost').position[i]))<.01);
  assert.equal(next.deep.fix,null);
  assert.ok(!next.deep.select('signal'));
  assert.equal(next.sky.locate('frost',B).points,0);
  assert.equal(next.deep.locate(A).points,0);
  assert.equal(next.deep.locate(B).points,0);
  const restored=fresh().r;
  assert.ok(restored.deep.fix&&restored.sky.fix('frost'));
  assert.equal(restored.evidence.filter(e=>e.tech==='P3').length,2);
  assert.equal(restored.balance,36);
});
test('a legacy P3 echo solution never identifies the other star or awards P3 again',async()=>{
  const {r,fresh}=fixture();await receiver(r);
  r.deep.locate(A);assert.equal(r.deep.locate(B).points,24);
  const old=fresh().r;
  assert.ok(!old.sky.known('frost')&&old.deep.fix);
  frost(old);
  assert.equal(old.balance,36);
  assert.equal(fresh().r.balance,36);
});
test('S4 has its own purchase and observation gates, and does not create a visit, scan or landing',async()=>{
  const {r,d,fresh}=fixture();await receiver(r);cinder(r);frost(r);
  assert.deepEqual([cost('S4'),reward('S4')],[20,24]);
  assert.ok(!r.sky.resolve('cinder',A).ok);
  assert.ok(!await r.install('S4',()=>false));
  assert.ok(await r.install('S4'));
  for(const bad of [null,{...A,tick:-1},{...A,position:body('amber').position},{...A,recoveryFailed:true}])
    assert.ok(!r.sky.resolve('cinder',bad).ok);
  assert.equal(r.complete('S4',{id:'amber',...A}),0);
  assert.equal(r.sky.resolve('cinder',A).points,24);
  assert.equal(r.sky.resolve('cinder',A).points,0);
  assert.equal(r.sky.resolve('frost',B).points,0);
  for(const id of ['amber','prism']){
    assert.equal(r.sky.status(id),'located');
    assert.equal(r.sky.label(id),body(id).name);
    assert.equal(d.info(id).seen,false);
    assert.equal(r.sky.arrivals.has(body(id).system),false);
    const rec=r.evidence.find(e=>e.id===id);
    assert.ok(rec.angle>0&&Number.isFinite(rec.orientation)&&rec.distance>4000);
  }
  const next=fresh().r;
  assert.equal(next.balance,40);
  assert.ok(next.sky.imaged('amber')&&next.sky.imaged('prism'));
  assert.equal(next.sky.sample(port('cinder')),'cinder');
  assert.equal(next.sky.points,0);
});
test('an S4 image dependent on a later P3 installation replays, forged results are recomputed',async()=>{
  const {r,fresh,db}=fixture();await optics(r);cinder(r);
  r.deep.observe('signal','ir',A);r.deep.observe('signal','radio',A);
  assert.ok(await r.install('S4'));
  assert.equal(r.sky.resolve('cinder',A).points,24);
  assert.ok(await r.install('P3'));frost(r);
  assert.equal(r.sky.resolve('frost',A).points,0);
  const key=researchPrefix+'S4:prism';
  db.set(key,JSON.stringify({...JSON.parse(db.get(key)),distance:1,points:1e6,angle:123}));
  const next=fresh().r;
  assert.equal(next.balance,r.balance);
  assert.equal(next.evidence.find(e=>e.id==='prism').angle,r.evidence.find(e=>e.id==='prism').angle);
  db.delete(prefix+'first');
  const missing=fresh().r;
  assert.ok(!missing.sky.known('frost')&&!missing.sky.imaged('prism'));
  assert.ok(missing.sky.imaged('amber'));
});
test('manual discovery is physical, repeat-safe and restores even outside the old 320 u arrival log',()=>{
  const {r,fresh}=fixture({funded:false});
  const [x,y,z]=port('frost');
  assert.equal(r.sky.sample([x+601,y,z]),'');
  assert.equal(r.sky.status('frost'),'hidden');
  assert.equal(r.sky.sample([x+599,y,z]),'frost');
  assert.ok(r.sky.independent('frost')&&r.sky.known('prism'));
  assert.equal(r.balance,8);
  assert.ok(!r.sky.arrivals.has('frost'));
  const loaded=fresh().r;
  loaded.sky.sample([x,y,z]);
  assert.ok(loaded.sky.arrivals.has('frost'));
  assert.equal(loaded.balance,8);
  loaded.sky.sample(port('cinder'));
  assert.equal(fresh().r.balance,16);
});
test('older visits, physical records, and individual field entries each independently preserve known worlds',()=>{
  for(const source of ['arrival','land','scan','sample','field','see']){
    const {db,d,r,fresh}=fixture({funded:false});
    const site=remoteFieldSites.find(s=>s.id==='prism');
    if(source==='arrival')db.set('astra:arrivals:1:'+layoutId+':frost',JSON.stringify(port('frost')));
    if(source==='land')d.land('prism');
    if(source==='scan')d.scan({id:'frost',...A});
    if(source==='sample')d.sample({...site,tick:42});
    if(source==='field')r.collectField({...site,tick:42,phase:'drive'});
    if(source==='see')d.see('prism');
    const next=fresh().r;
    assert.ok(next.sky.known('frost')&&next.sky.resolved('prism'),source);
    next.sky.sample(port('frost'));
    assert.equal(next.sky.points,0);
    assert.equal(next.balance,r.balance);
  }
});
test('retained v0.16 optical observations and damaged encounter data never grant a free route',()=>{
  const {db,fresh}=fixture({funded:false});
  db.set(researchPrefix+'deep:'+layoutId+':frost:visible',JSON.stringify(A));
  db.set(prefix+'entry:frost',JSON.stringify({position:[0,0,0],independent:true}));
  db.set(prefix+'first','{');
  const {r}=fresh();
  assert.ok(r.deep.has('frost','visible'));
  assert.equal(r.sky.status('frost'),'anomaly');
  assert.equal(r.balance,0);
  assert.ok(db.has(prefix+'first:damaged')&&db.has(prefix+'entry:frost:damaged'));
});
test('repeat discoveries and cross-tab updates merge without re-awarding TP',()=>{
  const {r,fresh,sync}=fixture({funded:false}),b=fresh().r;
  r.sky.sample(port('frost'));
  sync(prefix+'entry:frost');
  assert.equal(b.balance,8);
  assert.equal(b.sky.status('prism'),'located');
  b.sky.sample(port('frost'));
  assert.equal(r.balance,8);
  assert.equal(fresh().r.balance,8);
});
test('disabled storage keeps both observation branches and their measurements for this session',async()=>{
  const {r}=fixture({blocked:true});
  await receiver(r);cinder(r);frost(r);
  assert.ok(await r.install('S4'));
  assert.ok(r.sky.resolve('frost',B).ok);
  assert.equal(r.persistent,false);
  assert.equal(r.balance,40);
});
