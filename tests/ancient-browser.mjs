// N5–N6. Old exports are starting evidence only. Neither the prediction nor
// its observation, verdict or pilot inputs are supplied by the fixtures.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cruiseStops,periods} from '../src/deep-space.mjs';
import {replay,speed} from './voyage.mjs';

const wide={width:1320,height:830};
const signal=cruiseStops.find(t=>t.id==='signal').position;
const deep='astra:research:1:deep:b1-01:',ancient='astra:research:1:ancient:b1-01:';
const tp={water:17,ice:0,rock:36,echo:36,ready:111};
const stored=(page,key)=>page.evaluate(k=>localStorage.getItem(k),key);
const evidence=page=>page.evaluate(prefix=>Object.fromEntries(Object.keys(localStorage)
  .filter(k=>k.startsWith(prefix)).map(k=>[k.slice(prefix.length),JSON.parse(localStorage.getItem(k))])),ancient);

function idle(s){
  assert.equal(s.plan,'');assert.equal(s.piloting,'false');
  assert.equal(+s.throttle,0);assert.equal(+s.accel,0);
}
async function load({page,step,state,report},name,offset){
  const text=readFileSync(new URL('./fixtures/v0243-'+name+'.json',import.meta.url),'utf8');
  const {version,records}=JSON.parse(text);
  assert.equal(version,'0.24.3');
  assert.ok(!Object.keys(records).some(k=>k.startsWith(ancient)));
  await page.setViewportSize(wide);
  if(offset===undefined){
    // Use the same verifier and replacement transaction as the save menu.
    report.preview=await page.evaluate(async text=>{
      const {openBackup}=await import(new URL('src/backup.mjs',location.href).href);
      const backup=openBackup({events:{}});
      try{
        const summary=backup.preview(text);
        await backup.confirm();return summary;
      }finally{backup.dispose()}
    },text);
    assert.equal(report.preview.version,version);
    assert.equal(report.preview.balance,tp[name]);
    const p=report.preview;
    assert.deepEqual([p.ancientPlan,p.ancientPrior,p.ancientSample,p.ancientSolved],[false,false,false,false]);
  }else{
    // Isolated geometry checks only. The expedition uses an unmodified save
    // and flies the entire route from spawn with a player-started cruise.
    const [anchor]=records['astra:safe:1'];
    const position=[signal[0]+offset,signal[1],signal[2]];
    records['astra:safe:1']=[{...anchor,position,velocity:[0,0,0],bodyId:null}];
    report.anchor={offset,position};
    await page.evaluate(data=>{
      for(const [k,value] of Object.entries(data))localStorage.setItem(k,JSON.stringify(value));
    },records);
  }
  await page.reload();await step(3);
  const s=await state();
  assert.equal(+s.tp,tp[name]);assert.equal(s.deepVisit,'false');
  assert.equal(s.deepSolved,String(name==='ready'||name==='echo'));
  assert.deepEqual(await evidence(page),{});idle(s);
}
async function archive({key,hit,step}){
  await key('k');await step(2);await hit('[data-tab=archive]');
  await hit('#openAncient');await step(2);
}
async function check({page,state},ready,planned=false,observed=false,solved=false,audible=false){
  const desk=page.locator('#ancientDesk');
  assert.ok(await desk.isVisible());
  const flags=await desk.evaluate(e=>[e.dataset.ready,e.dataset.planned,e.dataset.observed,e.dataset.solved]);
  assert.deepEqual(flags,[ready,planned,observed,solved].map(String));
  assert.ok(await desk.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'desk overflows');
  assert.doesNotMatch(await desk.innerText(),/生命方舟|星际中继|永恒档案馆|上一个宇宙/);
  if(ready){
    const lenses=await desk.locator('.aePattern svg').evaluateAll(es=>es.map(e=>{
      const {width,height}=e.getBoundingClientRect();return [width,height];
    }));
    assert.equal(lenses.length,2);assert.ok(lenses.flat().every(n=>n>=40),'microscope images too small '+lenses);
  }
  const s=await state();assert.equal(s.paused,'true');assert.equal(s.sound,String(audible));idle(s);
  return s;
}
async function partial(v,name){
  const {page,step,shot,hit,report}=v;
  await load(v,name);
  for(const phase of ['opening','resumed']){
    await archive(v);
    const s=await check(v,false);
    assert.equal(+s.tp,tp[name]);
    assert.equal(s.deepSolved,String(name==='echo'));
    const rows={};
    for(const id of ['water','ice','rock','echo']){
      const row=page.locator('[data-line="'+id+'"]');
      assert.ok(await row.isVisible());
      assert.equal(await row.getAttribute('data-state'),id!==name?'empty':id==='ice'?'partial':'ready');
      rows[id]=await row.innerText();
    }
    assert.match(rows[name],{
      water:/两颗微粒/,ice:/邻层未见/,rock:/流水沉砂/,echo:/独立来向.*7\.2/
    }[name]);
    if(name!=='echo')assert.match(rows.echo,/深空星图/);
    if(name!=='rock')assert.match(rows.rock,/先扫描|断层西壁/);
    if(name==='water')assert.doesNotMatch(rows.ice+rows.rock,/静夜流浪星|赭岩星/);
    if(phase==='opening')report.lines=rows;
    else assert.deepEqual(rows,report.lines);
    await shot(phase);
    assert.deepEqual(await evidence(page),{});
    assert.equal(await page.locator('#ancientDesk [data-pulse]').count(),0);
    assert.ok(await page.locator('#ancientCapture').isDisabled());
    if(phase==='opening'){
      await hit('[data-origin='+name+']');await step(2);
      const source={water:'#microDesk',ice:'#iceDesk',rock:'#strataDesk',echo:'#deepCase[open]'}[name];
      assert.ok(await page.locator(source).isVisible());
      await shot('original-record');await page.reload();await step(3);
    }
  }
  await hit('#ancientBack');await step(2);
  assert.ok(await page.locator('#openAncient').isVisible());
  await hit('#labExit');await step(3);
  const s=await shot('continued');idle(s);
  assert.equal(s.paused,'false');assert.equal(+s.tp,tp[name]);
}

