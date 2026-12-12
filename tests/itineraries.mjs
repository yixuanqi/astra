// Inputs only. '@id' opens the chart, pins the target, then presses B once.
// No position/velocity edits, time acceleration in the integrator or waypoint following.
// Durations are in tenths of a second and work at all three replay rates.
export const approach=(id,burn)=>[['@'+id,36],['Shift',burn],['x',28]];
export const itineraries=[
  {ids:'belt,hole,blue',keys:[['f',10],...approach('hole',97),['f',10],...approach('blue',71),['f',10]]},
  {ids:'blue,hole,belt',keys:[...approach('blue',26),['f',10],...approach('hole',87),['f',10],...approach('belt',74),['f',10]]},
  {ids:'rings',keys:[...approach('rings',231),['f',10]]},
];

export async function point(page,id) {
  await page.keyboard.press('m');
  await page.locator('#objects [data-body="'+id+'"]').click();
  await page.keyboard.press('b');
}
