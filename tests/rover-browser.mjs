// Actual keyboard, pointer and CDP touch input through the stock B1 game.
// Only travel through visible UI. The HUD supplies observations, never commands.
import assert from 'node:assert/strict';
import {replay} from './voyage.mjs';

async function land(v,id){
  const {state,plan,down,up,until,step,shot}=v;
  await plan(id,'land');await down('g');
  await until(s=>s.landed===id,id==='drift'?410:150,4);
  await up('g');await step(4);
  const s=await shot('land');
  assert.equal(s.groundedView,'true');
  assert.equal(s.landed,id);assert.equal(+s.recoveries,0);
  assert.equal(Math.hypot(+s.vx,+s.vy,+s.vz),0);
  assert.equal((await state()).rover,'');
  return s;
}
function parked(s,initial){
  assert.equal(s.landed,initial.landed);
  for(const k of ['x','y','z','recoveries'])assert.equal(s[k],initial[k]);
  assert.equal(+s.throttle,0);assert.equal(+s.accel,0);
}
const routes={
  async ice(v){
    const {key,hit,state,step,until,down,up,shot,page}=v;
    await page.setViewportSize({width:1040,height:853});
    await key('e');await step();assert.equal((await state()).rover,'');
    const home=await land(v,'drift');
    await key('j');await step();
    await shot('parked');
    await hit('#deployRover');await step(5);
    const mid=await shot('rollout');
    assert.equal(mid.roverPhase,'deploy');
    assert.ok(+mid.roverDeployment>.25 && +mid.roverDeployment<.8);
    await step(8);const start=await shot('rover');
    assert.equal(start.roverPhase,'drive');
    await step(5,'Space');parked(await state(),home);
    await key('p');await step(3);
    await hit('#shipToggle');await step(2);await shot('landscape');await hit('#shipToggle');
    await key('p');await step(3);
    assert.equal((await state()).rover,'drift');
    await down('f');await step(12);
    const sample=await shot('probe');
    assert.ok(+sample.roverProgress>.4 && +sample.roverProgress<1);
    await step(10);await up('f');await step(2);
    const first=await state();
    assert.equal(+first.roverSamples,1);
    await step(21,'f');assert.equal(+(await state()).roverSamples,1);
    await down('w');await step(5,'d');await step(19);await up('w');
    await step(4,'x');
    const moving=await shot('track');
    assert.ok(+moving.roverDistance>.22 && +moving.roverRange>.15);
    assert.ok(moving.roverLon!==first.roverLon);
    parked(moving,home);
    await step(22,'f');await step();
    assert.equal(+(await state()).roverSamples,2);
    await hit('#roverLog');await shot('log');
    const chart=page.locator('.surveyChart canvas');
    const colour=()=>chart.evaluate(c=>c.toDataURL());
    const local=await colour();
    await hit('.surveyChart button:last-child');
    assert.notEqual(await colour(),local);
    await shot('map');
    assert.equal(await page.locator('#roverSamples details').count(),2);
    assert.match(await page.locator('#roverSamples').innerText(),/冰温/);
    await key('Escape');await step(2);
    await key('y');await step(4);
    assert.equal((await state()).roverPhase,'return');
    await step(2,'a');assert.equal((await state()).roverPhase,'drive');
    await hit('#roverRecall');await step(14);
    await shot('return');
    await until(s=>!s.rover,200,3);await step(3);
    const docked=await shot('docked');parked(docked,home);
    await step(6,'Space');assert.equal((await state()).landed,'');
    await shot('departure');
    await page.reload();await step(3);
    assert.equal(+(await state()).roverSamples,2);
    assert.equal((await state()).rover,'');
  },
  async 'sea-offline'(v){
    const {key,state,step,until,shot,page,report}=v;
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>navigator.onLine),false);
    const tap=async(id,frames=1)=>{
      const btn=page.locator('#'+id),p=await btn.boundingBox();
      assert.ok(p,id);
      const x=p.x+p.width/2,y=p.y+p.height/2;
      assert.ok(await btn.evaluate((b,[x,y])=>b.contains(document.elementFromPoint(x,y)),[x,y]),id);
      report.controls.push(['touch',id,frames]);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
      if(frames>1)await step(frames);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await step(2);
    };
    const home=await land(v,'blue');
    await tap('deployRover');await until(s=>s.roverPhase==='drive',20);
    await shot('pontoons');
    await step(16);
    await shot('helm');
    await tap('boost',18);
    const sea=await shot('wake');parked(sea,home);
    assert.ok(+sea.roverDistance>.12);
    await tap('brake',7);await tap('roverScan',23);
    const data=await shot('sample');
    assert.equal(+data.roverSamples,1);
    await page.setViewportSize({width:844,height:390});await step();
    const rotated=await shot('landscape');
    assert.ok(+rotated.fov < +data.fov);
    const aspect=await page.locator('#space').evaluate(c=>c.width/c.height);
    assert.ok(Math.abs(aspect-844/390)<.012,'viewport and WebGL buffer must turn together');
    await tap('roverLog');
    assert.match(await page.locator('#roverSamples').innerText(),/盐度/);
    await key('Escape');await step(2);
    await tap('roverDock');parked(await state(),home);
    await key('e');await step(11);
    await v.down('w');await step(4);await key('e');await step(4);await v.up('w');
    parked(await state(),home);
    assert.equal((await state()).rover,'');
    await tap('liftOff',4);assert.equal((await state()).landed,'');
    assert.equal(report.offline,true);
    assert.deepEqual(report.errors,[]);
  },
};
await replay('rover',routes);