async function predict(v,pulses){
  const {page,hit,step}=v;
  const selected=()=>page.locator('#ancientDesk [data-pulse][aria-pressed=true]')
    .evaluateAll(list=>list.map(e=>+e.dataset.pulse));
  const choose=i=>hit('#ancientDesk [data-pulse="'+i+'"]');
  const previous=await selected();
  for(const i of previous)if(!pulses.includes(i))await choose(i);
  for(const i of pulses)if(!previous.includes(i))await choose(i);
  assert.deepEqual(await selected(),pulses);
  await hit('#ancientPredict');await step(2);
  await check(v,true,true);
  const records=await evidence(page);
  assert.deepEqual(records.plan.marks,pulses);assert.ok(!records.sample&&!records.case);
  return records.plan;
}
async function traces({page,report}){
  assert.equal(periods.signal,7.2);
  assert.match(await page.locator('#ancientDesk').innerText(),/7\.2/);
  const {sample}=await evidence(page);
  assert.equal(sample.rawMs.length,7);
  assert.deepEqual(sample.rawMs.slice(1).map((t,i)=>t-sample.rawMs[i]),Array(6).fill(7200));
  const result={};
  for(const [id,weak] of [['source',[4,7]],['control',[2,6]]]){
    const row=page.locator('#ancientPlot [data-trace='+id+']');
    assert.ok(await row.isVisible());
    const data=result[id]=await row.locator('[data-amplitude]').evaluateAll(es=>es.map(e=>+e.dataset.amplitude));
    assert.equal(data.length,7,id+' peak count');
    assert.deepEqual(data,sample[id]);
    assert.ok(data.every(a=>a>0&&a<=1),id+' amplitude');
    assert.deepEqual(data.flatMap((a,i)=>a<.5?[i+1]:[]),weak,id+' attenuated peaks');
  }
  (report.traces??={})[sample.seq]=result;
}
async function capture(v){
  await v.hit('#ancientCapture');await v.step(2);
  await check(v,true,true,true);
  await traces(v);
  const data=await evidence(v.page);
  assert.ok(data.sample.seq>data.plan.seq);assert.ok(!data.case);
  assert.deepEqual(data.sample.forecast,{seq:data.plan.seq,marks:data.plan.marks});
  return data.sample;
}
async function calibration({page,hit,step,shot}){
  const {sample}=await evidence(page);
  await hit('#ancientPlot summary');await step(2);
  const table=page.locator('#ancientPlot table');
  assert.ok(await table.isVisible());
  const rows=await table.locator('tbody tr').evaluateAll(list=>list.map(r=>[...r.cells].map(c=>Number(c.innerText))));
  const shift=sample.clock.correction;
  assert.equal(shift,-.2);
  assert.deepEqual(rows,sample.rawMs.map((ms,i)=>[
    i+1,ms/1000,(ms+shift*1000)/1000,sample.source[i],sample.control[i]
  ]));
  await table.scrollIntoViewIfNeeded();await shot('clock-correction');
  await hit('#ancientPlot summary');await step(2);
}
async function verify(v,id,solved){
  const {page,hit,step,report}=v;
  await hit('[data-channel='+id+']');await hit('#ancientVerify');await step(2);
  const s=await check(v,true,true,true,solved);assert.equal(+s.tp,tp.ready);
  assert.equal(Boolean((await evidence(page)).case),solved);
  assert.equal(await page.locator('#ancientConclusion').isVisible(),solved);
  const note=await page.locator(solved?'#ancientConclusion':'#ancientMessage').innerText();
  assert.ok(note.trim());
  if(solved){
    assert.match(note,/4、7.*2、6.*7\.2/);assert.match(note,/巧合/);assert.match(note,/？/);
  }else assert.match(note,id==='control'?/旁向.*2、6/:/1、3.*4、7/);
  (report.verdicts??=[]).push({id,solved,note});
}
async function cruise(v){
  const {page,step,key,state,hit,until,shot}=v;
  const before=await state();
  for(const pinned of [true,false,true]){
    await hit('#ancientMark');await step(2);
    const s=await state();
    assert.equal(s.pin==='signal',pinned);
    assert.equal(s.tick,before.tick);assert.equal(s.paused,'true');idle(s);
  }
  await hit('#labExit');await step(3);
  const marked=await shot('only-marked');
  assert.equal(marked.pin,'signal');assert.equal(marked.paused,'false');idle(marked);
  await page.setViewportSize({width:960,height:540});await step(3);
  await key('o');await step(2);
  assert.equal(await page.locator('#cruiseTarget').inputValue(),'signal');
  await hit('#modes [data-mode=explore]');await shot('preview');
  await hit('#cruiseStart');await step(2);assert.equal((await state()).plan,'cruise');
  await step(31);
  const burn=await shot('burn');assert.ok(+burn.cruiseBrake>0);assert.equal(burn.destination,'signal');
  const end=await until(s=>s.cruisePhase==='arrived',1100,5);
  await step(3);
  const final=await shot('arrival');
  assert.ok(+end.cruiseRemaining<.05);assert.equal(+end.recoveries,0);assert.ok(speed(final)<.01);
  assert.ok(Math.hypot(...[+final.x,+final.y,+final.z].map((x,i)=>x-signal[i]))<.06);
  assert.equal(final.deepVisit,'false');assert.equal(+final.tp,tp.ready);
  await key('j');await step(3);
  await page.setViewportSize(wide);await step(3);
}
async function withdrawal(v){
  // Withdraw a single B1 control in a second live tab, leaving the P3 and
  // independent near-field records untouched. The open result must update.
  const {page,step,report,shot}=v,control='astra:research:1:micro:b1-01:control:0';
  const near=await stored(page,deep+'near');
  const popup=page.waitForEvent('popup');
  await page.evaluate(()=>{window.open(location.href,'_blank')});
  const peer=await popup;
  peer.on('pageerror',e=>report.errors.push(e.stack));
  peer.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  try{
    await peer.waitForLoadState('load');await step(3);
    assert.ok(await stored(peer,control));
    await peer.evaluate(k=>localStorage.removeItem(k),control);await step(4);
    const s=await check(v,false);
    assert.equal(+s.tp,tp.ready);assert.equal(s.deepSolved,'true');assert.equal(s.deepVisit,'true');
    assert.equal(await stored(page,deep+'near'),near);
    assert.ok(!await page.locator('#ancientConclusion').isVisible());
    await shot('withdrawn');
  }finally{await peer.close()}
}

