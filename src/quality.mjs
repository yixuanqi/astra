// Dynamic resolution is independent of optical sampling and simulation ticks.
const budgets = {high:2300000, low:760000, software:280000};
const windowMs = 1800;
// A sustained overload may need several successive cuts. Recover slowly
// after the first cut and back off further if a trial increase was too early.
export function resolutionGovernor(target,minimum,initial=1) {
  let scale = initial, elapsed = 0, frames = 0, stable = 0, recovery = 4, trial = false;
  function sample(ms) {
    if (!ms) return scale;
    frames++;
    elapsed += ms;
    if (elapsed < windowMs || frames < 12) return scale;
    const mean = elapsed/frames;
    elapsed = frames = 0;
    // A 20% tolerance let a 60 Hz display sit at 50–52 FPS for many
    // seconds. Intervene earlier while keeping a separate recovery band.
    if (mean > target*1.10) {
      if (trial) recovery = Math.min(16,recovery*2);
      trial = false;
      stable = 0;
      scale = Math.max(minimum,scale*.88);
    } else if (mean <= target*1.045 && scale<1) {
      if (++stable >= recovery) {
        stable = 0;
        trial = true;
        scale = Math.min(1,scale+.05);
      }
    } else stable = 0;
    return scale;
  }
  return {sample,reset(){scale = 1; elapsed = frames = stable = 0; trial = false; recovery = 4;}};
}

// Absolute deadlines avoid turning 24 FPS into 20 on a 60 Hz panel.
export function createPacer() {
  let next=null;
  return {
    due(now,hz) {
      if (!hz) return true;
      if (next!==null && now+.75<next) return false;
      const step=1000/hz;
      next=(next===null || now-next>=step-.75 ? now : next)+step;
      return true;
    },
    reset(){next=null;}
  };
}

const rates={native:0,balanced:30,smooth:60,eco:24,auto:30};
export function paceMode(requested,saved,mobile) {
  return [requested,saved].find(k=>Object.hasOwn(rates,k)) || (mobile?'balanced':'native');
}

// Measure sustained missed budgets, never infer a temperature. Give the
// resolution governor time to settle first. Back off after failed recovery.
export function loadGovernor() {
  let limited=false, elapsed=0, frames=0, pressure=0, stable=0, recovery=10;
  return {
    sample(ms) {
      if (!ms) return limited;
      elapsed+=ms;
      if (++frames<12 || elapsed<windowMs) return limited;
      const mean=elapsed/frames;
      elapsed=frames=0;
      if (!limited) {
        pressure=mean>1000/30*1.1 ? pressure+1 : Math.max(0,pressure-1);
        if (pressure>=5) {limited=true; stable=pressure=0;}
      } else {
        stable=mean<=1000/24*1.045 ? stable+1 : 0;
        if (stable>=recovery) {
          limited=false;
          recovery=Math.min(40,recovery*2);
          stable=0;
        }
      }
      return limited;
    }
  };
}

export function createQuality(gl,renderer,rig,requested,pace,saved) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const software = ext && /swiftshader|llvmpipe/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  const mobile = matchMedia('(pointer:coarse)').matches;
  let mode=paceMode(pace,saved,mobile), limited=false, load=loadGovernor();
  let preferred=requested==='low'||(!requested && (mobile||software))?'low':'high';
  const tier=()=>mode==='eco'||limited?'low':preferred;
  const cap=()=>limited?24:rates[mode];
  const target=()=>cap() || (mobile?30:60);
  let scale=1, adaptive=true;
  const minimum=software ? .80 : .62;
  const factor=()=>scale*(mode==='eco' ? .8 : 1);
  const controller=(initial=1)=>resolutionGovernor(1000/target(),minimum,initial);
  let governor=controller();
  function reset() {
    limited=false; load=loadGovernor(); governor=controller(); scale=1;
  }
  let width=0, height=0, pixelRatio=0;
  function resize() {
    // Even assigning the same dimensions clears the WebGL backbuffer.
    if (innerWidth<=0 || innerHeight<=0) return;
    const level=tier();
    const pixels=mobile && !software && level==='low' && mode==='balanced'
      ? 1152000 : budgets[level==='low' && software?'software':level];
    const ratio=Math.min(devicePixelRatio,Math.sqrt(pixels/(innerWidth*innerHeight)))*factor();
    if (width===innerWidth && height===innerHeight && pixelRatio===ratio) return;
    width=innerWidth; height=innerHeight; pixelRatio=ratio;
    renderer.setDrawingBufferSize(width,height,ratio);
    rig.resize(width,height);
  }
  function sample(ms) {
    if (mode==='auto' && load.sample(ms)!==limited) {
      limited=!limited;
      governor=controller(scale);
      resize();
      return;
    }
    if (!adaptive) return;
    const next=governor.sample(ms);
    if (next!==scale) {scale=next;resize();}
  }
  return {
    get tier(){return tier();}, get adaptive(){return adaptive;},
    get mode(){return mode;}, get cap(){return cap();}, get scale(){return factor();},
    get limited(){return limited;}, get target(){return target();},
    resize,sample,
    select(value){if(Object.hasOwn(rates,value)){mode=value; reset();}},
    cycle(){preferred=preferred==='low'?'high':'low'; reset();},
    toggle(){adaptive=!adaptive; reset();}
  };
}
