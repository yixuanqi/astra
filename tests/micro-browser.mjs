// N3 / N4. Only the legacy, damaged and multi-tab routes seed isolated
// test storage. The expedition acquires every sample and TP through play.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bodies} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {microPrefix} from '../src/micro.mjs';
import {strataPrefix} from '../src/strata.mjs';
import {replay} from './voyage.mjs';
import {stackOffline} from './micro-stack-browser.mjs';

// Unmodified v0.22.0 storage, including the trail. At Echo Bay, follow
// the trench to the tidal plain. The original B1 reading is particle 3.
const fixture=name=>JSON.parse(readFileSync(new URL('./fixtures/'+name+'.json',import.meta.url),'utf8'));
const old=fixture('v022-water'),west=fixture('v021-ochre');
const water='sample:blue:2',first=researchPrefix+'B1:'+water,bed=strataPrefix+'bed';
const installed=researchPrefix+'installed',sample='astra:discovery:1:'+water;
const slot=(key,i)=>microPrefix+key+':'+i,verdict=microPrefix+'case';
const stored=(page,k)=>page.evaluate(key=>localStorage.getItem(key),k);
const slide=k=>'[data-slide="'+k+'"]',grain=i=>'[data-grain="'+i+'"]',light=mode=>'[data-light="'+mode+'"]';
const archive='[data-tab=archive]',desk='#microDesk',scope='#labScope',record='#labRecord';
const balance=async page=>Number(await page.locator('#labBalance').innerText());
const large={width:1300,height:870};
async function inject({page,step},entries){
  await page.evaluate(entries=>{
    for(const [k,v] of Object.entries(entries)){
      if(v===null)localStorage.removeItem(k);
      else localStorage.setItem(k,v);
    }
  },entries);
  await page.reload();await step(3);
}
async function book({key,step,hit}){
  await key('k');await step();await hit(archive);await hit('#openMicro');await step();
}
async function check({page},count,ready=false,solved=false){
  const content=page.locator(desk);
  assert.ok(await content.isVisible(),'missing comparison');
  const data=await content.evaluate(e=>({...e.dataset}));
  assert.equal(+data.count,count);
  assert.equal(data.ready,String(ready));
  assert.equal(data.solved,String(solved));
  assert.equal(await page.locator('#microConclusion').isVisible(),solved);
  assert.doesNotMatch(await content.innerText(),/生命方舟|星际中继|永恒档案馆|上一个宇宙/);
  if(await page.locator('.microPlates').count()){
    const centers=await page.locator('.microPlates .microLens').evaluateAll(list=>
      list.map(e=>{const r=e.getBoundingClientRect();return Math.round(r.y+r.height/2)}));
    assert.equal(centers.length,4);
    assert.equal(new Set(centers).size,1,'four lenses on a common axis '+centers);
    assert.ok(await page.locator('#labPage').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'sideways overflow');
  }
  if(solved){
    const summary=await page.locator('#microConclusion').innerText();
    assert.match(summary,/生命/);assert.match(summary,/可能|候选|疑似/);assert.match(summary,/同源|谱系/);
  }
}
async function openSlide({page,hit,step},k){
  await hit(slide(k));await step();
  assert.equal(await page.locator(scope).getAttribute('data-key'),k);
  assert.equal(await page.locator('#labSpecimen').inputValue(),k);
  assert.equal(await page.locator(scope).getAttribute('data-mode'),'light');
  assert.equal(await page.locator('[data-grain]').count(),k==='control'?1:6);
  assert.ok(await page.locator(record).isDisabled());
}
async function measure(v,k,i,picture='',points=0,previous=null){
  const {page,hit,step,shot,state}=v;
  const before=await state(),start=await balance(page);
  const key=slot(k,i);
  assert.equal(await stored(page,key),previous);
  const current=await page.locator(scope).getAttribute('data-mode');
  const next=current==='light'?'dark':'light';
  await hit(grain(i));
  assert.equal(await page.locator(grain(i)).getAttribute('aria-pressed'),'true');
  assert.ok(await page.locator(record).isDisabled(),'one field must not count');
  await hit(light(current));
  assert.ok(await page.locator(record).isDisabled(),'repeating one field must not count');
  const a=await page.locator('#labObservation').evaluate(e=>e.childNodes[1].textContent);
  if(picture)await shot(picture+'-'+current);
  await hit(light(next));
  assert.equal(await page.locator(scope).getAttribute('data-mode'),next);
  assert.notEqual(await page.locator('#labObservation').evaluate(e=>e.childNodes[1].textContent),a,'light and dark need distinct evidence');
  assert.ok(await page.locator(record).isEnabled());
  if(picture)await shot(picture+'-'+next);
  await hit(record);await step(2);
  assert.ok(await page.locator(record).isDisabled());
  const raw=await stored(page,key),row=JSON.parse(raw);
  assert.equal(row.key,k);assert.equal(row.particle,i);
  assert.deepEqual(row.modes,['light','dark']);
  assert.equal(row.tick,+before.tick);assert.equal((await state()).tick,before.tick);
  assert.equal(await balance(page),start+points);
  return row;
}
async function choose(v,answer){
  const {page,hit,state,step}=v;
  const start=await balance(page),before=await state();
  await hit('[data-life="'+answer+'"]');
  await hit('#verifyMicro');await step(2);
  assert.equal(await balance(page),start);
  assert.equal((await state()).tick,before.tick);
  return page.locator('#microFeedback,#microConclusion').innerText();
}
async function skipped(v){
  const {page,hit,step,shot,state}=v;
  const before=await state();assert.equal(+before.tp,0);
  await book(v);await check(v,0);
  const text=await page.locator(desk).innerText();
  assert.doesNotMatch(text,/沧蓝星|赭岩星|断层西壁/);
  await shot('anonymous');await hit('#microInstall');
  assert.ok(await page.locator('[data-tech=B1][aria-pressed=true]').isVisible());
  assert.ok(await page.locator('#labAction').isDisabled());
  await hit('#labExit');await step(2);await step(12,'w');await step(2);
  const free=await shot('skipped');
  assert.equal(+free.tp,0);assert.equal(free.paused,'false');
  assert.ok(+free.z<+before.z);assert.equal(await stored(page,installed),null);
  assert.deepEqual(await page.evaluate(prefix=>Object.keys(localStorage).filter(k=>k.startsWith(prefix)),microPrefix),[]);
}

