// Reuse production shaders and buffers. Compare identical viewpoints with
// only the tessellated surface disabled to catch a hidden or depth-culled mesh.
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';

const folder='reports/browser/relief';
mkdirSync(folder,{recursive:true});
const {server,url}=await startServer();
const report={shots:[],errors:[],passed:false};
let browser;
try {
  browser=await launchBrowser({hardware:process.argv.includes('--hardware')});
  const page=await browser.newPage({viewport:{width:960,height:540}});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text());});
  await page.route(url+'preview',route=>route.fulfill({contentType:'text/html',
    body:'<style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/vendor/three.module.min.js"}}</script>'}));
  await page.goto(url+'preview');
  report.backend=await page.evaluate(async()=>{
    const T=await import('three');
    const {bodies}=await import('/src/catalog.mjs');
    const {createWorld}=await import('/src/world.mjs');
    const {createSky}=await import('/src/sky.mjs');
    const {reliefHeight,terrainSites,lagoonCenter}=await import('/src/relief.mjs');
    const world=createWorld(bodies),sky=createSky(),w=innerWidth,h=innerHeight;
    const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true,antialias:true});
    renderer.autoClear=false;
    renderer.setSize(w,h);
    document.body.append(renderer.domElement);
    const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
    const camera=new T.PerspectiveCamera(54,w/h,.0018,8000);
    const pixels=new Uint8Array(w*h*4),base=pixels.slice();
    window.capture=({id,tier,alt,kind})=>{
      const body=bodies.find(b=>b.id===id);
      const rock=world.scene.getObjectByName(id+'-relief');
      const normal=new T.Vector3(.86,.51,-.34).normalize();
      const up=new T.Vector3(0,1,0).projectOnPlane(normal).normalize();
      const center=new T.Vector3().fromArray(body.position);
      // Find an illuminated massif. Approach from the same tangent at all
      // altitudes; the rover view is covered in frontier/rover separately.
      let best=0;
      for(let i=0;i<4800;i++){
        const y=2*(i+.5)/4800-1,r=Math.sqrt(1-y*y);
        const n=[r*Math.cos(2.4*i),y,r*Math.sin(2.4*i)];
        const height=reliefHeight(id,n);
        if(height>best && .86*n[0]+.51*y-.34*n[2]>.4){
          best=height;normal.fromArray(n);
        }
      }
      const landmark=kind&&terrainSites.find(site=>site.id===id&&site.kind===kind);
      if(landmark){
        const focus=id==='blue'&&kind===3?lagoonCenter:landmark.normal;
        normal.fromArray(focus);
        best=reliefHeight(id,focus);
      }
      up.set(0,1,0).projectOnPlane(normal).normalize();
      const at=normal.clone().multiplyScalar(body.radius+best).add(center);
      const eye=normal.clone().multiplyScalar(body.radius+alt+best).add(center);
      if(landmark)eye.addScaledVector(up,-alt*.73);
      else if(alt<2)eye.addScaledVector(up,-1.6);
      camera.near=.006+.194*T.MathUtils.smoothstep(alt,1,12);
      camera.updateProjectionMatrix();
      camera.position.copy(eye);
      camera.up.copy(alt<2&&!landmark?normal:up);
      camera.lookAt(at);
      camera.updateMatrixWorld();
      const state={position:eye.toArray(),velocity:[0,0,0]};
      world.update(0,state,tier,false,camera);
      const draw=buf=>{
        renderer.clear();
        sky.render(renderer,camera,0,bodies.find(b=>b.id==='hole'),tier,state,false);
        renderer.render(world.scene,camera);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,buf);
      };
      const active=rock.visible;
      rock.visible=false;draw(base);rock.visible=active;draw(pixels);
      let changed=0;
      for(let i=0;i<base.length;i+=4)if(Math.abs(base[i]-pixels[i])+Math.abs(base[i+1]-pixels[i+1])+
        Math.abs(base[i+2]-pixels[i+2])>15)changed++;
      const attr=rock.geometry.attributes.region;
      let count=0;
      if(landmark)for(const i of new Set(rock.geometry.index.array.subarray(0,rock.geometry.drawRange.count))){
        if(attr.array[i*attr.data.stride+attr.offset+kind-1]>.5)count++;
      }
      return {active,best,changed,count,triangles:rock.geometry.drawRange.count/3,error:gl.getError()};
    };
    window.release=()=>{world.dispose();sky.dispose();const memory={...renderer.info.memory};renderer.dispose();return memory;};
    return gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
  });
  for(const id of ['ochre','drift','blue'])for(const [tier,alt] of [['high',12],['high',.47],['low',.47]]){
    const data=await page.evaluate(opts=>window.capture(opts),{id,tier,alt});
    report.shots.push({id,tier,alt,...data});
    console.log(id,tier,alt,data);
    await page.screenshot({path:folder+'/'+id+'-'+tier+'-'+alt+'.png'});
    assert.deepEqual(report.errors,[]);
    assert.equal(data.error,0);
    assert.ok(data.active && data.best>.05 && data.changed>3000);
  }
  for(const id of ['blue','drift','ochre'])for(const kind of [2,3,4]){
    const alt=kind===2?1.35:id==='blue'&&kind===3?3.08:id==='ochre'&&kind===4?3.4:2.02;
    const config={id,kind,tier:'high',alt};
    const data=await page.evaluate(opts=>window.capture(opts),config);
    report.shots.push({...config,...data});
    console.log('landmark',id,kind,data.count,'vertices',data.changed,'pixels');
    await page.screenshot({path:folder+'/'+id+'-site-'+kind+'.png'});
    assert.deepEqual(report.errors,[]);
    assert.equal(data.error,0);
    assert.ok(data.active && data.changed>3000 && data.count>20);
  }
  report.memory=await page.evaluate(()=>window.release());
  assert.equal(report.memory.geometries,0);
  assert.equal(report.memory.textures,0);
  report.passed=true;
} finally {
  writeFileSync(folder+'/report.json',JSON.stringify(report,null,2));
  await browser?.close();
  server.close();
}
