// Black-box numerical tests. The adapter must call the same modules used in game.
import assert from 'node:assert/strict';
const close=(x,y,eps,why)=>assert(Number.isFinite(x)&&Math.abs(x-y)<=eps,why+': '+x+' vs '+y);
const vec=(a,b,eps,why)=>{assert.equal(a.length,3); b.forEach((v,i)=>close(a[i],v,eps,why+'['+i+']'))};
const idle=()=>({});
const makeOptions=()=>({position:[0,0,0],velocity:[0,0,0],bodies:[],thrustAccel:2,stepHz:120,seed:12345});
function snap(s){
  const state=structuredClone(s.snapshot());
  assert(Number.isSafeInteger(state.tick),'missing integer tick');
  for(const k of ['position','velocity','forward']){
    assert.equal(state[k]?.length,3,'missing vector '+k);
    assert([...state[k]].every(Number.isFinite),'non-finite '+k);
  }
  close(Math.hypot(...state.forward),1,1e-6,'heading length');
  return state;
}
function run(session,hz,seconds,cmd=idle){
  const from=snap(session).tick;
  for(let f=0;f<hz*seconds;f++)session.advance(1/hz,cmd);
  const end=snap(session);
  assert.equal(end.tick,from+120*seconds,'wrong tick count at '+hz+' Hz');
  return end;
}
export function verifyFlight(createFlightSession){
  assert.equal(typeof createFlightSession,'function','export createFlightSession from flight-adapter');
  const start=(extra={})=>createFlightSession({...makeOptions(),...extra});
  const coast=start({position:[1,2,3],velocity:[2,-1,0.5]});
  assert.equal(snap(coast).tick,0);
  vec(snap(coast).forward,[0,0,-1],1e-6,'initial heading');
  const a=run(coast,60,3);
  vec(a.position,[7,-1,4.5],1e-6,'force-free coast');
  vec(a.velocity,[2,-1,0.5],1e-6,'velocity on coast');
  const ship=start();
  const thrust=run(ship,60,1,()=>({throttle:1}));
  vec(thrust.velocity,[0,0,-2],1e-5,'forward thrust');
  vec(run(ship,60,2).velocity,thrust.velocity,1e-6,'release preserves velocity');
  const turn=start();
  const pitched=run(turn,60,1,()=>({pitch:0.5}));
  assert(pitched.forward[1]>.01,'pitch must lift the nose');
  vec(pitched.velocity,[0,0,0],1e-6,'turning alone adds no velocity');
  const climbing=run(turn,60,1,()=>({throttle:1}));
  assert(climbing.position[1]>.01&&climbing.velocity[1]>.01,'cannot leave original XZ plane');
  const yawed=run(start(),60,1,()=>({yaw:.5}));
  assert(Math.abs(yawed.forward[0])>.01,'yaw must change heading');
  const input=k=>({throttle:k<155?.8:0,yaw:k>=21&&k<93?.35:0,pitch:k>=73&&k<180?.4:0});
  const gravity={position:[10,0,0],velocity:[0,0,-1],bodies:[{position:[0,0,0],mu:10}]};
  const checkGravity=run(start(gravity),60,1);
  assert(checkGravity.velocity[0]<-.09,'gravity must pull toward source');
  const states=[30,60,120].map(rate=>run(start(structuredClone(gravity)),rate,5,input));
  for(const state of states.slice(1)){
    for(const k of ['position','velocity','forward'])vec(state[k],states[0][k],1e-6,'rate invariance '+k);
  }
  const watch=start();
  const first=snap(watch);
  const after=run(watch,60,1,()=>({lookX:.7,lookY:-.6}));
  for(const k of ['position','velocity','forward'])vec(after[k],first[k],1e-6,'camera independent '+k);
  console.log('OK coast, thrust, release, pitch, yaw, 3D, gravity, 30/60/120 Hz, look-only invariance');
}
