import test from 'node:test';
import assert from 'node:assert/strict';
import {bodies} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {eachFormation} from '../src/landforms.mjs';
import {createRover,roverConfig as cfg,surfaceHeading,surfaceRegion,surfaceField,surfaceNormal,transferTravel} from '../src/rover.mjs';

const body=id=>bodies.find(b=>b.id===id);
const norm=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((s,x,j)=>s+x*b[j],0);
const unit=v=>v.map(x=>x/norm(v));
const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b);
const key='astra:specimens:1';
const scan={scan:true}, full={drive:1,boost:true}, braking={brake:true};
const transferTicks=504;
function store() {
  const db=new Map();
  let writes=0;
  return {db,getItem:k=>db.get(k)??null,setItem(k,v){db.set(k,v);writes++;},get writes(){return writes;}};
}
function flight(id='blue',normal=[0,1,0],forward=[1,0,0]) {
  const b=body(id);
  return {tick:500,landed:id,forward,position:b.position.map((x,j)=>x+normal[j]*(b.radius+.04))};
}
function ticks(rover,count,command) {
  for(let i=0;i<count;i++) rover.step(command);
  return rover.state;
}
function launch(ship=flight(),storage=store()) {
  const r=createRover(bodies,()=>storage);
  assert.equal(r.deploy(ship),true);
  ticks(r,transferTicks);
  return r;
}
function valid(s) {
  for(const v of [s.normal,s.home,s.forward,s.right]) close(norm(v),1,1e-11);
  for(const pair of [[s.normal,s.forward],[s.normal,s.right],[s.forward,s.right]]) close(dot(...pair),0,1e-11);
  assert.ok(Number.isFinite(s.distance) && s.distance>=0 && Math.abs(s.speed)<=cfg.boost+1e-10);
  assert.ok(Math.abs(s.lat)<=90 && Math.abs(s.lon)<=180 && Math.abs(s.bearing)<=180);
  assert.ok(s.range<=Math.PI*body(s.id).radius+1e-9);
  assert.ok(s.transfer>=0 && s.transfer<=1 && s.deployment>=0 && s.deployment<=1);
  if(s.phase==='deploy'||s.phase==='dock') {
    close(s.range,.09*s.deployment,1e-12);
    close(s.deployment,transferTravel(s.transfer),1e-12);
    close(s.range,2*body(s.id).radius*Math.asin(.5*norm(s.normal.map((v,j)=>v-s.home[j]))),1e-10);
  } else assert.ok(s.range>=cfg.clearance-1e-9);
}

test('a real landing alone permits rollout, with the rocket pose and journal unchanged',()=>{
  const rover=createRover(bodies,()=>store());
  assert.equal(rover.state,null);
  assert.equal(rover.deploy({}),false);
  assert.equal(rover.deploy(flight('rings')),false);
  assert.equal(rover.deploy({...flight(),recoveryFailed:true}),false);
  assert.equal(rover.recall(),false);
  assert.equal(rover.step(full),null);
  for(const id of ['blue','drift']) {
    const b=body(id), start=flight(id).position;
    start[1]+=.001;
    const sim=createFlightSession({bodies,position:start,velocity:[0,-.25,0],records:[{id:'belt',tick:2,position:[1,2,3]}]});
    assert.equal(rover.deploy(sim.snapshot()),false);
    sim.advance(1/120);
    const landed=sim.snapshot(), before=structuredClone(landed);
    assert.equal(landed.landed,id);
    assert.equal(rover.deploy(landed),true);
    assert.equal(rover.deploy(landed),false);
    const s=rover.state;
    close(s.range,0);
    close(s.distance,0);
    assert.equal(cfg.transferSeconds,4.2);
    assert.equal(s.transfer,0);
    for(let i=1;i<=transferTicks;i++) {
      const range=s.range;
      assert.equal(rover.step(),s);
      valid(s);
      assert.ok(s.range>=range && s.range<=.09);
      close(s.transfer,i/transferTicks);
      close(s.speed,120*(s.range-range));
      close(s.wheel,s.range/cfg.wheelRadius);
      if(s.transfer<=.28) assert.equal(s.range,0);
      else if(s.transfer<.74) assert.ok(s.range>range);
      else assert.equal(s.range,.09);
      if(s.range>.02) close(s.range,b.radius*Math.acos(dot(s.normal,s.home)),1e-9);
      if(i<transferTicks) assert.equal(s.phase,'deploy');
    }
    assert.equal(s.phase,'drive');
    assert.equal(s.speed,0);
    close(s.range,.09);
    close(s.distance,.09);
    close(s.wheel,.09/cfg.wheelRadius);
    ticks(rover,100,full);
    rover.reset();
    assert.equal(rover.state,null);
    assert.deepEqual(sim.snapshot(),before);
    assert.deepEqual(landed,before);
  }
});

