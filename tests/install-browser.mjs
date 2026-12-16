// Real built game, touch input and asset requests in Chromium. Only the
// OS install hooks, Safari identification and standalone state are simulated.
// No install action is sent to the host. A device trial is still required.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {launchBrowser} from './launch.mjs';
import {startServer} from '../tools/serve.mjs';
import {version,release} from '../src/version.mjs';

const out='reports/browser/install/';
mkdirSync(out,{recursive:true});
const report={version,passed:false,errors:[],screens:{},
  simulated:['Safari identification','standalone mode','install events','navigator.install']};
const {server,url}=await startServer();
const base=url+'PhotoGallery/astra/',query='?start=flight&quality=low';
const safari='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
let browser,page,game,paused,storage;
const q=selector=>game.locator(selector);
const button=()=>q('#installApp');
const tap=selector=>q(selector).tap();
const read=()=>game.evaluate(()=>({tick:document.querySelector('#hud').dataset.tick,storage:{...localStorage}}));

async function open({ios=false,standalone=false,offline=false,embedded=false}={}){
  page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,
    offline,reducedMotion:'reduce',...(ios?{userAgent:safari}:{})});
  page.setDefaultTimeout(60000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text())});
  page.on('response',r=>{if(r.status()>=400)report.errors.push([r.status(),r.url()])});
  page.on('request',r=>{if(offline&&/^https?:/.test(r.url()))report.errors.push(r.url())});
  await page.addInitScript(({ios,standalone})=>{
    // Never allow a native prompt on the test machine.
    window.addEventListener('beforeinstallprompt',e=>{
      if(e.isTrusted){e.preventDefault();e.stopImmediatePropagation()}
    },true);
    Object.defineProperty(navigator,'install',{configurable:true,value:undefined});
    if(ios)Object.defineProperty(navigator,'standalone',{value:standalone});
    if(!ios&&standalone){
      const match=window.matchMedia.bind(window);
      window.matchMedia=query=>{
        const result=match(query);
        if(query==='(display-mode: standalone)')Object.defineProperty(result,'matches',{value:true});
        return result;
      };
    }
    window.promptCalls=[];
  },{ios,standalone});
  const target=offline?new URL('../offline/ASTRA.html'+query,import.meta.url).href:base+query;
  if(embedded){
    const wrapper=url+'embed.html';
    await page.route(wrapper,r=>r.fulfill({contentType:'text/html',body:
      '<!doctype html><meta name="viewport" content="width=device-width"><iframe style="position:fixed;inset:0;width:100%;height:100%;border:0" src="'+target+'"></iframe>'}));
    await page.goto(wrapper);
    game=page.frame({url:target});
    assert.ok(game&&game!==page.mainFrame());
  }else{
    await page.goto(target);
    game=page.mainFrame();
  }
  await game.waitForFunction(()=>+document.querySelector('#hud')?.dataset.tick>0);
  assert.equal(await game.title(),'ASTRA · 星海漫游 '+release);
  await tap('#pause');await tap('#openScreen');
  await q('#screenOptions[open]').waitFor();
  await button().waitFor();
  ({tick:paused,storage}=await read());
}
async function finish(){
  assert.deepEqual(await read(),{tick:paused,storage},'installation UI changed the flight or save');
  await tap('#closeScreen');
  await q('#screenOptions').waitFor({state:'hidden'});
  await tap('#resume');
  await game.waitForFunction(t=>Number(document.querySelector('#hud').dataset.tick)>Number(t),paused);
  await page.context().close();
  assert.deepEqual(report.errors,[]);
}
async function capture(name,pattern){
  const target=pattern?q('#installNote'):button();
  await target.waitFor();
  await target.scrollIntoViewIfNeeded();
  const text=await target.innerText();
  if(pattern)assert.match(text,pattern);
  assert.ok(await target.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'installation text overflow');
  report.screens[name]={text,button:await button().innerText(),disabled:await button().isDisabled()};
  await page.screenshot({path:out+name+'.png',scale:'css'});
}
async function manifest(){
  const info=await game.evaluate(async()=>{
    const href=document.querySelector('link[rel=manifest]').href;
    const res=await fetch(href);
    const data=await res.json();
    const apple=document.querySelector('link[rel=apple-touch-icon]');
    const sizes=await Promise.all([...data.icons,{src:apple.href,sizes:apple.sizes.value}].map(async icon=>{
      const img=new Image();
      img.src=new URL(icon.src,href).href;
      await img.decode();
      return {src:img.src,expected:icon.sizes,width:img.naturalWidth,height:img.naturalHeight};
    }));
    return {href,status:res.status,mime:res.headers.get('content-type'),sizes,
      start:new URL(data.start_url,href).href,scope:new URL(data.scope,href).href,
      display:data.display,orientation:data.orientation};
  });
  // Ask Chromium to parse the real linked manifest too. System prompts and
  // platform-specific eligibility stay separate from manifest validation.
  const session=await page.context().newCDPSession(page);
  const app=await session.send('Page.getAppManifest');
  const {installabilityErrors}=await session.send('Page.getInstallabilityErrors');
  await session.detach();
  report.chromium={url:app.url,errors:app.errors,installabilityErrors};
  assert.equal(app.url,info.href);
  assert.deepEqual(app.errors,[]);
  assert.deepEqual(JSON.parse(app.data),JSON.parse(readFileSync(new URL('../manifest.webmanifest',import.meta.url))));
  report.manifest=info;
  assert.equal(info.href,base+'manifest.webmanifest');
  assert.equal(info.status,200);assert.match(info.mime,/^application\/manifest\+json/);
  assert.deepEqual([info.start,info.scope,info.display,info.orientation],[base,base,'standalone','any']);
  for(const icon of info.sizes){
    assert.ok(icon.src.startsWith(base+'icons/'));
    assert.equal(icon.width+'x'+icon.height,icon.expected);
  }
  for(const width of [180,192,512])assert.ok(info.sizes.some(i=>i.width===width));
}
async function offer(denied=false){
  return game.evaluate(denied=>{
    const e=new Event('beforeinstallprompt',{cancelable:true});
    e.userChoice=new Promise(resolve=>{window.chooseInstall=outcome=>resolve({outcome})});
    e.prompt=async()=>{
      window.promptCalls.push(navigator.userActivation.isActive);
      if(denied)throw new DOMException('Installation not allowed','NotAllowedError');
    };
    window.dispatchEvent(e);
    return e.defaultPrevented;
  },denied);
}
async function promptFlow(){
  await open();await manifest();
  assert.equal(await offer(),true);
  assert.deepEqual(await game.evaluate(()=>window.promptCalls),[]);
  await button().tap();
  assert.ok(await button().isDisabled(),'pending prompt must not repeat');
  await game.evaluate(()=>window.chooseInstall('dismissed'));
  await capture('cancelled',/已取消安装/);
  await button().tap();
  await capture('manual',/浏览器菜单.*添加到主屏幕/);
  assert.deepEqual(await game.evaluate(()=>window.promptCalls),[true]);
  assert.equal(await offer(true),true);
  await button().tap();
  await capture('denied',/未能打开安装提示/);
  assert.ok(await button().isEnabled());
  // Browsers exposing navigator.install can also offer an install without
  // an event. Simulate its promise and check it addresses this subpath.
  await game.evaluate(()=>{
    Object.defineProperty(navigator,'install',{value:async options=>{
      window.installCall=[options.manifestId,navigator.userActivation.isActive];
    }});
  });
  await button().tap();
  assert.deepEqual(await game.evaluate(()=>window.installCall),[base,true]);
  await capture('install-api',/主屏幕查看 ASTRA/);
  assert.equal(await offer(),true);
  await button().tap();
  await game.evaluate(()=>window.chooseInstall('accepted'));
  await capture('accepted',/已确认安装/);
  assert.ok(await button().isEnabled(),'acceptance alone cannot prove installation');
  await game.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  assert.ok(await button().isDisabled());
  await capture('installed',/已安装 ASTRA/);
  assert.equal(await offer(),false);
  assert.deepEqual(await game.evaluate(()=>window.promptCalls),[true,true,true]);
  await finish();
}

