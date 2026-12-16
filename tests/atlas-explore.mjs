import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chartCode,chooseStar,markStar} from './itineraries.mjs';
import {replay} from './voyage.mjs';
import {bodies} from '../src/catalog.mjs';
import {fieldSites} from '../src/field-research.mjs';

const desktop={width:1476,height:1097};
const wide={width:844,height:390,top:9,right:35,bottom:23,left:44};
const compact={...wide,width:640,height:320};
const portrait={width:390,height:844,top:47,right:0,bottom:34,left:0};
const ledger=JSON.parse(readFileSync(new URL('fixtures/v023-ledger.json',import.meta.url))).records;
const ice=JSON.parse(readFileSync(new URL('fixtures/v023-ice.json',import.meta.url)));
const old=Object.fromEntries(Object.entries(ledger).map(([k,v])=>[k,JSON.stringify(v)]));
async function legacy({page,step,state},records=old,tp=127){
  await page.evaluate(entries=>Object.assign(localStorage,entries),records);
  await page.reload();await step(2);
  assert.equal(+(await state()).tp,tp);
}
async function resize({page,step},{width,height,...insets},cdp){
  await page.setViewportSize({width,height});
  if(cdp)await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets});
  await step(3);
}
async function ochre(v){
  const {plan,down,up,until,state,step,key,page}=v;
  await plan('ochre','land');await down('g');
  await until(s=>s.landed==='ochre',1100,4);await up('g');await step(4);
  assert.equal(+(await state()).recoveries,0);
  await key('m');await step();
  if((await state()).pin!=='ochre'){
    await markStar(page,'ochre',v.hit);await step(2);
    assert.equal((await state()).pin,'ochre');
    await key('m');await step();
  }
  await resize(v,desktop);
}
async function record(v,name){
  const {report,page,shot}=v;
  report.maps??={};
  report.maps[name]=await page.locator('#starNodes button[data-body]').evaluateAll(list=>list.map(el=>{
    const r=el.getBoundingClientRect(),label=el.firstElementChild.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    return {id:el.dataset.body,x,y,hit:el.contains(document.elementFromPoint(x,y)),veiled:el.dataset.veiled,
      label:[label.left,label.top,label.right,label.bottom],hitLabel:el.contains(document.elementFromPoint(label.x+label.width/2,label.y+label.height/2)),
      visible:getComputedStyle(el.firstElementChild).visibility==='visible'};
  }));
  await shot(name);
  assert.equal(report.maps[name].length,7);
  for(const node of report.maps[name]){
    assert.ok(node.hit,name+' '+node.id+' marker occluded');
    assert.ok(node.visible&&node.hitLabel,name+' '+node.id+' label occluded');
  }
}

const marker=id=>'#starNodes [data-body="'+id+'"]';
const row=id=>'#starDestinations [data-destination="'+id+'"]';
const site=key=>'#starSites [data-site-preview="'+key+'"]';
const storage=page=>page.evaluate(()=>({...localStorage}));
const fog=page=>page.locator('#starFog').getAttribute('aria-pressed');
const scale=async page=>Number(await page.locator('#chart').getAttribute('data-scale'));
const destinations=page=>page.locator('#starDestinations [data-destination]').evaluateAll(els=>els.map(e=>e.dataset.destination));
async function guide(page,open){
  assert.equal(await page.locator('#starGuide').getAttribute('aria-expanded'),String(open));
  assert.equal(await page.locator('#starDestinations').isVisible(),open);
}
async function open(v){
  await resize(v,desktop);
  await v.key('m');await v.step(2);await guide(v.page,true);
  assert.equal(await v.page.locator('#chart').getAttribute('data-mode'),'global');
  assert.equal(await v.page.locator('#starNodes [data-body]').count(),new Set(bodies.map(b=>b.group)).size);
}
async function anonymous(page){
  const visible=await page.locator('#atlas').evaluate(e=>e.innerText+' '+
    Array.from(e.querySelectorAll('[aria-label],[title]'),el=>el.getAttribute('aria-label')+' '+el.title).join(' '));
  for(const {name} of [...bodies,...fieldSites])assert.ok(!visible.includes(name),'disclosed '+name);
}
async function unchanged(v,before){
  const now=await v.state();
  assert.equal(now.paused,'true');
  for(const key of ['tp','pin','tick','yaw','zoom','x','y','z','vx','vy','vz','landed','plan','piloting','throttle','recoveries']){
    assert.equal(now[key],before[key],key+' changed while browsing');
  }
}
async function choose(v,id){
  const {page,hit,step}=v;
  if(await page.locator('#starDestinations').isHidden())await hit('#starGuide');
  await guide(page,true);await hit(row(id));await step();
  await guide(page,false);
  assert.equal(await page.locator('#starCard:visible').getAttribute('data-body'),id);
}
async function preview(v,key){
  const before=await v.state(),{page,step,hit}=v;
  const {id,name}=fieldSites.find(s=>s.key===key);
  await hit(site(key));await step(3);
  assert.equal(await page.locator('#panel').getAttribute('data-section'),'planner');
  assert.equal(await page.locator('#destinations [data-id="'+id+'"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#landingSite').inputValue(),name);
  await unchanged(v,before);
}
async function zoom(v){
  const {page,hit,step}=v,global=await scale(page);
  await hit('#localMap');await step();
  assert.ok(await scale(page)>global*1.45);
  assert.equal(await page.locator('#chart').getAttribute('data-mode'),'local');
  await hit('#globalMap');await step();assert.equal(await scale(page),global);
}

