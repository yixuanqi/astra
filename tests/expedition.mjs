import {itineraries,point,markStar,chartCode} from './itineraries.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {startServer} from '../tools/serve.mjs';
import {bodies} from '../src/catalog.mjs';
import {launchBrowser} from './launch.mjs';

const hardware = process.argv.includes('--hardware');
const output = fileURLToPath(new URL('../reports/browser/expedition'+(hardware?'-native':'')+'/',import.meta.url));
mkdirSync(output,{recursive:true});
const report = {passed:false,errors:[],scenes:{},routes:[]};
const {url,server} = await startServer();
let browser,page;
async function open(width,height,init) {
  page = await browser.newPage({viewport:{width,height}});
  page.setDefaultTimeout(45_000);
  page.on('pageerror',e=>report.errors.push(e.stack));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text())) report.errors.push(m.text());});
  page.on('requestfailed',r=>report.errors.push(r.url()));
  if(init) await page.addInitScript(init);
  await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
  await page.goto(url+'astra/?start=flight&metrics=1&quality='+(hardware?'high':'low'));
  await fly(null,2);
}
const state = ()=>page.locator('#hud').evaluate(h=>({...h.dataset,speed:Number(document.querySelector('#speed').textContent)}));
const press = key=>page.keyboard.press(key);
const click = id=>page.locator('#'+id).evaluate(el=>el.click());
async function fly(key,frames) {
  if(key) await page.keyboard.down(key);
  for(let i=0;i<frames;i++) await page.clock.fastForward(100);
  if(key) await page.keyboard.up(key);
}
async function capture(name) {
  report.scenes[name] = await state();
  await page.screenshot({path:join(output,name+'.png')});
  console.log(name,report.scenes[name].tick,report.scenes[name].view,report.scenes[name].discoveries);
}
async function views() {
  await open(1366,768);
  report.renderer = await page.evaluate(()=>{
    const gl = document.querySelector('#space').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  assert.equal((await state()).view,'chase');
  await capture('departure');
  await press('v'); await fly(null,2);
  assert.equal((await state()).view,'cockpit');
  await capture('cockpit');
  await page.mouse.move(683,384); await page.mouse.down({button:'right'}); await page.mouse.move(769,422);
  await fly(null,2);
  assert.equal((await state()).view,'look');
  await capture('cockpit-look');
  await page.mouse.up({button:'right'});
  await press('c'); await fly(null,1); assert.equal((await state()).view,'cockpit');
  await press('v'); await fly(null,2); assert.equal((await state()).view,'chase');
  await press('h'); await fly(null,1);
  assert.ok(await page.locator('#hud').isHidden());
  await capture('clean');
  await press('h'); await press('t'); await press('m'); await fly(null,1);
  assert.equal(await page.locator('#starNodes button[data-body]').count(),new Set(bodies.map(b=>b.group)).size);
  await capture('chart');
  await page.locator('#starSearch').click();
  assert.equal(await page.locator('#starResults [data-body]').count(),bodies.length);
  await markStar(page,'rings');
  await fly(null,1);
  assert.ok(await page.locator('#markers .pinned').isVisible());
  const heading=await page.locator('#markers .pinned').innerText();
  assert.equal((await state()).pin,'rings');
  assert.ok(heading.includes(chartCode('rings')),heading);
  assert.doesNotMatch(heading,/织环/);
  await press('o');
  assert.equal(await page.locator('#destinations [data-id="rings"]').innerText(),chartCode('rings'));
  assert.doesNotMatch(await page.locator('#planner').innerText(),/气态行星|织环星|沧蓝星|静夜流浪星/);
  assert.ok(await page.locator('#landStart').isVisible());
  await page.locator('#landStart').click();
  assert.ok(await page.locator('#planner').isVisible(),'a blind attempt cannot start a gas giant landing');
  assert.match(await page.locator('#planHelp').innerText(),/未找到.*着陆/);
  assert.equal((await state()).plan,'');
  await press('o');await fly(null,1);
  await press('n'); await fly(null,1); await capture('markers');
  assert.equal(await page.locator('#markers div:visible').count(),bodies.length);
  await press('n'); await press('p'); await click('shipToggle'); await click('zoomIn'); await fly(null,2);
  const frozen = await state();
  const download = page.waitForEvent('download');
  await click('shutter');
  const file = join(output,'photo.png');
  await (await download).saveAs(file);
  const png = readFileSync(file);
  assert.equal(png.toString('ascii',1,4),'PNG');
  assert.ok(png.length>20000);
  assert.equal(await page.locator('#space').evaluate(c=>c.width),png.readUInt32BE(16));
  await fly(null,5);
  assert.equal((await state()).tick,frozen.tick);
  await press('p'); await fly(null,1);
  await press('Escape'); await click('detail'); await click('auto'); await click('resume');
  await fly(null,2);
  assert.equal((await state()).quality,hardware?'low':'high');
  await capture('quality-switched');
  // Exercise both foreground passes after warming up. Repeated view changes
  // must reuse programs and geometry at the new drawing buffer size.
  const warm = await state();
  for (let i=0;i<4;i++) {
    await press('v'); await fly(null,1);
    await press('v'); await fly(null,1);
  }
  const after = await state();
  for (const field of ['programs','geometries','textures']) {
    assert.ok(Number(warm[field])>0);
    assert.equal(after[field],warm[field],field+' leaked during camera changes');
  }
  await press('v');
  await fly('e',7);
  await capture('roll');
  await fly('q',7);
  await fly(null,5);
  assert.equal((await state()).view,'cockpit');
  await page.close();
}

async function routes() {
  for (const route of itineraries) {
    await open(hardware?1280:640,hardware?720:360);
    // A scripted 100 ms frame isn't a slow GPU. Lock the requested pixel density.
    await press('Escape'); await click('auto'); await click('resume'); await fly(null,1);
    for(const [key,n] of route.keys) {
      if(key.startsWith('@')) {
        await point(page,key.slice(1));
        await fly(null,n+1); // the first frame after the chart restores the wall clock
        assert.equal((await state()).pin,key.slice(1));
      } else if(key==='Shift' && route.ids==='rings') {
        await fly(key,85); await capture('cruise'); await fly(key,n-85);
      } else await fly(key,n);
    }
    await capture(route.ids.replaceAll(',','-'));
    const end = await state();
    report.routes.push({...route,end});
    assert.equal(end.recoveries,'0');
    assert.equal(end.discoveries,route.ids);
    if(route.ids==='rings') {
      assert.ok(end.speed<.1);
      assert.match(await page.locator('#markers .pinned').innerText(),/织环星/);
      await press('m');await capture('trail');
      const trail = await page.evaluate(()=>JSON.parse(localStorage.getItem('astra:trail:2')).points);
      assert.ok(trail.length>10 && trail.length<=512);
      assert.ok(Math.abs(trail.at(-1)[0]-Number(end.x))<1);
      await page.reload(); await fly(null,2);
      assert.equal((await state()).discoveries,'rings');
      await press('m');
      const reloaded = await page.evaluate(()=>JSON.parse(localStorage.getItem('astra:trail:2')).points);
      assert.deepEqual(reloaded.slice(0,trail.length),trail);
      assert.equal(reloaded.at(-2),null);
      await page.locator('#close').click();
      await press('o');await page.locator('#destinations [data-id="rings"]').click();
      assert.equal(await page.locator('#destinations [data-id="rings"]').innerText(),'织环星');
      assert.ok(await page.locator('#landStart').isHidden(),'scanned gas giant is orbit-only');
      assert.ok(await page.locator('#orbitStart').isVisible());
    }
    await page.close();
  }
}

async function recovery() {
  await open(800,500,()=>localStorage.setItem('astra:aurora:1',JSON.stringify([
    {id:'blue',tick:91,position:[-1,0,1],version:'0.1.0'},null,{id:'hole',tick:2,position:['x']},
  ])));
  await fly('f',5); await fly(null,1); await fly('f',4);
  assert.equal((await state()).discoveries,'blue');
  await fly('f',5);
  assert.equal((await state()).discoveries,'blue,belt');
  // B06. Keep the physical key down across context loss and restoration.
  await page.keyboard.down('w');
  await fly(null,2);
  const before = await state();
  assert.equal(before.throttle,'1');
  assert.ok(+before.accel>0);
  report.contextHold={before};
  await page.evaluate(()=>{
    const gl = document.querySelector('#space').getContext('webgl2');
    window.loss = gl.getExtension('WEBGL_lose_context');
    window.loss.loseContext();
  });
  await page.locator('#boot').waitFor({state:'visible'});
  const fallback=await page.locator('#boot').evaluate(el=>{
    const style=getComputedStyle(el), rect=el.getBoundingClientRect();
    return {background:style.backgroundColor,text:style.color,
      full:rect.width===innerWidth && rect.height===innerHeight,
      message:el.innerText,active:document.elementFromPoint(6,6)===el};
  });
  assert.ok(fallback.full && fallback.active,'native lost canvas must be covered');
  assert.match(fallback.message,/观测记录 2 条/);
  assert.equal(fallback.background,'rgb(7, 13, 25)');
  assert.equal(fallback.text,'rgb(245, 250, 255)');
  await capture('context-lost');
  await page.evaluate(()=>window.loss.restoreContext());
  await page.locator('#panel').waitFor({state:'visible'});
  assert.ok(await page.locator('#boot').isHidden());
  await click('resume'); await fly(null,1);
  assert.equal((await state()).tick,before.tick);
  assert.equal((await state()).discoveries,'blue,belt');
  await page.keyboard.down('w'); // repeat event, not a fresh press
  await fly(null,3);
  const held=report.contextHold.after=await state();
  assert.equal(+held.tick-Number(before.tick),36);
  assert.equal(held.throttle,'0');
  assert.equal(+held.accel,0);
  assert.equal(held.recoveries,before.recoveries);
  await page.keyboard.up('w');
  await fly('w',6);
  assert.equal((await state()).throttle,'1');
  assert.ok((await state()).speed > before.speed);
  await capture('context-restored');
  await press('r');
  await point(page,'blue'); await fly(null,37);
  await page.keyboard.down('w');
  for (let i=0;i<72 && (await state()).danger!=='true';i++) await fly(null,1);
  assert.equal((await state()).danger,'true');
  await capture('approach-warning');
  const warning=page.locator('#caution');
  assert.ok(await warning.isVisible());
  assert.match(await warning.innerText(),/沧蓝星.*接近.*u\/s.*制动/);
  assert.ok(await page.locator('#approach').isHidden(),'duplicate approach label');
  const warningBox=await warning.boundingBox();
  const speedBox=await page.locator('#telemetry').boundingBox();
  assert.ok(warningBox.x>=speedBox.x+speedBox.width || warningBox.y>=speedBox.y+speedBox.height,
    'collision alert overlaps speed indicator');
  for (let i=0;i<35 && (await state()).recoveries==='1';i++) await fly(null,1);
  const returned = await state();
  assert.equal(returned.recoveries,'2');
  assert.equal(returned.throttle,'0');
  const blue = bodies.find(b=>b.id==='blue');
  const gap = s=>Math.hypot(...['x','y','z'].map((key,i)=>Number(s[key])-blue.position[i]))-blue.radius;
  assert.equal(returned.contact,'impact');
  assert.equal(returned.contactBody,'blue');
  assert.equal(returned.contactSource,'trail');
  assert.ok(gap(returned)>2 && gap(returned)<gap({x:0,y:0,z:0})-1);
  assert.equal(returned.plan,'');
  await fly(null,85); // W is still physically held after the impact
  const safe=await state();
  assert.equal(safe.recoveries,'2');
  assert.equal(safe.throttle,'0');
  assert.ok(gap(safe)>0);
  assert.equal(returned.discoveries,'blue,belt');
  await page.keyboard.up('w');
  await capture('safe-return');
  await press('r');await fly(null,1);
  assert.ok(Math.abs(Number((await state()).z))<.4);
  assert.equal((await state()).discoveries,'blue,belt');
  await page.close();
  await open(640,360,()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('denied');}}));
  await fly('f',10); await press('r'); await fly(null,1); await press('l');
  assert.match(await page.locator('#storage').innerText(),/不可用/);
  assert.equal(await page.locator('#entries article').count(),1);
  await capture('temporary-log');
  await page.close();
  await open(640,360,()=>{
    // Init scripts run on reload too. Corrupt only the original save.
    if (localStorage.getItem('astra:aurora:1') !== null) return;
    localStorage.setItem('astra:aurora:1','{"records":');
    localStorage.setItem('astra:trail:1','null');
  });
  await fly('f',10);
  await press('l');
  assert.equal(await page.locator('#entries article').count(),1);
  const salvaged=await page.evaluate(()=>({
    backup:localStorage.getItem('astra:aurora:1:damaged'),
    trail:localStorage.getItem('astra:trail:1:damaged'),
    log:JSON.parse(localStorage.getItem('astra:aurora:1')),
  }));
  assert.equal(salvaged.backup,'{"records":');
  assert.equal(salvaged.trail,'null');
  assert.equal(salvaged.log[0].id,'belt');
  assert.equal(salvaged.log[0].version,'0.4.0');
  await page.reload();await fly(null,2);
  assert.equal((await state()).discoveries,'belt');
  await page.close();
  await open(640,360,()=>{
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type,...args){return type==='webgl2'?null:get.call(this,type,...args);};
  });
  assert.match(await page.locator('#boot').innerText(),/WebGL 2/);
  await capture('webgl-unavailable');
  assert.ok(await page.locator('#boot button').isVisible());
  await page.close();
}
try {
  browser = await launchBrowser({hardware});
  await views(); await routes(); await recovery();
  assert.deepEqual(report.errors,[]);
  report.passed = true;
  console.log('PASS views, photo, continuous routes, context and storage recovery');
} catch(e) {
  report.failure = e.stack;
  if(page && !page.isClosed()) await capture('failure').catch(()=>{});
  console.error(report.errors);
  throw e;
} finally {
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2));
  await browser?.close(); server.close();
}
