// N3 and N4. Only the expedition and skip routes start with empty storage.
// The expedition reaches the plateau, obtains its budget, collects and reviews
// every depth through the game controls. No game objects are exposed to the page.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bodies} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';
import {fieldSites} from '../src/field-research.mjs';
import {icePrefix} from '../src/ice-core.mjs';
import {replay} from './voyage.mjs';
import {crossOffline} from './ice-cross-browser.mjs';

// v0.23.0, genuine landed save, both field entries at drift:4, B1 particle 3.
// A regional ice thickness in the reading does not provide a sampling depth.
const old=JSON.parse(readFileSync(new URL('fixtures/v023-ice.json',import.meta.url),'utf8'));
const source='sample:drift:2',regional='astra:discovery:1:'+source;
const field=researchPrefix+'field:drift:4:',first=researchPrefix+'B1:'+source;
const bore=fieldSites.find(s=>s.key==='drift:4').normal;
const original=[field+'sample',field+'section',first,regional,'astra:specimens:1','astra:geosections:1',
  researchPrefix+'installed',researchPrefix+'micro:b1-01:'+source+':3'];
const depths=[0,3,6,10,14],rings=[2,1,3,4,2],peak=10;
const core=d=>icePrefix+'core:'+d,view=d=>icePrefix+'view:'+d;
const mark=icePrefix+'mark',verdict=icePrefix+'case',link=icePrefix+'link';
const desk='#iceDesk',take='#iceTake',read='#iceRead',verify='#iceVerify',pin='#iceMark';
const pick=d=>'[data-depth-pick="'+d+'"]',light='[data-ice-light=light]',dark='[data-ice-light=dark]';
const wide={width:1300,height:870};
const stored=(page,k)=>page.evaluate(k=>localStorage.getItem(k),k);
const allIce=page=>page.evaluate(p=>Object.keys(localStorage).filter(k=>k.startsWith(p)),icePrefix);
async function saved(page,keys=original){
  return page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),keys);
}
async function unchanged(page){
  assert.deepEqual(await saved(page),Object.fromEntries(original.map(k=>[k,old[k]])));
}
async function inject({page,step},data){
  await page.evaluate(data=>{
    for(const [k,s] of Object.entries(data)){
      if(s===null)localStorage.removeItem(k);
      else localStorage.setItem(k,s);
    }
  },data);
  await page.reload();await step(3);
}
async function log({key,hit,step}){
  await key('l');await step();await hit('#bookIce');await step();
}
async function archive({key,hit,step}){
  await key('k');await step();await hit('[data-tab=archive]');await hit('#openIce');await step();
}
async function check({page},cores=[],views=[],marked=null,solved=false){
  const box=page.locator(desk);
  assert.ok(await box.isVisible(),'missing depth log');
  const data=await box.evaluate(e=>({...e.dataset}));
  assert.equal(data.cores,cores.join(','));assert.equal(data.views,views.join(','));
  assert.equal(data.marked,String(marked??''));
  assert.equal(data.ready,String(views.length===5));assert.equal(data.solved,String(solved));
  assert.equal(data.linked,'false');
  assert.equal(await page.locator('#icePeak').isVisible(),solved);
  assert.doesNotMatch(await box.innerText(),/生命方舟|星际中继|永恒档案馆|上一个宇宙/);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'depth log has horizontal overflow');
  if(await box.locator('.iceBore').count()){
    const labels=await box.locator('.iceBore text').evaluateAll(list=>list.map(e=>{
      const r=e.getBoundingClientRect(),b=e.ownerSVGElement.getBoundingClientRect();
      return r.left>=b.left&&r.top>=b.top&&r.right<=b.right&&r.bottom<=b.bottom?e.textContent:'clipped';
    }));
    assert.deepEqual(labels,['表冰','3 m','6 m','10 m','14 m']);
  }
  if(solved){
    const result=await page.locator('#icePeak').innerText();
    assert.match(result,/10\s*m/);assert.match(result,/不能证明生命/);
  }
  return data;
}
async function select({page,hit},depth){
  await hit(pick(depth));
  assert.equal(await page.locator(desk).getAttribute('data-depth'),String(depth));
}
async function collect(v,depth){
  const {page,hit,step,state}=v;
  const before=await state();
  assert.equal(await stored(page,core(depth)),null);
  await select(v,depth);
  assert.ok(await page.locator(take).isEnabled());await hit(take);await step();
  const row=JSON.parse(await stored(page,core(depth)));
  assert.equal(row.depth,depth);assert.equal(row.site,'drift:4');assert.equal(row.tick,+before.roverTick);
  const {normal,forward}=JSON.parse(await stored(page,field+'section'));
  const sample=JSON.parse(await stored(page,field+'sample'));
  assert.deepEqual(row.bore,bore);assert.deepEqual(row.section,{normal,forward});
  assert.deepEqual(row.sample,{normal:sample.normal,tick:sample.tick});
  assert.ok(await page.locator(take).isDisabled());
  const after=await state();assert.equal(after.tick,before.tick);assert.equal(after.tp,before.tp);
  assert.equal(before.roverDistance,after.roverDistance);
  return row;
}
async function review(v,depth,picture=''){
  const {page,hit,step,shot,state}=v;
  const before=await state();
  await select(v,depth);
  assert.ok(await page.locator(read).isDisabled());
  await hit(light);
  assert.ok(await page.locator(read).isDisabled(),'repeating light cannot count as two fields');
  const lens=page.locator('#iceView');
  await lens.evaluate(e=>e.scrollIntoView({block:'center'}));
  assert.equal(await lens.getAttribute('data-mode'),'light');
  assert.equal(await lens.getAttribute('data-rings'),String(rings[depths.indexOf(depth)]));
  assert.equal(await lens.locator('[data-group]').count(),0);
  const palette=()=>lens.evaluate(e=>getComputedStyle(e).color+' '+getComputedStyle(e).background);
  const bright=await palette();
  assert.equal(await lens.locator('circle[r="34"]').count(),rings[depths.indexOf(depth)]);
  if(picture)await shot(picture+'-light');
  await hit(dark);
  assert.ok(await page.locator(read).isEnabled());
  assert.equal(await lens.getAttribute('data-mode'),'dark');
  assert.equal(await lens.getAttribute('data-groups'),depth===peak?'3':'0');
  assert.equal(await lens.locator('[data-group]').count(),depth===peak?3:0);
  const dots=await lens.locator('[data-group]').evaluateAll(groups=>groups.map(g=>
    [g.querySelectorAll('polyline').length,g.querySelectorAll('circle[r="3"]').length]));
  assert.deepEqual(dots,depth===peak?[[2,5],[2,5],[2,5]]:[]);
  assert.notEqual(await palette(),bright,'the dark field must provide a second image');
  await lens.evaluate(e=>e.scrollIntoView({block:'center'}));
  if(picture)await shot(picture+'-dark');
  await hit(read);await step();
  assert.ok(await page.locator(read).isDisabled());
  const row=JSON.parse(await stored(page,view(depth)));
  assert.equal(row.depth,depth);assert.equal(row.tech,'B1');
  assert.deepEqual(row.source,JSON.parse(await stored(page,core(depth))));
  assert.deepEqual(row.modes,['light','dark']);
  assert.equal(row.rings,rings[depths.indexOf(depth)]);assert.equal(row.groups,depth===peak?3:0);
  assert.equal(row.tick,+before.tick);
  const after=await state();assert.equal(after.tick,before.tick);assert.equal(after.tp,before.tp);
}
async function markDepth(v,depth){
  await select(v,depth);await v.hit(pin);await v.step();
  const row=JSON.parse(await stored(v.page,mark));
  assert.equal(row.depth,depth);assert.deepEqual(row.source,JSON.parse(await stored(v.page,view(depth))));
}
async function confirm(v){
  const {page,hit,step,state}=v;
  const before=await state();
  await hit(verify);await step();
  const after=await state();assert.equal(after.tick,before.tick);assert.equal(after.tp,before.tp);
  return page.locator('#iceFeedback').innerText();
}
async function skipped(v){
  const {page,state,hit,step,shot}=v;
  const start=await state();assert.equal(+start.tp,0);
  await log(v);await check(v);
  const unknown=await page.locator(desk).innerText();
  assert.match(unknown,/ASTR-009/);assert.doesNotMatch(unknown,/静夜|层冰台|10\s*m/);
  assert.equal(await page.locator('[data-depth-pick]').count(),0);
  await shot('anonymous');
  await hit('#bookIce');assert.ok(await page.locator(desk).isHidden());
  await hit('#close');await step(2);
  await archive(v);await check(v);
  const tick=(await state()).tick;
  await hit('#icePlan');await step();
  assert.ok(await page.locator('#sitePicker').isHidden());
  const preview=await shot('anonymous-route');
  assert.equal(preview.tick,tick);assert.equal(preview.paused,'true');assert.equal(preview.plan,'');
  await hit('#close');await step(3);await step(12,'w');await step(2);
  const end=await shot('free');
  assert.equal(+end.tp,0);assert.equal(end.paused,'false');assert.ok(+end.z<+start.z);
  assert.deepEqual(await allIce(page),[]);assert.equal(await stored(page,researchPrefix+'installed'),null);
}
async function approach(v){
  const {key,hit,state,plan,down,up,until,step,shot,page}=v;
  await plan('drift','land');await down('g');
  await until(s=>s.landed==='drift',460,4);
  await up('g');await step(4);await step(11,'f');await step(2);
  const home=await shot('landing');
  assert.equal(home.landed,'drift');assert.equal(+home.recoveries,0);
  await log(v);await hit('#icePlan');await step();
  assert.equal(await page.locator('#landingSite').inputValue(),'层冰台');
  const draft=await shot('draft');
  assert.equal(draft.tick,home.tick);assert.equal(draft.paused,'true');
  await hit('#landStart');await step(2);await down('g');await until(s=>!s.landed,20);
  await until(s=>s.landed==='drift',400,3);await up('g');await step(4);
  assert.equal(+(await state()).recoveries,0);
  await key('e');await until(s=>s.roverPhase==='drive',60,2);await step(2);
  const parked=await shot('table');
  assert.equal(parked.fieldSite,'drift:4');assert.equal(+parked.roverSpeed,0);
  assert.equal(parked.fieldPaired,'false');
}
async function recall({key,until,step}){
  await key('y');await until(s=>!s.rover,220,2);await step(2);
}
async function recover({key,hit,state,step,until}){
  await key('Escape');await step();await hit('#safeReturn');await step(2);
  assert.equal((await state()).landed,'drift');
  await key('e');await until(s=>s.roverPhase==='drive',60,2);await step(2);
  const parked=await state();assert.equal(parked.fieldSite,'drift:4');
  assert.equal(parked.fieldPaired,'true');assert.equal(+parked.roverSpeed,0);
}
async function legacy(v){
  const {page,hit,step,shot,state}=v;
  assert.equal(JSON.parse(old[first]).particle,3);
  for(const k of [first,regional,field+'sample',field+'section'])assert.ok(!('depth' in JSON.parse(old[k])));
  await page.setViewportSize(wide);await inject(v,old);
  assert.equal(+(await state()).tp,33);await unchanged(page);
  await archive(v);await check(v);
  assert.deepEqual(await allIce(page),[]);
  await select(v,peak);assert.ok(await page.locator(take).isDisabled());
  assert.ok(await page.locator(read).isDisabled());assert.ok(await page.locator(pin).isDisabled());
  await hit('#iceOrigin summary');
  assert.match(await page.locator('#iceOrigin').innerText(),/均无取样深度/);
  await shot('no-depth');await hit('#close');await step(2);
  await recover(v);await log(v);
  await collect(v,0);await check(v,[0]);
  await hit('#iceOrigin summary');
  assert.match(await page.locator('#iceOrigin').innerText(),/孔位法线[\s\S]*停车法线/);
  await shot('surface-core');
  await hit('#close');await step(2);await recall(v);
  await archive(v);await review(v,0,'surface');await markDepth(v,0);
  assert.match(await confirm(v),/层冰台.*3、6、10、14/);
  await check(v,[0],[0],0);assert.equal(await stored(page,verdict),null);
  await shot('surface-only');
  const surface=await saved(page,[core(0),view(0),mark]);
  await page.reload();await step(3);await log(v);await check(v,[0],[0],0);
  await select(v,0);await hit(dark);assert.ok(await page.locator(read).isDisabled());
  await select(v,peak);assert.ok(await page.locator(read).isDisabled());
  assert.equal(await stored(page,core(peak)),null);
  await shot('reloaded');await hit('#close');await step(3);
  await unchanged(page);assert.equal(+(await state()).tp,33);
  assert.deepEqual(await saved(page,[core(0),view(0),mark]),surface);
}

