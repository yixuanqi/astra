// Real WebGL, keyboard, mouse and touch. Serve only bytes expanded from the
// release archive (case-sensitive). No fallback to the repo or dist/.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {join,extname} from 'node:path';
import {buffer} from 'node:stream/consumers';
import {promisify} from 'node:util';
import {yauzl} from 'playwright-core/lib/zipBundle';
import {sector} from '../src/catalog.mjs';
import {version,release} from '../src/version.mjs';
import {folder,archive,digest,trialFiles,packMedia} from '../tools/trial.mjs';
import {launchBrowser,stepRenderedFrames} from './launch.mjs';

const manifest=JSON.parse(readFileSync(join(folder,'manifest.json'),'utf8'));
assert.equal(manifest.version,version);
assert.equal(manifest.release,release);
const single=new URL('../offline/ASTRA.html',import.meta.url);
const out='reports/browser/trial',media=join(folder,'media');
for(const dir of [out,media])mkdirSync(dir,{recursive:true});
const report={passed:false,manifest,errors:[],captures:{},replays:{}};
const captures=new Map();
const near=sector.systems[0],target='#galaxyField [data-gx="'+near.id+'"]';
assert.equal(near.id,'gx01');

async function unzip(){
  const raw=readFileSync(join(folder,archive));
  assert.equal(digest(raw),manifest.sha256[archive]);
  assert.equal(digest(readFileSync(single)),manifest.sha256['offline/ASTRA.html']);
  const expected=trialFiles(),files=new Map();
  const zip=await promisify(yauzl.fromBuffer)(raw,{lazyEntries:true});
  try{
    assert.equal(zip.entryCount,expected.size);
    for(let i=0;i<zip.entryCount;i++){
      const next=once(zip,'entry');
      zip.readEntry();
      const [entry]=await next,name=entry.fileName;
      assert.ok(expected.has(name)&&!files.has(name),name);
      assert.equal(entry.uncompressedSize,expected.get(name).length,name);
      const stream=await promisify(zip.openReadStream.bind(zip))(entry);
      const data=await buffer(stream);
      assert.ok(data.equals(expected.get(name)),name);
      files.set(name,data);
    }
    return files;
  } finally {zip.close()}
}

async function local(handler){
  const server=createServer((req,res)=>{
    if(req.url==='/favicon.ico')return res.writeHead(204).end();
    handler(req,res);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {server,url:'http://127.0.0.1:'+server.address().port};
}
const files=await unzip();
const game=await local((req,res)=>{
  const path=req.url.split('?')[0];
  const name=path==='/astra/'?'index.html':path.slice('/astra/'.length);
  if(!path.startsWith('/astra/')||!files.has(name))return res.writeHead(403).end();
  const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.mp3':'audio/mpeg'}[extname(name)];
  res.writeHead(200,{'Content-Type':type??'text/plain','Cache-Control':'no-store'}).end(files.get(name));
});
const suffix='?start=flight&quality=low&metrics=1';
const host=await local((req,res)=>{
  const allow=req.url==='/allowed'?'allow="fullscreen; autoplay"':'';
  res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(
    '<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;height:1800px;background:#172238">'+
    '<button style="height:42px;width:110px">Focus host</button><br>'+
    '<iframe width="640" height="320" style="border:0" '+allow+' src="'+game.url+'/astra/index.html'+suffix+'"></iframe>');
});

let browser,page;
async function open(options){
  page=await browser.newPage(options);
  page.setDefaultTimeout(45000);
  page.on('pageerror',e=>report.errors.push(e.message.slice(0,250)));
  page.on('console',m=>{
    if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text().slice(0,250));
  });
  page.on('response',r=>{if(r.status()>=400)report.errors.push([r.status(),r.url().slice(0,180)])});
  page.on('requestfailed',r=>report.errors.push([r.failure().errorText,r.url().slice(0,180)]));
  await page.route(/^https?:/,route=>{
    const origin=new URL(route.request().url()).origin;
    return !options.offline && [host.url,game.url].includes(origin)?route.continue():route.abort();
  });
}
async function shot(name,dir=out,style){
  report.captures[name]=page.viewportSize();
  const png=await page.screenshot({path:join(dir,name+'.png'),style});
  if(dir===media)captures.set(name+'.png',png);
  assert.deepEqual(report.errors,[]);
}
const hud=frame=>frame.locator('#hud').evaluate(el=>({...el.dataset}));
const device=frame=>frame.locator('#space').evaluate(canvas=>{
  const gl=canvas.getContext('webgl2');
  return {gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),
    dpr:devicePixelRatio,offline:!navigator.onLine,buffer:[canvas.width,canvas.height]};
});