test('steering, boost, reverse, brakes and the launch pad exclusion are continuous at 120 Hz',()=>{
  const r=launch(),s=r.state;
  assert.equal(s.bearing,180);
  const right=s.right.slice();
  ticks(r,30,{turn:1});
  assert.ok(dot(s.forward,right)>0 && s.bearing<180 && s.bearing>120);
  ticks(r,30,{turn:-1});
  close(Math.abs(s.bearing),180,1e-8);
  ticks(r,60,{boost:true});
  assert.equal(s.speed,0);
  const wheels=s.wheel;
  ticks(r,120,{drive:-1});
  close(s.range,cfg.clearance);
  assert.equal(s.contact.kind,-1);
  assert.ok(s.wheel<wheels);
  assert.equal(s.speed,0);
  const first=s.contact.tick, pose=[...s.normal];
  ticks(r,240,{drive:-1,boost:true});
  assert.equal(s.contact.tick,first);
  for(let j=0;j<3;j++) close(s.normal[j],pose[j]);
  ticks(r,50,{drive:1});
  assert.ok(s.range>cfg.clearance && s.speed>0);
  ticks(r,90,braking);
  close(s.speed,0);
  for(const id of ['blue','drift']) {
    const car=launch(flight(id));
    ticks(car,120,{drive:1});
    close(car.state.speed,.23);
    ticks(car,120*3,full);
    close(car.state.speed,.60);
    ticks(car,15);
    assert.ok(car.state.speed<.60 && car.state.speed>.5);
    ticks(car,120,braking);
    close(car.state.speed,0);
  }
});

test('surface headings, both poles and region fields remain well-defined at degenerate orientations',()=>{
  for(const id of ['blue','drift']) {
    const b=body(id), north=unit(b.axis??[.19,1,-.21]);
    for(const sign of [-1,1]) {
      const pole=north.map(x=>x*sign), heading=surfaceHeading(pole,pole);
      close(dot(heading,pole),0);
      close(norm(heading),1);
      const data=surfaceRegion(id,pole);
      close(data.lat,90*sign,2e-6);
      assert.equal(data.lon,0);
      // Deploy a short distance before a pole, then drive through it
      // inside the clear launch area to isolate great-circle transport.
      const a=.12/b.radius;
      const home=pole.map((x,j)=>x*Math.cos(a)-heading[j]*Math.sin(a));
      const car=launch(flight(id,home,pole)), s=car.state;
      const start=s.forward.slice();
      while(s.distance<.144) {
        car.step({drive:1});
        assert.ok(dot(start,s.forward)>.999);
        valid(s);
      }
      assert.ok(dot(s.normal,heading)>0);
    }
    const zones=new Set(), materials=new Set();
    for(let i=0;i<500;i++) {
      const n=unit([Math.sin(i),Math.cos(.3*i),Math.cos(i*1.2)]);
      const data=surfaceRegion(id,n);
      assert.deepEqual(data,surfaceRegion(id,n,{}));
      const recovered=surfaceNormal(id,data.lat,data.lon);
      for(let k=0;k<3;k++) close(recovered[k],n[k],1e-10);
      close(surfaceField(id,recovered).value,data.value,1e-10);
      assert.ok(data.value>=0 && data.value<=1);
      close(data.value,.62*data.wide+.38*data.local);
      zones.add(data.zone);
      materials.add(data.material);
      assert.ok(data.site && data.detail && data.reading);
    }
    assert.equal(zones.size,5);
    assert.ok(materials.size>=6);
  }
});