async function routes(v){
  const {page,hit,step,shot}=v,before=await v.state();
  await hit('#starDestinations .moreRoutes');await step();
  assert.equal(await page.locator('#panel').getAttribute('data-section'),'routes');
  assert.ok(await page.locator('#routeCanvas').isVisible());
  await shot('other-systems');await hit('#routeBack');await step();
  assert.equal(await page.locator('#panel').getAttribute('data-section'),'atlas');
  await unchanged(v,before);
}

async function fresh(v){
  const {page,state,hit,key,step,shot}=v;
  await open(v);await record(v,'new');
  assert.equal(await fog(page),'true');
  const before=await state(),saved=await storage(page);
  const target=page.locator(marker('ochre'));
  assert.equal(await target.getAttribute('data-veiled'),'true');
  // Check that toggling changes the actual rendering on the same target.
  const pixels=()=>target.evaluate(el=>{
    const c=document.querySelector('#chart'),b=el.getBoundingClientRect();
    const x=(b.x+b.width/2)*c.width/c.clientWidth,y=(b.y+b.height/2)*c.height/c.clientHeight;
    return Array.from(c.getContext('2d').getImageData(x-12,y-12,24,24).data);
  });
  const covered=await pixels();
  await anonymous(page);
  await hit('#starFog');await step();assert.equal(await fog(page),'false');
  assert.equal(await page.locator('#starNodes [data-veiled=false]').count(),7);
  const uncovered=await pixels();
  assert.ok(covered.some((n,i)=>Math.abs(n-uncovered[i])>30));
  await anonymous(page);await shot('clear');
  assert.doesNotMatch(await page.locator(row('blue')).innerText(),/进入范围/);
  await hit('#starFog');await step();assert.equal(await fog(page),'true');
  assert.deepEqual(await pixels(),covered,'redrawing the chart must not accumulate opacity');
  await hit('#starFog');await step();await unchanged(v,before);
  assert.deepEqual(await storage(page),saved);
  await key('Escape');await step();await open(v);assert.equal(await fog(page),'false');
  await key('Escape');await step();await page.reload();await step(2);await open(v);
  assert.equal(await fog(page),'true');
  const first=(await destinations(page))[0];assert.ok(first);
  await choose(v,first);
  assert.equal(await page.locator('#starName').innerText(),chartCode(first));
  assert.equal(await page.locator('#starSites [data-site-preview]').count(),0);
  await anonymous(page);await shot('unknown');
  await zoom(v);await guide(page,true);
  await page.locator('#starFilter').selectOption('landable');await step();
  assert.equal(await page.locator('#starDestinations [data-destination]:visible').count(),0);
  assert.equal(await page.locator('#starNodes button').count(),0);
  assert.equal(+(await state()).tp,0);
  await hit('#close');await resize(v,{width:640,height:360});
  // Approach without scanning. Inside scan range the image can be seen, but
  // the instrument has not yet established a name or any landing sites.
  await v.point('blue');await step(26,'Shift');await step(28,'x');
  assert.equal((await state()).focus,'blue');await open(v);
  assert.equal(await page.locator(marker('blue')).getAttribute('data-veiled'),'false');
  await chooseStar(page,'blue',hit);await anonymous(page);await shot('within-range');
  assert.equal(await page.locator('#starSites [data-site-preview]').count(),0);
  await hit('#close');await step(10,'f');await step();
  assert.equal((await state()).tp,'4');await open(v);
  assert.equal((await destinations(page))[0],'blue');await choose(v,'blue');
  assert.equal(await page.locator('#starName').innerText(),'沧蓝星');
  assert.equal(await page.locator('#starSites [data-site-preview]').count(),3);
  await shot('scanned');await preview(v,'blue:2');
  await page.reload();await step(2);await open(v);
  assert.equal((await state()).tp,'4');
  await routes(v);await guide(page,true);
  assert.equal(await page.locator(marker('blue')).getAttribute('data-veiled'),'false');
  assert.equal(await page.locator(marker('ochre')).getAttribute('data-veiled'),'true');
}

// Start from one real landing record without the scan or the legacy scan mirror.
async function partial(v){
  const k='astra:discovery:1:land:drift';
  await legacy(v,{[k]:ice[k]},8);await open(v);
  const {page}=v,ids=await destinations(page);
  assert.equal(await page.locator(marker('drift')).getAttribute('data-veiled'),'false');
  assert.equal(await page.locator(marker('ochre')).getAttribute('data-veiled'),'true');
  assert.equal(ids[0],'drift');assert.ok(ids.length>1);
  await record(v,'landed-only');await choose(v,'drift');await preview(v,'drift:4');
  assert.equal((await storage(page))[k],ice[k]);await v.shot('plateau');
}

