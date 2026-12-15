// W6–W9. Both voyages start from empty profiles. Only the separate visibility
// cases use old saves or an isolated approach point. Never supply TP or results.
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {Vector3,Quaternion} from 'three';
import {flightGalaxy,flightSystems,layoutId} from '../src/catalog.mjs';
import {satelliteFieldSites} from '../src/field-research.mjs';
import {replay,pos,speed} from './voyage.mjs';

const body=id=>flightGalaxy.find(b=>b.id===id);
const port=id=>flightSystems.find(s=>s.id===id);
const gold=body('gold'),primary=body(gold.parent);
const distance=(s,b)=>pos(s).distanceTo(new Vector3(...b.position));
const node=t=>'[data-tech="'+t+'"]';
const world=id=>'[data-satellite="'+id+'"]';
const signal=id=>'[data-gx="'+id+'"]';
const target=id=>'#destinations [data-id="'+id+'"]';
const stop=id=>'[data-stop="'+id+'"]';
const sites=id=>satelliteFieldSites.filter(site=>site.id===id);
const hidden=/金曜星|镜金原|晶簇峡谷|金尘海|ASTR-022/;
const show=async({page,step},width=1360,height=820)=>{await page.setViewportSize({width,height});await step(3)};
const small=v=>show(v,640,360);
const stored=(v,key)=>v.page.evaluate(k=>localStorage.getItem(k),key);
const save=async(v,items)=>{
  await v.page.evaluate(obj=>{for(const [k,item] of Object.entries(obj))localStorage.setItem(k,JSON.stringify(item))},items);
  await v.page.reload();await v.step(3);
};
const old=()=>JSON.parse(readFileSync(new URL('./fixtures/v0243-ready.json',import.meta.url),'utf8')).records;
function pilot(v){
  v.report.offlineBytes=statSync(new URL('../offline/ASTRA.html',import.meta.url)).size;
  return {...v,q:s=>v.page.locator(s),press:async k=>{await v.key(k);await v.step(2)},
    click:async selector=>{await v.hit(selector);await v.step(2)}};
}
async function balance({state,report},event,expected,recoveries=0){
  const s=await state();
  (report.ledger??=[]).push({event,tick:+s.tick,system:s.system,landed:s.landed,balance:+s.tp});
  assert.equal(+s.tp,expected,event);
  assert.equal(+s.recoveries,recoveries,event);
}
async function pay({q,click},tech,price){
  const read=async()=>+(await q('#labBalance').innerText());
  const before=await read();
  await click(node(tech));
  assert.ok(await q('#labAction').isEnabled(),tech+' unavailable with '+before+' TP');
  await click('#labAction');await click('#labCancel');
  assert.equal(await read(),before);
  await click('#labAction');await click('#labAction');
  if(['E1','D1'].includes(tech))assert.match(await q(node(tech)).innerText(),/已安装/);
  else await q(node(tech)+'[data-owned=true]').waitFor({timeout:8000});
  assert.equal(await read(),before-price);
}
async function pick(v,id){
  await v.press('2');await v.q('#galaxyPicker').selectOption(id);await v.step(2);
  assert.equal(await v.q('#galaxyDetail').getAttribute('data-key'),id);
}
async function fit({q,click},id){
  const stage=()=>q('#galaxyDetail').getAttribute('data-stage');
  assert.equal(await q('#galaxyDetail').getAttribute('data-key'),id);
  assert.equal(await stage(),'anomaly');
  await click('#galaxyObserve');assert.equal(await stage(),'candidate');
  assert.ok(await q('#galaxyTravel').isHidden());
  await click('#galaxyObserve');assert.equal(await stage(),'located');
}
async function travel(v,id,scene,pin=port(id).planet){
  const {q,click,step,shot,until,press,state}=v;
  const before=await state();
  // If the body blocks the chord, wait in orbit for a clear departure.
  for(let i=0;await q('#galaxyTravel').isDisabled();i++){
    assert.ok(i<32,'departure blocked: '+await q('#galaxyNotice').innerText());
    await press('2');await step(40);await pick(v,id);
  }
  if(pin!==port(id).planet)await click(world(pin));
  await click('#galaxyTravel');await small(v);await step(pin===primary.id&&before.system===id?3:38);
  const flight=await shot(scene+'-burn');
  assert.equal(flight.destination,id);
  assert.equal(flight.plan,'transit');assert.ok(speed(flight)>(before.system===id?1:150));
  await until(s=>s.cruisePhase==='arrived',900,4);await step(3);
  const end=await shot(scene+'-arrival');
  assert.equal(end.system,id);assert.equal(end.pin,pin);
  assert.ok(distance(end,port(id))<.06);assert.ok(speed(end)<.01);
  assert.equal(+end.recoveries,0);assert.equal(end.landed,'');
  assert.equal(+end.tp,+before.tp);
  await press('j');assert.ok(!(await state()).plan);
}

