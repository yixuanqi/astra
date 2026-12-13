// Inputs only. '@id' opens the chart, pins the target, then presses B once.
// No position/velocity edits, time acceleration in the integrator or waypoint following.
// Durations are in tenths of a second and work at all three replay rates.
import assert from 'node:assert/strict';

export const approach=(id,burn)=>[['@'+id,36],['Shift',burn],['x',28]];
export const itineraries=[
  {ids:'belt,hole,blue',keys:[['f',10],...approach('hole',97),['f',10],...approach('blue',71),['f',10]]},
  {ids:'blue,hole,belt',keys:[...approach('blue',26),['f',10],...approach('hole',87),['f',10],...approach('belt',74),['f',10]]},
  {ids:'rings',keys:[...approach('rings',231),['f',10]]},
];

// Stable public designations are usable before a scan and after one. Keep
// these independent of catalog ordering so a renumbering is caught.
const chartIds=['blue','belt','hole','rings','pulse','veil','dawn','dusk','drift','ochre'];
export function chartCode(id) {
  const index=chartIds.indexOf(id);
  assert.notEqual(index,-1,'unknown chart target '+id);
  return 'ASTR-'+String(index+1).padStart(3,'0');
}

// Use the same press/tap driver as the calling flight. The clock stays
// paused across search, selection and marking, preserving the replay inputs.
export async function chooseStar(page,id,activate=selector=>page.locator(selector).click()) {
  await activate('#starSearch');
  await page.locator('#starSearch').fill(chartCode(id));
  const results=page.locator('#starResults [data-body]');
  assert.deepEqual(await results.evaluateAll(rows=>rows.map(row=>row.dataset.body)),[id]);
  await activate('#starResults [data-body="'+id+'"]');
  assert.equal(await page.locator('#starCard:visible').getAttribute('data-body'),id);
}

export async function markStar(page,id,activate=selector=>page.locator(selector).click()) {
  await chooseStar(page,id,activate);
  await activate('#starMark');
  assert.ok(await page.locator('#panel').isHidden(),'marking should resume flight');
}

export async function point(page,id) {
  await page.keyboard.press('m');
  await markStar(page,id);
  await page.keyboard.press('b');
}
