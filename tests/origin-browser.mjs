// N7. Begin with a real save download or an empty profile. Never set a
// rover position or supply a prediction, side bore or verdict via storage.
// The only destructive operation is an isolated, final peer-withdrawal test.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replay} from './voyage.mjs';
import {pilot,balance,show,stored,touch} from './workshop-pilot.mjs';
import {surfaceNormal} from '../src/rover.mjs';
import {groundDistance} from '../src/field-guide.mjs';
import {fieldSites} from '../src/field-research.mjs';
import {originKeys as keys} from '../src/origin.mjs';
import {version} from '../src/version.mjs';

const center=fieldSites.find(s=>s.key==='drift:4').normal;
const normal=s=>surfaceNormal('drift',+s.roverLat,+s.roverLon);
const distance=s=>groundDistance('drift',normal(s),center);
const read=async(v,k)=>JSON.parse(await stored(v,keys[k]));
const records=async v=>v.page.evaluate(names=>Object.fromEntries(Object.entries(names)
  .map(([id,key])=>[id,JSON.parse(localStorage.getItem(key))])),keys);
const saved=v=>v.page.evaluate(()=>({...localStorage}));
const desk='#originDesk';
const tab=name=>'[data-origin-tab="'+name+'"]';
const predict=name=>'[data-origin-plan="'+name+'"]';
const choose=name=>'[data-origin-choice="'+name+'"]';
const pick=d=>'.orLayers [data-origin-depth="'+d+'"]';
const mode=name=>'[data-origin-mode="'+name+'"]';
const forbidden=/生命方舟|星际中继|永恒档案馆|上一个宇宙/;
const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<=tolerance,a+' != '+b);

async function screen(v,stage,solved=false){
  const {q,report,shot}=v;
  assert.ok(await q(desk).isVisible());
  const box=await q(desk).evaluate(el=>{
    const r=el.getBoundingClientRect(),style=getComputedStyle(document.documentElement);
    const inset=k=>parseFloat(style.getPropertyValue('--safe-'+k))||0;
    return {x:r.x,y:r.y,w:r.width,h:r.height,overflow:el.scrollWidth-el.clientWidth,
      device:[innerWidth,innerHeight],safe:r.left>=inset('left')-1&&r.top>=inset('top')-1&&
        r.right<=innerWidth-inset('right')+1&&r.bottom<=innerHeight-inset('bottom')+1};
  });
  (report.layouts??=[]).push({stage,...box});
  assert.ok(box.safe&&box.overflow<=1,stage+' clipped '+JSON.stringify(box));
  assert.equal(await q(desk).getAttribute('data-solved'),String(solved),stage);
  assert.doesNotMatch(await q(desk).innerText(),forbidden);
  const state=await shot(stage);
  assert.equal(state.paused,'true');
  return state;
}

async function start(v,mobile=false){
  const {page,step}=v;
  const url=new URL(page.url());
  v.report.quality=mobile?'low':'high';
  if(mobile){
    assert.equal(await page.evaluate(()=>navigator.onLine),false);
    await page.emulateMedia({reducedMotion:'reduce'});
  }
  url.searchParams.set('quality',v.report.quality);
  await page.goto(url.href);await step(2);
  if(mobile){
    v.touch=await touch(v);
    await v.touch.rotate(844,390);
    v.select=v.touch.tap;
  }else{
    await show(v,1280,800);
    v.select=v.click;
  }
  await balance(v,'empty',0);
}

