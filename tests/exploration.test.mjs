import test from 'node:test';
import assert from 'node:assert/strict';
import {trailReading} from '../src/ice-trail.mjs';
import {approachPrompt} from '../src/navigation.mjs';

const body={id:'blue'};
const approach={type:'impact',radial:-.3,clearance:.05,brakingDistance:.1};
const coast=kind=>({forecastContact:()=>kind && {id:'blue',kind}});

test('final approach distinguishes soft contact, uncertain coast and predicted hard impact',()=>{
  const ship={velocity:[-.3,0,0]};
  assert.match(approachPrompt(ship,body,approach,coast('land')),/平稳/);
  assert.equal(approachPrompt(ship,body,approach,coast(null)),'');
  assert.match(approachPrompt(ship,body,approach,coast('hard')),/制动/);
  assert.match(approachPrompt({...ship,warning:{}},body,approach,coast('land')),/制动/);
});

test('braking considers transverse speed, strict threshold and surface support',()=>{
  for(const velocity of [[-.3,.4,0],[-.3,1,0]])
    assert.match(approachPrompt({velocity},body,approach),/制动/);
  assert.match(approachPrompt({velocity:[-.3,0,0]},{id:'rings'},approach),/制动/);
  assert.equal(approachPrompt({sliding:'blue'},body,approach),'');
});

test('ice trail asks a question without assuming a B1 result or a hidden depth',()=>{
  const file={cores:[],views:[]};
  const prompt=trailReading(file,{},{});
  assert.match(prompt,/微粒.*冰下/);
  assert.doesNotMatch(prompt,/双圈|同源|亮点|10 m|层冰台/);
  assert.match(trailReading(file,{water:'sample:blue:4'},{}),/双圈/);
  assert.match(trailReading(file,{},{sample:{}}),/测地形/);
  assert.match(trailReading(file,{},{paired:true}),/取一份/);
});

test('ice trail follows recorded evidence, including retraction of a prior conclusion',()=>{
  const read=extra=>trailReading({cores:[{}],views:[],...extra},{},{paired:true});
  assert.match(read({}),/封存 1 份/);
  assert.match(read({views:[{}]}),/1 层/);
  assert.match(read({solved:true,marked:10}),/10 m/);
  assert.match(read({linked:true}),/另一处钻孔/);
  assert.doesNotMatch(read({marked:10}),/10 m|相似的微粒/);
});
