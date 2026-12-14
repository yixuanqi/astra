import assert from 'node:assert/strict';
import {replay,speed} from './voyage.mjs';
import {bodies} from '../src/catalog.mjs';
import {cruiseStops,periods} from '../src/deep-space.mjs';

const tech=k=>'[data-tech="'+k+'"]';
const band=k=>'[data-band="'+k+'"]';
const sky=k=>'[data-sky="'+k+'"]';
const stop=id=>'[data-stop="'+id+'"]';
async function buy(v,k,price){
  const {page,hit}=v,q=s=>page.locator(s),balance=async()=>Number(await q('#labBalance').innerText());
  const before=await balance();
  await hit(tech(k));
  assert.ok(await q('#labAction').isEnabled(),k+' unavailable with '+before+' TP');
  await hit('#labAction');await hit('#labCancel');
  assert.equal(await balance(),before);
  await hit('#labAction');await hit('#labAction');
  await q(tech(k)+'[data-owned=true]').waitFor({timeout:8000});
  assert.equal(await balance(),before-price);
}
async function desk({key,hit,step}){
  await key('m');await step(2);await hit('#deepSky');await step(2);
}
async function leave({key,step}){
  await key('Escape');await step(3);
}
const view=async(v,width,height)=>{
  await v.page.setViewportSize({width,height});await v.step(3);
};
async function observe(v,id,channel){
  await v.hit(sky(id));await v.hit(band(channel));await v.hit('#deepObserve');
}
async function cruise(v,id,n,scene,smart=false){
  const {key,step,down,up,hit,until,shot,state,page}=v;
  await key('o');await step(2);
  const q=page.locator('#cruiseTarget');
  assert.equal(await q.inputValue(),id);
  if(smart)await hit('#modes [data-mode=explore]');
  await shot(scene+'-plan');
  await hit('#cruiseStart');await step(2);
  assert.equal((await state()).plan,'cruise');
  if(!smart)await down('g');
  await step(31);
  const burn=await shot(scene+'-burn');
  assert.ok(Number(burn.cruiseBrake)>0);
  assert.equal(burn.destination,id);
  const end=await until(s=>s.cruisePhase==='arrived',n,5);
  if(!smart)await up('g');
  await step(3);
  const final=await shot(scene+'-arrival');
  assert.ok(Number(end.cruiseRemaining)<.05);
  assert.equal(+end.recoveries,0);
  assert.ok(speed(final)<.01);
  const p=cruiseStops.find(t=>t.id===id).position;
  assert.ok(Math.hypot(...[+final.x,+final.y,+final.z].map((x,i)=>x-p[i]))<.06);
  await key('j');await step(3);
  return final;
}

