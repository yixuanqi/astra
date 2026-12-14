import test from 'node:test';
import assert from 'node:assert/strict';
import {galaxy,systems} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {createResearch} from '../src/research.mjs';
import {bands} from '../src/deep-space.mjs';
import {deepReport} from '../src/deep-lab.mjs';
import {createSpectralImage} from '../src/spectral-image.mjs';

function sensor(){
  const ctx={
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:frame=>ctx.pixels=frame.data
  };
  const canvas={getContext:()=>ctx,setAttribute:(k,v)=>{canvas[k]=v}};
  const paint=createSpectralImage(canvas);
  return {canvas,read:(band,scans)=>{
    paint('gloam',bands.find(b=>b.id===band),scans);
    assert.equal(canvas.hidden,false);
    return ctx.pixels;
  }};
}

// Locate the connected bright cores, ignoring isolated hot pixels.
function cores(data,width){
  const active=new Set(),spots=[];
  for(let i=0;i<data.length;i+=4)if(data[i]>=242)active.add(i/4);
  while(active.size){
    let n=0,x=0,y=0;
    const stack=[active.values().next().value];
    while(stack.length){
      const p=stack.pop();
      if(!active.delete(p))continue;
      n++;x+=p%width;y+=Math.floor(p/width);
      stack.push(p+1,p-1,p+width,p-width);
    }
    if(n>10)spots.push({n,x:x/n,y:y/n});
  }
  return spots.sort((a,b)=>b.n-a.n);
}

test('dust has three distinct band views and a single unresolved infrared glow',()=>{
  const {canvas,read}=sensor();
  const dust=read('visible'),raw=read('ir'),radio=read('radio');
  assert.notDeepEqual(dust,raw);
  assert.notDeepEqual(raw,radio);
  assert.notDeepEqual(radio,dust);
  assert.equal(cores(raw,canvas.width).length,1);
  assert.equal(cores(dust,canvas.width).length,0);
});

test('S4 separates three companions at their measured bearings from every port',()=>{
  const blocked=()=>{throw Error('no storage')};
  const {sky}=createResearch(createDiscovery(galaxy,blocked),blocked);
  const {canvas,read}=sensor();
  const raw=read('ir');
  for(const {position} of systems){
    const scans=sky.exposure({position,tick:0});
    const [star,...companions]=cores(read('ir',scans),canvas.width);
    assert.equal(companions.length,3);
    assert.match(canvas['aria-label'],/S4 红外热像/);
    for(const s of scans){
      assert.ok(deepReport(s).includes(galaxy.find(b=>b.id===s.id).name));
      assert.ok(canvas['aria-label'].includes(s.angle.toFixed(2)+'°'));
      const distance=companions.map(p=>Math.atan2(star.y-p.y,p.x-star.x)-s.orientation);
      assert.ok(distance.some(delta=>Math.cos(delta)>.999),s.id);
    }
    assert.deepEqual(read('ir'),raw);
  }
});
