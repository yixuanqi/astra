// N1 / N2. The long flight and unseeded P3 run live in deep-space-browser.
// Here we vary only persisted evidence, then interact with the built UI.
// Each replay gets a private browser context. No game objects are exposed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replay} from './voyage.mjs';
import {spectrum} from '../src/deep-space.mjs';

const legacy=JSON.parse(readFileSync(new URL('./fixtures/v020-save.json',import.meta.url),'utf8'));
const lab='astra:research:1:',deep=lab+'deep:b1-01:',bearing=lab+'P3:space',answer=deep+'case';
const signal=[1950,-360,-2200],intersection='1950.0 / -360.0 / -2200.0';
const periods={blue:'3.1',drift:'5.6',signal:'7.2',near:'7.2'};
// These raw records were replayed by v0.20.1. Keep just ten scans, purchases,
// S3 and P3 and the radio case. No synthesized balance or solved/visited flags.
const records=Object.fromEntries(Object.entries(legacy).filter(([key])=>
  key.startsWith('astra:discovery:1:scan:')||key.startsWith(deep)||
  [lab+'installed',lab+'S3:space',bearing].includes(key)));
const earned=40-12-16+20-20+24;
function without(...keys){
  const result={...records};
  for(const k of keys)delete result[k];
  return result;
}
async function load({page,step},data){
  // Only replace fixture keys, including omissions. Leave all unrelated storage alone.
  await page.evaluate(({keys,data})=>{
    for(const k of keys)localStorage.removeItem(k);
    for(const [k,v] of Object.entries(data))localStorage.setItem(k,v);
  },{keys:Object.keys(records),data});
  await page.reload();await step(3);
}
const stored=(page,key)=>page.evaluate(k=>localStorage.getItem(k),key);
async function openCase({page,key,hit,step}){
  await key('k');await step(2);await hit('[data-tab=archive]');
  if(!await page.locator('#deepCase').evaluate(el=>el.open))await hit('#deepCase summary');
  await step();
}
async function checkCase({page},ready,solved,visited){
  const el=page.locator('#deepCase');
  assert.ok(await el.isVisible());
  assert.deepEqual(await el.evaluate(e=>[e.dataset.ready,e.dataset.solved,e.dataset.visited]),
    [ready,solved,visited].map(String));
  assert.doesNotMatch(await el.innerText(),/生命方舟|星际中继|永恒档案馆|上一个宇宙/);
  if(solved){
    assert.match(await page.locator('#caseFeedback').innerText(),/独立.*远/);
    assert.match(await page.locator('#caseUnknown').innerText(),/未知/);
  }
  if(!ready)assert.ok(await page.locator('#caseMissing').isVisible());
}
async function trace({page},id,found){
  const el=page.locator('.signalTrace[data-clue="'+id+'"]');
  assert.equal(await el.getAttribute('data-found'),String(found),id);
  assert.equal((await el.innerText()).includes(periods[id]),found,id+' measured period');
  const paths=el.locator('svg path');
  assert.equal(await paths.count(),found?2:1,id+' pulse and reference');
  if(found)assert.equal((await paths.last().getAttribute('d')).split('L').length,64,id+' observed bins');
}
async function verify({page,hit,step},id){
  const option='[data-hypothesis="'+id+'"]';
  const balance=()=>page.locator('#labBalance').innerText(),before=await balance();
  await hit(option);
  assert.equal(await page.locator(option).getAttribute('aria-pressed'),'true');
  await hit('#verifyHypothesis');await step(2);
  assert.equal(await balance(),before,'a hypothesis must not change the balance');
  return page.locator('#caseFeedback').innerText();
}
async function review({page,step,hit},id){
  await hit('[data-review="'+id+'"]');await step(2);
  const target=['blue','drift'].includes(id)?id:'signal',band=id==='ir'?'ir':'radio';
  assert.equal(await page.locator('[data-sky="'+target+'"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-band="'+band+'"]').getAttribute('aria-pressed'),'true');
  if(band==='radio')assert.ok((await page.locator('#deepPeriod').innerText()).includes(periods[target]));
}
async function back({step,hit,page}){
  await hit('#skyCase');await step(2);
  assert.ok(await page.locator('#deepCase[open]').isVisible());
}
function idle(s){
  assert.equal(s.plan,'');assert.equal(s.piloting,'false');
  assert.equal(+s.throttle,0);assert.equal(+s.accel,0);
}
async function marked(v){
  const {page,hit,step,state,shot}=v,initial=await state();
  for(const pressed of ['true','false','true']){
    await hit('#caseMark');await step(2);
    assert.equal(await page.locator('#caseMark').getAttribute('aria-pressed'),pressed);
    const s=await state();
    assert.equal(s.tick,initial.tick);assert.equal(s.paused,'true');idle(s);
  }
  await shot('marked');
  await hit('#labExit');await step(4);
  const after=await shot('resumed');
  assert.equal(after.pin,'signal');assert.equal(after.paused,'false');idle(after);
  assert.ok(+after.tick>+initial.tick);
  assert.equal(after.tp,initial.tp);
}

