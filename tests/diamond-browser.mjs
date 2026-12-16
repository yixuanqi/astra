// W6–W9. The web route revisits the actual gold samples from the same voyage.
// The offline route travels straight from its first pair to the free experiment.
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {surfaceRegion} from '../src/rover.mjs';
import {layoutId} from '../src/catalog.mjs';
import {pos,speed} from './voyage.mjs';
import {gold,body,port,distance,show,sites,balance,pick,travel,collect,orbit,start,discover,
  scope,desk,selectMetal,openDesk,touch,equipped,weigh,backlight,runReplay,realtime,pilot,save,stored} from './workshop-pilot.mjs';

const diamond={id:'diamond',system:'gx05',serial:'ASTR-023',title:/钻石星/,
  hidden:/钻石星|棱镜林|雾晶谷|解理崖|ASTR-023|透光棱柱|乳白碎晶|平行薄片/};
const beam=angle=>'[data-beam="'+angle+'"]';
const facet=kind=>'[data-facet="'+kind+'"]';

async function goldReference(v){
  const {click,q,shot}=v;
  await discover(v,gold,35,'gold-');
  for(const [i,site] of sites('gold').entries()){
    await collect(v,site,'gold-'+site.kind,47,{first:!i,sectionFirst:i===1});
  }
  await openDesk(v,'gold');
  assert.doesNotMatch(await q('#goldDesk').innerText(),diamond.hidden);
  assert.equal(await q(selectMetal('diamond')).count(),0);
  await click('[data-angle="15"]');await click('[data-angle="70"]');
  await click('[data-reflect=texture]');await click('#goldCompare');
  await desk(v,true,true,0);await shot('gold-control');
  assert.match(await q('#goldMessage').innerText(),/\+8 TP/);
  await click('#labExit');await balance(v,'gold comparison',55);
  await equipped(v,'E1',20,35);
  await openDesk(v,'gold');await click('#goldElement');
  assert.match(await q('#goldMessage').innerText(),/\+4 TP/);
  await click('#labExit');await balance(v,'gold E1',39);
  for(const i of [1,2])await weigh(v,'gold',i,39);
  await openDesk(v,'gold');await click('[data-buy=D1]');
  assert.ok(await q('#labAction').isDisabled());
  await shot('one-short');await click('#labExit');await balance(v,'one short before G05',39);
}

async function archive(v){
  await show(v);await v.press('k');await v.click('[data-tab=archive]');await v.click('#openDiamond');
  assert.equal(await v.q(selectMetal('diamond')).getAttribute('aria-pressed'),'true');
}

async function fieldwork(v,off){
  const {q,click,shot,press,step,page}=v;
  await discover(v,diamond,off?1:39);
  for(const [i,site] of sites('diamond').entries()){
    await collect(v,site,'diamond-'+site.kind,off?13:51,{first:!i,continuity:!i,sectionFirst:i===1});
    if(i===0){
      await archive(v);await desk(v,false,false,0);await click(beam(20));
      assert.match(await q('#goldMessage').innerText(),/三处/);
      assert.equal(await q('#diamondConclusion').count(),0);
      await shot('incomplete');await click('#labExit');
      await balance(v,'one pair cannot measure',off?13:51);
    }
  }
  await step(18);await press('Escape');
  const surface=await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('astra:')));
  await press('Escape');
  return surface;
}

