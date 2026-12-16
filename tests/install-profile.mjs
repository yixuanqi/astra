// Optional local check for Chromium builds with app installation enabled.
// A new temporary, non-incognito profile is essential. Never use the
// player's browser profile, invoke an OS install or click a native prompt.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {browserOptions} from './launch.mjs';
import {startServer} from '../tools/serve.mjs';
import {release} from '../src/version.mjs';

const dir='reports/browser/install/';
mkdirSync(dir,{recursive:true});
const {server,url}=await startServer();
const base=url+'PhotoGallery/astra/';
const report={release,passed:false,errors:[]};
let context;
try{
  context=await chromium.launchPersistentContext('',{
    ...browserOptions(),isMobile:true,hasTouch:true,viewport:{width:390,height:844}
  });
  const page=context.pages()[0];
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.addInitScript(()=>{
    window.addEventListener('beforeinstallprompt',e=>{
      // Check whether the game itself deferred the real install prompt.
      setTimeout(()=>{window.installOffer={trusted:e.isTrusted,deferred:e.defaultPrevented}},0);
    },true);
    window.addEventListener('appinstalled',()=>{window.unexpectedInstall=true});
  });
  const client=await context.newCDPSession(page);
  report.browser=(await client.send('Browser.getVersion')).product;
  await page.goto(base);
  await page.locator('#opening').waitFor();
  assert.equal(await page.title(),'ASTRA · 星海漫游 '+release);
  const app=await client.send('Page.getAppManifest');
  report.manifest={url:app.url,errors:app.errors};
  report.installability=(await client.send('Page.getInstallabilityErrors')).installabilityErrors;
  assert.equal(app.url,base+'manifest.webmanifest');
  assert.deepEqual(app.errors,[]);
  assert.deepEqual(report.installability,[]);
  await page.waitForFunction(()=>window.installOffer);
  report.offer=await page.evaluate(()=>window.installOffer);
  assert.deepEqual(report.offer,{trusted:true,deferred:true});
  assert.ok(!await page.evaluate(()=>window.unexpectedInstall));
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS eligibility and deferred Chromium install offer',report.browser);
}catch(error){
  report.failure=error.stack;
  throw error;
}finally{
  writeFileSync(dir+'profile.json',JSON.stringify(report,null,2));
  await context?.close();
  server.close();
}
