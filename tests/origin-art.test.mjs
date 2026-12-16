import test from 'node:test';
import assert from 'node:assert/strict';
import {comparison,locator,lens,sketch} from '../src/origin-art.mjs';
import {originDepths,originProfile,originMin,originMax} from '../src/origin.mjs';
import {iceDepths,iceProfile} from '../src/ice-core.mjs';

const ice={views:iceDepths.map(depth=>({depth,...iceProfile(depth)}))};
const bore={reference:10,band:6};
const file={bore,views:originDepths.map(depth=>({depth,...originProfile(depth)}))};
const cuts=art=>[...art.matchAll(/translate\(0 ([.\d]+)\)" data-cut="(\d+)"/g)]
  .map(([,y,depth])=>[Number(depth),Number(y)]);

test('N7 / schematic and unobserved bore contain no fabricated depth or point measurements',()=>{
  assert.doesNotMatch(sketch(),/data-cut=|点群|\d+\s*m\b/);
  const blank=comparison({views:[]},{bore:null,views:[]},'band');
  assert.doesNotMatch(blank,/NaN|undefined|data-cut=/);
  const incomplete=comparison(ice,{bore,views:[file.views[0]]},'surface');
  assert.equal(incomplete.match(/未复查/g).length,2);
  assert.equal(incomplete.match(/点群 × 3/g).length,1);
  assert.doesNotMatch(lens(null,true,6),/data-group|circle/);
});

test('N7 / band alignment shifts only the side cut positions and never the original depth labels',()=>{
  const copy=structuredClone(file);
  const ground=cuts(comparison(ice,file,'surface')),aligned=cuts(comparison(ice,file,'band'));
  assert.deepEqual(ground.map(([d])=>d),[0,3,6,10,14,0,6,10]);
  assert.deepEqual(aligned.map(([d])=>d),ground.map(([d])=>d));
  assert.deepEqual(ground.slice(0,5),aligned.slice(0,5));
  assert.equal(ground[3][1],ground[7][1]);
  assert.equal(aligned[3][1],aligned[6][1]);
  const shift=aligned[5][1]-ground[5][1];
  for(const i of [5,6,7])assert.ok(Math.abs(shift-(aligned[i][1]-ground[i][1]))<1e-9);
  assert.ok(shift>0);
  assert.deepEqual(file,copy);
});

test('N7 / B1 dark-field groups are a subset of the original circles on the same cut',()=>{
  for(const d of originDepths){
    const v=originProfile(d),a=lens(v,false,d),b=lens(v,true,d);
    assert.equal(a.match(/r="34"/g).length,v.rings);
    assert.doesNotMatch(a,/data-group/);
    assert.equal((b.match(/data-group/g)??[]).length,v.groups);
    const pose=art=>[...art.matchAll(/<g transform="([^"]+)"/g)].map(m=>m[1]);
    assert.deepEqual(pose(a),pose(b));
  }
});

test('N7 / locator projects a measured displacement into the heading frame and clips distant vehicles',()=>{
  const car={id:'drift',right:[1,0,0],forward:[0,0,1]};
  const position=(n,d)=>locator(car,n,d,originMin,originMax).match(/translate\(([\d.]+) ([\d.]+)\)/).slice(1).map(Number);
  assert.deepEqual(position([0,0,1],.2),[128,180]);
  assert.deepEqual(position([1,0,0],.2),[68,120]);
  assert.deepEqual(position([0,0,1],25),[128,221]);
  assert.doesNotMatch(locator(null,[0,0,1],null,originMin,originMax),/translate\(|NaN/);
});
