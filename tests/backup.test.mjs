import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {version as currentVersion} from '../src/version.mjs';
import {openBackup,openBackupSession,needsRecovery,backupLimit} from '../src/backup.mjs';
import {flightGalaxy as bodies,layoutId,sector} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createJournal} from '../src/journal.mjs';
import {createRover,surfaceHeading} from '../src/rover.mjs';
import {createFieldGuide} from '../src/field-guide.mjs';
import {allFieldSites} from '../src/field-research.mjs';
import {createResearch,researchPrefix as lab} from '../src/research.mjs';
import {createWaypointLog} from '../src/flight-lab.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {outpostKey} from '../src/outposts.mjs';
import {satellitePrefix} from '../src/satellite-science.mjs';

const steps=flightConfig.stepHz;
const discover='astra:discovery:1:',deep=lab+'deep:'+layoutId+':';
const journalKey='astra:aurora:1',sampleKey='astra:specimens:1',safeKey='astra:safe:1';
const point={position:[0,0,0],tick:5},other={position:[0,0,-180],tick:1900};
const origin={id:'blue',...point,version:'0.3.0'};

test('N1/N2 / v0.20.1 import preserves the solved-only v0.20.0 ledger and rejects detached near/solution keys',()=>{
  const old=JSON.parse(readFileSync(new URL('fixtures/v020-save.json',import.meta.url)));
  const source=memory(Object.entries(old));
  const file={...JSON.parse(source.open().exportFile()),version:'0.20.1'};
  const target=memory(),client=target.open(),text=JSON.stringify(file);
  assert.equal(client.preview(text).balance,73);
  client.confirm();
  const {r}=play(target.open());
  assert.ok(r.deep.caseFile.solved&&!r.deep.caseFile.visited);
  assert.equal(r.deep.caseFile.near,null);
  assert.equal(r.deep.caseFile.traces.signal.tick,5);
  assert.equal(r.deep.caseFile.fix.b.tick,1900);
  assert.deepEqual(summary(target.open()),summary(source.open()));
  const before=new Map(target.db);
  for(const key of [deep+'drift:radio',deep+'bearing',lab+'P3:space']){
    const bad=JSON.parse(text);
    delete bad.records[key];
    assert.throws(()=>target.open().preview(JSON.stringify(bad)));
  }
  const bad=JSON.parse(text);
  bad.records[deep+'near']={position:[1970.001,-360,-2200],tick:4};
  assert.throws(()=>target.open().preview(JSON.stringify(bad)));
  assert.deepEqual(target.db,before);
});

test('N1/N2 / repair isolates broken verdicts, respects storage denial and cannot touch an imported save',()=>{
  const old=JSON.parse(readFileSync(new URL('fixtures/v020-save.json',import.meta.url)));
  const complete=memory(Object.entries(old)).open().exportFile();
  for(const fail of [true,false]){
    const db=memory(Object.entries(old));
    db.db.delete(deep+'drift:radio');
    db.fail=k=>fail&&k.endsWith(':damaged');
    const backup=db.open(),{r}=play(backup);
    assert.throws(()=>backup.storage().removeItem('private'));
    const saved=new Map(db.db);
    r.deep.observe('drift','radio',point);
    assert.ok(r.deep.caseFile.ready&&!r.deep.solved&&!play(db.open()).r.deep.solved);
    assert.equal(r.persistent,!fail);
    assert.ok(r.deep.verify('remote').ok&&r.deep.solved);
    if(fail)assert.deepEqual(db.db,saved);
    else{
      assert.equal(db.db.get(deep+'case:damaged'),'"remote"');
      assert.equal(backup.exportFile().includes(':damaged'),false);
    }
    const replace=db.open();
    replace.preview(complete);
    replace.confirm();
    assert.throws(()=>backup.storage().removeItem(deep+'case'));
    assert.ok(play(db.open()).r.deep.solved);
  }
});
const sand='amber:2',ice='prism:2';
const frame=key=>{
  const {id,normal}=allFieldSites.find(s=>s.key===key);
  return {id,normal,forward:surfaceHeading(normal),tick:42,phase:'drive'};
};
function memory(entries=[]){
  const db=new Map(entries),writes=[];
  const api={
    db,writes,events:new EventTarget(),
    getItem:k=>db.get(k)??null,
    setItem(k,v){
      writes.push(k);
      if(api.fail?.(k,v))throw Error('quota');
      db.set(k,v);
    },
    removeItem(k){writes.push(k);db.delete(k)},
    put:(k,v)=>db.set(k,JSON.stringify(v)),
    open:options=>openBackup({storage:()=>api,events:api.events,...options})
  };
  return api;
}
function play(backup){
  const store=backup.storage;
  const d=createDiscovery(bodies,store,{}),j=createJournal(bodies,store);
  j.restoreEvidence(d.evidence);
  const rover=createRover(bodies,store),guide=createFieldGuide(store);
  d.importLegacy({records:j.records,observations:j.observations,samples:rover.samples});
  const r=createResearch(d,store,{},null,{sections:guide.entries,samples:rover.samples});
  return {d,j,r,rover,guide,net:r.outposts,log:createWaypointLog(store)};
}
function summary(b){
  const {j,d,r,rover,guide,log,net}=play(b);
  return {
    anchors:j.anchors,records:j.records,observations:j.observations,trail:j.trail,history:j.history,
    samples:rover.samples,evidence:d.evidence,points:d.points,installed:r.installed,earned:r.earned,
    spent:r.spent,balance:r.balance,reports:r.evidence,solved:r.deep.solved,near:r.deep.visited,
    measurements:guide.entries,waypoints:log.points,field:r.field(sand),stock:r.voyage.stock(sand),
    spectrum:r.sky.spectrum(sector.systems[0].id),arrived:r.sky.arrivals.has(sector.systems[0].id),
    stations:net.stations,shipments:net.shipments
  };
}
async function expedition(){
  const source=memory();
  source.put(sampleKey,[frame('drift:2')]);
  const b=source.open(),{d,j,r,net,log,guide}=play(b);
  const flight=createFlightSession({...flightConfig,bodies,layoutId});
  flight.advance(1.5,()=>({mode:'guided',throttle:1}));
  j.saveAnchors(flight.safeAnchors());
  j.save(bodies.slice(0,10).map(({id})=>({id,...point})));
  j.sample({...point,environment:{cloud:.8,atmosphere:.12}});
  j.flush();d.importLegacy({records:j.records,observations:j.observations});
  log.mark([1,2,-4],[1,1,1]);
  for(const k of ['S1','S3'])assert.equal(await r.install(k),true);
  assert.ok(r.deep.observe('signal','ir',point).ok);
  assert.ok(r.deep.observe('signal','radio',point).ok);
  assert.ok(await r.install('P3'));
  for(const s of [point,other])assert.ok(r.deep.locate(s).ok);
  for(const id of ['blue','drift'])assert.ok(r.deep.observe(id,'radio',other).ok);
  assert.ok(r.deep.verify('remote').ok);
  const target=sector.systems[0];
  for(let i=0;i<2;i++)assert.ok(r.sky.observeSector(target.id,point).ok);
  assert.equal(r.sky.sample(target.position),target.id);
  for(const key of [sand,ice]){
    const car=frame(key),body=bodies.find(o=>o.id===car.id);
    const ship={landed:car.id,position:body.position.map((x,i)=>x+body.radius*car.normal[i])};
    net.connect(ship,()=>car,(_,n)=>n.slice());
    r.collectField(car);
    assert.equal(r.surveyField(guide.measure(car),65).points,12);
    assert.ok((await net.build()).ok);
  }
  assert.ok(r.voyage.refine(sand));
  net.step(40*steps);
  assert.ok((await net.send(sand,ice)).ok);
  net.step((net.duration(sand,ice)-21)*steps);
  net.flush();
  assert.equal(net.shipments[0].remaining,21);
  return source;
}

