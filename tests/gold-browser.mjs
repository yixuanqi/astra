// W6–W9. Keep the gold-only budget and both return paths under regression.
import assert from 'node:assert/strict';
import {gold,body,show,sites,balance,pick,travel,collect,orbit,start,discover,desk,
  selectMetal,openDesk,touch,equipped,weigh,backlight,runReplay,realtime} from './workshop-pilot.mjs';

const primary=body(body(gold.id).parent);
async function compare(v,off){
  const {q,shot}=v;
  const input=off?await touch(v):null;
  const click=off?input.tap:v.click;
  if(off){
    await input.rotate(640,320);await click('#pause');await click('#map');
    if(await q('#starDestinations').isHidden())await click('#starGuide');
    await click('[data-destination=gold]');
    await q('#starSatelliteStudy').scrollIntoViewIfNeeded();await shot('compact-sites');
    await click('#starSatelliteStudy');await shot('compact-desk');
    await click(selectMetal('shoal'));await click(selectMetal('gold'));
  }else await openDesk(v);
  await desk(v,true,false,0);
  for(const s of sites('gold'))assert.match(await q('[data-landing="'+s.key+'"]').innerText(),/已配对/);
  await click('[data-angle="15"]');await shot('angle-15');
  assert.equal(await q('#goldCompare').isEnabled(),false);
  if(off)await input.rotate(390,844);
  await click('[data-angle="70"]');await shot('angle-70');
  assert.match(await q('.goldBench').textContent(),/散射光/);
  await click('[data-reflect=purity]');await click('#goldCompare');
  assert.match(await q('#goldMessage').innerText(),/纯度/);
  await desk(v,true,false,0);await shot('wrong-reflection');
  if(off)await input.rotate(844,390);
  await click('[data-reflect=texture]');await click('#goldCompare');
  await desk(v,true,true,0);await shot('comparison');
  assert.match(await q('#goldMessage').innerText(),/\+8 TP/);
  await click('[data-angle="15"]');assert.equal(await q('#goldCompare').count(),0);
  await click('#goldWeigh');await desk(v,true,true,0);await shot('wrong-orbit');
  assert.ok((await q('#goldMessage').innerText()).length);
  await click('#labExit');
  if(off)await input.end();
  await balance(v,'optical comparison once',off?21:55);
}
async function study(v){
  const {q,click,shot,press,step}=v;
  await equipped(v,'E1',20,35);await openDesk(v);
  await click('#goldElement');await shot('spectra');
  assert.match(await q('#goldMessage').innerText(),/\+4 TP/);
  await click('#labExit');await balance(v,'gold E1',39);
  await weigh(v,'gold',1,39);await weigh(v,'gold',2,39);
  await openDesk(v);await click('[data-buy=D1]');
  assert.ok(await q('#labAction').isDisabled());
  await shot('one-short');await click('#labExit');await balance(v,'insufficient D1',39);
  await backlight(v,gold);await pick(v,'gx04');await travel(v,'gx04','nearby');
  await press('b');await v.until(s=>s.focus===primary.id,70);
  await step(16,'f');await step(2);await shot('giant-scan');
  await balance(v,'first scan of '+primary.id,43);
  await equipped(v,'D1',40,3);await openDesk(v);await click('#goldDensity');
  await shot('density');assert.match(await q('#goldMessage').innerText(),/\+4 TP/);
  await click('#labExit');await balance(v,'gold D1',7);
}
async function trip(v,off){
  const {q,press,step,page,shot,click}=v;
  await start(v,off,gold);await discover(v,gold,off?1:35);
  for(const [i,s] of sites('gold').entries()){
    await collect(v,s,'gold-'+s.kind,off?13:47,{first:!i,continuity:!i,sectionFirst:i===1});
    if(!i){
      await openDesk(v);await desk(v,false,false,0);await click('[data-angle="15"]');
      assert.match(await q('#goldMessage').innerText(),/三处/);
      await shot('incomplete');await click('#labExit');
    }
  }
  await step(18);await press('Escape');
  const surface=await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('astra:')));
  await press('Escape');
  await compare(v,off);
  if(off){await orbit(v,'gold',12,'basic-liftoff');await backlight(v,gold)}
  else await study(v);
  await show(v);await pick(v,'gx03');await travel(v,'gx03','return','shoal');
  if(!off){
    await weigh(v,'shoal',1,7);await weigh(v,'shoal',2,7);
    await openDesk(v,'shoal');await click('#goldElement');await click('#goldDensity');
    assert.match(await q('#goldDesk').innerText(),/相对密度/);
    await shot('reference');await click('#labExit');await balance(v,'second body, no repeat reward',7);
  }
  await show(v);await pick(v,'gx04');await travel(v,'gx04','revisit','gold');
  await openDesk(v);await desk(v,true,true,off?0:2);
  if(!off){
    for(const [choice,reason] of [['whole',/平均值/],['coating',/断口/]]){
      await click('[data-explain='+choice+']');await click('#goldVerify');
      assert.match(await q('#goldMessage').innerText(),reason);
      await desk(v,true,true,2);await shot('counter-'+choice);
    }
    await click('[data-explain=surface]');await click('#goldVerify');await desk(v,true,true,2,true);
    assert.match(await q('#goldConclusion').innerText(),/不能.*内部/);
  }else{
    assert.equal(await q('#goldVerify').count(),0);
    assert.equal(await q('#goldConclusion').count(),0);
  }
  await shot('return-review');await click('#labExit');await balance(v,'revisit',off?21:7);
  await page.reload();await step(4);await openDesk(v);await desk(v,true,true,off?0:2,!off);
  await shot('restored');await click('#labExit');await balance(v,'restored',off?21:7);
  await realtime(v,surface,off,gold.id);
}

await runReplay(gold,trip);
