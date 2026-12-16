// Fixed viewpoints exercise production WebGL modules. No flight state is teleported in play.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {platform,release} from 'node:os';
import {Vector3,Quaternion,CubicBezierCurve3} from 'three';
import {bodies} from '../src/catalog.mjs';
import assert from 'node:assert/strict';
import {launchBrowser} from './launch.mjs';

const hardware = process.argv.includes('--hardware');
const root = fileURLToPath(new URL('../',import.meta.url));
const folder = join(root,'reports/browser',hardware ? 'scenery-native':'scenery');
mkdirSync(folder,{recursive:true});
const browser = await launchBrowser({hardware});
const report = {browser:browser.version(),os:[platform(),release()],passed:false,shots:[],errors:[],
  clock:'fixed',mode:'render fixture',layout:'B1',adaptive:false,offline:false,started:new Date().toISOString()};
try {
  const viewport = {width:768,height:432};
  const page = await browser.newPage({viewport});
  page.on('pageerror',e => report.errors.push(e.message));
  page.on('console',m => {if (m.type()==='error') report.errors.push(m.text());});
  await page.route('**/*',route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({contentType:'text/html',body:
      '<style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/three.js"}}</script>'});
    if (['/rift-art.mjs','/rift-hull.mjs','/world.mjs', '/starlanes.mjs','/surface.mjs','/cube-sphere.mjs','/relief.mjs','/echo-bay.mjs','/rock.mjs','/galactic-seed.mjs','/catalog.mjs','/workshop.mjs','/satellite-data.mjs','/sky.mjs','/phenomena.mjs','/three.js',
      '/tuning.mjs','/environment.mjs','/encounters.mjs','/remote-material.mjs','/satellite-material.mjs','/camera.mjs'].includes(path)) {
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
    const {createRig} = await import('/camera.mjs');
    const rig = createRig(bodies);
    const field = createEnvironment(bodies);
    const renderer = new THREE.WebGLRenderer({preserveDrawingBuffer:true});
    let {innerWidth:w,innerHeight:h} = window;
    renderer.autoClear = false;
    renderer.setSize(w,h);
    document.body.append(renderer.domElement);
    const gl = renderer.getContext();
    const sky = createSky(), world = createWorld(bodies);
    const camera = new THREE.PerspectiveCamera(56,w/h,.02,8000);
    const at = id => bodies.find(b => b.id===id);
    let pixels = new Uint8Array(w*h*4);
    let last, reference;
    window.draw = ({id,eye,time,quality,velocity,motion,focus,withoutBelt,withoutSpray,withoutLanes=false,remember=false,compare=false}) => {
      if (innerWidth!==w || innerHeight!==h) {
        w=innerWidth; h=innerHeight;
        renderer.setSize(w,h);
        pixels=new Uint8Array(w*h*4);
        last=null;
      }
      rig.resize(w,h);
      rig.update({position:[0,0,0],velocity:[0,0,0],quaternion:[0,0,0,1]},0,false);
      camera.aspect=w/h;
      camera.fov=rig.camera.fov;
      camera.updateProjectionMatrix();
      const target = new THREE.Vector3();
      if (id) target.fromArray(at(id).position);
      else target.set(0,0,-1);
      camera.position.fromArray(eye).add(target);
      if (focus) target.fromArray(at(focus).position);
      camera.lookAt(target);
      world.scene.getObjectByName('belt').children.forEach(mesh=>mesh.visible=!withoutBelt);
      world.scene.getObjectByName('encounter').visible=!withoutSpray;
      const position = camera.position.toArray();
      const state = {position,velocity,environment:field.sample(position,time)};
      world.update(time,state,quality,motion,camera);
      for(const key of ['filaments','ice-grains']) world.scene.getObjectByName(key).visible=!withoutLanes;
      renderer.clear();
      sky.render(renderer,camera,time,at('hole'),quality,state,motion);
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
      if(remember) reference=pixels.slice();
      if(compare) stats.identical=reference.every((v,i)=>pixels[i]===v);
      last = pixels.slice();
      return {stats,position,environment:state.environment,target:target.toArray(),error:gl.getError(),
        tick:Math.round(time*120),fov:camera.fov,buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],dpr:devicePixelRatio,
        programs:renderer.info.programs.length,...renderer.info.memory};
    };
    // Read back a single real grain in each batch. Slide the eye laterally
    // without yaw, keeping projection and simulation time locked.
    window.flow = (name,quality) => {
      const mesh = world.scene.getObjectByName(name);
      const seed = new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.grain,0);
      const {uLattice,uSpan} = mesh.material.uniforms;
      const reference = seed.multiplyScalar(uSpan.value).applyMatrix3(uLattice.value);
      const range = name==='parallax' ? 8 : 80;
      camera.quaternion.identity();
      camera.layers.set(1);
      mesh.layers.set(1);
      const sample = (dx,vx,motion=true) => {
        camera.position.copy(reference).add(new THREE.Vector3(-.52*range+dx,0,range));
        const state = {position:camera.position.toArray(),velocity:[vx,0,0]};
        world.update(1,state,quality,motion,camera);
        mesh.geometry.instanceCount = 1;
        renderer.clear();
        renderer.render(world.scene,camera);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        let weight=0,weighted=0,width=0;
        for(let x=0;x<w;x++) {
          let column=0;
          for(let y=0;y<h;y++) column+=pixels[4*(y*w+x)+1];
          if(column>2) width++;
          weight+=column;
          weighted+=column*x;
        }
        return {center:weight ? weighted/weight : null,weight,width};
      };
      const rest=sample(0,0), side=sample(.24,0), back=sample(0,0);
      const slow=sample(0,5), normal=sample(0,13), approach=sample(0,19.5);
      const fast=sample(0,32), reverse=sample(0,-32), reduced=sample(0,32,false);
      mesh.layers.set(0);
      camera.layers.set(0);
      return {name,quality,rest,side,back,slow,normal,approach,fast,reverse,reduced,error:gl.getError()};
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
  await page.setViewportSize({width:390,height:844});
  await capture('portrait-control',null,[0,0,1],{quality:'low',withoutBelt:true});
  const portrait = await capture('portrait',null,[0,0,1],{quality:'low'});
  assert.ok(portrait.changed>300,'visible debris in narrow field');
  await page.setViewportSize({width:1366,height:768});
  await capture('departure-wide',null,[0,0,1]);
  await capture('outer-return',null,[1722,779,2966]);
  await page.setViewportSize(viewport);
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
  for (const distance of [8800,6000,2700,2375,1720,1320,1200,530,441,378,365,90]) {
    const target = await capture('ice-'+distance,'drift',[0,0,distance]);
    assert.ok(target.peak>80,'ice world visible at '+distance);
  }
  // Each triplet samples actual field strengths along a local chord or
  // rotating beam. These optical fixtures are independent of piloting.
  const xyz = id=>new Vector3(...bodies.find(b=>b.id===id).position);
  const Y = new Vector3(0,1,0);
  const offset = (p,v,d)=>p.clone().addScaledVector(v,d);
  async function passage(name,id,locations,field,extra={}) {
    const values=[];
    for (const [index,stage] of ['before','inside','after'].entries()) {
      const {eye,...options}=locations[index];
      const compare = index===1 && ['ring','belt','stream'].includes(field);
      if (compare) await capture(name+'-control',id,eye.toArray(),{...extra,...options,withoutSpray:true});
      const image = await capture(name+'-'+stage,id,eye.toArray(),{...extra,...options});
      if (compare) assert.ok(image.changed>250,name+' has a visible near-field effect');
      values.push(report.shots.at(-1).environment[field]);
    }
    assert.ok(values[0]<.01 && values[1]>.5 && values[2]<.01,name+JSON.stringify(values));
  }
  const belt = xyz('belt').sub(xyz('blue'));
  const normal = new Vector3(.15,1,.35).projectOnPlane(belt.clone().normalize()).normalize();
  const chord = (center,axis,span)=>[-span,0,span].map(d=>({eye:offset(center,axis,d)}));
  await passage('belt','blue',chord(belt,normal,4),'belt');
  const giant = bodies.find(b=>b.kind==='giant');
  const axis = new Vector3(...giant.axis).normalize();
  const radial = new Vector3(1,0,0).projectOnPlane(axis).normalize();
  const lane = radial.clone().multiplyScalar(15);
  await passage('ring-lane','rings',chord(lane,axis,2.4),'ring');
  const gap = giant.radius*(giant.rings[0]+.61*(giant.rings[1]-giant.rings[0]));
  await capture('ring-gap','rings',radial.multiplyScalar(gap).toArray());
  assert.equal(report.shots.at(-1).environment.ring,0);
  await passage('pressure','rings',[.92,.18,.84].map(h=>({eye:new Vector3(0,0,9+h)})),'pressure');
  await capture('thunder-before','rings',[0,0,9.34],{time:2.56});
  const lightning = await capture('thunder-inside','rings',[0,0,9.34],{time:2.7});
  await capture('thunder-after','rings',[0,0,9.34],{time:2.96});
  assert.ok(lightning.changed>500,'storm changes near cloud illumination');
  const pulseBody = bodies.find(b=>b.kind==='pulsar');
  const beamEye = new Vector3(Math.sin(pulseBody.obliquity),Math.cos(pulseBody.obliquity),0)
    .applyQuaternion(new Quaternion().setFromUnitVectors(Y,new Vector3(...pulseBody.axis).normalize())).multiplyScalar(18);
  await passage('beam','pulse',[.37,.5,.63].map(t=>({eye:beamEye,time:pulseBody.period*t})),'beam');
  const through = xyz('pulse').sub(xyz('veil')).normalize();
  await passage('dust','veil',chord(new Vector3(),through,63),'dust',{focus:'pulse'});
  const span = xyz('dusk').sub(xyz('dawn'));
  const across = new Vector3().crossVectors(Y,span).normalize();
  const bend = offset(across,Y,1.3).multiplyScalar(.21*span.length());
  const path = new CubicBezierCurve3(new Vector3(),offset(span.clone().multiplyScalar(.44),bend,-.16),
    span.clone().add(bend),span);
  await passage('gas','dawn',chord(path.getPoint(.5),across,5),'stream',{focus:'dusk'});
  await passage('occultation','dusk',chord(span.multiplyScalar(.55),across,30),'eclipse',{focus:'dawn'});
  await capture('deep-ice','drift',[0,0,8100]);
  await capture('deep-ice-return','drift',[0,0,7900]);
  // Same bearing, position, time and speed as the 565 u approach, then
  // isolate each motion cue and check the return path is deterministic.
  const heading = xyz('ochre').normalize();
  const eye = heading.clone().multiplyScalar(-573).toArray();
  const velocity = heading.clone().multiplyScalar(19.5).toArray();
  await capture('wind-control','ochre',eye,{velocity,withoutLanes:true});
  const wind = await capture('wind','ochre',eye,{velocity,remember:true});
  assert.ok(wind.changed>3500 && wind.peak>100,'visible filament with a resolved destination');
  const still = await capture('wind-fixed','ochre',eye,{velocity});
  assert.equal(still.changed,0,'paused frame');
  await capture('ice-tail','ochre',heading.clone().multiplyScalar(700-xyz('ochre').length()).toArray(),{velocity});
  const again = await capture('wind-return','ochre',eye,{velocity,compare:true});
  assert.ok(again.identical,'retracing a previous position restores the entire field');
  report.flow=[];
  for(const quality of ['low','high']) {
    const measure = name=>page.evaluate(args=>window.flow(...args),[name,quality]);
    const near=await measure('parallax'), middle=await measure('midfield');
    report.flow.push(near,middle);
    for(const m of [near,middle]) {
      assert.equal(m.error,0);
      assert.deepEqual(m.rest,m.back);
      assert.ok(m.rest.weight>0 && m.side.weight>0 && m.side.center<m.rest.center,'sideways parallax');
      assert.ok(m.reverse.center<m.rest.center && m.fast.center>m.rest.center,'inertial direction');
      assert.ok(m.reduced.width<=m.rest.width,'no trails with motion off');
    }
    assert.ok(near.rest.center-near.side.center>6*(middle.rest.center-middle.side.center),'depth ordering');
    assert.ok(near.reduced.weight===0 && middle.reduced.weight>0);
    assert.ok(near.slow.width<near.normal.width && near.normal.width<near.approach.width &&
      near.approach.width<near.fast.width,'progressive trail exposure');
  }
  report.released = await page.evaluate(() => window.release());
  assert.deepEqual(report.released,{geometries:0,textures:0,programs:0});
  for (const {stats,name,buffer} of report.shots) {
    assert.ok(stats.clipped < buffer[0]*buffer[1]*.001,name+' white clipping');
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
