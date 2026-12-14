import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {replay,speed,pos} from './voyage.mjs';
import {createResearch} from '../src/research.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {systems,gloamPlanets,bodies,galaxy} from '../src/catalog.mjs';
import {gloamFieldSites} from '../src/field-research.mjs';
import {previewLandedSites} from './itineraries.mjs';
import {restoreArrivals} from './fixtures.mjs';

const pin=id=>'#routeField [data-system='+id+']';
const planet=id=>'#routePlanets [data-planet='+id+']';
const sky='[data-sky=gloam]';
const names=/暮尘|岚砂|焰脊|雾海|长风沙垄|赤环火口|雾心盐湖/;
const port=systems.find(s=>s.id==='gloam');
const site=id=>gloamFieldSites.find(s=>s.id===id);
async function size(v,w,h){
  await v.page.setViewportSize({width:w,height:h});await v.step(3);
}
async function buy(v,k){
  const id='[data-tech='+k+']';
  await v.hit(id);await v.hit('#labAction');await v.hit('#labAction');
  await v.page.locator(id+'[data-owned=true]').waitFor({timeout:5000});
}

async function arrive(v,id,body){
  const {step,until,key,hit,shot}=v;
  await hit('[data-travel=explore]');await hit('#travelStart');await step(44);
  const start=await shot(id+'-departure');
  assert.equal(start.destination,id);
  await until(s=>s.cruisePhase==='arrived',540,4);await step(3);
  const end=await shot(id+'-arrival');
  assert.equal(end.system,id);assert.equal(+end.recoveries,0);assert.ok(speed(end)<.01);
  if(body)assert.equal(end.pin,body);
  await key('j');await step(3);
}

async function explore(v,id){
  const {key,step,shot,state,hit,page,until}=v,q=s=>page.locator(s);
  const here=site(id),start=+(await state()).tp;
  await key('y');await step(3);await hit(pin('gloam'));await hit(planet(id));
  await hit('#nearbyPlan');await step(2);
  assert.equal(await q('#destinations [data-id='+id+']').getAttribute('aria-pressed'),'true');
  assert.equal(await q('#landingSite option').count(),4);
  await q('#landingSite').selectOption(here.name);
  assert.ok((await q('#siteInfo').innerText()).includes(here.resource));
  await shot(id+'-approach');await hit('#landStart');
  await until(s=>s.landed===id,620,3);await step(4);await step(12,'f');await step(2);
  const landed=await shot(id+'-landing');
  assert.equal(+landed.tp,start+12);
  await previewLandedSites(v,id,gloamFieldSites);
  await key('e');await until(s=>s.roverPhase==='drive',65,2);await step(3);
  assert.equal((await state()).fieldSite,here.key);
  await key('n');await step(3);await step(23,'f');await step(3);
  const field=await shot(id+'-site');
  assert.equal(field.fieldPaired,'true');assert.equal(+field.tp,start+29);
  await key('l');await step(3);await shot(id+'-journal');await hit('#close');await step(2);
  await step(13,'w');await step(6,'x');
  await key('h');await step(2);await shot(id+'-surface');await key('h');await step(2);
  await key('y');await until(s=>!s.rover,300,4);await step(3);
  await key('k');await hit('[data-tab=archive]');await step(2);
  const text=await q('#labPage').innerText();
  assert.ok(text.includes(here.name)&&text.includes(here.resource));
  await hit('#labExit');await step(3);
  await step(9,'Space');await step(3);
  assert.ok(!(await state()).landed);
  assert.equal(+(await state()).recoveries,0);
}

async function finger(v){
  const {page,step}=v;
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  async function tap(selector){
    const el=page.locator(selector);await el.scrollIntoViewIfNeeded();
    const point=await el.evaluate(e=>{
      const a=e.getBoundingClientRect(),x=a.x+a.width/2,y=a.y+a.height/2;
      if(!e.contains(document.elementFromPoint(x,y)))throw Error('covered '+e.textContent);
      return {x,y,id:1};
    });
    v.report.controls.push(['touch',selector,point.x,point.y]);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(3);
  }
  return tap;
}

