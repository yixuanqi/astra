import assert from 'node:assert/strict';
import {replay,speed,pos} from './voyage.mjs';
import {restoreArrivals} from './fixtures.mjs';
import {systems} from '../src/catalog.mjs';
import {remoteFieldSites} from '../src/field-research.mjs';
import {surfaceHeading} from '../src/rover.mjs';

const units={
  A4:{sites:['amber:2','amber:3'],cost:20,gain:16},
  C4:{sites:['prism:2','prism:3'],cost:20,gain:16},
  N4:{sites:['amber:4','prism:4'],cost:32,gain:24}
};
const node=k=>(units[k]?'#voyageNetwork ':'')+'[data-tech="'+k+'"]';
const stock=key=>'[data-refine="'+key+'"]';
const balance=async v=>Number(await v.page.locator('#labBalance').innerText());
const desktop={width:1360,height:870};

async function leg(v,id,installed){
  const {page,key,hit,shot,step,until}=v;
  const target=systems.find(s=>s.id===id);
  await key('y');await step(2);
  await hit('#routeField [data-system="'+id+'"]');
  await hit('[data-travel=explore]');
  const limits={A4:installed.includes('A4')?120:84,C4:installed.includes('C4')?80:64,
    N4:installed.includes('N4')?320:240};
  for(const k of Object.keys(units)){
    const gear=page.locator('#routeGear [data-gear="'+k+'"]');
    assert.equal(await gear.getAttribute('data-installed'),String(installed.includes(k)));
    assert.equal(parseFloat(await gear.locator('b').innerText()),limits[k]);
  }
  const start=await shot(id+'-departure');
  await hit('#travelStart');await step(12);
  const thrust=+(await v.state()).accel;
  assert.ok(Math.abs(thrust-limits.A4)<.01);
  await step(40);
  const coast=await shot(id+'-coast');
  assert.equal(coast.destination,id);
  assert.equal(coast.plan,'transit');
  const limit=limits.N4;
  assert.ok(Math.abs(speed(coast)-limit)<.1,'expected '+limit+' u/s, got '+speed(coast));
  assert.ok(Math.abs(+coast.cruiseBrake-limit*(limit*.5+24)/limits.C4)<.1);
  await until(s=>s.cruisePhase==='arrived',540,4);
  const end=await shot(id+'-arrival');
  const miss=Math.hypot(...pos(end).toArray().map((n,i)=>n-target.position[i]));
  assert.equal(end.system,id);
  assert.equal(end.pin,target.planet);
  assert.equal(+end.recoveries,0);
  assert.ok(miss<.045&&speed(end)<.01);
  v.report.legs.push({id,installed,thrust,brakeDistance:+coast.cruiseBrake,
    seconds:(end.tick-start.tick)/120,miss,speed:speed(coast)});
  await key('j');await step(3);
}

async function collect(v,id){
  const {page,key,hit,step,shot,state,until}=v;
  const start=+(await state()).tp;
  const sites=remoteFieldSites.filter(s=>s.id===id);
  assert.equal(sites.length,3);
  for(const [i,site] of sites.entries()){
    await key('o');await step(2);
    await page.locator('#landingSite').selectOption(site.name);
    await hit('#landStart');await step(2);
    if(i)await until(s=>!s.landed,40);
    await until(s=>s.landed===id,500,4);await step(4);
    if(!i){await step(12,'f');await step(2)}
    await key('e');await until(s=>s.roverPhase==='drive',70,2);await step(2);
    assert.equal((await state()).fieldSite,site.key);
    // Either order must pair exactly this sample and this profile.
    if(i===1)await key('n');
    await step(24,'f');
    if(i!==1)await key('n');
    await step(3);
    const paired=await shot(id+'-'+site.kind);
    assert.equal(paired.fieldPaired,'true');
    assert.equal(+paired.tp,start+12+17*(i+1));
    assert.equal(+paired.recoveries,0);
    await key('e');await until(s=>!s.rover,70,2);await step(4);
  }
  await page.setViewportSize(desktop);await step(3);
  await key('k');await hit('#voyageTree');
}

async function launch(v,size={width:960,height:540}){
  await v.hit('#labExit');await v.step(3);
  await v.page.setViewportSize(size);await v.step(3);
  await v.step(8,'Space');await v.step(3);
  assert.ok(!(await v.state()).landed);
}

async function refine(v,key,click=v.hit){
  const selector=stock(key),button=v.page.locator(selector);
  assert.equal(await button.getAttribute('data-stock'),'raw');
  assert.ok(await button.isEnabled());
  await click(selector);
  await v.page.locator(selector+'[data-stock=ready]').waitFor({timeout:5000});
  assert.ok(await button.isDisabled(),'cannot refine the same specimen twice');
}