const geology=lab+'strata:'+layoutId+':';
const strataSites={impact:'ochre:4',glass:'ochre:3',bed:'ochre:2',cap:'ochre:2',base:'ochre:2'};
function rockLedger(){
  const source=memory(),{r}=play(source.open());
  for(const key of new Set(Object.values(strataSites))){
    const car=frame(key);
    r.collectField(car);
    assert.equal(r.surveyField(car,car.tick).points,12);
  }
  return source;
}
function traceStrata(source,ids=Object.keys(strataSites)){
  const {r}=play(source.open());
  for(const [i,id] of ids.entries()){
    const car={...frame(strataSites[id]),speed:0,turn:0,tick:100+i};
    assert.ok(r.strata.measure(id,car).ok,id);
  }
  return r;
}

test('N3/S1 / importing a v0.21.0 geologic survey retains the three pairs without assigning any ages',()=>{
  const source=rockLedger(),file=JSON.parse(source.open().exportFile());
  file.version='0.21.0';
  const target=memory(),client=target.open();
  const preview=client.preview(JSON.stringify(file));
  assert.equal(preview.balance,36);
  assert.equal(preview.strataReadings,0);
  assert.equal(preview.strataSolved,false);
  client.confirm();
  const {r}=play(target.open());
  for(const k of new Set(Object.values(strataSites)))assert.ok(r.field(k).paired);
  assert.deepEqual(JSON.parse(target.open().exportFile()).records,file.records);
  assert.ok(!r.strata.file.ready&&!r.strata.file.solved);
});

test('N3/S1 / partial dates, all measurements and a confirmed history survive transfer in either direction',()=>{
  const source=rockLedger(),target=memory();
  const phases=[source.open().exportFile()];
  for(const ids of [['impact','glass'],['bed','cap','base']]){
    traceStrata(source,ids);
    phases.push(source.open().exportFile());
  }
  assert.ok(play(source.open()).r.strata.verify('water').ok);
  phases.push(source.open().exportFile());
  for(const i of [1,2,3,3,1,0]){
    const client=target.open(),preview=client.preview(phases[i]);
    assert.equal(preview.strataReadings,[0,2,5,5][i]);
    assert.equal(preview.strataSolved,i===3);
    assert.equal(preview.balance,36);
    client.confirm();
    client.dispose();
    const restored=target.open(),{r}=play(restored);
    assert.equal(r.strata.file.ready,i>=2);
    assert.equal(r.strata.file.solved,i===3);
    assert.equal(r.balance,36);
    assert.deepEqual(JSON.parse(restored.exportFile()).records,JSON.parse(phases[i]).records);
    restored.dispose();
  }
});

test('N3/S2 / reject mismatched provenance, forged readings or a detached history before modifying the destination',()=>{
  const source=rockLedger();
  assert.ok(traceStrata(source).strata.verify('water').ok);
  const text=source.open().exportFile();
  const target=rockLedger(),client=target.open(),before=new Map(target.db);
  const count=target.writes.length;
  const glass=geology+'glass',impact=geology+'impact',bed=geology+'bed',cap=geology+'cap';
  const cases=[
    d=>d[geology+'other']=d[bed],
    d=>d[glass].age++,d=>d[impact].error=0,d=>d[impact].fraction=d[glass].fraction,
    d=>{delete d[geology+'case'];delete d[glass].age},
    d=>d[bed].layer=d[cap].layer,d=>d[cap].site=d[glass].site,
    d=>d[glass].normal=d[impact].normal,d=>d[bed].v++,
    d=>d[lab+'field:ochre:3:sample'].tick++,
    d=>delete d[lab+'field:ochre:2:section'],
    d=>d[lab+'field:ochre:4:section'].forward=d[lab+'field:ochre:4:section'].forward.map(n=>-n),
    d=>d[geology+'case'].choice='wind',d=>d[bed].tick++,
    d=>{for(const id of Object.keys(strataSites))delete d[geology+id]},
    ...Object.keys(strataSites).map(id=>d=>delete d[geology+id])
  ];
  for(const mutate of cases){
    const file=JSON.parse(text);
    mutate(file.records);
    client.preview(text);
    assert.throws(()=>client.preview(JSON.stringify(file)),String(mutate));
    assert.throws(()=>client.confirm());
  }
  assert.equal(target.writes.length,count);
  assert.deepEqual(target.db,before);
});

test('N3/S2/S3 / restore the original layer after a failed import and detect late fieldwork before confirmation',()=>{
  const source=rockLedger(),target=rockLedger();
  assert.ok(traceStrata(source).strata.verify('water').ok);
  const text=source.open().exportFile();
  traceStrata(target,['bed']);
  const client=target.open(),before=new Map(target.db);
  client.preview(text);
  target.fail=k=>k===geology+'case';
  assert.throws(()=>client.confirm(),/已保留/);
  assert.deepEqual(target.db,before);
  target.fail=null;
  client.preview(text);
  traceStrata(target,['impact']);
  const revised=new Map(target.db);
  assert.throws(()=>client.confirm(),/变化/);
  assert.deepEqual(target.db,revised);
  const {readings,solved}=play(target.open()).r.strata.file;
  assert.ok(readings.impact&&readings.bed&&!readings.glass&&!solved);
});