test('a complete circumnavigation on each planet crosses the antipode, slides past obstacles and returns to the pad',t=>{
  for(const id of ['blue','drift']) {
    const b=body(id), car=launch(flight(id)), s=car.state;
    let longitude=0, prev=0, far=0, hits=0, slips=0;
    for(let k=0;k<120*200;k++) {
      car.step(full);
      valid(s);
      const a=Math.atan2(s.normal[0],s.normal[1]);
      longitude+=Math.atan2(Math.sin(a-prev),Math.cos(a-prev));
      prev=a;
      far=Math.max(far,s.range);
      if(s.contact?.tick===s.tick && s.contact.kind>=0) {
        hits++;
        if(s.speed>0) slips++;
        assert.ok(s.bump>0);
      }
      if(longitude>Math.PI*2-.02 && s.range<.13) break;
    }
    assert.ok(far>Math.PI*b.radius-.1);
    assert.ok(longitude>Math.PI*2-.02 && s.range<.13,id+' '+longitude+' '+s.range);
    assert.ok(s.distance>2*Math.PI*b.radius-.25);
    assert.ok(hits>0 && slips>0);
    t.diagnostic(JSON.stringify({id,longitude,far,hits,slips,distance:s.distance,tick:s.tick}));
  }
});

test('the same inputs yield identical samples, positions and controls at 30/60/120 Hz',()=>{
  function replay(hz) {
    const db=store(), rover=createRover(bodies,()=>db);
    rover.deploy(flight('drift'));
    const frame=120/hz;
    ticks(rover,transferTicks-120);
    for(let i=0;i<hz*12;i++) for(let j=0;j<frame;j++) {
      const tick=i*frame+j;
      rover.step({drive:tick>400 && tick<1200?1:0,turn:tick>600 && tick<=720 ? .7 : 0,
        scan:tick>120 && tick<430 || tick>800,boost:tick>700,brake:tick>=1200});
    }
    assert.ok(rover.samples.length>=2);
    return {state:rover.state,samples:rover.samples};
  }
  const expected=replay(120);
  for(const hz of [30,60]) assert.deepEqual(replay(hz),expected);
});

test('return guidance threads real landmark clearances and reaches home from both hemispheres',t=>{
  let ticksRun=0,hits=0,avoided=0,minimum=Infinity;
  for(const id of ['blue','drift']) {
    const b=body(id);
    for(const i of [0,6,17,26,32,45,57,64]) {
      const lat=i/64*Math.PI-Math.PI/2, lon=i*.543;
      const home=[Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon)];
      const car=launch(flight(id,home,[Math.cos(lon*4),Math.sin(lon*3),Math.sin(lon)]));
      const stage=structuredClone(car.state);
      let docking=0;
      for(let k=120;k<18000 && car.state;k++) {
        if(k===6000) assert.equal(car.recall(),true);
        const s=car.step(k<6000?full:undefined);
        if(!s) break;
        if(k>=6000) {
          assert.equal(s.fade,0);
          if(s.phase==='dock') {
            if(!docking) {
              assert.deepEqual(s.normal,stage.normal);
              assert.deepEqual(s.forward,stage.forward);
              assert.equal(s.speed,0);
              close(s.range,.09);
            }
            close(s.transfer,1-docking/transferTicks);
            docking++;
          } else {
            assert.equal(s.phase,'return');
            assert.equal(docking,0);
          }
        }
        if(s.avoiding) avoided++;
        if(s.contact?.tick===s.tick) hits++;
        eachFormation(b,s.normal,home,.025,(x,y,z,r)=>{
          const d=Math.hypot(x-s.normal[0],y-s.normal[1],z-s.normal[2]);
          minimum=Math.min(minimum,2*b.radius*Math.asin(.5*d)-r);
        });
        valid(s);
        ticksRun++;
      }
      assert.equal(car.state,null,id+' '+i+' failed to dock');
      assert.equal(docking,transferTicks);
    }
  }
  assert.ok(hits>0 && avoided>0 && minimum>=cfg.footprint-1e-9);
  t.diagnostic(JSON.stringify({ticksRun,hits,avoided,minimum}));
});

test('return guidance immediately yields to driving, steering, braking, sampling or manual handover',()=>{
  const car=launch();
  ticks(car,120*8,full);
  assert.ok(car.state.range>2);
  for(const command of [{turn:1},{drive:-1},braking,scan]) {
    car.recall();
    ticks(car,10);
    assert.equal(car.state.phase,'return');
    assert.equal(car.step(command).phase,'drive');
  }
  car.reset();
  assert.equal(car.state,null);
  assert.equal(car.step(full),null);
  assert.equal(car.recall(),false);
});

