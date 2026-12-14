import test from 'node:test';
import assert from 'node:assert/strict';
import {lagoonCenter,legacyReliefHeight,reliefHeight,reliefNormal,terrainKind,terrainSites} from '../src/relief.mjs';
import {canyonNormal} from '../src/rock.mjs';
import {bayNormal} from '../src/echo-bay.mjs';
import {bodies} from '../src/catalog.mjs';
import {firstContact,contactRadius} from '../src/recovery.mjs';

const dot=(n,t)=>n.reduce((a,x,i)=>a+x*t[i],0);
const site=(id,kind)=>terrainSites.find(s=>s.id===id && s.kind===kind).normal;
const local=(center,radius)=>{
  const [x,y,z]=center,p=Math.hypot(x,z);
  const east=[-z/p,0,x/p],north=[-x*y/p,p,-z*y/p];
  return (u,v)=>center.map((d,i)=>
    d*Math.sqrt(1-(u*u+v*v)/(radius*radius))+(u*east[i]+v*north[i])/radius);
};

test('each landmark is on a physical feature, can be approached radially and has a stable classification',()=>{
  assert.equal(new Set(terrainSites.map(s=>s.name)).size,terrainSites.length);
  for(const {id,normal:n,kind,name} of terrainSites) {
    const b=bodies.find(o=>o.id===id);
    assert.ok(Math.abs(dot(n,n)-1)<1e-12,name);
    const h=reliefHeight(id,n);
    assert.ok(h>0 && dot(reliefNormal(id,n),n)>.8,name);
    assert.equal(terrainKind(id,n),kind,name);
    assert.equal(terrainKind(id,n,h),kind,name);
    const p=t=>n.map((x,i)=>b.position[i]+x*(contactRadius(b,n)+t));
    const hit={};
    assert.equal(firstContact(p(.2),p(-.05),bodies,null,hit),b);
    assert.ok(Math.abs(hit.fraction-.8)<1e-7,name);
  }
  assert.equal(terrainKind('rings',[1,0,0]),0);
});

test('the reef encloses a lagoon, with open water through its western passage and around the spit',()=>{
  const reef=local(lagoonCenter,10);
  for(const v of [-.09,0,.09])for(let i=0;i<=52;i++){
    const n=reef(-.05*i,v);
    assert.equal(reliefHeight('blue',n),0);
    assert.equal(terrainKind('blue',n),0);
  }
  for(const n of [reef(1.75,0),reef(0,1.47),reef(0,-1.47)]) {
    assert.equal(terrainKind('blue',n),3);
    assert.ok(reliefHeight('blue',n)>.1);
  }
  assert.ok(reliefHeight('blue',bayNormal(-2.8,1.5))>.18);
  for(const u of [-3.5,-2.1])assert.equal(reliefHeight('blue',bayNormal(u,1.5)),0);
});

test('the approach along the sheltered shore of the cape remains a level water landing',()=>{
  const normalized=v=>v.map(x=>x/Math.hypot(...v));
  const n=normalized([.56,.16,.81]),sun=[.86,.51,-.34];
  const forward=normalized(sun.map((x,i)=>x-n[i]*dot(sun,n)));
  for(let i=0;i<=42;i++){
    const a=.21*i/(42*10),p=n.map((x,j)=>x*Math.cos(a)+forward[j]*Math.sin(a));
    assert.equal(reliefHeight('blue',p),0);
    assert.equal(terrainKind('blue',p),0);
    assert.ok(dot(p,reliefNormal('blue',p))>1-1e-12);
  }
});

test('the ice fissure forks around a raised spine; shelf treads are level between drops',()=>{
  const fork=local(site('drift',3),6.5);
  const spine=reliefHeight('drift',fork(0,-1));
  for(const n of [fork(0,.3),fork(-.5,-1),fork(.56,-1)]){
    assert.equal(terrainKind('drift',n),3);
    assert.ok(spine-reliefHeight('drift',n)>.18);
  }
  const shelf=local(site('drift',4),6.5);
  let previous=.37;
  for(const x of [0,.6,1,1.68]){
    const n=shelf(x,0),h=reliefHeight('drift',n);
    assert.ok(previous-h>.04 && dot(n,reliefNormal('drift',n))>.999);
    previous=h;
  }
});

test('a lava channel cuts the volcanic flank; satellite bowls and canyon terraces are separate relief',()=>{
  const cone=local(site('ochre',3),8),ejecta=local(site('ochre',4),8);
  const channel=reliefHeight('ochre',cone(1.25,0));
  for(const v of [-.32,.25])assert.ok(reliefHeight('ochre',cone(1.25,v))-channel>.12);
  for(const [u,v] of [[2.62,.61],[3.32,-.93],[1.74,-2.26],[-2.48,-.86]]) {
    const n=ejecta(u,v);
    assert.equal(terrainKind('ochre',n),4);
    assert.ok(reliefHeight('ochre',n)<.06);
  }
  assert.ok(reliefHeight('ochre',ejecta(3.33,.61))>.24);
  const bed=x=>reliefHeight('ochre',canyonNormal(-x,.68));
  assert.ok(bed(2.08)-bed(1.7)>.05 && bed(2.38)-bed(2.08)>.05);
});

test('v0.11 anchor validation can still recover earlier heights at modified features',()=>{
  for(const [id,kind,h] of [
    ['blue',4,0],['drift',3,.05654963220073948],['drift',4,.18619861639109445],
    ['ochre',2,.4119287592108238]
  ]) {
    const n=site(id,kind);
    assert.ok(Math.abs(legacyReliefHeight(id,n)-h)<1e-9);
    assert.ok(Math.abs(reliefHeight(id,n)-h)>.015);
  }
});
