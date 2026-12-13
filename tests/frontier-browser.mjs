import assert from 'node:assert/strict';
import {replay} from './voyage.mjs';
import {markStar} from './itineraries.mjs';
import {flybyMeasurement} from '../src/flyby.mjs';

async function install(page,hit,k){
  const sel='[data-tech="'+k+'"]';
  await hit(sel);await hit('#labAction');
  await page.locator('#labCancel').waitFor();
  await hit('#labAction');
  await page.locator(sel+'[data-owned=true]').waitFor({timeout:6000});
}

await replay('frontier',{
  async ochre({page,key,down,up,plan,state,step,shot,hit,until}){
    const q=s=>page.locator(s);
    await key('m');await step(2);
    await hit('#starNodes [data-body="ochre"]');
    assert.equal(await q('#starName').innerText(),'ASTR-010');
    assert.doesNotMatch(await q('#starCard').innerText(),/赭岩星|峡谷|岩质/);
    await hit('#starMark');await step(1);
    await plan('ochre','land');await down('g');
    await step(380);await up('g');
    async function readDisk(){
      await key('m');await hit('#starNodes [data-body="ochre"]');await hit('#starDetails');
      assert.doesNotMatch(await q('#starCard').innerText(),/赭岩星|峡谷|岩质/);
      return q('#starFacts').innerText();
    }
    assert.match(await readDisk(),/视直径/);await hit('#measureDisk');
    await key('Escape');await step(200,'g');
    assert.match(await readDisk(),/是上次的 1\.[3-9]\d 倍/);
    await shot('optics');await key('Escape');await down('g');
    await step(320);await shot('approach');
    await step(38);await shot('ridge');
    await until(s=>s.landed==='ochre',65,2);await up('g');await key('j');await step(2);
    const arrival=await shot('land');
    assert.equal(arrival.recoveries,'0');
    assert.equal(arrival.mechCue,'rockLand');assert.equal(arrival.tp,'8');
    await step(10,'f');
    assert.equal((await state()).tp,'12');
    await key('k');await install(page,hit,'S1');await hit('#labExit');await step(2);
    await key('e');await until(s=>s.roverPhase==='drive',55);await step(2);
    await shot('wheels');await key('g');
    await step(26,'w');await shot('gorge');
    await step(48,'w');await step(4,'x');await shot('quartz');
    await step(23,'f');const sample=await shot('sample');
    assert.equal(sample.roverSite,'矿脉露头');assert.equal(sample.mechCue,'rockSample');
    assert.equal(sample.sonar,'done');assert.equal(sample.tp,'21');
    await key('l');await step(1);await shot('chart');await key('Escape');await step(1);
    await key('y');await until(s=>!s.rover,300,3);await step(2);
    await key('k');await hit('[data-tab="archive"]');await shot('archive');
    assert.match(await q('#labPage').innerText(),/岩层/);
    await hit('#labExit');await step(2);await step(28,'Space');
    assert.equal((await state()).landed,'');
    await page.reload();await step(3);
    assert.equal((await state()).tp,'21');
    assert.equal((await state()).discoveries,'ochre');
    await shot('restored');
  },
  async 'flyby-offline'({page,key,step,hit,shot,state,down,up}){
    // Carry over five legacy scans only. The instrument, evidence and both flight
    // plans are acquired from the live UI, never injected in the simulation.
    const q=s=>page.locator(s);
    await page.evaluate(()=>localStorage.setItem('astra:aurora:1',JSON.stringify(
      ['blue','belt','hole','rings','drift'].map((id,i)=>({id,tick:i*120,position:[0,0,0]})))));
    await page.reload();await step(3);
    if(await q('#quietFlight').isVisible())await hit('#quietFlight');
    assert.equal((await state()).tp,'20');
    await key('k');await install(page,hit,'N1');await hit('#labExit');await step(3);
    await key('i');await step(2);await hit('#flMark');await step(21,'w');await step(15,'x');
    await hit('#flAim');await step(42);await step(25,'w');
    assert.equal((await state()).tp,'24');await step(20,'x');
    await key('k');await install(page,hit,'N2');await shot('research');
    await hit('#labExit');await step(1);
    async function arm(choice){
      await key('r');await step(2);
      if((await state()).pin!=='ochre'){await key('m');await markStar(page,'ochre',hit);await step(1);}
      await key('o');await hit('#destinations [data-id="rings"]');await hit('#flybyToggle');
      await q('[data-arc="B"]').waitFor({state:'visible',timeout:8000});
      assert.equal(await q('[data-arc]').count(),2);
      await hit('[data-arc="'+choice+'"]');
      assert.doesNotMatch(await q('#flybyPanel').innerText(),/赭岩星/);
      await shot('plan-'+choice);await hit('#flybyStart');await step(1);
      assert.equal((await state()).pin,'ochre');
    }
    await page.setViewportSize({width:320,height:640});await step(2);
    await arm('B');
    assert.ok(await q('#flightLabPanel').isHidden());
    const touch=await page.context().newCDPSession(page);
    const p=await q('#burn').boundingBox();
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x+p.width/2,y:p.y+p.height/2}]});
    await step(5);assert.equal((await state()).piloting,'true');await shot('touch');
    await touch.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await step(2);assert.equal((await state()).piloting,'false');
    assert.match(await q('#prediction').innerText(),/重算/);
    await down('g');await step(3);assert.equal((await state()).piloting,'true');
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await step(2);await up('g');
    assert.equal((await state()).piloting,'false');
    await step(3,'x');
    assert.equal((await state()).plan,'');assert.equal((await state()).tp,'0');
    assert.equal((await state()).flybyFailure,'brake');
    await key('i');await step(1);
    assert.match(await q('#flTip').innerText(),/制动/);
    await shot('brake');await key('i');
    await page.setViewportSize({width:920,height:600});await step(2);
    await arm('A');await down('g');await step(362);const begin=await shot('coast');await up('g');
    assert.equal(begin.flyby,'coast');assert.equal(begin.piloting,'false');
    await step(128);await shot('peri');await step(140);
    const end=await shot('departure');
    assert.equal(end.flyby,'done');assert.ok(+end.deflection>35);
    const first=await page.evaluate(()=>JSON.parse(localStorage.getItem('astra:research:1:N2:rings')));
    assert.ok(flybyMeasurement(first));assert.ok(Number.isFinite(first.exitError)&&first.exitError<1);assert.ok(+end.tp>=24);
    await key('j');await key('i');await step(2);
    assert.ok(await q('#flFlyby').isVisible());
    assert.match(await q('#flTip').innerText(),/出口误差/);await shot('instrument');
    await key('i');await key('m');await hit('#starNodes button[data-body="rings"]');
    await hit('#starFocus');await step(1);await shot('history');
    await hit('#markIngress');await key('Escape');await step(2);
    await page.reload();await step(4);
    assert.equal((await state()).tp,end.tp);
    await key('k');await hit('[data-tab="archive"]');
    assert.match(await q('#labPage').innerText(),/偏转曲线/);
    await shot('restored');
  },
});
