// Fixed-camera checks supplement flight replay. Every view is rendered from
// source modules with the production sky and all catalogued bodies in place.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {launchBrowser} from './launch.mjs';

const hardware=process.argv.includes('--hardware')||process.env.ASTRA_RENDERER==='hardware';
const folder='reports/browser/rift-light'+(hardware?'-native':'');
const root=fileURLToPath(new URL('../',import.meta.url)),viewport={width:960,height:540};
mkdirSync(folder,{recursive:true});
const browser=await launchBrowser({hardware});
const report={browser:browser.version(),viewport,mode:'fixed camera, production source modules, no save or UI',
  timing:'16 moving views per tier, paired ablation, CPU + WebGL with one-pixel readback. Fixed DPR 1, no MSAA, motion off.',
  depth:[],
  started:new Date().toISOString(),shots:[],moving:[],errors:[],passed:false};
try{
  const page=await browser.newPage({viewport});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{
    if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text());
  });
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:
      '<style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/three.js"}}</script>'});
    if(path!=='/three.js'&&!/^\/src\/[\w-]+\.mjs$/.test(path))return route.abort();
    return route.fulfill({contentType:'text/javascript',path:join(root,path==='/three.js'?
      'node_modules/three/build/three.module.min.js':path)});
  });
  await page.goto('http://astra.test/');
  report.backend=await page.evaluate(async()=>{
    const T=await import('three');
    const {flightGalaxy:bodies}=await import('/src/catalog.mjs');
    const {riftEntry,riftMid,riftPoint,riftExit,riftPaths,riftRay,riftSkin}=await import('/src/rift-hull.mjs');
    const {createWorld}=await import('/src/world.mjs');
    const {createSky}=await import('/src/sky.mjs');
    const {createRig}=await import('/src/camera.mjs');
    const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true,antialias:false});
    const w=innerWidth,h=innerHeight,gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
    renderer.setSize(w,h);renderer.autoClear=false;renderer.info.autoReset=false;
    document.body.append(renderer.domElement);
    const world=createWorld(bodies),sky=createSky(),hole=bodies.find(b=>b.id==='hole');
    const rig=createRig(bodies),{camera}=rig;
    rig.resize(w,h);
    const rocks=world.scene.getObjectByName('rift-walls'),dust=world.scene.getObjectByName('rift-dust');
    const before=new Uint8Array(w*h*4),after=before.slice(),pixel=new Uint8Array(4);
    const read=dest=>gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,dest);
    const resources=()=>({...renderer.info.memory,programs:renderer.info.programs.length});
    const front=riftRay(riftEntry,riftExit);
    const contact=front.position.map((p,i)=>p+riftSkin*front.normal[i]);
    const positions={
      distant:[[0,0,0],riftEntry],approach:[riftPoint(0,0,-14),riftEntry],entry:[riftEntry,riftExit],
      wide:[riftPaths.wide[2],riftMid.wide],narrow:[riftPaths.narrow[2],riftMid.narrow],
      amber:[riftMid.wide,riftMid.narrow],teal:[riftMid.narrow,riftMid.wide],
      home:[riftExit,riftEntry],wall:[contact,front.position],
    };
    function draw(tier,eye,target,enabled=true){
      camera.position.fromArray(eye);
      camera.lookAt(...target);
      const state={time:2,position:eye,quaternion:camera.quaternion.toArray(),velocity:[0,0,0]};
      rig.update(state,1/60,false,false);
      renderer.info.reset();world.update(state.time,state,tier,false,camera);
      const visible=dust.visible;
      if(!enabled)rocks.visible=dust.visible=false;
      renderer.clear();sky.render(renderer,camera,state.time,hole,tier,state,false);
      renderer.render(world.scene,camera);
      if(!enabled){rocks.visible=true;dust.visible=visible}
    }
    window.capture=({tier,mode})=>{
      const [eye,target]=positions[mode];
      draw(tier,eye,target,false);read(before);
      const baseline={...renderer.info.render};
      draw(tier,eye,target);read(after);
      let changed=0,luma=0,sq=0,amber=0,teal=0,clipped=0,detail=0;
      for(let i=0;i<after.length;i+=4){
        const r=after[i],g=after[i+1],b=after[i+2];
        if(Math.abs(r-before[i])+Math.abs(g-before[i+1])+Math.abs(b-before[i+2])<16)continue;
        changed++;
        const l=.25*r+.65*g+.10*b;
        luma+=l;sq+=l*l;
        if(Math.min(r,g,b)>=253)clipped++;
        if(r-b>60&&r>110)amber++;
        if(g-r>48&&g>108)teal++;
        if(i>=4)detail+=Math.abs(g-after[i-3]);
      }
      luma/=changed;
      return {eye,target,near:camera.near,changed,luma,contrast:Math.sqrt(sq/changed-luma*luma),
        detail:detail/changed,clipped,amber,teal,addedCalls:renderer.info.render.calls-baseline.calls,
        addedTriangles:renderer.info.render.triangles-baseline.triangles,
        calls:renderer.info.render.calls,resources:resources(),error:gl.getError()};
    };
    window.depth=tier=>{
      // Probe the actual WebGL depth buffer. An open channel must admit the
      // marker. The same marker behind the spine must change no pixels here.
      const marker=new T.Points(new T.BufferGeometry().setFromPoints([new T.Vector3()]),
        new T.PointsMaterial({color:0xff00ff,size:6,sizeAttenuation:false}));
      const views=[];
      const points={entry:riftEntry,wide:riftMid.wide,narrow:riftMid.narrow,home:riftExit};
      for(const [from,eye] of Object.entries(points)){
        for(const [to,target] of Object.entries(points)){
          if(from===to)continue;
          draw(tier,eye,target);
          marker.position.fromArray(target);
          renderer.render(marker,camera);
          gl.readPixels(w/2,h/2,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          views.push({from,to,expected:!riftRay(eye,target),visible:pixel[0]>250&&pixel[1]<4&&pixel[2]>250});
        }
      }
      marker.geometry.dispose();marker.material.dispose();
      // At collision clearance render the wall alone over opposite clears.
      // This catches even a one-pixel leak from a near-plane cut or a crack.
      draw(tier,contact,front.position);
      renderer.clear();renderer.render(rocks,camera);read(before);
      renderer.setClearColor(0xffffff);renderer.clear();renderer.render(rocks,camera);read(after);
      renderer.setClearColor(0);
      return {tier,views,covered:before.every((v,i)=>v===after[i]),error:gl.getError()};
    };
    window.trace=tier=>{
      const on=[],off=[];
      const positions=[];
      for(const path of [riftPaths.wide,riftPaths.narrow]){
        for(let i=0;i<8;i++){
          const eye=path[2].map((p,k)=>p+(path[3][k]-p)*i/8);
          positions.push([eye,path[3]]);
        }
      }
      function frame(index,enabled){
        const t=performance.now();
        draw(tier,...positions[index],enabled);
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        return performance.now()-t;
      }
      for(const i of [0,7,8,15])frame(i,true);
      const initial=resources();
      for(let i=0;i<positions.length;i++){
        // Alternate which condition is sampled first at each position.
        if(i%2)off.push(frame(i,false));
        on.push(frame(i,true));
        if(!(i%2))off.push(frame(i,false));
      }
      function stats(samples){
        const sorted=samples.slice().sort((a,b)=>a-b);
        return {median:(sorted[7]+sorted[8])/2,maximum:sorted.at(-1),samples};
      }
      return {tier,initial,final:resources(),on:stats(on),off:stats(off),error:gl.getError()};
    };
    window.release=()=>{
      world.dispose();sky.dispose();
      const memory=resources();renderer.dispose();return memory;
    };
    return gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
  });
  for(const tier of ['high','low']){
    for(const mode of ['distant','approach','entry','wide','narrow','amber','teal','home','wall']){
      const config={tier,mode};
      const data=await page.evaluate(o=>window.capture(o),config);
      report.shots.push({...config,...data});
      const name=tier+'-'+mode;
      await page.screenshot({path:join(folder,name+'.png')});
      assert.deepEqual(report.errors,[]);
      assert.equal(data.error,0,name);
      assert.equal(data.addedCalls,2,name);
      assert.ok(data.changed>(mode==='distant'?15000:250000),name+' fragment field');
      assert.ok(data.luma>24&&data.contrast>6&&data.detail>1,name+' surface texture');
      assert.ok(data.clipped<viewport.width*viewport.height*.001,name+' white clipping');
      if(['distant','approach','entry','home'].includes(mode)){
        const minimum=mode==='distant'?60:2000;
        assert.ok(data.amber>minimum&&data.teal>minimum,name+' both channels');
      }
      if(mode==='wide'||mode==='amber')assert.ok(data.amber>10000&&data.amber>8*data.teal,name);
      if(mode==='narrow'||mode==='teal')assert.ok(data.teal>10000&&data.teal>8*data.amber,name);
      if(mode==='wall')assert.ok(data.near<.02,name);
      if(tier==='low'){
        const high=report.shots.find(s=>s.mode===mode&&s.tier==='high');
        assert.ok(Math.abs(data.luma-high.luma)<4&&Math.abs(data.contrast-high.contrast)<4,name);
        assert.ok(data.addedTriangles<high.addedTriangles,name+' reduced dust');
      }
    }
    const depth=await page.evaluate(t=>window.depth(t),tier);
    report.depth.push(depth);
    assert.equal(depth.error,0);assert.ok(depth.covered,tier+' no near-plane leaks');
    assert.equal(depth.views.filter(v=>v.visible).length,8);
    for(const v of depth.views)assert.equal(v.visible,v.expected,tier+' '+v.from+' -> '+v.to);
    const frame=await page.evaluate(t=>window.trace(t),tier);
    report.moving.push(frame);
    assert.equal(frame.error,0);
    assert.deepEqual(frame.initial,frame.final);
    console.log(tier,'moving view median ms with / without debris',frame.on.median,frame.off.median,
      'resources',frame.final);
  }
  report.released=await page.evaluate(()=>window.release());
  assert.deepEqual(report.released,{geometries:0,textures:0,programs:0});
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS rift views, occlusion and GPU disposal',report.backend);
}finally{
  writeFileSync(join(folder,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