async function open(v,section='research'){
  const {select,press,state,touch,q}=v,lab=section==='research';
  if(touch){
    if((await state()).rover)await select('#roverLog');
    else{await select('#pause');await select(lab?'#guideLab':'#log')}
  }else await press(lab?'k':'l');
  if(lab)await select('[data-tab=archive]');
  await select(lab?'#openOrigin':'#logOrigin');
  assert.ok(await q(desk+'[open]').isVisible());
}
async function leave(v,section='research'){
  const {select,press,state,touch,q}=v;
  if(touch)await select('#originClose');
  else await press('Escape');
  assert.ok(await q(desk).isHidden());
  assert.ok(await q('#panel[data-section='+section+']').isVisible());
  await select(section==='research'?'#labExit':'#close');
  assert.equal((await state()).paused,'false');
}
async function resume(v){
  const {select,step,until,q}=v;
  await step(3);
  if(await q('#opening[data-stage=intro]').isVisible())await select('#skipIntro');
  await select('#continueFlight');
  await until(s=>s.landed==='drift',32);
  await step(2);
  assert.equal((await v.state()).quality,v.report.quality);
}
async function load(v,fixture,tp){
  const {q,select,report,page,shot}=v;
  const path='tests/fixtures/v0290-'+fixture+'.json';
  const original=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(original.version,'0.29.0');
  report.source={path,keys:Object.keys(original.records).length};
  v.original=original.records;
  v.tp=tp;
  if(v.touch)await select('#pause');
  else await v.press('Escape');
  await select('#openSave');
  const before=await saved(v);
  async function preview(){
    await q('#importFile').setInputFiles(path);
    await q('#savePreview').waitFor();
    assert.match(await q('#saveSummary').innerText(),new RegExp('v0\\.29\\.0[\\s\\S]*余额 '+tp+' TP'));
    assert.deepEqual(await saved(v),before);
  }
  await preview();await shot('old-file');
  await select('#cancelImport');
  assert.ok(await q('#savePreview').isHidden());
  assert.deepEqual(await saved(v),before);
  await preview();
  await Promise.all([page.waitForEvent('load'),v.touch?select('#confirmImport'):v.hit('#confirmImport')]);
  await resume(v);
  const home=await shot('continue');
  await balance(v,'import',tp,+home.recoveries);
  assert.ok(Object.values(await records(v)).every(value=>value===null));
  await unchanged(v);
}
async function unchanged(v){
  const db=await saved(v);
  for(const [key,row] of Object.entries(v.original)){
    if(key.startsWith('astra:research:'))assert.deepEqual(JSON.parse(db[key]),row,key);
  }
  assert.equal(+(await v.state()).tp,v.tp);
}

async function pressPad(v,selector,condition){
  const {q,report,page,until}=v;
  const target=await q(selector).evaluate(el=>{
    const r=el.getBoundingClientRect(),style=getComputedStyle(document.documentElement);
    const x=r.x+r.width*.5,y=r.y+r.height*.5;
    const gap=k=>parseFloat(style.getPropertyValue('--safe-'+k));
    return {x,y,w:r.width,h:r.height,hit:el.contains(document.elementFromPoint(x,y)),
      safe:r.top>=gap('top')-.5&&r.left>=gap('left')-.5&&
        r.right<=innerWidth-gap('right')+.5&&r.bottom<=innerHeight-gap('bottom')+.5};
  });
  report.controls.push(['hold',selector,target]);
  assert.ok(target.hit&&target.safe&&target.w>=32&&target.h>=32,selector+' unreachable');
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:target.x,y:target.y,id:2}]});
  try{await until(condition,30)}
  finally{
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await cdp.detach();
  }
}