// Same camera thresholds and 25 ms sampling window as landing-continuity.
async function handoff(v){
  const {state,until,page,report,shot}=v;
  const frames=report.handoff=[];
  const eye=s=>new Vector3().fromArray(s.eye.split(',').map(Number));
  const view=s=>new Quaternion().fromArray(s.attitude.split(',').map(Number));
  const offset=s=>eye(s).sub(pos(s));
  let prev=await until(s=>distance(s,gold)-gold.radius<2.25,440);
  let shared=false,landed=null,near=false;
  for(let n=0;n<240;n++){
    await page.clock.fastForward(25);
    const s=await state();
    const row={tick:+s.tick,position:pos(s).toArray(),eye:eye(s).toArray(),
      speed:speed(s),weight:+s.groundWeight,fov:+s.fov,contact:s.contact,
      offsetStep:offset(s).distanceTo(offset(prev)),turn:view(s).angleTo(view(prev))*180/Math.PI,
      fovStep:Math.abs(+s.fov-+prev.fov),stage:s.reentry,
      opacity:await page.locator('#space').evaluate(c=>+getComputedStyle(c).opacity)};
    frames.push(row);
    assert.equal(+s.tick-+prev.tick,3);assert.equal(+s.recoveries,0);
    assert.ok(row.weight>=+prev.groundWeight-1e-6&&row.weight<=1,'blend reversed');
    assert.equal(row.opacity,1);assert.equal(row.stage,'');
    if(n===0)await shot('approach');
    if(shared)assert.equal(s.groundedView,'true');
    if(!shared&&s.groundedView==='true'){await shot('handoff');shared=true}
    if(!near&&row.weight>=.5){await shot('flare');near=true}
    if(landed===null&&s.landed){
      landed=n;report.touchdownTick=row.tick;
      assert.equal(s.contactBody,'gold');assert.equal(s.contact,'land');
      assert.ok(row.offsetStep<.005&&row.turn<1&&row.fovStep<.2,'abrupt touchdown');
      await shot('touchdown');
    }
    if(landed!==null){
      assert.equal(s.landed,'gold');assert.equal(row.speed,0);assert.equal(row.weight,1);
      if(n-landed===18)break;
    }
    prev=s;
  }
  assert.ok(shared&&near&&landed!==null);
  assert.equal(frames.at(-1).tick,report.touchdownTick+18*3);
  const peak=k=>Math.max(...frames.map(r=>r[k]));
  report.peak={offsetStep:peak('offsetStep'),turn:peak('turn'),fovStep:peak('fovStep')};
  assert.ok(report.peak.offsetStep<.025&&report.peak.turn<5&&report.peak.fovStep<1,JSON.stringify(report.peak));
  await shot('settled');
}