const oldSlide=readFileSync(new URL('fixtures/v022-ledger.json',import.meta.url),'utf8');
const micro=lab+'micro:'+layoutId+':',water='sample:blue:4',first=lab+'B1:'+water;
const observe=(r,key,i)=>assert.ok(r.micro.observe(key,i,140+i,['light','dark']).ok,key+' '+i);
function oldLedger(){
  const source=memory(),client=source.open();
  const preview=client.preview(oldSlide);
  assert.equal(preview.version,'0.22.0');
  assert.equal(preview.balance,110);
  client.confirm();
  return source;
}
function microLedger(){
  const source=oldLedger(),{r}=play(source.open());
  for(const [key,i] of [['sand',0],[water,2],['control',0],[water,5]])observe(r,key,i);
  assert.ok(r.micro.verify('possible').ok);
  return source;
}

test('N4/S1 / v0.22.0 B1 first reading and confirmed geology do not stand in for microscope revisits',()=>{
  const source=oldLedger(),before=JSON.parse(oldSlide).records;
  const {r,net}=play(source.open());
  assert.ok(r.strata.file.solved&&r.deep.solved&&!r.deep.visited);
  assert.equal(net.shipments[0].remaining,21);
  assert.equal(r.evidence.find(e=>e.tech==='B1').particle,0);
  assert.deepEqual(JSON.parse(source.open().exportFile()).records,before);
  assert.equal(r.micro.file.observations.length,0);
  assert.ok(!r.micro.file.ready&&!r.micro.file.solved);
  for(const i of [0,2,2,5])observe(r,water,i);
  assert.equal(r.balance,110);
  assert.equal(r.micro.file.water,water);
  const next=JSON.parse(source.open().exportFile()).records;
  for(const [key,item] of Object.entries(before))assert.deepEqual(next[key],item,key);
  assert.equal(Object.keys(next).length,Object.keys(before).length+3);
});

test('N4/S1 / partial, ready, confirmed and repeated transfers keep both ledgers independent',()=>{
  const source=oldLedger(),target=memory(),{r}=play(source.open());
  const phases=[oldSlide];
  for(const [key,i] of [['sand',0],[water,5],['control',0],[water,2]]){
    observe(r,key,i);
    phases.push(source.open().exportFile());
  }
  assert.ok(r.micro.verify('possible').ok);
  phases.push(source.open().exportFile());
  for(const i of [1,2,3,4,5,5,3,0]){
    const client=target.open(),preview=client.preview(phases[i]);
    assert.equal(preview.microReadings,Math.min(i,4));
    assert.equal(preview.microSolved,i===5);
    assert.ok(preview.strataSolved);
    assert.equal(preview.measurements,4);
    client.confirm();client.dispose();
    const reloaded=target.open(),{r}=play(reloaded);
    assert.equal(r.micro.file.ready,i>=4);
    assert.equal(r.micro.file.solved,i===5);
    assert.equal(r.balance,110);
    assert.deepEqual(JSON.parse(reloaded.exportFile()).records,JSON.parse(phases[i]).records);
    reloaded.dispose();
  }
});

test('N4/S1 / control and sand alone need no water sample, B1 first award or geologic verdict',async()=>{
  const source=rockLedger(),r=traceStrata(source,['bed']);
  assert.ok(await r.install('B1'));
  observe(r,'control',0);observe(r,'sand',3);
  const target=memory(),client=target.open();
  const preview=client.preview(source.open().exportFile());
  assert.equal(preview.strataReadings,1);
  assert.equal(preview.microReadings,2);
  assert.equal(preview.balance,24);
  assert.equal(preview.measurements,0);
  client.confirm();
  const {r:next}=play(target.open());
  assert.ok(next.micro.file.sand&&next.micro.file.control&&!next.micro.file.ready);
  assert.ok(!next.strata.file.solved&&!next.micro.file.solved);
});

test('N4/S1 / all six particles per surface stay linked to one first reading even off the rover shelf',async()=>{
  const source=rockLedger(),{d,r}=play(source.open());
  const planets=[...new Set(allFieldSites.map(s=>s.id))];
  for(const id of planets)assert.equal(d.sample({id,tick:119,normal:[0,0,1]}),['gold','diamond'].includes(id)?0:5);
  assert.ok(await r.install('B1'));
  const before=r.balance;
  for(const s of d.evidence.filter(e=>e.type==='sample')){
    for(const i of [5,0,1,2,3,4])observe(r,s.key,i);
  }
  const text=source.open().exportFile(),target=memory(),client=target.open();
  const preview=client.preview(text);
  assert.equal(preview.samples,0);
  assert.equal(preview.measurements,planets.length);
  assert.equal(preview.microReadings,planets.length*6);
  assert.equal(preview.balance,before+16);
  client.confirm();
  const {r:next}=play(target.open());
  assert.equal(next.evidence.filter(e=>e.tech==='B1'&&e.particle===5).length,planets.length);
  assert.equal(next.micro.file.sand,false);
  assert.equal(next.balance,before+16);
  assert.deepEqual(JSON.parse(target.open().exportFile()).records,JSON.parse(text).records);
});

test('N4/S2 / reject misplaced particles, missing modes, swapped layers and unsupported conclusions atomically',()=>{
  const good=microLedger().open().exportFile(),target=oldLedger(),client=target.open();
  const before=new Map(target.db),writes=target.writes.length;
  const a=micro+water+':2',b=micro+water+':5',sand=micro+'sand:0',control=micro+'control:0',verdict=micro+'case';
  const cases=[
    d=>d[micro+water+':6']=d[a],d=>d[micro+'control:1']=d[control],
    d=>d[a].particle=5,d=>d[a].shape='crystal',d=>d[a].modes=['dark','dark'],
    d=>d[sand].source=d[b].source,d=>d[b].key='sand',d=>d[control].points=16,
    d=>d[control].modes=['light'],d=>d[verdict].choice='certain',d=>d[verdict]='possible',
    d=>{delete d[geology+'case'];delete d[geology+'bed'];delete d[verdict]},
    d=>{delete d[verdict];d[a].modes=[]},
    d=>{delete d[verdict];d[discover+water].tick++},
    d=>d[lab+'installed']=d[lab+'installed'].filter(k=>k!=='B1'),
    ...[a,b,sand,control,first].map(k=>d=>delete d[k])
  ];
  for(const mutate of cases){
    const file=JSON.parse(good);
    mutate(file.records);
    client.preview(good);
    assert.throws(()=>client.preview(JSON.stringify(file)),String(mutate));
    assert.throws(()=>client.confirm());
  }
  assert.equal(target.writes.length,writes);
  assert.deepEqual(target.db,before);
});