async function approach(v){
  const {shot,until,select,state,step,key,touch,q}=v;
  if(touch)await select('#deployRover');
  else await key('e');
  await until(s=>s.roverPhase==='drive',70,2);
  const out=await shot('rollout');
  assert.equal(out.fieldSite,'drift:4');assert.equal(out.fieldPaired,'true');
  assert.ok(distance(out)<.14);
  await open(v,'book');await select(tab('field'));
  assert.ok(await q('#originTake').isDisabled(),'the old center hole must not be reused');
  await screen(v,'center');
  await select('#originBeacon');assert.equal(await q('#originBeacon').getAttribute('aria-pressed'),'true');
  await select('#originBeacon');assert.equal(await q('#originBeacon').getAttribute('aria-pressed'),'false');
  await leave(v,'book');
  const ready=s=>distance(s)>=.146;
  if(touch){
    await pressPad(v,'#boost',ready);
    await pressPad(v,'#brake',s=>+s.roverSpeed===0);
  }else{
    await v.down('w');await until(ready,30);await v.up('w');
    await open(v,'book');await select(tab('field'));
    const moving=await screen(v,'moving');
    assert.ok(+moving.roverSpeed>0&&distance(moving)>.14&&distance(moving)<.26);
    assert.ok(await q('#originTake').isDisabled(),'moving inside the annulus');
    assert.equal(await read(v,'bore'),null);
    await leave(v,'book');
    await step(5,'x');
  }
  await step(2);
  const parked=await shot('parked');
  assert.equal(+parked.roverSpeed,0);assert.equal(parked.fieldSite,'drift:4');
  assert.match(await q('#roverLog').innerText(),/旁孔/);
  const arc=distance(parked);
  assert.ok(arc>=.14&&arc<=.26,'car outside sampling window '+arc);
  await open(v,'book');await select(tab('field'));
  await screen(v,'eligible');
  assert.ok((await q('#originRange').innerText()).includes(arc.toFixed(3)));
  const locator=await q('.orLocator').boundingBox();
  assert.ok(locator.width>=120&&locator.height>=110,'locator shrank to an icon');
  v.report.locator=locator;
  assert.ok(await q('#originTake').isEnabled());
  assert.equal((await state()).roverTick,parked.roverTick);
  return parked;
}
async function dock(v){
  if(v.touch)await v.select('#roverDock');else await v.key('y');
  await v.until(s=>!s.rover,180,2);await v.step(3);
  await v.shot('returned');
  await unchanged(v);
}

async function plan(v,hypothesis){
  const {q,select}=v;
  await open(v);await select(tab('plan'));
  await screen(v,'center-evidence');
  if(!v.touch){
    const other=hypothesis==='band'?'depth':'band';
    await select(predict(other));
    assert.equal((await read(v,'plan')).choice,other,'free to revise before coring');
  }
  await select(predict(hypothesis));
  const entry=await read(v,'plan');
  assert.equal(entry.choice,hypothesis);
  assert.deepEqual(entry.basis.map(r=>r.depth),[0,3,6,10,14]);
  for(const view of entry.basis){
    const key=Object.keys(v.original).find(k=>k.includes(':ice:')&&k.endsWith(':view:'+view.depth));
    assert.deepEqual(view,v.original[key]);
  }
  assert.equal(await read(v,'bore'),null);
  assert.doesNotMatch(await q(desk).innerText(),/旁孔.{0,10}6\s*m/);
  await screen(v,'prediction');
  await select(tab('compare'));await select(choose('band'));await select('#originVerify');
  assert.match(await q('#originStatus').innerText(),/旁孔/);
  assert.equal(await read(v,'case'),null);
  if(!v.touch){
    const parked=await v.state();
    await select(tab('field'));await select('#originRoute');
    assert.equal(await q('#landingSite').inputValue(),'层冰台');
    assert.equal((await v.state()).tick,parked.tick);
    assert.equal((await v.state()).plan,'');
    await select('#close');
    await v.page.reload();await resume(v);
    assert.deepEqual(await read(v,'plan'),entry);
  }else await leave(v);
  await unchanged(v);
}

