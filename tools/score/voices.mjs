import {sr,N,arr,sin,audio,tau,rand,sym,freq,ease,clamp} from './hall.mjs'
export const main=audio(),send=audio(),lead=audio(),leadSend=audio()
const gauss=(x,a,b)=>Math.exp(-.5*((x-a)/b)**2)
const spectrum=(f,k,mode,bright,shift)=>{
  const u=f*k/shift
  if (mode==='pipe')return [0,1,.53,.28,.17,.06,.039,.015,.026,.015][k]||0
  if (mode==='horn')return (k===1?.92:1.01/Math.sqrt(k))*(.35+.96*gauss(u,445,230)+.45*gauss(u,970,325))/(1+(u/(600+bright*1120))**3)
  if (mode==='choir')return (k===1?.34:0)+(.99*gauss(u,410+315*bright,90+bright*60)+.62*gauss(u,900+255*bright,115)+.36*gauss(u,2550,160)+.16*gauss(u,3340,205))/k**1.16
  if (mode==='veil')return [0,1,.19,.13,.055,.021,.05,.012,.022][k]||0
  if (mode==='bow') {
    const shape=.69+.68*gauss(u,465,80)+.34*gauss(u,950,180)+.82*gauss(u,2540,460)
    return k**(-1.11+bright*.27)*shape/(1+(u/(1060+2610*bright))**2)
  }
}

function table(f,kind) {
  const n=4096,a=arr(n),b=arr(n),shift=1+sym()*.12
  for (let k=1;k<=Math.min(62,9800/f);k++) {
    let p=rand(),v=1+.15*sym()
    let x=v*spectrum(f,k,kind,0,shift),y=v*spectrum(f,k,kind,1,shift)
    if (!x&&!y)continue
    for (let j=0;j<n;j++) {let m=sin(j*k/n+p);a[j]+=m*x;b[j]+=m*(y-x)}
  }
  return [a,b]
}
const profile={
  // players, tuning spread in cents, vibrato, width, room, direct, opening pitch scoop
  pipe:[3,1.8,.12,.21,.53,.93,.0013],
  bow:[10,8.4,10.2,.81,.97,.73,.0043],
  choir:[11,10.8,12,.94,1.3,.54,.009],
  horn:[5,4,4,.58,.93,.75,.006],
  veil:[6,6,3,.95,1.25,.49,.001]
}

// Dynamic curve points are relative to each independent player.
export function swell(kind,note,at,dur,vol,fade,tail,pan=0,bright=.7,solo=false) {
  let [count,detune,vib,width,wet,dry,scoop]=profile[kind]
  const l=main[0],r=main[1],sl=send[0],srgt=send[1]
  for (let j=0;j<count;j++) {
    const mot=(j+.5)/count*2-1
    const f=freq(note)*2**((detune*(mot+.2*sym()))/1200)
    const [a,b]=table(f,kind)
    const s=at+Math.min(fade*.2,.27)*sym(),length=dur+Math.min(tail*.19,.25)*sym()
    const begin=Math.floor(s*sr),end=Math.min(N,Math.floor((s+length)*sr))
    const gain=vol/Math.sqrt(count)*(.89+.19*rand()),p=Math.max(-.96,Math.min(.96,pan+width*(j%2?1:-1)*(.42+.51*rand())))
    const gl=gain*Math.sqrt(1-p),gr=gain*Math.sqrt(1+p)
    const pulse=rand(),slow=rand(),rate=.075+.12*rand(),vphase=rand(),vr=4.7+1.11*rand()
    const att=1/(fade*(1+.14*sym())),rel=1/(tail*(1+.17*sym()))
    let phase=rand()*4096,d=0,amp=0,dd=0,ct=0,cd=0,da=0
    for (let i=Math.max(0,begin);i<end;i++) {
      if (!(i&31)) {
        const t=(i+32-begin)/sr
        const env=ease(t*att)*ease((length-t)*rel)
        const breath=sin(t*rate+slow),flow=sin(t*.31+pulse),vv=sin(t*vr+vphase+breath*.24)
        let delta=4096*f/sr*(1-scoop*Math.exp(-t*4)+.000577*vib*(vv*(.67+.28*breath)+flow*.33))
        dd=(delta-d)/32
        let amount=env*(.92+.13*breath+.091*flow+.019*vv)
        da=(amount-amp)/32
        cd=(clamp(bright*(.75*env+.19+.18*flow+.11*breath))-ct)/32
      }
      phase+=d+=dd;amp+=da;ct+=cd
      const k=(phase|0)&4095,y=(a[k]+b[k]*ct)*amp
      const u=y*gl,v=y*gr
      l[i]+=dry*u;r[i]+=dry*v;sl[i]+=wet*u;srgt[i]+=wet*v
      if (solo) {lead[0][i]+=dry*u;lead[1][i]+=dry*v;leadSend[0][i]+=wet*u;leadSend[1][i]+=wet*v}
    }
  }
}