test('N4/S2/S3 / interrupted confirmation restores the original slide and detects a new particle from another tab',()=>{
  const text=microLedger().open().exportFile(),target=oldLedger();
  observe(play(target.open()).r,water,0);
  const client=target.open(),before=new Map(target.db);
  client.preview(text);
  target.fail=k=>k===micro+'case';
  assert.throws(()=>client.confirm(),/已保留/);
  assert.deepEqual(target.db,before);
  target.fail=null;
  client.preview(text);
  observe(play(target.open()).r,water,5);
  const updated=new Map(target.db);
  assert.throws(()=>client.confirm(),/变化/);
  assert.deepEqual(target.db,updated);
  const {r}=play(target.open());
  assert.equal(r.micro.file.observations.length,2);
  assert.ok(!r.micro.file.solved&&r.strata.file.solved);
  assert.equal(r.balance,110);
});

const oldIce=readFileSync(new URL('fixtures/v023-ledger.json',import.meta.url),'utf8');
const cores=lab+'ice:'+layoutId+':',shelf=lab+'field:drift:4:';
const drill=tick=>({...frame('drift:4'),speed:0,turn:0,tick});
function iceLedger(text=oldIce){
  const source=memory(),client=source.open();
  client.preview(text);client.confirm();client.dispose();
  return source;
}

test('N3/N4/S1 / v0.23.0 station, two regional B1 ice samples and solved cases imply no drill depth',()=>{
  const source=iceLedger(),client=source.open(),{r,net}=play(client);
  const old=JSON.parse(oldIce),view=client.preview(oldIce);
  assert.equal(view.version,'0.23.0');
  assert.equal(Object.keys(old.records).length,67);
  assert.equal(view.microReadings,6);
  assert.equal(view.balance,127);
  assert.ok(r.field('drift:4').paired&&r.micro.file.solved&&r.strata.file.solved);
  assert.ok(r.deep.solved&&!r.deep.visited);
  assert.equal(net.shipments[0].remaining,21);
  for(const i of [1,2]){
    assert.ok(old.records[lab+'B1:sample:drift:'+i]);
    assert.ok(old.records[micro+'sample:drift:'+i+':3']);
  }
  assert.deepEqual([view.iceCores,view.iceViews,view.iceMarked,view.iceSolved,view.iceLinked],[0,0,null,false,false]);
  assert.deepEqual(r.ice.file.cores,[]);
  assert.deepEqual(r.ice.file.views,[]);
  assert.deepEqual(JSON.parse(client.exportFile()).records,old.records);
});

function drillStages(){
  const source=iceLedger(),client=source.open(),{r}=play(client),steps=[];
  function stage(){
    const {cores,views,marked,solved,linked}=r.ice.file;
    steps.push({text:client.exportFile(),status:[cores.length,views.length,marked,solved,linked]});
  }
  stage();
  for(const depth of [0,14,6,10,3]){
    assert.ok(r.ice.take(depth,drill(200+depth)).ok);
    if(depth===0)stage();
    assert.ok(r.ice.inspect(depth,240+depth,['light','dark']).ok);
    if(depth===0||depth===10)assert.ok(r.ice.mark(depth).ok);
    stage();
  }
  assert.ok(r.ice.verify().ok);stage();
  assert.ok(r.ice.propose('deposit').ok);stage();
  return steps;
}

// The two original offline builds exported drillStages() in isolated Chrome
// contexts. Keep the generated control as well as the historical records.
for(const version of ['0.24.0','0.24.1'])test('W4 / v'+version+' full ice archive keeps all 80 records and the science balance on import',()=>{
  const text=readFileSync(new URL('fixtures/v'+version.replaceAll('.','')+'-ice.json',import.meta.url),'utf8');
  const file=JSON.parse(text);
  assert.deepEqual(JSON.parse(drillStages().at(-1).text).records,file.records);
  const storage=memory(),client=storage.open();
  assert.equal(client.preview(text).version,version);
  client.confirm();client.dispose();
  const reloaded=storage.open();
  assert.equal(Object.keys(file.records).length,80);
  const {r,net,rover}=play(reloaded);
  assert.deepEqual([r.earned,r.spent,r.balance],[215,88,127]);
  assert.deepEqual(r.installed,['S1','S3','P3','B1','M1','M2']);
  assert.ok(r.ice.file.solved&&r.ice.file.linked&&r.micro.file.solved&&r.strata.file.solved);
  assert.equal(rover.samples.length,2);
  assert.deepEqual([r.voyage.stock(sand),r.voyage.stock(ice)],['ready','raw']);
  assert.deepEqual(net.stations.map(s=>[s.key,s.stock]),[[sand,0],[ice,2]]);
  assert.deepEqual(net.shipments.map(s=>s.remaining),[21]);
  assert.deepEqual(JSON.parse(reloaded.exportFile()).records,file.records);
  const original=new Map(storage.db);
  for(const key of [cores+'core:6',cores+'mark',lab+'installed']){
    const broken=JSON.parse(text);
    delete broken.records[key];
    assert.throws(()=>reloaded.preview(JSON.stringify(broken)),key);
    assert.deepEqual(storage.db,original);
  }
  reloaded.dispose();
});