async function install(v,k,click=v.hit){
  const {page,shot}=v,q=s=>page.locator(s);
  const before=await balance(v),paid=before-units[k].cost;
  assert.ok(await q('#labAction').isEnabled());
  await click('#labAction');await shot(k+'-confirm');
  await click('#labCancel');
  assert.equal(await balance(v),before);
  assert.equal(await q(node(k)).getAttribute('data-owned'),'false');
  for(const id of units[k].sites)assert.equal(await q(stock(id)).getAttribute('data-stock'),'ready');
  await click('#labAction');await click('#labAction');
  await q(node(k)+'[data-owned=true]').waitFor({timeout:6000});
  assert.equal(await balance(v),paid);
  assert.equal(await q(node(k)).getAttribute('data-done'),'false');
  for(const id of units[k].sites){
    assert.equal(await q(stock(id)).getAttribute('data-stock'),'used');
    assert.ok(await q(stock(id)).isDisabled());
  }
}

async function record(v,k,click=v.hit){
  const {page,shot}=v,prior=await balance(v);
  await click('#labAction');
  await page.locator(node(k)+'[data-done=true]').waitFor({timeout:6000});
  assert.equal(await balance(v),prior+units[k].gain);
  await shot(k+'-report');
  const lines=await profiles(v);
  assert.equal(lines.length,2);
  assert.notEqual(lines[0],lines[1]);
  assert.ok(lines.every(p=>p&&p.trim().split(/\s+/).length===121&&!/Infinity|NaN/.test(p)));
  return lines;
}

function profiles(v,root='#labDetail'){
  return v.page.locator(root+' .comparisonPlot polyline').evaluateAll(
    lines=>lines.map(line=>line.getAttribute('points')));
}

async function compare(v){
  const {page,hit,step,shot}=v,before=await balance(v);
  await hit('#compareWorlds');
  for(const id of ['amber','prism']){
    const select=page.locator('#crossLab #'+id+'Trace');
    assert.equal(await select.locator('option').count(),3);
    await select.selectOption(id+':4');
  }
  const cursor=page.locator('#traceCursor'),reading=page.locator('#traceReading');
  assert.equal(await cursor.inputValue(),'60');
  const original=await reading.innerText();
  await cursor.scrollIntoViewIfNeeded();
  const box=await cursor.boundingBox(),y=box.y+box.height/2;
  await page.mouse.move(box.x+box.width*.5,y);await page.mouse.down();
  await page.mouse.move(box.x+box.width*.82,y,{steps:8});await page.mouse.up();await step(2);
  assert.ok(Number(await cursor.inputValue())>90);
  assert.notEqual(await reading.innerText(),original);
  const lines=await profiles(v,'#crossLab');
  assert.equal(lines.length,2);
  await shot('salt-and-ice');
  await hit('[data-tab=tree]');await hit('#voyageTree');
  assert.equal(await balance(v),before,'free comparison has no award or price');
  return lines;
}

async function commission(v,k){
  const {hit,page,shot}=v,[a,b]=units[k].sites;
  await hit(node(k));await shot(k+'-samples');
  const before=await balance(v);
  assert.ok(await page.locator('#labAction').isDisabled());
  await refine(v,a);
  assert.ok(await page.locator('#labAction').isDisabled());
  await refine(v,b);
  assert.equal(await balance(v),before,'refining is TP neutral');
  await install(v,k);
  return record(v,k);
}

// A scrolling list is fine on a short display. Shrinking the cards until
// a label crosses the button border makes the tap target ambiguous.
async function checkCards(page){
  const clipped=await page.locator('#voyageNetwork [data-tech]').evaluateAll(cards=>cards.filter(card=>{
    const b=card.getBoundingClientRect();
    return [...card.querySelectorAll('b,small,span,em')].some(label=>{
      if(!label.getClientRects().length)return false;
      const l=label.getBoundingClientRect();
      return l.bottom>b.bottom||l.top<b.top||l.left<b.left||l.right>b.right;
    });
  }).map(card=>card.dataset.tech));
  assert.deepEqual(clipped,[],'labels outside equipment cards');
}

