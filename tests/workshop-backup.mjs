// W4. Every source file was downloaded by its own offline release.
// Exercise the built save desk with no network or preloaded destination.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {launchBrowser} from './launch.mjs';
import {mixed,safe} from './legacy-anchors.mjs';
import {release,version} from '../src/version.mjs';

const output='reports/browser/workshop-backup/';
mkdirSync(output,{recursive:true});
const browser=await launchBrowser();
const report={version,browser:browser.version(),passed:false,errors:[],transfers:[]};
const stored=page=>page.evaluate(()=>({...localStorage}));

async function desk(page){
  await page.click('#titleSettings');
  await page.click('#openSave');
  await page.waitForSelector('#saveDesk');
  assert.equal(await page.title(),'ASTRA · 星海漫游 '+release);
}

async function preview(page,path,source,balance,installed){
  await page.setInputFiles('#importFile',path);
  await page.waitForSelector('#savePreview');
  const summary=await page.innerText('#saveSummary');
  assert.ok(summary.startsWith('v'+source),summary);
  assert.ok(summary.includes('余额 '+balance+' TP'),summary);
  assert.ok(summary.includes('设备 '+installed+' ·'),summary);
  return summary;
}

async function confirmAndExport(page,name,expected){
  // Confirmation reloads the page in production, including a no-op import.
  await Promise.all([page.waitForEvent('load'),page.click('#confirmImport')]);
  await desk(page);
  const [file]=await Promise.all([page.waitForEvent('download'),page.click('#exportSave')]);
  assert.ok(file.suggestedFilename().includes('v'+version+'-'));
  const path=output+name+'.json';
  await file.saveAs(path);
  const result=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(result.version,version);
  assert.equal(result.schema,1);
  assert.deepEqual(result.records,expected);
  return path;
}

async function transfer(name,source,count,balance){
  const path='tests/fixtures/'+name+'.json';
  const original=JSON.parse(readFileSync(path,'utf8'));
  const {records}=original,installed=records['astra:research:1:installed']??[];
  assert.equal(original.version,source);
  assert.equal(original.schema,1);
  assert.equal(Object.keys(records).length,count);
  const page=await browser.newPage({viewport:{width:1024,height:680},acceptDownloads:true,offline:true});
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))report.errors.push(r.url())});
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text())});
  await page.goto(pathToFileURL('offline/ASTRA.html').href+'?quality=low');
  await desk(page);
  const empty=await stored(page);
  assert.equal(await page.isVisible('#continueFlight'),false);
  const summary=await preview(page,path,source,balance,installed.length);
  assert.deepEqual(await stored(page),empty);
  await page.screenshot({path:output+name+'-preview.png'});
  await page.click('#cancelImport');
  assert.ok(await page.isHidden('#savePreview'));
  assert.deepEqual(await stored(page),empty);
  await preview(page,path,source,balance,installed.length);
  const exported=await confirmAndExport(page,name+'-export',records);
  const before=await stored(page);
  await preview(page,exported,version,balance,installed.length);
  await confirmAndExport(page,name+'-repeat',records);
  assert.deepEqual(await stored(page),before);

  // Each rejection must leave this non-empty save byte-for-byte intact.
  const damaged=structuredClone(original);
  if(name==='v0242-scan')damaged.records={};
  else if(name==='v0242-partial')damaged.records['astra:research:1:field:kiln:3:sample'].reward=12;
  else if(name==='v0242-satellites'){
    damaged.records['astra:research:1:field:kiln:3:sample']=records['astra:research:1:field:rime:3:sample'];
  }else if(name==='v0250-solved'||name==='v0250-sample'){
    delete damaged.records['astra:research:1:ancient:'+original.layoutId+':plan'];
  }else if(name==='v0250-prior'||name==='v0250-plan'){
    damaged.records['astra:research:1:metal:'+original.layoutId+':contrast']={choice:'texture'};
  }else if(name.startsWith('v0260-')){
    if(name==='v0260-solved')delete damaged.records['astra:research:1:metal:'+original.layoutId+':gold:a'];
    else if(name==='v0260-partial')damaged.records['astra:research:1:field:diamond:2:sample']=records['astra:research:1:field:gold:2:sample'];
    else damaged.records['astra:research:1:metal:'+original.layoutId+':15'].readings[0]++;
  }else delete damaged.records['astra:research:1:ice:'+original.layoutId+':core:6'];
  await page.setInputFiles('#importFile',{
    name:'damaged.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(damaged))
  });
  await page.waitForSelector('#saveNotice:text("未变")');
  assert.ok(await page.isHidden('#savePreview'));
  assert.deepEqual(await stored(page),before);
  assert.deepEqual(report.errors,[]);
  // A simulated crossing is kept separate from the untouched browser exports.
  if(name==='v0260-solved'){
    const crossing=mixed(),upload={
      name:'crossing.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crossing))
    };
    await page.setViewportSize({width:640,height:320});
    const message=await preview(page,upload,source,balance,installed.length);
    assert.match(message,/1 个旧安全点/);
    assert.match(message,/安全点 2 ·/);
    await page.locator('#saveSummary').screenshot({path:output+'crossing.png'});
    await page.click('#cancelImport');
    assert.deepEqual(await stored(page),before);
    await preview(page,upload,source,balance,installed.length);
    crossing.records[safe].splice(1,1);
    await confirmAndExport(page,'crossing',crossing.records);
    report.crossing=message;
    assert.deepEqual(report.errors,[]);
  }
  report.transfers.push({name,source,count,balance,installed,summary,rejected:await page.innerText('#saveNotice')});
  await page.context().close();
  console.log('PASS',name,count,'records',balance,'TP');
}

try{
  await transfer('v0242-scan','0.24.2',2,4);
  await transfer('v0242-partial','0.24.2',8,17);
  await transfer('v0242-satellites','0.24.2',32,135);
  await transfer('v0240-ice','0.24.0',80,127);
  await transfer('v0241-ice','0.24.1',80,127);
  await transfer('v0250-ice','0.25.0',16,0);
  await transfer('v0250-prior','0.25.0',86,111);
  await transfer('v0250-plan','0.25.0',87,111);
  await transfer('v0250-sample','0.25.0',88,111);
  await transfer('v0250-solved','0.25.0',89,111);
  await transfer('v0260-partial','0.26.0',34,47);
  await transfer('v0260-optics','0.26.0',43,55);
  await transfer('v0260-orbit','0.26.0',45,39);
  await transfer('v0260-solved','0.26.0',54,7);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
}finally{
  writeFileSync(output+'summary.json',JSON.stringify(report,null,2));
  await browser.close();
}