async function known(v){
  const {page,hit,key,state,step,until,shot}=v;
  await legacy(v);await open(v);await record(v,'catalogue');
  const before=await state();
  assert.equal(await fog(page),'true');
  assert.equal(await page.locator('#starNodes [data-veiled=false]').count(),7);
  assert.deepEqual((await destinations(page)).sort(),['blue','drift','ochre']);
  for(const id of ['ochre','drift','blue']){
    await choose(v,id);
    const names=await page.locator('#starSites').innerText();
    for(const s of fieldSites.filter(s=>s.id===id)){
      assert.ok(names.includes(s.name));assert.ok(await page.locator(site(s.key)).isEnabled());
    }
    if(id!=='blue')await hit('#globalMap');
  }
  await shot('islands');await preview(v,'blue:2');await shot('island-preview');
  await unchanged(v,before);
  const stored=await storage(page);
  for(const [k,value] of Object.entries(old)){
    if(k.startsWith('astra:research:')||k.startsWith('astra:discovery:'))assert.equal(stored[k],value,k);
  }
  await key('Escape');await page.setViewportSize({width:640,height:360});await step(4);
  await ochre(v);await record(v,'ochre');
  // A remote landing needs liftoff. A transfer on the current world is only a preview.
  await choose(v,'blue');assert.ok(await page.locator(site('blue:2')).isDisabled());await shot('liftoff-required');
  await hit('#globalMap');await choose(v,'ochre');await preview(v,'ochre:2');await shot('transfer');
  await key('Escape');await step();await key('e');await until(s=>s.roverPhase==='drive',60,2);
  await open(v);assert.ok(await page.locator('#starDestinations .moreRoutes').isHidden());
  await choose(v,'ochre');assert.ok(await page.locator(site('ochre:2')).isDisabled());
  await shot('rover');
}

async function touch(v){
  const {page,step,report,shot,state}=v;
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await legacy(v);
  report.touch={simulated:true,portrait,wide,compact};
  for(const [name,box] of Object.entries({portrait,wide,compact})){
    const tap=async selector=>{
      const button=page.locator(selector);
      await button.scrollIntoViewIfNeeded();
      const rect=await button.evaluate((e,safe)=>{
        const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        return {x,y,w:r.width,h:r.height,hit:e.contains(document.elementFromPoint(x,y)),
          safe:r.left>=safe.left-.5&&r.top>=safe.top-.5&&r.right<=innerWidth-safe.right+.5&&r.bottom<=innerHeight-safe.bottom+.5};
      },box);
      report.controls.push(['touch',selector,rect]);
      assert.ok(rect.hit&&rect.safe&&rect.w>=32&&rect.h>=32,selector+' unreachable '+JSON.stringify(rect));
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x,y:rect.y,id:1}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(2);
    };
    const hand={...v,hit:tap};
    const before=page.viewportSize();
    await resize(v,box,cdp);
    if((before.width>before.height)!==(box.width>box.height)){
      const stopped=await state();
      assert.equal(stopped.paused,'true');
      assert.equal(stopped.throttle,'0');
      await step(2);
      assert.equal((await state()).tick,stopped.tick);
      await tap('#close');
      assert.equal((await state()).paused,'false');
    }
    await tap('#pause');await tap('#map');await record(v,name);
    const paused=await state();
    assert.ok(await page.locator('#panel').evaluate(el=>el.scrollHeight<=el.clientHeight+1));
    await guide(page,false);
    await tap('#starFog');assert.equal(await fog(page),'false');
    await tap('#starFog');assert.equal(await fog(page),'true');
    await zoom(hand);await guide(page,false);
    // The old short landscape map dispatched a tap on this centre to the black hole.
    await tap(marker('blue'));
    assert.equal(await page.locator('#starCard:visible').getAttribute('data-body'),'blue');
    await tap('#globalMap');
    await tap('#starGuide');await guide(page,true);await shot(name+'-destinations');
    await choose(hand,'blue');await shot(name+'-sites');
    if(name==='compact'){
      await resize(v,portrait,cdp);await shot('rotated');await resize(v,box,cdp);
      assert.equal(await page.locator('#starCard:visible').getAttribute('data-body'),'blue');
    }
    await preview(hand,'blue:2');await shot(name+'-preview');await unchanged(v,paused);
    if(name==='compact'){
      await page.locator('#landingSite').scrollIntoViewIfNeeded();await shot('compact-landing-site');
    }
    await tap('#close');
    if(name==='compact'){
      await tap('#pause');await tap('#map');await tap('#starGuide');await routes(hand);
      await guide(page,false);await tap('#close');
    }
  }
}
await replay('atlas-explore',{fresh,partial,'touch-offline':touch,known});
