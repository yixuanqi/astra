import assert from 'node:assert/strict';
import {replay,speed,pos} from './voyage.mjs';
import {previewLandedSites} from './itineraries.mjs';
import {restoreArrivals} from './fixtures.mjs';
import {systems,galaxy} from '../src/catalog.mjs';
import {Vector3} from 'three';
import {remoteFieldSites} from '../src/field-research.mjs';

const system=id=>systems.find(s=>s.id===id);
const pin=id=>'#routeField [data-system="'+id+'"]';
async function viewport(v,width,height){
  await v.page.setViewportSize({width,height});await v.step(3);
}
async function leg(v,id,guided=false){
  const {key,step,hit,shot,down,up,until,state}=v;
  await hit(pin(id));await hit('[data-travel="'+(guided?'guided':'explore')+'"]');
  await shot(id+'-route');
  await hit('#travelStart');await step(2);
  assert.equal((await state()).plan,'transit');
  if(guided)await down('g');
  await step(52);
  const burn=await shot(id+'-transit');
  assert.equal(burn.destination,id);
  assert.ok(speed(burn)>150);
  assert.ok(+burn.cruiseBrake>0);
  await until(s=>s.cruisePhase==='arrived',520,4);
  if(guided)await up('g');
  await step(4);
  const s=await shot(id+'-arrived');
  assert.equal(+s.recoveries,0);
  assert.equal(s.system,id);
  assert.equal(s.pin,system(id).planet);
  assert.ok(speed(s)<.01&&Math.hypot(...pos(s).toArray().map((n,i)=>n-system(id).position[i]))<.06);
  await key('j');await step(2);
}

async function ground(v,id){
  const {page,key,step,until,hit,shot,down,up,state}=v;
  const site=remoteFieldSites.find(t=>t.id===id);
  const start=+(await state()).tp;
  await key('m');await step(3);await shot(id+'-atlas');
  await hit('#starSearch');assert.equal(await page.locator('#starResults button').count(),2);
  await hit('#close');await step(2);
  await key('o');await step(2);
  const button=page.locator('#destinations [data-id="'+id+'"]');
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#landingSite option').count(),4);
  await page.locator('#landingSite').selectOption(site.name);
  await shot(id+'-planner');await hit('#landStart');await down('g');
  await until(s=>s.landed===id,480,3);await up('g');await step(3);
  const landed=await shot(id+'-landed');
  assert.equal(+landed.tp,start+8);assert.equal(+landed.recoveries,0);
  await step(12,'f');await step(2);assert.equal(+(await state()).tp,start+12);
  await previewLandedSites(v,id,remoteFieldSites);
  await key('e');await until(s=>s.roverPhase==='drive',66,2);
  await step(2);const car=await shot(id+'-rover');
  assert.equal(car.fieldSite,site.key);
  await key('n');await step(2);await step(23,'f');await step(2);
  const specimen=await shot(id+'-sample');
  assert.equal(specimen.fieldPaired,'true');assert.equal(+specimen.tp,start+29);
  await step(22,'f');await key('n');await step(2);
  assert.equal(+(await state()).tp,+specimen.tp);
  await down('Shift');await step(42,'w');await up('Shift');await step(4,'x');
  await shot(id+'-drive');await key('h');await step(3);await shot(id+'-view');await key('h');
  await key('y');await until(s=>!s.rover,300,4);await step(4);
  await key('k');await hit('[data-tab="archive"]');
  const text=await page.locator('#labPage').innerText();
  assert.ok(text.includes(site.name)&&text.includes(site.resource),text);
  await shot(id+'-archive');await hit('#labExit');await step(3);
  await key('y');await step(2);
  assert.ok(!await page.locator('#travelStart').isVisible(),'takeoff required');
  await hit('#close');await step(2);await step(8,'Space');await step(3);
  assert.ok(!(await state()).landed);
}

async function assertPinClear(page,mark){
  assert.ok(mark,'the selected target remains visible');
  for(const id of ['stick','boost','reverse','cruise','brake','scan']){
    const pad=await page.locator('#'+id).boundingBox();
    if(pad)assert.ok(mark.x+mark.width<pad.x||mark.x>pad.x+pad.width||
      mark.y+mark.height<pad.y||mark.y>pad.y+pad.height,'navigation label overlaps '+id);
  }
}

