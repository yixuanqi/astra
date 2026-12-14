import assert from 'node:assert/strict';
import {flightSystems,sector} from '../src/catalog.mjs';
import {replay,speed,pos} from './voyage.mjs';
import {optics} from './galactic-optics.mjs';

const near=sector.systems[0];
const planet=sector.bodies.find(b=>b.id===near.planet);
const signal=id=>'#galaxyField [data-gx="'+id+'"]';
async function resize(v,width,height){
  await v.page.setViewportSize({width,height});await v.step(3);
}
async function stage(v,id,level){
  const el=v.page.locator('#galaxyDetail');
  assert.equal(await el.getAttribute('data-key'),id);
  assert.equal(await el.getAttribute('data-stage'),level);
}
async function watch(v,name){
  const {page,report}=v;
  const el=page.locator('#galactic');
  assert.ok(await el.isVisible());
  assert.equal((await v.state()).paused,'true');
  report.map??={};
  report.map[name]={screen:page.viewportSize(),text:await el.innerText(),
    selected:await page.locator('#galaxyDetail').evaluate(e=>({...e.dataset})),
    visible:await page.locator('[data-gx]').evaluateAll(items=>items.map(e=>e.dataset.gx))};
  await v.shot(name);
  return report.map[name].text;
}
async function sail(v,target,name){
  const {hit,step,until,shot}=v;
  await hit('#galaxyTravel');await resize(v,960,540);await step(47);
  const flight=await shot(name+'-depart');
  assert.equal(flight.plan,'transit');assert.equal(flight.destination,target.id);
  assert.ok(speed(flight)>150);
  await until(s=>s.cruisePhase==='arrived',620,4);await step(4);
  const arrival=await shot(name+'-arrived');
  assert.equal(arrival.system,target.id);assert.equal(arrival.pin,target.planet);
  assert.equal(+arrival.recoveries,0);assert.ok(speed(arrival)<.01);
  assert.ok(Math.hypot(...pos(arrival).toArray().map((x,i)=>x-target.position[i]))<.06);
  return arrival;
}
async function fresh(v){
  const {page,key,hit,step,state,shot,until}=v,q=s=>page.locator(s);
  const press=async k=>{await key(k);await step(3)};
  const click=async s=>{await hit(s);await step(3)};
  await resize(v,1360,870);
  assert.equal(+(await state()).tp,0);
  await press('m');await click('#starGalaxy');
  assert.equal(await q('[data-gx^=gx]').count(),3);
  await click(signal(near.id));await stage(v,near.id,'anomaly');
  const fog=await watch(v,'spiral');
  for(const b of sector.bodies)assert.ok(!fog.includes(b.name),b.name);
  assert.equal(await q('#galaxyTravel').isVisible(),false);
  await click('#galaxyIn');assert.equal(await q('#galaxyZoom').innerText(),'130%');
  await click('#galaxyReset');assert.equal(await q('#galaxyZoom').innerText(),'100%');
  await click('#galaxyObserve');await stage(v,near.id,'candidate');
  const light=await watch(v,'spectrum');
  assert.ok(light.includes(near.temperature+' K')&&!light.includes(near.name));
  await page.reload();await step(4);await press('2');await click(signal(near.id));
  await stage(v,near.id,'candidate');
  await click('#galaxyObserve');await stage(v,near.id,'located');
  const fix=await watch(v,'fix');
  assert.ok(fix.includes(near.name)&&!fix.includes(planet.name));
  assert.equal(await q('[data-gp]').count(),0);
  const port=await sail(v,near,'outer');
  assert.equal(+port.tp,0);
  await press('j');await press('b');await step(37);
  await press('h');await shot('giant');await press('h');
  await until(s=>s.focus===planet.id,60,2);
  await step(15,'f');await step(3);
  const scanned=await shot('primary-scan');
  assert.equal(+scanned.tp,4);
  await press('2');await stage(v,near.id,'surveyed');
  assert.equal(await q('[data-gp]').count(),near.planets.length);
  await watch(v,'visited');await click('#galaxyPlanner');
  assert.ok(await q('#landStart').isHidden());
  await click('#orbitStart');await until(s=>s.stable==='true',340,4);
  const orbit=await shot('orbit');
  assert.equal(orbit.destination,planet.id);assert.equal(orbit.landed,'');
  await press('h');await shot('ring-orbit');await press('h');await press('j');
  await press('m');await shot('local-chart');await click('#starGalaxy');
  // Return to the common berth if the planet blocks a direct departure.
  await click('#galaxyHome');
  if(await q('#galaxyTravel').isDisabled()){
    await click(signal(near.id));await click('#galaxyTravel');
    await until(s=>s.cruisePhase==='arrived',250,3);await press('j');await press('2');await click('#galaxyHome');
  }
  const back=await sail(v,flightSystems[0],'return');
  assert.equal(+back.tp,4);
  await page.reload();await step(3);await press('y');await click('#routeGalaxy');await click(signal(near.id));
  await stage(v,near.id,'surveyed');
  const kept=await watch(v,'retained');
  assert.ok(kept.includes(planet.name));assert.equal(+(await state()).tp,4);
  await press('2');await resize(v,1360,870);await press('k');await click('[data-tab=archive]');
  const card='[data-spectrum="'+near.id+'"]';
  await q(card).scrollIntoViewIfNeeded();
  assert.match(await q('#labPage').innerText(),/银河测光[\s\S]+观测时距恒星/);
  await shot('light-archive');await click(card);await stage(v,near.id,'surveyed');
}

async function touch(v){
  const {page,step,state}=v;
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  async function tap(selector){
    const button=page.locator(selector);await button.scrollIntoViewIfNeeded();
    const point=await button.evaluate(el=>{
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('covered: '+el.textContent);
      return {x,y,id:1};
    });
    v.report.controls.push(['tap',selector,point.x,point.y]);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await step(4);
  }
  await resize(v,390,844);await tap('#pause');await tap('#map');await v.shot('atlas-portrait');
  await tap('#starGalaxy');await watch(v,'portrait');
  await tap(signal('gx02'));await tap('#galaxyObserve');await stage(v,'gx02','candidate');
  await watch(v,'portrait-spectrum');
  await resize(v,640,320);await tap('#galaxyObserve');await stage(v,'gx02','located');
  await watch(v,'landscape');await tap('#galaxyIn');await tap('#galaxyReset');
  await tap('#galaxyBack');await v.shot('atlas-landscape');await tap('#close');
  assert.equal((await state()).paused,'false');assert.equal(+(await state()).tp,0);
}
await replay('galactic',{'spiral-offline':fresh,'optics-offline':optics,'touch':touch});
