import test from 'node:test';
import assert from 'node:assert/strict';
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