test('sampling is physical, interruptible, location-deduplicated and survives storage faults',()=>{
  const db=store();
  db.db.set('astra:aurora:1','legacy');
  db.db.set(key,'{"broken"');
  const rover=launch(flight(),db);
  assert.equal(db.getItem(key+':damaged'),'{"broken"');
  ticks(rover,120,scan);
  close(rover.state.progress,.5);
  rover.step();
  assert.equal(rover.state.progress,0);
  ticks(rover,239,scan);
  assert.equal(rover.samples.length,0);
  rover.step(scan);
  assert.equal(rover.samples.length,1);
  assert.equal(rover.state.sampleSeq,1);
  assert.equal(rover.state.sampleKey,rover.samples[0].key);
  assert.ok(rover.state.sampled);
  assert.equal(rover.samples[0].tick,500+rover.state.tick);
  assert.deepEqual(rover.samples[0].normal,rover.state.normal);
  const writes=db.writes, first=rover.samples[0];
  ticks(rover,360,scan);
  assert.equal(db.writes,writes);
  assert.equal(rover.samples.length,1);
  ticks(rover,240,{...full,scan:true});
  assert.equal(rover.state.sampled,false);
  ticks(rover,120,scan);
  assert.equal(rover.samples.length,2);
  assert.notEqual(rover.samples[1].key,first.key);
  assert.deepEqual(rover.samples[0],first);
  assert.equal(db.getItem('astra:aurora:1'),'legacy');
  assert.deepEqual(createRover(bodies,()=>db).samples,rover.samples);
  rover.reset();
  assert.equal(rover.samples.length,2);
  const invalid=[null,{...first,normal:[1,1,1]},{...first,id:'hole'},{...first,tick:-1}];
  db.db.set(key,JSON.stringify([...invalid,{...first,detail:'<unsafe>'},first]));
  assert.deepEqual(createRover(bodies,()=>db).samples,[first]);
  for(const storage of [()=>{throw Error('offline');},()=>({getItem:()=>null,setItem:()=>{throw Error('quota');}})]) {
    const local=createRover(bodies,storage);
    local.deploy(flight());
    ticks(local,transferTicks);
    ticks(local,240,scan);
    assert.equal(local.persistent,false);
    assert.equal(local.samples.length,1);
    ticks(local,240,full);
    ticks(local,240,scan);
    assert.equal(local.samples.length,2);
  }
});

test('specimens merge between tabs, separate planets, and retain the latest 96 distinct sites',()=>{
  const db=store();
  const a=launch(flight('blue'),db),b=launch(flight('drift'),db);
  ticks(a,240,scan);
  ticks(b,240,scan);
  assert.deepEqual(b.samples.map(s=>s.id),['blue','drift']);
  for(let i=0;i<98;i++) {
    const angle=i*.04;
    a.reset();
    a.deploy(flight('blue',[Math.cos(angle),0,Math.sin(angle)],[0,1,0]));
    ticks(a,transferTicks);
    ticks(a,240,scan);
  }
  assert.equal(a.samples.length,96);
  assert.equal(new Set(a.samples.map(s=>s.key)).size,96);
  assert.ok(!a.samples.some(s=>s.key===b.samples[0].key || s.key===b.samples[1].key));
  assert.deepEqual(createRover(bodies,()=>db).samples,a.samples);
});

test('the bay motion is symmetric with smooth ramps and uniform rolling speed between them',()=>{
  close(transferTravel(-1),0);
  close(transferTravel(.28),0);
  close(transferTravel(.51),.5);
  close(transferTravel(.74),1);
  close(transferTravel(2),1);
  let last=0;
  for(let i=0;i<=100;i++) {
    const u=i/100,t=.28+.46*u,v=transferTravel(t);
    close(v+transferTravel(1.02-t),1,1e-12);
    if(i>0) assert.ok(v>last);
    if(i>15 && i<=85) close(v-last,.01/.85,1e-12);
    if(i===1 || i===100) assert.ok(v-last<.0001);
    last=v;
  }
});

