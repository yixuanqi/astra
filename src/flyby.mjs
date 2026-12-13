import {bodies,layoutId} from './catalog.mjs';
import {flightConfig as cfg} from './tuning.mjs';
import {createGravity} from './orbit.mjs';

// N2 observes the coast in the simulation's 120 Hz clock. All angles exposed
// to the display are in degrees. Samples remain in absolute world coordinates.
const Hz=cfg.stepHz, duration=40*Hz;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const size=a=>Math.sqrt(dot(a,a));
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,dot(a,b)/(size(a)*size(b)))))*180/Math.PI;
const sample=s=>({position:s.position.slice(),velocity:s.velocity.slice(),tick:s.tick});
const close=(a,b)=>a&&b&&a.tick===b.tick&&['position','velocity'].every(k=>
  vector(a[k])&&vector(b[k])&&size(sub(a[k],b[k]))<1e-6);
const summary=p=>p&&[p.turn,p.height,p.time].every(Number.isFinite)&&
    p.turn>=8&&p.turn<=180&&p.height>=1&&p.height<=8&&p.time>0&&p.time<=40&&
    vector(p.direction)&&Math.abs(size(p.direction)-1)<1e-6 ?
    {turn:p.turn,height:p.height,time:p.time,direction:p.direction.slice()}:null;

// Codes belong to the current plan only. Neither failed passes nor their
// labels are research evidence. Natural passes never publish these to the HUD.
const failures=Object.freeze({
  speed:'入射过快，请提前减速',
  low:'近点过低，改选高掠',
  high:'近点过高，改选低掠',
  turn:'偏转不足 8°，试试低掠',
  timeout:'40 秒内未离场，请重选航线',
  entry:'离星过近，拉高到 15 u 再试',
  blocked:'航路被遮挡，请绕行',
  far:'航程过远，请先接近目标',
  ground:'请先离开地表',
  locked:'需要引力助航设备',
  thrust:'推力介入，掠行已中断',
  brake:'制动接管，掠行已中断',
  abort:'已主动结束掠行',
  rescue:'救援中断掠行，请重新选线',
  reset:'航迹重置，请重新选线',
  lost:'入射轨迹已偏离，请重选航线',
});
export const flybyFailureText=code=>Object.hasOwn(failures,code)?failures[code]:'';
const failure=code=>({code,reason:flybyFailureText(code)});

// Latch the first failure until a fresh plan takes ownership. In particular,
// a held brake and the panel closing must not mask a preceding rescue.
export function failFlyby(s,code){
  if(s.flybyPhase==='done'||s.flybyPhase==='cancelled')return false;
  s.flybyFailure=code;
  s.flybyPhase='cancelled';
  s.flybyExpected=s.flybyTrace=null;
  return false;
}

