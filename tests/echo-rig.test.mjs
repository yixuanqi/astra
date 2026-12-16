import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createEchoRig} from '../src/echo-rig.mjs';
import {createEchoDrive} from '../src/echo-drive.mjs';
import {createBuggy} from '../src/buggy.mjs';
import {createGroundStage} from '../src/ground.mjs';
import {createRig} from '../src/camera.mjs';
import {createRocket} from '../src/rocket.mjs';
import {flightGalaxy as bodies} from '../src/catalog.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {createRover,roverConfig} from '../src/rover.mjs';
import {createSurfaceLab} from '../src/surface-lab.mjs';
import {reliefHeight} from '../src/relief.mjs';
import {echoBayNormal} from '../src/echo-bay.mjs';
import {canyonHome} from '../src/rock.mjs';

const pose=(open,pulse=0,motion=true)=>Object.freeze({installed:true,active:open>0,open,pulse,motion});
const tip=array=>new T.Vector3(0,.725,.13).applyMatrix4(array.matrixWorld);
const signal=root=>root.getObjectByName('echo-port').children[0].material.color.getHex();

test('receiver heads swing and slide symmetrically, without hysteresis or roll through the chassis',()=>{
  const echo=createEchoRig(),{root}=echo;
  try{
    assert.equal(root.visible,false);
    const left=root.getObjectByName('echo-port'),right=root.getObjectByName('echo-starboard');
    const positions=[];
    for(let step=0;step<=120;step++){
      echo.update(pose(step/120));
      const bounds=new T.Box3().setFromObject(root,true);
      const a=tip(left),b=tip(right);
      assert.ok(root.visible&&bounds.min.y>1.27&&bounds.min.z>.96);
      assert.ok(bounds.max.z<1.47&&bounds.max.y<2.18);
      assert.deepEqual([a.x,a.y,a.z],[-b.x,b.y,b.z]);
      if(step){
        assert.ok(b.x>=positions.at(-1).x);
        assert.ok(b.distanceTo(positions.at(-1))<.02);
      }else assert.ok(bounds.max.x<1.24);
      positions.push(b);
    }
    assert.ok(positions.at(-1).x>2.14&&positions[0].x<1.08);
    for(const step of [119,85,43,44,43,0,0,120]){
      echo.update(pose(step/120));root.updateMatrixWorld();
      assert.deepEqual(tip(right),positions[step]);
    }
  }finally{echo.dispose()}
});

test('S1 installation is lazy, independent of sampling, and leaves one reusable set of buffers',()=>{
  const buggy=createBuggy(),{root}=buggy;
  const s=Object.freeze({id:'blue',water:true,phase:'drive',normal:[0,1,0],speed:.1,turn:.2,
    progress:.5,bump:0,wheel:1});
  const render=p=>buggy.update(s,1,true,undefined,p);
  render();
  assert.equal(root.getObjectByName('echo-rig'),undefined);
  render(pose(0));
  const echo=root.getObjectByName('echo-rig'),idle=signal(echo);
  const resources=new Set();
  let calls=0,triangles=0;
  echo.traverse(o=>{
    if(!o.isMesh)return;
    resources.add(o.geometry);resources.add(o.material);
    calls++;triangles+=o.geometry.index.count/3;
    for(const attr of Object.values(o.geometry.attributes))assert.ok(attr.array.every(Number.isFinite));
  });
  assert.ok(triangles>0&&triangles<=1500&&calls<=7);
  assert.equal(resources.size,6);
  render(pose(1));const ready=signal(echo);
  render(pose(1,1));const pulse=signal(echo);
  assert.equal(new Set([idle,ready,pulse]).size,3);
  render(pose(1,1,false));assert.equal(signal(echo),ready);
  for(let i=0;i<100;i++){
    render(i%2?undefined:{installed:false});assert.equal(echo.visible,false);
    render(pose(0));assert.equal(echo.visible,true);assert.equal(signal(echo),idle);
    assert.equal(root.getObjectByName('echo-rig'),echo);
  }
  let disposed=0;
  for(const res of resources)res.addEventListener('dispose',()=>disposed++);
  buggy.dispose();buggy.dispose();
  assert.equal(disposed,resources.size);
  assert.equal(echo.parent,null);
});