async function collect(v,site,name,expected,{first=false,continuity=false,sectionFirst=false}={}){
  const {q,press,key,click,until,state,step,shot}=v,id=site.id;
  await show(v);
  const before=await state();
  await press('m');
  if(await q('#starDestinations').isHidden())await click('#starGuide');
  await click('[data-destination="'+id+'"]');
  if(first)await shot(name+'-chart');
  await click('[data-site-preview="'+site.key+'"]');
  assert.equal(await q('#landingSite').inputValue(),site.name);
  assert.equal((await state()).landed,before.landed);
  assert.ok(await q('#landStart').isEnabled());
  await click('#modes [data-mode=explore]');await click('#landStart');await small(v);
  if(before.landed)await until(s=>!s.landed,32);
  if(continuity)await handoff(v);
  else await until(s=>s.landed===id,640,3);
  await step(6);
  if(first){await step(12,'f');await step(2);await balance(v,name+' landed and scanned',expected-(id==='shoal'?17:0))}
  await key('e');await until(s=>s.roverPhase==='drive',70,2);await step(3);
  assert.equal((await state()).fieldSite,site.key);
  if(id==='gold'){await press('h');await shot(name+'-terrain');await press('h')}
  if(sectionFirst)await press('n');
  await step(23,'f');await step(2);
  if(!sectionFirst)await press('n');
  const measured=await shot(name+'-pair');
  assert.equal(measured.fieldSampled,'true');assert.equal(measured.fieldPaired,'true');
  await balance(v,name+' paired',expected);
  await key('y');await until(s=>!s.rover,320,3);await step(3);
}

async function orbit(v,id,height,scene){
  const {q,press,click,step,until,shot,report,state}=v;
  await show(v);await press('o');
  if(await q(target(id)).getAttribute('aria-pressed')!=='true')await click(target(id));
  await click('#modes [data-mode=explore]');
  const slider=q('#height');await slider.focus();await press('Home');
  for(let j=0;j<(height-1)*2;j++)await v.key('ArrowRight');
  assert.equal(+await slider.inputValue(),height);
  await click('#orbitStart');await small(v);
  await until(s=>!s.landed&&s.stable==='true',650,3);
  await step(8);
  const s=await shot(scene+'-stable');
  assert.equal(s.destination,id);assert.equal(+s.recoveries,0);
  assert.ok(Math.abs(distance(s,body(id))-body(id).radius-height)<.1);
  await press('j');await step(42);
  const glide=await state();
  assert.equal(glide.plan,'');assert.equal(glide.piloting,'false');assert.equal(+glide.accel,0);
  const r=pos(glide).sub(new Vector3(...body(id).position));
  const vel=new Vector3(+glide.vx,+glide.vy,+glide.vz);
  const mu=r.clone().cross(vel).lengthSq()/r.length();
  (report.orbits??=[]).push({scene,id,tick:+glide.tick,height,r:r.length(),mu,position:pos(glide).toArray(),velocity:vel.toArray()});
  assert.ok(Math.abs(mu/body(id).mu-1)<.01);
}

async function start(v,off){
  const {q,press,click,shot,page,step,report}=v;
  report.quality=off?'low':'high';
  const url=new URL(page.url());
  if(url.searchParams.get('quality')!==report.quality){
    url.searchParams.set('quality',report.quality);await page.goto(url.href);await step(3);
  }
  await show(v);await click('#quietFlight');await balance(v,'empty',0);
  assert.equal((await v.state()).sound,'false');
  await press('2');assert.equal(await q(signal('gx04')).count(),0);
  await click(signal('gx03'));await fit(v,'gx03');
  await travel(v,'gx03','first');
  const stops=sites('shoal');
  for(const [i,site] of stops.slice(0,off?1:3).entries()){
    await collect(v,site,'shoal-'+site.kind,12+(i+1)*17,{first:!i,sectionFirst:i===1});
  }
  const balanceAfter=off?1:35;
  await show(v);await press('k');
  await click('#metalTree');await click(node('D1'));
  assert.doesNotMatch(await q('#labPage').innerText(),hidden);
  await click('#baseTree');
  await pay(v,'S1',12);await click('#deepTree');await pay(v,'S3',16);
  await shot('receiver');await click('#labExit');await balance(v,'S1 + S3',balanceAfter);
  await orbit(v,'shoal',12,'shoal-liftoff');
  await show(v);await press('m');
  if(await q('#starDestinations').isHidden())await click('#starGuide');
  assert.equal(await q(stop('gx04')+' strong').innerText(),gold.signal);
  await click(stop('gx04'));await fit(v,'gx04');
  assert.doesNotMatch(await q('#galactic').innerText(),hidden);
  assert.equal(await q(world('gold')).count(),0);
  await shot('unresolved');await travel(v,'gx04','gold');
  await balance(v,'G04 berth',balanceAfter);
  await show(v);await press('2');await click(world('gold'));
  assert.match(await q('#galaxyWorld').innerText(),/金曜星/);
  await shot('located');await click('#galaxyPlanner');
  assert.equal(await q(target('gold')).getAttribute('aria-pressed'),'true');
  assert.equal(await q('#landingSite option').count(),4);
  await click('#close');
}


