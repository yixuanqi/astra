// Independent renderer harness for the game's sky, catalog and locked Three.js build.
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {platform,release} from 'node:os';
import {launchBrowser} from './launch.mjs';

const hardware = process.argv.includes('--hardware');
const root = fileURLToPath(new URL('../', import.meta.url));
const folder = join(root, 'reports/browser', hardware ? 'optics-native' : 'optics');
mkdirSync(folder, {recursive:true});
const browser = await launchBrowser({hardware});
const width = 512, height = 320;
const report = {browser:browser.version(),os:[platform(),release()],width,height,shots:[],errors:[],passed:false,
  clock:'fixed',mode:'render fixture',layout:'B1',adaptive:false,offline:false,started:new Date().toISOString()};
try {
  const page = await browser.newPage({viewport:{width,height}});
  page.on('console', msg => { if (msg.type() === 'error') report.errors.push(msg.text()); });
  page.on('pageerror', e => report.errors.push(e.message));
  // Resolve each tracked dependency explicitly. No dev server or public network.
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({contentType:'text/html', body:
      '<style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/three.js"}}</script>'});
    if (['/sky.mjs','/catalog.mjs','/layout.mjs','/tuning.mjs','/environment.mjs','/three.js'].includes(path)) return route.fulfill({
      contentType:'text/javascript', path:join(root, path === '/three.js' ?
        'node_modules/three/build/three.module.min.js' : 'src'+path),
    });
    return route.abort();
  });
  await page.goto('http://astra.test/');
  report.backend = await page.evaluate(async () => {
    const THREE = await import('three');
    const {createSky} = await import('/sky.mjs');
    const {bodies} = await import('/catalog.mjs');
    const {createEnvironment} = await import('/environment.mjs');
    const field = createEnvironment(bodies);
    const renderer = new THREE.WebGLRenderer({preserveDrawingBuffer:true});
    renderer.autoClear = false;
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w,h);
    document.body.append(renderer.domElement);
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const camera = new THREE.PerspectiveCamera(56,w/h,.02,5000);
    const sky = createSky();
    const lensBody = bodies.find(b=>b.kind==='lens');
    const body = {...lensBody,diskRoll:0,diskTilt:0};
    const center = new THREE.Vector3().fromArray(body.position);
    const align = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0,0,-1),new THREE.Vector3(...(body.diskBasis??body.position)).normalize());
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(1,1),
      new THREE.MeshBasicMaterial({color:0x00ff00}));
    const pixels = new Uint8Array(w * h * 4);
    let reference;
    window.draw = ({angle,radius,quality,lens,time,depth,saveReference,production}) => {
      const a = angle * Math.PI / 180;
      const direction = new THREE.Vector3(0, Math.sin(a), Math.cos(a)).applyQuaternion(align);
      camera.position.copy(center).addScaledVector(direction, radius*body.opticalRadius);
      camera.up.set(0,Math.cos(a),-Math.sin(a)).applyQuaternion(align);
      camera.lookAt(center);
      body.lensing = lens;
      renderer.clear();
      const environment = field.sample(camera.position.toArray(),time);
      sky.render(renderer,camera,time,production ? {...lensBody,lensing:lens} : body,quality,
        production ? {environment} : undefined);
      if (depth) {
        panel.position.copy(center).addScaledVector(direction,depth);
        panel.quaternion.copy(camera.quaternion);
        panel.scale.setScalar(52);
        renderer.render(panel,camera);
      }
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      const stats = {darkCore:0, warm:0, bright:0, clipped:0, green:0,
        upperArc:0, left:0, right:0, changed:0, difference:0, plasma:0};
      for (let i=0; i<pixels.length; i+=4) {
        const x = i/4 % w - w/2 + .5, y = Math.floor(i/4/w) - h/2 + .5;
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        if (x*x+y*y < 100 && Math.max(r,g,b)<40) stats.darkCore++;
        if (r>24 && r>1.2*g) stats.plasma++;
        if (r>130 && r>b+45) {
          stats.warm++;
          if (y>26 && y<90 && Math.abs(x)<40) stats.upperArc++;
          if (x<0) stats.left+=g;
          else stats.right+=g;
        }
        if (Math.min(r,g,b)>135) stats.bright++;
        if (Math.max(r,g,b)>=254) stats.clipped++;
        if (r===0 && g===255 && b===0) stats.green++;
        if (reference) {
          const diff = Math.abs(r-reference[i])+Math.abs(g-reference[i+1])+Math.abs(b-reference[i+2]);
          stats.difference += diff;
          if (diff>60) stats.changed++;
        }
      }
      stats.difference /= w*h*3;
      if (saveReference) reference = pixels.slice();
      return {...stats,position:camera.position.toArray(),programs:renderer.info.programs.length,error:gl.getError(),
        tick:Math.round(time*120),buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],dpr:devicePixelRatio};
    };
    window.release = () => {
      sky.dispose();
      panel.geometry.dispose();
      panel.material.dispose();
      const counts = {...renderer.info.memory};
      renderer.dispose();
      return counts;
    };
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  async function capture(name, overrides = {}) {
    const input = {angle:16,radius:20,quality:'high',time:2.5,lens:true,...overrides};
    const result = await page.evaluate(options => window.draw(options),input);
    report.shots.push({name,...input,...result});
    await page.screenshot({path:join(folder,name+'.png')});
    console.log(name, 'core',result.darkCore, 'disk',result.warm, 'arc',result.upperArc,
      'delta',result.difference.toFixed(2), 'changed',result.changed);
    assert.equal(result.error,0,name);
    assert.deepEqual(report.errors,[]);
    return result;
  }

  const profile = await capture('profile',{saveReference:true});
  const repeat = await capture('repeat');
  const nudge = await capture('nudge',{angle:16.01});
  const flow = await capture('flow',{time:3.5});
  const flat = await capture('straight',{lens:false});
  const pairs = [];
  for (const [name,angle,radius] of [
    ['near',23,7], ['distant',10,65], ['polar',90,16], ['south',-90,16],
    ['opposite',195,20], ['edge',0,20], ['transit',0,5],
  ]) {
    const high = await capture(name+'-high',{angle,radius,saveReference:true});
    const low = await capture(name+'-low',{angle,radius,quality:'low'});
    pairs.push({name,high,low});
  }
  const behind = await capture('behind',{depth:-25});
  const ahead = await capture('ahead',{depth:25});
  for (const [name,angle,radius] of [
    ['far',0,131],['side',0,20],['north',90,20],['below',-29,20],['reverse',180,20],
    ['capture-limit',0,2.01],['retreat',0,32],
  ]) {
    const shot = {production:true,angle,radius};
    const high = await capture(name+'-b1',{...shot,saveReference:true});
    const low = await capture(name+'-b1-low',{...shot,quality:'low'});
    const off = await capture(name+'-b1-off',{...shot,lens:false});
    assert.ok(low.difference<12,name+' quality drift');
    assert.ok(off.changed>20,name+' lensing changes the image');
    assert.ok(high.clipped<width*height*.001,name+' clipped highlights');
    if (name==='capture-limit') for (const view of [high,low]) {
      assert.equal(view.darkCore,316,'core stays dark near capture');
      assert.ok(view.plasma>1000,'foreground plasma still visible when shadow fills the view');
    }
  }
  const resources = report.released = await page.evaluate(() => window.release());
  assert.equal(resources.geometries + resources.textures,0);
  assert.equal(profile.programs,1);
  assert.equal(profile.darkCore,316,'profile shadow');
  assert.ok(profile.upperArc>flat.upperArc+300,'far-side lensed arc');
  assert.ok(profile.left>1.20*profile.right,'approaching side must be brighter');
  assert.equal(repeat.difference,0,'static view must be deterministic');
  assert.ok(nudge.difference>0 && nudge.difference<3,'sub-pixel change in view');
  assert.ok(flow.changed>500,'disk flow must animate');
  const opposite = pairs.find(p=>p.name==='opposite').high;
  assert.ok(opposite.right>1.2*opposite.left,'bright side reverses after circling the disk');
  for (const {name,high,low} of pairs) {
    for (const shot of [high,low]) {
      assert.equal(shot.programs,1,'quality must not compile another program');
      assert.ok(shot.warm>200 && shot.bright>25,name+' disk');
      assert.ok(shot.clipped<width*height*.001,name+' highlights');
    }
    assert.ok(low.difference<12,name+' quality drift');
  }
  assert.ok(behind.darkCore>300 && behind.warm>500 && behind.green>500,'shadow and disk in front');
  assert.equal(ahead.green,width*height,'foreground occlusion');
  assert.deepEqual(report.errors,[]);
  report.passed = true;
  console.log('PASS WebGL lens, disk flow, quality, depth and disposal',report.backend);
} finally {
  writeFileSync(join(folder,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
