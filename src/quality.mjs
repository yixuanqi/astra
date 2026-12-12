// Dynamic resolution is independent of optical sampling and simulation ticks.
const budgets = {high:2300000, low:760000, software:280000};
export function createQuality(gl,renderer,rig,requested) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const software = ext && /swiftshader|llvmpipe/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  const mobile = matchMedia('(pointer:coarse)').matches;
  const target = mobile ? 1000/30 : 1000/60;
  let tier = requested || (mobile || software ? 'low':'high');
  if (tier !== 'low') tier = 'high';
  let scale = 1, adaptive = true, elapsed = 0, frames = 0, stable = 0;
  function resize() {
    const pixels = budgets[tier === 'low' && software ? 'software' : tier];
    const ratio = Math.min(devicePixelRatio,Math.sqrt(pixels/(innerWidth*innerHeight)))*scale;
    renderer.setDrawingBufferSize(innerWidth,innerHeight,ratio);
    rig.resize(innerWidth,innerHeight);
    elapsed = frames = stable = 0;
  }
  function sample(ms) {
    if (!adaptive || !ms) return;
    frames++;
    elapsed += ms;
    if (elapsed < 1800 || frames < 12) return;
    const mean = elapsed/frames;
    elapsed = frames = 0;
    const old = scale;
    if (mean > target*1.2) {
      stable = 0;
      scale = Math.max(software ? .80 : .62,scale*.88);
    } else if (mean <= target*1.045 && ++stable >= 3) scale = Math.min(1,scale+.06);
    else if (mean > target*1.045) stable = 0;
    if (old !== scale) resize();
  }
  return {get tier(){return tier;}, get adaptive(){return adaptive;}, resize,sample,
    cycle(){tier = tier === 'low' ? 'high':'low'; scale = 1; resize();},
    toggle(){adaptive = !adaptive; scale = 1; resize();}};
}
