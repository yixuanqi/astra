import test from 'node:test';
import assert from 'node:assert/strict';
import {contactRadius,firstContact} from '../src/recovery.mjs';
import {orbitLimits} from '../src/orbit.mjs';

const close = (a,b,tolerance=1e-9) => assert.ok(Math.abs(a-b)<=tolerance,a+' vs '+b);

test('the earliest swept boundary wins independent of centre order and array order',()=>{
  const small={id:'small',position:[0,0,-3],radius:.2};
  const large={id:'large',position:[0,0,-6],radius:4};
  const fog={id:'cloud',position:[0,0,-1],radius:0,visualRadius:4};
  const hit={};
  for (const order of [[small,large,fog],[fog,large,small]]) {
    assert.equal(firstContact([0,0,0],[0,0,-10],order,null,hit),large);
    close(hit.fraction,.2);
    assert.equal(firstContact([0,0,0],[0,0,-10],order,large,hit),small);
    close(hit.fraction,.28);
  }
});

test('a moving hull, optical ray, stationary point, tangency and one-tick transit keep their distinct radii',()=>{
  const planet={id:'blue',kind:'ocean',position:[0,0,-5],radius:1};
  const sweep=(x,a,b,physical=true)=>firstContact([x,0,a],[x,0,b],[planet],null,hit,physical);
  const hit={}, r=contactRadius(planet);
  close(r,planet.radius+orbitLimits.contact);
  assert.equal(sweep(0,0,-10),planet);
  close(hit.fraction,(5-r)/10);
  assert.equal(sweep(0,0,-4,false),planet);
  close(hit.fraction,1);
  assert.equal(sweep(0,0,-3),null);
  assert.equal(sweep(r,0,-10),planet);
  close(hit.fraction,.5);
  assert.equal(sweep(r,0,-10,false),null);
  assert.equal(sweep(r+1e-8,0,-10),null);
  assert.equal(sweep(0,-5,-5),planet);
  close(hit.fraction,0);
  assert.equal(sweep(0,0,0),null);
  assert.equal(sweep(0,0,-1000000),planet);
  close(hit.fraction*1e6,5-r);
});
