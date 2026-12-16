// W3, W5. Seed only the original exported file via the shipped importer.
// Observe balances on screen and independently reopen a copy of the persisted
// evidence. Never replace live state or handlers inside the lab.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replay} from './voyage.mjs';
import {publicFiles} from '../tools/build.mjs';
import {flightGalaxy} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch,researchPrefix} from '../src/research.mjs';

const fixture=readFileSync(new URL('./fixtures/v0242-partial.json',import.meta.url),'utf8');
const view={width:1320,height:850};
const slide='sample:kiln:3',firstKey=researchPrefix+'B1:'+slide;
const forbidden=/labfixture|试验岩/i;
const early=/labfixture|试验岩|元素分析仪|轨道测重仪|金曜星|钻石星|棱镜林|雾晶谷|解理崖|ASTR-023/i;
// The standalone file embeds JavaScript as base64 modules. Inspect the
// decoded contents too, so hidden fixtures cannot slip past a text search.
function checkRelease(){
  for(const path of publicFiles){
    assert.doesNotMatch(path,/workshop-budget|fixtures|\.json$/);
    if(/\.(?:mjs|html|css)$/.test(path))assert.doesNotMatch(readFileSync('dist/'+path,'utf8'),forbidden,path);
  }
  const html=readFileSync('offline/ASTRA.html','utf8');
  assert.doesNotMatch(html,forbidden);
  const {imports}=JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.ok(Object.keys(imports).some(key=>key.includes('satellite-data.mjs')));
  for(const [key,url] of Object.entries(imports)){
    assert.match(url,/^data:text\/javascript;base64,/);
    assert.doesNotMatch(Buffer.from(url.split(',')[1],'base64').toString('utf8'),forbidden,key);
  }
  return {web:publicFiles.size,inline:Object.keys(imports).length};
}

const balance=async p=>Number(await p.locator('#labBalance').innerText());
const readFirst=p=>p.evaluate(k=>localStorage.getItem(k),firstKey);
const tech=k=>'[data-tech="'+k+'"]';

async function ledger({page,hit,report},stage,installed,measured=false){
  await hit('[data-tab="ledger"]');
  const summary=await page.locator('#labPage .labList>p').first().innerText();
  const rows=await page.locator('#labPage .labRow').evaluateAll(list=>list.map(row=>[
    row.querySelector('b').textContent,row.querySelector('strong').textContent
  ]));
  const sources=await page.locator('#labPage .labRow span').allTextContents();
  const db=new Map(await page.evaluate(()=>Object.entries(localStorage)));
  const storage=()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)});
  const d=createDiscovery(flightGalaxy,storage,{}),r=createResearch(d,storage,{},null);
  const screen=await balance(page),earned=measured?45:29,spent=12*installed.length;
  const record={stage,screen,summary,rows,sources,earned:r.earned,spent:r.spent,balance:r.balance,
    installed:r.installed,fieldPoints:r.fieldPoints,measurements:r.evidence};
  report.ledger.push(record);
  assert.deepEqual([r.earned,r.spent,r.balance,screen],[earned,spent,earned-spent,earned-spent]);
  assert.equal(r.fieldPoints,12);
  assert.deepEqual(r.installed,installed);
  assert.deepEqual(JSON.parse(db.get(researchPrefix+'installed')),installed);
  assert.equal(r.evidence.length,Number(measured));
  assert.equal(db.has(firstKey),measured);
  assert.deepEqual(sources.slice(0,2),['扫描 4 · 着陆 8 · 采样 5 · 观测 0','碎冠环 +12']);
  assert.equal(summary.replace(/\s+/g,''),'累计获得'+earned+'TP·研究支出'+spent+'TP·可用'+screen+'TP');
  assert.deepEqual(rows,[['基础发现','+17 TP'],['地标配对','+12 TP'],
    ...(measured?[['微观形态','+16 TP']]:[]),['回声测绘','−12 TP'],
    ...(installed.includes('B1')?[['样本显微','−12 TP']]:[])]);
  assert.doesNotMatch(await page.locator('#labPage').innerText(),early);
}