// v0.24.2 production discovery/field actions seeded isolated storage. The
// unchanged offline title screen downloaded each file via the save desk.
const workshopSave=name=>readFileSync(new URL('fixtures/v0242-'+name+'.json',import.meta.url),'utf8');
for(const [name,earned,spent,balance,installed,samples,pairs,sections] of [
  ['scan',4,0,4,[],0,0,0],
  ['partial',29,12,17,['S1'],1,1,2],
  ['satellites',159,24,135,['S1','B1'],3,9,9]
])test('W4/S1 / v0.24.2 '+name+' survives cancel, import, reload, export and a second import',()=>{
  const text=workshopSave(name),original=JSON.parse(text);
  const db=memory(),client=db.open(),view=client.preview(text);
  assert.equal(view.version,'0.24.2');
  assert.equal(view.balance,balance);
  assert.equal(view.installed,installed.length);
  client.cancel();
  assert.throws(()=>client.confirm(),/预览/);
  assert.deepEqual(db.writes,[]);
  client.preview(text);client.confirm();client.dispose();
  for(let pass=0;pass<2;pass++){
    const reopened=db.open(),{d,r,net}=play(reopened);
    assert.deepEqual([r.earned,r.spent,r.balance],[earned,spent,balance]);
    assert.deepEqual(r.installed,installed);
    assert.equal(d.evidence.filter(e=>e.type==='sample').length,samples);
    const files=['kiln','rime','shoal'].map(id=>r.satellites.file(id));
    const sites=files.flatMap(f=>f.sites);
    assert.equal(sites.filter(s=>s.paired).length,pairs);
    assert.equal(sites.filter(s=>s.section).length,sections);
    assert.deepEqual(files.filter(f=>f.solved).map(f=>[f.id,f.marked,f.choice]),name==='satellites'?
      [['kiln','kiln:2','impact'],['rime','rime:3','compression'],['shoal','shoal:2','sorting']]:[]);
    assert.deepEqual(net.shipments,[]);
    assert.deepEqual(net.stations,[]);
    assert.equal(d.scan({id:'kiln',...other}),0);
    const exported=reopened.exportFile(),result=JSON.parse(exported);
    assert.equal(result.version,currentVersion);
    assert.equal(result.schema,1);
    assert.deepEqual(result.records,original.records);
    if(!pass){
      const count=db.writes.length;
      reopened.preview(exported);reopened.confirm();
      assert.equal(db.writes.length,count);
    }
    reopened.dispose();
  }
});

test('W4/S2 / reject forged TP, switched bodies and detached verdicts before touching the previous save',()=>{
  const db=iceLedger(),client=db.open(),before=new Map(db.db),text=workshopSave('satellites');
  const sample=lab+'field:kiln:3:sample';
  for(const change of [
    f=>{f.records={}},
    f=>{f.records[discover+'scan:kiln'].points++},
    f=>{f.records[sample].reward=12},
    f=>{f.records[sample]=f.records[lab+'field:rime:3:sample']},
    f=>{f.records[satellitePrefix+'kiln']=f.records[satellitePrefix+'shoal']},
    f=>{delete f.records[sample]}
  ]){
    const bad=JSON.parse(text);
    change(bad);
    client.preview(text);
    assert.throws(()=>client.preview(JSON.stringify(bad)));
    assert.throws(()=>client.confirm(),/预览/);
    assert.deepEqual(db.db,before);
  }
  client.dispose();
});

test('W4/S2/S3 / an interrupted upgrade rolls back, a late satellite observation cancels the replacement',()=>{
  const text=workshopSave('satellites'),db=iceLedger(workshopSave('partial')),client=db.open();
  const before=new Map(db.db);
  client.preview(text);
  db.fail=k=>k===satellitePrefix+'shoal';
  assert.throws(()=>client.confirm(),/已保留/);
  assert.deepEqual(db.db,before);
  db.fail=null;
  client.preview(text);
  const otherTab=db.open();
  assert.equal(play(otherTab).d.scan({id:'rime',...other}),4);
  const live=new Map(db.db);
  assert.throws(()=>client.confirm(),/变化/);
  assert.deepEqual(db.db,live);
  const {r}=play(client);
  assert.ok(r.field('kiln:3').paired&&!r.satellites.file('kiln').solved);
  assert.equal(r.balance,21);
  client.dispose();otherTab.dispose();
});

test('N3/S1 / single ice transfers preserve a 0 m mark, partial views and both explicit judgments independently',()=>{
  const stages=drillStages(),target=memory(),before=JSON.parse(oldIce).records;
  assert.deepEqual(stages[2].status,[1,1,0,false,false]);
  assert.deepEqual(stages.at(-1).status,[5,5,10,true,true]);
  for(const {text,status} of [...stages,...stages.slice().reverse()]){
    const client=target.open(),writes=target.writes.length,view=client.preview(text);
    assert.deepEqual([view.iceCores,view.iceViews,view.iceMarked,view.iceSolved,view.iceLinked],status);
    assert.equal(view.measurements,6);
    assert.equal(view.microReadings,6);
    assert.equal(target.writes.length,writes);
    client.confirm();client.dispose();
    const reloaded=target.open(),{r}=play(reloaded);
    const {cores,views,marked,solved,linked}=r.ice.file;
    assert.deepEqual([cores.length,views.length,marked,solved,linked],status);
    assert.equal(r.balance,127);
    const {records}=JSON.parse(reloaded.exportFile());
    for(const [key,item] of Object.entries(before))assert.deepEqual(records[key],item,key);
    assert.equal(Object.keys(records).length,67+cores.length+views.length+Number(marked!==null)+Number(solved)+Number(linked));
    assert.deepEqual(records,JSON.parse(text).records);
    reloaded.dispose();
  }
});

test('N3/S1 / drilling needs no microscope and comparing archived slides needs no previous verdict',()=>{
  const source=memory(),{r}=play(source.open()),car=drill(300);
  r.collectField(car);
  assert.ok(r.surveyField(car,301).paired);
  assert.ok(!r.has('B1')&&r.ice.take(0,car).ok);
  const {r:early}=play(iceLedger(source.open().exportFile()).open());
  assert.equal(early.ice.file.cores.length,1);
  assert.ok(!early.has('B1')&&!early.ice.file.views.length);
  const full=JSON.parse(drillStages().at(-1).text);
  delete full.records[micro+'case'];
  delete full.records[geology+'case'];
  const {r:later}=play(iceLedger(JSON.stringify(full)).open());
  assert.ok(later.ice.file.solved&&later.ice.file.linked);
  assert.ok(later.micro.file.ready&&!later.micro.file.solved&&!later.strata.file.solved);
});

test('N3/S1/S3 / a revised mark removes both stored judgments while the old slides and measurements survive',()=>{
  const source=iceLedger(drillStages().at(-1).text);
  const stale=source.open(),client=source.open(),{r}=play(client);
  assert.ok(r.ice.file.linked&&r.ice.mark(0).ok);
  const text=client.exportFile(),records=JSON.parse(text).records;
  assert.ok(!(cores+'case' in records)&&!(cores+'link' in records));
  const {r:again}=play(iceLedger(text).open());
  assert.equal(again.ice.file.marked,0);
  assert.ok(again.ice.file.ready&&!again.ice.file.solved&&!again.ice.file.linked);
  assert.ok(again.micro.file.solved&&again.strata.file.solved);
  client.preview(oldIce);client.confirm();
  assert.throws(()=>stale.storage().setItem(cores+'mark',JSON.stringify(records[cores+'mark'])),/另一页/);
  assert.deepEqual(JSON.parse(source.open().exportFile()).records,JSON.parse(oldIce).records);
});

