// N3. The main expedition uses only navigation, the rover, physical sample
// holds, keyboard and mouse. Other routes exercise old or damaged evidence in
// isolated browser contexts, never by mutating live game objects.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replay} from './voyage.mjs';
import {terrainSites} from '../src/relief.mjs';
import {bodies} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {strataPrefix} from '../src/strata.mjs';

// Made in the v0.21.0 offline build by flying 4 → 3 → 2 and pressing N
// followed by F at each stop. The only omitted slot is the long cruise trail.
const legacy=JSON.parse(readFileSync(new URL('./fixtures/v021-ochre.json',import.meta.url),'utf8'));
const field=(kind,type)=>researchPrefix+'field:ochre:'+kind+':'+type;
const parts=['impact','glass','base','cap','bed'],siteOf={base:2,cap:2,bed:2,glass:3,impact:4};
const slot=part=>strataPrefix+part;
const stored=(page,k)=>page.evaluate(key=>localStorage.getItem(key),k);
const select=kind=>'[data-strata-site="ochre:'+kind+'"]';
const entry='#strataDesk';
const readButton='#readStrata';
const oldKeys=Object.keys(legacy).filter(k=>k.includes(':field:ochre:')||k==='astra:geosections:1'||k==='astra:specimens:1');
const sourceBytes=page=>page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),oldKeys);
function idle(s){
  assert.equal(+s.throttle,0);assert.equal(+s.accel,0);
  assert.equal(s.piloting,'false');assert.equal(s.plan,'');
}
async function book({page,key,hit,step}){
  await key('l');await step();
  if(!await page.locator(entry).isVisible())await hit('#bookStrata');
  await step(2);
}
async function check({page},ids,solved=false){
  const el=page.locator(entry);
  assert.ok(await el.isVisible(),'desk is closed');
  const {readings,ready,water,lower,upper,solved:verified}=await el.evaluate(e=>({...e.dataset}));
  assert.deepEqual(readings.split(',').filter(Boolean).sort(),ids.slice().sort());
  const has=(...keys)=>String(keys.every(k=>ids.includes(k)));
  assert.equal(water,has('bed'));assert.equal(lower,has('base','impact'));assert.equal(upper,has('cap','glass'));
  assert.equal(ready,has(...parts));assert.equal(verified,String(solved));
  assert.equal(await page.locator('#strataReconstruction').isVisible(),solved);
  const content=await el.innerText();
  assert.doesNotMatch(content,/生命方舟|星际中继|永恒档案馆|上一个宇宙/);
  const bounds=page.locator('.rockInference');
  assert.equal((await bounds.innerText()).includes('242 至 161 Ma'),ids.length===parts.length);
  if(solved){
    assert.match(content,/液态水/);assert.match(content,/文明/);
    assert.match(content,/164/);assert.match(content,/238/);
  }
}
async function read({page,hit,state,step},part){
  const before=await state();
  if(siteOf[part]===2)await hit('[data-layer="'+part+'"]');
  await hit(readButton);await step(2);
  const after=await state(),row=JSON.parse(await stored(page,slot(part)));
  assert.equal(after.tick,before.tick);assert.equal(after.tp,before.tp);
  assert.equal(row.site,before.fieldSite);
  assert.equal(row.layer,part);
  assert.equal(row.tick,+before.roverTick);
  if(row.age!==undefined){
    const point=page.locator('.rockClock circle');
    assert.equal(+(await point.getAttribute('cx')),36+1.08*row.age);
    assert.equal(+(await point.getAttribute('cy')),142-124*row.fraction);
  }
  if(part==='impact')assert.deepEqual([row.age,row.error],[238,4]);
  if(part==='glass')assert.deepEqual([row.age,row.error],[164,3]);
  return row;
}
async function choose({page,step,hit,state},answer){
  const before=await state();
  await hit('[data-history="'+answer+'"]');
  await hit('#verifyHistory');await step(2);
  const after=await state();
  assert.equal(after.tp,before.tp);
  assert.equal(after.tick,before.tick);
  return page.locator('#strataMessage').innerText();
}
async function epochs({page,hit,step,shot}){
  const plot=page.locator('#strataReconstruction');
  const html=new Set();
  for(const epoch of [0,1,2]){
    await hit('button[data-epoch="'+epoch+'"]');await step();
    assert.equal(await plot.getAttribute('data-epoch'),String(epoch));
    html.add(await plot.locator('.rockPast').innerHTML());
    await plot.scrollIntoViewIfNeeded();await shot('epoch-'+epoch);
  }
  assert.equal(html.size,3);
}

