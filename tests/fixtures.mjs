import {readFileSync} from 'node:fs';
import {bodies,layoutId,systems} from '../src/catalog.mjs';
export const legacyBodies=JSON.parse(readFileSync(new URL('fixtures/catalog-a.json',import.meta.url),'utf8'))
  .map(body=>({...body,group:bodies.find(b=>b.id===body.id).group}));

// Only replace catalog data in a test-owned browser context.
export async function mountLegacyCatalog(page) {
  await page.route('**/src/catalog.mjs',async route=>{
    const response=await route.fetch();
    const js=await response.text();
    const source=js.replace("layoutId='b1-01'","layoutId='a-030'")
      .replace('export const bodies=expandLayout();','export const bodies='+JSON.stringify(legacyBodies)+';');
    if(!source.includes("layoutId='a-030'") || !source.includes('[-20,2,-31]'))throw new Error('A catalog failed to mount');
    await route.fulfill({response,body:source});
  });
}

// Reopen just the v0.15 arrival log in a fresh test context. No discovery
// points, ship coordinates, research or specimens are supplied by this fixture.
export async function restoreArrivals({page,step,report},ids=['cinder','frost']){
  const log=ids.map(id=>['astra:arrivals:1:'+layoutId+':'+id,systems.find(s=>s.id===id).position]);
  await page.evaluate(items=>{
    for(const [key,position] of items)localStorage.setItem(key,JSON.stringify(position));
  },log);
  report.legacyArrivals=ids;
  await page.reload();await step(3);
}