async function expedition(v){
  const {page,key,step,state,hit,shot}=v;
  await load(v,'ready');
  await hit('#quietFlight');await step(2);
  assert.equal(await stored(page,'astra:muted:1'),'1');
  const original=await stored(page,deep+'signal:radio');
  assert.ok(original);
  await archive(v);await check(v,true);
  const wrong=await predict(v,[1,3]);await shot('forecast');
  await page.reload();await step(3);
  await archive(v);await check(v,true,true);
  assert.deepEqual((await evidence(page)).plan,wrong);
  await cruise(v);

  // The old M measurement keeps its own meaning. It cannot stand in for
  // a simultaneous capture against the off-source reference.
  await archive(v);await check(v,true,true);
  await hit('#ancientSky');await step(2);
  for(const selector of ['[data-sky=signal]','[data-band=radio]'])
    assert.equal(await page.locator(selector).getAttribute('aria-pressed'),'true');
  assert.match(await page.locator('#deepPeriod').innerText(),/7\.2/);
  await hit('#deepObserve');await step(2);
  assert.match(await page.locator('#deepStatus').innerText(),/近场/);
  await shot('ordinary-radio');await key('Escape');await step(3);
  assert.equal((await state()).deepVisit,'true');
  const near=await stored(page,deep+'near');assert.ok(near);
  assert.deepEqual(await evidence(page),{plan:wrong});
  await archive(v);await check(v,true,true);
  const first=await capture(v);await verify(v,'source',false);await shot('wrong-prediction');
  const corrected=await predict(v,[4,7]);assert.notDeepEqual(corrected,wrong);
  assert.ok(corrected.seq>first.seq);
  await shot('fresh-reading-required');
  const second=await capture(v);await verify(v,'control',false);await shot('wrong-reference');
  const repeat=await capture(v);assert.ok(repeat.seq>second.seq);await calibration(v);
  const pending=await evidence(page);
  await page.reload();await step(3);
  await archive(v);await check(v,true,true,true);await traces(v);
  assert.deepEqual(await evidence(page),pending);
  await verify(v,'source',true);await shot('conclusion');
  const verdict=await evidence(page);
  await page.reload();await step(3);
  await archive(v);await check(v,true,true,true,true);await traces(v);
  assert.deepEqual(await evidence(page),verdict);
  assert.equal(await stored(page,deep+'signal:radio'),original);
  assert.equal(await stored(page,deep+'near'),near);
  await page.locator('#ancientConclusion').scrollIntoViewIfNeeded();
  await shot('resumed');
  await withdrawal(v);
}

