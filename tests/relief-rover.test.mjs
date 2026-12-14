import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {bayNormal,bayRight} from '../src/echo-bay.mjs';
import {reliefHeight,reliefNormal} from '../src/relief.mjs';
import {createRover,roverConfig as cfg} from '../src/rover.mjs';
import {createSurfaceLab} from '../src/surface-lab.mjs';

const hz=flightConfig.stepHz;
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const forward={drive:1};
function deploy(id,n,direction,research) {
  const body=bodies.find(b=>b.id===id);
  const rover=createRover(bodies,()=>({getItem:()=>null,setItem:()=>{}}),research);
  const radius=body.radius+reliefHeight(id,n)+.04;
  const position=n.map((v,i)=>body.position[i]+v*radius);
  assert.ok(rover.deploy({landed:id,tick:0,position,forward:direction}));
  for(let i=0;i<Math.round(cfg.transferSeconds*hz);i++)rover.step();
  assert.equal(rover.state.phase,'drive');
  return rover;
}
function drive(rover,steps,cmd=forward) {
  for(let i=0;i<steps;i++)rover.step(cmd);
  return rover.state;
}
function recover(rover) {
  assert.ok(rover.recall());
  for(let i=0;i<30*hz && rover.state;i++) {
    assert.notEqual(rover.state.phase,'recall','ordinary return must not teleport');
    rover.step();
  }
  assert.equal(rover.state,null);
}

// Same landing point on the inner slope of the volcanic rim. The four
// launch rails leave the ship at different angles relative to gravity.
const a=.34/8;
const rim=[-.8*Math.cos(a),Math.sin(a),.6*Math.cos(a)];
test('terrain changes climbing and descending speed, wheel travel and return on the same crater',()=>{
  const up=deploy('ochre',rim,[0,1,0]),down=deploy('ochre',rim,[0,-1,0]);
  const high=up.state.elevation,low=down.state.elevation;
  const climb=drive(up,80),descent=drive(down,80);
  assert.ok(climb.elevation>high && descent.elevation<low);
  assert.ok(climb.grade>cfg.steepGrade && descent.grade<0);
  assert.ok(climb.speed>0 && climb.speed<cfg.speed && descent.speed>cfg.speed && descent.speed<=cfg.boost);
  for(const s of [climb,descent]) {
    assert.equal(s.elevation,reliefHeight(s.id,s.normal));
    assert.deepEqual(s.groundNormal,reliefNormal(s.id,s.normal));
    assert.ok(s.distance>s.range && Math.abs(s.distance-s.wheel*cfg.wheelRadius)<1e-10);
    assert.equal(s.contact,null);
  }
  recover(up);
  recover(down);
});

test('a rolling chassis slips downhill on a traverse, stops on the brake and keeps its tangent frame',()=>{
  for(const sign of [1,-1]) {
    const rover=deploy('ochre',rim,[.6*sign,0,.8*sign]);
    const right=rover.state.right.slice();
    const s=drive(rover,80);
    assert.ok(Math.abs(s.bank)>cfg.slipGrade && s.bank*s.slip<0);
    assert.ok(dot(s.normal,right)*s.slip>0,'sideways displacement must follow the measured slip');
    for(const axis of [s.forward,s.right])assert.ok(Math.abs(dot(axis,s.normal))<1e-10);
    assert.ok(Math.abs(dot(s.forward,s.right))<1e-10);
    drive(rover,100,{brake:true});
    assert.equal(s.speed,0);
    assert.equal(s.slip,0);
    const parked=s.normal.slice();
    drive(rover,120,{});
    assert.deepEqual(s.normal,parked);
    recover(rover);
  }
});

test('submersible stops at the island edge; landing on wheels stows marine tools and a return redeploys floats',()=>{
  const research={has:()=>true,complete:()=>assert.fail('no new profile at the shoreline')};
  const rover=deploy('blue',bayNormal(1.18,.5),bayRight,research);
  const lab=createSurfaceLab(research);
  const s=rover.state;
  assert.equal(s.water,true);
  assert.ok(rover.dive('toggle'));
  drive(rover,360);
  assert.ok(s.dive.depth>0 && s.water && s.elevation===0);
  assert.equal(s.dive.blocked,'coast');
  const atCoast=s.normal.slice(),distance=s.distance;
  drive(rover,40);
  assert.deepEqual(s.normal,atCoast);
  assert.equal(s.distance,distance);
  assert.ok(rover.dive('surface'));
  drive(rover,600,{});
  assert.equal(s.dive,null);
  assert.ok(lab.toggle(s,'S1') && s.sonar);
  for(let i=0;i<180;i++)lab.step(rover.step(forward));
  assert.ok(!s.water && s.elevation>0);
  assert.equal(s.sonar,null);
  assert.equal(s.echoPing,null);
  assert.equal(rover.dive('toggle'),false);
  lab.toggle(s,'V1');
  assert.equal(s.beacon,null);
  drive(rover,hz*3,{brake:true,scan:true});
  assert.equal(rover.samples.length,0);
  assert.equal(s.progress,0);
  recover(rover);
  assert.ok(s.water);
});
