import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearch,admission,researchPrefix,codes} from '../src/research.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {bayNormal,bayReading} from '../src/echo-bay.mjs';
import {bodies} from '../src/catalog.mjs';
import {createRecorder} from '../src/flyby.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {arcProfile,grain} from '../src/lab-art.mjs';

function lab(credits=3){
  const db=new Map(),storage=()=>({setItem:(k,v)=>db.set(k,v),getItem:k=>db.get(k)??null});
  const d=createDiscovery(bodies,storage);
  d.importLegacy({records:bodies.slice(0,credits).map(({id})=>({id,tick:4,position:[1,2,3]}))});
  return {db,d,storage,open:()=>createResearch(createDiscovery(bodies,storage),storage)};
}
const scan={id:'blue',tick:61,normal:[0,0,1],start:[0,1,0],distance:.25,from:20,to:40};
const clock={id:'pulse',tick:3000,period:4.8};

test('enter only on board, on a safe coast, on a stable orbit, or after stopping',()=>{
  const coast={engine:[0,0,0]},safe=()=>null,collision=()=>({time:2});
  assert.equal(admission(coast,false,null,safe),'');
  assert.ok(admission(coast,true,null,safe));
  assert.ok(admission(coast,false,null,collision));
  assert.ok(admission({...coast,sliding:'blue'},false,null,safe));
  assert.ok(admission({...coast,warning:{}},false,'blue',safe));
  assert.ok(admission({...coast,piloting:true},false,null,safe));
  assert.equal(admission({...coast,piloting:true},false,'blue',safe),'');
  assert.equal(admission({landed:'blue'},false,null,collision),'');
});
test('spending leaves scans in place, preserves old samples, and never charges before confirmation',async()=>{
  const {d,storage}=lab(0);
  d.land('blue');d.sample({id:'blue',tick:5,normal:[0,1,0]});
  const r=createResearch(d,storage);
  assert.equal(r.balance,13);
  assert.equal(await r.install('V2'),false);
  assert.equal(await r.install('S1',()=>false),false);
  assert.equal(r.spent,0);
  assert.ok(await r.install('S1'));
  assert.equal(r.balance,1);
  assert.equal(r.complete('P1',clock),0);
  assert.equal(await r.install('V1'),false);
  assert.equal(await r.install('S1'),false);
  d.scan({id:'blue',tick:20,position:[0,0,0]});
  assert.equal(r.balance,5);
  assert.equal(r.complete('S1',scan),16);
  assert.equal(r.balance,21);
  assert.ok(d.info('blue').landed&&d.info('blue').scanned);
});
test('two open pages cannot buy twice or overdraw with different choices',async()=>{
  const {open}=lab(),a=open(),b=open();
  assert.deepEqual(await Promise.all([a.install('N1'),b.install('M1')]),[true,false]);
  assert.equal(await b.install('N1'),false);
  assert.equal(b.balance,0);
  assert.deepEqual(b.installed,['N1']);
  assert.deepEqual(open().installed,['N1']);
});
test('sea and ice provide independent evidence, one reward, and allow later purchases after reload',async()=>{
  const {open}=lab(),a=open();
  await a.install('S1');
  assert.equal(a.complete('S1',{...scan,id:'drift'}),16);
  assert.equal(a.complete('S1',scan),0);
  assert.equal(a.complete('S1',scan),0);
  assert.ok(await a.install('P1'));
  assert.equal(a.complete('P1',clock),16);
  const b=open();
  assert.equal(b.earned,44);assert.equal(b.spent,24);
  assert.equal(b.balance,20);assert.equal(b.evidence.length,3);
  assert.equal(b.evidence.filter(e=>e.tech==='S1').reduce((n,e)=>n+e.points,0),16);
  assert.equal(b.complete('P1',clock),0);
});
test('legacy samples can be analyzed after changing equipment and leaving the planet',async()=>{
  const {d,open}=lab();
  d.sample({id:'drift',tick:6,normal:[0,0,1]});
  const sample=d.evidence.find(e=>e.type==='sample').key;
  const r=open();await r.install('B1');
  const m={id:'drift',sample,particle:5,tick:22};
  assert.equal(r.complete('B1',{...m,sample:'unknown'}),0);
  assert.equal(r.complete('B1',m),16);
  assert.equal(r.complete('B1',{...m,particle:1}),0);
  assert.equal(open().evidence[0].particle,5);
  assert.equal(open().balance,21);
});
test('untrusted prices, malformed entries, extra codes and unpaid devices cannot create TP',async()=>{
  const {db,open}=lab();
  db.set(researchPrefix+'installed',JSON.stringify(['S1','S1','V2','M1']));
  db.set(researchPrefix+'S1:blue',JSON.stringify({...scan,from:39,at:20,points:9000}));
  db.set(researchPrefix+'P1:pulse',JSON.stringify({...clock,at:22,points:500}));
  const r=open();
  assert.deepEqual(r.installed,['S1']);assert.equal(r.balance,0);
  assert.ok(db.has(researchPrefix+'S1:blue:damaged'));
  assert.equal(r.complete('S1',{...scan,points:999}),16);
  assert.equal(open().earned,28);
  db.set(researchPrefix+'installed','{bad');
  assert.equal(open().balance,12);
  assert.equal(db.get(researchPrefix+'installed:damaged'),'{bad');
});
test('a blocked store retains all six instrument results for this session',async()=>{
  const storage=()=>{throw new Error('disabled')};
  const d=createDiscovery(bodies,storage),r=createResearch(d,storage);
  for(const b of bodies)d.scan({id:b.id,tick:1,position:[0,0,0]});
  d.sample({id:'blue',tick:6,normal:[0,0,1]});
  const data={N1:{id:'space',tick:15,distance:12,position:[0,0,1]},S1:scan,P1:clock,
    M1:{id:'rings',tick:20,low:42,high:23,lowHeight:.3,highHeight:1},V1:{...scan,from:.3,to:1.2},
    B1:{id:'blue',tick:8,sample:d.evidence.at(-1).key,particle:3}};
  assert.ok(Object.keys(data).every(k=>codes.includes(k)));
  for(const k of Object.keys(data)){
    assert.ok(await r.install(k));assert.equal(r.complete(k,data[k]),16);
    assert.equal(r.complete(k,data[k]),0);
  }
  assert.equal(r.persistent,false);
  assert.equal(r.spent,72);
  assert.equal(r.balance,40+5+96-72);
});

