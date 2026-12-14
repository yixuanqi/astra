import assert from 'node:assert/strict';
import {replay,body} from './voyage.mjs';
import {terrainSites} from '../src/relief.mjs';
import {surfaceHeading} from '../src/rover.mjs';

const routes=[['blue','B1','B2'],['drift','S1','S2'],['ochre','M1','M2']];
const site=id=>terrainSites.find(t=>t.id===id&&t.kind===3);
const tech=k=>'[data-tech="'+k+'"]';
const card=id=>'#fieldSites [data-site="'+id+':3"]';
const balance=async page=>Number(await page.locator('#labBalance').innerText());

async function install({page,hit},k,price){
  const before=await balance(page);
  await hit(tech(k));
  assert.ok(await page.locator('#labAction').isEnabled(),k+' unavailable with '+before+' TP');
  await hit('#labAction');await hit('#labCancel');
  assert.equal(await balance(page),before);
  await hit('#labAction');await hit('#labAction');
  await page.locator(tech(k)+'[data-owned=true]').waitFor({timeout:6000});
  assert.equal(await balance(page),before-price);
}

async function land({page,key,plan,step,down,up,until,hit},id,direct=false){
  if(!direct){
    await plan(id,'land');await down('g');
    await until(s=>s.landed===id,1100,4);await up('g');await step(4);
    await step(11,'f');await step(2);
  }
  await key('o');
  if(direct)await hit('#destinations [data-id="'+id+'"]');
  await page.locator('#landingSite').selectOption(site(id).name);
  assert.doesNotMatch(await page.locator('#sitePicker').innerText(),/\d+°/,'slope forecast requires G3');
  await hit('#landStart');await step(2);await down('g');
  if(!direct)await until(s=>!s.landed,20);
  const arrival=await until(s=>s.landed===id,300,3);
  assert.equal(+arrival.recoveries,0);
  assert.equal(arrival.contact,'land');
  await up('g');await step(3);
}
async function deploy({key,until,step,state},id){
  await key('e');await until(s=>s.roverPhase==='drive',60,2);await step(2);
  const s=await state();
  assert.equal(s.fieldSite,id+':3');
  return s;
}
async function dock({key,until,step}){
  await key('e');await until(s=>!s.rover,60,2);await step(2);
}
async function restore({page,state,step}){
  const saved=await state();
  await page.reload();await step(4);
  assert.equal((await state()).tp,saved.tp,'balance must replay from evidence after reload');
}