async function flight(offline){
  const label=offline?'offline':'zip';
  const log=report.replays[label]={clock:'100 ms frames, 120 Hz physics',offline};
  const wide={width:1440,height:810};
  await open({offline,viewport:wide,reducedMotion:'reduce'});
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  const step=async n=>{for(let i=0;i<n;i++)await page.clock.fastForward(100)};
  const key=async k=>{await page.keyboard.press(k);await step(3)};
  const hit=async selector=>{
    const el=page.locator(selector);
    await el.scrollIntoViewIfNeeded();
    const {x,y}=await el.evaluate(e=>{
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(!e.contains(document.elementFromPoint(x,y)))throw Error('Occluded '+e.textContent);
      return {x,y};
    });
    await page.mouse.click(x,y);
    await step(3);
  };
  if(!offline){
    // Dedicated cover layout of the game's own title scene. No retouching
    // of gameplay captures, no external art, fonts or edited flight data.
    await page.setViewportSize({width:1260,height:1000});
    await page.goto(game.url+'/astra/?quality=high');
    await step(5);
    await shot('cover',media,
      '#titleNav,#titleTools{display:none!important}'+
      '#openingSlate{width:49vw!important;left:6vw!important;bottom:39vh!important}'+
      '#opening h1{margin:0!important}#opening h1 span{font-size:3.4vw!important;margin-top:30px!important}');
    await page.setViewportSize(wide);
    await page.goto(game.url+'/astra/'+suffix);
    await step(3);
    await hit('#listenLink');
    await page.waitForURL(game.url+'/astra/listen/index.html');
    assert.equal(await page.locator('audio').count(),3);
    await hit('header a');
    await page.waitForURL(game.url+'/astra/index.html');
  }
  const url=offline?single.href+suffix:game.url+'/astra/?start=flight&quality=high&metrics=1';
  await page.goto(url);
  await step(4);
  log.device=await device(page);
  assert.equal(log.device.offline,offline);
  assert.equal((await hud(page)).tp,'0');
  assert.equal(await page.title(),'ASTRA · 星海漫游 '+manifest.release);
  if(!offline){
    await key('Escape');await hit('#auto');await key('Escape');
    assert.equal((await hud(page)).auto,'false');
    await key('h');
    await shot('01-liftoff',media);
    await key('h');
  }
  await key('2');
  await hit(target);
  const stage=()=>page.locator('#galaxyDetail').getAttribute('data-stage');
  assert.equal(await stage(),'anomaly');
  await hit('#galaxyObserve');
  assert.equal(await stage(),'candidate');
  await hit('#galaxyObserve');
  assert.equal(await stage(),'located');
  const bands=()=>page.locator('#galaxyBands').innerText();
  log.spectrum=await bands();
  assert.ok(log.spectrum.includes(near.temperature+' K'));
  if(!offline)await shot('02-spectrum',media);
  await hit('#galaxyTravel');
  await page.setViewportSize({width:640,height:360});
  await step(43);
  log.departure=await hud(page);
  assert.equal(log.departure.plan,'transit');
  assert.equal(log.departure.destination,near.id);
  for(let n=0;n<620 && (await hud(page)).cruisePhase!=='arrived';n+=5)await step(5);
  await page.setViewportSize(wide);
  await step(4);
  const arrival=log.arrival=await hud(page);
  assert.equal(arrival.cruisePhase,'arrived');
  assert.equal(arrival.system,near.id);
  assert.equal(arrival.pin,near.planet);
  assert.equal(+arrival.recoveries,0);
  assert.ok(Math.hypot(+arrival.vx,+arrival.vy,+arrival.vz)<.01);
  assert.ok(Math.hypot(...['x','y','z'].map((k,i)=>+arrival[k]-near.position[i]))<.06);
  await shot(label+'-arrived');
  await key('j');
  await key('b');
  await stepRenderedFrames(page,40);
  await page.keyboard.down('f');await stepRenderedFrames(page,17);await page.keyboard.up('f');await step(3);
  assert.equal(+(await hud(page)).tp,4);
  if(!offline){
    await shot('03-scan',media);
    await key('v');await step(7);await shot('04-rings',media);
  }
  await page.reload();await step(4);await key('2');await hit(target);
  assert.equal(await stage(),'surveyed');
  assert.equal(await bands(),log.spectrum);
  assert.equal(+(await hud(page)).tp,4);
  await shot(label+'-reloaded');
  await key('2');await key('k');await hit('[data-tab=archive]');
  const card=page.locator('[data-spectrum="'+near.id+'"]');
  assert.ok(await card.isVisible());
  log.archive=await card.innerText();
  assert.match(await page.locator('#labPage').innerText(),/银河测光[\s\S]+观测时距恒星/);
  console.log('PASS',label,'G01',arrival.tick,arrival.pin,log.spectrum,log.archive);
  await page.close();
}

// Observe the browser's mixed PCM before device output, without granting
// autoplay or changing system audio. Focus and scrolling use trusted input.
function monitor(){
  const connect=AudioNode.prototype.connect;
  const pcm=new Float32Array(4096);
  let tap;
  AudioNode.prototype.connect=function(...args){
    const result=connect.apply(this,args);
    if(args[0]===this.context.destination){
      tap=this.context.createAnalyser();
      tap.fftSize=pcm.length;
      connect.call(this,tap);
    }
    return result;
  };
  window.sampleFlight=()=>{
    if(!tap)return null;
    tap.getFloatTimeDomainData(pcm);
    return {state:tap.context.state,peak:Math.max(...pcm)};
  };
}