function passage(){
  const start=bayNormal(0,.44),normal=bayNormal(0,.86);
  return {id:'blue',tick:2400,depth:24,start,normal,through:bayNormal(0,.65),
    from:bayReading(start).depth,to:bayReading(normal).depth,
    distance:10*Math.acos(start.reduce((sum,v,i)=>sum+v*normal[i],0))};
}

test('V2 follows the actual water sample and seabed profile, not the ice award or the wallet',async()=>{
  const {d,storage,open}=lab(9);
  const r=createResearch(d,storage);
  assert.equal(r.visible('V2'),false);
  d.sample({id:'blue',tick:1,normal:[0,0,1]});
  assert.equal(r.visible('V2'),true);
  assert.equal(await r.install('V2'),false);
  assert.ok(await r.install('S1'));
  assert.equal(r.complete('S1',{...scan,id:'drift'}),16);
  assert.equal(await r.install('V2'),false);
  assert.equal(r.complete('S1',scan),0);
  assert.equal(r.balance,45);
  assert.equal(r.available('V2'),true);
  assert.equal(await r.install('V2',()=>false),false);
  assert.equal(r.balance,45);
  assert.ok(await r.install('V2'));
  assert.equal(r.balance,21);
  const p=passage();
  assert.equal(r.complete('V2',{...p,depth:1}),0);
  assert.equal(r.complete('V2',{...p,through:p.start}),0);
  assert.equal(r.complete('V2',{...p,to:1}),0);
  assert.equal(r.complete('V2',p),24);
  const saved=open();
  assert.equal(saved.balance,45);
  assert.equal(saved.spent,36);
  assert.equal(saved.complete('V2',p),0);
  assert.equal(saved.evidence.find(e=>e.tech==='V2').depth,24);
  assert.deepEqual(saved.installed,['S1','V2']);
});
test('V2 cannot use a forged order or passage to bypass the missing water sample',async()=>{
  const {open,db}=lab(9),r=open();
  await r.install('S1');r.complete('S1',scan);
  assert.equal(await r.install('V2'),false);
  db.set(researchPrefix+'installed',JSON.stringify(['S1','V2']));
  db.set(researchPrefix+'V2:blue',JSON.stringify({...passage(),at:1,points:500}));
  const next=open();
  assert.deepEqual(next.installed,['S1']);assert.equal(next.earned,52);
});

