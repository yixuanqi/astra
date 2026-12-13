import {mkdirSync,writeFileSync} from 'node:fs'
import {sr,sym} from './hall.mjs'

const folder=new URL('../../reports/score/',import.meta.url)

function pcm(frames) {
  const size=frames*4,b=Buffer.alloc(44+size)
  b.write('RIFF');b.writeUInt32LE(36+size,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16)
  b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*4,28)
  b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(size,40)
  return b
}

// Preserve the dithered reference mix exactly when both stems play at unity.
// Quantize the lead once, then compute its complement in the integer domain.

export function saveStems(id,main,lead,scale,frames) {
  const bedPCM=pcm(frames),leadPCM=pcm(frames)
  let bedPeak=0,leadPeak=0
  for (let i=0;i<frames;i++)for (let c=0;c<2;c++) {
    const mix=Math.round(32766*main[c][i]*scale+sym()*.49)
    const solo=Math.round(32766*lead[c][i]*scale)
    const rest=mix-solo,offset=44+4*i+2*c
    if (!Number.isFinite(mix+solo)||Math.max(Math.abs(mix),Math.abs(rest),Math.abs(solo))>32767) {
      throw new Error('Invalid or clipped sample in '+id+' at frame '+i)
    }
    bedPCM.writeInt16LE(rest,offset)
    leadPCM.writeInt16LE(solo,offset)
    bedPeak=Math.max(bedPeak,Math.abs(rest))
    leadPeak=Math.max(leadPeak,Math.abs(solo))
  }
  mkdirSync(folder,{recursive:true})
  writeFileSync(new URL(id+'-bed.wav',folder),bedPCM)
  writeFileSync(new URL(id+'-lead.wav',folder),leadPCM)
  console.log(id,{bedPeak,leadPeak})
}