// Restore only the old route log. Both planets still require actual
// landing, collection and survey work to produce parts and TP.
await replay('voyage',{
  async 'research-offline'(v){
    const {page,key,hit,step,shot,state,report}=v;
    report.legs=[];
    await restoreArrivals(v);
    assert.equal(+(await state()).tp,0);
    await leg(v,'cinder',[]);
    await collect(v,'amber');
    assert.equal(await balance(v),63);
    const lines={A4:await commission(v,'A4')};
    await hit(node('N4'));
    assert.ok(await page.locator('#labAction').isDisabled());
    assert.equal(await page.locator(stock('prism:4')).getAttribute('data-stock'),'missing');
    await shot('one-system');await launch(v);

    await leg(v,'frost',['A4']);
    await collect(v,'prism');
    assert.equal(await balance(v),122);
    const comparison=await compare(v);
    lines.C4=await commission(v,'C4');
    lines.N4=await commission(v,'N4');
    assert.deepEqual(lines.N4,comparison,'the report must show the measured salt and ice profiles');
    const total=2*(8+4+3*17)-2*(20-16)-(32-24);
    assert.equal(await balance(v),total);
    await hit('[data-tab=ledger]');await shot('ledger');
    await launch(v,desktop);
    await leg(v,'home',Object.keys(units));
    assert.equal(+(await state()).tp,total);
    await page.reload();await step(4);
    const restored=await state();
    assert.equal(restored.plan,'');assert.equal(+restored.tp,total);
    assert.equal(+restored.recoveries,0);
    await page.setViewportSize(desktop);await step(3);
    await key('k');await hit('#voyageTree');
    for(const k of Object.keys(units)){
      await hit(node(k));
      const card=page.locator(node(k));
      assert.equal(await card.getAttribute('data-owned'),'true');
      assert.equal(await card.getAttribute('data-done'),'true');
      for(const id of units[k].sites)assert.equal(await page.locator(stock(id)).getAttribute('data-stock'),'used');
      assert.deepEqual(await profiles(v),lines[k]);
    }
    await shot('restored');
    await hit('[data-tab=archive]');
    const text=await page.locator('#labPage').innerText();
    for(const {name,resource} of remoteFieldSites)assert.ok(text.includes(name)&&text.includes(resource),resource);
    assert.equal(await page.locator('#labPage .comparisonPlot').count(),3);
    assert.equal(await balance(v),total);
    await shot('archive');
  },

  async 'legacy-touch'(v){
    const {page,step,state,shot}=v;
    await page.setViewportSize({width:390,height:844});await step(3);
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const tap=async selector=>{
      const el=page.locator(selector);
      await el.scrollIntoViewIfNeeded();
      const point=await el.evaluate(btn=>{
        const box=btn.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height/2;
        if(!btn.contains(document.elementFromPoint(x,y)))throw Error('covered '+btn.textContent);
        return {x,y,id:1};
      });
      v.report.controls.push(['touch',selector,point.x,point.y]);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await step(3);
    };
    const open=async()=>{await tap('#pause');await tap('#guideLab');await tap('#voyageTree')};
    await open();
    for(const k of Object.keys(units)){
      await tap(node(k));
      assert.ok(await page.locator('#labAction').isDisabled());
      for(const id of units[k].sites)assert.ok(await page.locator(stock(id)).isDisabled());
    }
    await shot('empty');await tap('#compareWorlds');
    assert.ok(await page.locator('#traceCursor').isHidden());
    assert.equal(await page.locator('#tracePlot .comparisonPlot').count(),0);
    assert.match(await page.locator('#traceReading').innerText(),/两个外星地标/);
    assert.doesNotMatch(await page.locator('#crossLab').innerText(),/珀沙星|晶潮星/);
    await tap('#labExit');

    // Isolated web context, v0.15 schema only. Restore N1 from the six old
    // field pairs, without inserting TP, processed stock or new equipment.
    const legacy=remoteFieldSites.map(({key,id,normal},i)=>({
      key,id,normal,forward:surfaceHeading(normal,[0,1,0]),tick:360+i*120
    }));
    await page.evaluate(sites=>{
      const prefix='astra:research:1:';
      for(const {id,key,normal,forward,tick} of sites){
        const base=prefix+'field:'+key+':';
        localStorage.setItem(base+'sample',JSON.stringify({id,normal,tick}));
        localStorage.setItem(base+'section',JSON.stringify({id,normal,forward}));
      }
      localStorage.setItem(prefix+'installed',JSON.stringify(['N1']));
    },legacy);
    await page.reload();await step(4);
    assert.equal(+(await state()).tp,60);
    await open();await tap(node('C4'));await shot('portrait');
    assert.match(await page.locator('#voyageNetwork').innerText(),/珀沙星[\s\S]*晶潮星/);
    await checkCards(page);
    await refine(v,'prism:2',tap);
    await page.reload();await step(4);await open();await tap(node('C4'));
    assert.equal(await page.locator(stock('prism:2')).getAttribute('data-stock'),'ready');
    assert.ok(await page.locator('#labAction').isDisabled());
    await refine(v,'prism:3',tap);await install(v,'C4',tap);
    await page.setViewportSize({width:640,height:320});await step(3);
    await record(v,'C4',tap);
    await tap(node('N4'));
    for(const id of units.N4.sites)await refine(v,id,tap);
    assert.ok(await page.locator('#labAction').isDisabled(),'both reports required despite having both materials');
    await shot('landscape');
    await checkCards(page);
    await tap(node('A4'));
    for(const id of units.A4.sites)await refine(v,id,tap);
    await install(v,'A4',tap);await tap(node('N4'));
    assert.ok(await page.locator('#labAction').isDisabled(),'installing A4 alone does not provide a report');
    await tap(node('A4'));await record(v,'A4',tap);
    await tap(node('N4'));assert.ok(await page.locator('#labAction').isEnabled());
    await page.setViewportSize({width:390,height:844});await step(3);
    await install(v,'N4',tap);await record(v,'N4',tap);
    await page.reload();await step(4);
    assert.equal(+(await state()).tp,44);
    await open();await tap(node('N4'));
    assert.equal(await page.locator(node('N4')).getAttribute('data-done'),'true');
    await tap('#baseTree');assert.equal(await page.locator(node('N1')).getAttribute('data-owned'),'true');
    await shot('legacy-gear');
  }
});
