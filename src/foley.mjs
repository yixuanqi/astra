// Original cabin foley. Build short, deterministic stereo samples on demand
// and reuse them. No downloads, timers, worklet or per-frame sample synthesis.
export const sampleRate=24000;
const tau=2*Math.PI, sr=sampleRate;
const frames=t=>Math.round(t*sr);
const clip=x=>Math.min(1,Math.max(0,x));
const smooth=x=>x*x*(3-2*x);

export const textures=Object.freeze({
  exhaust:2.37, jets:1.49, sleeve:1.12, carriage:.89, wheel:1.31,
  ice:2.08, gravel:1.63, sediment:1.52, water:2.29, propeller:1.68,
  receiver:.86, pump:1.23, drill:1.13,
});

export function renderFoley(name) {
  // A separate seed per sound keeps the grain independent of visit order.
  let seed=281;
  for(const c of name) seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  const loop=textures[name], overlap=loop?frames(.14):0;
  const length=loop?frames(loop)+overlap:frames(2);
  const left=new Float32Array(length), right=new Float32Array(length);
  let end=0;
  function mix(start,duration,level,pan,fn) {
    const a=frames(start), n=frames(duration);
    const l=level*Math.sqrt(1-pan),r=level*Math.sqrt(1+pan);
    end=Math.max(end,a+n);
    for(let i=0;i<n && a+i<length;i++) {
      const s=fn(i/sr,i/n);
      left[a+i]+=l*s;
      right[a+i]+=r*s;
    }
  }
  // Constant-energy band-pass on independent noise. Short resonances
  // transmit the shell, while the higher, drier ones describe the tool.
  function band(hz,q) {
    const w=tau*hz/sr, u=Math.sin(w)/(2*q);
    const a=Math.sqrt(3*u/(1+u)),b=2*Math.cos(w)/(1+u),c=(1-u)/(1+u);
    let x1=0,x2=0,y1=0,y2=0;
    return ()=>{
      const x=random()*2-1,y=a*(x-x2)+b*y1-c*y2;
      x2=x1;x1=x;y2=y1;y1=y;
      return y;
    };
  }
  function mode(at,hz,duration,level,pan,bend=0,attack=.002) {
    const k=duration*.09;
    mix(at,duration,level,pan,(t,u)=>smooth(clip(t/attack))*Math.exp(-5.8*u)*smooth(clip(6-6*u))*
      Math.sin(tau*(hz*t+bend*k*(1-Math.exp(-t/k)))));
  }
  function puff(at,hz,q,duration,level,pan,attack=.02) {
    const noise=band(hz,q);
    mix(at,duration,level,pan,(t,u)=>noise()*smooth(clip(t/attack))*(1-u)**3);
  }
  function snap(at,pitch,v,pan) {
    for(const [hz,a,d] of [[169,.86,.17],[306,.48,.1],[446,.33,.15],[699,.32,.08],
      [1287,.17,.18],[3396,.09,.048],[4170,.048,.05]]) {
      mode(at+random()*.001,pitch*hz,d,v*a,pan,14,.0013);
    }
    puff(at,2440*pitch,1.5,.043,.29*v,pan,.001);
    puff(at,591*pitch,1.7,.085,.39*v,pan,.001);
  }
  function catchPin(at,pitch,v,pan,delay=.047) {
    snap(at,pitch*1.27,v*.65,pan);
    snap(at+delay,pitch*.84,v,pan*.8);
    mode(at+delay,88*pitch,.34,.86*v,pan*.56,48,.005);
  }
  function glass(at,hz,duration,v,pan) {
    mode(at,hz,duration,v,pan,4,.011);
    mode(at+.009,hz*1.002,duration*.93,.46*v,-pan,2,.016);
    mode(at+.003,hz*2.015,duration*.62,.23*v,pan,17,.005);
    mode(at,hz*3.84,duration*.28,.06*v,-pan,0,.002);
  }
  function grains(at,d,count,v,wet) {
    for(let i=0;i<count;i++) {
      const p=random(), x=at+d*p, pan=random()*1.5-.75;
      const vol=v*(.2+.8*random()**2)*(loop?1:(1-p)**1.4);
      if(wet) {
        const f=405+2150*random()**2;
        // Shrinking bubbles ring upwards, unlike a struck piece of metal.
        mode(x,f,(.045+.06*random())*Math.min(1,950/f),vol,pan,-f*.18,.003);
      } else {
        const f=690+2430*random();
        puff(x,f,3,.015+.05*random(),vol,pan,.001);
        if(i%5===0) mode(x,f*.82,.16,vol*.75,pan,73,.001);
      }
    }
  }
  function meetSurface(water,scale) {
    mode(0,64,.61,.104*scale,0,64,.01);
    mode(.008,139,.36,.056*scale,-.19,39,.012);
    catchPin(.016,.71,.04*scale,.13);
    if(water) {
      for(const p of [-.55,.55]) {
        puff(.01,179,.94,.97,.025*scale,p,.07);
        puff(.075,871,.86,1.19,.015*scale,p,.12);
        puff(.112,2700,.96,1.32,.006*scale,p,.1);
      }
      grains(.078,1.38,540,.017*scale,true);
    } else {
      puff(.01,483,1.3,.43,.03*scale,.1,.013);
      puff(.062,2490,.8,.75,.01*scale,-.2,.017);
      grains(.01,.76,176,.024*scale,false);
      glass(.063,985,1.24,.012*scale,-.41);
      mode(.077,354,.75,.031*scale,.24,-43,.009);
    }
  }
  if(loop) {
    // Slowly moving stereo field; uncorrelated airflow on both sides.
    // Harmonic energy is a small part of the servo, never a bare buzzer.
    const layers={
      exhaust:[[64,1.15,1],[158,1.2,.67],[547,1.36,.29],[1760,.95,.097]],
      jets:[[222,1.17,.62],[680,1.35,.51],[2090,.97,.24],[3980,1.2,.065]],
      sleeve:[[191,3,.58],[514,4,.31],[1106,2,.31],[2850,1.8,.14]],
      carriage:[[163,2.5,.5],[427,4,.24],[804,3,.33],[2710,2,.14]],
      wheel:[[114,2,.72],[268,3.1,.32],[646,2.4,.26],[1530,2.7,.092]],
      water:[[184,1.3,.72],[545,1.8,.57],[1260,1.2,.38],[3750,1,.094]],
      gravel:[[161,2,.63],[421,1.6,.48],[1080,1.3,.28],[2260,2,.13]],
      sediment:[[133,1.6,.72],[315,1.9,.48],[681,1.3,.21],[1498,2,.09]],
      propeller:[[96,1.3,.81],[238,2,.41],[529,1.6,.19],[1227,2,.056]],
      ice:[[292,1.8,.65],[905,1.6,.28],[1780,2.2,.3],[3860,1.8,.18]],
      receiver:[[327,5,.19],[658,7,.13],[1330,5,.077],[3110,1.6,.03]],
      pump:[[117,2,.43],[317,4,.36],[849,2.1,.29],[2600,1.8,.12]],
      drill:[[183,3,.44],[511,3,.32],[1309,3,.27],[3020,1,.13]],
    };
    const motor={carriage:138,sleeve:159,wheel:96,propeller:72,receiver:329.628,pump:147,drill:223}[name];
    const duration=length/sr;
    for(const pan of [-.61,.61]) {
      for(const [hz,q,a] of layers[name]) {
        const noise=band(hz,q),rate=.42+random()*1.36,phase=tau*random();
        mix(0,duration,a*.007,pan,t=>noise()*(1+.18*Math.sin(tau*rate*t+phase)));
      }
      if(motor) {
        let phase=0;
        const instrument=name==='receiver',rpm=motor+pan*(instrument?1.2:2.9);
        mix(0,duration,instrument ? .0065 : .0038,pan,t=>{
          phase+=tau*(rpm+Math.sin(t*16+pan)*(instrument ? .5 : 2.6))/sr;
          const teeth=1+(instrument ? .13 : .28)*Math.sin(tau*17*t);
          return teeth*(Math.sin(phase)+.5*Math.sin(phase*2.003)+.27*Math.sin(phase*(instrument?3:4.05)));
        });
      }
    }
    if(name==='sediment') {
      // Repeated compression under the tread with no hard, ringing grit.
      for(let x=.02;x<duration-.21;x+=.068+.067*random()) {
        puff(x,335+random()*385,1.7,.19,.019,random()-.5,.019);
      }
    }
    if(name==='propeller') grains(0,duration-.12,94,.012,true);
    if(name==='gravel') grains(0,duration-.12,120,.019,false);
    if(name==='ice' || name==='drill') grains(0,duration-.12,330,.012,false);
    if(name==='water' || name==='pump') grains(0,duration-.12,480,.01,true);
    if(name==='wheel') {
      // Tread and suspension travelling over the joints of the ramp.
      for(let x=.05;x<duration-.14;x+=.097+random()*.038) {
        mode(x,187+random()*12,.086,.011,random()-.5,90,.003);
        puff(x,928,2.6,.046,.009,random()-.5,.002);
      }
    }
    // Equal-power crossfade. The first sample continues the uncut tail
    // and the end of the overlap joins the original head.
    const size=length-overlap;
    for(const side of [left,right]) for(let i=0;i<overlap;i++) {
      const x=i/(overlap-1)*Math.PI/2;
      side[i]=side[i+size]*Math.cos(x)+side[i]*Math.sin(x);
    }
    return [left.slice(0,size),right.slice(0,size)];
  }
  switch(name) {
    case 'ignite':
    case 'launch': {
      const lift=name==='launch';
      catchPin(0,1.08,.033,-.21);
      mode(.035,54,.82,lift ? .123 : .088,0,76,.022);
      mode(.041,128,.48,.042,.17,128,.012);
      puff(.039,157,1.22,lift?1.1:.65,.033,.07,.061);
      puff(.028,953,1.24,.57,.012,-.35,.043);
      if(lift) {
        snap(.084,.7,.04,.3);
        glass(.123,246.94,1.6,.017,.37);
      }
      break;
    }
    case 'jet':
      snap(0,1.19,.021,-.12);
      puff(.009,268,1.45,.48,.028,0,.023);
      puff(.012,1260,1.3,.33,.016,.35,.012);
      puff(.019,3200,1.2,.29,.005,-.36,.017);
      break;
    case 'cutoff':
      puff(0,572,.92,.53,.014,-.23,.014);
      puff(.02,2100,1.1,.36,.006,.18,.02);
      mode(0,109,.41,.026,.1,151,.021);
      snap(.072,.97,.017,.28);
      break;
    case 'gearOpen':
      catchPin(0,.92,.041,-.46);
      snap(.093,.77,.034,.44);
      puff(.03,1300,1.2,.42,.015,.19,.025);
      mode(.06,1824,.31,.015,.2,49,.001);
      break;
    case 'gearLock':
      catchPin(0,.84,.06,-.28,.032);
      snap(.078,1.23,.03,.37);
      mode(.035,1314,.37,.016,.26,23,.001);
      glass(.045,493.88,1.06,.012,.29);
      mode(.061,2860,.22,.015,-.25,88,.001);
      break;
    case 'gearUp':
      catchPin(0,1.28,.029,.33);
      puff(.029,862,2,.51,.016,.11,.035);
      break;
    case 'gearStow':
      snap(0,1.04,.029,.28);
      catchPin(.04,.7,.052,-.19);
      break;
    case 'waterLand': meetSurface(true,1);break;
    case 'iceLand': meetSurface(false,1);break;
    case 'rockLand':
      // Brief footpad knock followed by loose debris settling around it.
      mode(0,78,.48,.094,0,45,.009);
      catchPin(.013,.79,.038,-.21);
      puff(.015,310,1.6,.34,.037,.12,.012);
      grains(.032,.56,76,.027,false);
      break;
    case 'settle':
      mode(0,103,.46,.047,0,35,.014);
      snap(.054,.76,.028,.21);
      break;
    case 'hatchOpen':
      snap(0,1.39,.034,.23);
      catchPin(.036,.91,.045,-.2,.038);
      puff(.029,758,1.1,.67,.025,-.35,.034);
      puff(.035,2503,1.37,.53,.01,.32,.024);
      break;
    case 'hatchLock':
      mode(0,78,.42,.071,0,58,.01);
      puff(0,340,1.4,.26,.034,.12,.012);
      catchPin(.017,.8,.051,.31,.039);
      snap(.115,1.28,.032,-.23);
      glass(.121,660,.68,.009,-.36);
      break;
    case 'railOut':
    case 'railIn': {
      const opening=name==='railOut';
      for(let i=0;i<3;i++) {
        const k=opening?i:2-i;
        snap(.078*i,1.13-.16*k,.031-.003*k,.3*k-.3);
      }
      puff(0,1105,2.3,.32,.014,.16,.018);
      break;
    }
    case 'board':
      snap(0,.8,.036,-.25);
      mode(.01,128,.32,.048,.24,26,.005);
      mode(.012,458,.42,.014,.14,22);
      break;
    case 'axle':
      mode(0,156,.165,.043,.05,82,.003);
      puff(.004,637,2,.13,.017,.12,.003);
      snap(.013,1.31,.013,-.1);
      break;
    case 'rockTouch':
      mode(0,111,.23,.05,.06,42,.004);
      puff(.008,322,1.5,.24,.023,.17,.008);
      grains(.019,.28,31,.019,false);
      break;
    case 'iceTouch':
      mode(.005,209,.29,.038,.1,71,.008);
      grains(0,.46,88,.026,false);
      puff(.008,2680,2,.36,.009,-.28,.016);
      glass(.021,1318.51,.52,.009,.28);
      break;
    case 'waterTouch':
      // The floats inflate as the last two axles unload. A small bow
      // wave from each pontoon, without the mass of the whole capsule.
      mode(.008,212,.24,.048,.21,-111,.014);
      puff(.008,542,1.2,.6,.021,-.35,.024);
      puff(.135,1404,1.4,.48,.011,.3,.044);
      grains(.017,.69,183,.018,true);
      break;
    case 'roverStop':
      puff(0,493,2,.23,.018,.13,.02);
      mode(0,135,.23,.034,-.05,161,.01);
      snap(.065,1.3,.02,-.19);
      break;
    case 'bump':
      mode(0,85,.29,.117,0,80,.005);
      catchPin(.005,.72,.047,.1);
      break;
    case 'scan':
      snap(0,1.52,.018,-.29);
      puff(.012,1318,3.6,.35,.009,-.27);
      glass(.015,493.88,.42,.016,-.2);
      break;
    case 'discovery':
      snap(0,1.09,.024,-.2);
      glass(.01,493.88,1.18,.035,-.35);
      glass(.115,739.99,1.09,.019,.35);
      glass(.208,987.77,1.47,.017,.05);
      glass(.193,329.63,1.45,.022,.09);
      puff(.12,1968,3.5,.62,.005,.24,.088);
      break;
    case 'probe':
      catchPin(0,1.3,.023,.39,.033);
      puff(.02,1394,2.1,.28,.012,.36,.023);
      mode(.012,243,.25,.022,.21,-163,.03);
      break;
    case 'rockSample':
      snap(0,.63,.026,-.19);
      grains(.012,.24,32,.021,false);
      catchPin(.062,1.16,.032,.22,.017);
      glass(.137,739.99,.65,.017,.19);
      glass(.22,493.88,.86,.024,-.22);
      break;
    case 'waterSample':
    case 'iceSample': {
      const wet=name==='waterSample';
      grains(0,.32,51,.014,wet);
      catchPin(.013,1.17,.03,.22,.032);
      glass(.076,wet?659.25:987.77,.91,.021,.32);
      glass(.192,493.88,1.12,.029,-.23);
      break;
    }
    case 'retract':
      mode(0,167,.2,.016,.3,216,.027);
      snap(.074,1.33,.016,.34);
      break;
    default: throw new Error('Unknown foley sound '+name);
  }
  // Early reflections from the two sides of the capsule. Use opposite
  // channels so the latch has width even on the small, close-up model.
  const limit=Math.min(length,end+frames(.065));
  const a=frames(.013), b=frames(.021),c=frames(.043);
  for(let i=limit-1;i>=a;i--) {
    left[i]+=.175*right[i-a]-(i>=c ? .081*left[i-c] : 0);
    if(i>=b) right[i]+=.15*left[i-b]-(i>=c ? .076*right[i-c] : 0);
  }
  return [left.slice(0,limit),right.slice(0,limit)];
}

// The same self-contained module is a module worker in both builds
// (import.meta.url is a data URL in the standalone game).
export const foleyURL=import.meta.url;
export const cues=Object.freeze([
  'ignite','launch','jet','cutoff','gearOpen','gearLock','gearUp','gearStow',
  'waterLand','iceLand','rockLand','settle','hatchOpen','hatchLock','railOut','railIn',
  'board','axle','rockTouch','iceTouch','waterTouch','roverStop','bump','scan','discovery',
  'probe','waterSample','iceSample','rockSample','retract',
]);

if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) {
  for(const name of new Set(['ignite','exhaust','jet','jets','scan','receiver',
    ...cues,...Object.keys(textures)])) {
    const channels=renderFoley(name);
    self.postMessage({name,channels},channels.map(c=>c.buffer));
  }
  self.close();
}
