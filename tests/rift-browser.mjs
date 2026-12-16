// New profiles, real desktop and touch inputs. Never seed a position, a scan,
// a technology or a survey record. HUD samples let us replay each flown chord.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Quaternion,Vector3} from 'three';
import {layoutId} from '../src/catalog.mjs';
import {riftRay,riftSkin,riftClearance,riftOrigin,riftEntry,riftExit,riftMid,riftLocal} from '../src/rift.mjs';
import {replay,pos,speed} from './voyage.mjs';
import {pilot,show,balance,stored,touch} from './workshop-pilot.mjs';

const prefix='astra:rift:1:'+layoutId+':';
const route=id=>'#riftRoutes [data-rift-route='+id+']';
const record=id=>'[data-rift-record='+id+']';
const gap=(s,p)=>pos(s).distanceTo(new Vector3(...p));
const readRecords=v=>v.page.evaluate(key=>Object.fromEntries(Object.entries(localStorage)
  .filter(([k])=>k.startsWith(key)).map(([k,r])=>[k.slice(key.length),JSON.parse(r)])),prefix);

async function checkDesk(v){
  assert.ok(await v.q('#riftDesk').isVisible());
  assert.equal((await v.state()).paused,'true');
  const tick=(await v.state()).tick;
  await v.step(3);
  assert.equal((await v.state()).tick,tick,'opening route planner must pause physics');
}

async function fly(v,button,destination,lane){
  const {q,state,report,step,shot}=v;
  const start=await state(),end=destination==='home'?riftOrigin:destination==='entry'?riftEntry:
    destination==='exit'?riftExit:riftMid[lane];
  const leg={button,destination,lane,tick:+start.tick,frames:[],leastGap:Infinity};
  (report.legs??=[]).push(leg);
  assert.ok(await q(button).isEnabled(),button+' unavailable');
  await v.select(button);
  const crossing=lane&&(button==='#riftReturn'||button==='#riftCross')&&Math.abs(riftLocal(pos(start).toArray())[2]-23)>14;
  let last=pos(start).toArray(),arrived=false,side=false;
  for(let i=0;i<300;i++){
    const s=await state(),p=pos(s).toArray(),clearance=riftClearance(p)-riftSkin;
    const [x,,z]=riftLocal(p);
    leg.frames.push({tick:+s.tick,p,clearance,speed:speed(s),phase:s.riftPhase});
    leg.leastGap=Math.min(leg.leastGap,clearance);
    assert.equal(s.plan,'rift');
    assert.equal(s.destination,destination);
    if(lane)assert.equal(s.riftRoute,lane);
    assert.equal(+s.recoveries,0);
    assert.equal(+s.tp,+start.tp);
    assert.equal(s.discoveries,start.discoveries);
    assert.equal(s.landed,'');
    assert.ok(clearance>0&&!riftRay(last,p,riftSkin,true),'hull crossed at '+p);
    assert.notEqual(s.riftPhase,'blocked');
    if(crossing&&!side&&Math.abs(z-23)<2){
      assert.ok(lane==='wide'?x< -3:x>3,'wrong side of central slab');
      await shot('through-'+lane);
      side=true;
    }
    if(s.riftPhase==='arrived'){arrived=true;break}
    assert.equal(s.riftPhase,'flying');
    last=p;
    await step(2);
  }
  assert.ok(arrived&&(!crossing||side),button+' failed to complete');
  const s=await shot(button.slice(5)+(lane?'-'+lane:''));
  assert.ok(gap(s,end)<.04,button+' missed by '+gap(s,end));
  assert.ok(speed(s)<.02,button+' did not stop');
  assert.equal(s.danger,'false');
}