// The new flight mirrors the v0.22.0 fixture, then continues after reopening.
// All 29 TP at the first stop are accounted for by the existing B1 rules.
async function bay(v){
  const {key,hit,state,page,step,plan,down,up,until,shot}=v;
  assert.equal(+(await state()).tp,0);
  await plan('blue','land');await down('g');await until(s=>s.landed==='blue',150,4);
  await up('g');await step(4);await key('j');
  await key('e');await until(s=>s.roverPhase==='drive',60,2);
  await step(53,'w');await step(4,'x');
  const at=await shot('trench');
  assert.equal(at.roverSite,'潮汐海原');assert.equal(+at.roverSpeed,0);
  await step(22,'f');assert.equal(+(await state()).roverSamples,1);
  assert.equal(await stored(page,sample),old[sample]);
  await key('y');await until(s=>!s.rover,250,2);await step(10,'f');
  const parked=await state();assert.equal(+parked.tp,25);assert.equal(+parked.recoveries,0);
  await page.setViewportSize(large);await step(2);await book(v);await hit('#microInstall');
  await hit('#labAction');await hit('#labCancel');assert.equal(await balance(page),25);
  await hit('#labAction');await hit('#labAction');
  await page.locator('[data-tech=B1][data-owned=true]').waitFor({timeout:6000});
  assert.equal(await balance(page),13);
  await hit('#labAction');assert.equal(await page.locator(scope).getAttribute('data-key'),water);
  await measure(v,water,3,'',16);
  const original=await stored(page,first);
  assert.equal(JSON.parse(original).particle,3);assert.equal(await balance(page),29);
  await measure(v,water,1,'marine');
  await hit('#toMicro');await check(v,2);
  assert.match(await choose(v,'possible'),/两颗|同一份/);await shot('single');
  await openSlide(v,water);await measure(v,water,4);await hit('#toMicro');
  assert.match(await choose(v,'possible'),/细砂|中层|地层/);
  await check(v,3);assert.equal(await stored(page,first),original);
  await shot('missing-bed');
  await hit('#microStrata');await step();
  assert.equal(await page.locator('#strataDesk').getAttribute('data-water'),'false');
  assert.ok(await page.locator('#strataDesk').isVisible());
  await hit('#close');await step(2);return original;
}
async function wall(v){
  const {page,plan,key,step,down,up,shot,until,hit,state}=v;
  await plan('ochre','land');await down('g');await until(s=>s.landed==='ochre',1100,4);
  await up('g');await step(4);await step(11,'f');await step(2);
  await key('o');await page.locator('#landingSite').selectOption('断层西壁');
  await hit('#landStart');await step(2);await down('g');await until(s=>!s.landed,20);
  await until(s=>s.landed==='ochre',400,3);await up('g');await step(3);
  await key('e');await until(s=>s.roverPhase==='drive',60,2);await step(2);
  const rover=await state();assert.equal(rover.fieldSite,'ochre:2');
  assert.equal(+rover.roverSpeed,0);assert.equal(+rover.recoveries,0);
  await key('n');await step(2);await step(22,'f');await step(2);
  const paired=await shot('west-wall');assert.equal(paired.fieldPaired,'true');
  assert.equal(+paired.tp,58);assert.equal(await stored(page,bed),null);
  await page.setViewportSize(large);await step(2);await key('l');await step();
  assert.ok(await page.locator('#logMicro').isDisabled(),'cannot enter B1 while driving');
  await hit('#bookStrata');await hit('[data-layer=bed]');await hit('#readStrata');await step();
  assert.equal(await page.locator('#strataDesk').getAttribute('data-water'),'true');
  assert.equal(await page.locator('#strataDesk').getAttribute('data-ready'),'false');
  assert.equal(await stored(page,strataPrefix+'case'),null);
  await shot('bed');await key('Escape');await step(2);
  await key('e');await until(s=>!s.rover,100,2);await step(2);
}
async function compare(v){
  const {page,hit,shot}=v;
  const group=page.locator('.microPlates');
  async function frame(name){
    if(v.report.touch){
      await group.evaluate(e=>e.scrollIntoView({block:'start'}));
      assert.ok(await group.locator('.microLens').evaluateAll(nodes=>nodes.every(n=>{
        const r=n.getBoundingClientRect(),x=r.x+r.width/2;
        return [r.top+2,r.bottom-2].every(y=>n.contains(document.elementFromPoint(x,y)));
      })),'all four lenses must be fully visible together after scrolling');
    }
    await shot(name);
  }
  for(const mode of ['light','dark']){
    await hit('[data-pair="'+mode+'"]');
    assert.equal(await group.locator('.microLens[data-mode="'+mode+'"] svg').count(),4);
    assert.equal(await page.locator('#microMarks').isDisabled(),mode==='light');
    await frame('pair-'+mode);
  }
  await hit('#microMarks');
  assert.equal(await page.locator('#microMarks').getAttribute('aria-pressed'),'true');
  // Only the three specimens can show the paired groups. The bubble has
  // a continuous outline and no points to label, even in the dark field.
  const plates=group.locator('.microLens');
  const geometry=await plates.evaluateAll(nodes=>nodes.map(s=>{
    const points=s.querySelectorAll('circle[r="3"]').length;
    const marked=s.querySelectorAll('path[stroke="#ffcc78"]').length;
    return [points,marked];
  }));
  assert.deepEqual(geometry,[[5,1],[5,1],[5,1],[0,0]]);
  await frame('groups');
}
async function expedition(v){
  const {page,step,shot,state,hit,key}=v;
  const start=page.viewportSize(),original=await bay(v);
  await page.setViewportSize(start);await page.reload();await step(4);
  assert.equal(+(await state()).tp,29);
  await wall(v);
  await key('l');await step();await hit('#logMicro');await check(v,3);
  await openSlide(v,'sand');const row=await measure(v,'sand',0,'imprint');
  assert.deepEqual(row.source,JSON.parse(await stored(page,bed)));
  await hit('#toMicro');await check(v,4);
  assert.match(await choose(v,'possible'),/气泡|参照/);await shot('missing-reference');
  await openSlide(v,'control');await measure(v,'control',0,'bubble');
  await hit('#toMicro');await check(v,5,true);await compare(v);
  for(const [answer,reason] of [['bubble',/气泡/],['kin',/同源|谱系/],['certain',/化石|非生物/]]){
    assert.match(await choose(v,answer),reason);await check(v,5,true);
    assert.equal(await stored(page,verdict),null);await shot('challenge-'+answer);
  }
  await choose(v,'possible');await check(v,5,true,true);await shot('verified');
  const confirmation=await stored(page,verdict);assert.ok(confirmation);
  await page.reload();await step(4);await book(v);await check(v,5,true,true);
  assert.equal(await stored(page,verdict),confirmation);
  assert.equal(await stored(page,first),original);assert.equal(await balance(page),58);
  assert.equal(await stored(page,strataPrefix+'case'),null);
  assert.match(await page.locator('#microConclusion').innerText(),/年代需另查|测年/);
  await shot('reloaded');await hit('#labExit');await step(3);
  const free=await state();assert.equal(+free.tp,58);assert.equal(+free.throttle,0);assert.equal(free.paused,'false');
}