const prefix='astra:research:1:metal:'+layoutId+':diamond:';
async function measure(v,click,angle){
  // Recompute the simulated refraction from the three actual sample normals.
  await click(beam(angle));
  const raw=JSON.parse(await stored(v,prefix+'beam:'+angle));
  assert.equal(raw.angle,angle);
  assert.equal(+await v.q('#crystalPath').getAttribute('data-angle'),angle);
  await scope(v,'beam-'+angle);
  const rows=await v.q('#diamondReadings tbody tr').evaluateAll(rows=>
    rows.map(row=>[...row.cells].map(cell=>cell.innerText)));
  const column=[20,40,65].indexOf(angle)+1;
  assert.equal(rows.length,3);
  const sites=raw.basis.map(({key,sample},i)=>{
    assert.equal(key,'diamond:'+(i+2));
    const {haze}=surfaceRegion('diamond',sample.normal);
    const n=2.43-1.76*haze*haze,rad=Math.PI/180;
    const inside=+((Math.asin(Math.sin(angle*rad)/n))/rad).toFixed(1);
    const scatter=Math.round(100*haze);
    assert.deepEqual(raw.readings[i],{inside,scatter});
    assert.equal(rows[i][column],inside.toFixed(1)+'°');
    assert.equal(rows[i][4],scatter+'%');
    return {key,haze,n,inside,scatter};
  });
  assert.ok(Math.abs(sites[2].inside-sites[0].inside)<=1&&sites[0].scatter<=20&&sites[2].scatter<=20);
  assert.ok(Math.abs(sites[1].inside-sites[0].inside)>1&&sites[1].scatter>20);
  (v.report.refraction??=[]).push({angle,sites});
}
async function compare(v,off){
  const {q,shot}=v;
  const input=off?await touch(v):null;
  const click=off?input.tap:v.click;
  if(off){
    await input.rotate(640,320);await click('#pause');await click('#map');
    if(await q('#starDestinations').isHidden())await click('#starGuide');
    await click('[data-destination=diamond]');
    await q('#starSatelliteStudy').scrollIntoViewIfNeeded();await shot('compact-sites');
    await click('#starSatelliteStudy');await shot('compact-desk');
    assert.equal(await q(selectMetal('diamond')).getAttribute('aria-pressed'),'true');
    await click(selectMetal('shoal'));await click(selectMetal('diamond'));
    assert.doesNotMatch(await q('#goldDesk').innerText(),gold.hidden);
  }else await archive(v);
  await desk(v,true,false,0);
  for(const s of sites('diamond'))assert.match(await q('[data-landing="'+s.key+'"]').innerText(),/已配对/);

  await measure(v,click,20);
  await shot('beam-20');
  await click(beam(20));await desk(v,true,false,0);
  if(off)await input.rotate(390,844);
  await measure(v,click,40);
  await click('[data-face="4"]');await click('#diamondCompare');
  assert.match(await q('#goldMessage').innerText(),/25°/);
  await shot('narrow-range');
  await desk(v,true,false,0);
  assert.equal(await stored(v,prefix+'face'),null);
  assert.equal(await q('#diamondConclusion').count(),0);
  await measure(v,click,65);
  for(const k of [2,3,4]){
    await click(facet(k));assert.equal(await q(facet(k)).getAttribute('aria-pressed'),'true');
    assert.equal(+await q('#crystalPath').getAttribute('data-facet-id'),k);
    const {inside,scatter}=v.report.refraction.at(-1).sites[k-2];
    const path=await q('#crystalPath').getAttribute('aria-label');
    assert.ok(path.includes(inside.toFixed(1)+'°')&&path.includes(scatter+'%'),path);
    // Check the actual SVG too. One continuous ray must enter at the
    // measured angle and leave parallel to the incident beam.
    const rays=await q('#crystalPath').evaluate(svg=>{
      const angle=(a,b)=>Math.atan2(b.x-a.x,b.y-a.y)*180/Math.PI;
      return Array.from(svg.querySelectorAll(':scope > path'),p=>{
        const l=p.getTotalLength(),at=x=>p.getPointAtLength(x);
        if(l<8)return null;
        return [angle(at(0),at(4)),angle(at(l-4),at(l))];
      }).filter(Boolean);
    });
    assert.ok(rays.some(([a,b])=>Math.abs(a-inside)<.01&&Math.abs(b-65)<.01),JSON.stringify(rays));
    await scope(v,'facet-'+k);await shot('facet-'+k);
  }
  await click('[data-face="3"]');await click('#diamondCompare');
  assert.match(await q('#goldMessage').innerText(),/散射/);
  await desk(v,true,false,0);await shot('wrong-face');
  if(off)await input.rotate(844,390);
  await click('[data-face="4"]');await click('#diamondCompare');
  await desk(v,true,true,0,true);await shot('comparison');
  assert.match(await q('#goldMessage').innerText(),/\+8 TP/);
  assert.match(await q('#diamondConclusion').innerText(),/不能/);
  const face=JSON.parse(await stored(v,prefix+'face'));
  assert.deepEqual([face.first.angle,face.last.angle,face.choice],[20,65,4]);
  await click(beam(20));assert.equal(await q('#diamondCompare').count(),0);
  if(off){
    await scope(v,'landscape');
    await shot('landscape-beam');
  }
  assert.deepEqual(JSON.parse(await stored(v,prefix+'face')),face);
  await click('#goldWeigh');await desk(v,true,true,0,true);await shot('wrong-orbit');
  assert.ok((await q('#goldMessage').innerText()).length);
  await click('#labExit');
  if(off)await input.end();
  await balance(v,'refraction once',off?21:59);
}

async function instruments(v){
  const {q,click,shot}=v;
  await openDesk(v,'diamond');await click('#goldElement');await shot('spectra');
  assert.equal(await q('#goldElement').count(),0);
  assert.match(await q('#goldMessage').innerText(),/未重复计分/);
  await click('#labExit');await balance(v,'reuse E1',59);
  for(const i of [1,2])await weigh(v,'diamond',i,59,{compared:true,solved:true});
  await equipped(v,'D1',40,19);await openDesk(v,'diamond');await click('#goldDensity');
  assert.match(await q('#goldMessage').innerText(),/\+4 TP/);
  await shot('density');await click('#labExit');await balance(v,'diamond D1',23);
}