const arrival='astra:arrivals:1:'+layoutId+':gx04';
async function noDiscovery(v){
  const claims=await v.page.evaluate(()=>Object.keys(localStorage).filter(k=>
    k.startsWith('astra:research:')&&/(?:^|:)gold(:|$)|:metal:/.test(k)||
    /^astra:discovery:1:(?:scan|land):gold/.test(k)));
  assert.deepEqual(claims,[],'arrival must not fabricate new observations');
}
async function visibility(v,stage,{signalVisible=false,known=false,local=false}={}){
  const {press,q,step,click,shot}=v;
  await show(v);await press('2');
  assert.equal(await q(signal('gx04')).isVisible(),signalVisible);
  if(signalVisible){await q('#galaxyPicker').selectOption('gx04');await step(2)}
  assert.equal(await q(world('gold')).isVisible(),known);
  if(known){
    await click(world('gold'));
    assert.match(await q('#galaxyWorld').innerText(),/金曜星/);
  }else assert.doesNotMatch(await q('#galactic').innerText(),hidden);
  await shot(stage+'-galaxy');await press('2');
  await press('m');
  if(await q('#starDestinations').isHidden())await click('#starGuide');
  assert.equal(await q(stop('gx04')).isVisible(),signalVisible&&!local);
  if(signalVisible&&!local){
    const clue=await q(stop('gx04')+' strong').innerText();
    if(known)assert.match(clue,/金曜星/);
    else assert.equal(clue,gold.signal);
  }
  if(!known)assert.doesNotMatch(await q('#atlas').innerText(),hidden);
  await shot(stage+'-clue');
  for(const query of ['ASTR-022','金曜星']){
    await q('#starSearch').fill(query);await step(1);
    assert.equal(await q('#starResults [data-body=gold]').isVisible(),local&&known);
  }
  await press('Escape');if(await q('#atlas').isVisible())await press('Escape');
  await press('o');
  assert.equal(await q(target('gold')).isVisible(),local&&known);
  if(local&&known){
    await click(target('gold'));assert.equal(await q('#landingSite option').count(),4);
    await shot(stage+'-planner');
  }
  await click('#close');await press('k');await click('[data-tab=archive]');
  assert.equal(await q('#openGold').isVisible(),known);
  if(!known)assert.doesNotMatch(await q('#labPage').innerText(),hidden);
  else{
    await click('#openGold');await click('[data-metal=gold]');
    await desk(v,false,false,0);
    assert.equal(await q('[data-metal=shoal]').count(),0);
    assert.doesNotMatch(await q('#goldDesk').innerText(),/砾舟/);
    await shot(stage+'-desk');
  }
  await click('#labExit');await noDiscovery(v);
}
async function legacy(v){
  await save(v,{[arrival]:port('gx04').position});
  await visibility(v,'arrival',{signalVisible:true,known:true});
  await balance(v,'legacy G04 with no scan',0);
}
async function infrared(v){
  const {press,click,q,shot}=v;
  await save(v,old());await balance(v,'legacy v0.24.3',111);
  await visibility(v,'S3',{signalVisible:true});
  await pick(v,'gx04');await fit(v,'gx04');await press('2');
  await visibility(v,'S3-fitted',{signalVisible:true});
  await balance(v,'free fitting',111);
  await press('m');await click('#deepSky');
  for(const band of ['visible','ir']){
    await click('[data-sky=cinder]');await click('[data-band='+band+']');await click('#deepObserve');
  }
  await press('Escape');await press('k');await click('#deepTree');await pay(v,'S4',20);await click('#labExit');
  await visibility(v,'S4-fitted',{signalVisible:true,known:true});
  await pick(v,'gx04');await click(world('gold'));
  assert.ok(await q('#galaxyTravel').isEnabled());
  await click('#galaxyTravel');await small(v);await v.step(45);
  const before=await shot('in-transit');
  assert.equal(before.plan,'transit');assert.ok(speed(before)>150);
  await press('j');await v.down('x');await v.until(s=>speed(s)<.005,120,2);await v.up('x');
  const after=await shot('taken-over');
  assert.equal(after.plan,'');assert.notEqual(after.system,'gx04');assert.ok(speed(after)<.01);
  assert.equal(after.tp,before.tp);assert.equal(+after.recoveries,0);
  assert.equal(await stored(v,arrival),null);await noDiscovery(v);
}
async function manual(v){
  const [anchor]=old()['astra:safe:1'];
  const position=[...port('gx04').position];position[2]+=690;
  await save(v,{'astra:safe:1':[{...anchor,position,velocity:[0,0,0],bodyId:null}]});
  await v.press('Escape');await v.click('#safeReturn');
  const before=await v.shot('manual-start');
  assert.ok(pos(before).distanceTo(new Vector3(...position))<.1);
  assert.equal(await stored(v,arrival),null);
  await v.down('Shift');await v.until(s=>distance(s,port('gx04'))<290,230,1);
  await v.up('Shift');await v.stop();
  const after=await v.shot('manual-arrival');
  assert.equal(after.plan,'');assert.ok(await stored(v,arrival));
  await visibility(v,'manual',{signalVisible:true,known:true,local:true});
  await balance(v,'independent approach',8,1);
}
async function desk({q},ready,compared,count,solved=false){
  const el=q('#goldDesk');
  assert.ok(await el.isVisible());
  for(const [k,value] of Object.entries({ready,compared,count,solved})){
    assert.equal(await el.getAttribute('data-'+k),String(value),k);
  }
}