async function missing(v){
  const {page,shot,report}=v;
  await page.setViewportSize({width:1120,height:766});
  const bad=JSON.parse(records[bearing]);
  bad.b.position=[0,0,-47]; // Leave a plausible derived intersection in the old slot.
  const cases=[
    ['answer-only',{[answer]:records[answer]},/ASTR-001/,false],
    ['ocean-missing',without(deep+'blue:radio'),/ASTR-001/,true],
    ['ice-missing',without(deep+'drift:radio'),/ASTR-009/,true],
    ['corrupt-ocean',{...records,[deep+'blue:radio']:'{"position":'},/ASTR-001/,true],
    ['infrared-missing',without(deep+'signal:ir'),/红外/,false],
    ['radio-missing',without(deep+'signal:radio'),/射电/,false],
    ['spectrum-missing',without(lab+'S3:space'),/S3 波段差异图/,false],
    ['station-missing',without(deep+'bearing'),/测向|定位/,false],
    ['short-baseline',{...records,[bearing]:JSON.stringify(bad)},/第二站.*48 u/,false]
  ];
  report.invalid={};
  for(const [label,data,why,fixed] of cases){
    await load(v,data);
    const s=await v.state();
    assert.equal(s.deepFix,String(fixed),label);assert.equal(s.deepSolved,'false',label);
    if(fixed)assert.equal(+s.tp,earned,'retain funded P3 reward');
    if(label==='short-baseline')assert.equal(+s.tp,earned-24,'reject invalid P3 reward');
    await openCase(v);await checkCase(v,false,false,false);
    const gap=await page.locator('#caseMissing').innerText();
    assert.match(gap,why,label);
    await trace(v,'signal',!!data[deep+'signal:radio']);
    await trace(v,'blue',!!data[deep+'blue:radio']&&label!=='corrupt-ocean');
    await trace(v,'drift',!!data[deep+'drift:radio']);
    if(!fixed){
      assert.ok(await page.locator('#caseMark').isHidden());
      assert.doesNotMatch(await page.locator('#deepCase').innerText(),/1950|-2200/);
    }
    const feedback=await verify(v,'remote');
    assert.match(feedback,/缺|需|待|尚|先|还|不足/);
    await checkCase(v,false,false,false);
    report.invalid[label]={gap,feedback};
    await shot(label);
    if(label==='corrupt-ocean'){
      await review(v,'blue');await v.hit('#deepObserve');await back(v);
      await checkCase(v,true,false,false);
      assert.equal(await stored(page,answer),null,'new proof must not replay the orphan answer');
      assert.equal(await stored(page,answer+':damaged'),records[answer]);
      assert.equal(await stored(page,deep+'blue:radio:damaged'),data[deep+'blue:radio']);
      await shot('repaired');
    }
    if(label==='infrared-missing'){
      await review(v,'ir');await back(v);await checkCase(v,false,false,false);
      assert.equal(await stored(page,deep+'signal:ir'),null);
    }
  }
}
async function ruler(v,withNear){
  const {page,step,hit,shot}=v;
  await hit('#caseSources summary');await step();
  const slider=page.locator('#caseTime');
  const expected=withNear?['blue','drift','signal','near']:['blue','drift','signal'];
  const original=await page.evaluate(()=>JSON.stringify({...localStorage}));
  for(const [key,i] of [['Home',0],['ArrowRight',1],['End',63],['ArrowLeft',62]]){
    await slider.press(key);
    assert.equal(await slider.inputValue(),String(i));
    assert.equal(await page.locator('#caseTimeValue').innerText(),'+'+(12*i/63).toFixed(2)+' s');
    assert.equal(await page.locator('.signalTrace output:visible').count(),expected.length);
    for(const id of expected){
      const pose=JSON.parse(await stored(page,deep+(id==='near'?'near':id+':radio')));
      const raw=spectrum(id==='near'?'signal':id,'radio',pose);
      const row=page.locator('.signalTrace[data-clue='+id+']');
      assert.equal(await row.locator('output').innerText(),(100*raw.values[i]).toFixed(1)+'%');
      assert.equal(await row.locator('line').getAttribute('x1'),(432*i/63).toFixed(1));
    }
  }
  assert.equal(await page.evaluate(()=>JSON.stringify({...localStorage})),original);
  await shot('ruler');
}
async function solved(v){
  const {page,step,shot,key,hit}=v;
  await page.setViewportSize({width:1240,height:850});
  // Exercise the complete old pilot with unrelated discoveries and outposts.
  await load(v,legacy);
  const before=await v.state();
  assert.equal(before.tp,'73');assert.equal(before.deepSolved,'true');
  assert.equal(before.deepVisit,'false');assert.equal(before.outposts,'2');
  await openCase(v);await checkCase(v,true,true,false);
  for(const id of Object.keys(periods))await trace(v,id,id!=='near');
  const readings=await page.locator('#caseBearings').innerText();
  for(const p of ['0.0 / 0.0 / 0.0','0.0 / 0.0 / -180.0',intersection,'基线','夹角'])
    assert.ok(readings.includes(p),readings);
  await shot('legacy');
  await ruler(v,false);
  const src=await page.locator('#caseSources').innerText();
  assert.match(src,/1900/);assert.match(src,/强度/);assert.match(src,/-180\.0/);
  await shot('sources');
  await marked(v);
  await key('b');await step(6);idle(await v.state());
  await page.reload();await step(3);
  const s=await shot('reloaded');
  for(const k of ['deepFix','deepSolved','deepVisit','tp','outposts','freighters'])
    assert.equal(s[k],before[k],k);
  assert.equal(await stored(page,deep+'near'),null);
}
async function compare(v){
  const {page,step,shot}=v;
  await page.setViewportSize({width:1200,height:820});
  await load(v,without(answer));await openCase(v);await checkCase(v,true,false,false);
  for(const id of ['bearing','signal','blue','drift','near']){
    await review(v,id);await back(v);
  }
  assert.equal(await stored(page,deep+'near'),null,'review must not create evidence');
  assert.equal(await stored(page,answer),null);
  for(const [hypothesis,period] of [['ocean','3.1'],['ice','5.6']]){
    const feedback=await verify(v,hypothesis);
    assert.ok(feedback.includes(period)&&feedback.includes('7.2'),feedback);
    await checkCase(v,true,false,false);
    assert.equal(await stored(page,answer),null);
    await shot(hypothesis);
  }
  await verify(v,'remote');await checkCase(v,true,true,false);
  assert.equal(await stored(page,answer),records[answer]);
  await page.reload();await step(3);await openCase(v);
  await checkCase(v,true,true,false);await shot('verified');
  assert.equal(+(await v.state()).tp,earned);
}