async function prepare({page,hit}){
  await hit('[data-tab="tree"]');
  await hit(tech('B1'));
  await hit('#labAction');
  assert.equal(await page.locator('#labSpecimen').inputValue(),slide);
  await hit('[data-grain="3"]');
  assert.ok(await page.locator('#labRecord').isDisabled());
  await hit('[data-light="dark"]');
  assert.ok(await page.locator('#labRecord').isEnabled());
  assert.equal(await balance(page),5);
}

async function duplicate(v){
  const {page,report,step,shot}=v;
  const opening=page.waitForEvent('popup');
  await page.evaluate(()=>{window.open(location.href,'_blank')});
  const peer=await opening;
  peer.on('pageerror',error=>report.errors.push(error.stack));
  peer.on('console',msg=>{if(msg.type()==='error'||/GL_INVALID_|shader error/i.test(msg.text()))report.errors.push(msg.text())});
  peer.on('requestfailed',req=>report.errors.push(req.url()));
  const other={page:peer,report,hit:async selector=>{
    report.controls.push(['peer-click',selector]);
    await peer.locator(selector).click();
  }};
  try{
    await peer.waitForLoadState('load');await peer.setViewportSize(view);await step(3);
    await peer.keyboard.press('k');
    await prepare(v);await prepare(other);await shot('ready');
    // Run both real Record handlers in a single task. The second page still
    // has its enabled button because storage events cannot dispatch in between.
    report.controls.push(['same-task DOM click','opener #labRecord','popup #labRecord']);
    report.submissions=await peer.evaluate(()=>[window.opener,window].map(tab=>{
      const doc=tab.document,button=doc.querySelector('#labRecord');
      const enabled=!button.disabled;
      button.click();
      return {enabled,message:doc.querySelector('#labStatus').textContent,
        balance:Number(doc.querySelector('#labBalance').textContent)};
    }));
    assert.deepEqual(report.submissions.map(s=>[s.enabled,s.balance]),[[true,21],[true,21]]);
    assert.match(report.submissions[0].message,/\+16 TP/);
    assert.match(report.submissions[1].message,/已复查/);
    await step(3);
    const raw=await readFirst(page);
    assert.equal(JSON.parse(raw).particle,3);
    assert.equal(await readFirst(peer),raw);
    for(const tab of [page,peer]){
      assert.equal(await tab.locator('[data-grain="3"]').getAttribute('data-seen'),'true');
      assert.ok(await tab.locator('#labRecord').isDisabled());
    }
    await shot('first-measurement');
    await ledger(other,'peer',['S1','B1'],true);
    await ledger(v,'opener',['S1','B1'],true);
    await shot('same-origin-ledger');
    return raw;
  }finally{await peer.close()}
}

async function checkCatalogue({page,hit,report}){
  report.catalogue=await page.evaluate(async()=>{
    const {flightGalaxy}=await import(new URL('src/catalog.mjs',location.href).href);
    const {codes,instruments}=await import(new URL('src/research.mjs',location.href).href);
    return {bodies:flightGalaxy.map(b=>[b.id,b.name]),equipment:codes.map(k=>[k,instruments[k].name])};
  });
  assert.equal(report.catalogue.bodies.length,59);
  assert.equal(report.catalogue.equipment.length,22);
  assert.equal(Object.fromEntries(report.catalogue.bodies).diamond,'钻石星');
  assert.equal(Object.fromEntries(report.catalogue.bodies).gold,'金曜星');
  assert.equal(Object.fromEntries(report.catalogue.equipment).E1,'元素分析仪');
  assert.equal(Object.fromEntries(report.catalogue.equipment).D1,'轨道测重仪');
  assert.doesNotMatch(JSON.stringify(report.catalogue),forbidden);
  await hit('[data-tab="gear"]');
  assert.ok(await page.locator('[data-inspect="B1"]').count());
  assert.doesNotMatch(await page.locator('#labPage').innerText(),early);
}

