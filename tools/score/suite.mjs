import {sr,N,sin,arr,tau,freq,rand,sym,clamp,ease,halls,finish} from './hall.mjs'
import {scores} from '../../src/music-score.mjs'
import {saveStems} from './output.mjs'
import {main,send,swell,chord,felt,lead,leadSend} from './voices.mjs'
export {sr,N,sin,arr,tau,freq,rand,sym,clamp,ease,main,send,swell,chord,felt}
export const keys=(notes,a=1,space=1.25,pan=0)=>{for (const [t,n,v=.25,d=8] of notes)felt(t,n,v*a,d,space,pan)}

// Per-partial motion instead of a single stereo pan on each note.
export function tone(t,d,v,p,wet,fn,dry=1,solo=false) {
  const b=Math.round(sr*t),end=Math.min(N,b+Math.round(sr*d))
  const l=v*Math.sqrt(1-clamp(p*.5+.5)*2+1),r=v*Math.sqrt(clamp(.5+p*.5)*2)
  const [ml,mr]=main,[sl,srgt]=send
  for (let i=Math.max(b,0);i<end;i++) {
    const x=(i-b)/sr,z=fn(x,x/d),a=z*l,c=z*r
    ml[i]+=a*dry;mr[i]+=c*dry;sl[i]+=wet*a;srgt[i]+=wet*c
    if (solo) {lead[0][i]+=a*dry;lead[1][i]+=c*dry;leadSend[0][i]+=wet*a;leadSend[1][i]+=wet*c}
  }
}

// Glass struck with a padded mallet. Weakly coupled bowl & free rim modes, inharmonic decay.
export function crystal(t,n,v=1,p=0,d=7,soft=.028) {
  const f=freq(n)
  for (const [r,a,life,db] of [[1,.74,1,0],[1.0018,.32,.84,.12],[2.006,.19,.65,-.23],[2.711,.063,.41,.13],[4.157,.037,.25,-.27],[5.837,.018,.18,.08],[8.21,.009,.1,-.16]]) {
    const hz=f*r,l=d*life
    if (hz>9800)continue
    let phi=sym()*.04
    tone(t+rand()*.0024,l,v*a,p+db,1.23,(x,u)=>sin(x*hz+phi+.008*sin(2.1*x))*ease(x/soft)*Math.exp(-u*5)*ease((1-u)*4),.66,true)
  }
}

// Harmonics caught on the edge of the image. 'shift' is the end drift in semitones.
export function ribbon(t,n,d,a,p,shift=0,att=.45) {
  const hz=freq(n)
  for (let j=0;j<3;j++) {
    let h=[1,1.002,2.003][j]*hz,angle=rand(),phase=rand()
    tone(t,d,a*[.77,.41,.17][j],p+sym()*.17,1.62,(x,u)=>{
      const f=h*(1+(2**(shift/12)-1)*ease(u))
      angle+=f/sr
      return ease(u/att)*ease((1-u)/(1.08-att))*sin(angle+.026*sin(2.31*x+phase))*(.86+.14*sin(.72*x+phase))
    },.22)
  }
}

// Felt-covered, resonant low drum. A wide skin and a centered body.
export function deep(t,n,v=1,life=5,soft=.073) {
  const f=freq(n)
  for (const [r,a,p,dec] of [[1,.86,0,1],[2.001,.49,-.06,.85],[3.008,.29,.16,.59],[4.009,.18,-.12,.46],[5.026,.12,.28,.43],[7.012,.095,-.31,.29]]) {
    const l=life*dec,angle=.21*r
    tone(t,l,v*a,p,.49,(x,u)=>sin(f*r*x+.38*r*(1-Math.exp(-x*15))+angle)*ease(x/soft)*Math.exp(-4.63*u)*ease(6*(1-u)),.99)
  }
}

// Mouth pipes with separate wind envelopes, octave couplers and a drifting mutation stop.
export function pipes(t,n,d,v,attack,rel,p=0,shine=.58,shift=0) {
  const base=freq(n)
  for (const [k,a,b] of [[1,1,0],[2,.66,0],[3,.37,1],[4,.197,1],[5,.078,1],[6,.094,1],[8,.149,2],[10,.028,2],[12,.062,2],[16,.034,3],[24,.017,3]]) {
    if (k*base>5500)continue
    const f=base*k*(1+sym()*.00088),at=attack*(1+.6*rand()),m=a*shine**b
    let ph=rand(),breath=rand(),s=.11+.18*rand()
    tone(t+rand()*.074,d,v*m,p+sym()*(b*.23+.07),.86,(x,u)=>{
      ph+=f/sr*(1+(2**(shift/12)-1)*ease((u-.24)/.76))
      return sin(ph+.033*sin(x*s+breath))*ease(x/at)*ease((d-x)/rel)*(.89+.09*sin(x*.43+breath)+.055*sin(x*s))
    },.81)
  }
}

// Use a common gain at each sample so the individual voices share the same
// headroom and saturation as the original, even when waveforms cancel.

export function render(id,points,params,options={}) {
  const {limit=4.3,level=.857,out=73.5,cut=24,process}=options
  const end=scores[id].seconds
  if (!(out<end) || points.at(-1)[0]!==end) throw Error('Invalid score length for '+id)
  halls(main,send,lead,leadSend,params)
  for (const bus of [main,lead]) {
    process?.(bus)
    finish(bus,out,cut,end)
  }
  const originalBlue=id==='blue'
  let peak=0
  for (let k=1;k<points.length;k++) {
    const [a,v]=points[k-1],[b,w]=points[k]
    for (let i=Math.round(a*sr);i<Math.round(b*sr);i++) {
      const value=v+(w-v)*ease((i/sr-a)/(b-a))
      const gain=originalBlue?value:Math.fround(value)
      for (let c=0;c<2;c++) {
        const x=main[c][i],y=limit*Math.tanh(x*gain/limit)
        main[c][i]=y
        lead[c][i]*=x===0?gain:y/x
        peak=Math.max(peak,Math.abs(originalBlue?main[c][i]:y))
      }
    }
  }
  const scale=level/peak
  // The first soundtrack applied its normalization in the writer. Later
  // masters rounded once more in the float buses before writing PCM.
  if (!originalBlue) {
    for (const x of [...main,...lead])for (let i=0;i<N;i++)x[i]*=scale
  }
  saveStems(id,main,lead,originalBlue?scale:1,end*sr)
}