// Retain endpoints and the exact closest approach even for a short pass.
// Up to 59 regular samples + three fixed samples fit in the archive.
export function createRecorder(body,pending={}) {
  let {entry,peri,minimum,initial,plan,points,lastTick,blocked=false,failureCode=''}=pending;
  // A forecast can begin partway through a pass. Give it private samples;
  // it may predict the end state but can never award the real measurement.
  function fork(){
    return createRecorder(body,structuredClone({entry,peri,minimum,initial,plan,points,lastTick,blocked,failureCode}));
  }
  function reset(){entry=peri=points=plan=null;blocked=false;failureCode=''}
  function reject(code){reset();failureCode=code}
  // J or a rescue cannot immediately restart the same interrupted arc
  // while the ship is still inside the inbound measurement window.
  function interrupt(){reset();blocked=true}
  function observe(s,planned=null) {
    if(entry&&s.tick!==lastTick+1)return reject('lost');
    lastTick=s.tick;
    const p=s.position,c=body.position;
    const x=p[0]-c[0],y=p[1]-c[1],z=p[2]-c[2],d=x*x+y*y+z*z;
    if(!entry&&d>(body.radius+22)**2){blocked=false;return}
    if(blocked)return;
    const inbound=x*s.velocity[0]+y*s.velocity[1]+z*s.velocity[2]<0;
    if(!entry){
      if(!inbound||d<(body.radius+15)**2||size(s.velocity)<1e-6)return;
      failureCode='';
      entry=peri=sample(s);initial=minimum=d;plan=summary(planned);points=[entry];return;
    }
    const elapsed=s.tick-entry.tick;
    if(elapsed>duration)return reject('timeout');
    if(d<(body.radius+1)**2)return reject('low');
    if(d<minimum){
      minimum=d;
      // Update in place while inbound, including the step just past zero.
      if(peri===entry)peri=sample(s);
      peri.tick=s.tick;
      for(let j=0;j<3;j++){
        peri.position[j]=p[j];peri.velocity[j]=s.velocity[j];
      }
    }
    if(d>=initial&&!inbound){
      const turn=angle(entry.velocity,s.velocity),height=Math.sqrt(minimum)-body.radius;
      if(!Number.isFinite(turn)||peri===entry||peri.tick>=s.tick)return reject('lost');
      if(height>8)return reject('high');
      if(turn<8)return reject('turn');
      const exit=sample(s);
      points.push(exit);
      if(!points.some(q=>q.tick===peri.tick))points.push(peri);
      const trace=points.sort((a,b)=>a.tick-b.tick).map(q=>q.position);
      // The predicted direction is optional context, never an award
      // condition. Replaying a saved coast also recomputes this angle.
      const exitError=plan?angle(plan.direction,exit.velocity):null;
      const result={tech:'N2',id:body.id,tick:s.tick,layoutId,entry,peri,exit,turn,height,
        time:elapsed/Hz,trace,planned:plan,exitError};
      reset();
      return result;
    }
    if(elapsed%80===0)points.push(sample(s));
  }
  return {observe,reset,fork,interrupt,get active(){return !!entry},get failure(){return failureCode}};
}

const source=bodies.find(b=>b.id==='rings');
const gravity=createGravity(bodies);
// Only vacuum coasts with h >= 1 qualify. There is no wind or drag above
// this height within 31 u of the rings. Recompute every gravity kick for the
// installed layout. The persisted path and derived numbers cannot mint TP.
export function flybyMeasurement(r){
  if(!source||r?.id!=='rings'||r.layoutId!==layoutId||r.tick!==r.exit?.tick)return null;
  for(const q of [r.entry,r.peri,r.exit]){
    if(!q||!Number.isSafeInteger(q.tick)||q.tick<0||!vector(q.position)||!vector(q.velocity)||
       size(q.velocity)>cfg.cruiseSpeed)return null;
  }
  if(!(r.entry.tick<r.peri.tick&&r.peri.tick<r.tick&&r.tick-r.entry.tick<=duration))return null;
  const s=sample(r.entry), recorder=createRecorder(source),a=[0,0,0],dt=1/Hz;
  recorder.observe(s,r.planned);
  while(recorder.active&&s.tick<r.tick){
    s.tick++;
    gravity(s.position,a);
    for(let i=0;i<3;i++){
      s.velocity[i]+=a[i]*(dt/2);
      s.position[i]+=s.velocity[i]*dt;
    }
    gravity(s.position,a);
    for(let i=0;i<3;i++)s.velocity[i]+=a[i]*(dt/2);
    const result=recorder.observe(s,r.planned);
    if(result)return close(result.peri,r.peri)&&close(result.exit,r.exit)?result:null;
  }
  return null;
}

// The approach line misses the centre by about 13 u. Once slow enough,
// match the incoming leg of a two-body conic with the chosen periapsis.
// Both the preview and the real ship then coast in the full gravity field.
const unit=v=>v.map(x=>x/size(v));
const project=(v,n)=>v.map((x,i)=>x-dot(v,n)*n[i]);
const gate=28.3;
const lifted=6.1,near=1.4;

