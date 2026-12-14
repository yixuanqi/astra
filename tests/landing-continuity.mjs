// Pilot the real client. The clock is controlled but positions, headings,
// rescues and the rendered view are read only from public HUD metrics.
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {center,gap,pos,replay,speed} from './voyage.mjs';

const frameMs=25; // three physics steps at 120 Hz
const view=s=>new Quaternion().fromArray(s.attitude.split(',').map(Number));
const eye=s=>new Vector3().fromArray(s.eye.split(',').map(Number));
const delta=s=>eye(s).sub(pos(s));

async function frames({report,page,state}){
  report.clock='100 ms approach, 25 ms handoff, 120 Hz physics';
  const history=report.frames=[];
  let before=await state();
  assert.ok(before.eye,'camera metrics required');
  return async()=>{
    await page.clock.fastForward(frameMs);
    const s=await state();
    assert.equal(+s.tick-+before.tick,3,'missing frame at '+s.tick);
    const row={
      tick:+s.tick,position:pos(s).toArray(),eye:eye(s).toArray(),
      speed:speed(s),fov:+s.fov,weight:+s.groundWeight,
      distance:pos(s).distanceTo(pos(before)),eyeStep:eye(s).distanceTo(eye(before)),
      offsetStep:delta(s).distanceTo(delta(before)),fovStep:Math.abs(+s.fov-+before.fov),
      turn:view(s).angleTo(view(before))*180/Math.PI,
      opacity:await page.locator('#space').evaluate(canvas=>+getComputedStyle(canvas).opacity),
      contact:s.contact,stage:s.reentry
    };
    history.push(row);
    before=s;
    for(const n of [...row.position,...row.eye,row.weight,row.turn,row.fov,row.opacity])assert.ok(Number.isFinite(n));
    return {s,row};
  };
}

// Track the offset, independent of how far the ship itself flew. This
// detects the old camera translation even if the attitude is continuous.
async function land(v,id){
  const {down,up,until,plan,shot,report}=v;
  await plan(id,'land');await down('g');
  const start=await until(s=>gap(s,id)<2.25,id==='blue'?140:id==='drift'?400:1100);
  const next=await frames(v);
  let shared=false,near=false,landed=null,weight=0,height=gap(start,id);
  for(let i=0;i<240;i++){
    const {s,row}=await next();
    const inWorld=s.groundedView==='true';
    assert.equal(s.recoveries,'0');assert.equal(row.stage,'');
    assert.equal(row.opacity,1,'normal landing should never black out');
    assert.ok(row.weight>=weight-1e-6&&row.weight<=1,'landing blend reversed at '+s.tick);
    weight=row.weight;
    if(shared)assert.ok(inWorld,'ship returned to the overlay mid-descent');
    const h=gap(s,id);
    if(height>=.65&&h<.65)await shot('flight');
    if(height>=.45&&h<.45)await shot('terrain');
    height=h;
    if(!shared&&inWorld){
      report.handoffTick=row.tick;
      await shot('handoff');
      shared=true;
    }
    if(!near&&weight>=.5){near=true;await shot('approach')}
    if(landed===null&&s.landed){
      landed=i;report.landingTick=row.tick;
      await up('g');await shot('touchdown');
      assert.equal(s.contactBody,id);
      assert.equal(s.contact,'land');
      assert.equal(+s.recoveries,0);
      assert.ok(row.offsetStep<.005&&row.turn<1&&row.fovStep<.2,
        'abrupt touch at '+JSON.stringify(row));
    }
    if(landed!==null){
      assert.equal(s.landed,id);assert.equal(row.speed,0);
      assert.equal(row.weight,1);
      if(i-landed===18)break;
    }
  }
  assert.ok(shared&&near&&landed!==null);
  assert.equal(report.frames.at(-1).tick,report.landingTick+18*3);
  await shot('settled');
  const max=k=>Math.max(...report.frames.map(x=>x[k]));
  const peak=report.peak={offsetStep:max('offsetStep'),turn:max('turn'),fovStep:max('fovStep')};
  console.log(id,'per 25 ms',peak);
  assert.ok(peak.offsetStep<.025,'jump between flight and terrain cameras');
  assert.ok(peak.turn<5&&peak.fovStep<1,'pitch or zoom jump');
}

