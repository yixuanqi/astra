import {flightGalaxy} from './catalog.mjs';
import {flightConfig} from './tuning.mjs';

// The instrument knows the mapped centre and reference radius only. Its
// estimates never see the pilot's target speed or the catalogue mass.
export const orbitTargets=Object.freeze(['gold','shoal','diamond']);
const targets=flightGalaxy.filter(b=>orbitTargets.includes(b.id))
  .map(({id,position,radius})=>({id,position,radius}));
const hz=flightConfig.stepHz;
const offsets=[0,1,hz/2,hz,1.5*hz,2*hz,2.5*hz,3*hz];
const span=offsets.at(-1),capacity=span+1;
const freeze=Object.freeze;
const diff=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm=v=>Math.hypot(...v);
const triple=v=>Array.isArray(v)&&v.length===3&&Number.isFinite(v[0])&&Number.isFinite(v[1])&&Number.isFinite(v[2]);
const fields=(o,names)=>o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===names.length&&names.every(name=>Object.hasOwn(o,name));
const validTick=t=>Number.isSafeInteger(t)&&t>=0;

function inShell(b,p){
  const x=p[0]-b.position[0],y=p[1]-b.position[1],z=p[2]-b.position[2];
  const r2=x*x+y*y+z*z;
  return r2>=(b.radius+.9)**2&&r2<=(b.radius+12.1)**2;
}

function component(b,f){
  const p=diff(f.position,b.position),r=norm(p);
  const radial=dot(p,f.velocity)/r;
  const speed=norm(f.velocity.map((x,i)=>x-radial*p[i]/r));
  return {r,speed,radial,estimate:r*speed**2};
}

// Invert the two half-kicks between the first two adjacent *observed*
// velocities. This independent check can distinguish a circular arc from
// the almost transverse velocity at the apsis of an eccentric orbit.
function observedPull(b,[first,next]){
  const p=diff(first.position,b.position),q=diff(next.position,b.position);
  const r3=norm(p)**3,s3=norm(q)**3;
  const axis=p.map((x,i)=>x/r3+q[i]/s3);
  return -2*hz*dot(diff(next.velocity,first.velocity),axis)/dot(axis,axis);
}

// Replay all 360 steps against the inferred force, checking every retained
// measurement. A single checkpoint with altered position, velocity or
// timing cannot stand in for a continuous, unpowered arc.
function coherent(b,frames,pull){
  const p=[...frames[0].position],v=[...frames[0].velocity];
  const dt=1/hz;
  function kick(){
    const x=b.position[0]-p[0],y=b.position[1]-p[1],z=b.position[2]-p[2];
    const d2=x*x+y*y+z*z,k=pull/(d2*Math.sqrt(d2))*(dt/2);
    v[0]+=x*k;v[1]+=y*k;v[2]+=z*k;
  }
  for(let i=1,next=1;i<=span;i++){
    kick();
    for(let j=0;j<3;j++)p[j]+=v[j]*dt;
    if(!inShell(b,p))return false;
    kick();
    if(i===offsets[next]){
      const f=frames[next++];
      if(!(norm(diff(p,f.position))<=1e-7&&norm(diff(v,f.velocity))<=1e-8))return false;
    }
  }
  return true;
}

function analyse(b,frames){
  const pull=observedPull(b,frames);
  if(!(pull>0&&Number.isFinite(pull)&&coherent(b,frames,pull)))
    return {message:'轨迹受扰或读数不连续，请关闭机动，在近圆轨道上重新滑行 3 秒。'};
  const arc=frames.filter((_,i)=>i!==1).map(f=>component(b,f));
  const p=diff(frames[0].position,b.position),q=diff(frames.at(-1).position,b.position);
  if(dot(p,q)>norm(p)*norm(q)*Math.cos(.04))
    return {message:'滑行弧段过短，建议在 4 u 或 12 u 稳定环绕后重测。'};
  const {r,speed}=arc[3],radius=b.radius;
  const radii=arc.map(m=>m.r),drift=(Math.max(...radii)-Math.min(...radii))/r;
  const mu=arc.map(m=>m.estimate).sort((a,b)=>a-b)[3],error=Math.abs(mu/pull-1);
  if(error>.01||drift>.01||arc.some(m=>Math.hypot(m.estimate/pull-1,m.r*m.speed*m.radial/pull)>.01))
    return {message:'轨道偏心或半径变化过大。调至稳定环绕后松开推力，滑行 3 秒再测。'};
  return {result:freeze({id:b.id,tick:frames.at(-1).tick,radius,r,height:r-radius,
    speed,mu,density:mu/radius**3,error,drift})};
}

