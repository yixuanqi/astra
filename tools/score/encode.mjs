// Development only. Builds consume the committed MP3s without an encoder.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {encode} from './mp3.mjs';
import {scores,sections,layers,assetPath} from '../../src/music-score.mjs';

const root=new URL('../../',import.meta.url), rate=32000;
mkdirSync(new URL('music/',root),{recursive:true});
for(const id of process.argv.length>2?process.argv.slice(2):Object.keys(scores)) {
  assert.ok(Object.hasOwn(scores,id));
  for(const layer of layers) {
    const pcm=readFileSync(new URL('reports/score/'+id+'-'+layer+'.wav',root));
    assert.equal(pcm.length,44+scores[id].seconds*rate*4);
    assert.equal(pcm.readUInt16LE(22),2);
    assert.equal(pcm.readUInt32LE(24),rate);
    assert.equal(pcm.readUInt16LE(34),16);
    for(const [part,[from,to]] of Object.entries(sections(id))) {
      const path=assetPath(id,part,layer), bytes=encode(pcm.subarray(44),from,to,layer==='lead'?96:112);
      writeFileSync(new URL(path,root),bytes);
      console.log(path,bytes.length);
    }
  }
}
