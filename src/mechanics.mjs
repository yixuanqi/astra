import {workshop} from './catalog.mjs';
import {sampleRate,renderFoley,foleyURL} from './foley.mjs';
import {createMechanicalMotion} from './mechanical-motion.mjs';

const voiceLimit=8;

// Indexed by surfaceField.zone. The motor follows axle/propeller speed,
// while the contact layer follows the material under the vehicle.
// [material, buffer, relative level, relative playback rate]
const surfaces={
  diamond:[
    ['plate','gravel',.62,1.23],['vein','gravel',.79,.94],['prism','ice',.78,1.34],
    ['chips','gravel',.96,1.22],['cleavage','ice',.47,.83],
  ],
  gold:[
    ['plate','gravel',.71,.94],['plate','gravel',.6,.82],['mirror','ice',.41,1.18],
    ['crystal','gravel',.99,1.41],['powder','sediment',.81,.74],
  ],
  kiln:[
    ['basalt','gravel',.86,.91],['ash','sediment',.77,.98],['glass','ice',.46,.93],
    ['breccia','gravel',1.19,.88],['ejecta','gravel',.92,1.25],
  ],
  rime:[
    ['sheet','ice',.68,.93],['frost','sediment',.79,1.13],['rift','ice',.96,.65],
    ['ridge','ice',1.23,1.46],['ice','ice',.62,1.06],
  ],
  shoal:[
    ['rock','gravel',.72,1.06],['grit','gravel',.88,1.17],['dust','sediment',.65,1.24],
    ['talus','gravel',1.09,.85],['grit','sediment',1.01,.78],
  ],
  dune:[
    ['rock','gravel',.71,1.05],['sand','sediment',.96,1.1],
    ['dune','sediment',1.12,.77],['gravel','gravel',.91,1.36],['ridge','gravel',1.15,.92],
  ],
  caldera:[
    ['basalt','gravel',.7,.89],['ash','sediment',1.15,.82],
    ['glass','ice',.57,.72],['scoria','gravel',1.31,1.32],['basalt','gravel',1.18,.79],
  ],
  brine:[
    ['salt','gravel',.81,1.17],['salt','gravel',.91,1.43],
    ['crystal','ice',.78,1.19],['gypsum','sediment',.95,1.21],['brine','ice',.61,.71],
  ],
  amber:[
    ['rock','gravel',.68,1.07],['sand','sediment',1.03,1.27],
    ['dune','sediment',.91,.87],['wall','gravel',1.12,.91],['salt','gravel',.73,1.44],
  ],
  prism:[
    ['frost','sediment',.84,.73],['sheet','ice',.81,.92],
    ['ice','ice',.89,1.19],['crystal','ice',1.21,1.49],['well','ice',1.06,.68],
  ],
  ochre:[
    ['basalt','gravel',.54,1.18],['ridge','sediment',.84,1.23],
    ['gravel','gravel',1.58,1.02],['river','sediment',1.13,.82],
    ['rock','gravel',.67,1.24],['sand','sediment',.93,1.42],
  ],
  drift:[
    ['ice','ice',1.01,1.08],['crack','ice',1.28,.77],
    ['snow','sediment',.81,.79],['crystal','ice',1.2,1.34],['snow','sediment',.96,.62],
  ],
  blue:[
    ['sea','water',.79,.87],['sea','water',1.18,.94],
    ['sea','water',.93,1.01],['foam','water',1.12,1.18],['foam','water',1.28,1.36],
  ],
};
const submerged=['sub','water',.56,.57];
const contactLoops=['gravel','sediment','ice','water'];