async function expedition(v){
  const {page,key,hit,state,step,shot}=v;
  assert.equal(+(await state()).tp,0);await approach(v);
  await key('n');await step(2);await step(10,'f');await step(2);
  assert.equal((await state()).fieldSampled,'false');
  await log(v);await check(v);assert.ok(await page.locator(take).isDisabled());
  await shot('missing-sample');await hit('#close');await step(2);
  await step(22,'f');await step(2);
  const paired=await shot('paired');assert.equal(paired.fieldPaired,'true');assert.equal(+paired.tp,29);
  await page.setViewportSize(wide);await step(2);await log(v);await check(v);
  await hit('#iceBeacon');await hit('#close');await step(2);
  const flagged=await state();assert.equal(flagged.landmark,'层冰台');
  assert.equal(flagged.roverDistance,paired.roverDistance);
  await log(v);await hit('#iceBeacon');await hit('#close');await step(2);
  assert.equal((await state()).landmark,'');
  await step(2,'w');await log(v);
  const moving=await shot('moving');
  assert.equal(moving.fieldSite,'drift:4');assert.ok(+moving.roverSpeed>0);
  assert.ok(await page.locator(take).isDisabled());
  await hit('#close');await step(5,'x');await step(2);
  assert.equal(+(await state()).roverSpeed,0);await log(v);
  const base=await saved(page);
  const initial=await collect(v,peak);
  await check(v,[peak]);await shot('deep-first');
  for(const d of [0,14,6,3])await collect(v,d);
  await check(v,depths);await select(v,peak);
  assert.ok(await page.locator(take).isDisabled());assert.ok(await page.locator(read).isDisabled());
  assert.deepEqual(JSON.parse(await stored(page,core(peak))),initial);
  assert.deepEqual(await saved(page),base);
  await shot('cores');await hit('#close');await step(2);await recall(v);
  const ship=await state();assert.equal(+ship.tp,29);assert.equal(+ship.recoveries,0);
  await log(v);await check(v,depths);assert.ok(await page.locator(read).isDisabled());
  await hit('#iceInstall');await step();
  assert.ok(await page.locator('[data-tech=B1][aria-pressed=true]').isVisible());
  await hit('#labAction');await hit('#labAction');
  await page.locator('[data-tech=B1][data-owned=true]').waitFor({timeout:6000});
  assert.equal(+(await page.locator('#labBalance').innerText()),17);
  await hit('#labExit');await step(2);await archive(v);
  // Illumination from a different depth cannot unlock a view.
  await select(v,6);await hit(dark);assert.ok(await page.locator(read).isEnabled());
  await select(v,peak);assert.ok(await page.locator(read).isDisabled());
  assert.equal(await page.locator('#iceView').getAttribute('data-mode'),'light');
  assert.equal(await stored(page,view(6)),null);
  await review(v,peak,'candidate');await markDepth(v,peak);
  assert.match(await confirm(v),/复查.*0、3、6、14/);
  await check(v,depths,[peak],peak);assert.equal(await stored(page,verdict),null);
  await shot('one-view');
  await page.reload();await step(3);await log(v);await check(v,depths,[peak],peak);
  for(const d of [3,14,6,0])await review(v,d,d===0?'surface':'');
  await check(v,depths,depths,peak);
  const rows=await saved(page,[...depths.map(core),...depths.map(view)]);
  await markDepth(v,0);assert.match(await confirm(v),/比较.*暗场/);
  await check(v,depths,depths,0);assert.equal(await stored(page,verdict),null);
  await shot('wrong-depth');
  await markDepth(v,peak);await confirm(v);await check(v,depths,depths,peak,true);
  const result=JSON.parse(await stored(page,verdict));assert.equal(result.depth,peak);
  assert.deepEqual(result.basis,depths.map(d=>JSON.parse(rows[view(d)])));
  await page.locator('#icePeak').scrollIntoViewIfNeeded();await shot('verified');
  await hit('#iceMicro');await step();
  assert.equal(await page.locator('#microDesk').getAttribute('data-ready'),'false');
  await page.reload();await step(3);await archive(v);
  await check(v,depths,depths,peak,true);await shot('reloaded');
  assert.deepEqual(await saved(page,Object.keys(rows)),rows);assert.equal(await stored(page,link),null);
  assert.equal(await stored(page,first),null);
  await hit('#close');await step(3);
  const free=await state();assert.equal(+free.tp,17);assert.equal(+free.throttle,0);assert.equal(free.paused,'false');
}

