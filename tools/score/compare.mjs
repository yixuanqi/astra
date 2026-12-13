// Check the uncompressed stem sum against the approved (music-only) 32 kHz masters.
// Also measure sample errors directly when the original studio exports are present.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {sr} from './hall.mjs';
import {scores} from '../../src/music-score.mjs';

const dir=new URL('../../reports/score/',import.meta.url);
const hash=b=>createHash('sha256').update(b).digest('hex');
const names={blue:'Horizon-III',hole:'triptych/hole',drift:'triptych/ice',rings:'triptych/rings',ochre:'ochre'};
const approved={
  ochre:'527c853291219889792317af3f33d1fae2e49975c9cf6071d3e9c68beb4c8193',
  blue:'2b2abd5fc283b6bd09ef157dfb1ed83374196253a388dd2cdba0f84c422bd61a',
  hole:'13caa9841c9d343c33f98754b17188728def5a273132c19e58bede5273a9867f',
  drift:'815b7e5d2e16c6110da13685cddbcc9baf23470abedf8ebbafbd743177c91ee7',
  rings:'7a104be316b1524ba11c41b676fc8076557d53efd9ae9340c8396e146096c96b',
};
function input(url,N) {
  const b=readFileSync(url);
  assert.equal(b.length,44+4*N);
  assert.equal(b.toString('ascii',0,4),'RIFF');
  assert.equal(b.toString('ascii',8,12),'WAVE');
  assert.equal(b.readUInt16LE(20),1);
  assert.equal(b.readUInt16LE(22),2);
  assert.equal(b.readUInt32LE(24),sr);
  assert.equal(b.readUInt16LE(34),16);
  return b;
}

const report={};
for (const id of process.argv.length>2 ? process.argv.slice(2) : Object.keys(names)) {
  if (!Object.hasOwn(names,id)) throw new Error('Unknown score '+id);
  const N=scores[id].seconds*sr;
  const bed=input(new URL(id+'-bed.wav',dir),N),lead=input(new URL(id+'-lead.wav',dir),N);
  const source=new URL('../sound-lab/'+names[id]+'.wav',dir);
  const ref=existsSync(source) ? input(source,N) : null;
  const sum=Buffer.from(bed);
  let err=0,energy=0,peakB=0,peakL=0;
  for (let i=44;i<bed.length;i+=2) {
    const background=bed.readInt16LE(i),melody=lead.readInt16LE(i);
    peakB=Math.max(peakB,Math.abs(background));
    peakL=Math.max(peakL,Math.abs(melody));
    const mixed=background+melody;
    sum.writeInt16LE(mixed,i);
    if (ref) {
      const delta=mixed-ref.readInt16LE(i);
      err=Math.max(err,Math.abs(delta));
      energy+=delta*delta;
    }
  }
  report[id]={
    samples:2*N,bed:hash(bed),lead:hash(lead),peakB,peakL,
    maxError:ref ? err : null,rmsError:ref ? Math.sqrt(energy/(2*N)) : null,
    expected:approved[id],sum:hash(sum),
  };
  console.log(id,report[id]);
  assert.ok(peakB>0 && peakL>0);
  if (ref) assert.equal(err,0);
  assert.equal(report[id].sum,approved[id]);
}
writeFileSync(new URL('verification.json',dir),JSON.stringify(report,null,2));