export function createMechanics(ctx,destination,track,release,onCue=()=>{}) {
  const bank=new Map(),loops=new Map(),voices=new Set();
  const motion=createMechanicalMotion(play);
  let groundName='',lastStroke=-Infinity,disposed=false,count=0,last='',recovery,worker;
  function cache(name,channels) {
    if(!bank.has(name)) {
      const sample=ctx.createBuffer(2,channels[0].length,sampleRate);
      channels.forEach((data,i)=>sample.copyToChannel(data,i));
      bank.set(name,sample);
    }
    return bank.get(name);
  }
  function warm() {
    if(worker || bank.size || disposed) return;
    // Optional pre-render. A blocked worker or an immediate gesture uses
    // the identical local renderer rather than playing a late event.
    try {
      worker=new Worker(foleyURL,{type:'module'});
      worker.onmessage=({data})=>{if(!disposed) cache(data.name,data.channels);};
      worker.onerror=event=>{event.preventDefault();worker.terminate();};
    } catch { /* lazy fallback */ }
  }
  function make(name,level,rate,pan=0,loop=false) {
    const buffer=bank.get(name)??cache(name,renderFoley(name));
    const src=track(ctx.createBufferSource()),amp=track(ctx.createGain());
    src.buffer=buffer;
    src.loop=loop;
    src.playbackRate.value=rate;
    amp.gain.value=level;
    src.connect(amp);
    const panner=pan?track(ctx.createStereoPanner()):null;
    if(panner) {
      panner.pan.value=Math.max(-1,Math.min(1,pan));
      amp.connect(panner).connect(destination);
    } else amp.connect(destination);
    const voice={src,amp,panner,level,rate};
    src.onended=()=>remove(voice);
    src.start();
    return voice;
  }
  function remove(v) {
    v.src.onended=null;
    release(v.src);
    release(v.amp);
    if(v.panner) release(v.panner);
    voices.delete(v);
  }
  function play(name,level=1,pan=0,rate=1) {
    if(voices.size>=voiceLimit) {
      const oldest=voices.values().next().value;
      oldest.src.stop();
      remove(oldest);
    }
    if(name==='gearOpen' || name==='gearLock') level*=1.57;
    if(name==='iceLand' || name==='waterLand' || name==='rockLand') level*=1.7;
    voices.add(make(name,level,rate,pan));
    last=name;
    count++;
    onCue(name);
  }
  function texture(name,level,rate) {
    let v=loops.get(name);
    const now=ctx.currentTime;
    if(level<.005) {
      if(!v) return;
      if(v.level) {
        v.amp.gain.setTargetAtTime(0,now,.033);
        v.level=0;
        v.silent=now;
      } else if(now-v.silent>.32) {
        v.src.stop();
        remove(v);
        loops.delete(name);
      }
      return;
    }
    if(!v) {
      v=make(name,0,rate,0,true);
      loops.set(name,v);
    }
    if(Math.abs(v.level-level)>.001) {
      v.amp.gain.setTargetAtTime(level,now,.026);
      v.level=level;
    }
    if(Math.abs(v.rate-rate)>.002) {
      v.src.playbackRate.setTargetAtTime(rate,now,.05);
      v.rate=rate;
    }
  }
  function update(state,rover,load=1) {
    if(recovery!==state.recoveries) reset();
    recovery=state.recoveries;
    const {burn,jet,gear,vehicle,scan,sample}=motion.update(state,rover);
    const {lid,rail,roll,turn,transfer,water}=vehicle;
    texture('exhaust',1.32*burn*load,.79+.32*burn*load);
    texture('jets',.98*jet,.92+.31*jet);
    texture('sleeve',1.8*gear,.82+.31*gear);
    texture('carriage',1.13*lid+1.37*rail,.84+.27*lid+.62*rail);
    const drive=Math.max(roll,.25*Math.abs(turn));
    const afloat=water && !transfer;
    const vertical=Math.min(1,Math.abs(rover?.dive?.vertical??0)/12);
    const prop=Math.max(drive,vertical);
    texture('wheel',afloat?0:drive*(transfer?2.35:.89),.54+.73*drive);
    texture('propeller',afloat?prop:0,.73+.58*prop);
    const ground=transfer?0:roll*(.94+.19*Math.abs(turn));
    const material=rover?.dive ? submerged : rover?.id==='blue' && rover.water===false ?
      surfaces.ochre[0] : surfaces[workshop.profile(rover?.id)]?.[rover?.zone];
    groundName=material && ground>.005 ? material[0] : '';
    // setTargetAtTime reaches 95% in ~80 ms. The short slope on the
    // high road only lasts 0.35 s and can be traversed in reverse.
    for(const name of contactLoops) {
      if(material && name===material[1]) {
        texture(name,ground*material[2],(.63+.71*roll)*material[3]);
      } else texture(name,0,1);
    }
    texture('receiver',scan>0?1.05+.28*Math.sin(scan*Math.PI*4):0,1+.5*scan);
    // The sampling head reaches the surface at 1/9 of its stroke.
    const contact=Math.max(0,Math.min(1,(sample*9-1)*2));
    const pressure=contact*(.94-.18*Math.cos(sample*6*Math.PI));
    texture('pump',water?1.24*pressure:0,.78+.34*sample);
    texture('drill',water?0:pressure,.87+.32*sample);
    if(gear>.05 && !state.supportId) lastStroke=ctx.currentTime;
    return ctx.currentTime-lastStroke<1.95 ? .46 : 0;
  }
  function reset() {
    groundName='';
    lastStroke=-Infinity;
    motion.reset();
    for(const v of [...voices,...loops.values()]) {
      v.src.stop();
      remove(v);
    }
    loops.clear();
  }
  return {
    update,warm,reset,
    get metrics(){return {mechCue:last,mechGround:groundName,mechCount:count,mechVoices:voices.size,mechLoops:loops.size,mechBuffers:bank.size};},
    dispose(){
      disposed=true;
      worker?.terminate();
      reset();
      bank.clear();
    },
  };
}