async function checkLabels({page}){
  assert.ok(await page.locator('#close').evaluate(el=>{
    const box=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
  }),'close must stay reachable when scrolling field notes');
  assert.ok(await page.locator(entry).evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  // SVG text can be in the DOM and still be clipped by a neighbouring
  // contact. Test each label's ink box against its own geological unit.
  const labels=await page.locator('.rockWall [data-rock]').evaluateAll(groups=>groups.map(g=>{
    const {x,y,width,height}=g.querySelector('text').getBBox();
    const clip=g.ownerSVGElement.querySelector('#rock-'+g.dataset.rock+' path');
    const visible=[x,x+width/2,x+width].every(a=>[y+1,y+height-1].every(b=>
      clip.isPointInFill(new DOMPoint(a,b))));
    return [g.dataset.rock,visible];
  }));
  assert.deepEqual(labels,[['cap',true],['bed',true],['base',true]],'layer name cropped by contact');
}

const id='ochre',site=kind=>terrainSites.find(t=>t.id===id&&t.kind===kind);
async function approach(v){
  const {plan,down,until,up,step,shot}=v;
  await plan(id,'land');await down('g');await until(s=>s.landed===id,1100,4);
  await up('g');await step(4);await step(11,'f');await step(2);
  const s=await shot('arrival');
  assert.equal(+s.recoveries,0);assert.equal(s.contact,'land');
}
async function visit(v,kind){
  const {page,hit,key,step,down,until,up,shot}=v;
  await key('o');await step();
  await page.locator('#landingSite').selectOption(site(kind).name);
  await hit('#landStart');await step(2);await down('g');
  await until(s=>!s.landed,20);
  const s=await until(s=>s.landed===id,400,3);
  assert.equal(+s.recoveries,0);assert.equal(s.contact,'land');
  await up('g');await step(3);
  await key('e');await until(s=>s.roverPhase==='drive',60,2);await step(2);
  const rover=await shot('arrival-'+kind);
  assert.equal(rover.fieldSite,id+':'+kind);assert.equal(+rover.roverSpeed,0);
}
async function dock({key,until,step}){
  await key('e');await until(s=>!s.rover,100,2);await step(2);
}

async function expedition(v){
  const {page,hit,key,step,state,shot}=v;
  assert.equal(+(await state()).tp,0);
  await approach(v);
  const ids=[];
  for(const kind of [4,3,2]){
    await visit(v,kind);
    const before=await state();
    assert.equal(before.fieldPaired,'false');
    await key('n');await step(2);
    if(kind===4){
      await step(10,'f');await step(2);
      assert.equal((await state()).fieldSampled,'false');
      await book(v);
      await check(v,[]);
      assert.ok(await page.locator(readButton).isDisabled());
      await shot('missing-sample');
      await key('Escape');await step(2);
    }
    await step(22,'f');await step(2);
    const paired=await shot('paired-'+kind);
    assert.equal(paired.fieldPaired,'true');assert.equal(paired.fieldReading,'');
    assert.equal(+paired.tp,({4:29,3:46,2:58})[kind]);
    const raw=await sourceBytes(page);
    const desktop=page.viewportSize();
    await page.setViewportSize({width:1220,height:865});await step(2);
    await book(v);await check(v,ids);
    if(kind===4){
      await hit(select(3));
      assert.ok(await page.locator(readButton).isDisabled());
      await hit('#strataBeacon');await step();
      await key('Escape');await step(2);
      const marker=await shot('marked');
      assert.equal(marker.landmark,site(3).name);
      assert.equal(marker.roverDistance,paired.roverDistance);
      assert.equal(+marker.roverSpeed,0);
      await book(v);await hit(select(3));await hit('#strataBeacon');
      await key('Escape');await step(2);
      assert.equal((await state()).landmark,'');
      await book(v);
    }
    for(const part of parts.filter(k=>siteOf[k]===kind)){
      await read(v,part);ids.push(part);
      await check(v,ids);
      await page.locator(part==='glass'||part==='impact'?'.rockClock':'.rockWall').scrollIntoViewIfNeeded();
      await shot(part);
      if(part==='bed')await checkLabels(v);
      if(part==='cap'){
        assert.match(await choose(v,'water'),/缺|尚|仍|需|先|补|中层/);
        await check(v,ids);
        assert.equal(await stored(page,slot('case')),null);
        await shot('missing-bed');
      }
    }
    assert.deepEqual(await sourceBytes(page),raw);
    await key('Escape');await page.setViewportSize(desktop);await step(2);
    await dock(v);
  }
  const before=await sourceBytes(page);
  await page.reload();await step(4);
  await page.setViewportSize({width:1220,height:850});await step(2);
  await key('k');await step();await hit('[data-tab=archive]');
  await hit('#openStrata');await step(2);
  await check(v,parts);
  for(const [answer,why] of [['wind',/风/],['built',/人工|文明/],['reversed',/先|晚|反|早/]]){
    assert.match(await choose(v,answer),why);
    await check(v,parts);
    assert.equal(await stored(page,slot('case')),null);
    await shot(answer);
  }
  await choose(v,'water');await check(v,parts,true);
  await epochs(v);
  const result=await stored(page,slot('case'));
  assert.ok(result);
  await page.reload();await step(4);await book(v);await check(v,parts,true);
  await shot('verified');
  const still=await state();
  await hit(select(3));await hit('#strataPlan');await step(2);
  assert.equal(await page.locator('#landingSite').inputValue(),site(3).name);
  const plan=await shot('draft');
  assert.equal(plan.tick,still.tick);assert.equal(plan.paused,'true');idle(plan);
  await key('Escape');await step(3);
  const free=await shot('free-flight');idle(free);
  assert.equal(free.paused,'false');assert.equal(+free.tp,58);
  assert.deepEqual(await sourceBytes(page),before);
  assert.equal(await stored(page,slot('case')),result);
}

// This independent in-memory fixture provides complete strata only for
// tampering and concurrent-tab checks. Preserve the old sample and section
// frame at each location so the source dependency is exercised too.
function complete(){
  const db=new Map(Object.entries(legacy));
  const storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)});
  const research=createResearch(createDiscovery(bodies,storage,{}),storage,{},null);
  assert.equal(research.balance,58);
  for(const [i,part] of parts.entries()){
    const frame=JSON.parse(db.get(field(siteOf[part],'section')));
    assert.ok(research.strata.measure(part,{...frame,tick:1100+i,phase:'drive',speed:0,turn:0}).ok);
  }
  assert.ok(research.strata.verify('water').ok);
  return Object.fromEntries(db);
}
async function inject({page,step},data){
  await page.evaluate(data=>{
    for(const [key,raw] of Object.entries(data)){
      if(raw===null)localStorage.removeItem(key);
      else localStorage.setItem(key,raw);
    }
  },data);
  await page.reload();await step(3);
}
async function integrity(v){
  const {page,step,shot,state,report}=v;
  await page.setViewportSize({width:1150,height:824});
  const full=complete();
  const change=(k,patch)=>JSON.stringify({...JSON.parse(full[slot(k)]),...patch});
  report.invalid={};
  for(const [label,part,bad] of [
    ['wrong-site','base',change('base',{site:'ochre:4'})],
    ['wrong-layer','bed',change('bed',{layer:'cap'})],
    ['lost-date','impact',change('impact',{age:undefined})],
    ['false-date','glass',change('glass',{age:238})],
    ['missing-reference','glass',null]
  ]){
    await inject(v,{...full,[slot(part)]:bad});
    await book(v);
    const expected=parts.filter(k=>k!==part);
    await check(v,expected);
    assert.equal(+(await state()).tp,58);
    if(bad)assert.equal(await stored(page,slot(part)+':damaged'),bad);
    const feedback=await choose(v,'water');
    assert.match(feedback,/需|尚|仍|不足/);
    report.invalid[label]={expected,feedback};
    await check(v,expected);await shot(label);
  }
  await inject(v,{...full,...Object.fromEntries(parts.map(k=>[slot(k),null]))});
  await book(v);await check(v,[]);await shot('orphan-answer');
  await inject(v,full);await step();await book(v);await check(v,parts,true);
  await shot('intact');
}

