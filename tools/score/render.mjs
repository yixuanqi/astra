// A fresh process for each piece isolates the PRNG, reverberator and mix buses.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {scores} from '../../src/music-score.mjs';

const ids=process.argv.length>2 ? process.argv.slice(2) : Object.keys(scores);
for (const id of ids) {
  if (!Object.hasOwn(scores,id)) throw new Error('Unknown score '+id);
  const script=fileURLToPath(new URL('./'+id+'.mjs',import.meta.url));
  execFileSync(process.execPath,[script],{stdio:'inherit'});
}
