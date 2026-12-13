// External pilot. Only DOM, keys and pointer events interact with the running game.
// The HUD supplies attitude for pointing a real mouse. No state is written to the page.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {release} from 'node:os';
import {Vector3,Quaternion} from 'three';
import {bodies} from '../src/catalog.mjs';
import {startServer} from '../tools/serve.mjs';
import {launchBrowser} from './launch.mjs';
import {mountLegacyCatalog} from './fixtures.mjs';
import {markStar} from './itineraries.mjs';

export const body=id=>bodies.find(b=>b.id===id);
export const center=id=>new Vector3(...body(id).position);
export const pos=s=>new Vector3(+s.x,+s.y,+s.z);
export const gap=(s,id)=>center(id).distanceTo(pos(s))-body(id).radius;
export const speed=s=>Math.hypot(+s.vx,+s.vy,+s.vz);
export const nose=s=>new Vector3(+s.fx,+s.fy,+s.fz);

export async function replay(name,routes) {
  const hardware=process.argv.includes('--hardware');
  if(process.env.ASTRA_ROUTE)assert.ok(Object.hasOwn(routes,process.env.ASTRA_ROUTE),'Unknown route');
  const {server,url}=await startServer();
  const browser=await launchBrowser({hardware});
  try {
    for(const [label,test] of Object.entries(routes)) {
      if(process.env.ASTRA_ROUTE && label!==process.env.ASTRA_ROUTE) continue;
      const out='reports/browser/'+name+(hardware?'-native':'')+'/'+label;
      mkdirSync(out,{recursive:true});
      const report={runId:Date.now(),browser:browser.version(),os:process.platform+' '+release(),
        clock:'100 ms display steps, 120 Hz physics',errors:[],scenes:{},controls:[],passed:false};
      const log=(...args)=>report.controls.push(args);
      const w=hardware?960:640,h=hardware?540:360;
      const page=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:1});
      const offline=report.offline=label.includes('offline');
      if(offline) await page.context().setOffline(true);
      if(label==='A-spawn') await mountLegacyCatalog(page);
      page.setDefaultTimeout(60000);
      page.on('pageerror',e=>report.errors.push(e.stack));
      page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|shader error/i.test(m.text()))report.errors.push(m.text());});
      page.on('requestfailed',r=>report.errors.push(r.url()));
      const state=()=>page.locator('#hud').evaluate(el=>({...el.dataset}));
      const key=async k=>{log('press',k);await page.keyboard.press(k);};
      const down=async k=>{log('down',k);await page.keyboard.down(k);};
      const up=async k=>{log('up',k);await page.keyboard.up(k);};
      async function step(n=1,held) {
        if(held) await down(held);
        const last=report.controls.at(-1);
        if(last?.[0]==='frames')last[1]+=n;else log('frames',n);
        for(let i=0;i<n;i++)await page.clock.fastForward(100);
        if(held)await up(held);
      }
      async function until(check,limit,stride=1) {
        for(let i=0;i<=limit;i+=stride){
          const s=await state();
          if(check(s))return s;
          if(i+stride<=limit)await step(stride);
        }
        throw Error('Exceeded '+limit+' frames waiting for '+check+' '+JSON.stringify(await state()));
      }
      async function hit(selector) {
        const el=page.locator(selector);
        await el.scrollIntoViewIfNeeded();
        const p=await el.boundingBox();
        assert.ok(p,selector+' hidden');
        const x=p.x+p.width/2,y=p.y+p.height/2;
        assert.ok(await el.evaluate((e,[x,y])=>e.contains(document.elementFromPoint(x,y)),[x,y]),selector+' occluded');
        log('mouse',selector,x,y);
        await page.mouse.click(x,y);
      }
      async function shot(id) {
        const s=report.scenes[id]=await state();
        console.log(label,id,s.tick,s.pin,s.plan,s.contact,s.recoveries,pos(s).toArray().map(Math.round),speed(s).toFixed(2));
        await page.screenshot({path:out+'/'+id+'.png',timeout:90000});
        assert.deepEqual(report.errors,[]);
        return s;
      }
      async function point(id,n=36) {
        if((await state()).pin!==id){
          await key('m');await markStar(page,id,hit);
        }
        await key('b');await step(n);
        assert.equal((await state()).pin,id);
      }
      async function plan(id,kind,low=false) {
        await key('o');await hit('#destinations [data-id="'+id+'"]');
        if(low){await page.locator('#height').focus();await key('Home');}
        await hit('#'+kind+'Start');await step();
        assert.equal((await state()).destination,id);
      }
      // The same drag mapping as a player, with the fine correction made by clicking a pixel.
      async function face(target) {
        for(let i=0;i<5;i++) {
          const s=await state(),q=new Quaternion().fromArray(s.attitude.split(',').map(Number));
          const ray=target.clone().sub(pos(s)).normalize().applyQuaternion(q.invert());
          if(ray.z<-.99999998) return;
          const x=w/2,y=h/2,sens=Math.min(.008,4.2/h),scale=y/Math.tan(+s.fov*Math.PI/360);
          const dx=-ray.x*scale/ray.z,dy=ray.y*scale/ray.z;
          const clean=await page.locator('#hud').isHidden();
          if(!clean && ray.z<0 && Math.abs(dx)<w*.26 && Math.abs(dy)<h*.21) {
            log('click-ray',x+dx,y+dy);
            await page.mouse.click(x+dx,y+dy);
            await step(17);
            return;
          }
          const endX=x+Math.atan2(ray.x,-ray.z)/sens;
          const endY=y-Math.asin(ray.y)/sens;
          log('drag',x,y,endX,endY);
          await page.mouse.move(x,y);await page.mouse.down();
          // H hides click targets. Start a real drag, including for small corrections.
          if(clean)await page.mouse.move(x+10,y);
          await page.mouse.move(endX,endY);await page.mouse.up();
          await step(37);
        }
        throw Error('Could not align with '+target.toArray());
      }
      async function stop() {
        await down('x');await step(2);await until(s=>speed(s)<.005,35,2);await up('x');
      }
      // Cruise to the neighbourhood, then close the last few units in short burns.
      async function visit(target,tolerance=1) {
        for(let leg=0;leg<6;leg++){
          if(pos(await state()).distanceTo(target)<tolerance)return;
          // Cancel residual motion, including drift caused by either star while turning.
          await down('x');await face(target);await up('x');
          const s=await state(),d=target.clone().sub(pos(s)),m=d.length();
          assert.ok(nose(s).dot(d.normalize())>.998,'pointing error '+m);
          if(m<tolerance)return;
          const boost=m>15;
          await down(boost?'Shift':'w');
          if(m>110) await step(Math.floor((m-90)/3.2));
          await until(t=>{
            assert.equal(t.recoveries,s.recoveries,'unplanned rescue');
            const remaining=target.clone().sub(pos(t)).dot(d);
            const v=speed(t);
            return remaining<=v*v/26+.06*v+.08;
          },70);
          await up(boost?'Shift':'w');
          await stop();
        }
        assert.ok(pos(await state()).distanceTo(target)<tolerance,'missed '+target.toArray());
      }
      try {
        await page.clock.install({time:new Date('2026-01-01T10:00:00Z')});
        await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'));
        const suffix='?start=flight&quality='+(hardware?'high':'low')+'&metrics=1';
        await page.goto(offline?new URL('../offline/ASTRA.html'+suffix,import.meta.url).href:url+'astra/'+suffix);
        await step(2);
        report.device=await page.locator('#space').evaluate(c=>{
          const gl=c.getContext('webgl2');
          return {gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
            width:c.width,height:c.height,dpr:devicePixelRatio};
        });
        await test({page,state,key,down,up,step,until,hit,shot,point,plan,face,stop,visit,report});
        assert.deepEqual(report.errors,[]);
        report.passed=true;
      } catch(e) {
        report.failure=e.stack;
        await shot('failure').catch(()=>{});
        throw e;
      } finally {
        writeFileSync(out+'/report.json',JSON.stringify(report,null,2));
        await page.close();
      }
    }
  } finally {await browser.close();server.close();}
}