async function fast(v,mode){
  const {report,point,page,down,up,hit,key,until,shot,step}=v;
  const scan=page.locator('#scan');
  const weak=mode==='reduced',interrupt=mode==='override';
  if(weak){
    await key('Escape');await hit('#motionToggle');await hit('#resume');await step(2);
  }
  await point('blue');
  await down('Shift');await until(s=>gap(s,'blue')<8,70);
  const next=await frames(v);
  let hitAt,returnDistance,previousEye,withdrawn=0,opacity=0;
  for(let i=0;i<80;i++){
    const {s,row}=await next();
    assert.equal(s.motion,String(!weak));
    assert.equal(s.landed,'');
    assert.equal(row.weight,0,'fast impact must not activate the landing camera');
    assert.equal(s.groundedView,'false');
    if(!+s.recoveries){
      assert.equal(hitAt,undefined);
      assert.ok(row.turn<15,'camera whip before impact');
      if(!weak&&!interrupt&&gap(s,'blue')<1)await shot('inbound-'+row.tick);
      previousEye=eye(s);
      continue;
    }
    assert.equal(s.recoveries,'1');assert.equal(s.contact,'impact');
    assert.equal(s.contactBody,'blue');assert.equal(s.contactSource,'trail');
    assert.equal(s.throttle,'0');assert.equal(+s.accel,0);
    if(hitAt===undefined){
      hitAt=i;
      report.impactTick=+s.contactTick;
      returnDistance=report.returnDistance=previousEye.distanceTo(pos(s));
      assert.ok(returnDistance>40&&row.distance>40,'expected distant safety anchor');
      await shot('impact');
      assert.equal(row.stage,weak?'fade':'retreat');
      assert.match(await scan.innerText(),/回撤[\s\S]*接管/);
      if(weak)assert.ok(row.opacity<.25,'full-speed jump visible with reduced motion');
      else assert.ok(eye(s).distanceTo(previousEye)<1.2,'view jumped to the rescue point');
      // Holding the original key cannot re-arm the engine on recovery.
      if(weak||interrupt)await down('Shift');else await up('Shift');
    }
    const age=(i-hitAt)*frameMs;
    if(weak){
      assert.ok(row.opacity>=opacity,'recovery fade reversed');
      opacity=row.opacity;
    }else{
      const distance=eye(s).distanceTo(previousEye);
      assert.ok(distance>=withdrawn,'camera reversed during retreat');
      withdrawn=distance;
      assert.ok(row.turn<15,'camera whip during retreat');
      assert.ok(row.eyeStep<returnDistance*.07,'instantaneous reset visible at '+row.tick);
      assert.ok(row.opacity>.95,'continuous retreat required');
    }
    if(age===100){
      if(weak||interrupt)await up('Shift');
      if(interrupt){
        assert.equal(row.stage,'retreat');
        await down('w');
        const takeover=await next();
        assert.equal(takeover.s.throttle,'1');
        assert.equal(takeover.s.recoveries,'1');
        assert.equal(takeover.row.stage,'');
        assert.ok(delta(takeover.s).length()<1e-5);
        assert.doesNotMatch(await scan.innerText(),/回撤|接管/);
        await shot('takeover');await up('w');
        return;
      }
      await shot('early');
    }
    if(mode==='retreat'&&[225,475,725].includes(age))await shot('return-'+age);
    if(!weak&&age===450){
      assert.equal(row.stage,'retreat');
      assert.ok(previousEye.distanceTo(eye(s))>1&&delta(s).length()>1);
      await shot('retreat');
    }
    if(!row.stage){
      report.durationMs=age;
      assert.ok(weak?age>100&&age<=400:age>=825&&age<=1450);
      assert.equal(row.opacity,1);assert.ok(delta(s).length()<1e-5);
      assert.ok(eye(s).distanceTo(center('blue'))>40);
      assert.doesNotMatch(await scan.innerText(),/回撤|接管/);
      await shot('recovered');
      console.log(mode,age,'ms',returnDistance,'u');
      return;
    }
  }
  assert.fail('impact recovery did not finish');
}

await replay('landing-continuity',{
  blue:v=>land(v,'blue'),
  drift:v=>land(v,'drift'),
  'ochre-offline':v=>land(v,'ochre'),
  impact:v=>fast(v,'retreat'),
  reduced:v=>fast(v,'reduced'),
  'override-offline':v=>fast(v,'override')
});