async function boundary(v,distance){
  const {state,key,step,hit,shot,page,report}=v;
  await load(v,'ready',distance);
  await hit('#quietFlight');await step(2);
  await key('Escape');await step(2);await hit('#safeReturn');
  // Pause before gravity shifts the exact 20 u boundary.
  await archive(v);
  const s=await state();
  assert.deepEqual([+s.x,+s.y,+s.z],report.anchor.position);
  await predict(v,[4,7]);
  if(distance>20){
    assert.ok(await page.locator('#ancientCapture').isDisabled());
    assert.ok(!(await evidence(page)).sample);
    await shot('out-of-range');
  }else{
    await capture(v);await verify(v,'source',true);
    await shot('in-range');
  }
  assert.equal((await state()).tick,s.tick);
}

async function listen(v){
  const {page,key,state,step,hit,shot,until}=v;
  await boundary(v,20);
  const button=page.locator('#ancientListen'),verdict=await evidence(page);
  assert.ok(await button.isDisabled());assert.equal(+(await state()).instrumentVoices,0);
  await hit('#labExit');await step(2);await key('u');await step(2);
  await until(s=>s.sound==='true',30);
  await archive(v);await check(v,true,true,true,true,true);
  assert.ok(await button.isEnabled());assert.match(await button.innerText(),/36/);
  await hit('#ancientListen');await step();
  // AudioContext runs in real time, independently of the voyage display
  // clock. Read the queued voices immediately, then interrupt the sequence.
  const playing=await state();
  assert.equal(playing.paused,'false');assert.equal(playing.sound,'true');idle(playing);
  assert.equal(+playing.instrumentVoices,7);assert.equal(+playing.tp,tp.ready);
  v.report.playing=playing;
  await key('Escape');await step(2);
  const paused=await shot('paused');assert.equal(paused.paused,'true');
  assert.equal(+paused.instrumentVoices,0);
  await hit('#resume');await step(3);
  assert.equal(+(await state()).instrumentVoices,0);
  await key('Escape');await step(2);await hit('#mixToggle');
  await page.locator('#environmentVolume').focus();await key('Home');await step(2);
  assert.equal(await page.locator('#environmentVolume').inputValue(),'0');
  await hit('#resume');await step(2);await archive(v);
  const quiet=await check(v,true,true,true,true,true);
  assert.ok(await button.isDisabled());assert.equal(+quiet.instrumentVoices,0);
  assert.equal(+quiet.tp,tp.ready);assert.deepEqual(await evidence(page),verdict);
  await button.scrollIntoViewIfNeeded();await shot('environment-off');
}

