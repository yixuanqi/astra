// Dedicated W9 rendering fixture. Cameras are placed on purpose, the landing,
// rover, lights, material, contact burst and tyre marks all use game code.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {launchBrowser} from './launch.mjs';

export async function runLightTest({target,verifyShot,verifyTier}){
const hardware=process.argv.includes('--hardware')||process.env.ASTRA_RENDERER==='hardware';
const folder='reports/browser/'+target+'-light'+(hardware?'-native':'');
const root=fileURLToPath(new URL('../',import.meta.url)),viewport={width:768,height:432};
mkdirSync(folder,{recursive:true});
const browser=await launchBrowser({hardware});
const report={browser:browser.version(),viewport,mode:'fixed camera, production source modules, no save or UI',
  timing:'12 moving rover frames per site and tier, CPU + WebGL with one-pixel readback, no adaptive scaling',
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
  report.backend=await page.evaluate(async id=>{
    const T=await import('three');
    const {flightGalaxy:bodies}=await import('/src/catalog.mjs');
    const {flightConfig}=await import('/src/tuning.mjs');
    const {createFlightSession}=await import('/src/flight.mjs');
    const {createWorld}=await import('/src/world.mjs');
    const {createSky}=await import('/src/sky.mjs');
    const {createRig}=await import('/src/camera.mjs');
    const {createTerrain}=await import('/src/terrain.mjs');
    const {createGroundStage}=await import('/src/ground.mjs');
    const {createRocket}=await import('/src/rocket.mjs');
    const {createRover,roverConfig}=await import('/src/rover.mjs');
    const {reliefHeight,satelliteTerrainSites}=await import('/src/relief.mjs');
    const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true,antialias:true});
    const w=innerWidth,h=innerHeight,gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
    renderer.setSize(w,h);renderer.autoClear=false;renderer.info.autoReset=false;
    document.body.append(renderer.domElement);
    const world=createWorld(bodies),sky=createSky(),terrain=createTerrain(bodies),rocks=new T.Scene();
    rocks.add(terrain.root);
    const rig=createRig(bodies),rocket=createRocket(),ship=new T.Scene();
    rig.resize(w,h);ship.add(rocket.root);
    const stage=createGroundStage(bodies,rocket,ship);
    const v=n=>new T.Vector3(...n),body=id=>bodies.find(b=>b.id===id),worldBody=body(id);
    const center=v(worldBody.position),sun=v(body(worldBody.lightFrom).position).sub(center).normalize();
    const camera=new T.PerspectiveCamera(56,w/h,.0018,8000);
    const encounter=world.scene.getObjectByName('encounter');
    const tracks=stage.scene.children.find(o=>o.geometry?.attributes.deposit);
    const before=new Uint8Array(w*h*4),after=before.slice(),pixel=new Uint8Array(4);
    const read=dest=>gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,dest);
    const resources=()=>({...renderer.info.memory,programs:renderer.info.programs.length});
    function draw(s,tier,eye,scene){
      renderer.info.reset();world.update(s.time,s,tier,false,eye);
      renderer.clear();sky.render(renderer,eye,s.time,body('hole'),tier,s,false);
      renderer.render(world.scene,eye);
      if(scene)renderer.render(scene,eye);
    }
    function metrics(compare){
      let changed=0,change=0,clipped=0,count=0,luma=0,sq=0,red=0,blue=0;
      for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
        const r=after[i],g=after[i+1],b=after[i+2];
        if(compare&&Math.abs(r-before[i])+Math.abs(g-before[i+1])+Math.abs(b-before[i+2])>16){
          changed++;change+=g-before[i+1];
        }
        if(Math.abs(x-w/2)<w*.12&&Math.abs(y-h/2)<h*.17){
          const l=.25*r+.65*g+.10*b;
          luma+=l;sq+=l*l;red+=r;blue+=b;count++;
          if(Math.min(r,g,b)>=253)clipped++;
        }
      }
      luma/=count;
      return {changed,deltaGreen:change/Math.max(changed,1),luma,contrast:Math.sqrt(sq/count-luma*luma),
        warmth:(red-blue)/count,clipped:clipped/count,calls:renderer.info.render.calls,
        triangles:renderer.info.render.triangles,resources:resources(),error:gl.getError()};
    }
    const hz=flightConfig.stepHz;
    function touchdown(up,at){
      const sim=createFlightSession({...flightConfig,bodies,
        position:at.clone().addScaledVector(up,.041).toArray(),velocity:up.clone().multiplyScalar(-.19).toArray()});
      sim.advance(.18);
      const s=sim.snapshot();
      return {...s,time:s.tick/hz,gear:1};
    }
    function drive(s,tier){
      stage.reset();rig.center();
      const rover=createRover(bodies,()=>({getItem:()=>null}));
      if(!rover.deploy(s))throw Error('failed landing');
      const car=rover.state;
      const step=cmd=>{rover.step(cmd);stage.step(car);s.tick++;s.time=s.tick/hz};
      for(let i=0;i<hz*roverConfig.transferSeconds;i++)step();
      for(let i=0;i<hz;i++)step({drive:1,boost:true});
      function position(){
        rig.update(s,1/60,true);stage.update(s,rig,car,tier,false,false,true);rocket.update(s.time,s);
      }
      position();
      return {car,position,step};
    }
    window.capture=({tier,mode,kind})=>{
      const site=satelliteTerrainSites.find(a=>a.id===id&&a.kind===kind);
      const up=v(site.normal),at=up.clone().multiplyScalar(worldBody.radius+reliefHeight(id,site.normal)).add(center);
      const tangent=sun.clone().projectOnPlane(up).normalize();
      const north=new T.Vector3(0,1,0).projectOnPlane(up).normalize();
      let s={time:0,position:at.toArray(),velocity:[0,0,0]},scene,control,restore,info={};
      camera.up.copy(up);
      if(mode==='touch'){
        s=touchdown(up,at);camera.position.fromArray(s.position);
        camera.lookAt(camera.position.clone().add(tangent).addScaledVector(up,-.28));
        control=encounter;info.contact=s.contact?.kind;
      }else if(mode==='tracks'){
        s=touchdown(up,at);
        const {car}=drive(s,tier);
        const base=v(car.normal).multiplyScalar(worldBody.radius+car.elevation).add(center);
        const target=base.addScaledVector(v(car.forward),-.047);
        camera.position.copy(target).addScaledVector(up,.132).addScaledVector(v(car.right),.085);
        camera.lookAt(target);scene=stage.scene;control=tracks;
        info.count=tracks.count;info.zone=car.zone;
      }else if(mode==='orbit'||mode==='crescent'){
        const ray=mode==='orbit'?up:sun.clone().multiplyScalar(-.78).addScaledVector(tangent,.92).normalize();
        camera.position.copy(center).addScaledVector(ray,11.5);
        camera.up.copy(north);camera.lookAt(center);
      }else if(mode==='left'||mode==='right'||mode==='cross'){
        // Two azimuths and a side view of the same ridge. Render the same
        // camera again with the index set to air on the prismatic mesh.
        // This control isolates refraction from shadows and ordinary glints.
        const east=new T.Vector3().crossVectors(up,north);
        const target=at.clone().addScaledVector(east,.71).addScaledVector(up,kind===3?.13:.17);
        camera.position.copy(at).addScaledVector(up,kind===3?.24:.16)
          .addScaledVector(north,mode==='left'?-.29:mode==='right'?.29:.02);
        camera.lookAt(target);
        terrain.update(worldBody,site.normal,site.normal,0,tier,.04,false);
        scene=rocks;
        const prism=terrain.root.children.find(o=>o.geometry.name==='prismatic').geometry;
        const {iSlope}=prism.attributes,original=iSlope.array.slice();
        info.formations=prism.instanceCount;
        for(let i=0;i<prism.instanceCount;i++)iSlope.setW(i,1);
        iSlope.needsUpdate=true;
        restore=()=>{iSlope.array.set(original);iSlope.needsUpdate=true};
      }else{
        // Observe at the specular angle, then reverse the view azimuth
        // while keeping the surface point, incidence and altitude fixed.
        const view=mode==='glint'?sun.clone().negate().reflect(up):sun;
        if(mode==='profile'){
          camera.position.copy(at).addScaledVector(up,.51).addScaledVector(north,-.98);
        }else camera.position.copy(at).addScaledVector(view,.63);
        camera.lookAt(at);terrain.update(worldBody,site.normal,site.normal,0,tier,.04,false);scene=rocks;
      }
      if(restore){draw(s,tier,camera,scene);read(before);restore()}
      if(control){
        control.visible=false;draw(s,tier,camera,scene);read(before);
        control.visible=true;
      }
      draw(s,tier,camera,scene);read(after);
      if(mode==='touch')info.seeds=encounter.geometry.drawRange.count;
      return {...info,...metrics(!!control||!!restore)};
    };
    window.runFrames=({tier,kind})=>{
      const site=satelliteTerrainSites.find(a=>a.id===id&&a.kind===kind);
      const up=v(site.normal),at=up.clone().multiplyScalar(worldBody.radius+reliefHeight(id,site.normal)).add(center);
      const s=touchdown(up,at),{car,step,position}=drive(s,tier),times=[];
      function frame(){
        step({drive:1});step({drive:1});position();draw(s,tier,rig.camera,stage.scene);
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      }
      for(let i=0;i<4;i++)frame();
      const initial=resources(),range=car.range;
      for(let i=0;i<12;i++){
        const t=performance.now();frame();times.push(performance.now()-t);
      }
      times.sort((a,b)=>a-b);
      return {initial,final:resources(),distance:car.range-range,zone:car.zone,error:gl.getError(),
        median:(times[5]+times[6])/2,peak:times.at(-1),mean:times.reduce((a,b)=>a+b)/times.length};
    };
    window.release=()=>{
      stage.dispose();terrain.dispose();rocket.dispose();world.dispose();sky.dispose();
      const memory=resources();renderer.dispose();return memory;
    };
    return gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
  },target);
  for(const tier of ['low','high']){
    for(const kind of [2,3,4]){
      const modes=target==='diamond'?['left','right','cross','touch','tracks']:['glint','reverse','profile','touch','tracks'];
      if(kind===2)modes.unshift('orbit','crescent');
      for(const mode of modes){
        const config={tier,kind,mode};
        const data=await page.evaluate(o=>window.capture(o),config);
        report.shots.push({...config,...data});
        const name=[tier,kind,mode].join('-');
        await page.screenshot({path:join(folder,name+'.png')});
        assert.deepEqual(report.errors,[]);
        assert.equal(data.error,0,name);
        assert.ok(data.triangles>1000,name);
        if(mode==='touch'){
          assert.equal(data.contact,'land');assert.equal(data.seeds,tier==='high'?768:384);
          assert.ok(data.changed>100,name);
        }else if(mode==='tracks'){
          assert.equal(data.zone,kind);assert.ok(data.count>8&&data.changed>80,name);
        }else{
          assert.ok(data.luma>24&&data.clipped<.001&&data.contrast>1,name);
        }
        verifyShot(config,data,name);
      }
      const frame=await page.evaluate(o=>window.runFrames(o),{tier,kind});
      report.moving.push({tier,kind,...frame});
      assert.equal(frame.error,0);assert.equal(frame.zone,kind);assert.ok(frame.distance>.02);
      assert.deepEqual(frame.initial,frame.final);
      console.log(tier,kind,'moving rover median ms',frame.median,'resources',frame.final);
    }
    const shot=(kind,mode)=>report.shots.find(s=>s.tier===tier&&s.kind===kind&&s.mode===mode);
    verifyTier(tier,shot);
    if(tier==='high'){
      for(const low of report.shots.filter(s=>s.tier==='low'&&s.mode!=='touch')){
        const high=shot(low.kind,low.mode);
        assert.ok(Math.abs(high.luma-low.luma)<8,low.mode+' site '+low.kind+' survives quality change');
        if(low.mode==='tracks')assert.equal(low.count,high.count,'same tyre marks at both tiers');
      }
    }
  }
  report.released=await page.evaluate(()=>window.release());
  assert.deepEqual(report.released,{geometries:0,textures:0,programs:0});
  assert.deepEqual(report.errors,[]);
  report.passed=true;
}finally{
  writeFileSync(join(folder,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
}