async function collect(v,hypothesis,reference){
  const {q,select,state,report}=v;
  const parked=await approach(v);
  near(distance(parked),reference);
  const initial=await records(v);
  assert.equal(initial.plan.choice,hypothesis);
  await select('#originTake');
  const bore=report.bore=await read(v,'bore');
  assert.ok(bore);
  assert.equal(bore.tick,+parked.roverTick);
  assert.equal((await state()).roverTick,parked.roverTick);
  assert.equal(bore.site,'drift:4');
  assert.deepEqual(bore.plan,initial.plan);
  assert.deepEqual([bore.signature,bore.reference,bore.band],[[1,3,1],10,6]);
  normal(parked).forEach((n,i)=>near(n,bore.normal[i]));
  near(Math.hypot(...bore.forward),1);
  near(bore.forward.reduce((sum,x,i)=>sum+x*bore.normal[i],0),0);
  report.arc=distance(parked);
  await screen(v,'bore');
  await select(tab('plan'));
  assert.ok(await q(predict(hypothesis==='depth'?'band':'depth')).isDisabled());
  await select(tab('scope'));
  assert.ok(await q('#originInspect').isDisabled());
  assert.deepEqual(await records(v),{...initial,bore},'a cut alone cannot create an image');
  await leave(v,'book');
  await dock(v);
  await open(v);
}

async function image(v,depth,stage){
  const {q,select,state,report}=v;
  const tick=(await state()).tick;
  const rings={0:2,6:4,10:3}[depth],groups=depth===6?3:0;
  await select(pick(depth));
  await select(mode('light'));
  assert.equal(await read(v,'view'+depth),null);
  assert.ok(await q('#originInspect').isDisabled(),'bright field twice is not a pair');
  const lens=q(desk+' .orLens');
  const slide=await lens.locator('svg').boundingBox();
  assert.ok(slide.width>=110&&slide.height>=110,'microscope shrank to an icon');
  assert.equal(await lens.getAttribute('data-mode'),'light');
  assert.equal(await lens.locator('circle[r="34"]').count(),rings);
  assert.equal(await lens.locator('[data-group]').count(),0);
  await select(mode('dark'));
  assert.equal(await lens.getAttribute('data-mode'),'dark');
  assert.equal(await lens.locator('[data-group]').count(),groups);
  assert.equal(await lens.locator('circle[r="34"]').count()+groups,rings);
  assert.ok(await q('#originInspect').isEnabled());
  await select('#originInspect');
  const record=await read(v,'view'+depth);
  assert.deepEqual([record.depth,record.rings,record.groups,record.tech,record.modes],[depth,rings,groups,'B1',['light','dark']]);
  const bore=await read(v,'bore');
  assert.deepEqual(record.source,{normal:bore.normal,forward:bore.forward,tick:bore.tick});
  assert.equal((await state()).tick,tick);
  (report.observed??=[]).push(record);
  await screen(v,stage);
}
async function align(v,byBand){
  const {q,report,select}=v;
  await select('[data-origin-align='+(byBand?'band':'surface')+']');
  const cuts=await q(desk+' .orPlot g[data-cut]').evaluateAll(list=>list.map(el=>{
    const label=el.querySelector('text'),m=el.getScreenCTM();
    const r=label.getBoundingClientRect(),frame=el.ownerSVGElement.getBoundingClientRect();
    return {d:+el.dataset.cut,y:m.f,text:el.textContent.trim(),h:r.height,
      sideMargin:Math.min(r.left-frame.left,frame.right-r.right)/m.a,
      inside:r.left>=frame.left-1&&r.right<=frame.right+1&&r.top>=frame.top-1&&r.bottom<=frame.bottom+1};
  }));
  (report.alignments??=[]).push({byBand,cuts});
  assert.deepEqual(cuts.map(c=>c.d),[0,3,6,10,14,0,6,10]);
  for(const c of cuts)assert.ok(c.inside&&c.h>=8,'clipped or tiny '+JSON.stringify(c));
  for(const c of cuts)assert.ok(c.sideMargin>=6,'no margin for CJK fallback '+JSON.stringify(c));
  const [,,,,,surface,marker,deep]=cuts;
  near(cuts[3].y,byBand?marker.y:deep.y,.01);
  assert.ok(surface.y<marker.y&&marker.y<deep.y);
  assert.match(marker.text,/点群\s*×\s*3/);
  assert.match(deep.text,/无点群/);
  await screen(v,byBand?'align-band':'align-surface');
}
async function verify(v,choice,pattern,ok=false){
  const {q,select,state,report}=v;
  const previous=await records(v),tick=(await state()).tick;
  await select(choose(choice));await select('#originVerify');
  const message=await q('#originStatus').innerText();
  (report.decisions??=[]).push({choice,message,ok});
  assert.match(message,pattern);
  assert.ok(await q('#originStatus').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.width>0&&r.top>=0&&r.bottom<=innerHeight+1&&el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1;
  }),'verification message clipped: '+message);
  assert.equal((await state()).tick,tick);
  if(!ok)assert.deepEqual(await records(v),previous,'an incomplete or unsupported explanation overwrote evidence');
  assert.equal(await q(desk).getAttribute('data-solved'),String(ok));
  await unchanged(v);
}