async function withdrawal(v){
  const {page,step,state,shot,key}=v;
  const full=complete();
  await page.setViewportSize({width:1150,height:824});
  await inject(v,full);await book(v);
  let before=await state();await check(v,parts,true);
  const opened=page.waitForEvent('popup');
  await page.evaluate(()=>{window.open(location.href,'_blank')});
  const peer=await opened;
  peer.on('pageerror',e=>v.report.errors.push(e.stack));
  peer.on('console',m=>{if(m.type()==='error')v.report.errors.push(m.text())});
  try{
    await peer.waitForLoadState('load');await step(3);
    const previous=await peer.locator('#hud').getAttribute('data-tick');
    await step(2);
    assert.equal(+await peer.locator('#hud').getAttribute('data-tick')-Number(previous),24);
    await peer.keyboard.press('Escape');await step(2);
    for(const [label,k,absent,balance] of [
      ['unpaired',field(3,'sample'),['glass'],46],
      ['missing-section',field(2,'section'),['cap','bed','base'],46],
      ['undated',slot('impact'),['impact'],58]
    ]){
      await peer.evaluate(key=>localStorage.removeItem(key),k);await step(3);
      await check(v,parts.filter(part=>!absent.includes(part)));
      if(label==='unpaired'){
        const feedback=await choose(v,'water');
        assert.match(feedback,/余烬火山/);
        await peer.evaluate(()=>localStorage.setItem('astra:discovery:1:see:drift',
          JSON.stringify({type:'see',id:'drift',points:0})));
        await step(3);
        assert.equal(await page.locator('#strataMessage').innerText(),feedback);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'strataMessage');
      }
      const changed=await shot(label);
      assert.equal(changed.tick,before.tick);
      await key('Escape');await step(3);
      assert.equal(+(await state()).tp,balance);
      await book(v);
      await peer.evaluate(([k,val])=>localStorage.setItem(k,val),[k,full[k]]);await step(3);
      await check(v,parts,true);
      await key('Escape');await step(3);
      assert.equal(+(await state()).tp,58);
      await book(v);await check(v,parts,true);
      before=await state();
    }
    await shot('restored');
  }finally{await peer.close()}
}
// Recover a partially damaged old archive at the actual west-wall save
// point. Both dating results are present but the original bed is corrupt.
async function repair(v){
  const {page,key,step,state,hit,shot,until}=v;
  const full=complete(),wrong=JSON.stringify({...JSON.parse(full[slot('bed')]),layer:'cap'});
  await inject(v,{...full,[slot('bed')]:wrong});
  const original=await sourceBytes(page);
  await key('Escape');await step();await hit('#safeReturn');await step(2);
  assert.equal((await state()).landed,id);
  await key('e');await until(s=>s.roverPhase==='drive',60,2);await step(3);
  const start=await state();assert.equal(start.fieldSite,'ochre:2');
  await step(2,'w');
  const car=await state();
  assert.ok(+car.roverSpeed>0 && +car.roverDistance>+start.roverDistance);
  assert.equal(car.fieldSite,start.fieldSite);
  await book(v);await check(v,parts.filter(k=>k!=='bed'));
  await hit(select(2));await hit('[data-layer=bed]');
  assert.ok(await page.locator(readButton).isDisabled());
  await shot('in-motion');
  await key('Escape');await step(6,'x');await step(2);
  const stopped=await state();
  assert.equal(+stopped.roverSpeed,0);
  assert.equal(stopped.fieldSite,start.fieldSite);
  await page.setViewportSize({width:1150,height:824});
  await book(v);
  await read(v,'bed');await check(v,parts);
  assert.equal(await stored(page,slot('case')),null);
  assert.equal(await stored(page,slot('case')+':damaged'),full[slot('case')]);
  assert.equal(await stored(page,slot('bed')+':damaged'),wrong);
  await shot('repaired');
  await choose(v,'water');await check(v,parts,true);
  assert.notEqual(await stored(page,slot('case')),full[slot('case')]);
  await page.reload();await step(3);await book(v);
  await check(v,parts,true);await shot('confirmed');
  assert.deepEqual(await sourceBytes(page),original);
  assert.equal(+(await state()).tp,58);
}
async function mobile(v){
  const {page,step,report}=v;
  const cdp=await page.context().newCDPSession(page);
  const insets={top:9,right:35,bottom:23,left:44};
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await page.setViewportSize({width:640,height:320});
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await step(3);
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
  return {...v,hit:tap};
}
async function touch(v){
  const {page,step,shot,until,state,report}=v;
  await inject(v,legacy);
  const hand=await mobile(v),{hit}=hand;
  const first=await state();
  assert.equal(+first.tp,58);
  assert.equal(+first.roverSamples,3);assert.equal(+first.sections,3);
  const original=await sourceBytes(page);
  for(const k of oldKeys)assert.equal(original[k],legacy[k],k);
  await hit('#pause');await hit('#safeReturn');await step(2);
  const home=await state();
  assert.equal(home.landed,id);
  await hit('#deployRover');await until(s=>s.roverPhase==='drive',60,2);await step(2);
  const car=await shot('legacy');
  assert.equal(car.fieldSite,'ochre:2');assert.equal(car.fieldPaired,'true');
  await hit('#roverLog');await hit('#bookStrata');
  await check(v,[]);await shot('unknown');
  const ids=[];
  for(const part of ['bed','cap','base']){
    await read(hand,part);ids.push(part);await check(v,ids);
    assert.equal(await page.locator('[data-rock="'+part+'"] [fill="url(#unreadRock)"]').count(),0);
  }
  assert.match(await choose(hand,'water'),/余烬火山/);
  await check(v,ids);await shot('missing-age');
  await hit(select(3));assert.ok(await page.locator(readButton).isDisabled());
  await hit(select(2));
  await page.locator('.rockWall').scrollIntoViewIfNeeded();await shot('layers');await checkLabels(v);
  // The close control must still work without scrolling the sheet back up.
  assert.ok(await page.locator('#close').evaluate(b=>{
    const r=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }));
  await hit('#rockSources summary');await page.locator('.rockProfile').scrollIntoViewIfNeeded();await shot('sources');
  const line=await page.locator('.rockProfile path').last().getAttribute('d');
  assert.equal(line.split('L').length,121);
  assert.doesNotMatch(line,/NaN|Infinity/);
  const initial=await stored(page,slot('bed'));
  await hit('#close');await step(5);
  await hit('#roverLog');await hit('#bookStrata');
  await hit('[data-layer=bed]');await hit(readButton);
  assert.equal(await stored(page,slot('bed')),initial);
  await hit('#close');await step(3);
  const end=await shot('returned');
  assert.equal(end.roverDistance,car.roverDistance);assert.equal(+end.roverSpeed,0);
  assert.equal(end.paused,'false');assert.equal(+end.tp,58);
  assert.deepEqual(await sourceBytes(page),original);
  await page.reload();await step(3);
  await hit('#pause');await hit('#log');await hit('#bookStrata');
  await check(v,ids);
  assert.deepEqual(await sourceBytes(page),original);
  assert.equal(await stored(page,slot('case')),null);
  report.touch.taps=report.controls.filter(row=>row[0]==='touch').length;
  await shot('reloaded');
}

