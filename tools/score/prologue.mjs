// 初航 · one breath from the first glint to the ship clearing the limb.
// No piano. A rising fifth in glass, answered by the lower choir and horn.
import {mkdirSync,writeFileSync} from 'node:fs';
import {sr,main,send,swell,chord,crystal,ribbon,ease} from './suite.mjs';
import {halls,finish,audio} from './hall.mjs';
import {encode} from './mp3.mjs';
import {prologue} from '../../src/music-score.mjs';

chord('veil',[59,[66,.74],73],-.72,6.63,.119,2.04,3.7,.29);
ribbon(-.28,78,5.9,.051,-.45,.13,.34);
crystal(.31,71,.148,-.34,6.3,.11);
crystal(1.63,78,.123,.32,5.9,.15);
swell('choir',54,.11,6.46,.139,2.74,3.11,-.16,.24);
swell('bow',47,.27,5.89,.15,2.59,2.45,.12,.21);

// The view widens. Let the bass arrive after the high partials.
chord('bow',[45,52,59,[64,.78]],1.68,6.45,.151,2.88,2.35,.41);
chord('choir',[[61,.8],64,71],2.09,6.45,.17,2.93,2.85,.48);
swell('horn',52,2.41,4.95,.136,2.76,2.04,-.16,.52);
ribbon(2.33,83,5.86,.075,.46,-.12,.51);
swell('bow',64,3.06,4.62,.172,2.04,2.25,-.24,.45);

// Resolve on open E/B; the planetary themes can enter over the decay.
swell('pipe',40,4.22,4.8,.256,1.26,3.15,0,.32);
chord('bow',[52,59,[66,.62]],4.04,5.67,.151,1.92,3.5,.34);
chord('choir',[59,[68,.77],71],4.28,5.77,.161,1.86,3.78,.4);
swell('horn',59,4.33,4.53,.101,1.82,2.34,.18,.39);
crystal(5.31,83,.117,.19,6,.085);
ribbon(5.26,76,5.14,.057,-.39,.07,.33);

halls(main,send,audio(),audio(),{rt:6.8,level:.59,damp:.46,low:141,pre:.044});
finish(main,74,29);
const frames=Math.round(prologue.seconds*sr);
const pcm=Buffer.alloc(frames*4);
let peak=0;
for(const channel of main) for(let i=0;i<frames;i++){
  channel[i]=Math.tanh(.88*channel[i])*ease((frames-i)/(sr*2.6));
  peak=Math.max(peak,Math.abs(channel[i]));
}
if(!Number.isFinite(peak)||peak<=0) throw new Error('Invalid prologue master');
for(let i=0;i<frames;i++)for(let c=0;c<2;c++)
  pcm.writeInt16LE(Math.round(24600*main[c][i]/peak),4*i+2*c);
const root=new URL('../../',import.meta.url);
mkdirSync(new URL('music/',root),{recursive:true});
const bytes=encode(pcm,0,prologue.seconds,160);
writeFileSync(new URL(prologue.file,root),bytes);
console.log(prologue.file,bytes.length);
