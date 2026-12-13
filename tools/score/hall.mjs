import {scores} from '../../src/music-score.mjs'

// Shared buffers fit the longest score. Each piece has its own fade and export length.
export const sr=32000, seconds=Math.max(...Object.values(scores).map(s=>s.seconds)), N=sr*seconds, tau=2*Math.PI, arr=(n=N)=>new Float32Array(n)
export const audio=()=>[arr(),arr()], freq=n=>440*2**((n-69)/12)
export const clamp=x=>Math.max(0, Math.min(1,x)), ease=x=>(x=clamp(x), x*x*(3-2*x))
let rng=0xABC57AB

export function rand() {rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng>>>0)/4294967296}
export const sym=()=>rand()*2-1
const lut=arr(65536)
for (let i=0;i<65536;i++) lut[i]=Math.sin(i*tau/65536)
export const sin=x=>lut[(x*65536)&65535]

// Both buses must see the same diffuser taps and delay modulation.
export function halls(main,send,lead,leadSend,options) {
  const seed=rng
  hall(send,main,options)
  rng=seed
  hall(leadSend,lead,options)
}

// Decorrelated, slowly moving diffuse hall. Six input diffusers and a Householder feedback matrix.
function scatter(x,time,g) {
  const n=Math.round(sr*time/1000),d=arr(n)
  for (let i=0,m=0;i<N;i++) {
    const v=d[m]-g*x[i];d[m]=x[i]+g*v;x[i]=v
    if (++m>=n)m=0
  }
}

function hp(x,hz) {
  const c=1-Math.exp(-tau*hz/sr)
  let z=0
  for (let i=0;i<N;i++) {z+=c*(x[i]-z);x[i]-=z}
}

function hall(input,out,{rt=9,level=.65,early=.21,pre=.052,low=100,damp=.36}={}) {
  let p=Math.round(pre*sr)
  const mix=input.map(x=>x.slice())
  for (let c=0;c<2;c++) {
    const x=mix[c]
    hp(x,low)
    const y=out[c]
    for (let j=0;j<14;j++) {
      const t=(sr*(.012+.0047*j+.003*sym()))|0,s=mix[+(j%3===0)^c]
      const a=early*(rand()<.5?-1:1)*.4/(1+j*.09)
      for (let i=t;i<N;i++)y[i]+=a*s[i-t]
    }
  }
  for (let c=0;c<2;c++)for (let ms of [3.6,4.9,7.4,11.83,17.52,29.3])scatter(mix[c],ms*(1+sym()*.17),.64)
  const ms=[31.57,38.51,42.86,47.77,54.33,60.71,68.97,73.61,79.49,82.81,89.53,93.6,99.9,107.47,115.13,121.93]
  const line=ms.map(()=>arr(4096)),z=arr(16)
  const len=ms.map(m=>m*.001*sr),rate=ms.map(()=>.09+.33*rand()),phase=ms.map(()=>rand()),fb=ms.map(m=>.001**(m*.001/rt))
  const delay=arr(16),step=arr(16)
  for (let j=0;j<16;j++)delay[j]=len[j]+13*sin(phase[j])
  for (let i=p;i<N;i++) {
    let sum=0,l=0,r=0
    if (!(i&127))for (let j=0;j<16;j++) {
      step[j]=(len[j]+13*sin(phase[j]+rate[j]*(i+128)/sr)-delay[j])/128
    }
    for (let j=0;j<16;j++) {
      const t=delay[j]+=step[j],n=t|0,w=t-n,buf=line[j]
      const a=buf[(i-n)&4095]*(1-w)+buf[(i-n-1)&4095]*w
      z[j]+=damp*(a-z[j]);sum+=z[j]
      l+=j&2?-a:a;r+=j&4?-a:a
    }
    sum*=.125
    const x=mix[0][i-p],y=mix[1][i-p]
    for (let j=0;j<16;j++) {
      const v=j&1?x:y
      line[j][i&4095]=(j&8?v:-v)+fb[j]*(sum-z[j])
    }
    out[0][i]+=l*level*.144;out[1][i]+=r*level*.144
  }
}

export function finish(a,startOut=72,low=26,end=seconds) {
  for (let x of a) {
    hp(x,low);hp(x,low)
    for (let i=0;i<N;i++)x[i]*=ease(i/sr/.06)*ease((end-i/sr)/(end-startOut))
  }
}