// Isolate damage from the real flight. The fixtures below pass through
// the same model as a normal session before a single fact is withdrawn.
function complete(){
  const db=new Map(Object.entries(old));
  const storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,s)=>db.set(k,s),removeItem:k=>db.delete(k)});
  const discovery=createDiscovery(bodies,storage,{});
  const r=createResearch(discovery,storage,{},null);
  assert.equal(r.balance,33);
  const car={...JSON.parse(old[field+'section']),phase:'drive',speed:0,turn:0};
  for(const depth of depths){
    assert.ok(r.ice.take(depth,{...car,tick:900+depth}).ok);
    assert.ok(r.ice.inspect(depth,7000+depth,['dark','light']).ok);
  }
  assert.ok(r.ice.mark(peak).ok);assert.ok(r.ice.verify().ok);
  assert.equal(r.balance,33);return Object.fromEntries(db);
}
async function integrity(v){
  const {page,hit,state,shot,report}=v;
  await page.setViewportSize(wide);
  const full=complete(),minus=d=>depths.filter(n=>n!==d);
  const change=(k,patch)=>JSON.stringify({...JSON.parse(full[k]),...patch});
  report.missing={};
  for(const [name,k,s,cores,views,marked,reason] of [
    ['surface-copy',core(peak),full[core(0)],minus(peak),minus(peak),null,/取样.*10/],
    ['wrong-hole',core(3),change(core(3),{bore:JSON.parse(full[core(3)]).normal}),minus(3),minus(3),peak,/取样.*3/],
    ['one-field',view(6),change(view(6),{modes:['light']}),depths,minus(6),peak,/复查.*6/],
    ['altered-groups',view(0),change(view(0),{groups:3}),depths,minus(0),peak,/复查.*0/],
    ['missing-base',core(14),null,minus(14),minus(14),peak,/取样.*14/],
    ['lost-section',field+'section',null,[],[],null,/层冰台/],
    ['wrong-mark',mark,change(mark,{depth:0}),depths,depths,null,/标记/]
  ]){
    await inject(v,{...full,[k]:s});await archive(v);await check(v,cores,views,marked);
    if(s)assert.equal(await stored(page,k+':damaged'),s);
    const message=await confirm(v);assert.match(message,reason);
    await check(v,cores,views,marked);assert.equal(+(await state()).tp,k===field+'section'?21:33);
    report.missing[name]=message;await shot(name);
  }
  const blank=Object.fromEntries([...depths.map(core),...depths.map(view),mark].map(k=>[k,null]));
  await inject(v,{...full,...blank});await log(v);await check(v);await shot('orphan');
  // Repair a damaged view. This can restore readiness but must not revive
  // the previous verdict automatically, even if the marker is still valid.
  const k=view(6),bad=change(k,{modes:['light']});
  await inject(v,{...full,[k]:bad});await archive(v);
  await review(v,6,'repair');await check(v,depths,depths,peak);
  assert.equal(await stored(page,k+':damaged'),bad);
  assert.equal(await stored(page,verdict),null);
  assert.equal(await stored(page,verdict+':damaged'),full[verdict]);
  await confirm(v);await check(v,depths,depths,peak,true);
  assert.notEqual(await stored(page,verdict),full[verdict]);await unchanged(page);
  await shot('repaired');await markDepth(v,0);
  await check(v,depths,depths,0);assert.equal(await stored(page,verdict),null);
  assert.match(await confirm(v),/比较.*暗场/);
  await markDepth(v,peak);await confirm(v);await check(v,depths,depths,peak,true);
  await hit('#close');await v.step(3);assert.equal(+(await state()).tp,33);
}
async function withdrawal(v){
  const {page,step,shot,state,hit}=v;
  const full=complete();
  await page.setViewportSize(wide);await inject(v,full);await log(v);
  await check(v,depths,depths,peak,true);
  const opening=page.waitForEvent('popup');
  await page.evaluate(()=>{window.open(location.href,'_blank')});
  const peer=await opening;
  peer.on('pageerror',e=>v.report.errors.push(e.stack));
  peer.on('console',m=>{if(m.type()==='error')v.report.errors.push(m.text())});
  async function change(k,value){
    // The other tab's storage event uses the browser task queue, not our
    // simulated clock. Advance the HUD only once delivery has been observed.
    await page.evaluate(([key,next])=>{
      window.iceChange=new Promise(resolve=>{
        const receive=e=>{
          if(e.key!==key||e.newValue!==next)return;
          window.removeEventListener('storage',receive);
          resolve(true);
        };
        window.addEventListener('storage',receive);
      });
    },[k,value]);
    await peer.evaluate(([key,next])=>{
      if(next===null)localStorage.removeItem(key);
      else localStorage.setItem(key,next);
    },[k,value]);
    await page.waitForFunction(()=>window.iceChange);
    await step(3);
    const withdrawn=value===null&&(k===field+'sample'||k===field+'section');
    assert.equal(+(await state()).tp,withdrawn?21:33);
  }
  const remove=k=>change(k,null);
  const restore=k=>change(k,full[k]);
  try{
    await peer.waitForLoadState('load');await step(3);await peer.keyboard.press('Escape');await step(2);
    const tick=(await state()).tick;
    const minus=d=>depths.filter(n=>n!==d);
    for(const [name,k,cores,views,marked,reason] of [
      ['surface',core(0),minus(0),minus(0),peak,/取样.*0/],
      ['marked',core(peak),minus(peak),minus(peak),null,/取样.*10/],
      ['picture',view(peak),depths,minus(peak),null,/复查.*10/],
      ['pin',mark,depths,depths,null,/标记/],
      ['sample',field+'sample',[],[],null,/层冰台/],
      ['section',field+'section',[],[],null,/层冰台/]
    ]){
      await remove(k);await check(v,cores,views,marked);
      assert.match(await confirm(v),reason);assert.equal((await state()).tick,tick);
      await shot('no-'+name);await restore(k);
      await check(v,depths,depths,peak,true);
      assert.equal(await stored(page,verdict),full[verdict]);await unchanged(page);
    }
    // Withdraw a sample between adjusting the light and pressing record.
    await remove(view(3));await select(v,3);await hit(dark);
    assert.ok(await page.locator(read).isEnabled());
    await peer.evaluate(()=>localStorage.setItem('astra:discovery:1:see:blue',
      JSON.stringify({type:'see',id:'blue',key:'see:blue',points:0})));await step(3);
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.iceLight),'dark');
    assert.ok(await page.locator(read).isEnabled());
    await remove(core(3));assert.ok(await page.locator(read).isDisabled());
    await check(v,minus(3),minus(3),peak);await shot('slide-withdrawn');
    assert.equal(await stored(page,view(3)),null);
    await restore(core(3));await check(v,depths,minus(3),peak);
    await restore(view(3));await check(v,depths,depths,peak,true);
    assert.equal((await state()).tick,tick);await unchanged(page);await shot('restored');
  }finally{await peer.close()}
}