test('E reverses an in-flight ramp at any tick and returns through exactly the same poses',()=>{
  for(const id of ['blue','drift']) for(const at of [1,90,142,187,273,371,450,503]) {
    const rover=createRover(bodies,()=>store());
    rover.deploy(flight(id));
    const s=rover.state, out=[];
    for(let j=0;j<at;j++) {
      out.push({normal:s.normal.slice(),forward:s.forward.slice(),wheel:s.wheel,range:s.range});
      rover.step({...full,turn:1,scan:true});
    }
    const pose=structuredClone(s);
    assert.equal(rover.dock(),true);
    assert.equal(s.phase,'dock');
    assert.equal(s.transfer,pose.transfer);
    assert.deepEqual(s.normal,pose.normal);
    assert.deepEqual(s.forward,pose.forward);
    for(let j=at-1;j>=0;j--) {
      const previous=s.range;
      const active=rover.step({...full,turn:1,brake:true,scan:true});
      assert.equal(active===null,j===0);
      assert.equal(s.phase,'dock');
      assert.equal(s.transfer,j/transferTicks);
      assert.deepEqual(s.normal,out[j].normal);
      assert.deepEqual(s.forward,out[j].forward);
      close(s.speed,(s.range-previous)*120);
      close(s.range,out[j].range);
      close(s.wheel,out[j].wheel);
      assert.ok(s.speed<=0);
    }
    close(s.range,0);
    close(s.distance,2*pose.range);
    close(s.wheel,0);
    assert.equal(rover.samples.length,0);
    assert.equal(rover.state,null);
  }
});

test('a held control cannot drive, rotate or collect through the launch handoff',()=>{
  const r=createRover(bodies,()=>store());
  r.deploy(flight());
  const input={...full,scan:true,turn:1};
  ticks(r,transferTicks,input);
  const s=r.state;
  assert.equal(s.phase,'drive');
  close(s.range,.09);
  const pose=s.normal.slice(), nose=s.forward.slice();
  ticks(r,300,input);
  assert.deepEqual(s.normal,pose);
  assert.deepEqual(s.forward,nose);
  assert.equal(s.progress,0);
  assert.equal(r.samples.length,0);
  r.step({turn:1,scan:true});
  r.step(input);
  assert.ok(s.speed>0);
  assert.equal(s.turn,0);
  assert.equal(s.progress,0);
  r.step();
  r.step(input);
  assert.equal(s.turn,1);
  assert.ok(s.progress>0);
});

test('nearby E steers around the rocket, lines up nose-out and reverses down the launch rail',()=>{
  for(const id of ['blue','drift']) {
    const r=launch(flight(id)),s=r.state;
    const stage=structuredClone(s), radius=body(id).radius;
    // Cross to the back of the landing pad without passing through it.
    ticks(r,88,{turn:1});
    ticks(r,90,{drive:1});
    ticks(r,70,braking);
    ticks(r,88,{turn:1});
    ticks(r,138,{drive:1});
    ticks(r,60,braking);
    assert.ok(dot(s.normal,s.bay)<0 && s.range<=cfg.quickRange);
    assert.equal(r.dock(),true);
    assert.equal(s.phase,'return');
    let pivot=0,drive=0;
    for(let k=0;k<1800 && s.phase==='return';k++) {
      const normal=s.normal.slice(),nose=s.forward.slice();
      r.step();
      valid(s);
      assert.equal(s.fade,0);
      assert.ok(s.range>=cfg.clearance-1e-9);
      const offset=norm(s.normal.map((v,j)=>v-normal[j]))*radius;
      assert.ok(offset<=cfg.boost/120+1e-9);
      assert.ok(dot(nose,s.forward)>Math.cos((cfg.turnRate+.1)/120));
      if(s.aligning) pivot++;
      if(s.speed>0) drive++;
    }
    assert.ok(pivot>0 && drive>0);
    assert.equal(s.phase,'dock');
    assert.deepEqual(s.normal,stage.normal);
    assert.deepEqual(s.forward,stage.forward);
    assert.deepEqual(s.right,stage.right);
    close(s.range,.09);
    const odo=s.distance, wheel=s.wheel;
    for(let i=1;i<=transferTicks;i++) {
      const p=r.step({...full,scan:true,turn:-1});
      assert.equal(p===null,i===transferTicks);
      assert.equal(s.phase,'dock');
      close(s.transfer,1-i/transferTicks);
      close(s.wheel,wheel-(.09-s.range)/cfg.wheelRadius);
      assert.ok(s.speed<=0 && dot(s.forward,s.bay)>.999);
      close(s.distance,odo+.09-s.range);
      assert.equal(s.progress,0);
    }
    assert.deepEqual(s.normal,s.home);
    close(s.range,0);
    assert.equal(r.state,null);
  }
});