test('the folded receiver clears the hatch and roof on both strokes, including a recall from full span',t=>{
  const rig=createRig(bodies),rocket=createRocket(),ship=new T.Scene();
  rig.resize(960,540);ship.add(rocket.root);
  const stage=createGroundStage(bodies,rocket,ship);
  const door=stage.scene.getObjectByName('cargo-door'),bay=stage.scene.getObjectByName('cargo-bay');
  const point=new T.Vector3(),local=new T.Matrix4(),doorSpace=new T.Matrix4(),matrix=new T.Matrix4();
  const hz=flightConfig.stepHz;
  try{
    for(const id of ['blue','ochre','shoal']){
      const body=bodies.find(b=>b.id===id),normal=id==='blue'?echoBayNormal:canyonHome;
      const up=new T.Vector3(...normal),center=new T.Vector3(...body.position);
      const sim=createFlightSession({...flightConfig,bodies,
        position:center.addScaledVector(up,body.radius+reliefHeight(id,normal)+.041).toArray(),
        velocity:up.multiplyScalar(-.19).toArray()});
      sim.advance(.18);
      const s={...sim.snapshot(),gear:1};
      const rover=createRover(bodies,()=>({getItem:()=>null})),drive=createEchoDrive();
      const lab=createSurfaceLab({has:key=>key==='S1'});
      assert.ok(rover.deploy(s));
      const car=rover.state;
      let roof=Infinity,wall=Infinity,hatch=Infinity,out=0,back=0;
      function draw(){
        lab.step(car);
        const pose=drive.sample(car,true,true);
        s.time=++s.tick/hz;
        rig.update(s,0,true);
        stage.update(s,rig,car,'low',true,false,true,pose);
        const echo=stage.scene.getObjectByName('echo-rig');
        echo.updateWorldMatrix(true,true);door.updateWorldMatrix(true,false);
        if(car.range>=.06)return pose;
        assert.equal(pose.open,0);
        if(car.phase==='deploy')out++;
        if(car.phase==='dock')back++;
        // In bay.mjs units (.001 u). The panel envelope includes the
        // bevels and interior lights. Check the actual moving door frame.
        local.copy(bay.matrixWorld).invert();
        doorSpace.copy(door.matrixWorld).invert().multiply(bay.matrixWorld);
        echo.traverse(o=>{
          if(!o.isMesh)return;
          const attr=o.geometry.attributes.position;
          matrix.multiplyMatrices(local,o.matrixWorld);
          for(let j=0;j<attr.count;j++){
            point.fromBufferAttribute(attr,j).applyMatrix4(matrix);
            if(point.z> -19.1){
              roof=Math.min(roof,47.25-point.y);
              wall=Math.min(wall,13.27-Math.abs(point.x));
            }
            point.applyMatrix4(doorSpace);
            hatch=Math.min(hatch,Math.max(point.y-.36,-point.y-27.06,point.z-1.19,-point.z-2.535));
          }
        });
        return pose;
      }
      draw();
      for(let i=0;i<hz*roverConfig.transferSeconds;i++){rover.step();draw()}
      assert.ok(lab.toggle(car,'S1'));
      for(let i=0;i<hz;i++){rover.step();draw()}
      assert.equal(draw().open,1);
      assert.ok(rover.recall());
      for(let i=0;i<6*hz&&rover.step();i++)draw();
      assert.equal(rover.state,null);
      assert.ok(out>240&&back>240);
      t.diagnostic(id+' minimum clearance in .001 u '+JSON.stringify({roof,wall,hatch,out,back}));
      assert.ok(roof>.45&&wall>.85&&hatch>1);
      stage.reset();rig.center();
    }
  }finally{stage.dispose();rocket.dispose()}
});
