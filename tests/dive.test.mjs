import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createRover,roverConfig} from '../src/rover.mjs';
import {createResearch} from '../src/research.mjs';
import {createSurfaceLab} from '../src/surface-lab.mjs';
import {bayNormal,bayForward,bayRight,bayReading} from '../src/echo-bay.mjs';
import {diveConfig as cfg,passageTarget,archCeiling,validPassage} from '../src/dive.mjs';

const hz=flightConfig.stepHz;
const forward={drive:1},fast={drive:1,boost:true};
const close=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
function memory(){
  const db=new Map();
  return ()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
}
function ship(y=-.45,x=0,direction=1,id='blue',n=bayNormal(x,y)){
  const body=bodies.find(b=>b.id===id);
  return {landed:id,tick:120,position:n.map((v,i)=>body.position[i]+v*(body.radius+.04)),
    forward:bayForward.map(v=>v*direction)};
}
function sortie(start=ship(),research={has:()=>true,complete:()=>24},storage=memory()){
  const rover=createRover(bodies,storage,research);
  assert.ok(rover.deploy(start));
  assert.equal(rover.dive('toggle'),false);
  const messages=[],lab=createSurfaceLab(research,message=>messages.push(message));
  const s=rover.state;
  function step(seconds,controls){
    for(let i=0;i<Math.round(seconds*hz)&&rover.state;i++){
      lab.step(rover.step(controls));
      const d=s.dive;
      if(!d)continue;
      close(d.bottom,bayReading(s.normal).depth);
      assert.ok(d.depth>=0 && d.depth<=cfg.limit && d.depth<=d.bottom-cfg.clearance);
      assert.ok(d.ballast>=0 && d.ballast<=1);
      close(d.pressure,.1013+.01005*d.depth);
      if(d.inArch)assert.ok(d.depth>=archCeiling(d.water.x)+cfg.clearance);
    }
  }
  step(roverConfig.transferSeconds);
  assert.equal(s.phase,'drive');
  return {rover,s,lab,step,messages};
}

test('submerging needs installed V2 and an ocean, stows the surface kit and follows the shallow bottom',()=>{
  for(const {rover} of [sortie(ship(),{has:()=>false}),sortie(ship(0,0,1,'drift'))]){
    assert.equal(rover.dive('toggle'),false);
    assert.equal(rover.state.dive,null);
  }
  const {rover,s,lab,step}=sortie();
  assert.ok(lab.toggle(s,'S1')&&lab.toggle(s,'V1'));
  assert.equal(rover.dive('deeper'),false);
  assert.ok(rover.dive('toggle'));
  assert.equal(s.sonar,null);
  assert.equal(s.echoPing,null);
  assert.equal(s.beacon,null);
  assert.equal(lab.toggle(s,'V1'),false);
  const d=s.dive;
  assert.equal(d.depth,0);
  step(.3);
  assert.ok(d.ballast>.5 && d.vertical>0 && d.pitch<0 && d.depth>0 && d.depth<5);
  step(3);
  assert.equal(d.blocked,'bottom');
  assert.ok(d.depth<d.target && d.depth>5);
  assert.ok(rover.dive('toggle'));
  step(4);
  assert.equal(s.dive,null);
  assert.ok(lab.toggle(s,'V1'));
});

test('open ocean trim, depth limiter and emergency ascent work far from the bay',()=>{
  const {rover,s,step}=sortie(ship(0,0,1,'blue',[0,1,0]));
  assert.ok(rover.dive('toggle'));
  assert.ok(!s.dive.water.inBay);
  assert.ok(rover.dive('shallower'));
  assert.equal(s.dive.target,18);
  step(5);
  close(s.dive.depth,18,.1);
  for(const n of [24,30,36,42]){
    assert.ok(rover.dive('deeper'));
    assert.equal(s.dive.target,n);
  }
  step(5);
  assert.ok(s.dive.depth>18);
  assert.ok(rover.dive('deeper'));
  assert.equal(s.dive.target,0);
  assert.ok(s.dive.emergency);
  assert.equal(rover.dive('deeper'),false);
  step(4);
  assert.equal(s.dive,null);
  assert.equal(s.phase,'drive');
});

test('a guided landing and immediate forward dive produce one reloadable, independently verifiable passage',async()=>{
  const sim=createFlightSession({...flightConfig,bodies});
  sim.advance(20,()=>({mode:'guided',burn:true,maneuver:{id:'blue',kind:'land',height:4,direction:1}}));
  const storage=memory(),discovery={points:22,evidence:[{id:'blue',type:'sample'}],persistent:true};
  const research=createResearch(discovery,storage);
  assert.ok(await research.install('S1'));
  const surface=sortie(sim.snapshot(),research,storage);
  surface.lab.toggle(surface.s,'S1');
  surface.step(6,forward);
  assert.ok(surface.s.sonar.done);
  assert.ok(await research.install('V2'));
  assert.equal(research.balance,2);
  const {rover,s,step,messages}=sortie(sim.snapshot(),research,storage);
  rover.dive('toggle');
  close(bayReading(passageTarget(s)).y,.44);
  step(7,forward);
  assert.equal(s.dive.progress,1);
  close(bayReading(passageTarget(s)).y,.65);
  step(1.4,forward);
  assert.equal(s.dive.progress,2);
  close(bayReading(passageTarget(s)).y,.86);
  assert.equal(research.balance,2);
  step(1.6,forward);
  assert.equal(s.dive.progress,3);
  assert.equal(s.dive.award,24);
  assert.equal(research.balance,26);
  assert.deepEqual(messages,['浅海通道图已测得　+24 TP']);
  const evidence=research.evidence.find(r=>r.tech==='V2');
  assert.ok(validPassage(evidence));
  assert.ok(evidence.from+6<evidence.to);
  assert.ok(evidence.depth>17 && evidence.depth<=cfg.limit);
  assert.ok(evidence.tick>s.departureTick);
  for(const change of [{id:'drift'},{start:evidence.normal},{through:evidence.start},
    {normal:[NaN,0,1]},{through:bayNormal(.15,.65)},{from:0},{to:0},{distance:99},{depth:5},{depth:43}]){
    assert.equal(validPassage({...evidence,...change}),false);
  }
  const restored=createResearch(discovery,storage);
  assert.equal(restored.balance,26);
  assert.deepEqual(restored.evidence.find(r=>r.tech==='V2'),evidence);
  const back=sortie(ship(1.25,0,-1),restored,storage);
  back.rover.dive('toggle');
  close(bayReading(passageTarget(back.s)).y,.86);
  back.step(4,fast);
  assert.ok(back.s.dive.done && back.s.dive.from>back.s.dive.bottom);
  assert.equal(back.s.dive.award,0);
  assert.equal(restored.balance,26);
});

