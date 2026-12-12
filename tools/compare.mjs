// Capture the historical game and today's static build with the same renderer,
// inputs and number of simulation ticks. Requires the local baseline commit.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../tests/launch.mjs';
import {startServer} from './serve.mjs';
const base = '7d0c891654d615c7f2f8ee62293f994643963114';
const root = fileURLToPath(new URL('../',import.meta.url)), out = join(root,'reports/comparison');
mkdirSync(out,{recursive:true});
const {server,url} = await startServer();
const browser = await launchBrowser({hardware:true});
const report = {base,browser:browser.version(),frames:[],errors:[]};
try {
  for (const mobile of [false,true]) {
    const viewport = mobile ? {width:390,height:844} : {width:1366,height:768};
    for (const version of ['before','after']) {
      const page = await browser.newPage({viewport,deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
      page.on('pageerror',e=>report.errors.push(e.message));
      if(version==='before') await page.route(url+'**',route=>{
        const file = new URL(route.request().url()).pathname.slice(1)||'index.html';
        if (/^vendor\//.test(file)) return route.continue();
        assert.match(file,/^(index\.html|src\/[a-z]+\.(css|mjs))$/);
        const body = execFileSync('git',['show',base+':'+file],{cwd:root});
        return route.fulfill({body,contentType:file.endsWith('.mjs')?'text/javascript':
          file.endsWith('.css')?'text/css':'text/html'});
      });
      await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
      await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
      await page.goto(url+'?quality=high');
      for(let i=0;i<2;i++) await page.clock.fastForward(100);
      const proof = await page.evaluate(()=>{
        const c=document.querySelector('#space'), gl=c.getContext('webgl2');
        return {renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
          width:c.width,height:c.height,tick:Number(document.querySelector('#hud').dataset.tick)};
      });
      assert.equal(proof.tick,12);
      const name = (mobile?'portrait':'desktop')+'-'+version+'.png';
      await page.screenshot({path:join(out,name)});
      report.frames.push({name,viewport,...proof});
      await page.close();
    }
  }
  assert.deepEqual(report.errors,[]);
  console.log(report.frames);
} finally {
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
  server.close();
}
