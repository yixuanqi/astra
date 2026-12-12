// Stereo 32 kHz PCM to a single constant-bitrate MP3.
import {Mp3Encoder} from '@breezystack/lamejs';
const rate=32000;
export function encode(pcm,from,to,kbps) {
  const encoder=new Mp3Encoder(2,rate,kbps);
  const bytes=[];
  const start=Math.round(from*rate),end=Math.round(to*rate);
  const left=new Int16Array(1152),right=new Int16Array(1152);
  for(let i=start;i<end;i+=1152) {
    const n=Math.min(1152,end-i);
    for(let j=0;j<n;j++) {
      left[j]=pcm.readInt16LE((i+j)*4);
      right[j]=pcm.readInt16LE(2+(i+j)*4);
    }
    bytes.push(Buffer.from(encoder.encodeBuffer(left.subarray(0,n),right.subarray(0,n))));
  }
  bytes.push(Buffer.from(encoder.flush()));
  return Buffer.concat(bytes);
}
