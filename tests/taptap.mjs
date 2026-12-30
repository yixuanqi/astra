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
  for(const mode of ['start','background','blocked','muted','manual']){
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
    assert.deepEqual(errors,[]);
    console.log(mode,await page.evaluate(()=>[window.audio?.state,document.getElementById('hud').dataset.draws,calls]));
    await page.close();
  }
} finally {await browser.close()}
