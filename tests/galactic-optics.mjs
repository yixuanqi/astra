import assert from 'node:assert/strict';
import {bodies,layoutId,sector} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {speed} from './voyage.mjs';

// Restore only the original ten survey records. Buy every instrument and
// obtain all spectra and coordinates through the running offline game.
async function restoreScans(v){
  const data=new Map();
  const storage=()=>({getItem:k=>data.get(k)??null,setItem:(k,a)=>data.set(k,a)});
  const book=createDiscovery(bodies,storage,{});
  for(const [i,b] of bodies.entries()){
    const position=[...b.position];
    position[1]+=b.radius+3;
    assert.equal(book.scan({id:b.id,position,tick:240*(i+1),layoutId}),4);
  }
  assert.ok([...data.keys()].every(k=>k.startsWith('astra:discovery:1:scan:')));
  v.report.legacyScans=bodies.map(b=>b.id);
  await v.page.evaluate(entries=>{
    for(const [key,value] of entries)localStorage.setItem(key,value);
  },[...data]);
  await v.page.reload();await v.step(4);
  assert.equal(+(await v.state()).tp,book.points);
}

export async function optics(v){
  const {page,key,step,until,shot,state,hit,report}=v,q=s=>page.locator(s);
  const near=sector.systems.find(s=>s.id==='gx01');
  const far=sector.systems.at(-1);
  const secondary=sector.bodies.find(b=>b.id===near.planets[1]);
  assert.ok(secondary&&near.planet!==secondary.id);
  const press=async k=>{await key(k);await step(3)};
  const click=async selector=>{await hit(selector);await step(2)};
  async function purchase(code){
    const node='[data-tech="'+code+'"]';
    await click(node);await click('#labAction');await click('#labAction');
    await q(node+'[data-owned=true]').waitFor({timeout:5000});
  }
  report.optics={};
  async function signals(label,count){
    await press('2');
    const expected=sector.systems.slice(0,count).map(s=>s.id);
    const list=await q('#galaxyField [data-gx^=gx]').evaluateAll(nodes=>nodes.map(b=>b.dataset.gx));
    const options=await q('#galaxyPicker option[value^=gx]').evaluateAll(nodes=>nodes.map(b=>b.value));
    assert.deepEqual(list,expected);assert.deepEqual(options,expected);
    report.optics[label]=list;
    await shot(label);
  }
  async function stage(id,expected){
    assert.equal(await q('#galaxyDetail').getAttribute('data-key'),id);
    assert.equal(await q('#galaxyDetail').getAttribute('data-stage'),expected);
    assert.equal(await q('[data-gx="'+id+'"]').getAttribute('data-stage'),expected);
  }
  await page.setViewportSize({width:1360,height:870});
  await restoreScans(v);
  await signals('basic-receiver',3);
  assert.ok(!(await q('#galactic').innerText()).includes(far.name));
  await press('2');await press('k');await purchase('S1');
  await click('#deepTree');await purchase('S3');await click('#labExit');
  await signals('multispectral',6);
  await click('[data-gx=gx01]');await stage(near.id,'anomaly');
  await click('#galaxyObserve');await stage(near.id,'candidate');
  assert.ok(await q('#galaxyTravel').isHidden());
  assert.ok((await q('#galaxyBands').innerText()).includes(near.temperature+' K'));
  await click('#galaxyObserve');await stage(near.id,'located');
  assert.ok(await q('#galaxyTravel').isEnabled());
  assert.equal(await q('#galaxyPlanets [data-gp]').count(),0);
  assert.ok(!(await q('#galaxyDetail').innerText()).includes(secondary.name));
  await shot('unresolved-worlds');await press('2');

  // Establish an infrared reference and fund S4 from the two-band signal.
  await press('m');await click('#deepSky');
  for(const [source,bands] of [['cinder',['visible','ir']],['signal',['ir','radio']]]){
    for(const band of bands){
      await click('[data-sky="'+source+'"]');
      await click('[data-band="'+band+'"]');await click('#deepObserve');
    }
  }
  await press('Escape');await press('k');await click('#deepTree');
  await purchase('S4');await click('#labExit');
  const balance=(await state()).tp;
  await page.reload();await step(4);
  await signals('infrared-receiver',12);
  await q('#galaxyPicker').selectOption(far.id);await step(3);
  await stage(far.id,'anomaly');await click('#galaxyObserve');await stage(far.id,'candidate');
  await click('#galaxyObserve');await stage(far.id,'located');
  assert.equal(await q('#galaxyPlanets [data-gp]').count(),far.planets.length);
  await shot('outer-spectrum');
  await click('[data-gx=gx01]');await stage(near.id,'located');
  assert.equal(await q('#galaxyPlanets [data-gp]').count(),near.planets.length);
  const choice='[data-gp="'+secondary.id+'"]';
  assert.equal(await q(choice).getAttribute('aria-pressed'),'false');
  await click(choice);
  assert.equal(await q(choice).getAttribute('aria-pressed'),'true');
  assert.ok((await q('#galaxyWorld').innerText()).includes(secondary.name));
  await shot('secondary-selected');
  await click('#galaxyTravel');await page.setViewportSize({width:960,height:540});await step(45);
  const launch=await shot('secondary-departure');
  assert.equal(launch.destination,near.id);assert.ok(speed(launch)>150);
  await until(s=>s.cruisePhase==='arrived',530,4);await step(4);
  const arrived=await shot('secondary-arrival');
  assert.equal(arrived.system,near.id);assert.equal(arrived.pin,secondary.id);
  assert.equal(+arrived.recoveries,0);assert.ok(speed(arrived)<.01);
  assert.equal(arrived.tp,balance,'observing or revisiting a mapped system cannot duplicate TP');
  report.optics.arrivalPlanet=arrived.pin;
}
