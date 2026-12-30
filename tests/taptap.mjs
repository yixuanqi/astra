import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {buffer} from 'node:stream/consumers';
import {yauzl} from 'playwright-core/lib/zipBundle';
import {launchBrowser} from './launch.mjs';
import {folder,digest} from '../tools/trial.mjs';

const manifest=JSON.parse(readFileSync(folder+'/taptap-manifest.json'));
const bytes=readFileSync(folder+'/'+manifest.archive);
assert.equal(digest(bytes),manifest.sha256[manifest.archive]);
const zip=await promisify(yauzl.fromBuffer)(bytes,{lazyEntries:true});
const files=new Map();
for(let i=0;i<zip.entryCount;i++){
  const entry=once(zip,'entry');
  zip.readEntry();
  const [file]=await entry;
  files.set('/'+file.fileName,await buffer(await promisify(zip.openReadStream.bind(zip))(file)));
}
zip.close();
const types={js:'text/javascript',css:'text/css',html:'text/html',mp3:'audio/mpeg'};
const browser=await launchBrowser();
try {
  for(const mode of ['archive','start','background','blocked','muted','manual']){
    const errors=[];
    const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:844,height:390},
      reducedMotion:mode==='background'?'no-preference':'reduce'});
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const path=new URL(route.request().url()).pathname;
      return files.has(path)?route.fulfill({body:files.get(path),contentType:types[path.split('.').pop()]}):
        route.fulfill({status:404});
    });
    await page.addInitScript(mode=>{
      localStorage.setItem('astra-device-landscape-v1','on');
      if(mode==='muted')localStorage.setItem('astra:muted:1','1');
      window.calls=[];
      Element.prototype.requestFullscreen=()=>{calls.push('full');return new Promise(()=>{})};
      screen.orientation.lock=()=>{calls.push('lock');return Promise.resolve()};
      window.AudioContext=new Proxy(AudioContext,{construct(target,args){
        const ctx=window.audio=new target(...args);
        if(mode==='blocked')ctx.createStereoPanner=()=>{throw Error('Unavailable')};
        return ctx;
      }});
    },mode);
    if(mode==='archive'){
      const {records}=JSON.parse(readFileSync(new URL('fixtures/v0301-solved.json',import.meta.url)));
      await page.addInitScript(data=>{
        for(const [key,value] of Object.entries(data))localStorage.setItem(key,JSON.stringify(value));
      },records);
      await page.goto('https://game.test/index.html?metrics');
      await page.tap('#titleLog');
      const row=page.locator('#roverSamples details').filter({hasText:'盐度'}).first();
      if(!await row.evaluate(el=>el.open))await row.locator('summary').tap();
      await row.locator('button').tap();
      assert.match(await page.innerText('#sampleReading'),/水温.*盐度/);
      assert.equal(await page.innerText('#sampleScope'),'显微观察');
      await page.tap('#sampleScope');
      assert.equal(await page.inputValue('#labSpecimen'),'sample:blue:4');
      assert.deepEqual(errors,[]);
      await page.tap('#close');
      await page.tap('#titleLog');
      await page.tap('#bookTrail');
      assert.match(await page.innerText('#trailWater'),/水温.*盐度/);
      assert.equal(await page.innerText('#trailAction'),'重看跨星比对');
      await page.tap('#trailAction');
      assert.equal(await page.getAttribute('#iceDesk','data-linked'),'true');
      assert.deepEqual(errors,[]);
      console.log('archive: exact B1 slide and linked ice evidence restored');
      await page.close();
      continue;
    }
    await page.goto('https://game.test/index.html?metrics');
    const wide=page.locator('#wideStart');
    await wide.waitFor();
    assert.equal(await wide.getAttribute('aria-checked'),'false');
    assert.ok(!await page.evaluate(()=>!!window.audio));
    if(mode==='background'){
      await page.touchscreen.tap(420,170);
      await page.waitForFunction(()=>window.audio?.state==='running');
      if(await page.locator('#skipIntro').isVisible())await page.tap('#skipIntro');
    }
    if(mode==='manual')await wide.tap();
    await page.tap('#startFlight');
    await page.waitForFunction(()=>document.getElementById('opening').hidden &&
      +document.getElementById('hud').dataset.draws>=3);
    await page.locator('#pause').waitFor();
    assert.deepEqual(await page.evaluate(()=>calls),mode==='manual'?['full']:[]);
    if(mode==='muted')assert.equal(await page.evaluate(()=>!!window.audio),false);
    else if(mode!=='blocked')await page.waitForFunction(()=>window.audio?.state==='running');
    if(mode==='start'){
      await page.screenshot({path:folder+'/flight.png'});
      await page.tap('#pause');
      for(const [name,ids] of Object.entries({
        flight:['view','photo','plan','map','log','guideOutposts','hide','modeGuided'],
        media:['sound','mixToggle','detail','energy'],
        tools:['openScreen','openSave','openFeedback','instructions']
      })){
        await page.tap('#pocketTabs [data-page="'+name+'"]');
        for(const id of ids)assert.ok(await page.isVisible('#'+id),name+' '+id);
        await page.screenshot({path:folder+'/'+name+'-menu.png'});
      }
      await page.setViewportSize({width:640,height:320});
      await page.tap('#pocketTabs button[data-page="flight"]');
      for(const id of ['view','photo','plan','map','log','guideOutposts','hide']){
        await page.locator('#'+id).scrollIntoViewIfNeeded();
        assert.ok(await page.locator('#'+id).evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }),id);
      }
      await page.screenshot({path:folder+'/small.png'});
      assert.ok(await page.evaluate(()=>{
        const panel=document.querySelector('#panel'),resume=document.querySelector('#resume');
        return resume.getBoundingClientRect().bottom<=panel.getBoundingClientRect().bottom;
      }),'short landscape resume button clipped');
      await page.setViewportSize({width:844,height:390});
      await page.tap('#pocketTabs button[data-page="media"]');
      await page.tap('#motionToggle');
      await page.tap('#resume');
      await page.waitForSelector('#panel',{state:'hidden'});
      await page.waitForFunction(()=>window.audio.state==='running');
      for(const [key,limit] of [['w',13],['Shift',32]]){
        await page.keyboard.down(key);
        await page.waitForFunction(n=>Number(document.querySelector('#speed').textContent)>=n-.08 &&
          +document.querySelector('#hud').dataset.engineLoad<.2,limit,{timeout:60000});
        console.log('limit',limit,await page.innerText('#motion'));
        await page.keyboard.up(key);
      }
      await page.waitForFunction(()=>document.querySelector('#motion').textContent==='高速滑行');
      assert.ok(Number(await page.innerText('#speed'))>28);
      await page.screenshot({path:folder+'/coast.png'});
      await page.tap('#pause');
      await page.setViewportSize({width:640,height:320});
      await page.tap('#pocketTabs button[data-page="flight"]');
      await page.tap('#plan');
      await page.waitForSelector('#autoLand');
      assert.ok(await page.locator('#autoLand').evaluate(b=>{
        const r=b.getBoundingClientRect();
        return r.top>=0 && r.bottom<=innerHeight && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b;
      }),'automatic landing available without scrolling');
      assert.doesNotMatch(await page.innerText('#planner'),/按住? [A-Z]\b|或 G /);
      await page.screenshot({path:folder+'/landing.png'});
    }
    assert.deepEqual(errors,[]);
    console.log(mode,await page.evaluate(()=>[window.audio?.state,document.getElementById('hud').dataset.draws,calls]));
    await page.close();
  }
} finally {await browser.close()}