function makePlan(s,body,index,target,height,token) {
  const f=unit(sub(body.position,s.position));
  const goal=target??index.get('ochre')?.position;
  let side=goal?project(sub(goal,body.position),f):[0,0,0];
  if(size(side)<1e-6) side=project(Math.abs(f[1])<.95?[0,1,0]:[1,0,0],f);
  side=unit(side);
  const aim=body.position.map((x,i)=>x-12.9*side[i]);
  return {id:body.id,kind:'flyby',direction:1,epoch:s.inputEpoch,token,height,aim,side};
}

function correction(s,b,plan,gravity,thrust,n,t) {
  const p=s.position,v=s.velocity;
  for(let i=0;i<3;i++)n[i]=p[i]-b.position[i];
  const r=size(n);
  if(r<b.radius+15){
    // At this radius an inbound ship faster than the nominal coasting
    // solution ran out of room to slow down before the recording window.
    const speed2=4+2*b.mu*(1/r-1/gate);
    return dot(n,v)<0 && dot(v,v)>speed2+.01?'speed':'entry';
  }
  if(r>32.5){
    const speed=Math.min(.75*cfg.cruiseSpeed,Math.sqrt(4+cfg.cruiseAccel*(r-32.5)));
    for(let i=0;i<3;i++) t[i]=plan.aim[i]-p[i];
    const gain=speed/size(t);
    gravity(p,thrust);
    for(let i=0;i<3;i++)thrust[i]=7*(t[i]*gain-v[i])-thrust[i];
  }else{
    // Energy and angular momentum at the reference sphere specify a
    // velocity at *this* radius. The engine only corrects the difference.
    for(let i=0;i<3;i++) n[i]/=r;
    const vertical=dot(n,plan.side);
    for(let i=0;i<3;i++) t[i]=vertical*n[i]-plan.side[i];
    const len=size(t);
    if(len<1e-6)return 'lost';
    const rp=b.radius+plan.height;
    const tangent=rp/r*Math.sqrt(4+2*b.mu*(1/rp-1/gate));
    const radial=-Math.sqrt(Math.max(0,4+2*b.mu*(1/r-1/gate)-tangent*tangent));
    for(let i=0;i<3;i++)thrust[i]=7*(n[i]*radial+t[i]*tangent/len-v[i]);
    if(r<=gate&&size(thrust)<.012)return 'coast';
  }
  const ratio=cfg.cruiseAccel/Math.max(cfg.cruiseAccel,size(thrust));
  for(let i=0;i<3;i++)thrust[i]*=ratio;
  return 'approach';
}