export function chord(kind,ns,at,dur,gain,fade,tail,bright=.72,pan=0) {
  ns.forEach((n,i)=>{const [note,amount=1,delay=0]=[].concat(n)
  swell(kind,note,at+delay,dur-delay,gain*amount,fade,tail,pan+(.5-i/(ns.length-1||1))*.22,bright)})
}

// Unequal strings, stretched partials, hammer and a sympathetically excited board
export function felt(at,n,v=1,life=10,space=1,stereo=0) {
  const f=freq(n)
  const start=Math.round(at*sr),end=Math.min(N,start+Math.round(life*sr))
  const pan=(n-62)*.012+stereo
  const a=arr(end-start)
  const vel=v*1.25*(Math.min(2.1,(330/f)**.42))
  for (let j=0;j<3;j++) {
    const ff=f*2**(([0,-1.42,1.7][j]+.28*sym())/1200)
    for (let k=1;k<=Math.min(20,8600/f);k++) {
      let freq=ff*k*Math.sqrt(1+(.000091+.00019*(ff/500)**1.66)*(k*k-1))
      let val=[0,1,.46,.315,.172,.126,.066,.011,.012,.018,.021,.015,.006,.007,.004,.002][k]||.002
      let amp=val*(1+sym()*.12)*vel*[.53,.27,.24][j]/(1+(freq/(1900+v*1100))**2)
      let phase=.020*sym()+k*.012+(.06*sym()),dp=freq/sr
      let rate=(.48+.24*(f/440)**.62)*(.65+.32*k)*(.95+.11*rand())
      let g=amp*.56,h=amp*(.59+.045*k),x=Math.exp(-1/sr*rate),y=Math.exp(-1/sr*(rate*3.5+k*.52))
      for (let i=0;i<a.length;i++) {
        a[i]+=(g+h)*sin(phase+=dp);g*=x;h*=y
        if (g+h<.000001)break
      }
    }
  }
  let lp=0,low=0
  for (let i=0;i<a.length;i++) {
    const t=i/sr
    lp+=.3*(sym()-lp);low+=.07*(lp-low)
    const knock=(.117*(lp-low)+.101*sin(145*t)+.041*sin(274*t)+.027*sin(566*t))*Math.exp(-t*41)+.014*(lp-low)*Math.exp(-t*9)
    const sample=(a[i]*ease(t/(.005+.0015/v))+v*knock*ease(t/.005))*ease((life-t)/.57)
    const l=sample*Math.sqrt(1-pan),r=sample*Math.sqrt(1+pan),k=i+start
    main[0][k]+=l*.69;main[1][k]+=r*.69;send[0][k]+=l*space;send[1][k]+=r*space
    lead[0][k]+=l*.69;lead[1][k]+=r*.69;leadSend[0][k]+=l*space;leadSend[1][k]+=r*space
    const e=k+24090
    if (e+11951<N) {
      send[0][e]+=r*.26*space;send[1][e+11951]+=l*.21*space
      leadSend[0][e]+=r*.26*space;leadSend[1][e+11951]+=l*.21*space
    }
  }
}
