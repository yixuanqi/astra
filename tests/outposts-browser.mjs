import assert from 'node:assert/strict';
import {replay,speed} from './voyage.mjs';
import {restoreArrivals} from './fixtures.mjs';
import {remoteFieldSites} from '../src/field-research.mjs';
import {flightConfig} from '../src/tuning.mjs';

const [sand,ice]=['amber','prism'].map(id=>remoteFieldSites.find(t=>t.id===id&&t.kind===2));
const pick=site=>'[data-post="'+site.key+'"]';
const freight='#postTraffic [data-from="'+sand.key+'"][data-to="'+ice.key+'"]';
const imported='#postCargo [data-from="'+sand.key+'"]';
async function size(v,width,height){
  await v.page.setViewportSize({width,height});await v.step(3);
}
async function open(v){
  await v.key('1');await v.step(2);
  assert.ok(await v.page.locator('#outposts').isVisible());
  assert.equal((await v.state()).paused,'true');
}
async function close(v){
  await v.hit('#close');await v.step(3);
  assert.equal((await v.state()).paused,'false');
}
async function read(v){
  return v.page.locator('#postDetail').evaluate(el=>({...el.dataset}));
}
async function select(v,site,click=v.hit){
  await click(pick(site));await v.step(2);
  assert.equal((await read(v)).key,site.key);
  assert.equal(await v.page.locator(pick(site)).getAttribute('aria-pressed'),'true');
}
async function deskShot(v,name){
  const {page,report}=v;
  const detail=await read(v);
  report.network??={};
  report.network[name]={...detail,screen:page.viewportSize(),text:await page.locator('#outposts').innerText()};
  await v.shot(name);
  return detail;
}
async function checkPaused(v){
  // Advance the browser clock by more than one extraction and delivery.
  // Simulation time and the entire selected station must remain unchanged.
  const before=await v.state(),detail=await read(v);
  await v.page.clock.fastForward(45000);
  v.report.controls.push(['paused-ms',45000]);
  assert.equal((await v.state()).tick,before.tick);
  assert.deepEqual(await read(v),detail);
}

async function landAt(v,system,site){
  const {key,step,until,hit,state,page}=v,q=s=>page.locator(s);
  const id=site.id;
  await key('y');await step(2);await hit('#routeField [data-system="'+system+'"]');
  await hit('[data-travel=explore]');await hit('#travelStart');await step(49);
  const flight=await state();
  assert.equal(flight.destination,system);assert.ok(speed(flight)>150);
  await until(s=>s.cruisePhase==='arrived',520,4);await step(4);
  const port=await state();
  assert.equal(port.system,system);assert.equal(port.pin,id);assert.equal(+port.recoveries,0);
  await key('j');await step(2);await key('o');await step(2);
  await q('#landingSite').selectOption(site.name);
  await hit('#landStart');await until(s=>s.landed===id,480,3);await step(3);
}

async function deploy(v,system,site,count){
  const {key,step,until,shot,hit,state,page}=v,q=s=>page.locator(s);
  const id=site.id,start=+(await state()).tp;
  await landAt(v,system,site);
  await step(12,'f');await step(2);
  assert.equal(+(await state()).tp,start+12);
  await key('e');await until(s=>s.roverPhase==='drive',66,2);await step(3);
  assert.equal((await state()).fieldSite,site.key);
  await key('n');await step(3);
  if(count===1){
    await open(v);
    assert.ok(await q('#postBuild').isDisabled());
    await deskShot(v,'missing-specimen');await close(v);
  }
  await step(23,'f');await step(3);
  const sampled=await shot(id+'-survey');
  assert.equal(+sampled.tp,start+29);assert.equal(sampled.fieldPaired,'true');
  await size(v,1360,870);
  if(count===1)await open(v);
  else{
    await key('l');await step(2);await hit('#bookOutposts');await step(3);
  }
  assert.equal((await read(v)).key,site.key);
  assert.ok(await q('#postBuild').isEnabled());
  await deskShot(v,id+'-ready');await hit('#postBuild');
  await q('#postDetail[data-level="1"]').waitFor({state:'attached',timeout:6000});
  const station=await deskShot(v,id+'-built');
  assert.equal(station.key,site.key);assert.equal(+station.stock,0);assert.equal(+station.capacity,6);
  assert.equal(await q('#postBuild').count(),0);
  if(count===1){
    assert.ok(await q('#postSend').isDisabled()&&await q('#postLink').isDisabled());
    await checkPaused(v);
  }
  await close(v);await size(v,960,540);await step(7);
  const built=await shot(id+'-station');
  assert.equal(+built.outposts,count);assert.equal(built.station,site.key);
  assert.equal(built.fieldPaired,'true');assert.equal(built.tp,sampled.tp);
  await key('h');await step(5);await shot(id+'-surface');await key('h');await step(3);
  if(count===1){
    await key('e');await until(s=>!s.rover,70,2);await step(4);
    await step(8,'Space');await step(3);assert.ok(!(await state()).landed);
  }
}

