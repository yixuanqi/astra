import {readFileSync} from 'node:fs';
import {bodies} from '../src/catalog.mjs';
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
