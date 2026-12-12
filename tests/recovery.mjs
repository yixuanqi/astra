import assert from 'node:assert/strict';
import {center,pos,gap,nose,speed,replay} from './voyage.mjs';

const routes={};
for(const safe of [true,false]) routes[safe?'B04-flyby':'B04-capture']=async({
  key,point,state,step,shot,down,up,until,stop
})=>{
  await step(10,'f');await key('v');await point('hole');
  const before=await shot('aligned');
  if(safe){await step(23,'d');await stop();}
  await down('Shift');await until(s=>gap(s,'hole')<34,132);
  await shot('close');
  if(safe) {
    await until(s=>center('hole').sub(pos(s)).dot(nose(before))<0,20);
    const nearest=await shot('tangent');
    assert.ok(gap(nearest,'hole')>0 && gap(nearest,'hole')<16);
    await step(20);await up('Shift');
    const exit=await shot('outbound');
    assert.ok(+exit.recoveries===0 && gap(exit,'hole')>50);
  } else {
    await until(s=>+s.recoveries,20);await shot('capture');
    await step(2,'ArrowRight');await up('Shift');
    await step(50);
    const s=await shot('restored');
    assert.equal(s.contact,'capture');assert.equal(s.contactSource,'trail');
    assert.equal(+s.recoveries,1);assert.equal(+s.accel,0);assert.equal(s.view,before.view);
    assert.equal(s.discoveries,'belt');assert.ok(pos(s).length()>150);
    await point('rings');await step(8,'w');
    const taken=await shot('control');
    assert.ok(speed(taken)>2 && +taken.recoveries===1);
    assert.ok(nose(taken).dot(nose(s))<.8);
  }
};
for(const id of ['blue','drift']) routes['B05-'+id]=async({
  page,key,plan,step,state,shot,down,up,until,point
})=>{
  await plan(id,'land');await down('g');await until(s=>s.landed===id,id==='blue'?140:400,4);
  await up('g');await step(8);await key('j');
  const land=await shot('land');
  assert.equal(speed(land),0);assert.equal(land.contact,'land');
  await down('Space');await page.clock.fastForward(50);await up('Space');
  await step(4,'d');await down('d');await page.clock.fastForward(50);await up('d');
  await step(2,'Control');await shot('skim-in');
  await until(s=>s.sliding===id,10);const skim=await shot('skimming');
  assert.equal(skim.contact,'skim');
  assert.ok(+skim.normalSpeed<.5 && +skim.tangentSpeed>1.5);
  await step(7);const coast=await shot('skid');
  assert.ok(pos(coast).distanceTo(pos(skim))>(id==='blue'?.45:.9));
  assert.ok(speed(coast)<speed(skim));
  await step(12,'Space');const upAgain=await shot('lift');
  assert.ok(!upAgain.landed&&!upAgain.sliding&&gap(upAgain,id)>1);
  await key('r');await step(2);assert.ok(pos(await state()).length()<.4);
  await point(id);await down('Shift');await until(s=>+s.recoveries===2,id==='blue'?70:260,3);
  await up('Shift');await step(51);
  const impact=await shot('impact');
  assert.equal(impact.contact,'impact');assert.equal(impact.contactBody,id);
  assert.ok(+impact.recoveries===2 && +impact.accel===0 && !impact.landed);
};
routes['B05-pressure']=async({state,key,hit,step,point,shot,down,up,until,stop,visit})=>{
  await point('rings');
  const target=center('rings');
  await visit(target.clone().addScaledVector(target.clone().normalize(),-12),.45);
  await point('rings',13);await stop();
  await shot('exterior');
  await down('w');await until(s=>gap(s,'rings')<1.65,16);await up('w');await stop();
  await until(s=>+s.pressure>.035,38);
  const low=await shot('clouds');
  assert.ok(+low.recoveries===0 && !low.landed);
  await key('Escape');await hit('#modeManual');await hit('#resume');await step();
  await step(15,'z');await stop();
  const clear=await shot('withdrawal');
  assert.ok(+clear.recoveries===0 && +clear.pressure===0 && gap(clear,'rings')>1.5);
  await point('rings');await down('Shift');await until(s=>+s.recoveries>0,35);await up('Shift');
  await step(51);
  const back=await shot('rescue');
  assert.equal(back.contact,'pressure');assert.equal(back.contactSource,'local');
  assert.ok(!back.landed && +back.recoveries===1 && !+back.accel);
};
for(const id of ['dawn','dusk']) routes['B05-'+id]=async({point,shot,down,up,until,step})=>{
  await point(id);await down('Shift');await step(395);
  await until(s=>gap(s,id)<23,45);
  await shot('hot');
  await until(s=>+s.recoveries,14);await up('Shift');
  await step(51);
  const s=await shot('rescue');
  assert.equal(s.contactBody,id);assert.equal(s.contact,'thermal');
  assert.ok(+s.recoveries===1 && +s.accel===0 && gap(s,id)>2);
};
routes['A-spawn']=async({state,key,point,step,down,up,until,shot})=>{
  await point('blue');await step(10,'f');await point('belt');await step(10,'f');
  assert.equal((await state()).discoveries,'blue,belt');
  await key('r');await step();
  await point('blue',6);
  await down('Shift');await until(s=>+s.recoveries===2,34);
  const s=await shot('spawn');await up('Shift');
  assert.equal(s.contact,'impact');assert.equal(s.contactSource,'spawn');
  assert.equal(s.discoveries,'blue,belt');
  assert.ok(+s.recoveries===2 && +s.throttle===0 && Math.abs(+s.z)<.4);
};
await replay('recovery',routes);