async function compact(v){
  const {page,step,state,report,shot,until}=v;
  let insets={top:9,right:35,bottom:23,left:44};
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await page.setViewportSize({width:640,height:320});
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await inject(v,old);
  report.touch={simulated:true,viewport:page.viewportSize(),insets};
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
  await tap('#pause');await tap('#safeReturn');await step(2);
  assert.equal((await state()).landed,'drift');
  await tap('#deployRover');await until(s=>s.roverPhase==='drive',60,2);await step(2);
  const car=await state();assert.equal(car.fieldSite,'drift:4');assert.equal(car.fieldPaired,'true');
  await tap('#roverLog');await tap('#bookIce');await check(v);
  for(const depth of depths)await collect(hand,depth);
  await check(v,depths);await tap('#iceOrigin summary');await page.locator('#iceOrigin').scrollIntoViewIfNeeded();await shot('five-cuts');
  await tap('#close');await step(2);assert.equal((await state()).roverDistance,car.roverDistance);
  await tap('#roverDock');await until(s=>!s.rover,100,2);await step(2);
  await tap('#pause');await tap('#guideLab');await tap('[data-tab=archive]');await tap('#openIce');
  const paused=await state();assert.equal(paused.paused,'true');
  await review(hand,0,'surface');await markDepth(hand,0);
  assert.match(await confirm(hand),/复查/);await shot('missing-deep');
  for(const d of [14,6,3,peak])await review(hand,d,d===peak?'deep':'');
  await check(hand,depths,depths,0);assert.match(await confirm(hand),/比较.*暗场/);
  await markDepth(hand,peak);await confirm(hand);await check(hand,depths,depths,peak,true);
  await page.locator('#icePeak').scrollIntoViewIfNeeded();await shot('verified');
  assert.ok(await page.locator('#close').evaluate(e=>{
    const r=e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),'close must remain reachable after scrolling');
  assert.equal((await state()).tick,paused.tick);await unchanged(page);
  await tap('#close');await step(3);
  const end=await state();assert.equal(+end.tp,33);assert.equal(end.paused,'false');assert.equal(+end.throttle,0);
  await page.reload();await step(3);await tap('#pause');await tap('#log');await tap('#bookIce');
  await check(hand,depths,depths,peak,true);await unchanged(page);
  await shot('reloaded');
  const keys=await allIce(page),records=await saved(page,keys),tick=(await state()).tick;
  report.touch.rotations=[];
  for(const [name,width,height,safe] of [
    ['portrait',390,844,{top:47,right:0,bottom:34,left:0}],
    ['landscape',844,390,{top:9,right:35,bottom:23,left:44}]
  ]){
    insets=safe;await page.setViewportSize({width,height});
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});await step(3);
    report.touch.rotations.push({width,height,insets});
    await check(hand,depths,depths,peak,true);
    await select(hand,peak);await tap(dark);assert.ok(await page.locator(read).isDisabled());
    const lens=page.locator('#iceView');await lens.evaluate(e=>e.scrollIntoView({block:'center'}));
    assert.equal(await lens.getAttribute('data-mode'),'dark');
    assert.ok(await lens.evaluate(e=>{
      const r=e.getBoundingClientRect(),x=r.x+r.width/2;
      return [r.top+5,r.bottom-5].every(y=>e.contains(document.elementFromPoint(x,y)));
    }),'rotated view is cropped');
    await shot(name);
    assert.equal((await state()).tick,tick);
    assert.deepEqual(await saved(page,keys),records);await unchanged(page);
  }
  await tap('#close');
  report.touch.taps=report.controls.filter(row=>row[0]==='touch').length;
}
await replay('ice',{skipped,legacy,expedition,integrity,withdrawal,'compact-offline':compact,'cross-offline':crossOffline});