async function roundTrip(v){
  const {q,page,hit,press,click,shot}=v;
  const original=await records(v);
  await leave(v);
  await press('Escape');await click('#openSave');
  const [dl]=await Promise.all([page.waitForEvent('download'),hit('#exportSave')]);
  const download=JSON.parse(readFileSync(await dl.path(),'utf8'));
  assert.equal(download.version,version);
  for(const [id,key] of Object.entries(keys))assert.deepEqual(download.records[key],original[id]);
  await q('#importFile').setInputFiles(await dl.path());
  await q('#savePreview').waitFor();
  const summary=await q('#saveSummary').innerText();
  assert.ok(summary.includes('余额 '+v.tp+' TP'));
  assert.match(summary,/远古回声.+已核验/);
  assert.match(summary,/生命之源 · 已预测 · 旁孔已封存 · 双场 3\/3 · 已核验/);
  v.report.exportSummary=summary;
  await shot('export');
  await Promise.all([page.waitForEvent('load'),hit('#confirmImport')]);await resume(v);
  assert.deepEqual(await records(v),original);
  await unchanged(v);
  await open(v,'book');await v.select(tab('compare'));
  await screen(v,'restored',true);
  assert.ok(await q('#originConclusion').isVisible());
}

// Remove a single, already witnessed image from a real peer page. Recheck
// only that image in the original tab. Do not restore a conclusion by hand.
async function withdraw(v){
  const {page,step,report,q,select}=v;
  const before=await records(v);
  const popup=page.waitForEvent('popup');
  await page.evaluate(()=>window.open(location.href,'_blank')&&true);
  const peer=await popup;
  peer.on('pageerror',e=>report.errors.push(e.stack));
  peer.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  try{
    await peer.waitForLoadState('load');
    assert.ok(await peer.evaluate(k=>localStorage.getItem(k),keys.view10));
    await peer.evaluate(k=>localStorage.removeItem(k),keys.view10);
    await step(4);
    await q(desk+'[data-solved=false]').waitFor({timeout:5000});
    assert.ok(!await q('#originConclusion').isVisible());
    assert.deepEqual(await records(v),{...before,view10:null,case:null});
    await screen(v,'withdrawn');
  }finally{await peer.close()}
  await select(tab('compare'));
  await verify(v,'band',/10\s*m/);
  await select(tab('scope'));await image(v,10,'recovered-10');
  assert.equal(await read(v,'case'),null);
  await select(tab('compare'));await verify(v,'band',/局部支持/,true);
  await screen(v,'reconfirmed',true);
  await leave(v,'book');
}

