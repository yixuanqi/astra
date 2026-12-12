import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {center,pos,gap,speed,nose,replay} from './voyage.mjs';

async function blueFirst({page,key,step,state,shot,plan,point,down,up,until,stop,visit}) {
  await step(10,'f');
  assert.equal((await state()).discoveries,'belt');
  const {width,height}=page.viewportSize(),s=await state();
  const d=center('blue').sub(pos(s)),scale=height/2/Math.tan(+s.fov*Math.PI/360);
  await page.mouse.click(width/2-scale*d.x/d.z,height/2+scale*d.y/d.z);
  await step(16);
  assert.ok(nose(await state()).angleTo(d)<.02);
  await step(16,'w');await step(6);
  const coast=await shot('coast');
  assert.ok(speed(coast)>6 && +coast.throttle===0);
  await step(6,'s');assert.ok(speed(await state())<speed(coast));
  await plan('blue','land'); await down('g');
  await until(t=>+t.altitude<1,110);await shot('cloud-before');
  await until(t=>+t.cloud>.4,20);await shot('cloud');
  await until(t=>+t.altitude<.22,12);await up('g');await key('j');
  await step(23,'Space');await stop();
  const clear=await shot('pull-up');
  assert.ok(gap(clear,'blue')>2 && !clear.landed);
  await point('hole');
  const heading=nose(await state());
  await step(23,'d');await stop();
  await down('Shift');
  await until(t=>gap(t,'hole')<33,140);await shot('disk-in');
  await until(t=>center('hole').sub(pos(t)).dot(heading)<0,20);
  const tangent=await shot('disk-crossing');
  assert.ok(gap(tangent,'hole')>0 && gap(tangent,'hole')<23 && speed(tangent)>28);
  await step(12);await up('Shift');await stop();await shot('disk-out');
  await point('rings');
  const here=pos(await state()),dest=center('rings');
  await visit(dest.clone().lerp(here,32/here.distanceTo(dest)),2);
  const end=await shot('rings');
  assert.ok(gap(end,'rings')<26 && !end.plan && +end.recoveries===0);
}
async function iceFirst({key,down,up,state,step,until,plan,point,shot,stop,visit}) {
  await plan('drift','orbit',true);
  await step(65,'g');await step(9);
  const coast=await shot('guidance-released');
  assert.equal(coast.piloting,'false');assert.ok(speed(coast)>15 && +coast.accel===0);
  await down('g');await until(s=>s.stable==='true',325,4);await up('g');await step(3);
  const orbit=await shot('ice-orbit');assert.ok(Math.abs(+orbit.altitude-1)<.05);
  await plan('drift','land');await down('g');await until(s=>s.landed==='drift',115,2);
  await up('g');await shot('ice-landed');
  await plan('drift','orbit');await down('g');await until(s=>s.stable==='true',100,2);
  await up('g');await shot('departure');
  await plan('blue','orbit');await down('g');
  await until(s=>+s.altitude<32,430,3);await up('g');await key('j');await stop();
  const blue=await shot('blue');
  assert.ok(gap(blue,'blue')<34);
  await point('belt');
  const belt=center('belt');
  await visit(belt,2);
  const last=await shot('belt');
  assert.ok(gap(last,'belt')<2 && +last.recoveries===0 && !last.discoveries);
}

async function deep({page,key,hit,step,state,shot,point,visit,stop,down,up,report}) {
  await stop();
  const veil=center('veil'),pulse=center('pulse'),red=center('dawn'),white=center('dusk');
  const axis=white.clone().sub(red).normalize(),side=new Vector3(-axis.z,0,axis.x).normalize();
  const offset=new Vector3(22,0,16);
  const front=veil.clone().add(offset).addScaledVector(veil.clone().normalize(),-69);
  const back=veil.clone().add(offset).addScaledVector(veil.clone().normalize(),67);
  await point('veil');
  await visit(front,2);await shot('veil-in');
  await visit(veil,1);
  const dust=await shot('veil-core');
  assert.ok(+dust.dust>.5 && +dust.signal<.6);
  await visit(back,2);
  assert.ok(+(await shot('veil-out')).signal>.95);
  await point('pulse');
  const flank=pulse.clone().add(new Vector3(4,17,2.4));
  await visit(flank,1.8);
  await point('pulse');
  const levels=report.pulse=[];
  await down('x');
  for(let i=0;i<=50;i++){
    const s=await state();
    if(+s.beam>.5 && !report.scenes.beam)await shot('beam');
    if(+s.pulse<.1 && !report.scenes.flank)await shot('flank');
    levels.push(+s.pulse);await step();
  }
  await up('x');
  assert.ok(Math.max(...levels)-Math.min(...levels)>.4);
  assert.ok(+report.scenes.beam?.beam>.5 && +report.scenes.flank?.beam<.01);
  const mid=red.clone().lerp(white,.5);
  const frontGap=mid.clone().addScaledVector(side,-26);
  const farGap=mid.clone().addScaledVector(side,26);
  const eclipse=red.clone().addScaledVector(axis,-14);
  await point('dawn');await visit(red.clone().addScaledVector(axis,-60),3);
  await visit(eclipse,1);
  await point('dusk');await step(11,'f');
  const hidden=await shot('eclipse');
  assert.equal(hidden.occluded,'dawn');assert.ok(+hidden.eclipse>.6 && !hidden.discoveries.includes('dusk'));
  await visit(eclipse.clone().addScaledVector(side,-24),2);
  await visit(frontGap,1);await point('dusk');
  const visible=await shot('open');
  assert.equal(visible.occluded,'');assert.ok(+visible.eclipse<.1);
  await step(11,'f');assert.ok((await state()).discoveries.includes('dusk'));
  // Aim for the visible bend, 66.5% along the pair at the middle of
  // the cubic. The midpoint between the stellar centres misses the tube.
  const bridge=red.clone().lerp(white,.665).addScaledVector(
    new Vector3(0,1,0).cross(axis).normalize().add(new Vector3(0,1.3,0)),
    .21*red.distanceTo(white)*.75*.42);
  await visit(bridge,.52);
  const stream=await shot('binary-gap');
  assert.ok(+stream.stream>.45,'missed the binary stream');
  await visit(farGap,1);await shot('binary-back');
  await visit(frontGap,1.5);
  const end=await shot('reverse');
  assert.ok(+end.recoveries===0 && JSON.parse(end.crossings).dust.exits>0);
  await point('pulse');
  assert.equal((await state()).sound,'true');
  await key('Escape');await hit('#sound');await hit('#resume');
  assert.equal((await state()).sound,'false');
  await key('h');await step();
  assert.ok(await page.locator('#hud').isHidden());
  await visit(flank,1.8);
  const returning=await shot('return-pulse');
  assert.equal(returning.sound,'false');
  await visit(veil,1.5);
  assert.ok(+(await shot('return-dust')).dust>.8);
  await visit(back,2);
  const outside=await shot('return-clear');
  assert.ok(+outside.signal>.95 && !+outside.recoveries);
  assert.ok(JSON.parse(outside.crossings).dust.exits>=2);
  assert.ok(await page.locator('#hud').isHidden());
}
await replay('roaming',{B01:blueFirst,B02:iceFirst,B03:deep});