const selectMetal=id=>'[data-metal='+id+']';
async function openDesk(v,id='gold'){
  await show(v);await v.press('k');await v.click('[data-tab=archive]');await v.click('#openGold');
  await v.click(selectMetal(id));
  assert.equal(await v.q(selectMetal(id)).getAttribute('aria-pressed'),'true');
}
async function touch(v){
  const {page,step,report}=v;
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const landscape={top:9,right:35,bottom:23,left:44};
  let insets;
  async function rotate(width,height){
    insets=width>height?landscape:{top:47,right:0,bottom:34,left:0};
    await page.setViewportSize({width,height});
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});await step(3);
    report.controls.push(['rotate',width,height,insets]);
  }
  async function tap(selector){
    const el=v.q(selector);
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
  return {rotate,tap,async end(){
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{}});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await cdp.detach();await show(v);
  }};
}
async function compare(v,off){
  const {q,shot}=v;
  const input=off?await touch(v):null;
  const click=off?input.tap:v.click;
  if(off){
    await input.rotate(640,320);await click('#pause');await click('#map');
    if(await q('#starDestinations').isHidden())await click('#starGuide');
    await click('[data-destination=gold]');
    await q('#starSatelliteStudy').scrollIntoViewIfNeeded();await shot('compact-sites');
    await click('#starSatelliteStudy');await shot('compact-desk');
    await click(selectMetal('shoal'));await click(selectMetal('gold'));
  }else await openDesk(v);
  await desk(v,true,false,0);
  for(const s of sites('gold'))assert.match(await q('[data-landing="'+s.key+'"]').innerText(),/已配对/);
  await click('[data-angle="15"]');await shot('angle-15');
  assert.equal(await q('#goldCompare').isEnabled(),false);
  if(off)await input.rotate(390,844);
  await click('[data-angle="70"]');await shot('angle-70');
  assert.match(await q('.goldBench').textContent(),/散射光/);
  await click('[data-reflect=purity]');await click('#goldCompare');
  assert.match(await q('#goldMessage').innerText(),/纯度/);
  await desk(v,true,false,0);await shot('wrong-reflection');
  if(off)await input.rotate(844,390);
  await click('[data-reflect=texture]');await click('#goldCompare');
  await desk(v,true,true,0);await shot('comparison');
  assert.match(await q('#goldMessage').innerText(),/\+8 TP/);
  await click('[data-angle="15"]');assert.equal(await q('#goldCompare').count(),0);
  await click('#goldWeigh');await desk(v,true,true,0);await shot('wrong-orbit');
  assert.ok((await q('#goldMessage').innerText()).length);
  await click('#labExit');
  if(off)await input.end();
  await balance(v,'optical comparison once',off?21:55);
}
async function equipped(v,tech,price,expected){
  await show(v);await v.press('k');await v.click('#metalTree');await pay(v,tech,price);
  await v.shot(tech+'-installed');await v.click('#labExit');await balance(v,'purchase '+tech,expected);
}
async function weigh(v,id,index,tp){
  const {click,q,shot,report}=v,scene=id+'-'+(index===1?'low':'high');
  await orbit(v,id,index===1?4:12,scene);
  await openDesk(v,id);await desk(v,true,id==='gold',index-1);
  await click('#goldWeigh');await shot(scene+'-recorded');
  await desk(v,true,id==='gold',index);
  const key='astra:research:1:metal:'+layoutId+':'+id+':'+(index===1?'a':'b');
  const raw=JSON.parse(await stored(v,key));
  assert.deepEqual(raw.frames.map(f=>f.tick-raw.frames[0].tick),[0,1,60,120,180,240,300,360]);
  const series=raw.frames.filter((_,i)=>i!==1).map(f=>{
    const r=new Vector3(...f.position).sub(new Vector3(...body(id).position));
    return r.clone().cross(new Vector3(...f.velocity)).lengthSq()/r.length();
  });
  const mu=series.toSorted((a,b)=>a-b)[3];
  assert.ok(Math.abs(mu/body(id).mu-1)<.01);
  Object.assign(report.orbits.at(-1),{raw,series,median:mu,error:Math.abs(mu/body(id).mu-1)});
  assert.ok((await q('#goldDesk').innerText()).includes(mu.toFixed(4)));
  if(index===1){
    await click('#goldWeigh');await desk(v,true,id==='gold',1);
    assert.match(await q('#goldMessage').innerText(),/高度|相差|间隔|重复/);
  }
  await click('#labExit');await balance(v,scene+' free',tp);
}
async function backlight(v){
  // Wait for the far side instead of moving the camera or editing the world.
  const center=new Vector3(...gold.position);
  const sun=new Vector3(...body(gold.lightFrom).position).sub(center).normalize();
  const phase=s=>pos(s).sub(center).normalize().dot(sun);
  await small(v);await v.until(s=>phase(s)<-.66,1800,18);
  await show(v,960,540);await v.press('m');await v.q('#starSearch').fill('ASTR-022');
  await v.click('#starResults [data-body=gold]');await v.click('#starMark');
  await v.press('b');await v.step(32);await v.press('h');
  const s=await v.shot('backlight');await v.press('h');
  v.report.lightDot=phase(s);assert.ok(v.report.lightDot<-.6);
  assert.equal(s.pin,'gold');assert.equal(+s.recoveries,0);
}
async function study(v){
  const {q,click,shot,press,step}=v;
  await equipped(v,'E1',20,35);await openDesk(v);
  await click('#goldElement');await shot('spectra');
  assert.match(await q('#goldMessage').innerText(),/\+4 TP/);
  await click('#labExit');await balance(v,'gold E1',39);
  await weigh(v,'gold',1,39);await weigh(v,'gold',2,39);
  await openDesk(v);await click('[data-buy=D1]');
  assert.ok(await q('#labAction').isDisabled());
  await shot('one-short');await click('#labExit');await balance(v,'insufficient D1',39);
  await backlight(v);await pick(v,'gx04');await travel(v,'gx04','nearby');
  await press('b');await v.until(s=>s.focus===primary.id,70);
  await step(16,'f');await step(2);await shot('giant-scan');
  await balance(v,'first scan of '+primary.id,43);
  await equipped(v,'D1',40,3);await openDesk(v);await click('#goldDensity');
  await shot('density');assert.match(await q('#goldMessage').innerText(),/\+4 TP/);
  await click('#labExit');await balance(v,'gold D1',7);
}
async function trip(v,off){
  const {q,press,step,page,shot,click}=v;
  await start(v,off);
  for(const [i,s] of sites('gold').entries()){
    await collect(v,s,'gold-'+s.kind,off?13:47,{first:!i,continuity:!i,sectionFirst:i===1});
    if(!i){
      await openDesk(v);await desk(v,false,false,0);await click('[data-angle="15"]');
      assert.match(await q('#goldMessage').innerText(),/三处/);
      await shot('incomplete');await click('#labExit');
    }
  }
  await step(18);await press('Escape');
  const surface=await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('astra:')));
  await press('Escape');
  await compare(v,off);
  if(off){await orbit(v,'gold',12,'basic-liftoff');await backlight(v)}
  else await study(v);
  await show(v);await pick(v,'gx03');await travel(v,'gx03','return','shoal');
  if(!off){
    await weigh(v,'shoal',1,7);await weigh(v,'shoal',2,7);
    await openDesk(v,'shoal');await click('#goldElement');await click('#goldDensity');
    assert.match(await q('#goldDesk').innerText(),/相对密度/);
    await shot('reference');await click('#labExit');await balance(v,'second body, no repeat reward',7);
  }
  await show(v);await pick(v,'gx04');await travel(v,'gx04','revisit','gold');
  await openDesk(v);await desk(v,true,true,off?0:2);
  if(!off){
    for(const [choice,reason] of [['whole',/平均值/],['coating',/断口/]]){
      await click('[data-explain='+choice+']');await click('#goldVerify');
      assert.match(await q('#goldMessage').innerText(),reason);
      await desk(v,true,true,2);await shot('counter-'+choice);
    }
    await click('[data-explain=surface]');await click('#goldVerify');await desk(v,true,true,2,true);
    assert.match(await q('#goldConclusion').innerText(),/不能.*内部/);
  }else{
    assert.equal(await q('#goldVerify').count(),0);
    assert.equal(await q('#goldConclusion').count(),0);
  }
  await shot('return-review');await click('#labExit');await balance(v,'revisit',off?21:7);
  await page.reload();await step(4);await openDesk(v);await desk(v,true,true,off?0:2,!off);
  await shot('restored');await click('#labExit');await balance(v,'restored',off?21:7);
  await realtime(v,surface,off);
}
// The software renderer on hosted runners needs separate budgets for
// the two full voyages. Local verification still runs all six routes.
const groups={
  visibility:{
    empty:v=>visibility(pilot(v),'no-equipment'),
    legacy:v=>legacy(pilot(v)),
    infrared:v=>infrared(pilot(v)),
    manual:v=>manual(pilot(v))
  },
  web:{web:v=>trip(pilot(v),false)},
  offline:{offline:v=>trip(pilot(v),true)}
};
const group=process.argv.find(arg=>arg.startsWith('--group='))?.slice(8);
if(group!==undefined)assert.ok(Object.hasOwn(groups,group),'Unknown gold replay group');
await replay('gold',group?groups[group]:Object.assign({},...Object.values(groups)));