async function embedded(allowed){
  const label=allowed?'allowed':'restricted';
  const log=report.replays[label]={clock:'real',viewport:[844,390],iframe:[640,320]};
  await open({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  await page.addInitScript(monitor);
  await page.goto(host.url+'/'+label);
  const frame=page.frame({url:game.url+'/astra/index.html'+suffix});
  const tap=selector=>frame.locator(selector).tap();
  const until=state=>frame.waitForFunction(state);
  await until(()=>+document.querySelector('#hud').dataset.tick>0);
  log.device=await device(frame);
  assert.equal(await frame.evaluate(()=>document.fullscreenEnabled),allowed);
  assert.equal(await frame.evaluate(()=>window.sampleFlight()),null);
  await tap('#enableFlightSound');
  await until(()=>document.hasFocus() && document.querySelector('#hud').dataset.sound==='true');
  log.audio=await (await until(()=>{
    const audio=window.sampleFlight();
    return audio?.state==='running' && audio.peak>.0001 && audio;
  })).jsonValue();
  await page.keyboard.down('w');
  await until(()=>document.querySelector('#hud').dataset.throttle==='1');
  await page.locator('button').tap();
  await until(()=>!document.hasFocus() && document.querySelector('#hud').dataset.throttle==='0');
  await page.keyboard.up('w');
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,points=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
  const boost=await frame.locator('#boost').boundingBox();
  await touch('touchStart',[{id:1,x:boost.x+boost.width/2,y:boost.y+boost.height/2}]);
  await until(()=>document.querySelector('#hud').dataset.throttle==='1');
  await touch('touchEnd');
  await until(()=>document.querySelector('#hud').dataset.throttle==='0');
  await tap('#pause');
  const panel=frame.locator('#panel');
  log.paused=(await hud(frame)).tick;
  const rect=await panel.boundingBox();
  const point=y=>[{id:2,x:rect.x+rect.width*.2,y:rect.y+rect.height*y}];
  await touch('touchStart',point(.85));
  for(let i=8;i>=2;i--)await touch('touchMove',point(i/10));
  await touch('touchEnd');
  await until(()=>document.querySelector('#panel').scrollTop>0);
  log.scroll=await panel.evaluate(el=>el.scrollTop);
  assert.equal(await page.evaluate(()=>scrollY),0);
  await shot(label+'-scroll');
  await tap('#fullscreen');
  if(allowed){
    await until(()=>document.fullscreenElement && document.querySelector('#fullscreen').getAttribute('aria-pressed')==='true');
    assert.ok(await page.evaluate(()=>document.fullscreenElement===document.querySelector('iframe')));
    await shot(label+'-fullscreen');
    await tap('#fullscreen');
    await until(()=>!document.fullscreenElement && document.querySelector('#fullscreen').getAttribute('aria-pressed')==='false');
    assert.ok(await page.evaluate(()=>!document.fullscreenElement));
  }else{
    assert.ok(await frame.evaluate(()=>!document.fullscreenElement));
    log.notice=await frame.locator('#screenNotice').innerText();
    assert.match(log.notice,/无法全屏/);
    await shot(label+'-fallback');
  }
  await tap('#openScreen');
  await tap('#installApp');
  assert.match(await frame.locator('#installNote').innerText(),/单独打开/);
  await tap('#closeScreen');
  assert.equal(await frame.locator('#screenOptions').isVisible(),false);
  await tap('#openFeedback');
  await frame.locator('#feedbackInput').fill('旋转之后');
  assert.ok((await frame.locator('#feedbackPreview').inputValue()).includes('旋转之后'));
  await tap('#closeFeedback');
  assert.equal((await hud(frame)).tick,log.paused);
  await tap('#map');await tap('#starGalaxy');await tap(target);await tap('#galaxyObserve');
  assert.equal(await frame.locator('#galaxyDetail').getAttribute('data-stage'),'candidate');
  await shot(label+'-touch');
  await page.reload();
  const restored=page.frame({url:game.url+'/astra/index.html'+suffix});
  for(const s of ['#pause','#map','#starGalaxy',target])await restored.locator(s).tap();
  log.saved=await restored.locator('#galaxyDetail').getAttribute('data-stage');
  assert.equal(log.saved,'candidate');
  assert.equal(await page.evaluate(()=>localStorage.length),0);
  console.log('PASS cross-origin iframe',label,log);
  await page.close();
}

try{
  browser=await launchBrowser();
  report.browser=browser.version();
  await flight(false);
  await flight(true);
  await embedded(false);
  await embedded(true);
  assert.deepEqual(report.errors,[]);
  assert.equal(captures.size,5);
  report.media=await packMedia(captures);
  console.log('Built media kit',report.media);
  report.passed=true;
} catch(error){
  report.failure=error.stack;
  if(page&&!page.isClosed())await shot('failure-'+Date.now()).catch(()=>{});
  throw error;
} finally {
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  for(const {server} of [game,host])server.close();
}