async function otherTab({page,report,step}){
  // voyage owns a one-page Playwright context. Open a same-origin tab with
  // the browser so both pages share storage and the paused context clock.
  const popup=page.waitForEvent('popup');
  await page.evaluate(()=>{window.open(location.href,'_blank')});
  const peer=await popup;
  peer.on('pageerror',e=>report.errors.push(e.stack));
  peer.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  await peer.waitForLoadState('load');
  await step(3);
  const read=()=>peer.locator('#hud').getAttribute('data-tick');
  const first=await read();
  await step(2);assert.equal(+await read()-Number(first),24,'second tab shares controlled steps');
  return peer;
}

async function withdrawal(v){
  const {page,step,hit,key,shot,state}=v, q=selector=>page.locator(selector);
  const data={...records,[lab+'installed']:JSON.stringify(['S1','S3','P3','N1','N2','N3'])};
  // Use the same material as the deep-space expedition. Even after losing
  // the P3 reward, the ten scans and these discoveries still fund N3.
  function add(type,id,kind){
    const k='astra:discovery:1:'+type+':'+id+(kind?':'+kind:'');
    data[k]=JSON.stringify({type,id,kind,tick:88,position:[0,0,0]});
  }
  for(const id of ['blue','drift','ochre'])add('land',id);
  for(const [id,kind] of [['rings','ring'],['blue','cloud'],['drift','aurora'],['pulse','beam'],['belt','belt'],['veil','dust']])
    add('observe',id,kind);
  await page.setViewportSize({width:1200,height:820});
  await load(v,data);await openCase(v);await checkCase(v,true,true,false);
  await hit('#caseMark');await hit('#labExit');await step(2);
  // A deliberate visit in the geology log should draft that site even with
  // a deep-space marker, without consuming or replacing the original pin.
  await key('l');await step();await hit('#bookStrata');await hit('#strataPlan');await step();
  const target=q('#cruiseTarget');
  assert.equal(await q('#landingSite').inputValue(),'断层西壁');
  assert.equal(await target.inputValue(),'ochre');
  assert.equal((await state()).pin,'signal');idle(await state());
  await shot('site-preview');
  await key('Escape');await step(2);
  await key('o');await step(2);
  assert.equal(await target.inputValue(),'signal');
  assert.ok(await q('#cruiseStart').isEnabled());
  const old=await shot('selected');
  assert.equal(old.pin,'signal');assert.equal(+old.tp,32);
  const peer=await otherTab(v);
  try{
    await peer.keyboard.press('Escape');await step(2);
    await peer.evaluate(k=>localStorage.removeItem(k),deep+'bearing');
    await step(4);
    const lost=await shot('withdrawn');
    assert.equal(lost.deepFix,'false');assert.equal(lost.deepSolved,'false');
    assert.equal(+lost.tp,8);assert.equal(lost.tick,old.tick);idle(lost);
    assert.notEqual(lost.pin,'signal');
    assert.equal(await target.locator('option[value=signal]').count(),0);
    assert.ok(await q('#cruiseStart').isDisabled());
    assert.match(await q('#cruiseSummary').innerText(),/重选|另选|重新选|请选择/);
    await target.selectOption('stationB');await step(2);
    assert.ok(await q('#cruiseStart').isEnabled());idle(await state());
    await shot('alternative');
    await key('Escape');await step();await key('m');await step(2);await hit('#deepSky');
    await hit('[data-sky=signal]');await hit('[data-band=radio]');await step(2);
    assert.equal(await q('[data-stop=signal]').count(),0);
    assert.match(await q('#deepRange').innerText(),/距离未知/);
    assert.equal(await q('#deepDistance').innerText(),'');
    assert.doesNotMatch(await q('#deepAtlas').innerText(),/1950|-2200/);
    await shot('chart');await back(v);await checkCase(v,false,false,false);
    assert.ok(await q('#caseMark').isHidden());
    assert.doesNotMatch(await q('#caseBearings').innerText(),/1950|-2200/);
    await hit('#labExit');await step(3);idle(await shot('free'));
  }finally{await peer.close()}
}