// Fresh page, no test clock. Replay only the automatically saved touchdown
// from this route, then launch the rover with the keyboard and sample rAF.
async function realtime(v,records,off){
  const {report}=v;
  const page=await v.page.context().browser().newPage({viewport:{width:960,height:540},deviceScaleFactor:1});
  const errors=report.errors;
  page.on('pageerror',e=>errors.push(e.stack));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))errors.push(m.text())});
  page.on('requestfailed',r=>errors.push(r.url()));
  try{
    if(off)await page.context().setOffline(true);
    await page.goto(v.page.url());
    await page.evaluate(entries=>{for(const [k,s] of entries)localStorage.setItem(k,s)},records);
    await page.reload();await page.click('#pause');await page.click('#safeReturn');
    await page.waitForFunction(()=>{
      const d=document.querySelector('#hud').dataset;
      return d.landed==='gold'&&d.paused==='false';
    });
    await page.keyboard.press('e');
    // Verify input right away, then allow the full 4.2 simulation seconds
    // of deployment on SwiftShader. Only the subsequent drive is timed.
    await page.waitForFunction(()=>['deploy','drive'].includes(document.querySelector('#hud').dataset.roverPhase));
    await page.waitForFunction(()=>document.querySelector('#hud').dataset.roverPhase==='drive',null,{timeout:90000});
    await page.waitForTimeout(1200);
    const real=report.real=await page.evaluate(ms=>new Promise((resolve,reject)=>{
      const c=document.querySelector('#space'),gl=c.getContext('webgl2'),d=document.querySelector('#hud').dataset;
      const keys=['programs','geometries','textures','calls','materials'];
      const ranges=Object.fromEntries(keys.map(k=>[k,{min:Infinity,max:0}]));
      function capture(){
        return {tick:+d.tick,quality:d.quality,width:c.width,height:c.height,site:d.fieldSite,
          recoveries:+d.recoveries,roverPhase:d.roverPhase,sound:d.sound,heap:performance.memory?.usedJSHeapSize,
          ...Object.fromEntries(keys.map(k=>[k,+d[k]]))};
      }
      const deltas=[],wallDeltas=[],initial=capture(),start=performance.now();
      let prev,firstWall,prevWall,firstRaf;
      const timer=setTimeout(()=>reject(Error('rAF stalled')),ms*3);
      function frame(t){
        // The first vsync timestamp can predate this measurement by a
        // busy frame. Keep it, and record actual callback times separately.
        const now=performance.now();
        if(prev===undefined){firstRaf=t;firstWall=now}
        else{deltas.push(t-prev);wallDeltas.push(now-prevWall)}
        prev=t;prevWall=now;
        for(const k of keys){
          const n=+d[k],r=ranges[k];
          r.min=Math.min(r.min,n);r.max=Math.max(r.max,n);
        }
        const wallMs=now-firstWall;
        if(wallMs<ms||t-firstRaf<ms)return requestAnimationFrame(frame);
        clearTimeout(timer);
        resolve({wallMs,deltas,wallDeltas,firstDelay:firstWall-start,firstLag:firstWall-firstRaf,
          lastLag:now-t,initial,final:capture(),ranges,error:gl.getError(),lost:gl.isContextLost()});
      }
      requestAnimationFrame(frame);
    }),5000);
    const dt=real.deltas.toSorted((a,b)=>a-b),wall=real.wallDeltas.toSorted((a,b)=>a-b);
    real.fps=1000*dt.length/real.wallMs;real.rafFps=1000*dt.length/dt.reduce((a,b)=>a+b,0);
    real.median=dt[Math.floor(dt.length*.5)];real.p95=dt[Math.ceil(dt.length*.95)-1];
    real.wallP95=wall[Math.ceil(wall.length*.95)-1];
    assert.ok(Math.abs(real.wallMs-real.wallDeltas.reduce((a,b)=>a+b,0))<.01);
    for(const s of [real.initial,real.final]){
      assert.equal(s.site,'gold:4');assert.equal(s.roverPhase,'drive');assert.equal(s.quality,report.quality);
      assert.equal(s.sound,'false');assert.equal(s.recoveries,1);
    }
    for(const range of Object.values(real.ranges))assert.ok(range.min>0&&range.max>=range.min);
    assert.ok(real.final.tick>real.initial.tick);assert.equal(real.error,0);assert.equal(real.lost,false);
    const out='reports/browser/gold'+(process.argv.includes('--hardware')?'-native':'')+'/'+(off?'offline':'web');
    await page.screenshot({path:out+'/realtime.png'});assert.deepEqual(errors,[]);
    console.log(report.quality,'wall fps',real.fps,'rAF fps',real.rafFps,'p95 ms',real.p95,JSON.stringify(real.ranges));
  }finally{await page.close()}
}