await replay('gloam',{
  // No unlocked hardware, stored progress or supplied coordinates. Earn S4
  // by actually landing, sampling and recording the two required spectra.
  async 'first-light-offline'(v){
    const {key,down,up,step,shot,state,page,hit,until,plan}=v,q=s=>page.locator(s);
    const close=async()=>{await key('Escape');await step(3)};
    assert.equal(+(await state()).tp,0);
    await key('y');await step(3);
    assert.equal(await q(pin('gloam')).count(),0);await close();
    await plan('blue','land');await down('g');await until(s=>s.landed==='blue',450,3);await up('g');
    await step(3);await step(11,'f');await step(2);
    await key('o');await q('#landingSite').selectOption('月牙环礁');await hit('#landStart');
    await down('g');await until(s=>!s.landed,20);await until(s=>s.landed==='blue',300,3);await up('g');
    await step(3);await key('e');await until(s=>s.roverPhase==='drive',60);await step(3);
    await key('n');await step(23,'f');await step(2);await key('e');await until(s=>!s.rover,60);await step(3);
    await size(v,1360,870);await key('k');await buy(v,'S1');await hit('#deepTree');
    await buy(v,'S3');await hit('#labExit');await step(2);await page.reload();await step(4);
    await key('m');await hit('#deepSky');await step(3);
    assert.equal(await q(sky).count(),0);
    for(const [id,band] of [['cinder','visible'],['cinder','ir'],['signal','ir'],['signal','radio']]){
      await hit('[data-sky='+id+']');await hit('[data-band='+band+']');await hit('#deepObserve');await step(2);
    }
    await close();await key('k');await hit('#deepTree');await buy(v,'S4');await step(3);
    await shot('telescope');assert.doesNotMatch(await q('#skyProgress').innerText(),names);
    await hit('#skyProgress [data-survey=gloam]');await step(2);await hit('[data-band=visible]');
    assert.equal(await q(sky).getAttribute('data-stage'),'anomaly');
    assert.ok(await q('#deepTravel').isHidden());await shot('dust');
    await hit('[data-band=ir]');await hit('#deepObserve');await step(3);
    assert.equal(await q(sky).getAttribute('data-stage'),'candidate');
    assert.doesNotMatch(await q('#deepAtlas').innerText(),names);await shot('candidate');
    await page.reload();await step(4);await key('y');await step(2);await hit(pin('gloam'));
    assert.ok(await q('#travelStart').isHidden());assert.doesNotMatch(await q('#routes').innerText(),names);
    await hit('#routeSurvey');await hit('[data-band=ir]');await hit('#deepResolve');await step(2);
    assert.match(await q('#deepStatus').innerText(),/24 TP/);
    assert.match(await q('#deepPower').innerText(),/3 颗行星/);
    assert.equal(await q('#deepPlanet [data-world]').count(),3);
    assert.ok(await q('#deepImage').isVisible());await shot('infrared');
    await hit('#deepTravel');await step(2);
    for(const id of gloamPlanets){
      await hit(planet(id));assert.ok((await q('#routeSites').innerText()).includes(site(id).resource));
      assert.ok((await q('#routeWorld').innerText()).includes(galaxy.find(b=>b.id===id).name));
    }
    await hit(planet('caldera'));await shot('three-worlds');await size(v,960,540);
    await arrive(v,'gloam','caldera');await key('m');await step(3);await hit('#starSearch');
    assert.equal(await q('#starResults button').count(),4);await shot('local');await hit('#close');await step(2);
    for(const id of ['caldera','brine','dune'])await explore(v,id);
    await key('y');await step(2);await hit(pin('home'));await arrive(v,'home');
    const balance=+(await state()).tp;assert.equal(balance,115);
    await page.reload();await step(4);await size(v,1360,870);
    await key('y');await step(3);await hit(pin('gloam'));
    assert.equal(await q(pin('gloam')).getAttribute('data-stage'),'surveyed');
    for(const id of gloamPlanets){
      await hit(planet(id));assert.match(await q('#routeSites').innerText(),/已配对/);
    }
    await shot('retained');await close();await key('k');await hit('[data-tab=archive]');
    const log=await q('#labPage').innerText();
    for(const id of gloamPlanets)assert.ok(log.includes(site(id).resource));
    assert.equal(+(await state()).tp,balance);await shot('archive');
  },
  // Seed only earlier research records. No Gloam arrival or measurements.
  async 'touch-s4'(v){
    const {page,step,shot,state}=v,q=s=>page.locator(s);
    const db=new Map(),storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,a)=>db.set(k,a)});
    const d=createDiscovery(galaxy,storage),r=createResearch(d,storage),pose={position:[0,0,0],tick:200};
    for(const b of bodies)d.scan({id:b.id,...pose});
    assert.ok(await r.install('S1')&&await r.install('S3'));
    for(const band of ['visible','ir'])assert.ok(r.deep.observe('cinder',band,pose).ok);
    for(const band of ['ir','radio'])assert.ok(r.deep.observe('signal',band,pose).ok);
    assert.ok(await r.install('S4'));assert.equal(r.sky.resolve('cinder',pose).points,24);
    assert.ok(![...db.keys()].some(k=>k.includes('gloam')));
    await page.evaluate(entries=>{for(const [k,a] of entries)localStorage.setItem(k,a)},[...db]);
    await size(v,390,844);await page.reload();await step(4);
    const tap=await finger(v);
    await tap('#pause');await tap('#map');await tap('#deepSky');await tap(sky);
    await tap('[data-band=ir]');await tap('#deepObserve');await shot('dust-portrait');
    assert.equal(await q(sky).getAttribute('data-stage'),'candidate');
    await tap('#deepResolve');await shot('infrared-portrait');
    assert.equal(await q('#deepPlanet [data-world]').count(),3);
    await size(v,640,320);await tap('#deepTravel');await tap(planet('dune'));
    assert.ok((await q('#routeSites').innerText()).includes(site('dune').resource));
    await shot('route-landscape');
    await page.reload();await step(3);assert.equal(+(await state()).tp,r.balance);
  },
  async 'touch-arrival'(v){
    const {page,step,shot}=v;
    await restoreArrivals(v,['gloam']);
    const tap=await finger(v);
    await size(v,390,844);await tap('#pause');await tap('#map');await tap('#starRoutes');
    await tap(pin('gloam'));await tap(planet('brine'));await shot('portrait');
    await size(v,640,320);await tap(planet('caldera'));await shot('landscape');
    await tap('[data-travel=explore]');await tap('#travelStart');await step(6);
    assert.equal((await shot('transit')).destination,'gloam');
  },
  async 'uncharted'(v){
    const {page,step,shot,face,key,until,down,up,hit,state}=v;
    await key('y');await step(3);assert.equal(await page.locator(pin('gloam')).count(),0);
    await key('Escape');await step(3);
    const goal=new Vector3(...port.position);
    await face(goal);await down('Shift');await step(1520);const before=await shot('hidden');
    assert.ok(!before.pin&&!before.plan&&pos(before).distanceTo(goal)>600);
    await until(s=>pos(s).distanceTo(goal)<580,380,10);await up('Shift');await step(36,'x');
    const entry=await shot('breakthrough');
    assert.equal(entry.system,'gloam');assert.equal(+entry.tp,8);assert.equal(+entry.recoveries,0);
    await page.reload();await step(4);await key('y');await step(2);await hit(pin('gloam'));
    assert.match(await page.locator('#routeIndex').innerText(),/独立发现/);
    assert.equal(await page.locator('#routePlanets button').count(),3);
    assert.equal(+(await state()).tp,8);await shot('star-chart');
  }
});