test('N3/S2 / reject swapped depths, ordinary ice, invalid sites and unsupported links without changing the target',()=>{
  const good=drillStages().at(-1).text,target=iceLedger(),client=target.open();
  const before=new Map(target.db),writes=target.writes.length;
  const surface=cores+'core:0',ice=cores+'core:10',image=cores+'view:10';
  const mark=cores+'mark',depth=cores+'case',link=cores+'link';
  for(const mutate of [
    d=>d[cores+'core:2']=d[ice],d=>d[cores+'view:01']=d[image],d=>d[ice]=d[surface],
    d=>d[image]=d[cores+'view:0'],d=>d[image]=d[micro+'sample:drift:1:3'],
    d=>d[ice]=d[shelf+'sample'],d=>d[shelf+'sample']=d[lab+'field:drift:2:sample'],
    d=>d[ice].depth=0,d=>d[ice].temperature++,d=>d[image].rings++,d=>d[image].modes=['dark'],
    d=>d[ice].bore=[0,1,0],d=>d[image].groups=0,d=>d[depth].basis.reverse(),d=>d[link].basis[0]=d[link].basis[1],
    d=>d[shelf+'sample'].tick++,d=>d[mark].depth=0,d=>d[depth]=true,d=>d[link].choice='certain',
    d=>d[surface].points=8,d=>d[image].extra='copy',d=>d[link].tp=1,
    d=>{delete d[micro+'case'];delete d[micro+'control:0']},
    ...[shelf+'sample',shelf+'section',surface,ice,image,cores+'view:14',mark,depth].map(k=>d=>delete d[k])
  ]){
    const file=JSON.parse(good);
    mutate(file.records);
    client.preview(good);
    assert.throws(()=>client.preview(JSON.stringify(file)),String(mutate));
    assert.throws(()=>client.confirm());
  }
  assert.equal(target.writes.length,writes);
  assert.deepEqual(target.db,before);
});

test('N3/S2 / every ice write can fail without replacing the old save, an interrupted rollback resumes on launch',()=>{
  const text=drillStages().at(-1).text;
  const keys=Object.keys(JSON.parse(text).records).filter(k=>k.startsWith(cores));
  assert.equal(keys.length,13);
  const target=iceLedger(),client=target.open(),before=new Map(target.db);
  for(const key of keys){
    client.preview(text);
    target.fail=k=>k===key;
    assert.throws(()=>client.confirm(),/已保留/,key);
    assert.deepEqual(target.db,before,key);
  }
  client.preview(text);
  let blocked=false;
  target.fail=k=>blocked||=k===cores+'link';
  assert.throws(()=>client.confirm(),/上次导入/);
  assert.ok(needsRecovery(()=>target));
  target.fail=null;
  const recovered=target.open();
  assert.match(recovered.message,/已恢复/);
  assert.deepEqual(target.db,before);
  assert.equal(play(recovered).r.ice.file.cores.length,0);
});

test('N3/S2/S3 / an ice link write failure restores a partial borehole and a concurrent sample cancels confirmation',()=>{
  const stages=drillStages(),text=stages.at(-1).text,target=iceLedger(stages[2].text);
  const client=target.open(),before=new Map(target.db);
  client.preview(text);
  target.fail=k=>k===cores+'link';
  assert.throws(()=>client.confirm(),/已保留/);
  assert.deepEqual(target.db,before);
  target.fail=null;
  client.preview(text);
  assert.ok(play(target.open()).r.ice.take(6,drill(370)).ok);
  const updated=new Map(target.db);
  assert.throws(()=>client.confirm(),/变化/);
  assert.deepEqual(target.db,updated);
  const {r}=play(target.open());
  assert.equal(r.ice.file.marked,0);
  assert.equal(r.ice.file.cores.length,2);
  assert.equal(r.balance,127);
});

test('S1 / full v0.20 ledger, isolated preview, cancel, replace, restart and repeat',async()=>{
  const source=await expedition();
  const skip=['unrelated','astra:pilot:1','astra:mix:1','astra:muted:1',journalKey+':damaged',lab+'future','astra:guide:1'];
  for(const k of skip)source.db.set(k,'private');
  const text=source.open().exportFile();
  assert.ok(!text.includes('private'));
  const file=JSON.parse(text);
  for(const key of source.db.keys())assert.equal(Object.hasOwn(file.records,key),!skip.includes(key),key);
  const expected=summary(source.open());
  assert.ok(expected.anchors.length&&expected.spectrum&&expected.solved&&!expected.near&&expected.arrived);
  const target=memory(skip.map(k=>[k,'keep']));
  target.put(discover+'see:prism',{type:'see',id:'prism'});
  const initial=new Map(target.db),b=target.open();
  const preview=b.preview(text);
  assert.equal(preview.balance,expected.balance);
  assert.equal(preview.samples,1);assert.equal(preview.shipments,1);assert.equal(preview.stations,2);
  assert.equal(preview.scans,10);assert.equal(preview.installed,3);assert.equal(preview.measurements,2);
  b.cancel();assert.throws(()=>b.confirm());
  assert.deepEqual(target.writes,[]);assert.deepEqual(target.db,initial);
  file.version='0.20.0';
  for(const backup of [JSON.stringify(file),text]){
    const client=target.open();
    client.preview(backup);client.confirm();
    assert.ok(!target.db.has(discover+'see:prism'));
    for(const k of skip)assert.equal(target.db.get(k),'keep');
    assert.deepEqual(summary(target.open()),expected);
  }
});

test('S1 / partial legacy scans and old-layout history retain their identity, with no automatic landing or new near visit',()=>{
  const db=memory();
  db.put(journalKey,[origin,origin,{...origin,id:'unknown-future'}]);
  db.put('astra:trail:1',[[1,2,3],null,[6,7,8]]);
  const previous={layoutId:'a-030',points:[[19,3,1]]};
  db.put('astra:trail:2',previous);
  const text=db.open().exportFile(),other=memory(),b=other.open();
  assert.equal(b.preview(text).balance,4);
  b.confirm();
  const read=summary(other.open());
  assert.equal(read.points,4);
  assert.deepEqual(read.records,[origin]);
  assert.equal(read.history.length,2);
  assert.deepEqual(read.trail,[]);
  assert.deepEqual(read.history[1],previous);
  assert.deepEqual(JSON.parse(db.getItem('astra:trail:2')),previous);
  assert.equal(read.anchors.length,0);
  assert.equal(read.solved,false);
  assert.equal(read.near,false);
  assert.equal(other.getItem(journalKey),db.getItem(journalKey));
  assert.deepEqual(summary(other.open()),read);
});

