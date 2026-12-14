import test from 'node:test';
import assert from 'node:assert/strict';
import {voyagePlate,comparisonPlot} from '../src/voyage-art.mjs';
import {glyph} from '../src/lab-art.mjs';
import {section} from '../src/field-guide.mjs';
import {remoteFieldSites} from '../src/field-research.mjs';
import {surfaceHeading} from '../src/rover.mjs';

const curves=svg=>[...svg.matchAll(/<polyline points="([^"]+)"/g)].map(m=>
  m[1].split(' ').map(p=>p.split(',').map(Number)));

test('voyage instruments have distinct plates and rack glyphs with no shared SVG references',()=>{
  for(const draw of [glyph,voyagePlate]){
    const parts=['A4','C4','N4'].map(draw);
    assert.equal(new Set(parts).size,3);
    for(const svg of parts){
      assert.match(svg,/^<svg .*viewBox=/);
      assert.match(svg,/<path /);
      assert.doesNotMatch(svg,/undefined|NaN|\bid=|url\(|href=/);
    }
  }
});

test('comparison plots all 121 samples at each remote landmark with the same elevation scale',()=>{
  const lines=remoteFieldSites.map(({name,id,normal})=>({
    label:name,section:section({id,normal,forward:surfaceHeading(normal,[0,1,0])})
  }));
  for(const [a,b] of [[0,1],[3,4],[2,5]]){
    const pair=[lines[a],lines[b]],svg=comparisonPlot(pair),traces=curves(svg);
    assert.equal(traces.length,2);
    const low=Math.min(...pair.map(l=>l.section.low)),high=Math.max(...pair.map(l=>l.section.high));
    for(const [i,{label,section:s}] of pair.entries()){
      assert.ok(svg.includes(label)&&svg.includes((s.high-s.low).toFixed(3)));
      assert.equal(traces[i].length,121);
      for(const [j,[x,y]] of traces[i].entries()){
        assert.ok(Math.abs(x-(50+250*j/120))<.006);
        assert.ok(Math.abs(y-(88-60*(s.profile[j]-low)/(high-low)))<.006);
      }
    }
  }
});

test('flat profiles stay finite and labels remain text inside the SVG',()=>{
  const line={label:'A & <B>',section:{low:-1,high:-1,profile:[-1,-1,-1]}};
  const svg=comparisonPlot([line,line]);
  assert.match(svg,/A &amp; &lt;B&gt;/);
  assert.doesNotMatch(svg,/NaN|Infinity|<B>/);
  const [a,b]=curves(svg);
  assert.deepEqual(a,b);
  assert.equal(new Set(a.map(p=>p[1])).size,1);
});