async function route(v,name,tp,prediction,reference){
  const partial=name==='ice',mobile=name==='linked';
  await start(v,mobile);
  await load(v,name,tp);
  await plan(v,prediction);
  await collect(v,prediction,reference);
  const {select,q,touch,page,state,report}=v;
  if(mobile)await touch.rotate(640,320);
  await select(tab('scope'));
  const first=mobile?6:10,last=mobile?10:6;
  await image(v,first,'first');
  if(mobile)await touch.rotate(390,844);
  if(partial){
    await page.reload();await resume(v);
    assert.deepEqual(await read(v,'view'+first),report.observed[0]);
    await open(v);
  }
  await select(tab('compare'));
  await verify(v,'band',/还缺.*表面/);
  await screen(v,'missing');
  await select(tab('scope'));
  await image(v,0,'control');
  await image(v,last,'last');
  await select(tab('compare'));
  if(mobile)await touch.rotate(844,390);
  await align(v,false);
  await align(v,true);
  if(!mobile){
    await select('#originPage details summary');
    const details=await q('#originPage details').innerText();
    assert.match(details,new RegExp('旁孔取样步 '+report.bore.tick));
    assert.ok(details.includes(report.bore.normal.map(n=>n.toFixed(4)).join(' / ')));
    assert.match(details,/不能比较沉积年代/);
    await screen(v,'sources');await select('#originPage details summary');
  }
  if(partial){
    await verify(v,'band',/水样.*中层细砂.*气泡/);
    await screen(v,'cross-check-needed');
    await select('[data-origin-go=plan]');await select('[data-or-source=ice]');
    assert.equal(await q('#iceDesk').getAttribute('data-solved'),'true');
    assert.equal(await q('#iceDesk').getAttribute('data-linked'),'false');
    await select('#iceOriginNext');await screen(v,'via-ice');
    await leave(v,'book');
    await balance(v,'partial',tp,1);
    return;
  }
  await verify(v,'depth',/10\s*m.*6\s*m/);
  await screen(v,'depth-rejected');
  await verify(v,'kin',/不能证明/);
  await verify(v,'inconclusive',/仍未确定/);
  await verify(v,'band',/局部支持/,true);
  await screen(v,'conclusion',true);
  assert.match(await q('#originConclusion').innerText(),/独立|非生物|同源/);
  const final=await records(v);
  assert.deepEqual(final.case.views,[final.view0,final.view6,final.view10]);
  assert.deepEqual(final.case.bore,final.bore);
  assert.equal(final.case.choice,'band');
  assert.equal(final.plan.choice,prediction,'predicting and interpreting are independent');
  const source=Object.keys(v.original).find(k=>k.includes(':ice:')&&k.endsWith(':link'));
  assert.deepEqual(final.case.basis,v.original[source].basis);
  if(mobile){
    await touch.rotate(390,844);
    await screen(v,'portrait',true);
    await leave(v);
    assert.equal((await state()).paused,'false');
    await balance(v,'return to drive',tp,1);
    await touch.end();
  }else{
    await roundTrip(v);
    await withdraw(v);
    await unchanged(v);
  }
}

async function unknown(v){
  await start(v);
  const {q,select,state}=v;
  await open(v);
  const original=await saved(v),tick=(await state()).tick;
  for(const id of ['plan','field','scope','compare']){
    await select(tab(id));
    const copy=await q(desk).innerText();
    if(id==='plan')for(const p of ['band','depth'])assert.ok(await q(predict(p)).isDisabled());
    if(id==='field')assert.ok(await q('#originTake').isDisabled());
    assert.doesNotMatch(copy,/静夜流浪星|层冰台|沧蓝星|赭岩星|(?:10|6)\s*m/);
    await screen(v,'unseen-'+id);
  }
  assert.equal((await state()).tick,tick);
  assert.deepEqual(await saved(v),original);
  await leave(v);
  await v.step(4,'w');
  assert.ok(+(await state()).throttle>0);
  await balance(v,'skip',0);
}

// Distances are independently measured on the v0.29.0 offline game, from
// the same three imports with the same key and touch sequences and brakes.
await replay('origin',{
  unknown:v=>unknown(pilot(v)),
  web:v=>route(pilot(v),'solved',119,'depth',.18028889075368937),
  offline:v=>route(pilot(v),'linked',135,'band',.16404537854198084),
  partial:v=>route(pilot(v),'ice',12,'depth',.18029965046649765)
});