async function checkSearch({page,hit,key,step,report,shot}){
  await hit('#labExit');await step(2);await key('m');
  await hit('#starSearch');
  const search=page.locator('#starSearch'),results=page.locator('#starResults');
  await search.fill('001');
  assert.equal(await results.locator('[data-body="blue"]').count(),1);
  report.search={};
  for(const term of ['labfixture','元素分析仪','轨道测重仪','试验岩']){
    await search.fill(term);
    report.search[term]=await results.innerText();
    assert.equal(await results.locator('[data-body]').count(),0);
    assert.match(report.search[term],/没有匹配/);
  }
  await shot('empty-search');
}

await replay('workshop-ledger',{
  async web(v){
    const {page,report,key,hit,shot,step,state}=v;
    await page.setViewportSize(view);
    report.build=checkRelease();
    report.ledger=[];
    report.source='tests/fixtures/v0242-partial.json via shipped openBackup.preview + confirm';
    report.preview=await page.evaluate(async text=>{
      const {openBackup}=await import(new URL('src/backup.mjs',location.href).href);
      const backup=openBackup({events:{}});
      try{
        const summary=backup.preview(text);
        await backup.confirm();
        return summary;
      }finally{backup.dispose()}
    },fixture);
    assert.equal(report.preview.version,'0.24.2');
    assert.equal(report.preview.balance,17);
    await page.reload();await step(3);
    assert.equal((await state()).tp,'17');
    await key('k');await ledger(v,'import',['S1']);
    await hit('[data-tab="tree"]');await hit('#fieldTree');await hit(tech('S2'));
    assert.ok(await page.locator('#labAction').isDisabled());
    assert.match(await page.locator('#labAction').innerText(),/待取得依据/);
    assert.match(await page.locator('.labProof .pending').innerText(),/同一地标/);
    await shot('missing-evidence');
    await hit('#baseTree');await hit(tech('B1'));await hit('#labAction');
    assert.equal(await balance(page),17);
    await hit('#labAction');
    await page.locator(tech('B1')+'[data-owned="true"]').waitFor({timeout:5000});
    assert.equal(await balance(page),5);
    await hit('#deepTree');await hit(tech('S3'));
    assert.equal(await page.locator('.labProof .pending').count(),0);
    assert.ok(await page.locator('#labAction').isDisabled());
    assert.match(await page.locator('#labAction').innerText(),/还差 11 TP/);
    await shot('insufficient-balance');
    await ledger(v,'installed',['S1','B1']);
    await hit('#labExit');await step(2);await page.reload();await step(3);
    assert.equal((await state()).tp,'5');
    await key('k');await ledger(v,'before-first-measurement',['S1','B1']);
    await shot('reopened');
    const raw=await duplicate(v);
    await page.reload();await step(3);
    assert.equal((await state()).tp,'21');
    assert.equal(await readFirst(page),raw);
    await key('k');await ledger(v,'reloaded',['S1','B1'],true);
    await shot('reloaded-ledger');
    await checkCatalogue(v);
    await checkSearch(v);
  },
  async 'narrow-offline'(v){
    const {page,hit,key,step,shot,report}=v;
    await page.setViewportSize({width:640,height:320});
    // The preceding web route and W4 test the importer. Use its original
    // records here to isolate chart and receipt rendering in the single file.
    report.source='v0242-partial records, offline storage fixture';
    await page.evaluate(records=>{
      for(const [k,val] of Object.entries(records))localStorage.setItem(k,JSON.stringify(val));
    },JSON.parse(fixture).records);
    await page.reload();await step(3);await key('k');
    report.ledger=[];
    await ledger(v,'narrow',['S1']);
    for(const [width,height] of [[640,320],[390,844],[844,390]]){
      await page.setViewportSize({width,height});await step(3);
      const list=page.locator('#labPage');
      assert.ok(await list.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert.ok(await page.locator('#labExit').isVisible());
      assert.equal(await balance(page),17);
      await shot('ledger-'+width);
    }
    await checkSearch(v);
  }
});
