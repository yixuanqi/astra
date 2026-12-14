import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createOrbitComputer} from '../src/orbit.mjs';
import {contactRadius,firstContact} from '../src/recovery.mjs';
import {reliefHeight,reliefNormal} from '../src/relief.mjs';
import {flightConfig,recoveryConfig} from '../src/tuning.mjs';

const dt=1/flightConfig.stepHz;
const length=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const unit=v=>v.map(x=>x/length(v));
const offset=(p,b)=>p.map((x,i)=>x-b.position[i]);
const close=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);
const point=(b,n,h=0)=>b.position.map((v,i)=>v+n[i]*(b.radius+recoveryConfig.contact+h));
const session=options=>createFlightSession({...flightConfig,bodies,...options});
const rock=bodies.find(b=>b.id==='ochre');
const n=unit([-3,1,1]);

for(const id of ['blue','drift','ochre']) {
  const b=bodies.find(body=>body.id===id);
  test(id+': touchdown and forecast agree on raised ground, launch still reaches a circular orbit',()=>{
    const h=reliefHeight(id,n);
    assert.ok(h>.05);
    const position=point(b,n,h+.001);
    const sim=session({position,velocity:n.map(x=>-.2*x)});
    const hit=sim.forecastContact();
    assert.equal(hit.kind,'land');
    assert.ok(hit.fraction>0 && hit.fraction<1);
    close(length(offset(hit.position,b)),b.radius+recoveryConfig.contact+h);
    const speed=Math.hypot(hit.normalSpeed,hit.tangentSpeed);
    close(hit.normalSpeed/speed,dot(n,reliefNormal(id,n)));
    sim.advance(dt);
    const landed=sim.snapshot();
    assert.equal(landed.landed,id);
    close(landed.contact.fraction,hit.fraction);
    close(length(offset(landed.position,b)),b.radius+recoveryConfig.contact+h);

    const cpu=createOrbitComputer(bodies);
    const guided=session({position:point(b,n,h+1.4),velocity:[0,0,0]});
    const maneuver={kind:'land',id,height:1,direction:1};
    const command=()=>({mode:'guided',burn:true,maneuver});
    guided.advance(8,command);
    const ship=guided.snapshot();
    assert.equal(ship.landed,id);
    const read=cpu.read(ship,maneuver);
    close(read.clearance,recoveryConfig.contact);
    close(read.datum,h+recoveryConfig.contact);
    maneuver.kind='launch';
    guided.advance(7,command);
    assert.equal(guided.snapshot().recoveries,0);
    assert.ok(cpu.read(guided.snapshot(),maneuver).stable);
  });
}

test('a segment clear of both reference sphere and terrain at both ends still intersects a volcanic rim',()=>{
  const start=point(rock,[-.8,0,.6],.31),end=start.slice(),hit={};
  end[1]+=2;
  function clearance(p){
    const r=offset(p,rock);
    return length(r)-contactRadius(rock,unit(r));
  }
  assert.ok(clearance(start)>.1 && clearance(end)>.1);
  assert.equal(firstContact(start,end,bodies,null,hit),rock);
  assert.ok(hit.fraction>.05 && hit.fraction<.35);
  const position=start.map((x,i)=>x+(end[i]-x)*hit.fraction);
  close(clearance(position),0);
  assert.equal(firstContact(start,end,bodies,null,{},false),rock);
  assert.equal(firstContact(start,end,bodies,rock,{}),null);
  assert.throws(()=>session({position:point(rock,n,.01)}),/inside contact/);
});

test('sea-level tangencies distinguish visual occlusion, departure and inward contact',()=>{
  const b=bodies.find(body=>body.id==='blue');
  const surface=point(b,[1,0,0]);
  const step=(x,y)=>[surface[0]+x,surface[1]+y,surface[2]];
  const before=step(0,-.03),after=step(0,.03);
  assert.equal(firstContact(before,after,bodies),null);
  assert.equal(firstContact(before,after,bodies,null,{},false),null);
  before[0]-=recoveryConfig.contact;
  after[0]-=recoveryConfig.contact;
  assert.equal(firstContact(before,after,bodies,null,{},false),b);
  assert.equal(firstContact(surface,step(0,1e-6),bodies),null);
  assert.equal(firstContact(step(-1e-8,0),step(1e-9,0),bodies),null);
  assert.equal(firstContact(surface,step(-1e-6,0),bodies),b);
  assert.equal(firstContact(surface,surface,bodies),b);
});

test('skids follow relief, preserve tangency, then settle and reload at the new radius',()=>{
  const h=reliefHeight(rock.id,n),surface=reliefNormal(rock.id,n);
  const tangent=unit([surface[2],0,-surface[0]]);
  const sim=session({position:point(rock,n,h+.001),velocity:tangent.map((v,i)=>1.5*v-.25*surface[i])});
  sim.advance(dt);
  let ship=sim.snapshot(),frames=0,change=0;
  assert.equal(ship.contact.kind,'skim');
  while(ship.sliding && frames++<300){
    const r=offset(ship.position,rock),direction=unit(r);
    close(length(r),contactRadius(rock,direction));
    close(dot(ship.velocity,reliefNormal(rock.id,direction)),0);
    change=Math.max(change,Math.abs(reliefHeight(rock.id,direction)-h));
    sim.advance(dt);
    ship=sim.snapshot();
  }
  assert.ok(change>.001);
  assert.equal(ship.landed,rock.id);
  sim.advance(2);
  const pad=sim.safeAnchors().find(a=>a.kind==='landed');
  assert.ok(pad);
  for(const position of [pad.position,point(rock,pad.normal)]){
    const loaded=session({anchors:[{...pad,position}]});
    assert.ok(loaded.recoverRecent());
    const restored=loaded.snapshot();
    assert.equal(restored.landed,rock.id);
    close(length(offset(restored.position,rock)),contactRadius(rock,pad.normal));
  }
  const invalid=session({anchors:[{...pad,position:point(rock,pad.normal,.9)}]});
  assert.equal(invalid.recentSafe(),null);
});

test('a ridge hard landing recovers above local terrain and stays clear',()=>{
  const h=reliefHeight(rock.id,n);
  const sim=session({position:point(rock,n,h+.001),velocity:n.map(x=>-.8*x)});
  const prediction=sim.forecastContact();
  assert.equal(prediction.kind,'hard');
  sim.advance(dt);
  const ship=sim.snapshot();
  assert.equal(ship.contact.source,'local');
  close(length(offset(ship.position,rock)),contactRadius(rock,n)+recoveryConfig.localHeight);
  assert.equal(sim.forecastContact(),null);
  sim.advance(40);
  assert.equal(sim.snapshot().recoveries,1);
});
