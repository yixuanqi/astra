// Fixed viewpoints exercise production WebGL modules. No flight state is teleported in play.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {launchBrowser} from './launch.mjs';

const hardware = process.argv.includes('--hardware');
const root = fileURLToPath(new URL('../',import.meta.url));
const folder = join(root,'reports/browser',hardware ? 'scenery-native':'scenery');
mkdirSync(folder,{recursive:true});
const browser = await launchBrowser({hardware});
const report = {browser:browser.version(),passed:false,shots:[],errors:[]};
try {
  const viewport = {width:768,height:432};
  const page = await browser.newPage({viewport});
  page.on('pageerror',e => report.errors.push(e.message));
  page.on('console',m => {if (m.type()==='error') report.errors.push(m.text());});
  await page.route('**/*',route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({contentType:'text/html',body:
      '<style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/three.js"}}</script>'});
    if (['/world.mjs','/surface.mjs','/catalog.mjs','/sky.mjs','/phenomena.mjs','/three.js',
      '/tuning.mjs','/environment.mjs','/encounters.mjs'].includes(path)) {
      return route.fulfill({contentType:'text/javascript', path:join(root,path==='/three.js' ?
        'node_modules/three/build/three.module.min.js':'src'+path)});
    }
    return route.abort();
  });
  await page.goto('http://astra.test/');
  report.backend = await page.evaluate(async () => {
    const THREE = await import('three');
    const {bodies} = await import('/catalog.mjs');
    const {createSky} = await import('/sky.mjs');
    const {createWorld} = await import('/world.mjs');
    const {createEnvironment} = await import('/environment.mjs');
    const field = createEnvironment(bodies);
    const renderer = new THREE.WebGLRenderer({preserveDrawingBuffer:true});
    const {innerWidth:w,innerHeight:h} = window;
    renderer.autoClear = false;
    renderer.setSize(w,h);
    document.body.append(renderer.domElement);
    const gl = renderer.getContext();
    const sky = createSky(), world = createWorld(bodies);
    const camera = new THREE.PerspectiveCamera(56,w/h,.02,8000);
    const at = id => bodies.find(b => b.id===id);
    const pixels = new Uint8Array(w*h*4);
    let last;
    window.draw = ({id,eye,time,quality,velocity,motion}) => {
      const target = new THREE.Vector3();
      if (id) target.fromArray(at(id).position);
      else target.set(0,0,-1);
      camera.position.fromArray(eye).add(target);
      camera.lookAt(target);
      const position = camera.position.toArray();
      const state = {position,velocity,environment:field.sample(position,time)};
      world.update(time,state,quality,motion,camera);
      renderer.clear();
      sky.render(renderer,camera,time,at('hole'),quality,state);
      renderer.render(world.scene,camera);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      const stats = {warm:0,cool:0,mint:0,rose:0,bright:0,clipped:0,changed:0,peak:0,core:0};
      for (let i=0;i<pixels.length;i+=4) {
        const r = pixels[i],g = pixels[i+1],b = pixels[i+2];
        const x=i/4%w-w/2+.5, y=Math.floor(i/4/w)-h/2+.5;
        if (x*x+y*y<9) {
          stats.peak = Math.max(stats.peak,r,g,b);
          stats.core += r-b;
        }
        if (r>100 && r>b+35) ++stats.warm;
        if (b>130 && b>r+35) ++stats.cool;
        if (g>130 && g>r+40 && g>b+10) ++stats.mint;
        if (r>85 && r>g+20 && b>g+20) ++stats.rose;
        if (Math.max(r,g,b)>145) ++stats.bright;
        if (Math.min(r,g,b)>253) ++stats.clipped;
        if (last && Math.abs(r-last[i])+Math.abs(g-last[i+1])+Math.abs(b-last[i+2])>40) ++stats.changed;
      }
      last = pixels.slice();
      return {stats,position,environment:state.environment,target:target.toArray(),error:gl.getError(),
        programs:renderer.info.programs.length,...renderer.info.memory};
    };
    window.release = () => {
      world.dispose();
      sky.dispose();
      const info = {...renderer.info.memory,programs:renderer.info.programs.length};
      renderer.dispose();
      return info;
    };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  async function capture(name,id,eye,extra={}) {
    const options = {id,eye,time:2.5,quality:'high',velocity:[0,0,0],motion:true,...extra};
    const result = await page.evaluate(options => window.draw(options),options);
    report.shots.push({name,...options,...result});
    console.log(name,JSON.stringify(result.stats));
    await page.screenshot({path:join(folder,name+'.png')});
    assert.deepEqual(report.errors,[]);
    assert.equal(result.error,0,name);
    return result.stats;
  }

  await capture('departure',null,[0,0,1]);
  const blue = await capture('storm','blue',[19,1,24]);
  const flow = await capture('clouds','blue',[19,1,24],{time:10});
  const rings = await capture('rings','rings',[29,14,34]);
  await capture('rings-shadow','rings',[-34,-28,18]);
  const pulse = await capture('pulse','pulse',[25,-6,-40]);
  const turn = await capture('pulse-rotation','pulse',[25,-6,-40],{time:3.7});
  const veil = await capture('veil','veil',[85,33,-73]);
  const core = await capture('veil-interior','veil',[14,3,7],{quality:'low'});
  const drift = await capture('aurora','drift',[-5,-12,10]);
  const pair = await capture('binary','dawn',[35,6,36]);
  await capture('coast',null,[-50,70,240],{velocity:[0,0,-32],motion:false});
  const trails = await capture('cruise',null,[-50,70,240],{velocity:[0,0,-32]});
  const eclipse = await capture('eclipse-red','dawn',[-60,-10,40]);
  const transit = await capture('eclipse-blue','dusk',[60,10,-40]);
  assert.ok(eclipse.core>500 && transit.core< -500,'foreground star hides the other star');
  await capture('ring-crossing','rings',[14.6,-4.088,0],{velocity:[0,-3,0]});
  assert.ok(report.shots.at(-1).environment.ring>.1,'camera crosses an occupied lane');
  await capture('giant-top','rings',[0,0,9.91]);
  const descent = await capture('giant-plunge','rings',[0,0,9.38]);
  const depth = await capture('giant-depth','rings',[0,0,9.04]);
  assert.ok(report.shots.at(-1).environment.pressure>.8,'high pressure above the rescue sphere');
  assert.ok(descent.changed>5000 && depth.changed>5000,'clouds thicken during descent');
  for (const distance of [6000,1200,365,90]) {
    const target = await capture('ice-'+distance,'drift',[0,0,distance]);
    assert.ok(target.peak>80,'ice world visible at '+distance);
  }
  report.released = await page.evaluate(() => window.release());
  assert.deepEqual(report.released,{geometries:0,textures:0,programs:0});
  for (const {stats,name} of report.shots) {
    assert.ok(stats.clipped < viewport.width*viewport.height*.001,name+' white clipping');
  }
  assert.ok(blue.cool>10000 && flow.changed>5000,'weather over the ocean');
  assert.ok(rings.warm>2000,'ring system');
  assert.ok(pulse.cool>500 && turn.changed>500,'moving pulsar jets');
  assert.ok(veil.rose>500 && core.rose>100,'cloud outside and inside');
  assert.ok(pair.cool>500 && pair.warm>1000,'stellar temperatures');
  assert.ok(drift.mint>1000,'polar aurora');
  assert.ok(trails.changed>25,'near-field speed cues');
  assert.deepEqual(report.errors,[]);
  report.passed = true;
  console.log('PASS scenery and GPU disposal', report.backend);
} finally {
  writeFileSync(join(folder,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
