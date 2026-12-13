import assert from 'node:assert/strict';
import {replay,pos} from './voyage.mjs';
import {timingMeasurement} from '../src/timing.mjs';

await replay('timing',{
  async flight({page,state,key,step,hit,shot}){
    const q=s=>page.locator(s);
    const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('astra:research:1:P2:pulse')));
    async function install(tech,cost){
      const selector='[data-tech="'+tech+'"]';
      await hit(selector);
      const before=Number(await q('#labBalance').innerText());
      await hit('#labAction');await q('#labCancel').waitFor();
      await hit('#labAction');await q(selector+'[data-owned=true]').waitFor({timeout:5000});
      assert.equal(Number(await q('#labBalance').innerText()),before-cost);
    }
    // Carry just five scans across from the old journal. Neither this signal
    // source nor its nebula has been identified, and no surface was visited.
    await page.evaluate(()=>localStorage.setItem('astra:aurora:1',JSON.stringify(
      ['blue','belt','hole','rings','drift'].map((id,i)=>({id,position:[0,0,0],tick:120*i})))));
    await page.reload();await step(3);
    if(await q('#quietFlight').isVisible())await hit('#quietFlight');
    assert.equal((await state()).tp,'20');
    await key('k');await install('P1',12);
    await hit('[data-tech="P2"]');
    assert.ok(await q('#labAction').isDisabled());
    await hit('#labExit');await step(2);
    await key('i');await step(2);
    assert.ok(await q('button[data-device="P2"]').isHidden());
    await hit('#flExtract');await step(45);
    await step(310,'Shift');await step(50,'x');await step(110);
    assert.equal((await state()).listening,'false','muted flight leaves the music director alone');
    for(let i=0;i<6;i++)await hit('#flMore');
    await step(2);await hit('#flExtract');await step(2);
    assert.equal((await state()).tp,'24');
    await key('k');await install('P2',24);await hit('#labExit');await step(2);
    if(await q('#flightLabPanel').isHidden()){await key('i');await step(2)}
    await hit('button[data-device="P2"]');await step(2);
    assert.equal((await state()).tp,'0');
    assert.doesNotMatch(await q('#flightLabPanel').innerText(),/弦音|绯纱/);
    // Listen to both peaks with the instrument open. A fresh deep-space
    // phrase must not restart during the 4.8 second gap.
    if((await state()).sound!=='true')await key('u');
    await step(2);
    await hit('#flTimeRecord');await step(12,'x');
    assert.equal((await state()).listening,'true');
    await step(30,'x');
    assert.equal((await state()).listening,'true');
    assert.notEqual((await state()).musicCue,'space');
    await step(59,'x');
    assert.equal((await state()).listening,'false');
    const a=await shot('station-a');
    assert.match(await q('#flTitle').innerText(),/A 到达/);
    assert.ok(await q('#flTimeRecord').isDisabled());
    await step(27,'w');
    assert.ok(await q('#flTimeRecord').isDisabled(),'cannot acquire a station at speed');
    await step(16,'x');
    const b=await shot('station-b');
    assert.ok(pos(a).distanceTo(pos(b))>=12);
    assert.ok(await q('#flTimeRecord').isEnabled());
    await hit('#flTimeRecord');await step(101,'x');
    await page.setViewportSize({width:320,height:640});await step(3);
    await shot('adjust-narrow');
    await hit('#flCalibrate');await step(2);
    assert.equal(await saved(),null,'an offset clock must not earn evidence');
    assert.equal((await state()).tp,'0');
    // Use the displayed error, without reading any simulator-internal state.
    for(let i=0;i<7;i++){
      const hint=await q('#flTip').innerText();
      if(hint.includes('已对齐'))break;
      assert.match(hint,/船钟[快慢]/);
      await hit(hint.includes('快')?'#flEarlier':'#flLater');await step(2);
    }
    assert.match(await q('#flTip').innerText(),/已对齐/);
    await hit('#flCalibrate');await step(3);
    const locked=await shot('clock-narrow');
    assert.equal(locked.tp,'24');
    assert.equal(locked.landed,'');
    assert.match(await q('#flTitle').innerText(),/船钟/);
    const evidence=timingMeasurement(await saved());
    assert.ok(evidence.distance>=12&&Math.abs(evidence.delay)>=.04-1e-7);
    const difference=await q('#flTip').innerText();
    assert.match(difference,/实时差/);
    await step(14,'w');await step(12,'x');
    assert.notEqual(await q('#flTip').innerText(),difference);
    await hit('#labFold');await step(2);
    assert.match(await q('#flStatus').innerText(),/船钟/);
    await page.setViewportSize({width:960,height:540});
    await page.reload();await step(3);
    assert.equal((await state()).tp,'24');
    await key('k');await hit('#labTabs [data-tab="archive"]');
    const archive=await q('#labPage').innerText();
    assert.match(archive,/时差基线/);assert.doesNotMatch(archive,/弦音脉冲星/);
    await shot('timing-archive');
    await hit('#labTabs [data-tab="tree"]');
    await install('N1',12);await install('M1',12);
    await hit('#labExit');await step(3);
    await page.setViewportSize({width:320,height:640});await step(3);
    await hit('#flightLabKey');await step(2);await hit('button[data-device="P2"]');await step(2);
    await shot('restored');
    assert.equal(await q('#flightLabTabs [data-device]:visible').count(),4);
    assert.match(await q('#flTitle').innerText(),/船钟/);
    assert.match(await q('#flTip').innerText(),/基线/);
    assert.ok(await q('#flTimeRecord').isHidden());
    assert.equal((await state()).tp,'0');
    assert.deepEqual(timingMeasurement(await saved()),evidence);
  },
});
