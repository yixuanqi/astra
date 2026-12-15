import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {flightGalaxy,layoutId} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {allFieldSites} from '../src/field-research.mjs';
import {surfaceHeading} from '../src/rover.mjs';
import {icePrefix} from '../src/ice-core.mjs';
import {strataPrefix} from '../src/strata.mjs';
import {microPrefix} from '../src/micro.mjs';
import {cruiseStops} from '../src/deep-space.mjs';
import {ancientEvidence} from '../src/ancient-evidence.mjs';

const deepPrefix=researchPrefix+'deep:'+layoutId+':';
const modes=['light','dark'],water='sample:blue:4';
const fixture=name=>JSON.parse(readFileSync(new URL('./fixtures/'+name+'.json',import.meta.url),'utf8')).records;
function load(name,edit){
  const records=name?fixture(name):{};
  edit?.(records);
  const db=new Map(Object.entries(records).map(([k,v])=>[k,JSON.stringify(v)]));
  const storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)});
  function open(){
    const d=createDiscovery(flightGalaxy,storage,{}),r=createResearch(d,storage,{},null);
    const file=()=>ancientEvidence({discovery:d,micro:r.micro.file,ice:r.ice.file,strata:r.strata.file,
      deep:r.deep.caseFile,timing:r.evidence.find(e=>e.tech==='P2')??null});
    return {d,r,file};
  }
  return {...open(),db,open};
}
const row=(f,id)=>f.rows.find(r=>r.id===id);

function pair(r,key){
  const {id,normal}=allFieldSites.find(e=>e.key===key);
  const car={id,normal,forward:surfaceHeading(normal),tick:42,phase:'drive',speed:0,turn:0};
  r.collectField(car);
  assert.ok(r.surveyField(car,car.tick).paired);
  return car;
}

// Continue through ordinary measurements. No merging of save slots, extra
// TP, prediction records or completed cases are supplied to these starts.
async function converge({r,d,file,open}){
  const a={position:[0,0,0],tick:0},b={position:[0,0,-180],tick:1900};
  const install=async id=>{if(!r.has(id))assert.ok(await r.install(id),id)};
  for(const {id} of flightGalaxy.slice(0,10))d.scan({id,...a});
  if(!r.micro.file.water){
    d.land('blue');
    d.sample(fixture('v0243-water')['astra:specimens:1'][0]);
    await install('B1');
    for(const i of [2,5])assert.ok(r.micro.observe(water,i,140+i,modes).ok);
    assert.ok(r.micro.observe('control',0,140,modes).ok);
  }
  if(!r.strata.file.solved){
    const wall=pair(r,'ochre:2'),glass=pair(r,'ochre:3'),impact=pair(r,'ochre:4');
    const layers={impact,glass,bed:wall,cap:wall,base:wall};
    for(const [i,[layer,car]] of Object.entries(layers).entries())
      assert.ok(r.strata.measure(layer,{...car,tick:100+i}).ok);
    assert.ok(r.strata.verify('water').ok);
  }
  assert.ok(r.micro.observe('sand',0,150,modes).ok);
  if(!r.ice.file.solved){
    const car=pair(r,'drift:4');
    for(const depth of [14,0,10,3,6]){
      assert.ok(r.ice.take(depth,{...car,tick:200+depth}).ok);
      assert.ok(r.ice.inspect(depth,240+depth,modes).ok);
    }
    assert.ok(r.ice.mark(10).ok&&r.ice.verify().ok);
  }
  if(!r.deep.solved){
    await install('S1');
    await install('S3');
    for(const band of ['ir','radio'])assert.ok(r.deep.observe('signal',band,a).ok);
    await install('P3');
    for(const station of [a,b])assert.ok(r.deep.locate(station).ok);
    for(const id of ['blue','drift'])assert.ok(r.deep.observe(id,'radio',b).ok);
    assert.ok(r.deep.verify('remote').ok);
  }
  assert.ok(!r.micro.file.solved&&!r.has('P2')&&!r.deep.visited);
  assert.equal(file().ready,false);
  assert.equal(file().pattern,null);
  assert.match(row(file(),'ice').hint,/假说/);
  const resumed=open();
  assert.deepEqual(resumed.file(),file());
  assert.ok(resumed.r.ice.propose('deposit').ok);
  return resumed;
}

const starts={
  water:['ready','empty','empty','empty'],
  ice:['empty','partial','empty','empty'],
  rock:['empty','empty','ready','empty'],
  echo:['empty','empty','empty','ready']
};
for(const [name,states] of Object.entries(starts)){
  test('N5 / v0.24.3 '+name+' origin can complete the timeline and reopen the same citations',async()=>{
    const session=load('v0243-'+name),{db,open}=session;
    const initial=new Map(db),before=session.file();
    assert.deepEqual(before.rows.map(r=>r.id),['water','ice','rock','echo']);
    assert.deepEqual(before.rows.map(r=>r.state),states);
    assert.ok(before.rows.every(r=>r.state==='ready'||r.hint.length>0));
    assert.equal(before.ready,false);
    assert.equal(before.basis,null);
    assert.equal(before.pattern,null);
    if(name==='ice'){
      assert.match(row(before,'ice').detail,/10 m/);
      assert.match(row(before,'ice').hint,/水样/);
    }
    assert.deepEqual(db,initial);
    const {r,file}=await converge(session);
    const balance=r.balance,after=new Map(db),done=file();
    assert.ok(done.ready&&done.rows.every(r=>r.state==='ready'));
    assert.deepEqual(done.pattern,[3,2]);
    const findings=f=>f.rows.map(({tick,...finding})=>finding);
    assert.deepEqual(findings(done),findings(load('v0240-ice').file()));
    assert.deepEqual(done.rows.map(r=>r.tick),[51,210,102,name==='echo'?5:0]);
    assert.deepEqual(done.basis.slides.map(s=>[s.key,s.particle]),[[water,2],[water,5],['sand',0],['control',0]]);
    assert.deepEqual(done.basis.slices.map(s=>s.depth),[0,3,6,10,14]);
    assert.deepEqual(done.basis.depth,10);
    assert.deepEqual(JSON.parse(JSON.stringify(done)),done);
    assert.deepEqual(open().file(),done);
    assert.equal(r.balance,balance);
    assert.deepEqual(db,after);
    for(const [key,value] of initial)if(key!==researchPrefix+'installed')assert.equal(db.get(key),value,key);
  });
}