await replay('systems',{
  async cockpit(v){
    const {page,key,step,point,state,shot}=v;
    await page.setViewportSize({width:640,height:320});
    const client=await page.context().newCDPSession(page);
    await client.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:9,right:35,bottom:23,left:44}});
    await step(2);await point('belt');await key('v');await step(6);
    assert.equal((await state()).view,'cockpit');
    for(let i=0;i<6;i++){
      await step(1,'ArrowUp');
      await assertPinClear(page,await page.locator('#markers .pinned').boundingBox());
      if(i===2||i===3)await shot(i===2?'lower-edge':'offscreen');
    }
  },
  async 'roundtrip-offline'(v){
    const {key,hit,page,step,state,shot}=v;
    await restoreArrivals(v);
    assert.equal(+(await state()).tp,0);
    await viewport(v,1320,808);
    await key('m');await hit('#deepSky');await hit('[data-sky=cinder]');await step(2);
    await shot('spectra');await hit('#deepTravel');await step(2);
    assert.equal(await page.locator(pin('cinder')).getAttribute('aria-pressed'),'true');
    await leg(v,'cinder',true);
    await viewport(v,960,540);await ground(v,'amber');
    await key('y');await step(3);await leg(v,'frost');
    await ground(v,'prism');
    await key('y');await step(2);await leg(v,'home');
    const end=await state();assert.equal(+end.recoveries,0);assert.equal(+end.tp,58);
    await page.reload();await step(5);assert.equal(+(await state()).tp,58);
    assert.equal((await state()).plan,'');
    await key('y');await step(2);
    for(const id of ['cinder','frost']){
      assert.match(await page.locator(pin(id)).innerText(),/曾抵达/);
      await hit(pin(id));assert.match(await page.locator('#routeSites').innerText(),/已配对/);
    }
    await shot('restored');await hit('#close');await step(2);
    await key('k');await hit('[data-tab=archive]');
    const all=await page.locator('#labPage').innerText();
    for(const s of remoteFieldSites.filter(s=>s.kind===2))assert.ok(all.includes(s.resource));
    await shot('both');
  },
  async checkpoint(v){
    const {page,key,hit,step,shot,until,state}=v;
    await restoreArrivals(v,['frost']);
    await key('y');await step(2);await leg(v,'frost');
    const sites=remoteFieldSites.filter(s=>s.id==='prism');
    for(const [i,site] of sites.entries()){
      await key('o');await step(2);
      await page.locator('#landingSite').selectOption(site.name);
      await hit('#landStart');await step(2);
      if(i)await until(s=>!s.landed,40);
      await until(s=>s.landed==='prism',500,4);
      await step(4);await key('e');await until(s=>s.roverPhase==='drive',68,2);await step(2);
      assert.equal((await state()).fieldSite,site.key);
      await step(24,'f');await key('n');await step(2);
      assert.equal((await state()).fieldPaired,'true');
      await key('l');await step(2);await shot('survey-'+site.kind);
      await hit('#close');await step(2);
      await key('e');await until(s=>!s.rover,62,2);await step(4);
      if(i===1){
        const saved=await state();await page.reload();await step(3);
        assert.ok(!(await state()).landed);
        await key('Escape');await step(2);await hit('#safeReturn');await step(4);
        const back=await shot('checkpoint');
        assert.equal(back.landed,'prism');
        assert.equal(back.tp,saved.tp);assert.equal(back.plan,'');
        assert.ok(pos(back).distanceTo(pos(saved))<1e-7);
        assert.equal(+back.recoveries,1,'explicit user recovery');
      }
    }
    assert.equal(+(await state()).tp,8+3*(5+12));
    await key('k');await hit('[data-tab=archive]');
    const all=await page.locator('#labPage').innerText();
    for(const site of sites)assert.ok(all.includes(site.resource));
    await shot('survey-archive');
  },
  async amber(v){
    const {page,key,hit,step,shot,until,state,visit,face}=v;
    await restoreArrivals(v,['cinder']);
    await key('y');await step(2);await leg(v,'cinder');
    const star=new Vector3(...galaxy.find(b=>b.id==='cinder').position);
    const port=new Vector3(...system('cinder').position);
    const lookout=port.clone().sub(star).normalize().multiplyScalar(36).add(star);
    await visit(lookout,2);await face(star);await step(12,'f');await step(2);
    const scan=await shot('primary');
    assert.equal(+scan.tp,4);assert.equal(+scan.recoveries,0);
    const mark=await page.locator('#markers .pinned').boundingBox();
    const pilot=await page.locator('#pilotLabel').boundingBox();
    assert.ok(mark.y+mark.height<pilot.y||mark.x>pilot.x+pilot.width);
    await assertPinClear(page,mark);
    await visit(port,2);
    for(const site of remoteFieldSites.filter(s=>s.id==='amber')){
      await key('o');await step(2);
      await page.locator('#landingSite').selectOption(site.name);
      await hit('#landStart');await step(2);
      if(site.kind!==2)await until(s=>!s.landed,40);
      await until(s=>s.landed==='amber',500,4);await step(3);
      await key('e');await until(s=>s.roverPhase==='drive',62,2);
      await key('n');await step(23,'f');await step(2);
      const result=await shot('site-'+site.kind);
      assert.equal(result.fieldPaired,'true');
      assert.equal(result.fieldSite,site.key);
      await key('l');await step(2);
      await page.locator('.surveyChart canvas').first().scrollIntoViewIfNeeded();
      await shot('chart-'+site.kind);
      await hit('#close');await step(2);await key('e');
      await until(s=>!s.rover,68,2);await step(4);
    }
    await page.reload();await step(4);
    assert.equal(+(await state()).tp,4+8+3*17);
    await key('k');await hit('[data-tech=B1]');
    await hit('#labAction');await hit('#labAction');
    await page.locator('[data-tech=B1][data-owned=true]').waitFor({timeout:6000});
    await hit('#labAction');await hit('[data-grain="3"]');await hit('[data-light="dark"]');
    await hit('#labRecord');await shot('microscope');
    assert.equal(+(await page.locator('#labBalance').innerText()),67);
    await hit('[data-tab=archive]');await shot('archive');
    const archive=await page.locator('#labPage').innerText();
    for(const site of remoteFieldSites.filter(s=>s.id==='amber'))assert.ok(archive.includes(site.resource));
    assert.ok(archive.includes('微观形态'));
  },
  async interrupt(v){
    const {page,key,hit,step,shot,state}=v;
    await restoreArrivals(v,['frost']);
    await viewport(v,390,844);await key('m');await hit('#starRoutes');await step(3);
    await shot('portrait');
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const tap=async selector=>{
      const q=page.locator(selector);await q.scrollIntoViewIfNeeded();
      const point=await q.evaluate(el=>{
        const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
        if(!el.contains(document.elementFromPoint(x,y)))throw Error('covered '+el.textContent);
        return {x,y,id:1};
      });
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(3);
    };
    await tap(pin('frost'));await tap('[data-travel=explore]');await shot('touch');
    await tap('#travelStart');await step(42);
    const a=await shot('high-speed');assert.ok(speed(a)>150);
    await key('j');await step(1);
    const b=await state();assert.equal(b.plan,'');assert.ok(speed(b)<speed(a)&&speed(b)>140);
    await step(26);assert.ok(speed(await state())<=32.01);
    await step(35,'x');await step(3);assert.ok(speed(await state())<.1);
    await viewport(v,640,320);await key('o');await hit('#routeDoor');await hit(pin('home'));await step(3);
    await shot('landscape');await hit('#travelStart');await step(22);
    assert.equal((await state()).plan,'transit');
    await step(7,'x');assert.equal((await state()).plan,'');
    await page.reload();await step(3);
    const restored=await state();assert.equal(restored.plan,'');
    assert.equal(+restored.tp,0);assert.equal(+restored.recoveries,0);
  }
});