async function revisit(v,off){
  const {q,click,step,page,shot}=v;
  await backlight(v,diamond);
  const previous=off?'gx03':'gx04';
  await show(v);await pick(v,previous);await travel(v,previous,'return',off?'shoal':'gold');
  if(!off){
    await openDesk(v,'gold');await desk(v,true,true,2);
    await click('#goldDensity');await shot('density-control');
    assert.equal(await q('#goldDensity').count(),0);
    assert.match(await q('#goldMessage').innerText(),/未重复计分/);
    await click('[data-explain=surface]');await click('#goldVerify');await desk(v,true,true,2,true);
    await shot('gold-restored');await click('#labExit');await balance(v,'reuse D1 on gold',23);
  }
  await show(v);await pick(v,'gx05');await travel(v,'gx05','revisit','diamond');
  for(const visit of ['revisit','restored']){
    if(visit==='restored'){await page.reload();await step(4)}
    await archive(v);await desk(v,true,true,off?0:2,true);
    assert.match(await q('#diamondConclusion').innerText(),/不能/);
    assert.equal(await q('#diamondCompare').count(),0);
    if(off){
      assert.doesNotMatch(await q('#goldDesk').innerText(),gold.hidden);
      for(const code of ['D1','E1'])assert.ok(await q('[data-buy='+code+']').isVisible());
    }else{
      assert.ok(await q('#diamondReference').isVisible());
      await q('#diamondReference').scrollIntoViewIfNeeded();
    }
    await shot(visit);await click('#labExit');await balance(v,visit,off?21:23);
  }
}

async function trip(v,off){
  await start(v,off,diamond);
  if(!off)await goldReference(v);
  const surface=await fieldwork(v,off);
  await compare(v,off);
  if(off)await orbit(v,'diamond',12,'basic-liftoff');
  else await instruments(v);
  await revisit(v,off);
  await realtime(v,surface,off,'diamond');
}

// W7 additional independent case. A prior arrival grants only a route.
// Hit the surface with Shift and compare every frame to the last pilot view.
async function impact(v){
  const {down,up,state,until,report,page,shot}=v;
  const planet=body('diamond'),eye=s=>new Vector3().fromArray(s.eye.split(',').map(Number));
  const view=s=>new Quaternion().fromArray(s.attitude.split(',').map(Number));
  await save(v,{['astra:arrivals:1:'+layoutId+':gx05']:port('gx05').position});
  await pick(v,'gx05');await travel(v,'gx05','overspeed','diamond');
  // Explore mode brakes automatically. Explicitly hand thrust to the pilot.
  await v.press('o');await v.click('#modes [data-mode=manual]');await v.click('#close');
  assert.equal((await state()).mode,'manual');
  await v.press('b');await v.step(32);await down('Shift');
  let prior=await until(s=>distance(s,planet)-planet.radius<8,70);
  assert.ok(speed(prior)>31);
  const frames=report.frames=[];
  let hit,from,withdrawn=0;
  for(let i=0;i<80;i++){
    await page.clock.fastForward(25);
    const s=await state();
    const row={tick:+s.tick,position:pos(s).toArray(),eye:eye(s).toArray(),speed:speed(s),
      eyeStep:eye(s).distanceTo(eye(prior)),turn:view(s).angleTo(view(prior))*180/Math.PI,
      opacity:await v.q('#space').evaluate(c=>+getComputedStyle(c).opacity),stage:s.reentry};
    frames.push(row);
    assert.equal(row.tick-Number(prior.tick),3);
    assert.equal(s.landed,'');assert.equal(+s.groundWeight,0);
    assert.equal(s.groundedView,'false');assert.ok(row.turn<15);
    if(!+s.recoveries){
      assert.equal(hit,undefined);
      if(distance(s,planet)-planet.radius<1)await shot('inbound-'+row.tick);
      prior=s;continue;
    }
    assert.equal(+s.recoveries,1);assert.equal(s.contactBody,'diamond');
    assert.equal(s.contact,'impact');assert.equal(s.contactSource,'trail');
    assert.equal(+s.throttle,0);assert.equal(+s.accel,0);assert.equal(+s.tp,0);
    if(hit===undefined){
      hit=i;from=eye(prior);report.impactTick=+s.contactTick;
      report.returnDistance=from.distanceTo(pos(s));
      assert.ok(report.returnDistance>40&&pos(prior).distanceTo(pos(s))>40);
      assert.equal(row.stage,'retreat');assert.ok(row.eyeStep<1.2);
      assert.match(await v.q('#scan').innerText(),/回撤[\s\S]*接管/);
      await up('Shift');await shot('impact');
    }
    assert.ok(row.eyeStep<report.returnDistance*.07&&row.opacity>.95);
    const displacement=from.distanceTo(eye(s));
    assert.ok(displacement>=withdrawn);withdrawn=displacement;
    const age=(i-hit)*25;
    if(age===450){
      assert.equal(row.stage,'retreat');assert.ok(displacement>1&&eye(s).distanceTo(pos(s))>1);
      await shot('retreat');
    }
    if(!row.stage){
      report.durationMs=age;
      assert.ok(age>=825&&age<=1450);
      assert.equal(row.opacity,1);assert.ok(eye(s).distanceTo(pos(s))<1e-5);
      assert.ok(distance(s,planet)>40);
      assert.doesNotMatch(await v.q('#scan').innerText(),/回撤|接管/);
      await shot('recovered');return;
    }
    prior=s;
  }
  assert.fail('overspeed retreat did not finish');
}

await runReplay(diamond,trip,{impact:v=>impact(pilot(v))});