async function touch(v){
  const {page,step,shot,report,state}=v;
  assert.equal(report.offline,true);assert.ok(page.url().startsWith('file:'));
  await load(v,'ready',19.999);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const landscape={top:9,right:35,bottom:23,left:44};
  let insets;
  report.touch=[];
  async function rotate(width,height,safe){
    insets=safe;await page.setViewportSize({width,height});
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});await step(3);
    report.touch.push({width,height,insets});
  }
  async function tap(selector){
    const el=page.locator(selector);
    await el.scrollIntoViewIfNeeded();
    const box=await el.evaluate((e,safe)=>{
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return {x,y,w:r.width,h:r.height,hit:e.contains(document.elementFromPoint(x,y)),
        safe:r.left>=safe.left-.5&&r.top>=safe.top-.5&&
          r.right<=innerWidth-safe.right+.5&&r.bottom<=innerHeight-safe.bottom+.5};
    },insets);
    report.controls.push(['touch',selector,box]);
    assert.ok(box.hit&&box.safe&&box.h>=32&&box.w>=32,selector+' unreachable '+JSON.stringify(box));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x,y:box.y,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(2);
  }
  const hand={...v,hit:tap};
  async function log(){
    await tap('#pause');await tap('#log');await tap('#logAncient');
  }
  await rotate(640,320,landscape);
  await tap('#quietFlight');
  assert.equal(await stored(page,'astra:muted:1'),'1');
  await tap('#pause');await tap('#safeReturn');await log();
  const start=await check(v,true);
  await shot('compact');
  await tap('#ancientCapture');await check(v,true);
  const first=await evidence(page);
  assert.deepEqual(Object.keys(first),['prior']);
  assert.ok(await page.locator('#ancientPrior').isVisible());
  await page.locator('#ancientPrior').scrollIntoViewIfNeeded();await shot('prior-only');
  await predict(hand,[4,7]);
  assert.deepEqual((await evidence(page)).prior,first.prior);
  await capture(hand);await verify(hand,'control',false);
  await shot('compact-conflict');
  await rotate(390,844,{top:47,right:0,bottom:34,left:0});
  await check(v,true,true,true);await traces(v);
  await page.locator('#ancientPlot').scrollIntoViewIfNeeded();await shot('portrait');
  await calibration(hand);
  await verify(hand,'source',true);
  const verdict=await evidence(page);
  await rotate(844,390,landscape);
  const end=await check(v,true,true,true,true);await traces(v);
  assert.equal(end.tick,start.tick);assert.deepEqual(await evidence(page),verdict);
  await page.locator('#ancientConclusion').scrollIntoViewIfNeeded();await shot('landscape');
  await tap('#labExit');assert.equal((await state()).paused,'false');
  await page.reload();await step(3);await log();
  await check(v,true,true,true,true);await traces(v);
  assert.deepEqual(await evidence(page),verdict);
  await page.locator('#ancientConclusion').scrollIntoViewIfNeeded();await shot('reloaded');
}

await replay('ancient',{
  async skipped({page,step,state,shot}){
    const start=await state();
    await step(10,'w');await step(3);
    const s=await shot('free-flight');
    assert.ok(+s.z<+start.z);
    assert.equal(s.paused,'false');assert.equal(s.deepSolved,'false');assert.equal(s.deepVisit,'false');
    assert.equal(s.deepFix,'false');assert.equal(+s.tp,0);
    assert.deepEqual(await evidence(page),{});
  },
  water:v=>partial(v,'water'),ice:v=>partial(v,'ice'),
  rock:v=>partial(v,'rock'),echo:v=>partial(v,'echo'),
  outside:v=>boundary(v,20.001),boundary:v=>boundary(v,20),
  'touch-offline':touch,listen,expedition
});