export function createFlybySystem(index,move,gravity) {
  const b=index.get('rings');
  if(!b||!b.radius||!b.mu)return null;
  const n=[0,0,0],t=[0,0,0];
  let sequence=0;
  function drive(s,command,refresh=false){
    const plan=command.maneuver;
    if(plan?.kind!=='flyby'||plan.id!==b.id||s.landed||s.sliding||
       !Number.isSafeInteger(plan.token)||!vector(plan.aim)||!vector(plan.side)||
       ![near,lifted].includes(plan.height))return false;
    if(plan.token!==s.flybyToken){
      s.flybyToken=plan.token;
      s.flybyPhase=s.flybyFailure='';s.burnTicks=0;
      s.flybyExpected=s.flybyTrace=null;
    }
    if(command.brake||command.slow)return failFlyby(s,'brake');
    if(command.throttle||command.strafe||command.lift||command.cruise)return failFlyby(s,'thrust');
    if(!command.burn||command.mode==='manual'||s.flybyPhase==='done'||
       s.flybyPhase==='coast'||s.flybyPhase==='cancelled')return false;
    // Run once on each rising edge of G. The operator may have coasted
    // since opening the planner. Never modify its shared command object,
    // even when the caller is a speculative sim.predict() session.
    if(refresh&&!s.flybyExpected){
      const start=sample(s);
      start.tick--; // step() has already advanced the clock, but not the ship.
      const arc=preview(begin(start,{...plan},null,s.burnTicks));
      if(!arc.maneuver)return failFlyby(s,arc.code);
      s.flybyExpected={...arc.maneuver.planned,tick:start.tick};
      s.flybyTrace=arc.trace;
    }
    const phase=++s.burnTicks>150*Hz?'far':correction(s,b,plan,gravity,s.engine,n,t);
    if(phase==='approach'){s.flybyPhase=phase;return true}
    s.engine.fill(0);
    if(phase!=='coast')return failFlyby(s,phase);
    s.flybyPhase=phase;
    return false;
  }
  function begin(state,plan,target,burnTicks=0) {
    const s={...sample(state),engine:[0,0,0],flybyToken:plan.token,burnTicks};
    const command={maneuver:plan,mode:'guided',burn:true};
    return {tick:state.tick,s,command,plan,target,recorder:createRecorder(b),cut:null};
  }
  // Keep the hot loop synchronous. A menu search can suspend between full
  // physics steps, retaining its own path, recorder and command. A real burn
  // and sim.predict always run a complete leg without yielding or reading time.
  function preview(task,batch=Infinity) {
    const {s,command,plan,target,recorder,tick}=task;
    const limit=tick+190*Hz,end=Math.min(limit,s.tick+batch);
    while(s.tick<end){
      s.tick++;
      s.piloting=drive(s,command);
      if(s.flybyPhase==='cancelled')return failure(s.flybyFailure);
      const hit=move(s);
      if(hit)return failure(hit.id===b.id?'low':'blocked');
      if(s.piloting)continue;
      task.cut??=s.tick;
      const r=recorder.observe(s);
      if(r){
        plan.planned=summary({...r,direction:unit(r.exit.velocity)});
        plan.trace=r.trace;
        const [x,y,z]=sub(r.entry.position,b.position),[u,v,w]=r.entry.velocity;
        const momentum=[y*w-z*v,z*u-x*w,x*v-y*u];
        plan.direction=dot(momentum,b.axis??[0,1,0])>=0?1:-1;
        const error=target&&size(sub(target,r.exit.position))>1e-6?
          angle(r.exit.velocity,sub(target,r.exit.position)):null;
        return {maneuver:plan,turn:r.turn,height:r.height,time:r.time,trace:r.trace,
          entry:r.entry,peri:r.peri,exit:r.exit,error,approach:(task.cut-1-tick)/Hz};
      }
      if(!recorder.active)return failure(recorder.failure||'lost');
    }
    if(s.tick>=limit)return failure(task.cut?'timeout':'far');
  }
  function* search(s,target,batch) {
    const arcs=[];
    if(s.landed||s.sliding)return {arcs,...failure('ground')};
    const distance=size(sub(s.position,b.position));
    if(distance<b.radius+15)return {arcs,...failure('entry')};
    if(distance>3200)return {arcs,...failure('far')};
    if(!vector(target)||size(sub(target,b.position))<1e-6)target=null;
    let code='';
    for(const height of [near,lifted]){
      const plan=makePlan(s,b,index,target,height,++sequence);
      const task=begin(s,plan,target);
      let result;
      while(!(result=preview(task,batch)))yield;
      if(result.code)code=result.code;
      else arcs.push(result);
    }
    return {arcs,...failure(code)};
  }
  function options(s,target){
    return search(s,target,Infinity).next().value;
  }
  const yieldToBrowser=()=>globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0));
  async function optionsAsync(s,target,{cancelled=()=>false,yieldTask=yieldToBrowser}={}){
    const start={...sample(s),landed:s.landed,sliding:s.sliding,inputEpoch:s.inputEpoch};
    const job=search(start,vector(target)?target.slice():null,128);
    let deadline=performance.now()+6;
    while(!cancelled()&&s.tick===start.tick&&s.inputEpoch===start.inputEpoch){
      const step=job.next();
      if(step.done)return step.value;
      if(performance.now()>=deadline){
        await yieldTask();
        deadline=performance.now()+6;
      }
    }
    return null;
  }
  return {drive,options,optionsAsync,recorder:createRecorder(b)};
}
