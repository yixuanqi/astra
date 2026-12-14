import assert from 'node:assert/strict';
import {replay,body} from './voyage.mjs';
import {terrainSites,reliefHeight} from '../src/relief.mjs';
import {groundDistance} from '../src/field-guide.mjs';

const routes={};
for(const id of ['blue','drift','ochre']){
  const site=terrainSites.find(t=>t.id===id && t.kind===3);
  routes[id==='blue'?'blue-offline':id]=async({page,plan,key,hit,down,up,step,shot,until,state})=>{
    const pick=page.locator('#landingSite');
    await plan(id,'land');
    await down('g');await until(s=>s.landed===id,1100,4);await up('g');await step(4);
    const arrival=await shot('arrival');
    await key('o');await step();
    assert.ok(await pick.isVisible());
    assert.equal(await pick.locator('option').count(),4);
    await pick.selectOption(site.name);
    await shot('picker');
    await hit('#landStart');await step(2);
    await down('g');
    await until(s=>!s.landed,20);
    await step(17);await shot('along');
    await until(s=>s.landed===id,300,3);
    await up('g');await step(3);
    const landed=await shot('touchdown');
    assert.equal(+landed.recoveries,0);
    assert.equal(landed.contact,'land');
    const b=body(id);
    const relative=[+landed.x,+landed.y,+landed.z].map((v,i)=>v-b.position[i]);
    const r=Math.hypot(...relative);
    assert.ok(groundDistance(id,relative.map(x=>x/r),site.normal)<.002);
    assert.ok(Math.abs(r-b.radius-.04-reliefHeight(id,site.normal))<.002);
    await key('e');await until(s=>s.roverPhase==='drive',52);await step(3);
    const first=await shot('wheels');
    assert.equal(first.rover,id);
    if(id==='blue')await hit('#readTerrain');
    else await key('n');
    await step(3);
    const measured=await shot('measured');
    assert.equal(+measured.sections,1);
    assert.equal(measured.roverSamples,first.roverSamples);
    assert.equal(measured.tp,first.tp);
    await step(7,'d');await step(3);
    await key('n');await step(3);
    assert.equal(+(await state()).sections,2);
    await key('l');await step(2);
    const select=page.locator('#sectionList');
    assert.equal(await select.locator('option').count(),2);
    const chart=page.locator('.geoCard canvas');
    const image=()=>chart.evaluate(el=>el.toDataURL());
    const cross=await image();
    await select.selectOption('1');
    assert.notEqual(await image(),cross,'turning in place must change the measured line');
    await chart.scrollIntoViewIfNeeded();await shot('profile');
    await hit('.surveyChart button:last-child');
    const markers=page.locator('.landmarkRow button');
    assert.equal(await markers.count(),3);
    await markers.first().click();
    await page.locator('.surveyChart canvas').scrollIntoViewIfNeeded();
    await shot('global');
    await key('Escape');await step(2);
    const nav=await shot('aim');
    assert.equal(nav.landmark,terrainSites.find(t=>t.id===id).name);
    if(id==='blue'){
      for(const [w,h] of [[390,844],[640,320]]){
        await page.setViewportSize({width:w,height:h});await step(2);
        await shot('view-'+w);
        assert.ok(await page.locator('#readTerrain').isVisible());
      }
      await page.setViewportSize({width:960,height:540});await step(2);
    }
    await step(13,'w');await step(6,'x');await shot('drive');
    await key('y');await until(s=>!s.rover,300,3);
    const home=await shot('home');
    assert.equal(home.recoveries,arrival.recoveries);
    await page.reload();await step(4);
    await key('l');await step(2);
    assert.equal(await select.locator('option').count(),2);
    await chart.scrollIntoViewIfNeeded();await shot('reloaded');
  };
}
await replay('landmarks',routes);
