// Real game, two unrelated loopback origins and one disconnected document.
// Only the save fixtures and browser capabilities are injected.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {launchBrowser,stepRenderedFrames} from './launch.mjs';
import {startServer} from '../tools/serve.mjs';
import {version,release,releaseName} from '../src/version.mjs';
import {outpostKey} from '../src/outposts.mjs';

const a=await startServer(),b=await startServer();
const output='reports/browser/welcome/';
mkdirSync(output,{recursive:true});
const old=JSON.parse(readFileSync(new URL('fixtures/v020-save.json',import.meta.url)));
const report={passed:false,browser:'',screens:{},errors:[],origins:[a.url,b.url],version};
const path='astra/?quality=low&metrics';
let browser,page;
const q=id=>page.locator('#'+id);
const data=()=>q('hud').evaluate(h=>({...h.dataset}));
const stored=()=>page.evaluate(()=>({...localStorage}));
async function step(n=1){for(let i=0;i<n;i++)await page.clock.fastForward(100)}
async function press(key,n=0){
  if(n){await page.keyboard.down(key);await step(n);await page.keyboard.up(key)}
  else await page.keyboard.press(key);
  await step();
}
async function click(id,touch=false){
  const el=q(id);
  await el.scrollIntoViewIfNeeded();
  const p=await el.boundingBox();
  assert.ok(p,id+' missing');
  const x=p.x+p.width/2,y=p.y+p.height/2;
  assert.ok(await el.evaluate((el,[x,y])=>el.contains(document.elementFromPoint(x,y)),[x,y]),id+' covered');
  if(touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
}
async function shot(name){
  report.screens[name]={viewport:page.viewportSize(),...await data()};
  await page.screenshot({path:output+name+'.png'});
  assert.deepEqual(report.errors,[]);
}
async function open(url,options={},init){
  const ctx=await browser.newContext({viewport:{width:1120,height:680},reducedMotion:'reduce',...options});
  page=await ctx.newPage();
  page.setDefaultTimeout(25000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text())});
  if(options.offline)page.on('request',r=>{if(/^https?:/.test(r.url()))report.errors.push('offline '+r.url())});
  await page.clock.install({time:new Date('2026-12-14T01:01:00Z')});
  await page.clock.pauseAt(new Date('2026-12-14T01:02:00Z'));
  if(init)await init(page);
  await page.goto(url);
  await q('opening').waitFor({state:url.includes('start=flight')?'hidden':'visible'});
  await step(2);
  assert.equal(await q('boot').isHidden(),true,await q('boot').textContent());
  assert.equal(await page.title(),'ASTRA · 星海漫游 '+release);
  const labels=await page.locator('[data-version]').allTextContents();
  assert.ok(labels.length>=3 && labels.every(label=>label==='v'+version+' · '+releaseName));
}
async function launch(id='startFlight',touch=false){
  await click(id,touch);await step(2);
  assert.ok(await q('hud').isVisible());
  assert.equal((await data()).throttle,'0');
}
async function feedback(touch=false){
  const before=await stored();
  await click('openFeedback',touch);
  assert.equal(await q('includeDevice').isChecked(),false);
  assert.equal(await q('includeLog').isChecked(),false);
  const text='k1rmp2 摄影后回到驾驶';
  await q('feedbackInput').focus();
  await page.keyboard.type('k1rmp2 ');
  await page.keyboard.insertText('摄影后回到驾驶');
  const minimal=await q('feedbackPreview').inputValue();
  assert.ok(minimal.includes(release)&&minimal.endsWith(text));
  assert.doesNotMatch(minimal,/DPR|TP|Mozilla|astra:/);
  await click('includeDevice',touch);await click('includeLog',touch);
  const extra=await q('feedbackPreview').inputValue();
  assert.match(extra,/DPR/);assert.match(extra,/余额/);
  assert.doesNotMatch(extra,/astra:|localhost|127\.0\.0\.1|position|file:\/\//);
  await click('copyFeedback',touch);
  await page.locator('#feedbackNotice:not(:empty)').waitFor();
  if(touch){
    assert.match(await q('feedbackNotice').textContent(),/已选/);
    assert.equal(await q('feedbackPreview').evaluate(e=>e.selectionEnd-e.selectionStart),extra.length);
  }else assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),extra);
  await shot(touch?'feedback-offline':'feedback');
  await click('closeFeedback',touch);await step(2);
  assert.equal(await q('feedbackInput').inputValue(),'');
  assert.equal(await q('includeDevice').isChecked(),false);
  assert.equal(await q('includeLog').isChecked(),false);
  // Reopen in the same task, before the browser delivers the old close event.
  const rapid=await page.evaluate(async()=>{
    const el=id=>document.getElementById(id),entry=el('feedbackInput');
    el('openFeedback').click();
    entry.value='前一份反馈';
    el('includeDevice').click();
    el('includeLog').click();
    const closed=new Promise(resolve=>el('feedbackDesk').addEventListener('close',resolve,{once:true}));
    el('closeFeedback').click();
    const cleared=entry.value;
    el('openFeedback').click();
    const fresh=[entry.value,el('includeDevice').checked,el('includeLog').checked];
    entry.value='新反馈';
    entry.dispatchEvent(new Event('input'));
    await closed;
    return {cleared,fresh,current:entry.value,preview:el('feedbackPreview').value};
  });
  assert.equal(rapid.cleared,'');
  assert.deepEqual(rapid.fresh,['',false,false]);
  assert.equal(rapid.current,'新反馈');
  assert.ok(rapid.preview.endsWith(rapid.current));
  await click('closeFeedback',touch);await step(2);
  assert.equal(await q('panel').getAttribute('data-section'),'guide');
  assert.deepEqual(await stored(),before);
}
async function newGame(){
  await open(a.url+path);
  // A private test clipboard prevents replacing the player's clipboard.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async text=>{window.testClip=text},readText:async()=>window.testClip}}));
  await launch();
  await shot('first');
  assert.equal(await q('coach').getAttribute('data-step'),'turn');
  assert.match(await q('coachTry').innerText(),/002/);
  await click('coachTry');await step(10);
  const aligned=await data();
  assert.equal(aligned.pin,'belt');assert.equal(aligned.throttle,'0');
  assert.equal(await q('coach').getAttribute('data-step'),'thrust');
  await press('w',5);
  assert.equal(await q('coach').getAttribute('data-step'),'brake');
  await press('x',5);
  assert.equal(await q('coach').getAttribute('data-step'),'scan');
  await press('m');await shot('map');
  assert.equal((await data()).paused,'true');
  await press('Escape');await press('k');
  assert.equal(await q('panel').getAttribute('data-section'),'research');
  await click('close');await step();
  assert.equal(await q('coach').getAttribute('data-step'),'scan');
  await press('f',10);await shot('first-scan');
  assert.ok(await q('coach').isHidden());
  assert.equal((await data()).discoveries,'belt');
  assert.equal((await data()).tp,'4');
  await press('Escape');await feedback();
  await page.context().close();
}
async function offline(){
  await open(new URL('../offline/ASTRA.html?quality=low&metrics',import.meta.url).href,
    {isMobile:true,hasTouch:true,offline:true,viewport:{width:390,height:844}},
    p=>p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:undefined})));
  await launch('startFlight',true);
  await shot('first-portrait');
  await click('skipGuide',true);await step();
  assert.ok(await q('coach').isHidden());
  const before=await data();
  await press('ArrowRight',3);await press('w',3);
  assert.notEqual((await data()).fx,before.fx);
  await click('pause',true);await step();
  await page.setViewportSize({width:640,height:320});await step();
  await click('replayGuide',true);await step(2);
  assert.equal((await data()).throttle,'0');
  assert.ok(await q('coach').isVisible());
  await shot('replay-compact');
  await click('skipGuide',true);
  await click('pause',true);await step();
  await feedback(true);
  await page.reload();await step(2);
  await launch('startFlight',true);
  assert.ok(await q('coach').isHidden());
  assert.equal((await data()).discoveries,'');
  await page.context().close();
}
async function backupFromTitle(){
  await click('titleSettings');await click('openSave');
  assert.ok(await q('saveDesk').isVisible());
}
async function download(name){
  const [file]=await Promise.all([page.waitForEvent('download'),click('exportSave')]);
  assert.ok(file.suggestedFilename().includes(version));
  await file.saveAs(output+name+'.json');
  return readFileSync(output+name+'.json','utf8');
}
async function load(text){
  await q('importFile').setInputFiles({name:'ASTRA.json',mimeType:'application/json',buffer:Buffer.from(text)});
  await page.locator('#savePreview:visible,#saveNotice:not(:empty):not(:text("正在校验"))').first().waitFor();
}
async function confirm(){
  await Promise.all([page.waitForEvent('load'),click('confirmImport')]);
  await q('titleSettings').waitFor();
  await step(2);
}
async function transfer(){
  await open(a.url+path,{},p=>p.addInitScript(data=>{
    if(!sessionStorage.seeded){Object.assign(localStorage,data);sessionStorage.seeded='yes'}
  },{...old,'unrelated':'do not transfer'}));
  assert.ok(await q('continueFlight').isVisible());
  await backupFromTitle();
  const text=await download('v020-ledger');
  const file=JSON.parse(text);
  assert.equal(Object.keys(file.records).length,Object.keys(old).length);
  for(const [k,v] of Object.entries(old))assert.deepEqual(file.records[k],JSON.parse(v),k);
  await page.context().close();

  await open(b.url+path,{isMobile:true,hasTouch:true,viewport:{width:640,height:320}},
    p=>p.addInitScript(()=>{localStorage.setItem('unrelated','keep')}));
  assert.ok(await q('continueFlight').isHidden());
  await backupFromTitle();
  const before=report.before=await stored();
  await load(text);
  assert.match(await q('saveSummary').innerText(),/余额 73 TP/);
  await shot('preview-compact');
  assert.deepEqual(await stored(),before);
  await click('cancelImport',true);
  assert.deepEqual(await stored(),before);
  const invalid=[
    text.slice(0,-2),JSON.stringify({...file,schema:88}),JSON.stringify({...file,seed:0}),
    JSON.stringify({...file,records:{...file.records,unrelated:'spoof'}})
  ];
  for(const item of invalid){
    await load(item);
    assert.ok(await q('savePreview').isHidden());
    assert.match(await q('saveNotice').innerText(),/未变/);
    assert.deepEqual(await stored(),before);
  }
  await shot('rejected');
  await load(text);
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(k==='astra:discovery:1:scan:blue')throw new DOMException('quota','QuotaExceededError');
      return write.call(this,k,v);
    };
  });
  await click('confirmImport',true);
  await page.locator('#saveNotice:text("保留")').waitFor();
  assert.deepEqual(await stored(),before);
  await shot('rollback');
  await page.reload();await step(2);
  await backupFromTitle();await load(text);
  const second=await page.context().newPage();
  await second.goto(b.url+path);
  assert.ok(await second.locator('#continueFlight').isHidden());
  await confirm();
  await second.locator('#continueFlight').waitFor();
  await second.close();
  assert.ok(await q('continueFlight').isVisible());
  const after=report.after=await stored();
  assert.equal(after.unrelated,'keep');
  for(const [k,v] of Object.entries(old))assert.deepEqual(JSON.parse(after[k]),JSON.parse(v),k);
  await backupFromTitle();
  assert.deepEqual(JSON.parse(await download('transferred')).records,file.records);
  await load(text);await confirm();
  assert.deepEqual(await stored(),after);
  await launch('continueFlight');
  const start=report.shipmentStart=await data();
  assert.equal(start.deepSolved,'true');assert.equal(start.deepVisit,'false');
  assert.equal(start.tp,'73');assert.equal(start.freighters,'1');
  assert.equal(start.outposts,'2');
  assert.ok(await q('coach').isHidden());
  await press('Escape');
  const paused=await data(), frozen=await stored();
  await step(15);
  assert.equal((await data()).tick,paused.tick);
  assert.equal((await stored())[outpostKey],frozen[outpostKey]);
  await page.reload();await step(2);
  assert.equal((await stored())[outpostKey],frozen[outpostKey]);
  await launch('continueFlight');
  const offset=JSON.parse(frozen[outpostKey]).now-JSON.parse(old[outpostKey]).now;
  const until=21*120-offset;
  await stepRenderedFrames(page,Math.floor((until-1-Number((await data()).tick))/12));
  const near=await data();
  assert.equal(near.freighters,'1');
  assert.ok(+near.tick<until);
  await step();
  const end=report.shipmentEnd=await data();
  report.deliveredAtStep=+end.tick+offset;
  assert.equal(end.freighters,'0');
  assert.equal(report.deliveredAtStep,2520);
  assert.equal(end.tp,start.tp);
  await press('Escape');await page.reload();await step(2);
  await launch('continueFlight');
  assert.equal((await data()).freighters,'0');
  assert.equal((await data()).tp,start.tp);
  await shot('restored-after-delivery');
  await page.context().close();
}
async function previousBackup(){
  // Rebuild the previous release's exported envelope from the original
  // v0.20.0 fixture, independently of the current exporter and its defaults.
  const records=Object.fromEntries(Object.entries(old).map(([k,v])=>[k,JSON.parse(v)]));
  const legacy={format:'astra-save',schema:1,version:'0.20.1',layoutId:'b1-01',
    seed:0x41535452,createdAt:'2026-12-14T01:02:00.200Z',records};
  await open(b.url+path);
  await backupFromTitle();
  const before=await stored();
  await load(JSON.stringify(legacy));
  assert.ok(await q('savePreview').isVisible());
  const preview=await q('saveSummary').innerText();
  assert.ok(preview.startsWith('v0.20.1'));
  assert.match(preview,/余额 73 TP/);
  assert.deepEqual(await stored(),before);
  await confirm();
  await backupFromTitle();
  const restored=JSON.parse(await download('v0201-restored'));
  assert.equal(restored.version,version);
  assert.deepEqual(restored.records,records);
  await page.reload();await step(2);
  await launch('continueFlight');
  const s=await data();
  assert.equal(s.deepSolved,'true');
  assert.equal(s.deepVisit,'false');
  assert.equal(s.tp,'73');
  assert.ok(await q('coach').isHidden());
  report.previous={from:legacy.version,to:restored.version,records:Object.keys(records).length};
  await shot('v0201-restored');
  await page.context().close();
}
// Start from the previous build's actual flight to the three outcrops.
// Reopen the west wall, then move the new observation to a different origin.
async function geologicalBackup(){
  const raw=JSON.parse(readFileSync(new URL('fixtures/v021-ochre.json',import.meta.url)));
  const records=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,JSON.parse(v)]));
  const legacy={format:'astra-save',schema:1,version:'0.21.0',layoutId:'b1-01',
    seed:0x41535452,createdAt:'2026-12-14T04:00:00.000Z',records};
  await open(a.url+path);
  await backupFromTitle();
  const before=await stored();
  await load(JSON.stringify(legacy));
  assert.ok(await q('savePreview').isVisible(),await q('saveNotice').innerText());
  const preview=await q('saveSummary').innerText();
  assert.match(preview,/v0\.21\.0/);
  assert.match(preview,/余额 58 TP/);
  assert.doesNotMatch(preview,/地层记录/);
  assert.deepEqual(await stored(),before);
  await confirm();
  await backupFromTitle();
  const restored=JSON.parse(await download('v021-ochre'));
  for(const [k,item] of Object.entries(records))assert.deepEqual(restored.records[k],item,k);
  await page.reload();await step(2);
  await launch('continueFlight');
  assert.equal((await data()).landed,'ochre');
  await press('e');await step(47);
  assert.equal((await data()).fieldSite,'ochre:2');
  await press('l');await click('bookStrata');
  assert.equal(await q('strataDesk').getAttribute('data-readings'),'');
  await click('readStrata');
  assert.equal(await q('strataDesk').getAttribute('data-readings'),'bed');
  await press('Escape');await press('Escape');await click('openSave');
  const text=await download('v022-bed'),current=JSON.parse(text);
  const key='astra:research:1:strata:b1-01:bed';
  assert.equal(current.records[key].layer,'bed');
  for(const [k,item] of Object.entries(records))if(k.includes(':field:ochre:'))
    assert.deepEqual(current.records[k],item);
  await page.context().close();

  await open(b.url+path);
  await backupFromTitle();
  const empty=await stored();
  current.records[key].layer='cap';
  await load(JSON.stringify(current));
  assert.ok(await q('savePreview').isHidden());
  assert.deepEqual(await stored(),empty);
  await load(text);
  assert.match(await q('saveSummary').innerText(),/地层记录 1 · 尚未核验形成历史/);
  await shot('strata-preview');
  assert.deepEqual(await stored(),empty);
  await confirm();await launch('continueFlight');
  await press('l');await click('bookStrata');
  assert.equal(await q('strataDesk').getAttribute('data-readings'),'bed');
  assert.equal(await q('strataDesk').getAttribute('data-solved'),'false');
  assert.equal((await data()).tp,'58');
  await shot('strata-transfer');
  report.strata={from:legacy.version,to:version,records:Object.keys(records).length,readings:['bed'],balance:58};
  await page.context().close();
}
// A real B1 first reading from the 0.22.0 build, then a new paired
// observation exported from the running game to an unrelated origin.
async function waterBackup(){
  const raw=JSON.parse(readFileSync(new URL('fixtures/v022-water.json',import.meta.url)));
  const records=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,JSON.parse(v)]));
  const old={format:'astra-save',schema:1,version:'0.22.0',layoutId:'b1-01',
    seed:0x41535452,createdAt:'2026-12-14T12:00:00.000Z',records};
  const first='astra:research:1:B1:sample:blue:2',ring='astra:research:1:micro:b1-01:sample:blue:2:1';
  assert.equal(records[first].particle,3);
  await open(a.url+path);await backupFromTitle();
  const before=await stored();
  await load(JSON.stringify(old));
  assert.ok(await q('savePreview').isVisible(),await q('saveNotice').innerText());
  const summary=await q('saveSummary').innerText();
  assert.match(summary,/v0\.22\.0/);assert.match(summary,/余额 29 TP/);
  assert.doesNotMatch(summary,/显微复查/);
  assert.deepEqual(await stored(),before);
  await confirm();await launch('continueFlight');await press('l');await click('logMicro');
  assert.equal(await q('microDesk').getAttribute('data-count'),'0');
  await page.locator('[data-slide="sample:blue:2"]').click();
  await page.locator('[data-grain="1"]').click();
  assert.ok(await q('labRecord').isDisabled());
  await page.locator('[data-light=dark]').click();await click('labRecord');await step();
  assert.equal(await q('labBalance').innerText(),'29');
  await shot('micro-old-water');
  await click('labExit');await press('Escape');await click('openSave');
  const text=await download('v023-water'),file=JSON.parse(text);
  assert.deepEqual(file.records[first],records[first]);
  assert.equal(file.records[ring].shape,'ring');
  assert.deepEqual(file.records[ring].modes,['light','dark']);
  await page.context().close();

  await open(b.url+path);await backupFromTitle();
  const empty=await stored();
  file.records[ring].modes=['dark','dark'];
  await load(JSON.stringify(file));
  assert.ok(await q('savePreview').isHidden());assert.deepEqual(await stored(),empty);
  await load(text);
  assert.match(await q('saveSummary').innerText(),/显微复查 1 · 尚未核验生命线索/);
  assert.deepEqual(await stored(),empty);
  await shot('micro-preview');
  await confirm();await launch('continueFlight');await press('l');await click('logMicro');
  assert.equal(await q('microDesk').getAttribute('data-count'),'1');
  assert.equal(await q('microDesk').getAttribute('data-solved'),'false');
  assert.equal(await q('labBalance').innerText(),'29');
  assert.deepEqual(JSON.parse((await stored())[first]),records[first]);
  assert.deepEqual(JSON.parse((await stored())[ring]),JSON.parse(text).records[ring]);
  await shot('micro-transfer');
  report.micro={from:old.version,to:version,records:Object.keys(records).length,first:3,revisited:1,balance:29};
  await page.context().close();
}
// From a landed 0.23.0 flight. Its old B1 reading and field resource
// survive a fresh cut and a move to a second unrelated origin.
async function iceBackup(){
  const raw=JSON.parse(readFileSync(new URL('fixtures/v023-ice.json',import.meta.url)));
  const records=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,JSON.parse(v)]));
  const old={format:'astra-save',schema:1,version:'0.23.0',layoutId:'b1-01',
    seed:0x41535452,createdAt:'2026-12-14T14:28:00.000Z',records};
  const key='astra:research:1:ice:b1-01:core:6';
  const original=Object.keys(records).filter(k=>/:field:drift:4:|:micro:|:B1:|:sample:drift:/.test(k));
  assert.equal(original.length,5);
  await open(a.url+path);await backupFromTitle();
  const before=await stored();
  await load(JSON.stringify(old));
  assert.ok(await q('savePreview').isVisible(),await q('saveNotice').innerText());
  const summary=await q('saveSummary').innerText();
  assert.match(summary,/v0\.23\.0/);assert.match(summary,/余额 33 TP/);
  assert.match(summary,/显微复查 1/);assert.doesNotMatch(summary,/冰下取样/);
  assert.deepEqual(await stored(),before);
  await confirm();await launch('continueFlight');
  assert.equal((await data()).landed,'drift');
  await press('e');await step(47);
  assert.equal((await data()).fieldSite,'drift:4');
  await press('l');await click('bookIce');
  assert.equal(await q('iceDesk').getAttribute('data-cores'),'');
  await page.locator('[data-depth-pick="6"]').click();await click('iceTake');
  assert.equal(await q('iceDesk').getAttribute('data-cores'),'6');
  await press('Escape');await press('Escape');await click('openSave');
  const text=await download('v024-ice'),file=JSON.parse(text);
  assert.equal(file.records[key].depth,6);
  for(const k of original)assert.deepEqual(file.records[k],records[k],k);
  await page.context().close();

  await open(b.url+path);await backupFromTitle();
  const empty=await stored();
  file.records[key].depth=14;
  await load(JSON.stringify(file));
  assert.ok(await q('savePreview').isHidden());assert.deepEqual(await stored(),empty);
  await load(text);
  assert.match(await q('saveSummary').innerText(),/冰下取样 1 · 显微复查 0/);
  assert.deepEqual(await stored(),empty);await shot('ice-preview');
  await confirm();await launch('continueFlight');await press('l');await click('bookIce');
  assert.equal(await q('iceDesk').getAttribute('data-cores'),'6');
  assert.equal(await q('iceDesk').getAttribute('data-views'),'');
  assert.equal(await q('iceDesk').getAttribute('data-solved'),'false');
  assert.equal((await data()).tp,'33');
  const restored=await stored();
  for(const k of original)assert.deepEqual(JSON.parse(restored[k]),records[k],k);
  assert.deepEqual(JSON.parse(restored[key]),JSON.parse(text).records[key]);
  await shot('ice-transfer');
  report.ice={from:old.version,to:version,records:Object.keys(records).length,cores:[6],views:[],balance:33};
  await page.context().close();
}
async function directImport(){
  await open(b.url+path+'&start=flight');
  await press('Escape');await click('openSave');
  await load(readFileSync(output+'v020-ledger.json','utf8'));
  await confirm();
  assert.equal(new URL(page.url()).searchParams.has('start'),false);
  assert.ok(await q('continueFlight').isVisible());
  assert.deepEqual(JSON.parse((await stored())['astra:safe:1']),JSON.parse(old['astra:safe:1']));
  await shot('direct-import');
  await page.context().close();
}
async function twoTabs(){
  await open(a.url+path+'&start=flight');
  const other=await page.context().newPage();
  await other.goto(a.url+path+'&start=flight');
  // Playwright's controlled clock is shared by every page in the context.
  await step(3);
  assert.equal(await other.locator('#hud').getAttribute('data-focus'),'belt');
  await other.keyboard.down('f');
  await press('f',11);
  assert.equal(await other.locator('#hud').getAttribute('data-tp'),'4');
  assert.equal(await other.locator('#hud').getAttribute('data-discoveries'),'belt');
  await other.keyboard.up('f');
  await step(5);
  assert.equal((await data()).tp,'4');
  assert.equal((await data()).discoveries,'belt');
  assert.equal(Object.keys(await stored()).filter(k=>k.includes(':scan:belt')).length,1);
  await other.close();
  await page.context().close();
}
try{
  browser=await launchBrowser();
  report.browser=browser.version();
  await newGame();await offline();await transfer();await directImport();await previousBackup();await geologicalBackup();await waterBackup();await iceBackup();await twoTabs();
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS guide, skip, replay, offline feedback, v0.20.0 ledger, v0.20.1 + v0.21.0 + v0.22.0 + v0.23.0 backups, strata, micro, ice, cross-origin transfer, rollback, tabs and delivery',report.deliveredAtStep);
}catch(error){
  report.failure=error.stack;
  if(page&&!page.isClosed()){
    report.notice=await q('saveNotice').textContent({timeout:1000}).catch(()=>null);
    await page.screenshot({path:output+'failure.png',timeout:5000}).catch(()=>{});
  }
  throw error;
}finally{
  writeFileSync(output+'report.json',JSON.stringify(report,null,2));
  await browser?.close();
  a.server.close();b.server.close();
}
