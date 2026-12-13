import assert from 'node:assert/strict';
import {replay} from './voyage.mjs';

async function install(v,code){
  const {page,hit}=v;
  await hit('[data-tech="'+code+'"]');
  const balance=async()=>Number(await page.locator('#labBalance').innerText());
  const before=await balance();
  await hit('#labAction');
  assert.equal(await balance(),before);
  await hit('#labCancel');
  assert.equal(await balance(),before);
  await hit('#labAction');
  await hit('#labAction');
  await page.locator('[data-tech="'+code+'"][data-owned="true"]').waitFor({timeout:5000});
  assert.equal(await balance(),before-12);
}
await replay('research',{
  async bay(v){
    const {key,hit,state,page,step,plan,down,up,until,shot}=v;
    await key('k');
    assert.ok(await page.locator('#labAction').isDisabled());
    await key('Escape');
    await plan('blue','land');await down('g');
    await until(s=>s.landed==='blue',150,4);
    await up('g');await step(4);await key('j');
    await shot('lagoon');
    assert.equal((await state()).discoveries,'');
    await key('e');await until(s=>s.roverPhase==='drive',60,2);
    await key('k');assert.ok(await page.locator('#panel').isHidden());
    await step(22,'f');assert.equal(+(await state()).roverSamples,1);
    await key('e');await until(s=>!s.rover,55,2);await step(10,'f');
    const parked=await state();
    assert.ok(+parked.tp>=25);
    await page.setViewportSize({width:1320,height:808});
    await key('Escape');await hit('#guideLab');await shot('cabin');
    await install(v,'B1');await hit('#labAction');
    await hit('[data-grain="3"]');
    assert.ok(await page.locator('#labRecord').isDisabled());
    await hit('[data-light="dark"]');await hit('#labRecord');await shot('microscope');
    assert.equal(Number(await page.locator('#labBalance').innerText()),+parked.tp+4);
    assert.ok(await page.locator('#labRecord').isDisabled());
    await hit('[data-tab="tree"]');
    for(const tech of ['S1','V1'])await install(v,tech);
    await hit('[data-tab="ledger"]');await shot('ledger');
    assert.equal((await state()).tick,parked.tick);
    await hit('#labExit');await step(2);
    const start=await state();
    assert.equal(+start.tp,+parked.tp-20);
    await key('e');await until(s=>s.roverPhase==='drive',60,2);
    await key('g');await key('i');await step(3);
    const measured=await shot('depart');
    assert.equal(measured.sonar,'active');assert.equal(measured.drifter,'active');
    await down('w');await step(23);await shot('current');
    await until(s=>s.sonar==='done'&&s.drifter==='done',55,2);
    await up('w');await step(4,'x');
    const section=await shot('profile');
    assert.equal(+section.tp,+start.tp+32);
    await key('l');await shot('survey');await key('Escape');
    await key('y');await until(s=>!s.rover,250,4);await step(3);
    await key('k');await hit('[data-tab="archive"]');await shot('archive');
    assert.match(await page.locator('#labPage').innerText(),/回波剖面/);
    assert.ok((await page.locator('.labProfile polyline').getAttribute('points')).split(' ').length>4);
    assert.match(await page.locator('#labPage').innerText(),/局部流向图/);
    await page.reload();await step(3);
    assert.equal((await state()).tp,section.tp);
    await key('k');assert.equal(await page.locator('[data-owned=true]').count(),3);
    await hit('[data-tab="archive"]');assert.equal(await page.locator('.labProfile').count(),1);
  },
  async 'coast-offline'(v){
    const {page,key,step,state,shot,hit}=v;
    await page.evaluate(()=>localStorage.setItem('astra:aurora:1',JSON.stringify(
      ['blue','belt','hole'].map(id=>({id,position:[0,0,0],tick:60})))));
    await page.reload();await step(3);
    await page.setViewportSize({width:390,height:844});
    assert.equal((await state()).tp,'12');
    await key('l');await hit('#bookLab');await install(v,'P1');await shot('mobile');
    await hit('#labExit');await step(2);
    assert.equal((await state()).tp,'0');
    assert.equal((await state()).landed,'');
    await page.reload();await step(3);await key('k');
    assert.equal(await page.locator('[data-tech="P1"]').getAttribute('data-owned'),'true');
    assert.equal(await page.locator('#labBalance').innerText(),'0');
  },
});
