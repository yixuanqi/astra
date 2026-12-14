// Reach raised terrain using only the shipping controls. Also exercise a
// downloaded single-file build, without an origin or a network connection.
import assert from 'node:assert/strict';
import {replay} from './voyage.mjs';

const routes={};
for(const [id,turn,frames] of [['drift',0,45],['blue',6,63],['ochre',8,56]]) {
  routes[id==='blue'?'blue-offline':id]=async({page,plan,step,key,down,up,until,shot})=>{
    await plan(id,'land');
    await down('g');
    await until(s=>s.landed===id,1100,4);
    await up('g');await step(4);
    await key('e');await until(s=>s.roverPhase==='drive',55);
    await step(2);
    const start=await shot('base');
    assert.equal(+start.roverElevation,0);
    assert.equal(start.roverWater,String(id==='blue'));
    if(turn)await step(turn,'d');
    await down('Shift');await step(frames,'w');await up('Shift');
    const raised=await shot('ascent');
    assert.ok(+raised.roverElevation>.1 && +raised.roverGrade>4);
    assert.ok(+raised.roverDistance>1);
    assert.equal(raised.roverWater,'false');
    assert.match(await page.locator('#roverRelief').innerText(),/海拔.*纵坡/);
    await step(6,'x');
    const paused=await shot('parked');
    assert.equal(+paused.roverSpeed,0);
    await step(12);
    const still=await shot('still');
    assert.equal(still.roverElevation,paused.roverElevation);
    if(id==='blue'){
      await step(23,'f');
      assert.equal((await shot('dry')).roverSamples,start.roverSamples);
    }
    await key('l');await step(2);await shot('map');await key('Escape');await step(2);
    await key('y');await until(s=>!s.rover,450,3);
    const home=await shot('boarded');
    assert.equal(home.landed,id);
    assert.equal(home.recoveries,'0');
  };
}
await replay('relief-drive',routes);