async function supply(v){
  const {page,hit,shot,state,step,until,key}=v,q=s=>page.locator(s);
  await size(v,1360,870);await open(v);
  await select(v,sand);
  const a=await read(v);
  assert.ok(+a.stock>=2&&+a.stock<=6,'extractor on the first planet kept working during the flight');
  await q('#postDestination').selectOption(ice.key);await step(2);
  assert.equal(await q('#postDestination').inputValue(),ice.key);
  await deskShot(v,'suppliers');
  await hit('#postSend');await q(freight).waitFor({state:'attached',timeout:6000});
  assert.equal(+(await read(v)).stock,+a.stock-2);
  assert.ok(await q('#postSend').isDisabled());
  await hit('#postLink');
  await q('#postDetail[data-route="'+ice.key+'"]').waitFor({state:'attached',timeout:6000});
  await deskShot(v,'route-on');
  await hit('#postLink');
  await q('#postDetail[data-route=""]').waitFor({state:'attached',timeout:6000});
  assert.equal(await q(freight).count(),1);
  assert.equal(+(await read(v)).stock,+a.stock-2,'turning off an automatic link cannot refund the active flight');
  await deskShot(v,'in-transit');await checkPaused(v);
  await select(v,ice);
  assert.equal(+(await read(v)).stock,0);
  assert.ok(await q('#postUpgrade').isDisabled());
  assert.ok(await q('#postResearch').isDisabled());
  await close(v);await size(v,960,540);
  const active=await state();
  assert.equal(+active.freighters,1);
  await step(150);await shot('receiving-station');
  await open(v);await select(v,ice);
  assert.equal(await q(freight).count(),1);
  assert.equal(await q(imported).count(),0);
  await q(freight).scrollIntoViewIfNeeded();await deskShot(v,'midflight');await close(v);
  await until(s=>+s.freighters===0,220,5);
  const arrived=await shot('arrival');
  const travel=(+arrived.tick- +active.tick)/flightConfig.stepHz;
  assert.ok(Math.abs(travel-32)<1,'cross-system shipment arrived after about 32 active seconds');
  // By 61 seconds the receiver has extracted three local units. Do not wait
  // in the paused menu, change the save or inject resources to get there.
  await step(Math.ceil((61-travel)*10));
  await size(v,1360,870);await open(v);await select(v,ice);
  assert.equal(await q(freight).count(),0);
  assert.equal(+(await q(imported).getAttribute('data-quantity')),2);
  const b=await deskShot(v,'received');
  assert.equal(+b.stock,3);
  await q('#postSource').selectOption(sand.key);
  assert.equal(await q('#postSource').inputValue(),sand.key);
  await hit('#postUpgrade');
  await q('#postDetail[data-level="2"]').waitFor({state:'attached',timeout:6000});
  const upgraded=await deskShot(v,'upgraded');
  assert.equal(+upgraded.stock,1);assert.equal(+upgraded.capacity,12);
  assert.equal(+(await q(imported).getAttribute('data-quantity')),1);
  assert.ok(await q('#postResearch').isEnabled());
  await hit('#postResearch');
  await q('#postDetail[data-studied=true]').waitFor({state:'attached',timeout:6000});
  const studied=await deskShot(v,'study');
  assert.equal(+studied.stock,0);
  assert.equal(await q(imported).count(),0);
  assert.ok(await q('#postResearch').isDisabled()&&await q('#postUpgrade').isDisabled());
  await close(v);await size(v,960,540);await step(4);
  const after=await shot('ice-level-two');
  assert.equal(+after.tp,66);assert.equal(+after.recoveries,0);
  await key('h');await step(4);await shot('ice-level-two-surface');await key('h');await step(3);
  await step(108);await open(v);await select(v,ice);
  assert.equal(+(await read(v)).stock,1,'one new local resource after the shorter level-two cycle');
  await page.reload();await step(4);await size(v,1360,870);
  const restored=await state();
  assert.equal(restored.tp,after.tp);assert.equal(+restored.outposts,2);assert.equal(+restored.freighters,0);
  await open(v);await select(v,ice);
  const saved=await deskShot(v,'retained');
  assert.equal(+saved.level,2);assert.equal(saved.studied,'true');assert.equal(+saved.stock,1);
  assert.ok(await q('#postResearch').isDisabled()&&await q('#postUpgrade').isDisabled());
  await select(v,sand);assert.equal(+(await read(v)).level,1);
  await size(v,390,844);const tap=await finger(v);await select(v,ice,tap);
  await deskShot(v,'network-portrait');await size(v,640,320);await select(v,sand,tap);
  await deskShot(v,'network-landscape');
  await close(v);await size(v,1360,870);
  await key('l');await step(2);
  await hit('#science summary');
  const history=await q('#tpHistory').innerText();
  assert.match(history,/前哨联合研究\s*\+8/);
  await hit('#bookLab');await step(2);await hit('[data-tab=ledger]');
  assert.match(await q('#research').innerText(),/前哨联合研究[\s\S]*\+8 TP/);
  await hit('[data-tab=archive]');
  const card=q('[data-outpost="'+ice.key+'"]');
  await card.scrollIntoViewIfNeeded();
  assert.match(await q('#research').innerText(),/星际前哨 · 联合研究[\s\S]*剖面高差 [\d.]+ u[\s\S]*剖面高差 [\d.]+ u[\s\S]*\+8 TP/);
  await shot('joint-archive');
  await hit('[data-outpost="'+ice.key+'"]');await step(2);
  assert.equal((await read(v)).key,ice.key);
  assert.equal((await state()).tp,after.tp);

  // Travel back from launch after reloading. The same upgrade and physical
  // station should be there, and the automatic line should deliver in flight.
  await select(v,sand);
  await hit('#postLink');
  await q('#postDetail[data-route="'+ice.key+'"]').waitFor({state:'attached'});
  await close(v);await size(v,960,540);
  await landAt(v,'frost',ice);
  await key('e');await until(s=>s.roverPhase==='drive',66,2);await step(4);
  const returned=await shot('revisited');
  assert.equal(returned.station,ice.key);assert.equal(returned.tp,after.tp);
  assert.equal(+returned.outposts,2);assert.equal(+returned.recoveries,0);
  await key('h');await step(4);await shot('revisited-surface');await key('h');await step(2);
  await open(v);
  const resupplied=await deskShot(v,'resupplied');
  assert.equal(resupplied.key,ice.key);assert.equal(+resupplied.level,2);
  assert.ok(+(await q(imported).getAttribute('data-quantity'))>=2);
}