test('S2 / quota while writing a derived legacy scan aborts the whole transaction before reload',()=>{
  const source=memory([[journalKey,JSON.stringify([origin])]]),text=source.open().exportFile();
  const target=memory([[journalKey,'[ ]']]),client=target.open(),original=new Map(target.db);
  client.preview(text);
  target.fail=k=>k===discover+'scan:blue';
  assert.throws(()=>client.confirm(),/已保留/);
  assert.deepEqual(target.db,original);
  target.fail=null;
  client.preview(text);client.confirm();
  assert.ok(target.getItem(discover+'scan:blue'));
  const writes=target.writes.length;
  assert.equal(summary(target.open()).balance,4);
  assert.equal(target.writes.length,writes);
});

test('S2 / damaged or forged evidence is rejected without writing or keeping the previous preview',async()=>{
  const source=await expedition(),text=source.open().exportFile();
  const target=memory([[journalKey,JSON.stringify([origin])]]),b=target.open();
  for(const bad of ['{','null',text.slice(0,-2),'x'.repeat(backupLimit+1)]){
    b.preview(text);assert.throws(()=>b.preview(bad));assert.throws(()=>b.confirm());
  }
  const star=sector.systems[0].id,light=lab+'survey:'+layoutId+':light:'+sector.seed+':'+star;
  const cases=[
    f=>f.schema++,f=>f.version='99.0.0',f=>f.layoutId='wrong',f=>f.seed++,
    f=>f.balance=500,f=>f.records={},f=>f.records['unrelated']=true,
    f=>f.records[lab+'installed'].shift(),f=>f.records[lab+'installed'].push('A4'),
    f=>f.records[discover+'scan:blue'].points=999,f=>f.records[discover+'scan:blue'].id='hole',
    f=>f.records[discover+'scan:blue'].layoutId='different',
    f=>f.records[discover+'see:blue']={type:'see',id:'blue',key:'see:hole'},
    f=>f.records[discover+'see:hole']={type:'see',id:'hole',points:8},
    f=>f.records[discover+'see:hole']={type:'see',id:'hole',landed:true},
    f=>f.records[lab+'field:'+ice+':section'].id='amber',
    f=>f.records[lab+'P3:space'].id='blue',f=>f.records[lab+'S3:space'].tech='P3',
    f=>f.records[lab+'survey:'+layoutId+':entry:'+star].position=[0,0,0],
    f=>f.records['astra:arrivals:1:'+layoutId+':'+star]=[0,0,0],
    f=>f.records[safeKey][0].layoutId='a-030',f=>f.records[safeKey][0].position=bodies[0].position,
    f=>f.records[sampleKey][0].normal=[1,1,1],f=>f.records['astra:geosections:1'][0].normal=[1,1,1],
    f=>f.records['astra:waypoints:1:'+layoutId].selected=-1,f=>f.records['astra:trail:2'].points.push([1,2]),
    f=>f.records[light].seed++,f=>delete f.records[light],f=>f.records[light+':fit'].temperature++,
    f=>delete f.records[deep+'signal:ir'],f=>delete f.records[deep+'drift:radio'],
    f=>delete f.records[deep+'bearing'],f=>f.records[deep+'near']=point,
    f=>f.records[deep+'gloam:visible']=point,
    f=>f.records[outpostKey].points=9,f=>f.records[outpostKey].events.at(-1)[0]=1,
    f=>delete f.records[lab+'field:'+sand+':sample'],
    f=>f.records[lab+'P3:space'].balance=999,f=>f.records[lab+'P3:space'].constructor='unexpected',
    f=>f.records[lab+'N1:space']={id:'space',tick:5,at:7,position:[1,2,3],distance:10}
  ];
  for(const mutate of cases){
    const file=JSON.parse(text);mutate(file);
    assert.throws(()=>b.preview(JSON.stringify(file)),String(mutate));
    assert.throws(()=>b.confirm());
  }
  assert.deepEqual(target.writes,[]);
});

test('S2 / unavailable storage, quota, mid-write and commit failure leave the original bytes untouched',async()=>{
  const source=await expedition(),text=source.open().exportFile();
  const blocked=openBackup({storage(){throw Error('denied')}});
  assert.equal(blocked.available,false);
  assert.match(blocked.message,/不可用/);
  assert.throws(()=>blocked.preview(text));assert.throws(()=>blocked.exportFile());
  const playOnce=play(blocked);
  assert.equal(playOnce.d.persistent,false);
  assert.equal(playOnce.d.scan({id:'blue',...point}),4);
  const initial=new Map([[journalKey,'[ ]'],['unrelated','1'],[discover+'see:dune','{"id":"dune","type":"see"}']]);
  for(const fail of [
    ()=>true,
    k=>k===discover+'scan:blue',
    (k,v)=>v.startsWith('v:')
  ]){
    const target=memory(initial),b=target.open();
    b.preview(text);
    target.fail=fail;
    assert.throws(()=>b.confirm(),/已保留/);
    assert.deepEqual(target.db,initial);
    assert.equal(b.storage().getItem(journalKey),'[ ]');
  }
  const db=memory(initial),b=db.open();
  b.preview(text);db.put(journalKey,[origin]);
  assert.throws(()=>b.confirm(),/变化/);
  assert.deepEqual(db.writes,[]);
});

test('S2 / interrupted rollback is isolated, resumed before the next read, and never writes arbitrary keys',async()=>{
  const source=await expedition(),text=source.open().exportFile();
  const initial=new Map([[journalKey,'[ ]'],['unrelated','1']]),db=memory(initial),b=db.open();
  b.preview(text);
  let fault=false;
  db.fail=k=>fault||=k===discover+'scan:blue';
  assert.throws(()=>b.confirm(),/上次导入/);
  assert.equal(b.available,false);
  assert.throws(()=>b.storage().getItem(journalKey));
  assert.equal(db.open().available,false);
  db.fail=null;
  const restored=db.open();
  assert.match(restored.message,/已恢复/);
  assert.deepEqual(db.db,initial);
  db.put('astra:restore:1',{revision:null,before:{unrelated:'overwrite'}});
  assert.equal(db.open().available,false);
  assert.equal(db.getItem('unrelated'),'1');
});

