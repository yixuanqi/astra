import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {systems} from '../src/catalog.mjs';
import {replay,speed,pos} from './voyage.mjs';
import {restoreArrivals} from './fixtures.mjs';

const route=id=>'#routeField [data-system="'+id+'"]';
const pin=id=>'[data-sky="'+id+'"]';
const hiddenNames=/烬红星|霜白星|珀沙星|晶潮星|琥珀沙海|六棱晶脊|镜盐洼地|深井蓝冰/;
const screen=async({page,step},width,height)=>{
  await page.setViewportSize({width,height});await step(3);
};
async function purchase({hit,page},tech){
  const button='[data-tech="'+tech+'"]';
  await hit(button);await hit('#labAction');await hit('#labAction');
  await page.locator(button+'[data-owned=true]').waitFor({timeout:6000});
}
async function fogged(page){
  assert.equal(await page.locator(route('cinder')).getAttribute('data-stage'),'anomaly');
  assert.equal(await page.locator(route('frost')).count(),0);
  assert.doesNotMatch(await page.locator('#routes').innerText(),hiddenNames);
  assert.ok(await page.locator('#travelStart').isHidden());
  assert.ok(await page.locator('#routeSurvey').isVisible());
}

await replay('survey',{
  // No injected inventory, prior arrivals, ship locations or discovery data.
  async 'discovery-offline'(v){
    const {page,key,hit,step,until,shot,state,plan,down,up}=v,q=s=>page.locator(s);
    const stage=async(id,expected)=>assert.equal(await q(pin(id)).getAttribute('data-stage'),expected);
    const close=async()=>{await key('Escape');await step(3)};
    const desk=async()=>{await key('m');await hit('#deepSky');await step(2)};
    const observe=async(id,band)=>{
      await hit(pin(id));await hit('[data-band="'+band+'"]');await hit('#deepObserve');await step(2);
    };
    assert.equal(+(await state()).tp,0);
    await screen(v,1360,870);
    await key('m');await hit('#starSearch');
    for(const term of ['ASTR-012','ASTR-014','晶潮星']){
      await q('#starSearch').fill(term);
      assert.equal(await q('#starResults button').count(),0);
    }
    await hit('#close');await step(2);
    await key('k');await hit('#voyageTree');
    assert.doesNotMatch(await q('#labPage').innerText(),hiddenNames);
    await hit('#labExit');await step(2);
    await key('y');await step(2);await fogged(page);await shot('fog');
    await hit('#routeSurvey');await step(2);
    assert.equal(await q(pin('cinder')).getAttribute('aria-pressed'),'true');
    assert.equal(await q(pin('frost')).count(),0);
    await stage('cinder','anomaly');
    assert.match(await q('#deepRange').innerText(),/距离未知/);
    assert.doesNotMatch(await q('#deepAtlas').innerText(),hiddenNames);
    await shot('anomaly');await observe('cinder','visible');
    await stage('cinder','candidate');
    assert.ok(await q('#deepTravel').isHidden());
    assert.ok(await q('[data-band=ir]').isDisabled());
    await shot('candidate');await close();
    await key('y');await step(2);
    assert.equal(await q(route('cinder')).getAttribute('data-stage'),'candidate');
    assert.ok(await q('#travelStart').isHidden());
    await close();await screen(v,960,540);

    // Real touchdown, scan and a matched specimen/section on a local reef.
    await plan('blue','land');await down('g');await until(s=>s.landed==='blue',450,3);await up('g');
    await step(3);await step(11,'f');await step(2);
    await key('o');await q('#landingSite').selectOption('月牙环礁');await hit('#landStart');
    await down('g');await until(s=>!s.landed,20);await until(s=>s.landed==='blue',300,3);await up('g');
    await step(3);await key('e');await until(s=>s.roverPhase==='drive',60);await step(3);
    await key('n');await step(23,'f');await step(2);
    assert.equal((await shot('reef')).fieldPaired,'true');
    await key('e');await until(s=>!s.rover,60);await step(3);
    await screen(v,1360,870);await key('k');await purchase(v,'S1');await hit('#deepTree');
    await purchase(v,'S3');await shot('research');await hit('#labExit');await step(2);
    await page.reload();await step(4);
    await desk();await stage('cinder','candidate');await stage('frost','anomaly');
    await observe('cinder','ir');await stage('cinder','located');
    assert.ok(await q('#deepTravel').isVisible());await shot('cinder-fix');
    await observe('frost','ir');await stage('frost','candidate');
    assert.ok(await q('#deepTravel').isHidden());
    assert.match(await q('#deepRange').innerText(),/距离未知/);
    await observe('signal','ir');await observe('signal','radio');
    assert.match(await q('#deepStatus').innerText(),/20 TP/);await close();
    await key('k');await hit('#deepTree');await purchase(v,'P3');await hit('#labExit');await step(3);
    await desk();await hit(pin('frost'));await hit('[data-band=ir]');
    await hit('#deepLocate');await hit('#deepLocate');await stage('frost','candidate');
    assert.match(await q('#deepStatus').innerText(),/48|基线/);
    await shot('short-baseline');await close();
    await page.reload();await step(4);await desk();await hit(pin('frost'));await hit('[data-band=ir]');
    assert.match(await q('#deepLocate').innerText(),/二站/);
    await hit('[data-stop=stationB]');await close();await screen(v,960,540);
    assert.equal((await state()).pin,'stationB');
    await key('b');await step(12);await step(42,'Shift');await step(32,'x');
    await screen(v,1360,870);await desk();await hit(pin('frost'));await hit('[data-band=ir]');
    await hit('#deepLocate');await stage('frost','located');
    assert.equal((await state()).deepFix,'false','a remote bearing must not locate the echo source');
    await shot('frost-fix');await hit('#deepTravel');await step(2);
    assert.equal(await q(route('frost')).getAttribute('aria-pressed'),'true');
    assert.equal(await q(route('cinder')).getAttribute('data-stage'),'located');
    assert.doesNotMatch(await q('#routes').innerText(),/晶潮星|深井蓝冰|六棱晶脊/);
    await hit('[data-travel=explore]');await shot('ready');await hit('#travelStart');
    await screen(v,960,540);await step(46);
    const flight=await shot('underway');
    assert.equal(flight.destination,'frost');assert.ok(speed(flight)>230);
    await until(s=>s.cruisePhase==='arrived',520,4);await step(2);
    const arrival=await shot('arrival');
    assert.equal(arrival.system,'frost');assert.equal(arrival.pin,'prism');
    assert.ok(speed(arrival)<.01);
    await key('j');await step(3);await key('o');await step(3);
    await q('#landingSite').selectOption('星辉冰井');await hit('#landStart');
    await until(s=>s.landed==='prism',480,4);await step(3);await step(12,'f');await step(2);
    const surveyed=await shot('surveyed');assert.equal(+surveyed.recoveries,0);
    await page.reload();await step(4);await key('y');await step(3);
    assert.equal((await state()).tp,surveyed.tp);
    await hit(route('frost'));assert.match(await q('#routes').innerText(),/晶潮星/);
    assert.equal(await q(route('frost')).getAttribute('data-stage'),'surveyed');
    assert.match(await q('#routeSites').innerText(),/深井蓝冰/);
    await shot('returned');

    // Distinguish the unvisited planet remotely. Imaged does not mean
    // surveyed and must not grant a scan or touchdown.
    await screen(v,1360,870);await hit(route('cinder'));
    assert.doesNotMatch(await q('#routes').innerText(),/珀沙星|琥珀沙海/);
    await close();await key('k');await hit('#deepTree');await purchase(v,'S4');
    await hit('#skyProgress [data-survey=cinder]');await step(2);
    assert.equal(await q(pin('cinder')).getAttribute('aria-pressed'),'true');
    await hit('#deepResolve');await step(2);
    assert.ok(await q('#deepImage').isVisible());
    assert.match(await q('#deepPower').innerText(),/S4 热像.*角距/);
    assert.match(await q('#deepStatus').innerText(),/24 TP/);
    assert.match(await q('#deepPlanet').innerText(),/珀沙星/);await shot('resolved');
    await page.reload();await step(4);await key('y');await step(3);await hit(route('cinder'));
    assert.equal(+(await state()).tp,+surveyed.tp-20+24);
    assert.equal(await q(route('cinder')).getAttribute('data-stage'),'located');
    assert.match(await q('#routeSites').innerText(),/琥珀沙海/);
    await shot('thermal-chart');await close();await key('k');await hit('[data-tab=archive]');
    assert.match(await q('#labPage').innerText(),/珀沙星.*角距/);
    await shot('thermal-archive');
  },

  async 'legacy-touch'(v){
    const {page,step,shot,state}=v,q=s=>page.locator(s);
    await screen(v,390,844);
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const tap=async selector=>{
      const el=q(selector);await el.scrollIntoViewIfNeeded();
      const point=await el.evaluate(btn=>{
        const b=btn.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
        if(!btn.contains(document.elementFromPoint(x,y)))throw Error('covered '+btn.textContent);
        return {x,y,id:1};
      });
      v.report.controls.push(['touch',selector,point.x,point.y]);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(3);
    };
    await tap('#pause');await tap('#map');await tap('#starRoutes');await fogged(page);await shot('portrait');
    await tap('#routeSurvey');assert.doesNotMatch(await q('#deepAtlas').innerText(),hiddenNames);
    await tap('#deepObserve');await shot('optical');
    await screen(v,640,320);
    await tap('#deepBack');await tap('#starRoutes');await tap(route('cinder'));
    assert.ok(await q('#travelStart').isHidden());await shot('landscape');
    await restoreArrivals(v,['frost']);
    await tap('#pause');await tap('#map');await tap('#starRoutes');await tap(route('frost'));
    assert.match(await q('#routes').innerText(),/霜白星系/);
    assert.equal(await q(route('cinder')).getAttribute('data-stage'),'candidate');
    await tap('[data-travel=explore]');await tap('#travelStart');await step(6);
    const s=await state();assert.equal(s.destination,'frost');assert.equal(+s.tp,0);
    await shot('legacy-flight');
  },

  async independent(v){
    const {key,hit,step,face,page,shot,down,up,until,state}=v;
    await key('y');await step(2);await fogged(page);await key('Escape');await step(3);
    // Only choose a heading with the real pointer. No map pin, autopilot,
    // equipment, checkpoint or stored discovery is supplied to this run.
    const goal=new Vector3(...systems.find(s=>s.id==='frost').position);
    await face(goal);await down('Shift');await step(1140);
    const before=await shot('blind');
    assert.equal(before.plan,'');assert.ok(!before.pin);assert.ok(pos(before).distanceTo(goal)>600);
    await until(s=>pos(s).distanceTo(goal)<580,290,10);await up('Shift');
    await step(35,'x');await step(3);
    const found=await shot('encounter');
    assert.equal(found.plan,'');assert.equal(found.system,'frost');
    assert.equal(+found.tp,+before.tp+8);assert.equal(+found.recoveries,0);
    await page.reload();await step(3);assert.equal((await state()).tp,found.tp);
    await screen(v,1360,870);await key('k');await hit('#deepTree');
    assert.match(await page.locator('#skyProgress').innerText(),/独立发现/);
    await shot('independent');await hit('#labExit');await step(2);await key('y');await step(2);
    await hit(route('frost'));assert.ok(await page.locator('#travelStart').isEnabled());
    await shot('rediscovered');
  }
});