try{
  browser=await launchBrowser();
  report.browser=browser.version();
  await promptFlow();
  await open({ios:true});
  await button().tap();
  await capture('safari-share',/Safari.*分享.*添加到主屏幕.*联网.*备份/);
  await finish();
  for(const ios of [false,true]){
    await open({standalone:true,ios});
    assert.ok(await button().isDisabled());
    assert.match(await button().innerText(),/已从主屏幕启动/);
    assert.equal(await offer(),false);
    await capture(ios?'safari-standalone':'standalone');
    await finish();
  }
  for(const offline of [false,true]){
    await open({offline,embedded:!offline});
    if(offline)assert.equal(await q('link[rel=manifest],link[rel=apple-touch-icon]').count(),0);
    assert.equal(await offer(),false);
    await button().tap();
    await capture(offline?'offline':'embedded',offline?/此版本无法安装/:/单独打开/);
    assert.deepEqual(await game.evaluate(()=>window.promptCalls),[]);
    await finish();
  }
  report.passed=true;
  console.log('PASS subpath manifest and touch UI with simulated installation capabilities',Object.keys(report.screens));
}catch(error){
  report.failure=error.stack;
  if(page&&!page.isClosed())await page.screenshot({path:out+'failure.png',scale:'css',timeout:10000}).catch(()=>{});
  throw error;
}finally{
  writeFileSync(out+'report.json',JSON.stringify(report,null,2));
  await browser?.close();server.close();
}