test('S3 / stale tabs cannot rewrite imported records, duplicate scans and a 21 s shipment settle only once',async()=>{
  const source=await expedition(),db=memory(),client=db.open();
  let replaced=0;
  const previous=db.open({onReplace:()=>replaced++});
  client.preview(source.open().exportFile());client.confirm();
  assert.throws(()=>previous.storage().setItem(journalKey,'[]'));
  db.events.dispatchEvent(Object.assign(new Event('storage'),{key:'astra:restore:1'}));
  assert.equal(replaced,1);
  const a=play(db.open()),b=play(db.open());
  for(const tab of [a,b]){
    assert.equal(tab.net.shipments[0].remaining,21);
    assert.equal(tab.d.scan({id:'blue',...point}),0);
    tab.net.step(0);
  }
  assert.equal(a.d.scan({id:'brine',...point}),4);
  assert.equal(b.d.scan({id:'brine',...other}),0);
  assert.equal(b.r.balance,a.r.balance);
  const before=play(db.open());
  before.net.step(21*steps-1);before.net.flush();
  assert.equal(before.net.shipments[0].remaining,1/steps);
  const after=play(db.open());
  assert.equal(after.net.step(1),1);
  b.net.restore();
  assert.equal(b.net.shipments.length,0);
  const loaded=play(db.open());
  assert.equal(loaded.net.shipments.length,0);
  assert.deepEqual(loaded.net.stations.find(p=>p.key===ice).imports,[{from:sand,quantity:2}]);
  assert.equal(loaded.r.balance,a.r.balance);
});

test('S3 / session startup waits for import, stale events cannot enter the ledger, queued cancel stays cancelled',async()=>{
  const source=await expedition(),text=source.open().exportFile(),db=memory();
  let turn=Promise.resolve(),calls=0;
  const locks={request(key,action){
    assert.equal(key,'astra:restore:1');calls++;
    const next=turn.then(action);
    turn=next.catch(()=>{});
    return next;
  }};
  const open=()=>openBackupSession({storage:()=>db,events:db.events,locks});
  const a=await open();
  a.preview(text);
  const abandoned=a.confirm();
  a.cancel();
  await assert.rejects(abandoned,/预览/);
  assert.deepEqual(db.writes,[]);
  let newTab,merged=false;
  db.events.addEventListener('storage',()=>merged=true);
  db.fail=k=>{
    if(k===journalKey){
      newTab=open();
      db.events.dispatchEvent(Object.assign(new Event('storage'),{key:k}));
    }
    return false;
  };
  a.preview(text);await a.confirm();
  const b=await newTab;
  assert.equal(calls,4);
  assert.equal(merged,false);
  assert.equal(b.message,'');
  assert.deepEqual(summary(b),summary(source.open()));
});

test('S2 / fallback when Web Locks are missing or denied, including blocked storage',async()=>{
  const db=memory(),text=(await expedition()).open().exportFile();
  const denied={request(){throw new DOMException('permission denied','SecurityError')}};
  const blocked=await openBackupSession({locks:denied,storage(){throw Error('blocked')}});
  assert.equal(blocked.available,false);
  for(const locks of [{},denied,{request(){throw new DOMException('blocked','NotAllowedError')}}]){
    const b=await openBackupSession({storage:()=>db,locks});
    assert.equal(b.available,true);
    assert.equal(b.preview(text).balance,73);
    await b.confirm();
    assert.equal(summary(db.open()).balance,73);
  }
});

test('S2 / normal boot is synchronous, confirmation and interrupted recovery use the same lock',async()=>{
  const db=memory(),storage=()=>db,marker='astra:restore:1';
  let calls=0;
  const locks={request:async(key,run)=>{assert.equal(key,marker);calls++;return run()}};
  assert.equal(needsRecovery(()=>{throw Error('denied')}),false);
  assert.equal(needsRecovery(storage),false);
  const client=db.open({locks});
  assert.equal(client.available,true);
  assert.equal(calls,0);
  client.preview((await expedition()).open().exportFile());
  await client.confirm();
  assert.equal(calls,1);
  assert.equal(needsRecovery(storage),false);
  const revision=db.getItem(marker),old=db.getItem(journalKey);
  db.put(marker,{revision,before:{[journalKey]:old}});
  db.put(journalKey,[]);
  assert.equal(needsRecovery(storage),true);
  const writes=db.writes.length;
  assert.equal(db.open({locks}).available,false);
  assert.equal(db.writes.length,writes);
  const restored=await openBackupSession({storage,locks});
  assert.equal(restored.available,true);
  assert.equal(calls,2);
  assert.equal(db.getItem(marker),revision);
  assert.equal(db.getItem(journalKey),old);
});

test('S1 / rolled-off specimen, equipment, field studies, multi-image exposure and remote photometry survive transfer',async()=>{
  const source=await expedition(),{r,d}=play(source.open());
  for(const {key} of allFieldSites){
    const data=frame(key);
    r.collectField(data);r.surveyField(data,data.tick);
    r.voyage.refine(key);
  }
  assert.ok(await r.install('B1'));
  const sample=d.evidence.find(e=>e.type==='sample');
  assert.equal(r.complete('B1',{id:sample.id,sample:sample.key,particle:3,tick:50}),16);
  source.put(sampleKey,[]);
  for(const k of ['A4','C4','N4']){
    assert.ok(await r.install(k));
    assert.ok(r.complete(k,{id:'space',tick:400}));
  }
  for(const band of ['visible','ir'])assert.ok(r.deep.observe('cinder',band,point).ok);
  assert.ok(await r.install('S4'));
  assert.ok(r.deep.observe('gloam','ir',point).ok);
  assert.ok(r.sky.resolve('gloam',point).ok);
  const far=sector.systems.at(-1);
  for(let i=0;i<2;i++)assert.ok(r.sky.observeSector(far.id,point).ok);
  assert.equal(r.sky.sample(far.position),far.id);
  assert.equal(d.scan({id:far.planet,position:far.position,tick:10}),4);
  const out=memory(),backup=out.open(),preview=backup.preview(source.open().exportFile());
  assert.equal(preview.samples,0);
  assert.equal(preview.balance,r.balance);
  backup.confirm();
  const next=play(out.open());
  assert.equal(next.r.evidence.filter(e=>e.tech==='S4').length,3);
  assert.equal(next.r.evidence.find(e=>e.tech==='B1').particle,3);
  assert.equal(next.r.voyage.stock(sand),'used');
  assert.ok(next.r.sky.arrivals.has(far.id)&&next.d.info(far.planet).scanned);
  assert.equal(next.r.sky.spectrum(far.id).temperature,far.temperature);
  assert.deepEqual(summary(out.open()),summary(source.open()));
});