await replay('strata',{
  async skipped(v){
    const {key,step,state,shot,page,hit}=v;
    await book(v);
    const archive=await page.locator(entry).innerText();
    assert.match(archive,/ASTR-010/);assert.doesNotMatch(archive,/赭岩星|星落盆地|余烬火山|断层西壁/);
    await shot('anonymous');
    await hit('#strataPlan');await step(2);
    assert.equal(await page.locator('#destinations [aria-pressed=true]').getAttribute('data-id'),id);
    assert.ok(await page.locator('#sitePicker').isHidden());
    idle(await state());
    await key('Escape');await step(3);
    const start=await state();
    await step(12,'w');await step(2);
    const free=await shot('free');
    assert.ok(+free.z<+start.z);
    assert.equal(free.paused,'false');assert.equal(+free.tp,0);
    for(const p of [...parts,'case'])assert.equal(await stored(page,slot(p)),null);
  },
  async 'legacy-profile'(v){
    const {page,hit,step,shot,state}=v;
    const keys=[field(2,'sample'),field(2,'section')];
    await inject(v,Object.fromEntries(keys.map(k=>[k,legacy[k]])));
    await book(v);await check(v,[]);
    await hit('#rockSources summary');
    assert.ok(await page.locator('.rockProfile').isVisible());
    await shot('partial');
    assert.match(await page.locator('#strataPlan').innerText(),/查看航路/);
    assert.match(await page.locator('.rockLocation').innerText(),/扫描.*降落/);
    await hit('#strataPlan');await step(2);
    assert.equal(await page.locator('#destinations [aria-pressed=true]').getAttribute('data-id'),id);
    assert.ok(await page.locator('#sitePicker').isHidden());
    idle(await state());
  },
  expedition,integrity,repair,withdrawal,'compact-offline':touch
});