async function reading(v,id,p){
  const text=await v.q('#riftReading').innerText();
  const left=riftRay(p,riftEntry),right=riftRay(p,riftExit);
  assert.equal(left?.id,id==='exit'?'rock-0':undefined);
  assert.equal(right?.id,id==='entry'?'rock-0':undefined);
  const rays=await v.q('#riftChart svg > path[stroke-dasharray]').evaluateAll(paths=>paths.map(path=>{
    const p=path.getPointAtLength(path.getTotalLength());
    return [p.x,p.y];
  }));
  assert.equal(rays.length,2);
  for(const [i,label,to,hit] of [[0,'入口',riftEntry,left],[1,'对岸',riftExit,right]]){
    const end=hit?.position??to;
    const d=new Vector3(...p).distanceTo(new Vector3(...end));
    assert.ok(text.includes(label+' '+(hit?'遮挡':'可见')+' '+d.toFixed(1)+' u'),text);
    // The plan view is at 11 SVG units per flight unit. A blocked line
    // should end at the first rock face instead of crossing it.
    const [x,,z]=riftLocal(end);
    assert.ok(Math.hypot(rays[i][0]-64-11*z,rays[i][1]-192-11*x)<.01);
  }
  assert.ok(text.includes('余隙 '+(riftClearance(p)-riftSkin).toFixed(2)+' u'),text);
  return text;
}

async function observe(v,id){
  const {report,select,shot}=v;
  const s=await v.state();
  const prior=await readRecords(v),text=await reading(v,id,pos(s).toArray());
  await select('#riftObserve');
  assert.ok(await v.q('#riftReading').evaluate(e=>{
    const r=e.getBoundingClientRect();
    return [r.top+2,r.bottom-2].every(y=>e.contains(document.elementFromPoint(r.x+r.width/2,y)));
  }),'latest measurement is clipped');
  const rows=await readRecords(v),r=rows[id];
  assert.deepEqual(r,{v:1,tick:+s.tick,position:pos(s).toArray()});
  assert.deepEqual(rows,{...prior,[id]:r});
  if(prior[id])assert.ok(r.tick>prior[id].tick,'revisit must renew the sample');
  (report.observations??=[]).push({id,...r,text});
  await shot((prior[id]?'repeat-':'measure-')+id);
}

