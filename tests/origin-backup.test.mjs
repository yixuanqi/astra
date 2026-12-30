// Genuine 0.29.0 downloads, each on the plateau after an imported
// investigation, landing and rover recovery. No origin keys existed yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {account,memory} from './optical-study.mjs';
import {version} from '../src/version.mjs';
import {originKeys as k} from '../src/origin.mjs';
import {icePrefix} from '../src/ice-core.mjs';
import {ancientKeys} from '../src/ancient.mjs';
import {openBackup} from '../src/backup.mjs';
import {flightGalaxy} from '../src/catalog.mjs';
import {fieldSites} from '../src/field-research.mjs';
import {surfaceHeading} from '../src/rover.mjs';

const prior=name=>readFileSync(new URL('fixtures/v0290-'+name+'.json',import.meta.url),'utf8');
const flags=view=>[view.originPlan,view.originBore,view.originViews,view.originSolved];
const slots=Object.values(k);
const good=result=>assert.ok(result.ok,result.message);
const bore=fieldSites.find(s=>s.key==='drift:4').normal;
function side(){
  const angle=.20/flightGalaxy.find(b=>b.id==='drift').radius;
  const heading=surfaceHeading(bore);
  const normal=bore.map((x,i)=>x*Math.cos(angle)+heading[i]*Math.sin(angle));
  return {id:'drift',phase:'drive',normal,forward:surfaceHeading(normal),tick:321,speed:0,turn:0};
}

for(const [name,count,anchors,ledger] of [
  ['ice',23,1,[24,12,12]],['linked',81,2,[223,88,135]],['solved',90,2,[319,200,119]]
])test('S1 / v0.29 '+name+' resumes the original borehole without a fabricated sibling',()=>{
  const text=prior(name),file=JSON.parse(text),store=memory(),backup=store.backup();
  assert.equal(file.version,'0.29.0');
  assert.equal(Object.keys(file.records).length,count);
  assert.ok(file.records['astra:safe:1'].some(a=>a.kind==='landed'&&a.bodyId==='drift'));
  const view=backup.preview(text);
  assert.deepEqual([view.version,view.anchors,view.skippedAnchors,view.balance],['0.29.0',anchors,0,ledger[2]]);
  assert.deepEqual([view.iceSolved,view.iceLinked,view.ancientSolved],[true,name!=='ice',name==='solved']);
  assert.deepEqual(flags(view),[false,false,0,false]);
  backup.cancel();
  assert.throws(()=>backup.confirm(),/预览/);
  assert.equal(store.db.size,0);
  store.load(text);
  const before=new Map(store.db);
  const {r}=store.play();
  assert.deepEqual(account(r),ledger);
  assert.equal(r.ice.file.marked,10);
  assert.equal(r.ice.file.linked,name!=='ice');
  assert.equal(r.ancient.file.solved,name==='solved');
  assert.equal(r.origin.file.plan,null);
  const output=store.backup().exportFile(),current=JSON.parse(output);
  assert.equal(current.version,version);
  assert.equal(current.schema,1);
  assert.deepEqual(current.records,file.records);
  store.load(output);
  assert.deepEqual(store.db,before);
});

// Downloaded in the 0.30.1 offline replay after restoring the 0.30.0
// two-bore case. Screen and power preferences belong to this device.
test('S1/S2 / v0.30.1 carries both boreholes and the original ledger without device settings',()=>{
  const text=readFileSync(new URL('fixtures/v0301-solved.json',import.meta.url),'utf8');
  const file=JSON.parse(text),pace='astra-device-pace-v1',wide='astra-device-landscape-v1';
  const target=memory([[pace,'eco'],[wide,'off']]);
  assert.equal(file.version,'0.30.1');
  assert.equal(Object.keys(file.records).length,96);
  const view=target.load(text);
  assert.deepEqual([view.anchors,view.skippedAnchors,view.installed,view.balance],[2,0,11,119]);
  assert.deepEqual(flags(view),[true,true,3,true]);
  assert.ok(view.ancientSolved&&view.iceLinked);
  assert.deepEqual(account(target.play().r),[319,200,119]);
  const before=new Map(target.db),result=target.backup().exportFile();
  assert.equal(target.db.get(pace),'eco');
  assert.equal(target.db.get(wide),'off');
  assert.equal(JSON.parse(result).version,version);
  assert.deepEqual(JSON.parse(result).records,file.records);
  target.load(result);
  for(const [key,value] of [[pace,'smooth'],[wide,'on']]){
    const tampered={...file,records:{...file.records,[key]:value}};
    assert.throws(()=>target.load(JSON.stringify(tampered)));
    assert.deepEqual(target.db,before);
  }
});

function advance(name='linked'){
  const src=memory(),steps=[];
  src.load(prior(name));
  function act(action){
    const {r}=src.play();
    good(action(r.origin));
    steps.push(src.backup().exportFile());
  }
  act(o=>o.predict('depth'));
  act(o=>o.take(side()));
  for(const depth of [10,0,6])act(o=>o.inspect(depth,550+depth,['dark','light']));
  if(name!=='ice')act(o=>o.verify('band'));
  return steps;
}

