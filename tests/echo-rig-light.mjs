// Fixed-camera comparison only. The HUD routes exercise the real S1 controls.
// The rover drives away from the bay so both views use the default chase rig.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {launchBrowser} from './launch.mjs';

const hardware=process.argv.includes('--hardware')||process.env.ASTRA_RENDERER==='hardware';
const folder='reports/browser/echo-rig-light'+(hardware?'-native':'');
const root=fileURLToPath(new URL('../',import.meta.url)),viewport={width:960,height:540};
mkdirSync(folder,{recursive:true});
const browser=await launchBrowser({hardware});
const report={browser:browser.version(),viewport,mode:'ground stage, supplied poses, no UI/storage',
  timing:'12 moving rover frames per site and tier, paired with and without S1, CPU + WebGL with one-pixel readback',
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
    const {flightConfig}=await import('/src/tuning.mjs');
    const {createFlightSession}=await import('/src/flight.mjs');
    const {createWorld}=await import('/src/world.mjs');
    const {createSky}=await import('/src/sky.mjs');
    const {createRig}=await import('/src/camera.mjs');
    const {createGroundStage}=await import('/src/ground.mjs');
    const {createRocket}=await import('/src/rocket.mjs');
    const {createRover,roverConfig}=await import('/src/rover.mjs');
    const {reliefHeight}=await import('/src/relief.mjs');
    const {echoBayNormal}=await import('/src/echo-bay.mjs');
    const {canyonHome}=await import('/src/rock.mjs');
    const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true,antialias:false});
    const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
    renderer.autoClear=false;renderer.info.autoReset=false;
    document.body.append(renderer.domElement);
    const world=createWorld(bodies),sky=createSky(),hole=bodies.find(b=>b.id==='hole');
    const rig=createRig(bodies),rocket=createRocket(),ship=new T.Scene();
    ship.add(rocket.root);
    const stage=createGroundStage(bodies,rocket,ship),{camera}=rig;
    const pixel=new Uint8Array(4);
    const resources=()=>({...renderer.info.memory,programs:renderer.info.programs.length});
    function vehicle(id,rollout){
      const body=bodies.find(b=>b.id===id),normal=id==='blue'?echoBayNormal:canyonHome;
      const up=new T.Vector3(...normal),point=new T.Vector3(...body.position);
      const sim=createFlightSession({...flightConfig,bodies,
        position:point.addScaledVector(up,body.radius+reliefHeight(id,normal)+.041).toArray(),
        velocity:up.multiplyScalar(-.19).toArray()});
      sim.advance(.18);
      const hz=flightConfig.stepHz,s={...sim.snapshot(),gear:1};
      const rover=createRover(bodies,()=>({getItem:()=>null}));
      if(!rover.deploy(s))throw Error('deploy failed for '+id+' landing '+s.landed);
      const car=rover.state;
      function step(cmd){
        rover.step(cmd);stage.step(car);s.time=++s.tick/hz;
      }
      for(let i=0;i<hz*roverConfig.transferSeconds;i++)step();
      if(!rollout)for(let i=0;i<hz;i++)step({drive:1,boost:true});
      return {s,car,step};
    }
    function scene({id,tier,mode}){
      stage.reset();rig.center();
      const {s,car,step}=vehicle(id,mode==='rollout');
      const motion=mode!=='reduced';
      const w=innerWidth,h=innerHeight;
      renderer.setSize(w,h);rig.resize(w,h);
      if(mode==='side'){rig.look(-.92,.14);rig.magnify(.58)}
      if(mode==='sample')for(let i=0;i<60;i++)step({scan:true,brake:true});
      function draw(pose){
        renderer.info.reset();
        rig.update(s,0,true);
        stage.update(s,rig,car,tier,motion,false,true,pose);
        rocket.update(s.time,s);
        world.update(s.time,s,tier,motion,camera);
        renderer.clear();sky.render(renderer,camera,s.time,hole,tier,s,motion);
        renderer.render(world.scene,camera);renderer.render(stage.scene,camera);
        return {...renderer.info.render};
      }
      return {draw,w,h,car,step,motion};
    }
    const instrument=(open,pulse=0,motion=true)=>({installed:true,active:open>0,open,pulse,motion});
    window.capture=config=>{
      const {mode}=config;
      const {w,h,car,draw,motion}=scene(config);
      const before=new Uint8Array(w*h*4),after=before.slice();
      function frame(pose,buffer){
        const stats=draw(pose);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,buffer);
        return stats;
      }
      const open=mode==='stowed'?0:mode==='swing'?.42:1;
      const testPulse=mode==='pulse';
      const control=frame(testPulse?instrument(open,0,motion):undefined,before);
      const initial=resources();
      const current=frame(instrument(open,testPulse?1:0,motion),after);
      const final=resources();
      let reducedDiff=0;
      if(!motion){
        const repeat=before.slice();
        frame(instrument(open,1,false),repeat);
        for(let i=0;i<after.length;i++)if(after[i]!==repeat[i])reducedDiff++;
      }
      let changed=0,cyan=0,left=0,right=0,min=w,max=-1;
      for(let i=0;i<after.length;i+=4){
        const r=after[i],g=after[i+1],b=after[i+2];
        if(Math.abs(r-before[i])+Math.abs(g-before[i+1])+Math.abs(b-before[i+2])<=18)continue;
        const x=i/4%w;
        changed++;
        if(x<w/2)left++;else right++;
        if(g>180&&b>178&&g-r>88)cyan++;
        min=Math.min(min,x);max=Math.max(max,x);
      }
      return {w,h,reducedDiff,initial,final,water:car.water,range:car.range,progress:car.progress,changed,left,right,cyan,
        width:Math.max(0,max-min+1),addedCalls:current.calls-control.calls,
        addedTriangles:current.triangles-control.triangles,error:gl.getError()};
    };
    window.trace=config=>{
      const {draw,step,car}=scene(config);
      const off=[],on=[],range=car.range;
      const time=pose=>{
        const started=performance.now();
        draw(pose);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        return performance.now()-started;
      };
      time();time(instrument(1));
      const initial=resources();
      for(let i=0;i<12;i++){
        step({drive:1});step({drive:1});
        const pose=instrument(1-Math.abs(6-i)/6);
        if(i%2===0)off.push(time());
        on.push(time(pose));
        if(i%2!==0)off.push(time());
      }
      function stats(samples){
        const sorted=samples.slice().sort((a,b)=>a-b);
        return {median:(sorted[5]+sorted[6])/2,peak:sorted.at(-1),samples};
      }
      return {initial,final:resources(),on:stats(on),off:stats(off),distance:car.range-range,error:gl.getError()};
    };
    window.release=()=>{
      stage.dispose();rocket.dispose();world.dispose();sky.dispose();
      const memory=resources();renderer.dispose();return memory;
    };
    return gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
  });
  for(const tier of ['high','low'])for(const id of ['blue','ochre']){
    for(const mode of ['stowed','swing','open','pulse','reduced','side','sample','rollout','small','landscape','portrait']){
      const config={tier,id,mode},name=[tier,id,mode].join('-');
      const size={small:[640,320],landscape:[844,390],portrait:[390,844]}[mode];
      if(size)await page.setViewportSize({width:size[0],height:size[1]});
      const data=await page.evaluate(o=>window.capture(o),config);
      report.shots.push({...config,...data});
      await page.screenshot({path:join(folder,name+'.png')});
      if(size)await page.setViewportSize(viewport);
      assert.deepEqual(report.errors,[]);
      assert.equal(data.error,0,name);
      assert.equal(data.water,id==='blue',name);
      assert.equal(data.addedCalls,mode==='pulse'?0:7,name);
      assert.equal(data.addedTriangles,mode==='pulse'?0:1440,name);
      assert.equal(data.final.textures,data.initial.textures,name);
      if(report.shots.length===1){
        assert.equal(data.final.geometries-data.initial.geometries,4,'four buffers at first installation');
      }else assert.deepEqual(data.final,data.initial,name+' no new resources');
      assert.ok(data.changed>200&&data.left>75&&data.right>75,name+' both arrays visible');
      if(mode==='rollout'){
        assert.ok(data.range<.1&&data.changed>400&&data.cyan>30,name+' initial off-axis view');
      }else{
        assert.ok(data.range>.2,name+' past bay camera transition');
        if(mode==='stowed'){
          assert.ok(data.changed>1800&&data.width>120&&data.width<160,name);
          assert.equal(data.cyan,0,name+' inactive lamps');
        }else if(mode==='pulse'){
          // Compare to constant listening light. Only the windows should change.
          assert.ok(data.width>210&&data.changed<400,name);
        }else{
          assert.ok(data.cyan>70&&data.changed>1000&&data.width>125,name+' live signal');
        }
        if(mode==='swing')assert.ok(data.width>160&&data.width<200,name);
        if(['open','sample','reduced'].includes(mode)){
          assert.ok(data.width>220&&data.changed>2800&&data.cyan>180,name);
        }
        if(mode==='sample')assert.ok(data.progress>0&&data.progress<1,name);
        if(mode==='reduced')assert.equal(data.reducedDiff,0,name+' no pulse in reduced motion');
      }
      if(tier==='low'){
        const reference=report.shots.find(s=>s.id===id&&s.mode===mode&&s.tier==='high');
        assert.ok(Math.abs(reference.width-data.width)<=2,name+' same span at both tiers');
        assert.ok(Math.abs(reference.cyan-data.cyan)<=8,name+' same signal at both tiers');
      }
    }
    const frame=await page.evaluate(o=>window.trace(o),{tier,id});
    report.moving.push({tier,id,...frame});
    assert.equal(frame.error,0);assert.ok(frame.distance>.02);
    assert.deepEqual(frame.initial,frame.final);
    console.log(tier,id,'moving median with / without S1',frame.on.median,frame.off.median,frame.final);
  }
  report.released=await page.evaluate(()=>window.release());
  assert.deepEqual(report.released,{geometries:0,textures:0,programs:0});
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log('PASS echo rig optics',report.backend);
}finally{
  writeFileSync(join(folder,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