async function backup(v,rows){
  const {page,q,click,shot}=v;
  await v.press('Escape');await click('#openSave');
  const [file]=await Promise.all([page.waitForEvent('download'),click('#exportSave')]);
  const data=JSON.parse(readFileSync(await file.path(),'utf8'));
  for(const [id,row] of Object.entries(rows))assert.deepEqual(data.records[prefix+id],row);
  await page.setInputFiles('#importFile',await file.path());
  await q('#savePreview').waitFor();
  const summary=v.report.summary=await q('#saveSummary').innerText();
  assert.match(summary,/断弦裂隙 · 4 处实测视线/);
  assert.match(summary,/扫描 1 .*余额 4 TP/);
  await shot('backup');await click('#cancelImport');
  // A real observation from the other side must not fit this key.
  data.records[prefix+'wide']=rows.narrow;
  await page.setInputFiles('#importFile',{name:'crossed.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(data))});
  await q('#saveNotice:text("未变")').waitFor();
  assert.ok(await q('#savePreview').isHidden());
  assert.deepEqual(await readRecords(v),rows);
  await click('#closeSave');
}

async function voyage(v,off){
  const {page,q,press,step,shot}=v;
  const spawn=await v.state(),tp=off?0:4;
  assert.ok(gap(spawn,riftOrigin)<.1);
  assert.equal(+spawn.tp,0);
  assert.deepEqual(await readRecords(v),{});
  assert.equal(await stored(v,'astra:research:1:installed'),null);
  const input=off?await touch(v):null,select=v.select=off?input.tap:v.click;
  const open=async()=>{
    if(off)await select('#riftHud');
    else await press('3');
    await checkDesk(v);
  };
  const choose=async id=>{
    await select(route(id));
    assert.equal(await q(route(id)).getAttribute('aria-pressed'),'true');
  };
  if(off){
    await input.rotate(844,390);await select('#pause');await select('#plan');await select('#riftDoor');
  }else{
    // The old explorable belt is still a scan target. The solid rift
    // is a separate feature and should never alter its scan ledger.
    await step(10,'f');
    assert.equal((await v.state()).discoveries,'belt');
    assert.equal(await q('#scanResultTitle').innerText(),'倾斜碎星带');
    await balance(v,'first scan',4);
    await step(10,'f');await balance(v,'repeat scan',4);
    await show(v,1100,700);await press('o');await select('#riftDoor');
  }
  await checkDesk(v);
  const scans=await stored(v,'astra:aurora:1');
  assert.ok(await q('#riftObserve').isDisabled());
  if(!off){
    const walls=()=>q('#riftChart polygon').count();
    const neutral=await walls();
    await q('#riftSlice').focus();await press('End');
    assert.equal(await q('#riftLevel').innerText(),'+8.0 u');
    assert.notEqual(await walls(),neutral);
    await select('#riftReset');assert.equal(await walls(),neutral);
  }
  await shot('planner');
  await select('#modeExplore');
  await fly(v,'#riftApproach','entry');
  await open();await observe(v,'entry');
  const first=off?'narrow':'wide',second=off?'wide':'narrow';
  if(off)await input.rotate(390,844);
  await choose(first);await shot('outbound');
  await fly(v,'#riftMid','mid',first);
  await open();await observe(v,first);
  if(off)await input.rotate(640,320);
  await fly(v,'#riftCross','exit',first);
  await open();await observe(v,'exit');
  await choose(second);await shot('inbound');
  if(!off){
    await fly(v,'#riftMid','mid',second);
    await open();await observe(v,second);
  }
  // The offline pilot skips the second stop completely.
  await fly(v,'#riftReturn','entry',second);
  await open();await observe(v,'entry');
  if(off)await input.rotate(844,390);
  await fly(v,'#riftHome','home');
  await balance(v,'home',tp);
  assert.equal(await stored(v,'astra:aurora:1'),scans);
  const rows=await readRecords(v);
  assert.deepEqual(Object.keys(rows).sort(),off?['entry','exit','narrow']:['entry','exit','narrow','wide']);
  if(!off)await backup(v,rows);
  await page.reload();await step(3);
  assert.equal((await v.state()).plan,'');
  assert.deepEqual(await readRecords(v),rows);
  if(off){await select('#pause');await select('#log')}
  else await press('l');
  await select('#logRift');await checkDesk(v);
  const view=await v.state();
  for(const [id,row] of Object.entries(rows)){
    await select(record(id));
    assert.equal(await q('#riftDesk').getAttribute('data-view'),id);
    assert.ok(await q('#riftObserve').isDisabled());
    assert.equal(gap(await v.state(),pos(view).toArray()),0,'review moved the craft');
    await reading(v,id,row.position);
  }
  await shot('review');
  await select('#close');
  await balance(v,'review',tp);
  assert.equal(await stored(v,'astra:aurora:1'),scans);
  assert.deepEqual(await readRecords(v),rows);
  if(off)await input.end();
}

// This is local terrain, not a body. A pilot can find it by either name
// without learning any undiscovered planet names or changing a scan.
async function atlas(v){
  const {q,press,click,shot}=v;
  await show(v,1300,780);await press('m');
  const search=q('#starSearch');
  await click('#starSearch');await search.fill('沧蓝');
  assert.equal(await q('#starResults button').count(),0);
  for(const term of ['断弦','星辰碎片']){
    await search.fill(term);
    assert.equal(await q('#starResults button').count(),1);
    assert.match(await q('#riftResult').innerText(),/断弦裂隙/);
  }
  await shot('search');await click('#riftResult');await checkDesk(v);
  await click('#riftPlanner');assert.ok(await q('#planner').isVisible());
  await click('#close');await press('m');
  await q('#starFilter').selectOption('landable');
  await click('#starSearch');await search.fill('断弦');
  assert.ok(await q('#riftResult').isHidden(),'debris cannot be a landing destination');
  await press('Escape');await click('#close');
  const input=await touch(v);
  await input.rotate(640,320);
  await input.tap('#pause');await input.tap('#map');
  if(await q('#starDestinations').isHidden())await input.tap('#starGuide');
  await q('#starRift').scrollIntoViewIfNeeded();await shot('recommendation');
  await input.tap('#starRift');await checkDesk(v);
  await input.tap('#close');await input.end();
  assert.deepEqual(await readRecords(v),{});
  assert.equal((await v.state()).discoveries,'');
  await balance(v,'opened from chart',0);
}

// Independent profile. Observe on the move without opening a desk.
async function interrupt(v){
  const {press,step,shot,q,state,click}=v;
  v.select=click;
  await press('3');await checkDesk(v);
  await click('#modeGuided');await click('#riftApproach');await step(6);
  let s=await shot('guided-ready');
  assert.equal(s.mode,'guided');assert.equal(s.plan,'rift');
  assert.equal(s.piloting,'false');assert.ok(speed(s)<.4);
  await v.down('g');await step(9);s=await shot('guided-flight');
  assert.equal(s.piloting,'true');assert.ok(speed(s)>2);
  await v.up('g');await step(4);
  assert.equal((await state()).piloting,'false');
  await press('j');assert.equal((await state()).plan,'');
  assert.ok(await q('#flightPlan').isHidden());
  await v.stop();
  await press('3');await click('#modeExplore');await fly(v,'#riftApproach','entry');
  assert.deepEqual(await readRecords(v),{});
  await press('3');await click(route('wide'));await click('#riftCross');
  await step(2);
  const before=await state();
  assert.equal(before.focus,'');
  assert.match(await q('#scan').innerText(),/实测视线/);
  await v.down('f');await step(2);
  const one=await readRecords(v),measured=await shot('moving-sight');
  assert.deepEqual(Object.keys(one),['entry']);
  assert.ok(one.entry.tick>=+before.tick&&one.entry.tick<=+measured.tick);
  assert.ok(gap(before,one.entry.position)<1);
  await step(8);await v.up('f');
  assert.deepEqual(await readRecords(v),one,'holding F rewrote a measurement');
  assert.equal((await state()).plan,'rift');
  assert.ok(gap(await state(),one.entry.position)>1);
  await balance(v,'moving observation',0);
  await press('3');await checkDesk(v);await shot('paused');
  await click('#close');await step(4);assert.equal((await state()).plan,'rift');
  await step(2,'w');s=await shot('thrust-takeover');
  assert.equal(s.plan,'');assert.equal(s.piloting,'false');
  await v.stop();
  await press('3');await click(route('wide'));await click('#riftCross');
  await v.until(s=>Math.abs(riftLocal(pos(s).toArray())[2]-23)<2,100);
  await shot('before-reload');
  await v.page.reload();await step(4);s=await shot('reloaded');
  assert.equal(s.plan,'');assert.equal(s.piloting,'false');
  assert.deepEqual(await readRecords(v),one);
  await balance(v,'interrupted with one sample',0);
}

// A straight chord to the far mouth would hit the central ridge. Check
// braking while the warning is actionable, then deliberately ignore it.
async function impact(v,mode){
  const {q,state,press,step,shot,until,down,up}=v;
  const weak=mode==='reduced',cancel=mode==='override';
  v.select=v.click;
  if(weak){await press('Escape');await v.click('#motionToggle');await v.click('#resume')}
  await press('3');await v.click('#modeExplore');await fly(v,'#riftApproach','entry');
  await press('3');await v.click('#modeManual');await v.click('#close');
  assert.equal((await state()).mode,'manual');
  const target=new Vector3(...riftExit);
  await v.stop();await v.face(target);
  const hit=riftRay(pos(await state()).toArray(),riftExit,riftSkin,true);
  assert.equal(hit?.id,'rock-0');
  await down('w');await until(s=>s.danger==='true',32);
  const warned=await shot('warning');
  assert.equal(warned.threat,'rift');assert.ok(+warned.brakeMargin>0);
  assert.match(await q('#caution').innerText(),/裂隙碎岩.*接近.*制动/);
  await up('w');await v.stop();await step(5);
  const stopped=await shot('braked');
  assert.ok(gap(stopped,hit.position)>1);
  assert.equal(stopped.danger,'false');assert.equal(+stopped.recoveries,0);

  await v.face(target);await down('Shift');
  const frames=v.report.contactFrames=[];
  v.report.clock='100 ms approach, 25 ms collision and recovery, 120 Hz physics';
  const eye=s=>new Vector3().fromArray(s.eye.split(',').map(Number));
  const view=s=>new Quaternion().fromArray(s.attitude.split(',').map(Number));
  let previous=await state(),from,distance,contact,withdrawn=0,opacity=0;
  for(let i=0;i<130;i++){
    await v.page.clock.fastForward(25);
    const s=await state(),p=pos(s).toArray();
    const row={tick:+s.tick,position:p,speed:speed(s),clearance:riftClearance(p)-riftSkin,
      threat:s.threat,recoveries:+s.recoveries,stage:s.reentry,eye:eye(s).toArray(),
      eyeStep:eye(s).distanceTo(eye(previous)),turn:view(s).angleTo(view(previous))*180/Math.PI,
      opacity:await q('#space').evaluate(c=>+getComputedStyle(c).opacity)};
    frames.push(row);
    assert.equal(+s.tick-+previous.tick,3);
    assert.equal(s.motion,String(!weak));
    assert.ok(riftClearance(p)>=riftSkin,'clipped the ridge');
    assert.ok(riftClearance(row.eye)>=riftSkin,'camera inside debris');
    if(!+s.recoveries){assert.equal(contact,undefined);previous=s;continue}
    assert.equal(+s.recoveries,1);
    assert.equal(+s.throttle,0,'held boost restarted after recovery');
    assert.equal(+s.accel,0);
    if(contact===undefined){
      contact=i;from=eye(previous);distance=from.distanceTo(pos(s));
      v.report.returnDistance=distance;
      assert.ok(distance>8&&frames.some(f=>f.speed>8&&f.threat==='rift'));
      assert.equal(s.contact,'rift');assert.equal(s.contactBody,'rift');
      assert.match(s.contactSource,/^(trail|local)$/);
      assert.ok(+s.normalSpeed>8);
      assert.match(await q('#message').innerText(),/裂隙碎岩/);
      assert.equal(s.plan,'');
      assert.equal(row.stage,weak?'fade':'retreat');
      assert.match(await q('#scan').innerText(),/回撤[\s\S]*接管/);
      if(weak)assert.ok(row.opacity<.25);
      else assert.ok(row.eyeStep<1.2);
      assert.ok(riftClearance(p)-riftSkin>1);
      await shot('rescued');
    }
    const age=(i-contact)*25;
    if(weak){
      assert.ok(row.opacity>=opacity,'reversed fade');opacity=row.opacity;
    }else{
      assert.ok(row.eyeStep<distance*.07&&row.turn<15&&row.opacity>.95);
      assert.ok(!riftRay(eye(previous).toArray(),row.eye,riftSkin,true));
      const displacement=eye(s).distanceTo(from);
      assert.ok(displacement>=withdrawn,'reversed retreat');withdrawn=displacement;
    }
    if(cancel&&age===150){
      assert.equal(row.stage,'retreat');await up('Shift');await down('w');
      await v.page.clock.fastForward(25);
      const resumed=await shot('takeover');
      assert.equal(resumed.reentry,'');assert.equal(+resumed.throttle,1);
      assert.ok(eye(resumed).distanceTo(pos(resumed))<1e-5);
      await up('w');await balance(v,'immediate takeover',0,1);
      return;
    }
    if(!weak&&age===450){
      assert.ok(withdrawn>1&&eye(s).distanceTo(pos(s))>1);await shot('retreat');
    }
    if(!row.stage){
      v.report.durationMs=age;
      assert.ok(weak?age>100&&age<=400:age>=825&&age<=1450);
      assert.ok(row.opacity===1&&eye(s).distanceTo(pos(s))<1e-5);
      assert.doesNotMatch(await q('#scan').innerText(),/回撤|接管/);
      break;
    }
    previous=s;
  }
  assert.ok(v.report.durationMs,'recovery did not finish');
  await step(10);await up('Shift');
  assert.equal(+(await state()).throttle,0,'held boost restarted after recovery');
  await down('w');await step(2);assert.equal(+(await state()).throttle,1);
  await up('w');await v.stop();await step(8);
  await balance(v,'fresh input after rescue',0,1);
  assert.deepEqual(await readRecords(v),{});
  await shot('recovered');
}

await replay('rift',{
  web:v=>voyage(pilot(v),false),
  offline:v=>voyage(pilot(v),true),
  atlas:v=>atlas(pilot(v)),
  interrupt:v=>interrupt(pilot(v)),
  impact:v=>impact(pilot(v),'retreat'),
  reduced:v=>impact(pilot(v),'reduced'),
  'override-offline':v=>impact(pilot(v),'override')
});