test('S1 / both investigations retain their own verdict through each partial transfer, reload and replacement',()=>{
  const target=memory([['unrelated','leave untouched']]);
  const expected=[[true,false,0,false],[true,true,0,false],[true,true,1,false],
    [true,true,2,false],[true,true,3,false],[true,true,3,true]];
  const steps=advance('solved');
  for(const [index,text] of steps.entries()){
    const view=target.load(text);
    assert.deepEqual(flags(view),expected[index]);
    assert.ok(view.ancientSolved&&view.iceLinked);
    const {r}=target.play();
    assert.deepEqual(account(r),[319,200,119]);
    assert.equal(r.origin.file.plan.choice,'depth');
    assert.equal(r.origin.file.solved,index===5);
    assert.equal(r.ancient.file.solved,true);
    assert.deepEqual(JSON.parse(target.backup().exportFile()).records,JSON.parse(text).records);
    const before=new Map(target.db);
    target.load(text);
    assert.deepEqual(target.db,before);
  }
  target.load(prior('ice'));
  assert.equal(slots.some(key=>target.db.has(key)),false);
  assert.equal(target.db.has(ancientKeys.case),false);
  assert.equal(target.db.get('unrelated'),'leave untouched');
  assert.deepEqual(account(target.play().r),[24,12,12]);
});

test('S1 / a local comparison can transfer before any water, sand or cross-world link exists',()=>{
  const target=memory(),text=advance('ice').at(-1);
  const view=target.load(text);
  assert.deepEqual(flags(view),[true,true,3,false]);
  assert.equal(view.iceLinked,false);
  const {r}=target.play();
  assert.equal(r.origin.verify('band').ok,false);
  assert.equal(r.origin.file.ready,true);
  assert.equal(r.origin.file.solved,false);
  assert.deepEqual(account(r),[24,12,12]);
  assert.deepEqual(JSON.parse(target.backup().exportFile()).records,JSON.parse(text).records);
});

for(const source of ['0.30.2','0.30.3','0.30.4','0.31.0','0.31.1'])test('S2 / v'+source+' saves still import after the TapTap patch',()=>{
  const target=memory(),b=target.backup();
  const file={...JSON.parse(advance().at(-1)),version:source};
  assert.equal(b.preview(JSON.stringify(file)).version,file.version);
  b.confirm();
  const exported=JSON.parse(target.backup().exportFile());
  assert.equal(exported.version,version);
  assert.deepEqual(exported.records,file.records);
});

test('S2 / pre-origin and unknown releases cannot carry even an internally valid prediction or outcome',()=>{
  const target=memory(),b=target.backup();
  for(const text of [advance()[0],advance().at(-1)]){
    for(const version of ['0.28.0','0.29.0','0.29.1','0.30.5','0.31.2','0.32.1','0.33.0']){
      assert.throws(()=>b.preview(JSON.stringify({...JSON.parse(text),version})));
      assert.throws(()=>b.confirm(),/预览/);
    }
  }
  assert.equal(target.db.size,0);
});

test('S2 / a false dependency, forged bore, missing image or changed control invalidates the entire import',()=>{
  const target=memory(),clean=prior('ice'),saved=advance().at(-1);
  target.load(clean);
  const b=target.backup(),before=new Map(target.db);
  for(const change of [
    data=>delete data[k.plan],
    data=>delete data[k.bore],
    data=>delete data[k.view0],
    data=>delete data[k.view6],
    data=>delete data[k.view10],
    data=>delete data[icePrefix+'link'],
    data=>delete data[icePrefix+'view:10'],
    data=>data[k.plan].choice='kin',
    data=>data[k.bore].normal=bore,
    data=>data[k.bore].forward=data[k.bore].normal,
    data=>data[k.bore].tick=-1,
    data=>data[k.bore].band=10,
    data=>data[k.view0].depth=6,
    data=>data[k.view6].groups++,
    data=>data[k.view10].modes=['light','light'],
    data=>data[k.view10].points=25,
    data=>data[k.case]={choice:'band'},
    data=>data[k.case].paid=true
  ]){
    const file=JSON.parse(saved);
    change(file.records);
    b.preview(clean);
    assert.throws(()=>b.preview(JSON.stringify(file)),String(change));
    assert.throws(()=>b.confirm(),/预览/);
    assert.deepEqual(target.db,before);
  }
});

test('S2 / quota failure during origin import rolls back the original investigation byte for byte',()=>{
  const target=memory();
  target.load(prior('ice'));
  const before=new Map(target.db),text=advance().at(-1);
  let failed=false;
  const b=openBackup({events:{},storage:()=>({
    getItem:key=>target.db.get(key)??null,removeItem:key=>target.db.delete(key),
    setItem(key,value){
      if(key===k.view6&&!failed){failed=true;throw Error('quota')}
      target.db.set(key,value);
    }
  })});
  b.preview(text);
  assert.throws(()=>b.confirm(),/已保留/);
  assert.equal(failed,true);
  assert.deepEqual(target.db,before);
  assert.equal(target.play().r.ice.file.solved,true);
  assert.deepEqual(flags(target.load(text)),[true,true,3,true]);
});

test('S3 / changing the centre marker can be exported immediately, before reopening either archive',()=>{
  const src=memory(),target=memory();
  src.load(advance('solved').at(-1));
  const {r}=src.play();
  good(r.ice.mark(6));
  // Deliberately do not read .file until the independent export has run.
  const text=src.backup().exportFile();
  const view=target.load(text);
  assert.deepEqual(flags(view),[false,false,0,false]);
  assert.deepEqual([view.iceMarked,view.iceViews,view.iceSolved,view.iceLinked],[6,5,false,false]);
  assert.deepEqual([view.ancientPrior,view.ancientPlan,view.ancientSample,view.ancientSolved],[true,false,false,false]);
  assert.deepEqual(account(target.play().r),[319,200,119]);
  assert.equal(slots.some(key=>target.db.has(key)),false);
});
