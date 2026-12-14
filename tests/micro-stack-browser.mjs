// Optical controls should compare the actual cited particles. Use two
// independent old water samples and the wall from the composite fixture.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bodies} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';
import {microPrefix} from '../src/micro.mjs';

const old=name=>JSON.parse(readFileSync(new URL('fixtures/v022-'+name+'.json',import.meta.url)));
const sea='sample:blue:2',other='sample:blue:4';
function fixture(){
  const entries=Object.fromEntries(Object.entries(old('ledger').records).map(([k,v])=>[k,JSON.stringify(v)]));
  for(const [k,v] of Object.entries(old('water')))if(k.endsWith(':'+sea))entries[k]=v;
  const storage=()=>({getItem:k=>entries[k]??null,setItem:(k,v)=>entries[k]=v,removeItem:k=>delete entries[k]});
  const game=createResearch(createDiscovery(bodies,storage,{}),storage,{});
  for(const [key,i] of [[other,2],[sea,1],[sea,4],['sand',3],['control',0]]){
    assert.ok(game.micro.observe(key,i,4920,['light','dark']).ok);
  }
  assert.ok(game.micro.file.ready&&!game.micro.file.solved);
  return entries;
}
export async function stackOffline({page,hit,key,step,shot,report}){
  await page.setViewportSize({width:1260,height:860});
  await page.evaluate(entries=>Object.assign(localStorage,entries),fixture());
  await page.reload();await step(3);await key('l');await hit('#logMicro');
  const q=selector=>page.locator(selector);
  const images=()=>page.evaluate(prefix=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith(prefix))),microPrefix);
  const before=await images();
  const balance=await q('#labBalance').innerText();
  await q('#microWater').selectOption(other);
  await hit('[data-life=possible]');await hit('#verifyMicro');
  assert.match(await q('#microFeedback').innerText(),/两颗|同一份/);
  await q('#microWater').selectOption(sea);
  assert.equal(await q('#microFeedback').textContent(),'');
  await hit('#microStack summary');
  const range=q('#microAngle');
  await range.focus();await key('ArrowRight');
  assert.equal(await range.inputValue(),'1');
  await hit('#microAlign');
  assert.equal(await range.inputValue(),'-62');
  assert.match(await q('#microMatch').innerText(),/接近重合/);
  // Recover centres after both nested SVG transforms, not just the text.
  async function compareDots(){
    const delta=await q('.microTray').evaluate(tray=>{
      const points=Array.from(tray.querySelectorAll('svg')).filter(svg=>svg.getBoundingClientRect().width)
        .map(svg=>Array.from(svg.querySelectorAll('circle[r="3"]'),p=>{
          const xy=new DOMPoint(+p.getAttribute('cx'),+p.getAttribute('cy')).matrixTransform(p.getScreenCTM());
          return [xy.x,xy.y];
        }));
      if(points.length!==2||points.some(row=>row.length!==5))return [];
      return points[0].map(([x,y],j)=>Math.hypot(x-points[1][j][0],y-points[1][j][1]));
    });
    assert.equal(delta.length,5);
    assert.ok(delta.every(d=>d<8),JSON.stringify(delta));
    return delta;
  }
  report.sandOffset=await compareDots();
  await q('.microOverlay').evaluate(el=>el.scrollIntoView({block:'center'}));await shot('aligned');
  await hit('[data-life=bubble]');
  assert.equal(await range.inputValue(),'-62');
  await hit('#microZero');assert.equal(await range.inputValue(),'0');
  await q('#microTop').selectOption('1');
  assert.ok(await q('#microAlign').isDisabled());
  assert.match(await q('#microMatch').innerText(),/气泡/);
  await q('.microOverlay').evaluate(el=>el.scrollIntoView({block:'center'}));await shot('bubble');
  await q('#microTop').selectOption('2');await hit('#microAlign');
  assert.equal(await range.inputValue(),'-93');
  report.waterOffset=await compareDots();
  await page.setViewportSize({width:390,height:844});await step();
  await range.scrollIntoViewIfNeeded();
  const bounds=await range.boundingBox();
  await page.mouse.click(bounds.x+bounds.width*.75,bounds.y+bounds.height/2);
  assert.ok(+await range.inputValue()>70);
  assert.ok(await q('#labPage').evaluate(p=>p.scrollWidth<=p.clientWidth+1));
  await q('.microOverlay').evaluate(el=>el.scrollIntoView({block:'center'}));await shot('portrait');
  assert.deepEqual(await images(),before);
  await hit('[data-life=possible]');await hit('#verifyMicro');
  const verdict=(await images())[microPrefix+'case'];
  assert.equal(JSON.parse(verdict).basis[0].key,sea);
  assert.equal(JSON.parse(verdict).basis[2].particle,3);
  assert.equal(await q('#labBalance').innerText(),balance);
  await page.reload();await step(3);await key('l');await hit('#logMicro');
  assert.ok(await q('#microConclusion').isVisible());
  assert.equal(await q('#microWater').count(),0);
  assert.equal((await images())[microPrefix+'case'],verdict);
  assert.match(await q('.microPlate').nth(2).innerText(),/04/);
  await shot('citation');
  await hit('#microIce');await step();
  assert.ok(await q('#iceDesk').isVisible());
  assert.equal(await q('#iceDesk').getAttribute('data-cores'),'');
  assert.equal((await images())[microPrefix+'case'],verdict);
}
