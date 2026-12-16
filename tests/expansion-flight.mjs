import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import * as T from 'three';
import {capability,flightGalaxy,flightSystems,surveySerial,systemAt} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createOrbitComputer,createTracking} from '../src/orbit.mjs';
import {readTransit,transitPlan} from '../src/transit.mjs';
import {createReentry} from '../src/reentry.mjs';
import {createRover,roverConfig} from '../src/rover.mjs';
import {createRocket} from '../src/rocket.mjs';
import {createGroundStage} from '../src/ground.mjs';
import {createRig} from '../src/camera.mjs';
import {contactCeiling,contactRadius,elevationAt} from '../src/recovery.mjs';
import {createResearch} from '../src/research.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {outpostAnchor} from '../src/outpost-model.mjs';
import {allFieldSites,fieldSite,fieldSection,siteRadius} from '../src/field-research.mjs';
import {groundDistance} from '../src/field-guide.mjs';

// Keep the original camera, impact and landing tolerances for each new world.
export function verifyLandings({id,host,parent,serial,offset}){
  const body=flightGalaxy.find(b=>b.id===id),port=systemAt(body.position);
  const sites=allFieldSites.filter(s=>s.id===id);
  const vec=p=>new T.Vector3(...p),center=vec(body.position);
  const flight=options=>createFlightSession({...flightConfig,bodies:flightGalaxy,
    position:port.position,velocity:[0,0,0],...options});
  const dt=1/40;
  function fly(sim,command={},time=dt){
    sim.advance(time,()=>command);
    return sim.snapshot();
  }
  function pause(sim){
    const before=sim.snapshot();
    sim.setPaused(true);
    sim.advance(1,()=>assert.fail('paused physics advanced'));
    assert.deepEqual(sim.snapshot(),before);
    sim.setPaused(false);
  }

  test('W1 / '+id+' · the new site has a unique serial, clear approaches and illuminated landing targets',t=>{
    assert.deepEqual([port.id,body.parent,body.lightFrom,surveySerial(id)],[host,parent,host,serial]);
    assert.deepEqual(flightGalaxy.filter(b=>surveySerial(b.id)===serial),[body]);
    assert.deepEqual(capability(body),{orbit:true,surface:'rock',hazard:null});
    assert.deepEqual(center.clone().sub(vec(port.position)).toArray(),offset);
    assert.equal(sites.length,3);
    const light=vec(flightGalaxy.find(b=>b.id===body.lightFrom).position).sub(center).normalize();
    for(const site of sites)assert.ok(light.dot(vec(site.normal))>.7);
    const gap=Math.min(...flightGalaxy.filter(b=>b!==body).map(b=>
      center.distanceTo(vec(b.position))-body.radius-12.1-contactCeiling(b)-13));
    const primary=flightGalaxy.find(b=>b.id===parent);
    const outerRadius=primary.radius*(primary.rings?.[1]??1);
    const ringGap=center.distanceTo(vec(primary.position))-body.radius-12.1-outerRadius-13;
    assert.ok(ringGap>0);
    let margin=Infinity;
    for(const a of flightSystems)for(const b of flightSystems)if(a!==b){
      const path=new T.Line3(vec(a.position),vec(b.position));
      const closest=path.closestPointToPoint(center,true,new T.Vector3());
      margin=Math.min(margin,closest.distanceTo(center)-contactCeiling(body)-6);
    }
    assert.ok(gap>0&&margin>0);
    t.diagnostic(JSON.stringify({gap,ringGap,margin}));
  });

  async function drive(s,site){
    const data=new Map(),storage=()=>({getItem:key=>data.get(key)??null,setItem:(k,v)=>data.set(k,v)});
    const research=createResearch(createDiscovery(flightGalaxy,storage),storage);
    const rover=createRover(flightGalaxy,storage,research);
    assert.ok(rover.deploy(s));
    for(let i=0;i<roverConfig.transferSeconds*flightConfig.stepHz;i++)rover.step();
    assert.equal(fieldSite(id,rover.state.normal),site);
    const line=fieldSection(rover.state);
    assert.equal(line.site,site);
    const point=center.clone().addScaledVector(vec(rover.state.normal),body.radius);
    assert.ok(Math.abs(line.section.profile[60]-elevationAt(body,point.toArray()))<1e-7);
    const posts=research.outposts;
    posts.connect(s,()=>rover.state,outpostAnchor);
    assert.equal(posts.buildSite.key,site.key);
    assert.equal(posts.buildSite.resource,site.resource);
    for(let i=0;i<roverConfig.scanSeconds*flightConfig.stepHz;i++)rover.step({scan:true});
    assert.ok(research.field(site.key).sample);
    assert.ok(!research.field(site.key).paired);
    research.surveyField(rover.state,s.tick+rover.state.tick);
    assert.ok(research.field(site.key).paired);
    assert.equal(research.balance,0);
    const deployment=await posts.build();
    assert.ok(deployment.ok,deployment.message);
    const [station]=posts.stations;
    assert.equal(station.key,site.key);
    assert.equal(fieldSite(id,station.anchor),site);
    for(let i=0;i<450&&fieldSite(id,rover.state.normal);i++)rover.step({drive:1});
    const edge=groundDistance(id,rover.state.normal,site.normal);
    assert.equal(posts.buildSite,null);
    assert.ok(edge>=siteRadius&&edge<siteRadius+.003);
    assert.ok(rover.recall());
    for(let i=0;i<3600&&rover.state;i++)rover.step();
    assert.equal(rover.state,null);
    assert.equal(posts.buildSite.key,site.key);
    return edge;
  }

  function returnHome(sim){
    const launch={id,kind:'launch',height:4,direction:1};
    const above=fly(sim,{mode:'explore',maneuver:launch},6);
    assert.ok(createOrbitComputer(flightGalaxy).read(above,launch).stable);
    const home=flightSystems[0],plan=transitPlan(above,home);
    const info=readTransit(flightGalaxy,above,plan);
    assert.equal(info.blocked,'');
    const finish=fly(sim,{mode:'explore',maneuver:plan},info.eta+3);
    assert.ok(readTransit(flightGalaxy,finish,plan).arrived);
    assert.equal(systemAt(finish.position).id,home.id);
    assert.equal(finish.recoveries,0);
    return info.eta;
  }

  // 25 ms per frame, matching landing-continuity.mjs. Record both cameras
  // and the projected nozzle at the transition to the shared world scene.
  for(const site of sites)test('W7 / '+id+' · guided landing, rover boundary, launch and return from '+site.name,async t=>{
    const sim=flight(),track=createTracking(flightGalaxy);
    const cmd={mode:'guided',burn:true,scan:true,
      maneuver:{kind:'land',id,site:site.normal,height:4,direction:1}};
    const rig=createRig(flightGalaxy),rocket=createRocket(),ship=new T.Scene();
    ship.add(rocket.root);
    rig.resize(1366,768);
    rig.center();
    const stage=createGroundStage(flightGalaxy,rocket,ship);
    const nozzle=rocket.root.getObjectByName('nozzle-anchor');
    const frames=[];
    let prior,landingTick,handoffTick,nozzleStep,landed;
    try{
      for(let i=0;i<800;i++){
        sim.advance(dt,(_,s)=>track(s,cmd));
        const s=sim.snapshot(),pos=vec(s.position);
        assert.equal(s.recoveries,0);
        const gap=pos.distanceTo(center)-body.radius-elevationAt(body,s.position);
        if(gap>=2.25)continue;
        s.gear=T.MathUtils.clamp((1.6-gap)/1.35,0,1);
        s.time=s.tick/flightConfig.stepHz;
        rig.update(s,dt,true,false);
        stage.update(s,rig,null,'low',true,false,true);
        if(!stage.shared)rocket.root.position.y=.034*(1-s.gear)*Math.sin(s.time*1.9);
        rocket.update(s.time,s);
        const view=stage.shared?rig.camera:rig.chase;
        view.updateMatrixWorld();
        const anchor=nozzle.getWorldPosition(new T.Vector3()).project(view);
        const {position:eye,quaternion:q,fov}=rig.camera;
        const offset=eye.clone().sub(pos);
        const row={tick:s.tick,gap,position:s.position,eye:eye.toArray(),view:q.toArray(),fov,
          weight:s.groundWeight,shared:stage.shared,anchor:anchor.toArray(),landed:s.landed,
          offsetStep:0,turn:0,fovStep:0};
        frames.push(row);
        if(prior){
          assert.equal(row.tick-prior.tick,3);
          row.offsetStep=offset.distanceTo(vec(prior.eye).sub(vec(prior.position)));
          row.turn=q.angleTo(new T.Quaternion(...prior.view));
          row.fovStep=Math.abs(row.fov-prior.fov);
          assert.ok(row.weight>=prior.weight-1e-6&&row.weight<=1);
          assert.ok(row.offsetStep<dt&&row.turn<2*dt&&row.fovStep<1,JSON.stringify(row));
          if(prior.shared)assert.ok(row.shared);
          if(!prior.shared&&row.shared){
            handoffTick=row.tick;
            nozzleStep=Math.hypot(anchor.x-prior.anchor[0],anchor.y-prior.anchor[1]);
            assert.ok(nozzleStep<.003);
          }
        }
        prior=row;
        if(!landingTick&&s.landed){
          assert.ok(row.offsetStep<.005&&row.turn<Math.PI/180&&row.fovStep<.2);
          assert.equal(s.contact.kind,'land');
          assert.equal(s.contact.bodyId,id);
          landingTick=row.tick;
          cmd.burn=false;
        }
        if(landingTick){
          assert.equal(s.landed,id);
          assert.equal(s.groundWeight,1);
          assert.equal(Math.hypot(...s.velocity),0);
          if(row.tick===landingTick+18*3){landed=s;break}
        }
      }
    }finally{
      stage.dispose();rocket.dispose();
      if(process.env['ASTRA_'+id.toUpperCase()+'_TRACE']==='1')writeFileSync('reports/'+id+'-landing-'+site.kind+'.json',JSON.stringify(frames));
    }
    assert.ok(landed&&handoffTick<landingTick);
    const delta=vec(landed.position).sub(center),radius=delta.length(),normal=delta.normalize().toArray();
    assert.ok(Math.abs(contactRadius(body,normal)-radius)<1e-7);
    const miss=groundDistance(id,site.normal,normal);
    assert.ok(miss<.002);
    pause(sim);
    const edge=await drive(landed,site);
    const scanned=fly(sim,cmd,flightConfig.scanSeconds+.1);
    assert.equal(scanned.records.filter(r=>r.id===id).length,1);
    const eta=returnHome(sim);
    const peak=key=>Math.max(...frames.map(f=>f[key]));
    t.diagnostic(JSON.stringify({site:site.name,handoffTick,landingTick,frames:frames.length,nozzleStep,
      offsetStep:peak('offsetStep'),turn:peak('turn'),fovStep:peak('fovStep'),miss,edge,eta}));
  });

  test('W7 / '+id+' · each directed transfer accepts thrust override and resumes without a second launch',()=>{
    const sim=flight();
    for(const i of [0,1,0,2,1,2,0]){
      const site=sites[i],before=sim.snapshot();
      const maneuver={kind:'land',id,site:site.normal,height:4,direction:1};
      if(before.landed)maneuver.from=before.position.slice();
      const cmd={mode:'explore',maneuver};
      assert.ok(fly(sim,cmd,1).piloting);
      const manual=fly(sim,{...cmd,strafe:.8});
      assert.ok(!manual.piloting&&manual.strafe===.8);
      pause(sim);
      const after=fly(sim,cmd,20);
      assert.equal(after.recoveries,0);
      assert.equal(after.contact.kind,'land');
      assert.equal(after.eventSeq,before.eventSeq+1);
      assert.equal(after.landed,id);
      const n=vec(after.position).sub(center).normalize().toArray();
      assert.ok(groundDistance(id,site.normal,n)<.002);
    }
  });

  function impact(sim,cmd,motion=true){
    const film=createReentry(flightGalaxy);
    let last=sim.snapshot();
    for(let i=0;i<240;i++){
      film.remember(last);
      const s=fly(sim,cmd);
      if(s.contact){
        film.begin(s,motion);
        assert.equal(s.contact.bodyId,id);
        assert.ok(!s.recoveryFailed);
        return {sim,film,s,last};
      }
      last=s;
    }
    assert.fail('no contact');
  }

  function retreat(t,{sim,film,s,last},mode){
    const fade=mode==='fade',start=vec(last.position),distance=start.distanceTo(vec(s.position));
    const first=film.pose(s);
    assert.equal(film.phase,fade?'fade':'retreat');
    if(fade)assert.ok(first.retreatOpacity<.25);
    else assert.deepEqual(first.position,last.position);
    pause(sim);
    assert.deepEqual(film.pose(sim.snapshot()),first);
    let previous=start,opacity=0,withdrawn=0,peak=0;
    for(let i=1;i<=58;i++){
      const takeover=i===8&&mode==='manual';
      const state=fly(sim,takeover?{mode:'manual',throttle:1}:{});
      const view=film.pose(state,takeover);
      assert.equal(state.recoveries,1);
      assert.equal(state.eventSeq,s.eventSeq);
      assert.ok(!state.landed);
      const ms=i*25;
      if(takeover){
        assert.equal(state.throttle,1);
          t.diagnostic(JSON.stringify({mode,tick:s.tick,ms,source:s.contact.source}));
        assert.equal(film.phase,'');
        assert.equal(view,state);
        return;
      }
      assert.equal(state.throttle,0);
      if(fade){
        const alpha=view.retreatOpacity??1;
        assert.ok(alpha>=opacity&&alpha<=1);
        opacity=alpha;
      }else{
        const point=vec(view.position);
        assert.ok(point.distanceTo(start)>=withdrawn);
        withdrawn=point.distanceTo(start);
        peak=Math.max(peak,point.distanceTo(previous)/distance);
        assert.ok(peak<.07);
        previous=point;
      }
      if(!film.phase){
        assert.equal(view,state);
        assert.ok(fade?ms>100&&ms<=400:ms>=825&&ms<=1450);
        t.diagnostic(JSON.stringify({mode,tick:s.tick,source:s.contact.source,speed:s.contact.normalSpeed,distance,ms,peak}));
        return;
      }
    }
    assert.fail('rescue still on screen');
  }

  test('W7 / '+id+' · matching local descents at all three sites separate touchdown from hard recovery',t=>{
    for(const site of sites){
      const n=vec(site.normal),position=center.clone().addScaledVector(n,contactRadius(body,site.normal)+.08).toArray();
      const approach=speed=>impact(flight({position,velocity:n.clone().multiplyScalar(-speed).toArray()}),{});
      const soft=approach(.2);
      assert.equal(soft.s.contact.kind,'land');
      assert.equal(soft.s.landed,id);
      assert.equal(soft.s.recoveries,0);
      assert.equal(soft.film.phase,'');
      const hard=approach(.8);
      assert.equal(hard.s.contact.kind,'hard');
      assert.equal(hard.s.contact.source,'local');
      retreat(t,hard,'local');
    }
  });

  for(const mode of ['retreat','fade','manual'])test('W7 / '+id+' · full-speed impact from '+host.replace('gx','G')+' uses actual flight history — '+mode,t=>{
    const forward=center.clone().sub(vec(port.position)).normalize();
    const quaternion=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,-1),forward).toArray();
    const attempt=impact(flight({quaternion}),{mode:'manual',cruise:true},mode!=='fade');
    const {s,last}=attempt;
    assert.equal(s.contact.kind,'impact');
    assert.equal(s.contact.source,'trail');
    assert.ok(s.contact.normalSpeed>31&&vec(s.position).distanceTo(vec(last.position))>40);
    retreat(t,attempt,mode);
  });
}