test('N5 / unobserved sources have no hidden names, readings, peak or date',()=>{
  for(const name of [null,'v0242-satellites']){
    const f=load(name).file();
    assert.ok(f.rows.every(r=>r.state==='empty'&&r.tick===null&&r.hint&&r.age.includes('未知')));
    assert.doesNotMatch(JSON.stringify(f),/沧蓝|静夜|赭岩|层冰台|星落盆地|盐沫滩|10 m|7\.2|Ma|点群|同源/);
  }
  const old=load('v023-ledger');
  assert.ok(old.d.evidence.some(e=>e.type==='sample'&&e.id==='drift'));
  assert.equal(row(old.file(),'ice').state,'empty');
  assert.equal(old.file().pattern,null);
});

test('N5 / only paired clocks bound deposition, no extension to ice, water or the radio period',()=>{
  const f=load('v0243-ready').file();
  assert.match(row(f,'rock').age,/238 ± 4 Ma.*164 ± 3 Ma.*推断.*242 至 161 Ma/);
  assert.match(row(f,'rock').detail,/撞击.*流水.*火山灰/);
  assert.match(row(f,'echo').detail,/7\.2 s.*3\.1 s.*5\.6 s/);
  for(const id of ['water','ice','echo'])assert.match(row(f,id).age,/未知$/);
  const one=load('v0243-ready',db=>{db[strataPrefix+'glass'].age=166}).file();
  assert.match(row(one,'rock').age,/238 ± 4 Ma/);
  assert.doesNotMatch(row(one,'rock').age,/164|166|推断/);
  assert.match(row(one,'rock').hint,/火山玻璃/);
  assert.equal(one.basis,null);
  const noCap=load('v0243-ready',db=>{delete db[strataPrefix+'cap']}).file();
  assert.match(row(noCap,'rock').age,/238 ± 4 Ma.*164 ± 3 Ma/);
  assert.doesNotMatch(row(noCap,'rock').age,/推断/);
  assert.equal(noCap.ready,false);
});

test('N5 / each missing cited record sends the player to the affected investigation',()=>{
  for(const [key,id,action] of [
    [microPrefix+water+':5','water',/同一水样/],
    [microPrefix+'control:0','ice',/封装气泡/],
    [microPrefix+'sand:0','ice',/细砂/],
    [icePrefix+'core:6','ice',/补采 6 m/],
    [icePrefix+'view:0','ice',/明暗场/],
    [icePrefix+'mark','ice',/核验/],
    [icePrefix+'link','ice',/假说/],
    [strataPrefix+'case','rock',/形成顺序/],
    [researchPrefix+'S3:space','echo',/波段差异图/],
    [researchPrefix+'P3:space','echo',/第二站/],
    [deepPrefix+'drift:radio','echo',/射电背景/],
    [deepPrefix+'case','echo',/核验解释/]
  ]){
    const f=load('v0243-ready',db=>{delete db[key]}).file();
    assert.equal(f.ready,false,key);
    assert.equal(f.basis,null,key);
    assert.equal(row(f,id).state,'partial',key);
    assert.match(row(f,id).hint,action,key);
    if(id==='ice'||id==='water')assert.equal(f.pattern,null,key);
  }
});

test('N5 / no new basis for a different theory, another slide, P2 or a legacy close visit',()=>{
  const {file,r,open,db}=load('v0240-ice'),initial=file();
  assert.ok(initial.ready&&!r.has('P2')&&!r.deep.visited);
  assert.deepEqual(load('v0243-ready').file().basis,initial.basis);
  assert.ok(r.micro.observe('sand',3,111,modes).ok);
  const position=cruiseStops.find(t=>t.id==='signal').position;
  assert.ok(r.deep.observe('signal','radio',{position,tick:771}).ok);
  assert.ok(r.deep.visited);
  db.delete(microPrefix+'case');
  const reopened=open();
  assert.ok(!reopened.r.micro.file.solved&&reopened.r.ice.file.linked);
  assert.deepEqual(reopened.file().basis,initial.basis);
  db.delete(deepPrefix+'case');
  const near=open();
  assert.ok(near.r.deep.visited&&!near.r.deep.solved);
  assert.equal(near.file().ready,false);
  assert.equal(near.file().basis,null);
  const moved=load('v0240-ice',records=>{records[deepPrefix+'blue:radio'].tick++}).file();
  assert.ok(moved.ready);
  assert.notDeepEqual(moved.basis,initial.basis);
});
