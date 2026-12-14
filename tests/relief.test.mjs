import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {bayNormal,bayReefs} from '../src/echo-bay.mjs';
import {canyonNormal,canyonHome,canyonRocks,outcrop,ridgeHeight} from '../src/rock.mjs';
import {hasRelief,reliefHeight,reliefLimit,reliefNormal} from '../src/relief.mjs';

const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const normalize=n=>n.map(v=>v/Math.hypot(...n));
const step=(n,t,a)=>n.map((x,i)=>x*Math.cos(a)+t[i]*Math.sin(a));
const close=(a,b,tol)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);

test('only the three solid survey worlds use the relief envelope',()=>{
  assert.deepEqual(bodies.filter(hasRelief).map(b=>b.id),['blue','drift','ochre']);
  for(const b of bodies) {
    assert.equal(hasRelief({...b,radius:b.radius+1}),false);
    assert.equal(hasRelief({...b,kind:'star'}),false);
    if(hasRelief(b))continue;
    assert.equal(reliefLimit(b.id),0);
    assert.equal(reliefHeight(b.id,[1,0,0]),0);
    assert.deepEqual(reliefNormal(b.id,[0,1,0]),[0,1,0]);
  }
});

test('equal-area samples stay inside collision bounds and have reproducible outward normals',t=>{
  const size=32768;
  for(const b of bodies.filter(hasRelief)){
    let raised=0,peak=0,steepest=1;
    const {id}=b,limit=reliefLimit(id),out=[];
    for(let i=0;i<size;i++){
      const y=(i+.5)*2/size-1,r=Math.sqrt(1-y*y),az=i*Math.PI*(3-Math.sqrt(5));
      const n=[Math.cos(az)*r,y,Math.sin(az)*r];
      const h=reliefHeight(id,n);
      assert.ok(h>=0 && h<=limit);
      if(h>0)raised++;
      peak=Math.max(peak,h);
      assert.equal(reliefNormal(id,n,out),out);
      close(Math.hypot(...out),1,1e-11);
      steepest=Math.min(steepest,dot(n,out));
      if(i%128===0){
        assert.deepEqual(reliefNormal(id,n),out);
        assert.equal(reliefHeight(id,n),h);
      }
    }
    // Catch an empty planet, permanent dry ocean, or insufficient angular
    // extent. The inventory is independent of the camera's quadtree budget.
    assert.ok(peak>limit*.8);
    if(id==='blue')assert.ok(raised>size*.12 && raised<size*.5);
    else assert.ok(raised>size*.65);
    assert.ok(steepest>.5 && steepest<.9);
    t.diagnostic(JSON.stringify({id,size,raised,peak,maxSlope:Math.acos(steepest)*180/Math.PI}));
  }
});

test('terrain normals agree with the displaced surface along two independent tangents',()=>{
  for(const {id,radius} of bodies.filter(hasRelief)){
    for(const n of [[0,1,0],[0,-1,0],normalize([-3,1,1]),normalize([-4,-4,-3]),normalize([1,1,1])]){
      const normal=reliefNormal(id,n);
      const position=p=>p.map(x=>x*(radius+reliefHeight(id,p)));
      for(const dir of [[1,0,0],[0,0,1]]){
        const tangent=normalize(dir.map((v,i)=>v-n[i]*dot(n,dir)));
        const before=position(step(n,tangent,-.00001)),after=position(step(n,tangent,.00001));
        close(dot(normal,normalize(after.map((v,i)=>v-before[i]))),0,.0002);
      }
    }
  }
});

test('the two Echo Bay islands rise above water outside the protected bathymetry',()=>{
  for(const {normal} of bayReefs)assert.equal(reliefHeight('blue',normal),0);
  for(let j=0;j<48;j++){
    const a=j*Math.PI/24;
    assert.equal(reliefHeight('blue',bayNormal(1.35*Math.sin(a),1.35*Math.cos(a))),0);
  }
  assert.ok(reliefHeight('blue',bayNormal(2.18,.36))>.28);
  assert.ok(reliefHeight('blue',bayNormal(-2.41,.15))>.17);
  assert.equal(reliefHeight('blue',bayNormal(3.4,.36)),0);
});

test('the glacial basin opens onto a ridged shelf above the surrounding crevasses',()=>{
  const n=normalize([-.39281727,.78730518,-.47523168]);
  const t=normalize([.21216905,-.42524045,-.87986070]);
  const h=arc=>reliefHeight('drift',step(n,t,arc/6.5));
  assert.equal(h(0),0);
  assert.ok(h(1.25)>.22 && h(1.25)-h(2)>.16);
});

test('the canyon floor stays clear of the new uplands and both craters have distinct rims',()=>{
  const h=n=>reliefHeight('ochre',n);
  for(const n of [canyonHome,outcrop,canyonNormal(.54,.73),...canyonRocks.map(r=>r.normal)])assert.equal(h(n),ridgeHeight(n));
  close(h(canyonNormal(.54,.73)),.082,1e-10);
  assert.ok(h(canyonNormal(1.94,.68))>.27);
  assert.ok(h(canyonNormal(-1.94,.68))>.27);
  const cone=[-.8,0,.6],impact=[.36,.8,-.48];
  assert.ok(h(step(cone,[0,1,0],.59/8))-h(cone)>.25);
  assert.ok(h(step(impact,[.8,0,.6],1.39/8))-h(impact)>.28);
});