async function legacy(v){
  const {page,hit,key,step,shot,state}=v;
  await page.setViewportSize(large);await inject(v,old);assert.equal(+(await state()).tp,29);
  await key('k');await hit(archive);await hit('[data-sample="'+water+'"]');
  assert.equal(await page.locator(scope).getAttribute('data-key'),water);
  assert.match(await page.locator('.microFirst').innerText(),/首测 04/);
  assert.equal(await page.locator('[data-grain][data-seen=true]').count(),0);
  await shot('old');
  // Select a second particle on a slide where B1 has already paid out.
  await hit(light('dark'));await hit(grain(1));
  assert.ok(await page.locator(record).isDisabled());
  await hit(light('light'));assert.ok(await page.locator(record).isEnabled());
  await hit(light('dark'));await shot('unblocked');
  // A different particle, or a different sample, needs both lights again.
  await hit(grain(2));assert.ok(await page.locator(record).isDisabled());
  await hit(light('light'));assert.ok(await page.locator(record).isEnabled());
  await page.locator('#labSpecimen').selectOption('control');
  assert.ok(await page.locator(record).isDisabled());
  await page.locator('#labSpecimen').selectOption(water);
  assert.ok(await page.locator(record).isDisabled());
  assert.equal(await stored(page,slot(water,2)),null);
  const observed=await measure(v,water,1);assert.equal(observed.shape,'ring');
  const bytes=await stored(page,slot(water,1));
  await hit(grain(1));await hit(light('light'));await hit(light('dark'));
  assert.ok(await page.locator(record).isDisabled());
  assert.equal(await stored(page,slot(water,1)),bytes);
  await measure(v,water,3);await hit('#toMicro');await check(v,2);
  assert.equal(await stored(page,first),old[first]);
  await page.reload();await step(3);await book(v);await check(v,2);
  await hit('#microCatalog summary');await shot('history');
  await hit('[data-revisit="'+water+'"][data-point="1"]');
  assert.equal(await page.locator(grain(1)).getAttribute('aria-pressed'),'true');
  await hit(light('dark'));assert.ok(await page.locator(record).isDisabled());
  assert.equal(await stored(page,slot(water,1)),bytes);
  await measure(v,water,4);await shot('second');
  await key('Escape');await check(v,3);
  assert.match(await choose(v,'possible'),/细砂|中层/);
  for(const k of [sample,installed,first,'astra:specimens:1'])assert.equal(await stored(page,k),old[k]);
  assert.equal(await balance(page),29);assert.equal(await stored(page,verdict),null);
}

