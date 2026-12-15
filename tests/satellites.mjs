import assert from 'node:assert/strict';
import {replay,speed} from './voyage.mjs';
import {satellites,flightGalaxy} from '../src/catalog.mjs';
import {satelliteFieldSites} from '../src/field-research.mjs';
import {satellitePrefix} from '../src/satellite-science.mjs';

const hypotheses={kiln:[2,'impact','lava'],rime:[3,'compression','fallout'],shoal:[2,'sorting','uniform']};
async function explore(v,b){
  const {page,step,state,shot,key,hit,until}=v;
  const q=s=>page.locator(s);
  const click=async s=>{await hit(s);await step(2)};
  const press=async k=>{await key(k);await step(2)};
  const size=async(width,height)=>{await page.setViewportSize({width,height});await step(3)};
  const id=b.id,parent=flightGalaxy.find(p=>p.id===b.parent),sites=satelliteFieldSites.filter(s=>s.id===id);
  const saved=()=>page.evaluate(k=>localStorage.getItem(k),satellitePrefix+id);
  const card=q('#satelliteDesk');
  const [kind,answer,other]=hypotheses[id];
  assert.equal(sites.length,3);
  await size(1366,810);await press('m');
  const stop='[data-stop="'+b.system+'"]';
  assert.ok(await q(stop).isVisible());
  for(const world of [b,parent])assert.ok(!(await q('#atlas').innerText()).includes(world.name));
  await shot('departure');await click(stop);
  assert.equal(await q('#galaxyDetail').getAttribute('data-key'),b.system);
  await click('#galaxyObserve');await click('#galaxyObserve');
  assert.equal(await q('#galaxyDetail').getAttribute('data-stage'),'located');
  assert.ok(!(await q('#galactic').innerText()).includes(b.name));
  await click('#galaxyTravel');await size(640,360);
  assert.equal((await state()).plan,'transit');
  await until(s=>s.cruisePhase==='arrived',620,4);
  await step(3);const landing=await shot('arrived');
  assert.equal(landing.system,b.system);assert.equal(landing.pin,parent.id);
  assert.ok(speed(landing)<.01);assert.equal(+landing.tp,0);
  await press('j');await size(1366,810);await press('2');
  await click('[data-satellite="'+id+'"]');
  assert.match(await q('#galaxyWorld').innerText(),new RegExp(parent.name+'附近|'+parent.name+'旁'));
  await shot('galaxy');await click('#galaxyPlanner');
  assert.equal(await q('#destinations [data-id="'+id+'"]').getAttribute('aria-pressed'),'true');
  assert.equal(await q('#landingSite option').count(),4);
  await click('#close');await press('m');await shot('local');
  await click('[data-destination="'+id+'"]');
  await shot('landmarks');
  await click('[data-site-preview="'+sites[0].key+'"]');
  for(const [i,site] of sites.entries()){
    assert.equal(await q('#landingSite').inputValue(),site.name);
    assert.equal(await q('#landStart').isEnabled(),true);
    await click('#landStart');await size(640,360);
    if(i)await until(s=>!s.landed,35);
    else{
      await until(s=>Math.hypot(...b.position.map((n,j)=>n-Number(s['xyz'[j]])))<b.radius+12,320,2);
      await press('h');await shot('approach');await press('h');
    }
    await until(s=>s.landed===id,550,3);await step(5);
    assert.equal(+(await state()).recoveries,0);
    if(!i){await step(12,'f');await step(2);assert.equal(+(await state()).tp,12)}
    await key('e');await until(s=>s.roverPhase==='drive',70,2);await step(3);
    assert.equal((await state()).fieldSite,site.key);
    await press('h');await shot('terrain-'+site.kind);await press('h');
    if(i===1)await press('n');
    await step(23,'f');await step(2);
    if(i!==1)await press('n');
    const measured=await shot('paired-'+site.kind);
    assert.equal(+measured.tp,8+4+(i+1)*(5+12),'landing, scan, regional samples and paired sites');
    assert.equal(measured.fieldSampled,'true');assert.equal(measured.fieldPaired,'true');
    if(i===0){await press('l');await shot('log');await click('#close')}
    await key('y');await until(s=>!s.rover,320,3);await step(3);
    await size(1366,810);
    if(!i){
      await press('k');await click('[data-tab=archive]');await click('#openSatellites');
    }else{
      await press('m');await click('[data-destination="'+id+'"]');await click('#starSatelliteStudy');
    }
    assert.equal(await card.getAttribute('data-body'),id);
    assert.equal(await card.getAttribute('data-ready'),String(i===2));
    if(i<2){
      assert.match(await q('#moonFeedback').innerText(),/缺/);
      await click('#moonVerify');
      assert.equal(await saved(),null);await shot('incomplete-'+i);
      await click('[data-moon-plan="'+sites[i+1].key+'"]');
    }
  }
  const points=+(await state()).tp;
  assert.equal(points,63);
  await shot('evidence');
  await q('#moonTrace').focus();await key('ArrowRight');await step();
  assert.equal(await q('#moonTrace').inputValue(),'61');
  await click('[data-mark-site="'+id+':'+kind+'"]');
  assert.match(await q('#moonFeedback').innerText(),/比.+[高低] [0-9.]+ u，/);
  await click('[data-explain="'+other+'"]');await click('#moonVerify');
  assert.equal(await saved(),null);await shot('alternative');
  await click('[data-explain="'+answer+'"]');await click('#moonVerify');
  assert.equal(await card.getAttribute('data-solved'),'true');
  const proof=await saved();assert.ok(proof);
  assert.equal(+(await state()).tp,points);await shot('inference');
  await page.reload();await step(4);
  await press('k');await click('[data-tab=archive]');await click('#openSatellites');
  await click('[data-moon="'+id+'"]');
  assert.equal(await card.getAttribute('data-solved'),'true');
  assert.equal(await saved(),proof);assert.equal(+(await state()).tp,points);
  await shot('restored');
  // A known companion can be pinned before a second trip. Travel still
  // stops at the same port and never starts descent or grants more TP.
  await click('#moonRoute');
  assert.equal(await q('#galaxyDetail').getAttribute('data-key'),b.system);
  await click('[data-satellite="'+id+'"]');
  await click('#galaxyTravel');await size(640,360);
  await until(s=>s.cruisePhase==='arrived',620,4);await step(3);
  const revisit=await shot('revisit');
  assert.equal(revisit.system,b.system);assert.equal(revisit.pin,id);
  assert.equal(revisit.landed,'');assert.equal(+revisit.recoveries,0);
  assert.ok(speed(revisit)<.01);assert.equal(+revisit.tp,points);
  assert.equal(await saved(),proof);
  await press('j');assert.ok(!(await state()).plan);
}
async function touch({page,step,report,shot,state}){
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const insets={top:9,right:35,bottom:23,left:44};
  await page.setViewportSize({width:640,height:320});
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await step(3);
  const tap=async selector=>{
    const button=page.locator(selector);
    await button.scrollIntoViewIfNeeded();
    const rect=await button.evaluate((el,safe)=>{
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return {x,y,w:r.width,h:r.height,hit:el.contains(document.elementFromPoint(x,y)),
        safe:r.left>=safe.left-.5&&r.top>=safe.top-.5&&r.right<=innerWidth-safe.right+.5&&r.bottom<=innerHeight-safe.bottom+.5};
    },insets);
    report.controls.push(['touch',selector,rect]);
    assert.ok(rect.hit&&rect.safe&&rect.w>=32&&rect.h>=32,selector+' unreachable '+JSON.stringify(rect));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x,y:rect.y,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(2);
  };
  await tap('#pause');await tap('#map');await tap('#starGuide');
  const tick=(await state()).tick;
  assert.equal(await page.locator('[data-stop=gx04]').count(),0);
  for(const moon of satellites.filter(b=>hypotheses[b.id])){
    assert.equal(await page.locator('[data-stop="'+moon.system+'"] strong').innerText(),moon.signal);
  }
  await tap('[data-stop=gx03]');await shot('hint');
  assert.equal(await page.locator('#galaxyDetail').getAttribute('data-key'),'gx03');
  assert.ok(!(await page.locator('#galactic').innerText()).includes('砾舟'));
  await tap('#galaxyObserve');await tap('#galaxyObserve');await shot('located');
  assert.equal(await page.locator('#galaxyDetail').getAttribute('data-stage'),'located');
  assert.equal((await state()).tick,tick);
  assert.ok(!(await state()).plan);
}
await replay('satellites',{
  'touch-offline':touch,
  ...Object.fromEntries(satellites.filter(b=>hypotheses[b.id]).map(b=>[b.id+(b.id==='rime'?'-offline':''),v=>explore(v,b)]))
});