await replay('deep-space',{
  // Use an old pilot's legitimate discoveries, without loading any
  // new-tech purchases, observation slots, TP or flight coordinates.
  async 'expedition-offline'(v){
    const {page,key,step,state,hit,shot}=v,q=s=>page.locator(s);
    await page.evaluate(ids=>{
      const prefix='astra:discovery:1:';
      const add=(key,type,id,extra={})=>localStorage.setItem(prefix+key,JSON.stringify({
        type,id,tick:88,position:[0,0,0],...extra
      }));
      for(const id of ids)add('scan:'+id,'scan',id);
      for(const id of ['blue','drift','ochre'])add('land:'+id,'land',id);
      for(const [id,kind] of [['rings','ring'],['blue','cloud'],['drift','aurora'],['pulse','beam'],['belt','belt'],['veil','dust']])
        add('observe:'+id+':'+kind,'observe',id,{kind});
    },bodies.map(b=>b.id));
    await page.reload();await step(3);
    assert.equal(+(await state()).tp,112);
    await view(v,1320,808);
    await desk(v);await shot('optical');
    assert.ok(await q(band('ir')).isDisabled());
    assert.ok(!await q(stop('signal')).count());
    await hit('#deepBack');await leave(v);
    await key('k');await buy(v,'N1',12);await buy(v,'N2',24);await buy(v,'S1',12);
    await hit('#deepTree');await shot('research');
    await buy(v,'N3',40);await buy(v,'S3',16);
    await hit('#labAction');await step(3);
    await observe(v,'signal','ir');await shot('infrared');
    await observe(v,'signal','radio');await shot('radio');
    assert.match(await q('#deepStatus').innerText(),/20 TP/);
    await hit('#deepObserve');assert.doesNotMatch(await q('#deepStatus').innerText(),/20 TP/);
    const maps=new Set();
    for(const id of ['blue','drift','veil']){
      await hit(sky(id));
      for(const k of ['visible','ir','radio']){
        await hit(band(k));await step(1);
        assert.ok(await q('#deepImage').isVisible());
        maps.add(await q('#deepImage').evaluate(el=>el.toDataURL()));
        if(k==='ir')await shot(id+'-map');
      }
    }
    assert.equal(maps.size,9,'each object and band should have a distinct image');
    for(const id of ['blue','drift']){
      await observe(v,id,'radio');
      assert.ok((await q('#deepPeriod').innerText()).includes(String(periods[id])));
    }
    await leave(v);await key('k');await hit('#deepTree');await buy(v,'P3',20);
    await hit('#labExit');await step(3);await desk(v);
    await hit(sky('signal'));await hit(band('radio'));await hit('#deepLocate');
    await hit('#deepLocate');assert.match(await q('#deepStatus').innerText(),/基线不足/);
    await hit(stop('stationB'));await shot('first-station');await leave(v);
    await view(v,960,540);
    assert.equal((await state()).pin,'stationB');
    await key('o');await hit('#cruiseStart');await step(17,'g');await step(2);
    assert.equal((await state()).piloting,'false');
    await step(4,'x');assert.equal((await state()).plan,'');
    assert.equal(+(await state()).tp,8);
    await page.reload();await step(4);
    await desk(v);await hit(stop('stationB'));await leave(v);
    const first=await cruise(v,'stationB',165,'outbound');
    assert.equal(+first.tp,48);
    await view(v,1320,808);await desk(v);
    await hit(sky('signal'));await hit(band('radio'));await hit('#deepLocate');
    assert.match(await q('#deepStatus').innerText(),/24 TP/);
    await hit(stop('signal'));await hit(sky('signal'));await shot('fix');
    await leave(v);assert.equal(+(await state()).tp,72);
    await key('k');await hit('[data-tab=archive]');await shot('case');
    await hit('[data-hypothesis=ice]');await hit('#verifyHypothesis');
    assert.equal(await q('#deepCase').getAttribute('data-solved'),'false');
    await hit('[data-hypothesis=remote]');await hit('#verifyHypothesis');await shot('solved');
    assert.equal(await q('#deepCase').getAttribute('data-solved'),'true');
    assert.equal(await q('#deepCase [data-open-sky]').count(),1);
    await hit('#labExit');await step(2);
    await view(v,960,540);
    const far=await cruise(v,'signal',1100,'remote',true);
    assert.equal(+far.tp,72,'repeated long leg must not pay twice');
    await desk(v);await observe(v,'signal','radio');
    assert.match(await q('#deepStatus').innerText(),/近场/);
    await shot('near');await leave(v);
    await page.reload();await step(4);
    const back=await state();
    assert.equal(back.tp,'72');
    for(const key of ['deepFix','deepSolved','deepVisit'])assert.equal(back[key],'true');
    await key('k');await hit('[data-tab=archive]');await shot('restored');
    assert.match(await q('#deepCase').innerText(),/近场射电记录/);
    assert.match(await q('#labPage').innerText(),/长程航迹/);
  },
  // Start empty. No storage fixture, cruise device or simulated purchases.
  async manual(v){
    const {page,plan,key,step,until,down,up,state,hit,shot}=v,q=s=>page.locator(s);
    assert.equal(+(await state()).tp,0);
    await plan('blue','land');await down('g');await until(s=>s.landed==='blue',450,3);await up('g');
    await step(3);await step(11,'f');await step(2);
    await key('o');await q('#landingSite').selectOption('月牙环礁');await hit('#landStart');
    await down('g');await until(s=>!s.landed,20);await until(s=>s.landed==='blue',300,3);await up('g');await step(3);
    await key('e');await until(s=>s.roverPhase==='drive',60);await step(3);
    await key('n');await step(23,'f');await step(2);await key('e');await until(s=>!s.rover,60);
    await step(3);await key('k');await buy(v,'S1',12);await hit('#deepTree');await buy(v,'S3',16);
    await hit('#labExit');await step(2);await page.reload();await step(3);
    await view(v,390,844);await desk(v);await shot('portrait');
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const tap=async selector=>{
      const button=q(selector);await button.scrollIntoViewIfNeeded();
      const point=await button.evaluate(el=>{
        const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
        if(!el.contains(document.elementFromPoint(x,y)))throw Error('touch target covered '+el.textContent);
        return {x,y,id:1};
      });
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(2);
    };
    await tap(band('ir'));await tap('#deepObserve');
    await tap(band('radio'));await tap('#deepObserve');await shot('touch');
    await leave(v);await key('k');await hit('#deepTree');await buy(v,'P3',20);await shot('portrait-lab');
    assert.match(await q(tech('N1')).innerText(),/N1 → N2/);
    await hit('#labExit');await step(3);await desk(v);
    await hit(band('radio'));await hit('#deepLocate');await hit(stop('stationB'));
    await view(v,640,320);await shot('landscape');await leave(v);
    await view(v,960,540);await key('b');await step(12);await step(42,'Shift');await step(32,'x');
    await desk(v);await hit(band('radio'));await hit('#deepLocate');
    assert.match(await q('#deepStatus').innerText(),/24 TP/);
    await shot('manual-fix');await leave(v);
    assert.equal((await state()).deepFix,'true');
    await key('o');assert.equal(await q('#cruiseStart').isVisible(),false);
    await page.reload();await step(4);
    const restored=await shot('manual-return');
    assert.equal(restored.deepFix,'true');
    assert.equal(+restored.tp,28);
    await key('k');await hit('[data-tab=archive]');
    const records=await q('#labPage').innerText();
    for(const label of ['月牙环礁','信号源方位','波段差异图'])assert.ok(records.includes(label),label);
    assert.equal(await q('#deepCase [data-open-sky]').count(),1);
    await shot('manual-archive');
    await hit('#deepCase [data-open-sky]');await step(2);
    assert.ok(await q('#deepObserve').isVisible());
    await shot('archive-to-sky');
  },
});