// Start from two historical flights. Keep the water safe point and append
// only the discovery and field records from ochre to test independent loss.
function combined(solved=true){
  const rock=Object.entries(west).filter(([k])=>k.startsWith(researchPrefix)||k.startsWith('astra:discovery:'));
  const db=new Map([...rock,...Object.entries(old)]);
  const storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)});
  const discovery=createDiscovery(bodies,storage,{});
  const research=createResearch(discovery,storage,{},null);
  assert.equal(research.balance,87);
  const section=JSON.parse(db.get(researchPrefix+'field:ochre:2:section'));
  assert.ok(research.strata.measure('bed',{...section,tick:1100,phase:'drive',speed:0,turn:0}).ok);
  if(solved){
    // A different valid pair and order than the real flight.
    for(const [i,[key,p]] of [['sand',3],['control',0],[water,4],[water,1]].entries()){
      const result=research.micro.observe(key,p,1200+i,['dark','light']);
      assert.ok(result.ok);assert.equal(result.points,0);
    }
    assert.ok(research.micro.verify('possible').ok);
    assert.equal(research.balance,87);
  }
  return Object.fromEntries(db);
}
async function integrity(v){
  const {page,shot,report,hit}=v;
  await page.setViewportSize(large);
  const full=combined();
  const changed=(key,patch)=>JSON.stringify({...JSON.parse(full[key]),...patch});
  const wet=slot(water,4),sand=slot('sand',3),control=slot('control',0);
  report.missing={};
  for(const [name,k,value,reason] of [
    ['one-field',wet,changed(wet,{modes:['dark']}),/水样/],
    ['wrong-layer',bed,changed(bed,{layer:'cap'}),/中层|细砂/],
    ['wrong-point',sand,changed(sand,{particle:1}),/中层|细砂/],
    ['missing-control',control,null,/参照|气泡/]
  ]){
    await inject(v,{...full,[k]:value});await book(v);await check(v,3);
    if(value)assert.equal(await stored(page,k+':damaged'),value);
    if(k===bed)assert.equal(await page.locator(slide('sand')).count(),0);
    const message=await choose(v,'possible');assert.match(message,reason);
    await check(v,3);assert.equal(await balance(page),87);
    report.missing[name]=message;await shot(name);
  }
  const blank=Object.fromEntries(Object.keys(full).filter(k=>k.startsWith(microPrefix)&&k!==verdict).map(k=>[k,null]));
  await inject(v,{...full,...blank});await book(v);await check(v,0);await shot('orphan');
  const corrupt=changed(wet,{modes:['light']});
  await inject(v,{...full,[wet]:corrupt});await book(v);
  await openSlide(v,water);await measure(v,water,4,'',0,corrupt);await hit('#toMicro');
  await check(v,4,true);assert.equal(await stored(page,verdict),null);
  assert.equal(await stored(page,verdict+':damaged'),full[verdict]);
  assert.equal(await stored(page,wet+':damaged'),corrupt);
  await shot('repaired');
  await choose(v,'possible');await check(v,4,true,true);
  assert.notEqual(await stored(page,verdict),full[verdict]);assert.equal(await balance(page),87);
}
async function withdrawal(v){
  const {page,step,shot,state,hit}=v;
  const full=combined();
  await page.setViewportSize(large);await inject(v,full);await book(v);await check(v,4,true,true);
  const opened=page.waitForEvent('popup');
  await page.evaluate(()=>{window.open(location.href,'_blank')});
  const peer=await opened;
  peer.on('pageerror',e=>v.report.errors.push(e.stack));
  peer.on('console',m=>{if(m.type()==='error')v.report.errors.push(m.text())});
  try{
    await peer.waitForLoadState('load');await step(3);
    await peer.keyboard.press('Escape');await step(2);
    const tick=(await state()).tick;
    for(const [name,k,count,reason,tp] of [
      ['water',slot(water,1),3,/水样/,87],
      ['sand',bed,3,/中层|细砂/,87],
      ['first',first,2,/水样/,71],
      ['sample',sample,2,/水样/,66],
      ['bubble',slot('control',0),3,/参照|气泡/,87]
    ]){
      await peer.evaluate(k=>localStorage.removeItem(k),k);await step(3);
      await check(v,count);assert.equal(await balance(page),tp);
      const prompt=await choose(v,'possible');assert.match(prompt,reason);
      assert.equal((await state()).tick,tick);
      await shot('no-'+name);
      await peer.evaluate(([k,s])=>localStorage.setItem(k,s),[k,full[k]]);await step(3);
      await check(v,4,true,true);assert.equal(await balance(page),87);
      assert.equal(await stored(page,first),old[first]);
      assert.equal(await stored(page,verdict),full[verdict]);
    }
    await openSlide(v,'sand');await hit(grain(0));await hit(light('dark'));
    assert.ok(await page.locator(record).isEnabled());
    // A separate discovery cannot erase the observation being made.
    await peer.evaluate(()=>localStorage.setItem('astra:discovery:1:see:drift',
      JSON.stringify({type:'see',id:'drift',points:0})));await step(3);
    assert.ok(await page.locator(record).isEnabled());
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.light),'dark');
    await peer.evaluate(k=>localStorage.removeItem(k),bed);await step(3);
    assert.ok(await page.locator(record).isHidden(),'withdrawn slide must leave the optics');
    await shot('withdrawn-slide');await hit('#toMicro');await check(v,3);
    assert.equal(await stored(page,slot('sand',0)),null);
    await peer.evaluate(([k,s])=>localStorage.setItem(k,s),[bed,full[bed]]);await step(3);
    await check(v,4,true,true);await shot('restored');
  }finally{await peer.close()}
}