// A recent safe point fixes each distance precisely. The normal recovery,
// receiver and UI do the rest. The save carries no near-field measurement.
async function edge(v,distance,reverse=false){
  const {page,key,step,state,hit,shot,report}=v;
  const position=[signal[0]+distance,signal[1],signal[2]];
  const [anchor]=JSON.parse(legacy['astra:safe:1']);
  const safe={...anchor,position,velocity:[0,0,0],bodyId:null};
  const data=reverse?without(answer,deep+'blue:radio',deep+'drift:radio'):records;
  await page.setViewportSize({width:1200,height:820});
  await load(v,{...data,'astra:safe:1':JSON.stringify([safe])});
  await key('Escape');await step(2);await hit('#safeReturn');
  // Pause again before a single gravity step can shift the exact 20 u reading.
  await key('m');await step(2);await hit('#deepSky');await step(2);
  const s=await state(),accepted=distance<=20;
  assert.deepEqual([+s.x,+s.y,+s.z],position);
  assert.equal(s.deepVisit,'false');assert.equal(s.deepSolved,String(!reverse));
  assert.equal(await stored(page,deep+'near'),null);
  assert.equal(+s.tp,earned);
  report.boundary={distance,position,accepted};
  let peer;
  if(reverse){
    peer=await otherTab(v);
    await peer.keyboard.press('k');await step();
    await peer.locator('[data-tab=archive]').click();
    await checkCase({page:peer},false,false,false);
  }
  await hit('[data-sky=signal]');await hit('[data-band=ir]');await hit('#deepObserve');
  assert.equal(await stored(page,deep+'near'),null,'infrared must not count');
  await hit('[data-band=radio]');
  if(!accepted){
    await hit('[data-stop=signal]');await step(2);
    for(const id of ['#deepRange','#deepDistance']){
      const shown=await page.locator(id).innerText();
      assert.match(shown,/>\s*20 u|20\.001 u/);
      assert.doesNotMatch(shown,/20\.0 u/);
    }
  }
  assert.equal(await stored(page,deep+'near'),null,'preview must not count');
  await hit('#deepObserve');await step(2);
  const raw=await stored(page,deep+'near');
  if(accepted){
    assert.deepEqual(JSON.parse(raw).position,position);
    assert.match(await page.locator('#deepStatus').innerText(),/近场/);
  }else{
    assert.equal(raw,null);
    assert.doesNotMatch(await page.locator('#deepStatus').innerText(),/近场/);
  }
  await shot('observation');
  await hit('#deepObserve');await step();assert.equal(await stored(page,deep+'near'),raw);
  await back(v);await checkCase(v,!reverse,!reverse,accepted);
  await trace(v,'near',accepted);
  await shot('archive');
  if(reverse){
    await checkCase({page:peer},false,false,true);
    for(const id of ['drift','blue']){
      await review(v,id);await hit('#deepObserve');await step(2);await back(v);
      await trace(v,id,true);await checkCase(v,id==='blue',false,true);
    }
    await page.reload();await step(3);await openCase(v);
    await checkCase(v,true,false,true);await shot('near-first');
    assert.equal(await stored(page,answer),null);
    await verify(v,'remote');await step(3);
    await checkCase({page:peer},true,true,true);
    assert.equal(+(await peer.locator('#labBalance').innerText()),earned);
    report.peer=await peer.locator('#deepCase').innerText();
    await peer.close();
  }
  await page.reload();await step(3);
  const end=await state();
  assert.equal(end.deepSolved,'true');assert.equal(end.deepVisit,String(accepted));
  assert.equal(+end.tp,earned);
  await openCase(v);await checkCase(v,true,true,accepted);
  for(const id of ['signal','near'])await trace(v,id,id==='signal'||accepted);
  assert.equal(await stored(page,deep+'near'),raw);
  await shot('reloaded');
  if(accepted)await ruler(v,true);
}