// No fixture, simulated purchases or storage edits on this route. Reopening
// the offline file between flights must preserve the same expedition.
await replay('field-research',{
  async 'traverse-offline'(v){
    const {page,hit,key,step,state,shot}=v,q=s=>page.locator(s);
    const desktop=page.viewportSize();
    assert.equal(+(await state()).tp,0);
    for(const [id,base,advanced] of routes){
      await land(v,id);
      const first=await deploy(v,id);
      assert.equal(first.fieldSampled,'false');
      assert.equal(first.fieldPaired,'false');
      const normalAward=id==='blue'?0:5;
      if(id==='drift'){
        await step(22,'f');await step(2);
        const sample=await shot('sample-first');
        assert.equal(sample.fieldSampled,'true');
        assert.equal(sample.fieldPaired,'false');
        assert.equal(+sample.tp,+first.tp+normalAward);
        await hit('#readTerrain');
      }else{
        await key('n');await step(2);
        assert.equal((await state()).tp,first.tp);
        await step(10,'f');await step(2);
        assert.equal((await state()).fieldSampled,'false','partial hold should collect nothing');
        await step(22,'f');
      }
      await step(2);
      const paired=await shot(id+'-resources');
      assert.equal(paired.fieldPaired,'true');
      assert.equal(paired.fieldReading,'');
      assert.equal(+paired.tp,+first.tp+normalAward+12);
      assert.equal(+paired.roverSamples,+first.roverSamples+Number(id!=='blue'));
      await step(22,'f');await key('n');await step(2);
      assert.equal((await state()).tp,paired.tp,'cannot farm a matched resource');
      await dock(v);
      await page.setViewportSize({width:1320,height:808});await step(2);
      await key('k');await hit('#fieldTree');await hit(tech(advanced));
      assert.ok(await q('#labAction').isDisabled(),'a paired site cannot replace the parent');
      assert.equal(await q(card(id)).getAttribute('data-sampled'),'true');
      assert.equal(await q(card(id)).getAttribute('data-measured'),'true');
      await shot(id+'-evidence');
      await hit('#baseTree');await install(v,base,12);
      await hit('#fieldTree');await install(v,advanced,16);
      await hit(tech('G3'));
      assert.ok(await q('#labAction').isDisabled(),'G3 requires field results, not purchases alone');
      await hit('#labExit');await page.setViewportSize(desktop);await step(3);
      const paid=await deploy(v,id);
      assert.equal(+paid.tp,+paired.tp-28);
      await key('n');await step(2);
      const result=await shot(id+'-analysis');
      assert.equal(+result.tp,+paid.tp+20);
      assert.match(result.fieldReading,{blue:/陆地 .*%/,drift:/冰面高差/,ochre:/最高 .*最低/}[id]);
      await key('n');await step(2);
      assert.equal((await state()).tp,result.tp,'repeat field reading must not award points');
      await dock(v);
      await restore(v);
    }
    await page.setViewportSize({width:1320,height:808});await step(2);
    await key('k');await hit('#fieldTree');await hit(tech('G3'));
    const before=await balance(page);
    await shot('combined');
    await install(v,'G3',24);await hit('#labAction');
    const curves=q('#fieldComparison polyline');
    assert.equal(await curves.count(),3);
    const profiles=await curves.evaluateAll(items=>items.map(i=>i.getAttribute('points')));
    assert.equal(new Set(profiles).size,3);
    assert.ok(profiles.every(p=>p&&p.trim().split(/\s+/).length===121&&!/NaN|Infinity/.test(p)));
    assert.equal(await balance(page),before);
    await shot('comparison');
    await hit('[data-tab="ledger"]');await shot('ledger');
    await hit('#labExit');await step(3);
    await restore(v);await key('k');await hit('#fieldTree');
    for(const k of ['B2','S2','M2','G3'])assert.equal(await q(tech(k)).getAttribute('data-owned'),'true');
    await hit(tech('G3'));
    assert.equal(await balance(page),before);
    assert.deepEqual(await curves.evaluateAll(items=>items.map(i=>i.getAttribute('points'))),profiles);
    await hit('#baseTree');assert.ok(await q('#labNetwork').isVisible());
    await hit('[data-tab="archive"]');
    const archive=await q('#labPage').innerText();
    for(const [id] of routes)assert.ok(archive.includes(site(id).name));
    assert.deepEqual(await curves.evaluateAll(items=>items.map(i=>i.getAttribute('points'))),profiles);
    await shot('archive');
    await hit('#labExit');await step(2);
    await key('o');await hit('#destinations [data-id="ochre"]');
    await q('#landingSite').selectOption(site('ochre').name);
    assert.match(await q('#sitePicker').innerText(),/\d+°/);
    await shot('forecast');
  },

  // Prior-version coordinates only. A profile on an island is not a water
  // sample. An ice specimen and its local profile can be matched immediately.
  async legacy(v){
    const {page,key,hit,step,state,shot}=v,q=s=>page.locator(s);
    const sections=['blue','drift'].map(id=>{
      const {normal}=site(id);
      return {id,normal,forward:surfaceHeading(normal,[0,1,0])};
    });
    const scans=routes.map(([id])=>({id,tick:120,position:body(id).position.map((n,i)=>i===2?n+body(id).radius+2:n)}));
    await page.evaluate(({scans,sections})=>{
      // The harness opened this fresh, isolated context once before the
      // fixture. Start migration with only keys known to v0.12.
      localStorage.clear();
      localStorage.setItem('astra:aurora:1',JSON.stringify(scans));
      localStorage.setItem('astra:research:1:installed','["B1"]');
      localStorage.setItem('astra:geosections:1',JSON.stringify(sections));
      localStorage.setItem('astra:specimens:1',JSON.stringify([{id:'drift',tick:300,normal:sections[1].normal}]));
    },{scans,sections});
    await page.reload();await step(4);
    assert.equal(+(await state()).tp,17);
    await page.setViewportSize({width:390,height:844});await step(2);
    await key('k');await hit('#fieldTree');await hit(tech('B2'));
    assert.equal(await q(card('blue')).getAttribute('data-measured'),'true');
    assert.equal(await q(card('blue')).getAttribute('data-sampled'),'false');
    assert.ok(await q('#labAction').isDisabled(),'TP and an old section alone are insufficient');
    await shot('portrait');
    await hit(tech('S2'));
    assert.equal(await q(card('drift')).getAttribute('data-sampled'),'true');
    assert.equal(await q(card('drift')).getAttribute('data-measured'),'true');
    await page.setViewportSize({width:640,height:320});await step(2);await shot('landscape');
    await hit('#labExit');await page.setViewportSize({width:960,height:540});await step(2);
    await land(v,'blue',true);
    const fresh=await deploy(v,'blue');
    assert.equal(fresh.fieldPaired,'false');
    await page.setViewportSize({width:390,height:844});await step(3);
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const point=await q('#roverScan').evaluate(el=>{
      const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('touch target covered');
      return {x,y,id:1};
    });
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await step(22);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(2);
    const paired=await shot('touch-sample');
    assert.equal(+paired.tp,+fresh.tp+12);
    assert.equal(paired.fieldPaired,'true');
    assert.equal(paired.sections,fresh.sections);
    await dock(v);await key('k');await hit('#fieldTree');await install(v,'B2',16);
    await shot('portrait-install');await hit('#labExit');await step(2);
    await restore(v);await key('k');await hit('#fieldTree');
    assert.equal(await q(tech('B2')).getAttribute('data-owned'),'true');
  },
});