export function measureOrbit(raw){
  if(!fields(raw,['v','id','frames'])||raw.v!==1)return null;
  const b=targets.find(b=>b.id===raw.id),frames=raw.frames;
  if(!b||!Array.isArray(frames)||frames.length!==offsets.length)return null;
  for(let i=0;i<frames.length;i++){
    const f=frames[i];
    if(!fields(f,['tick','position','velocity'])||!validTick(f.tick)||f.tick!==frames[0].tick+offsets[i]||
       !triple(f.position)||!triple(f.velocity)||!inShell(b,f.position)||norm(f.velocity)>flightConfig.cruiseSpeed)return null;
  }
  return analyse(b,frames).result??null;
}

export function compareOrbit(first,second){
  const a=measureOrbit(first),b=measureOrbit(second);
  if(!a||!b)return {ok:false,message:'需两段有效滑行记录。建议分别选择 4 u、12 u。'};
  if(a.id!==b.id)return {ok:false,message:'需在同一天体变更轨道高度后复测。'};
  if(Math.abs(a.height-b.height)<2)return {ok:false,message:'两次轨道高度应相差至少 2 u。'};
  const mu=(a.mu+b.mu)/2,error=Math.abs(a.mu-b.mu)/mu;
  if(error>.01)return {ok:false,message:'两次估值相差超过 1%，请重测受扰的弧段。'};
  return {ok:true,mu,error,density:mu/a.radius**3,message:'双高度测量吻合。平均密度无法单独确定内部成分。'};
}

// Feed only committed simulation ticks, never predictions. The ring
// buffer is transient and allocation-free in flight. capture() can
// inspect the paused state without advancing the clock or saving data.
export function createOrbitRecorder(){
  const buffer=new Float64Array(capacity*6);
  let last=-1,count=0,target=null,recoveries=-1;
  function observe(s){
    if(!validTick(s?.tick)||!triple(s.position)||!triple(s.velocity)||!triple(s.engine)||
       s.landed||s.sliding||s.recoveryFailed||s.transit||s.transitRelease||
       s.piloting||s.braking||s.slowing||s.throttle||s.strafe||s.lift||dot(s.engine,s.engine)!==0){
      count=0;return;
    }
    let b;
    for(const candidate of targets)if(inShell(candidate,s.position)){b=candidate;break}
    if(!b){count=0;return}
    const j=(s.tick%capacity)*6;
    if(count&&s.tick===last&&b===target&&s.recoveries===recoveries){
      for(let i=0;i<3;i++){
        if(buffer[j+i]!==s.position[i]||buffer[j+3+i]!==s.velocity[i])count=0;
      }
      if(count)return;
    }
    if(s.tick!==last+1||b!==target||s.recoveries!==recoveries)count=0;
    target=b;last=s.tick;recoveries=s.recoveries;
    count=Math.min(capacity,count+1);
    buffer.set(s.position,j);
    buffer.set(s.velocity,j+3);
  }
  function capture(id,s){
    const fail=message=>({ok:false,message,record:null});
    if(s!==undefined)observe(s);
    const b=targets.find(b=>b.id===id);
    if(!b||s&&(!triple(s.position)||!inShell(b,s.position)||s.landed||s.sliding)||count&&target!==b)
      return fail('请在目标天体上空稳定环绕，建议高度 4 u 或 12 u。');
    if(!count)return fail('请关闭自动机动，松开推力和制动，再滑行 3 秒。');
    if(count<capacity)return fail('还需无推力滑行 '+(Math.ceil((capacity-count)*10/hz)/10).toFixed(1)+' 秒。');
    const frames=freeze(offsets.map(offset=>{
      const tick=last-span+offset,j=(tick%capacity)*6;
      const vector=i=>freeze([buffer[i],buffer[i+1],buffer[i+2]]);
      return freeze({tick,position:vector(j),velocity:vector(j+3)});
    }));
    const {result,message}=analyse(b,frames);
    if(!result)return fail(message);
    return {ok:true,message:'已取得 3 秒无推力滑行记录。',record:freeze({v:1,id,frames})};
  }
  return {observe,capture};
}
