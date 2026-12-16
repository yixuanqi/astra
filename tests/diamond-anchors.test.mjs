import test from 'node:test';
import assert from 'node:assert/strict';
import {version} from '../src/version.mjs';
import {memory} from './optical-study.mjs';
import {safe,old,prior,body,crossing,mixed} from './legacy-anchors.mjs';

test('W4 / skip a v0.26 crossing only on confirmation, preserve both neighbours and every other record',()=>{
  const source=mixed(),text=JSON.stringify(source),store=memory();
  store.load(JSON.stringify(old()));
  const initial=new Map(store.db),backup=store.backup();
  const view=backup.preview(text);
  assert.deepEqual([view.skippedAnchors,view.anchors,view.balance,view.goldSolved],[1,2,7,true]);
  assert.deepEqual(store.db,initial);
  backup.cancel();
  assert.throws(()=>backup.confirm());
  assert.deepEqual(store.db,initial);
  backup.preview(text);
  backup.confirm();
  const expected=source.records;
  expected[safe].splice(1,1);
  for(const [k,v] of Object.entries(expected))assert.equal(store.db.get(k),JSON.stringify(v),k);
  const current=store.backup().exportFile(),file=JSON.parse(current);
  assert.equal(file.version,version);
  assert.deepEqual(file.records,expected);
  const next=memory(),preview=next.load(current);
  assert.deepEqual([preview.skippedAnchors,preview.anchors,preview.balance,preview.goldSolved],[0,2,7,true]);
  assert.deepEqual(JSON.parse(next.backup().exportFile()).records,expected);
});

test('W4 / each supported catalogue validates its own checkpoints before testing newer bodies',()=>{
  const preMetal=prior.filter(b=>b.id!=='gold'),preCompanions=preMetal.filter(b=>!b.satellite);
  for(const [sourceVersion,id,bodies] of [
    ['0.24.1','shoal',preCompanions],['0.24.2','gold',preMetal],
    ['0.25.0','gold',preMetal],['0.26.0','diamond',prior]
  ]){
    const source={...old(),version:sourceVersion,records:{[safe]:[crossing(id,bodies)]}};
    const store=memory(),view=store.load(JSON.stringify(source));
    assert.deepEqual([view.skippedAnchors,view.anchors],[1,0]);
    assert.deepEqual(JSON.parse(store.backup().exportFile()).records[safe],[]);
  }
});

test('W4 / reject unsafe originals, malformed anchors and current collisions without touching live data',()=>{
  const store=memory();
  store.load(JSON.stringify(old()));
  const initial=new Map(store.db),backup=store.backup();
  for(const change of [
    file=>file.version=version,
    file=>file.records[safe][1].position=body('gold').position,
    file=>file.records[safe][1].bodyId='diamond',
    file=>file.records[safe][1].sequence=-1,
    file=>file.records[safe][1].reward=8,
    file=>file.records[safe][0].velocity=[0,0,0],
    file=>file.records[safe][2].position=[0,0,0],
    file=>file.records[safe][2]=file.records[safe][1]
  ]){
    const source=mixed();
    change(source);
    backup.preview(JSON.stringify(old()));
    assert.throws(()=>backup.preview(JSON.stringify(source)),Error,change.toString());
    assert.throws(()=>backup.confirm());
    assert.deepEqual(store.db,initial);
  }
  const tooEarly={...old(),version:'0.24.1',records:{[safe]:[crossing('diamond',prior)]}};
  // Even a position safe in the old layout cannot refer to a future body.
  tooEarly.records[safe][0].bodyId='shoal';
  assert.throws(()=>backup.preview(JSON.stringify(tooEarly)));
  assert.deepEqual(store.db,initial);
});
