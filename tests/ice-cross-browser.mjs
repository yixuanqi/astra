import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bodies} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {microPrefix} from '../src/micro.mjs';
import {icePrefix,iceDepths} from '../src/ice-core.mjs';

function fixture(){
  const old=JSON.parse(readFileSync(new URL('fixtures/v023-ledger.json',import.meta.url)));
  const db=Object.fromEntries(Object.entries(old.records).map(([k,v])=>[k,JSON.stringify(v)]));
  delete db[microPrefix+'case'];
  const storage=()=>({getItem:k=>db[k]??null,setItem:(k,v)=>db[k]=v,removeItem:k=>delete db[k]});
  const r=createResearch(createDiscovery(bodies,storage,{}),storage,{},null);
  assert.equal(r.balance,127);
  assert.ok(r.micro.observe('sand',3,3104,['light','dark']).ok);
  assert.ok(r.micro.file.ready&&!r.micro.file.solved);
  const car={...old.records[researchPrefix+'field:drift:4:section'],phase:'drive',speed:0,turn:0};
  for(const depth of iceDepths){
    assert.ok(r.ice.take(depth,{...car,tick:1000+depth}).ok);
    assert.ok(r.ice.inspect(depth,4100+depth,['light','dark']).ok);
  }
  assert.ok(r.ice.mark(10).ok&&r.ice.verify().ok);
  return db;
}
export async function crossOffline({page,hit,key,step,shot,report,state}){
  const entries=fixture();
  const control=microPrefix+'control:0',link=icePrefix+'link',mark=icePrefix+'mark';
  const q=s=>page.locator(s),attr=k=>q('#iceDesk').getAttribute('data-'+k);
  async function reopen(changes={}){
    await page.evaluate(items=>{
      for(const [k,v] of Object.entries(items))if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);
    },changes);
    await page.reload();await step(3);await key('l');await hit('#bookIce');await step();
    assert.equal(+(await state()).tp,127);
    assert.equal(await attr('solved'),'true');
    assert.ok(await q('#iceDesk').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  const get=k=>page.evaluate(k=>localStorage.getItem(k),k);
  async function propose(id){
    const start=await state();
    await hit('[data-ice-theory='+id+']');await hit('#icePropose');await step();
    const end=await state();
    assert.equal(end.tick,start.tick);assert.equal(end.tp,start.tp);
    return q('#iceFeedback').innerText();
  }
  await page.setViewportSize({width:1240,height:920});
  await reopen({...entries,[control]:null});
  assert.equal(await q('.iceRefs figure').count(),4);
  assert.match(await propose('deposit'),/气泡/);
  assert.equal(await get(link),null);
  await shot('no-control');
  await reopen({[control]:entries[control]});
  assert.equal(await q('.iceRefs figure').count(),5);
  assert.equal(await q('.iceRefs polyline').count(),12);
  assert.equal(await q('.iceInset').count(),1);
  assert.equal(await q('.iceRefs circle[r="3"]').count(),20);
  // Keep a second valid sand grain. The pending guess cannot follow a
  // replacement image, even when the set of required materials stays full.
  const sand=microPrefix+'sand:0',deposit='[data-ice-theory=deposit]';
  await hit(deposit);
  assert.equal(await q(deposit).getAttribute('aria-pressed'),'true');
  const opening=page.waitForEvent('popup');
  await page.evaluate(()=>window.open(location.href,'_blank')&&true);
  const peer=await opening;
  peer.on('pageerror',e=>report.errors.push(e.stack));
  try{
    await peer.waitForLoadState('load');
    await peer.evaluate(k=>localStorage.removeItem(k),sand);
    await step(3);
    assert.match(await q('.iceRefs').innerText(),/中层细砂 · 04/);
    await shot('replacement');
    assert.equal(await q(deposit).getAttribute('aria-pressed'),'false');
    await hit('#icePropose');
    assert.match(await q('#iceFeedback').innerText(),/选择/);
    assert.equal(await get(link),null);
    await peer.evaluate(([k,v])=>localStorage.setItem(k,v),[sand,entries[sand]]);
    await step(3);
    assert.match(await q('.iceRefs').innerText(),/中层细砂 · 01/);
  }finally{await peer.close()}
  for(const [id,reason] of [['surface',/污染/],['native',/单孔/],['kin',/非生物/]]){
    assert.match(await propose(id),reason);
    assert.equal(await attr('linked'),'false');
    assert.equal(await get(link),null);
  }
  await shot('kin');
  assert.match(await propose('deposit'),/迁徙/);
  assert.equal(await attr('linked'),'true');
  const result=JSON.parse(await get(link));
  assert.equal(result.choice,'deposit');
  assert.deepEqual(result.peak,JSON.parse(entries[icePrefix+'case']));
  for(const o of result.basis)assert.deepEqual(o,JSON.parse(entries[microPrefix+o.key+':'+o.particle]));
  assert.equal(await get(microPrefix+'case'),null);
  assert.match(await q('#iceHypothesis').innerText(),/不能确定年代、迁徙方向或生命同源/);
  await shot('comparison');
  await page.setViewportSize({width:390,height:844});await reopen();
  assert.equal(await attr('linked'),'true');
  await hit('[data-depth-pick="10"]');await hit('[data-ice-light=dark]');
  await shot('portrait');
  await q('#iceHypothesis').scrollIntoViewIfNeeded();await shot('references');
  await hit('[data-depth-pick="0"]');await hit('#iceMark');await step();
  assert.equal(await attr('solved'),'false');assert.equal(await attr('linked'),'false');
  assert.equal(await get(link),null);assert.equal(await get(icePrefix+'case'),null);
  assert.equal(JSON.parse(await get(mark)).depth,0);
  await hit('[data-depth-pick="10"]');await hit('#iceMark');await hit('#iceVerify');
  await reopen();
  assert.equal(await attr('linked'),'false');
  assert.equal(await get(link),null);
  await propose('deposit');
  assert.deepEqual(JSON.parse(await get(link)),result);
  await reopen({[control]:null});
  assert.equal(await attr('linked'),'false');assert.equal(await q('#iceHypothesis').count(),0);
  assert.match(await propose('deposit'),/气泡/);
  await shot('withdrawn');
  assert.equal(await get(icePrefix+'case'),entries[icePrefix+'case']);
  report.citations=result.basis.map(o=>[o.key,o.particle]);
  report.balance=+(await state()).tp;
}