async function compact(v){
  const {page,step,state,report,shot}=v;
  const insets={top:9,right:35,bottom:23,left:44};
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await page.setViewportSize({width:640,height:320});
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await inject(v,combined(false));
  report.touch={simulated:true,viewport:page.viewportSize(),insets};
  const start=await state();assert.equal(+start.tp,87);
  const tap=async selector=>{
    const button=page.locator(selector);
    await button.scrollIntoViewIfNeeded();
    const box=await button.evaluate((e,safe)=>{
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return {x,y,w:r.width,h:r.height,hit:e.contains(document.elementFromPoint(x,y)),
        safe:r.left>=safe.left-.5&&r.top>=safe.top-.5&&r.right<=innerWidth-safe.right+.5&&r.bottom<=innerHeight-safe.bottom+.5};
    },insets);
    report.controls.push(['touch',selector,box]);
    assert.ok(box.hit&&box.safe&&box.w>=32&&box.h>=32,selector+' unreachable '+JSON.stringify(box));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x,y:box.y,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(2);
  };
  const hand={...v,hit:tap};
  await tap('#pause');await tap('#guideLab');await tap(archive);await tap('#openMicro');
  // Reverse the real expedition. The sand does not require both dates, a
  // new voyage to the wall or a verdict about the ancient river.
  await openSlide(hand,'sand');await measure(hand,'sand',3,'sand');
  await tap('#toMicro');await openSlide(hand,'control');await measure(hand,'control',0);
  await tap('#toMicro');await check(v,2);
  assert.match(await choose(hand,'possible'),/水样/);await shot('missing-water');
  await openSlide(hand,water);await measure(hand,water,4,'ring');await measure(hand,water,1);
  await tap('#toMicro');await check(v,4,true);await compare(hand);
  await tap('#microCatalog summary');await tap('[data-revisit="sand"][data-point="3"]');
  assert.equal(await page.locator(grain(3)).getAttribute('aria-pressed'),'true');
  await tap(light('dark'));assert.ok(await page.locator(record).isDisabled());
  await tap('#labReturn');await check(v,4,true);
  assert.match(await choose(hand,'kin'),/同源/);await shot('kin');
  await choose(hand,'possible');await check(v,4,true,true);await shot('verified');
  assert.equal(await stored(page,first),old[first]);assert.equal(await balance(page),87);
  assert.equal((await state()).tick,start.tick);
  await tap('#labExit');await step(2);
  const end=await state();assert.equal(+end.throttle,0);assert.equal(end.paused,'false');
  await page.reload();await step(3);
  await tap('#pause');await tap('#log');await tap('#logMicro');
  await check(v,4,true,true);await shot('reloaded');
  await tap('#close');assert.equal(+(await state()).tp,87);
  report.touch.taps=report.controls.filter(row=>row[0]==='touch').length;
}

await replay('micro',{skipped,legacy,expedition,integrity,withdrawal,'compact-offline':compact,'stack-offline':stackOffline});