async function touch(v){
  const {page,step,shot,report}=v;
  await load(v,without(answer));
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const insets={top:9,right:35,bottom:23,left:44};
  await page.setViewportSize({width:640,height:320});
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});await step(3);
  report.touch={simulated:true,viewport:page.viewportSize(),insets};
  async function tap(selector){
    const button=page.locator(selector);
    await button.scrollIntoViewIfNeeded();
    const box=await button.evaluate((e,safe)=>{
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
  const mobile={...v,hit:tap};
  await tap('#pause');await tap('#log');await tap('#logCase');
  await checkCase(v,true,false,false);await shot('archive');
  await tap('#caseSources summary');
  await tap('#caseTime');
  assert.equal(await page.locator('.signalTrace output:visible').count(),3);
  await tap('#caseSources summary');
  await review(mobile,'blue');await shot('radio');
  for(const name of ['cinder','veil','signal','blue','drift','frost'])await tap('[data-sky='+name+']');
  await back(mobile);
  assert.match(await verify(mobile,'ocean'),/3\.1/);await shot('conflict');
  await verify(mobile,'remote');await checkCase(v,true,true,false);
  await review(mobile,'near');await back(mobile);
  await marked(mobile);
  await page.reload();await step(3);
  const s=await shot('reloaded');
  assert.equal(s.deepSolved,'true');assert.equal(s.deepVisit,'false');assert.equal(+s.tp,earned);
}

await replay('echo-case',{
  async skipped({step,state,shot}){
    const start=await state();
    await step(10,'w');await step(3);
    const s=await shot('free-flight');
    assert.ok(+s.z<+start.z);
    assert.equal(s.paused,'false');assert.equal(s.deepSolved,'false');assert.equal(s.deepVisit,'false');
    assert.equal(s.deepFix,'false');assert.equal(+s.tp,0);
  },
  missing,solved,compare,withdrawal,
  outside:v=>edge(v,20.001),
  boundary:v=>edge(v,20,true),
  inside:v=>edge(v,19.999),
  'compact-offline':touch
});