test('P2 requires a measured period, spends exactly 24 TP and rewards one calibrated baseline',async()=>{
  const {open}=lab(5),r=open();
  assert.equal(r.visible('P2'),false);
  await r.install('P1');
  assert.equal(r.visible('P2'),true);
  assert.equal(r.complete('P1',{...clock,period:10}),0);
  assert.equal(r.available('P2'),false);
  r.complete('P1',clock);
  assert.equal(r.balance,24);
  assert.ok(await r.install('P2'));
  assert.equal(r.balance,0);
  const evidence={id:'pulse',tick:2520,a:{position:[-524,179,885],cycle:1,arrival:6.2},
    b:{position:[-544,179,885],cycle:3,arrival:15.6},distance:20,delay:-.2,correction:-.2};
  assert.equal(r.complete('P2',{...evidence,delay:0}),0);
  assert.equal(r.complete('P2',evidence),24);
  const saved=open();
  assert.equal(saved.spent,36);assert.equal(saved.balance,24);
  assert.equal(saved.complete('P2',evidence),0);
  assert.deepEqual(saved.installed,['P1','P2']);
});
test('older research awards survive two specialist purchases and a second tab cannot overspend',async()=>{
  const {open,d}=lab(9);
  d.sample({id:'blue',tick:1,normal:[0,0,1]});
  const a=open();
  await a.install('S1');a.complete('S1',scan);
  await a.install('P1');a.complete('P1',clock);
  assert.equal(a.balance,49);
  await a.install('N1');
  const b=open();
  assert.deepEqual(await Promise.all([a.install('V2'),b.install('P2')]),[true,false]);
  assert.equal(b.balance,13);
  assert.equal(a.complete('V2',passage()),24);
  assert.equal(await b.install('P2'),true);
  const saved=open();
  assert.equal(saved.balance,13);
  assert.equal(saved.spent,84);
  assert.deepEqual(saved.installed,['S1','P1','N1','V2','P2']);
});

function flyby(direction){
  const body=bodies.find(b=>b.id==='rings'),log=createRecorder(body);
  const a=direction*Math.PI/180;
  const sim=createFlightSession({...flightConfig,bodies,
    position:body.position.map((v,i)=>v+[15,0,24][i]),velocity:[2*Math.sin(a),0,-2*Math.cos(a)]});
  const state=sim.snapshot();
  for(let i=0;i<40*flightConfig.stepHz;i++){
    sim.advance(1/flightConfig.stepHz);
    sim.snapshot(state);
    const record=log.observe(state);
    if(record)return record;
  }
  assert.fail('A known low-speed flight should yield a curve');
}

test('N2 opens from the return baseline or an old ring observation, never from a scan alone',async()=>{
  const {open}=lab(9),r=open();
  assert.equal(r.visible('N2'),false);
  assert.ok(await r.install('N1'));
  assert.equal(r.balance,24);
  assert.equal(r.visible('N2'),true);
  assert.equal(await r.install('N2'),false);
  assert.equal(r.complete('N1',{id:'space',tick:20,distance:9,position:[0,0,0]}),16);
  assert.equal(r.available('N2'),true);
  assert.equal(await r.install('N2',()=>false),false);
  assert.equal(r.balance,40);
  assert.equal(await r.install('N2'),true);
  assert.equal(open().balance,16);

  const alt=lab(7);
  alt.d.observe({id:'rings',kind:'ring',tick:12,position:[1,2,3]});
  const other=alt.open();
  assert.equal(other.visible('N2'),true);
  assert.equal(await other.install('N2'),false);
  assert.ok(await other.install('N1'));
  assert.ok(await other.install('N2'));
  assert.deepEqual(alt.open().installed,['N1','N2']);
  assert.equal(other.balance,0);
});

