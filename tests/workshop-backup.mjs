// W4. Every source file was downloaded by its own offline release.
// Exercise the built save desk with no network or preloaded destination.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {launchBrowser} from './launch.mjs';
import {mixed,safe} from './legacy-anchors.mjs';
import {release,version} from '../src/version.mjs';
import {flightGalaxy,layoutId} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {riftRocks,riftClearance} from '../src/rift.mjs';

const output='reports/browser/workshop-backup/';
mkdirSync(output,{recursive:true});
const browser=await launchBrowser();
const report={version,browser:browser.version(),passed:false,errors:[],transfers:[]};
const stored=page=>page.evaluate(()=>({...localStorage}));

// A separate copy of the untouched download receives a checkpoint from
// the pre-rift solver. Its orbit and landing are still safe in this release.
function insideRidge(original){
  const sim=createFlightSession({...flightConfig,bodies:flightGalaxy,layoutId,rift:false,
    position:riftRocks[0].center.slice(),velocity:[0,0,0]});
  sim.advance(7,()=>({mode:'manual',strafe:.005}));
  const [recent]=sim.safeAnchors();
  assert.equal(recent.kind,'recent');
  assert.ok(riftClearance(recent.position)<0);
  const copy=structuredClone(original);
  copy.records[safe].splice(1,0,recent);
  return copy;
}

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
  const crystal='astra:research:1:metal:'+original.layoutId+':diamond:';
  const rift='astra:rift:1:'+original.layoutId+':';
  if(source==='0.30.0'||source==='0.30.1')assert.match(summary,/生命之源 · 已预测 · 旁孔已封存 · 双场 3\/3 · 已核验/);
  if(source==='0.29.0'){
    const linked=name!=='v0290-ice',chapter=name==='v0290-solved';
    assert.ok(installed.includes('B1'));
    assert.ok(records[safe].some(a=>a.kind==='landed'&&a.bodyId==='drift'));
    assert.match(summary,/冰下取样 5 · 显微复查 5 · 已标记 10 m · 已核验深度/);
    assert.equal(summary.includes('已比对旧样'),linked,summary);
    assert.equal(summary.includes('远古回声 · 预测前观测 · 已预测 · 已复测 · 已核验'),chapter,summary);
    assert.doesNotMatch(summary,/生命之源/);
  }
  if(source==='0.28.0'){
    const flown=name==='v0280-rift',measured=name==='v0280-profile';
    assert.deepEqual(installed,flown?[]:['S1']);
    assert.equal(records[safe][0].kind,flown?'recent':'landed');
    assert.equal(records['astra:research:1:S1:blue']?.trace.length,measured?17:undefined);
    assert.ok(summary.includes('科研记录 '+Number(measured)+' ·'),summary);
    assert.equal(summary.includes('断弦裂隙 · 4 处实测视线'),flown,summary);
  }
  if(source==='0.27.0'){
    const angles=name==='v0270-single'?[20]:name==='v0270-near'?[20,40]:[20,40,65];
    const solved=angles.length===3;
    assert.deepEqual(installed,name==='v0270-low'?['S1','S3','E1']:['S1','S3']);
    for(const a of angles)assert.equal(records[crystal+'beam:'+a].angle,a);
    assert.equal(records[crystal+'face']?.choice,solved?4:undefined);
    assert.ok(summary.includes('晶光之境 · 折射 '+angles.length+' 档 · 轨道 0 档'),summary);
    assert.equal(summary.includes('轨道 0 档 · 已核验'),solved,summary);
  }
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
  }else if(source==='0.27.0'){
    if(name==='v0270-single')damaged.records[crystal+'beam:20'].readings[0].inside++;
    else if(name==='v0270-near')damaged.records[crystal+'face']={
      v:1,choice:4,first:records[crystal+'beam:20'],last:records[crystal+'beam:40']
    };
    else if(name==='v0270-solved')delete damaged.records[crystal+'beam:65'];
    else damaged.records['astra:research:1:installed'].push('D1');
  }else if(source==='0.28.0'){
    if(name==='v0280-rift')damaged.records[rift+'wide']=records[rift+'narrow'];
    else if(name==='v0280-installed')damaged.records['astra:research:1:echoRig']={deployed:true};
    else delete damaged.records['astra:research:1:installed'];
  }else if(source==='0.29.0'){
    if(name==='v0290-ice')damaged.records['astra:research:1:origin:'+original.layoutId+':plan']={choice:'depth'};
    else if(name==='v0290-linked')delete damaged.records['astra:research:1:ice:'+original.layoutId+':core:10'];
    else delete damaged.records['astra:research:1:ancient:'+original.layoutId+':sample'];
  }else if(source==='0.30.0'){
    delete damaged.records['astra:research:1:origin:'+original.layoutId+':view10'];
  }else if(source==='0.30.1'){
    damaged.records['astra-device-pace-v1']='smooth';
  }else delete damaged.records['astra:research:1:ice:'+original.layoutId+':core:6'];
  await page.setInputFiles('#importFile',{
    name:'damaged.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(damaged))
  });
  await page.waitForSelector('#saveNotice:text("未变")');
  assert.ok(await page.isHidden('#savePreview'));
  assert.deepEqual(await stored(page),before);
  assert.deepEqual(report.errors,[]);
  // A simulated crossing is kept separate from the untouched browser exports.
  if(name==='v0260-solved'||name==='v0270-solved'){
    const ridge=name==='v0270-solved',label=ridge?'ridge':'crossing';
    const crossing=ridge?insideRidge(original):mixed(),upload={
      name:'crossing.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crossing))
    };
    await page.setViewportSize({width:640,height:320});
    const message=await preview(page,upload,source,balance,installed.length);
    assert.match(message,/1 个旧安全点/);
    assert.match(message,/安全点 2 ·/);
    await page.locator('#saveSummary').screenshot({path:output+label+'.png'});
    await page.click('#cancelImport');
    assert.deepEqual(await stored(page),before);
    await preview(page,upload,source,balance,installed.length);
    crossing.records[safe].splice(1,1);
    await confirmAndExport(page,label,crossing.records);
    report[label]=message;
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
  await transfer('v0270-single','0.27.0',35,13);
  await transfer('v0270-near','0.27.0',36,13);
  await transfer('v0270-solved','0.27.0',38,21);
  await transfer('v0270-low','0.27.0',38,1);
  await transfer('v0280-rift','0.28.0',10,4);
  await transfer('v0280-installed','0.28.0',13,13);
  await transfer('v0280-profile','0.28.0',14,29);
  await transfer('v0290-ice','0.29.0',23,12);
  await transfer('v0290-linked','0.29.0',81,135);
  await transfer('v0290-solved','0.29.0',90,119);
  await transfer('v0300-solved','0.30.0',96,119);
  await transfer('v0301-solved','0.30.1',96,119);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
}finally{
  writeFileSync(output+'summary.json',JSON.stringify(report,null,2));
  await browser.close();
}