async function finger(v){
  const cdp=await v.page.context().newCDPSession(v.page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  return async selector=>{
    const el=v.page.locator(selector);await el.scrollIntoViewIfNeeded();
    const point=await el.evaluate(btn=>{
      const box=btn.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height/2;
      if(!btn.contains(document.elementFromPoint(x,y)))throw Error('touch blocked '+btn.textContent);
      return {x,y,id:1};
    });
    v.report.controls.push(['touch',selector,point.x,point.y]);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await v.step(3);
  };
}

await replay('outposts',{
  // Only the two pre-existing route coordinates are supplied to this save.
  // All TP, surveys, buildings and resource transfers come from real inputs.
  async 'supply-offline'(v){
    await restoreArrivals(v,['cinder','frost']);
    const initial=await v.state();
    assert.equal(+initial.outposts,0);assert.equal(+initial.tp,0);
    await deploy(v,'cinder',sand,1);
    await deploy(v,'frost',ice,2);
    await supply(v);
  },
  async 'empty-touch'(v){
    const {page,state}=v;
    await size(v,390,844);const tap=await finger(v);
    await tap('#pause');await tap('#guideOutposts');
    assert.ok(await page.locator('#postBuild').isDisabled());
    const text=await page.locator('#outposts').innerText();
    assert.match(text,/地标/);assert.match(text,/探测车/);
    assert.doesNotMatch(text,/暮尘星|珀沙星|烬红星|霜白星|晶潮星/);
    await deskShot(v,'first-portrait');await checkPaused(v);
    await size(v,640,320);await deskShot(v,'first-landscape');await tap('#close');
    const end=await state();
    assert.equal(end.paused,'false');assert.equal(+end.outposts,0);assert.equal(+end.tp,0);
  }
});