test('far E and E during a return use one fully opaque cut and no fictitious mileage',()=>{
  for(const far of [true,false]) {
    const r=launch(),s=r.state,stage=structuredClone(s);
    ticks(r,far?620:90,full);
    assert.equal(s.range>cfg.quickRange,far);
    if(!far) {r.recall();ticks(r,10);assert.equal(s.phase,'return');}
    const start=structuredClone(s);
    assert.equal(r.dock(),true);
    assert.equal(s.phase,'recall');
    let black=0;
    for(let i=1;i<=72;i++) {
      r.step({...full,turn:1,scan:true});
      const pose=i<36?start:stage;
      assert.deepEqual(s.normal,pose.normal);
      assert.deepEqual(s.forward,pose.forward);
      assert.equal(s.phase,i===72?'dock':'recall');
      assert.equal(s.recallProgress,i/72);
      assert.equal(s.distance,start.distance);
      assert.equal(s.wheel,start.wheel);
      assert.equal(s.progress,0);
      if(s.fade===1) black++;
      if(i>=24 && i<=48) assert.equal(s.fade,1);
    }
    assert.ok(black>=24);
    assert.equal(s.fade,0);
    assert.equal(s.transfer,1);
    assert.equal(r.dock(),true);
    assert.equal(r.step(full),null);
    assert.equal(r.state,null);
  }
});

test('repeated E can skip either side of the quick-return fade without leaving stale controls',()=>{
  for(const tick of [0,12,36,61]) {
    const r=launch();
    ticks(r,620,full);
    assert.equal(r.dock(),true);
    ticks(r,tick);
    assert.equal(r.state.phase,'recall');
    assert.equal(r.dock(),true);
    assert.equal(r.step(full),null);
    assert.equal(r.state,null);
    assert.equal(r.dock(),false);
    assert.equal(r.deploy(flight()),true);
    ticks(r,transferTicks);
    assert.equal(r.state.phase,'drive');
    assert.equal(r.state.speed,0);
    assert.equal(r.state.fade,0);
    assert.equal(r.state.range,.09);
  }
});

test('a short straight excursion backs up to the ramp without a turnaround or overshoot',()=>{
  for(const id of ['blue','drift']) for(const frames of [1,9,37,77,110,127,151]) {
    const r=launch(flight(id)), s=r.state, forward=s.forward.slice();
    ticks(r,frames,{drive:1});
    ticks(r,55,braking);
    assert.ok(s.range>.09 && s.range<cfg.quickRange);
    assert.equal(r.dock(),true);
    let count=0;
    while(s.phase==='return' && count++<300) {
      const last=s.range;
      r.step();
      assert.ok(dot(forward,s.forward)>.998,'unnecessary turn');
      assert.ok(s.range>=.09-1e-10 && s.range<=last+1e-10,'overshoot');
      assert.ok(s.speed<=0);
    }
    assert.equal(s.phase,'dock');
    assert.equal(s.speed,0);
    close(s.range,.09);
  }
});

test('the final approach from an angle has no repeated corrective spins',()=>{
  for(const id of ['blue','drift']) for(const angle of [7,31,63,97,129,171]) {
    const r=launch(flight(id)), s=r.state;
    ticks(r,angle,{turn:1});
    ticks(r,107,{drive:1});
    ticks(r,40,braking);
    assert.ok(r.recall());
    let turns=0,k=0;
    const previous=s.forward.slice();
    while(s.phase==='return' && k++<1800) {
      r.step();
      const displacement=norm(previous.map((v,i)=>v-s.forward[i]));
      turns+=2*Math.asin(.5*displacement);
      previous.splice(0,3,...s.forward);
    }
    assert.equal(s.phase,'dock');
    assert.ok(turns<2*Math.PI+.15,id+' turned '+turns+' radians');
  }
});
