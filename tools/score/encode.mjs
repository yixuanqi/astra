// Development only. Builds consume the committed MP3s without an encoder.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {Mp3Encoder} from '@breezystack/lamejs';
import {scores,sections,layers,assetPath} from '../../src/music-score.mjs';

const root=new URL('../../',import.meta.url), rate=32000;
mkdirSync(new URL('music/',root),{recursive:true});
function encode(pcm,from,to,kbps) {
  const encoder=new Mp3Encoder(2,rate,kbps);
  const bytes=[];
  const start=Math.round(from*rate),end=Math.round(to*rate);
  const left=new Int16Array(1152),right=new Int16Array(1152);
  for(let i=start;i<end;i+=1152) {
    const n=Math.min(1152,end-i);
    for(let j=0;j<n;j++) {
      left[j]=pcm.readInt16LE(44+(i+j)*4);
      right[j]=pcm.readInt16LE(46+(i+j)*4);
    }
    bytes.push(Buffer.from(encoder.encodeBuffer(left.subarray(0,n),right.subarray(0,n))));
  }
  bytes.push(Buffer.from(encoder.flush()));
  return Buffer.concat(bytes);
}
for(const id of process.argv.length>2?process.argv.slice(2):Object.keys(scores)) {
  assert.ok(Object.hasOwn(scores,id));
  for(const layer of layers) {
    const pcm=readFileSync(new URL('reports/score/'+id+'-'+layer+'.wav',root));
    assert.equal(pcm.length,44+82*rate*4);
    assert.equal(pcm.readUInt16LE(22),2);
    assert.equal(pcm.readUInt32LE(24),rate);
    assert.equal(pcm.readUInt16LE(34),16);
    for(const [part,[from,to]] of Object.entries(sections(id))) {
      const path=assetPath(id,part,layer), bytes=encode(pcm,from,to,layer==='lead'?96:112);
      writeFileSync(new URL(path,root),bytes);
      console.log(path,bytes.length);
    }
  }
}
