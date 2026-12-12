// Dynamic resolution is independent of optical sampling and simulation ticks.
const budgets = {high:2300000, low:760000, software:280000};
const windowMs = 1800;
// A sustained overload may need several successive cuts. Recover slowly
// after the first cut and back off further if a trial increase was too early.
export function resolutionGovernor(target,minimum) {
  let scale = 1, elapsed = 0, frames = 0, stable = 0, recovery = 4, trial = false;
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

export function createQuality(gl,renderer,rig,requested) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const software = ext && /swiftshader|llvmpipe/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  const mobile = matchMedia('(pointer:coarse)').matches;
  const target = mobile ? 1000/30 : 1000/60;
  let tier = requested || (mobile || software ? 'low':'high');
  if (tier !== 'low') tier = 'high';
  const governor = resolutionGovernor(target,software ? .80 : .62);
  let scale = 1, adaptive = true;
  let width = 0, height = 0, pixelRatio = 0;
  function resize() {
    // Keep the last valid projection through transient zero-size windows.
    if (innerWidth<=0 || innerHeight<=0) return;
    const pixels = budgets[tier === 'low' && software ? 'software' : tier];
    const ratio = Math.min(devicePixelRatio,Math.sqrt(pixels/(innerWidth*innerHeight)))*scale;
    // Even assigning the same canvas dimensions clears its backbuffer.
    if (width===innerWidth && height===innerHeight && pixelRatio===ratio) return;
    width = innerWidth; height = innerHeight; pixelRatio = ratio;
    renderer.setDrawingBufferSize(width,height,ratio);
    rig.resize(width,height);
  }
  function sample(ms) {
    if (!adaptive) return;
    const next = governor.sample(ms);
    if (next !== scale) { scale = next; resize(); }
  }
  // UI changes schedule a resize in the same animation frame as redraw.
  return {get tier(){return tier;}, get adaptive(){return adaptive;}, resize,sample,
    cycle(){tier = tier === 'low' ? 'high':'low'; governor.reset(); scale = 1;},
    toggle(){adaptive = !adaptive; governor.reset(); scale = 1;}};
}
