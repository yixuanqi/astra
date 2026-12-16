// Production surface shaders at reproducible altitudes, without changing a flight session.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
import {platform,release} from 'node:os';
import {launchBrowser} from './launch.mjs';

const native = process.argv.includes('--hardware');
const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root,'reports/browser',native?'surface-native':'surface');
mkdirSync(output,{recursive:true});
const viewport = {width:768,height:432};
const browser = await launchBrowser({hardware:native});
const report = {browser:browser.version(),os:[platform(),release()],viewport,passed:false,errors:[],shots:[],
  clock:'fixed',mode:'render fixture + contact integrations',layout:'B1',adaptive:false,offline:false,
  started:new Date().toISOString()};
try {
  const page = await browser.newPage({viewport});
  page.on('console',message => {
    if (message.type()==='error') report.errors.push(message.text());
  });
  page.on('pageerror',error => report.errors.push(error.message));
  await page.route('**/*',route => {
    const path = new URL(route.request().url()).pathname;
    if (path==='/') return route.fulfill({contentType:'text/html',body:
      '<style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/three.js"}}</script>'});
    if (!['/rift.mjs','/rift-art.mjs','/rift-hull.mjs','/galactic-seed.mjs','/catalog.mjs','/workshop.mjs','/satellite-data.mjs','/surface.mjs','/cube-sphere.mjs','/relief.mjs','/echo-bay.mjs','/rock.mjs','/world.mjs', '/starlanes.mjs','/phenomena.mjs','/sky.mjs','/three.js',
      '/tuning.mjs','/environment.mjs','/encounters.mjs','/flight.mjs','/flyby.mjs','/orbit.mjs','/recovery.mjs',
      '/quality.mjs','/remote-material.mjs','/satellite-material.mjs','/transit.mjs','/cruise.mjs'].includes(path)) {
      return route.abort();
    }
    return route.fulfill({contentType:'text/javascript', path:join(root,path==='/three.js' ?
      'node_modules/three/build/three.module.min.js':'src'+path)});
  });
  await page.goto('http://astra.test/');
  report.backend = await page.evaluate(async () => {
    const T = await import('three');
    const {bodies} = await import('/catalog.mjs');
    const {createWorld} = await import('/world.mjs');
    const {createSky} = await import('/sky.mjs');
    const {createFlightSession} = await import('/flight.mjs');
    const {createEnvironment} = await import('/environment.mjs');
    const field = createEnvironment(bodies);
    const {flightConfig} = await import('/tuning.mjs');
    const {createQuality} = await import('/quality.mjs');
    const world = createWorld(bodies), sky = createSky();
    const renderer = new T.WebGLRenderer({preserveDrawingBuffer:true});
    const w = innerWidth, h = innerHeight;
    const camera = new T.PerspectiveCamera(56,w/h,.006,5000);
    renderer.setSize(w,h);
    renderer.autoClear = false;
    document.body.append(renderer.domElement);
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const pixels = new Uint8Array(w*h*4);
    const prev = new Uint8Array(pixels.length);
    const hole = bodies.find(b=>b.id==='hole');
    const info = () => ({programs:renderer.info.programs.length,...renderer.info.memory});
    window.draw = ({bodyId,height,pitch,normal,time,quality,mask,touch,phase,control,clear=0xff00ff}) => {
      const body = bodies.find(b=>b.id===bodyId);
      const up = new T.Vector3().fromArray(normal).normalize();
      const sun = new T.Vector3(.86,.51,-.34).normalize();
      const forward = sun.projectOnPlane(up).normalize();
      const angle = pitch*Math.PI/180;
      camera.position.fromArray(body.position).addScaledVector(up,height+body.radius);
      let state = {position:camera.position.toArray(),velocity:[0,0,0]};
      state.environment = field.sample(state.position,time);
      if (touch) {
        const velocity = up.clone().multiplyScalar(-.19).addScaledVector(forward,touch==='skim' ? 1.2 : 0);
        const sim = createFlightSession({...flightConfig,bodies,
          position:camera.position.toArray(),velocity:velocity.toArray()});
        if (phase!=='before') sim.advance(.18);
        if (phase==='after') sim.advance(.74,()=>({lift:1}));
        state = sim.snapshot();
        time = state.tick/flightConfig.stepHz;
        camera.position.fromArray(state.position);
        if (control) state.contact = null; // Identical camera, suppress only the contact effect.
      }
      camera.up.copy(up).multiplyScalar(Math.cos(angle)).addScaledVector(forward,-Math.sin(angle));
      camera.lookAt(camera.position.clone().addScaledVector(forward,Math.cos(angle))
        .addScaledVector(up,Math.sin(angle)));
      world.update(time,state,quality,false,camera);
      // A magenta clear would show through a crack in the near-facing hemisphere.
      renderer.setClearColor(clear);
      renderer.clear();
      if (!mask) sky.render(renderer,camera,time,hole,quality,state);
      renderer.render(world.scene,camera);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      const count = w*h;
      let sum = 0, sum2 = 0, detail = 0, foreground = 0, delta = 0, holes = 0, clipped = 0;
      for (let i=0;i<pixels.length;i+=4) {
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        if (r>245 && b>245 && g<16) holes++;
        if (Math.min(r,g,b)>253) clipped++;
        const luma = .21*r+.72*g+.07*b;
        sum += luma;
        sum2 += luma*luma;
        // Six-pixel horizontal contrast detects bland close-up shading.
        if (i/4%w>=6) {
          const contrast = Math.abs(g-pixels[i+1-6*4]);
          detail += contrast;
          if (i<pixels.length/5) foreground += contrast;
        }
        delta += Math.abs(r-prev[i])+Math.abs(g-prev[i+1])+Math.abs(b-prev[i+2]);
      }
      prev.set(pixels);
      // Look for a one-pixel line at the limb caused by undefined derivatives
      // across rejected rays. Ignore isolated stars against the night sky.
      let streak = 0;
      if (pitch===-9) {
        for (let y=Math.floor(.45*h); y<.61*h; y++) {
          let run = 0;
          for (let x=0;x<w;x++) {
            const i = 4*(y*w+x);
            const peak = pixels[i] - Math.max(pixels[i-4*w],pixels[i+4*w]);
            run = peak>38 ? run+1 : 0;
            streak = Math.max(streak,run);
          }
        }
      }
      return {position:camera.position.toArray(),contact:state.contact,environment:state.environment,
        tick:state.tick??Math.round(time*flightConfig.stepHz),phase:state.contactPhase,velocity:state.velocity,
        buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],dpr:devicePixelRatio,
        resources:info(),error:gl.getError(),holes,clipped,streak,
        deviation:Math.sqrt(sum2/count-(sum/count)**2),detail:detail/count,foreground:5*foreground/count,delta:delta/(count*3)};
    };
    window.qualitySwitch = () => {
      const sizes = [];
      const detail = createQuality(gl,renderer,{resize:(w,h)=>sizes.push([w,h])},'high');
      const pixel = new Uint8Array(4);
      function read() {
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        return [...pixel];
      }
      renderer.setClearColor(0x3399ee);
      renderer.clear();
      const before = read();
      detail.cycle();
      detail.toggle();
      const after = read(), immediate = sizes.length;
      detail.resize();
      detail.resize(); // A redundant resize must not clear another frame.
      return {before,after,immediate,sizes,error:gl.getError()};
    };
    window.release = () => {
      sky.dispose();
      world.dispose();
      const counts = info();
      renderer.dispose();
      return counts;
    };
    return gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });

  async function shot(name,bodyId,height,pitch,extra={}) {
    const options = {bodyId,height,pitch,time:2.5,normal:[.56,.16,.81],quality:'high',...extra};
    const frame = await page.evaluate(options => window.draw(options),options);
    report.shots.push({name,...options,...frame});
    console.log(name, 'contrast',frame.deviation.toFixed(2),'detail',frame.detail.toFixed(2),
      'delta',frame.delta.toFixed(2),'holes',frame.holes);
    await page.screenshot({path:join(output,name+'.png')});
    assert.deepEqual(report.errors,[]);
    assert.equal(frame.error,0,name);
    assert.equal(frame.holes,0,name+' sky leak');
    assert.ok(frame.streak<24,name+' bright horizon seam');
    assert.ok(frame.clipped < viewport.width*viewport.height*.001,name+' white clipping');
    return frame;
  }
  for (const id of ['blue','drift']) {
    await shot(id+'-orbit',id,5,-50);
    const orbit = await shot(id+'-low-orbit',id,1,-24);
    assert.equal(orbit.environment.atmosphere,0);
    if (id==='drift') {
      const near = await shot('drift-low-orbit-nudge',id,1.0001,-24);
      const low = await shot('drift-low-orbit-low',id,1,-24,{quality:'low'});
      assert.ok(near.delta<2,'no low-orbit ice flicker');
      for (const image of [orbit,low]) assert.ok(image.foreground>3,'low-orbit ice floes resolved');
    }
    await shot(id+'-approach',id,.9,-24);
    if (id==='blue') {
      await shot('cloud-top',id,.431,-24);
      const crossed = await shot('cloud-entry',id,.429,-24);
      assert.ok(crossed.delta<12,'cloud boundary popping');
      const cloud = await shot('cloud-inside',id,.33,-24);
      const clear = await shot('cloud-clear',id,.239,-24);
      assert.ok(cloud.environment.cloud>.99 && clear.environment.cloud===0 && cloud.delta>1);
    }
    await shot(id+'-lowpass',id,.17,-18);
    const horizon = await shot(id+'-land',id,.04,-9);
    const near = await shot(id+'-hover',id,.0401,-9);
    assert.ok(horizon.deviation>10 && near.delta<5,'landing continuity');
    await shot(id+'-night',id,.04,-9,{normal:[-.56,-.16,-.81]});
    const down = await shot(id+'-ground',id,.04,-90,{mask:true});
    const repeat = await shot(id+'-still',id,.04,-90,{mask:true});
    const low = await shot(id+'-low',id,.04,-90,{mask:true,quality:'low'});
    assert.ok(down.deviation>6 && down.detail>3,id+' surface details');
    assert.equal(repeat.delta,0,'repeatability');
    assert.ok(low.delta<8,'details survive quality change');
    assert.deepEqual(low.resources,down.resources);
    const changed = await shot(id+'-time',id,.04,-90,{mask:true,time:4.5,quality:'low'});
    if (id==='blue') assert.ok(changed.delta>2,'moving waves');
    else assert.equal(changed.delta,0,'surface remains fixed');
    await shot(id+'-pole',id,.04,-35,{normal:[0,1,0]});
    for (const touch of ['land','skim']) {
      const before = await shot(id+'-'+touch+'-before',id,.041,-15,{touch,phase:'before'});
      assert.equal(before.contact,null);
      const base = await shot(id+'-'+touch+'-control',id,.041,-15,{touch,control:true});
      const active = await shot(id+'-'+touch+'-spray',id,.041,-15,{touch});
      assert.equal(active.contact.kind,touch);
      assert.deepEqual(active.position,base.position);
      assert.ok(active.delta>.015,id+' visible spray on '+touch);
      const after = await shot(id+'-'+touch+'-after',id,.041,-15,{touch,phase:'after'});
      assert.equal(after.phase,'free');
      assert.ok(after.delta>1);
    }
  }
  // Hit a mesh vertex head-on. Here 0.001 u is inside the 0.006 u near
  // plane. Identical output against two clears catches partial leaks too.
  const giant = {normal:[0,0,1]};
  const warm = await shot('giant-approach','rings',40,-90,giant);
  for (const quality of ['high','low']) {
    const camera = {...giant,quality,mask:true};
    const deep = await shot('giant-limit-'+quality,'rings',.001,-90,camera);
    const check = await shot('giant-black-'+quality,'rings',.001,-90,{...camera,clear:0});
    assert.equal(check.delta,0,'pressure boundary leaked the background at '+quality);
    assert.ok(deep.deviation>8 && deep.detail>.2,'pressure boundary retains turbulent cloud detail');
    assert.deepEqual(deep.resources,warm.resources,'first plunge must reuse warm shaders');
  }
  const change = report.qualitySwitch = await page.evaluate(()=>window.qualitySwitch());
  assert.equal(change.error,0);
  assert.equal(change.immediate,0,'quality controls must defer buffer changes until redraw');
  assert.ok(change.before[2]>150);
  assert.deepEqual(change.after,change.before,'inter-frame resize cleared a paused view');
  assert.deepEqual(change.sizes,[[viewport.width,viewport.height]]);
  report.released = await page.evaluate(()=>window.release());
  assert.deepEqual(report.released,{geometries:0,programs:0,textures:0});
  assert.deepEqual(report.errors,[]);
  report.passed = true;
  console.log('PASS planetary surfaces and depth',report.backend);
} finally {
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