test('sliding past a pillar on its inside counts, skirting the outside loses the baseline',()=>{
  // Replay the native guided descent whose approach grazes the left foot.
  const start={landed:'blue',position:[-28.342040253812424,4.42844755758682,-72.6675695394585],
    forward:[.8231092578249797,.013012104230765653,-.5677339472202618]};
  let record;
  const inside=sortie(start,{has:()=>true,complete:(tech,r)=>{record=r;return 24}});
  inside.rover.dive('toggle');
  inside.step(3);
  inside.step(6.4,forward);
  assert.equal(inside.s.dive.progress,1);
  inside.step(2,forward);
  assert.equal(inside.s.contact.id,61017);
  assert.equal(inside.s.dive.progress,2);
  inside.step(2,forward);
  assert.equal(inside.s.dive.progress,3);
  assert.ok(validPassage(record));
  const cross=bayReading(record.through),end=bayReading(record.normal);
  assert.ok(cross.x<-.117 && cross.x>-.13 && end.x<-.13);
  assert.equal(validPassage({...record,through:bayNormal(-.255,.65)}),false);

  const oblique=ship(.1,.07);
  oblique.forward=bayForward.map((v,i)=>v+.28*bayRight[i]);
  const outside=sortie(oblique);
  outside.rover.dive('toggle');
  outside.step(3);
  outside.step(2.4,forward);
  assert.equal(outside.s.dive.progress,1);
  outside.step(2.3,forward);
  assert.equal(outside.s.contact.id,61017);
  assert.ok(outside.s.dive.water.x>.25 && outside.s.dive.water.y>.65);
  assert.equal(outside.s.dive.progress,0);
  outside.step(2,forward);
  assert.ok(outside.s.dive.water.y>.86);
  assert.equal(outside.s.dive.award,0);
});

test('the shelf has a solid upper face and roof, and trimming down opens the lower passage',()=>{
  const top=sortie(ship(.56));
  top.rover.dive('toggle');
  top.step(3);
  assert.equal(top.s.dive.blocked,'arch');
  close(top.s.dive.depth,cfg.roofTop-cfg.clearance,.1);
  assert.equal(top.s.dive.inArch,false);
  top.step(1.4,forward);
  assert.equal(top.s.dive.progress,0);
  top.step(1.6,forward);
  assert.equal(top.s.dive.progress,1,'only the far-side reading is present');
  assert.equal(top.s.dive.award,0);
  assert.ok(top.s.dive.depth>17);
  const {rover,s,step}=sortie(ship(.1));
  rover.dive('toggle');
  rover.dive('shallower');
  rover.dive('shallower');
  step(5,forward);
  assert.equal(s.dive.blocked,'arch');
  assert.equal(s.dive.progress,1);
  assert.ok(s.dive.water.y<=cfg.archY-cfg.halfLength-roverConfig.footprint);
  assert.equal(s.speed,0);
  assert.ok(rover.dive('deeper'));
  step(4,forward);
  assert.ok(s.dive.done);
});

test('under the roof each ascent clears solid rock before surfacing, including queued returns',()=>{
  for(const action of ['surface','toggle','dock','recall']) {
    const {rover,s,step,messages}=sortie();
    rover.dive('toggle');
    step(action==='surface'||action==='dock'?7.8:8.35,forward);
    assert.ok(s.dive.inArch);
    if(action==='dock'||action==='recall')assert.ok(rover[action]());
    else assert.ok(rover.dive(action));
    assert.equal(s.dive.target,0);
    step(.1,forward);
    assert.ok(s.dive.inArch);
    step(4,forward);
    assert.equal(s.dive,null);
    assert.equal(messages.length,0);
    if(action==='dock'||action==='recall'){
      step(14,forward);
      assert.equal(rover.state,null);
    }else{
      assert.equal(s.phase,'drive');
      const at=bayReading(s.normal);
      assert.ok(Math.abs(at.y-cfg.archY)>=cfg.halfLength+roverConfig.footprint);
      close(Math.hypot(...s.normal),1);
      close(Math.hypot(...s.forward),1);
      close(s.forward.reduce((v,x,i)=>v+x*s.normal[i],0),0);
    }
  }
});
