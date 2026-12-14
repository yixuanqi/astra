import assert from 'node:assert/strict';
import {replay} from './voyage.mjs';
import {validPassage} from '../src/dive.mjs';

await replay('dive',{
  async [process.argv.includes('--offline')?'channel-offline':'channel']({page,plan,key,down,up,hit,step,state,until,shot}){
    const q=s=>page.locator(s);
    const tp=async()=>Number(await q('#labBalance').innerText());
    const tech=k=>'[data-tech="'+k+'"]';
    async function install(k,price){
      await hit(tech(k));const before=await tp();
      await hit('#labAction');await q('#labCancel').waitFor();
      assert.equal(await tp(),before);
      await hit('#labAction');await q(tech(k)+'[data-owned=true]').waitFor({timeout:6000});
      assert.equal(await tp(),before-price);
    }
    async function deploy(){
      await key('e');await until(s=>s.roverPhase==='drive',55,2);await step(2);
    }
    async function recall(k){
      await key(k);await until(s=>!s.rover,290,4);await step(2);
    }
    await key('k');assert.equal(await q('.labNode').count(),6);await key('Escape');
    await plan('blue','land');await down('g');
    await until(s=>s.landed==='blue',150,3);await up('g');await step(2);await key('j');
    await deploy();await key('v');await step(2);
    assert.equal((await state()).dive,'off');
    await step(22,'f');await recall('e');await step(10,'f');
    await key('k');await hit(tech('V2'));
    assert.ok(await q('#labAction').isDisabled());
    assert.equal(await q('.labProof .met').count(),1);
    await install('S1',12);await hit('#labExit');await step(2);
    await deploy();await key('g');await down('w');
    await until(s=>s.sonar==='done',72,2);await up('w');await step(4,'x');
    await recall('y');
    await page.setViewportSize({width:1280,height:800});
    await key('k');await hit(tech('V2'));
    assert.equal(await q('.labProof .met').count(),3);
    await shot('research');
    await install('V2',24);const paid=await tp();
    await hit('#labExit');await step(2);await deploy();
    await hit('#diveMode');await step(12);await shot('shallows');
    assert.equal((await state()).diveTarget,'24');
    await page.setViewportSize({width:390,height:844});await step(2);
    await hit('#deeper');await step(2);assert.equal((await state()).diveTarget,'30');
    await shot('portrait');await hit('#shallower');await step(2);
    await page.setViewportSize({width:568,height:320});await step(2);
    await shot('landscape');await hit('#deeper');await step(2);
    await key('[');await step(2);assert.equal((await state()).diveTarget,'24');
    // Advancing page.clock does not flush native resize notifications.
    // Both resize handlers intentionally release all held inputs. Finish
    // the rotation before pressing W, keeping the same simulation steps.
    const resized=await page.evaluateHandle(()=>{
      const seen={layout:false,visual:!window.visualViewport};
      window.addEventListener('resize',()=>{seen.layout=true},{once:true});
      window.visualViewport?.addEventListener('resize',()=>{seen.visual=true},{once:true});
      return seen;
    });
    await page.setViewportSize({width:1100,height:660});await step(2);
    await page.waitForFunction(s=>s.layout&&s.visual&&innerWidth===1100&&innerHeight===660,
      resized,{timeout:6000});
    await resized.dispose();
    await down('w');await step(53);await shot('shelf');
    await until(s=>s.passage==='1',60,1);await shot('entrance');
    await until(s=>s.passage==='2',45,1);const arch=await shot('arch');
    assert.equal(arch.surfaceId,'blue');
    assert.equal(arch.surfaceArch,'1');
    assert.ok(+arch.surfaceDepth>8 && +arch.surfaceEcho>.4);
    assert.equal(arch.mechGround,'sub');
    await until(s=>s.passage==='3',45,1);await up('w');await step(5,'x');
    const exit=await shot('far-side');
    assert.equal(+exit.tp,paid+24);
    await key('Escape');await step(3);assert.equal((await state()).roverTick,exit.roverTick);
    await key('Escape');await step(2);
    const record=await page.evaluate(()=>JSON.parse(localStorage.getItem('astra:research:1:V2:blue')));
    assert.ok(validPassage(record));
    await key('l');await hit('.surveyChart button:nth-child(2)');await shot('channel-map');
    assert.match(await q('.surveyChart p').innerText(),/浅海通道/);
    // Check the actual projected track, including the two fixes and the
    // central passage. A correct legend alone can mask an off-screen route.
    assert.deepEqual(await q('.surveyChart canvas').evaluate(canvas=>{
      const pixels=canvas.getContext('2d').getImageData(0,0,800,400).data;
      const bands=[false,false,false];
      for(let i=0;i<pixels.length;i+=4)if(pixels[i]===157&&pixels[i+1]===251&&pixels[i+2]===216)
        bands[Math.floor(i/4/800*3/400)]=true;
      return bands;
    }),[true,true,true]);
    await key('Escape');await key(']');await step(2);
    assert.equal((await state()).diveTarget,'30');
    await recall('y');
    await key('k');await hit('[data-tab="archive"]');await shot('archive');
    assert.match(await q('#labPage').innerText(),/浅海通道图/);
    await hit('#labExit');await step(2);await deploy();
    await key('v');await step(14);await key('j');
    await until(s=>s.dive==='off',45,2);await step(2);
    assert.equal((await state()).roverPhase,'drive');
    await key('v');await step(10);await recall('e');
    assert.equal(+(await state()).tp,paid+24);
    await page.reload();await step(3);await key('k');
    assert.equal(await q(tech('V2')).getAttribute('data-owned'),'true');
    assert.equal(await tp(),paid+24);
    await hit('[data-tab="archive"]');
    assert.match(await q('#labPage').innerText(),/浅海通道图/);
  }
});