test('N2 recomputes the first and latest flybys, compares both, and pays once across tabs',async()=>{
  const {open,db}=lab(5),a=open();
  await a.install('N1');
  a.complete('N1',{id:'space',tick:1,distance:8,position:[0,0,0]});
  const close=flyby(-5),wide=flyby(5);
  assert.equal(a.complete('N2',close),0);
  assert.ok(await a.install('N2'));
  const b=open();
  assert.equal(a.balance,0);
  assert.equal(a.latestFlyby,null);
  assert.equal(a.complete('N2',{...close,tick:close.tick-1}),0);
  assert.equal(a.complete('N2',{...close,turn:99,trace:[],points:999}),24);
  assert.ok(Math.abs(a.latestFlyby.turn-close.turn)<1e-5);
  assert.ok(a.latestFlyby.trace.length>3);
  const original=db.get(researchPrefix+'N2:rings');
  assert.equal(b.complete('N2',wide),0);
  assert.equal(b.balance,24);
  assert.equal(original,db.get(researchPrefix+'N2:rings'));
  const saved=open();
  assert.equal(saved.balance,24);
  assert.equal(saved.spent,36);
  assert.equal(saved.evidence.filter(e=>e.tech==='N2').length,1);
  assert.ok(Math.abs(saved.evidence.find(e=>e.tech==='N2').turn-close.turn)<1e-5);
  assert.ok(Math.abs(saved.latestFlyby.turn-wide.turn)<1e-5);
  const {points,peri}=arcProfile(saved.latestFlyby,260,52);
  assert.ok(points.some(p=>p[0]===peri[0]&&p[1]===peri[1]));
  assert.ok(points.every(([x,y])=>x>=0&&x<=260&&y>=0&&y<=52));
  const broken=JSON.parse(original);
  broken.exit.position[0]+=1;
  db.set(researchPrefix+'N2:rings',JSON.stringify(broken));
  const recovered=open();
  assert.equal(recovered.balance,0,'a comparison must not replace invalid paid evidence');
  assert.equal(recovered.latestFlyby,null);
  assert.ok(db.has(researchPrefix+'N2:rings:damaged'));
  assert.equal(recovered.complete('N2',wide),24);
  db.set(researchPrefix+'N2:rings:latest','not JSON');
  const refreshed=open();
  assert.equal(refreshed.balance,24);
  assert.equal(refreshed.latestFlyby,refreshed.evidence.find(e=>e.tech==='N2'));
  assert.ok(db.has(researchPrefix+'N2:rings:latest:damaged'));
});

test('ochre instruments record their own sites without minting second instrument awards',async()=>{
  const {d,open}=lab(7);
  for(const id of ['ochre','blue'])d.sample({id,tick:8,normal:[0,0,1]});
  const r=open();
  assert.ok(await r.install('B1'));
  for(const id of ['ochre','blue']){
    const sample=d.evidence.find(e=>e.type==='sample'&&e.id===id);
    const entry={id,tick:5,sample:sample.key,particle:2};
    if(id==='ochre'){
      assert.match(grain(sample,2).label,/碎屑|薄层|晶粒/);
      assert.equal(r.complete('B1',{...entry,id:'drift'}),0);
    }
    assert.equal(r.complete('B1',entry),id==='ochre'?16:0);
  }
  for(const tech of ['S1','V1']){
    assert.ok(await r.install(tech));
    const data=tech==='S1'?{...scan,from:4,to:7,trace:[4,6,7]}:{...scan,from:.2,to:1.4};
    assert.equal(r.complete(tech,{...data,id:'ochre'}),16);
    assert.equal(r.complete(tech,{...data,id:'drift'}),0);
  }
  const restored=open();
  assert.equal(restored.evidence.length,6);
  assert.equal(restored.earned,28+10+3*16);
  assert.equal(restored.evidence.filter(e=>e.id==='ochre').length,3);
});
