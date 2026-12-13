import {rockAxis,rockRadius,rockSamples,rockField,canyonHome,outcrop} from './rock.mjs';
import {flightConfig} from './tuning.mjs';
import {eachFormation} from './landforms.mjs';
import {bayReading,echoBayNormal} from './echo-bay.mjs';
import {diveConfig,diveCommand,advanceDive,surfaceForReturn} from './dive.mjs';

// All lengths in u, speeds in u/s. A rover consumes exactly one flight tick
// per step, independently of the camera, render quality and display rate.
export const roverConfig=Object.freeze({
  transferSeconds:4.2, travelStart:.28, travelEnd:.74, rolloutRange:.09,
  clearance:.04, quickRange:.45, fadeSeconds:.6,
  footprint:.013, lookAhead:.34, wheelRadius:.0045, scanSeconds:2, sampleSpacing:.2, sampleLimit:96,
  speed:.23, boost:.60, reverse:.65, brake:1.2, turnRate:2.15,
  waterAccel:.42, iceAccel:.32, waterDrag:.27, iceDrag:.095,
});
const cfg=roverConfig, hz=flightConfig.stepHz, dt=1/hz, degrees=180/Math.PI;
const transferTicks=Math.round(cfg.transferSeconds*hz), fadeTicks=Math.round(cfg.fadeSeconds*hz);
const key='astra:specimens:1';

// Integral of smoothstep velocity over each 15% ramp. The central 70%
// rolls at a constant speed. At either end both speed and acceleration
// vanish, so reversing the bay animation can reuse the same position.
export function transferTravel(t) {
  if(t<=cfg.travelStart) return 0;
  if(t>=cfg.travelEnd) return 1;
  const u=(t-cfg.travelStart)/(cfg.travelEnd-cfg.travelStart), ramp=.15;
  const x=Math.min(u,1-u)/ramp;
  if(x<1) {
    const arc=ramp*x*x*x*(1-.5*x)/(1-ramp);
    return u<.5?arc:1-arc;
  }
  return (u-.5*ramp)/(1-ramp);
}
const clamp=x=>Math.max(-1,Math.min(1,x));
const input=x=>Number.isFinite(x)?clamp(x):0;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const xyz=p=>p?.isVector3?[p.x,p.y,p.z]:p;
function normalize(v) {
  const m=Math.hypot(v[0],v[1],v[2]);
  if(m>0) for(let j=0;j<3;j++) v[j]/=m;
  return v;
}
function cross(a,b,out=[]) {
  out[0]=a[1]*b[2]-a[2]*b[1];
  out[1]=a[2]*b[0]-a[0]*b[2];
  out[2]=a[0]*b[1]-a[1]*b[0];
  return out;
}

// Shared with the parked rocket. Project once, then parallel-transport
// the heading along the surface so a pole never causes a heading flip.
export function surfaceHeading(normal,forward,out=[]) {
  const n=xyz(normal), f=xyz(forward) ?? [0,0,-1];
  const d=dot(n,f);
  for(let j=0;j<3;j++) out[j]=f[j]-n[j]*d;
  if(!(dot(out,out)>1e-12)) {
    const axis=Math.abs(n[2])<.85?[0,0,-1]:[1,0,0], along=dot(n,axis);
    for(let j=0;j<3;j++) out[j]=axis[j]-n[j]*along;
  }
  return normalize(out);
}

// At the narrow canyon mouth align the landing rail with the wash. Flight
// attitude varies with the approach even at exactly the same touchdown site.
export function bayHeading(id,home,heading,out) {
  const aligned=id==='ochre' && dot(home,canyonHome)>1-.5*(.04/rockRadius)**2;
  return surfaceHeading(home,aligned?outcrop:heading,out);
}

function geography(radius,axis) {
  const north=normalize(axis), meridian=surfaceHeading(north,[0,0,1]);
  return {radius,north,meridian,east:normalize(cross(north,meridian))};
}
// Same polar axes and light source as the planetary surface shaders.
const geo={blue:geography(10,[.19,1,-.21]),drift:geography(6.5,[.32,1,.24]),
  ochre:geography(rockRadius,[...rockAxis])};
const localWater={};
const sun=normalize([.86,.51,-.34]);
const sea=[
  ['深洋盆地','深层水样','声呐回波微弱，探针下方的水层还在加深。'],
  ['冷流带','上涌冷水','冷流把深处的细小颗粒带到了海面。'],
  ['潮汐海原','表层海水','长涌下方有一道薄薄的淡水层。'],
  ['碧光浅海','荧光微粒','扰动水样时，悬浮微粒发出短暂的青光。'],
  ['盐沫滩','海盐晶粒','浪沫退去后，盐晶留在取样器内壁。'],
];
const ice=[
  ['蓝冰原','透明冰芯','冰芯里几乎看不到气泡，蓝光能穿透很深。'],
  ['裂隙带','含盐坚冰','细裂纹中夹着一层富盐的暗色颗粒。'],
  ['霜原','层状霜晶','交替的明暗纹层记录着多次凝霜。'],
  ['晶脉丘','针状冰晶','透亮晶针沿同一方向生长，折射出细长光带。'],
  ['风积雪脊','疏松雪粒','迎风面上的细雪压实成了薄壳。'],
];

export function surfaceNormal(id,lat,lon,out=[]) {
  const g=geo[id], a=lat/degrees, b=lon/degrees;
  const north=Math.sin(a), east=Math.cos(a)*Math.sin(b), zero=Math.cos(a)*Math.cos(b);
  for(let i=0;i<3;i++) out[i]=north*g.north[i]+east*g.east[i]+zero*g.meridian[i];
  return normalize(out);
}

// A continuous field in body-fixed XYZ, without a longitude seam. The
// scenery and sampler query the same two scales, even across the poles.
export function surfaceField(id,normal,out={}) {
  const n=xyz(normal), g=geo[id];
  const x=n[0]*g.radius,y=n[1]*g.radius,z=n[2]*g.radius;
  const wide=.5+.23*Math.sin(.7*x+.56*z+.55*Math.sin(.9*y))+
    .16*Math.cos(1.4*y+.38*x)+.11*Math.sin(.65*z-1.3*y);
  const local=.5+.24*Math.sin(11*x+9*z+Math.sin(12*y))+
    .17*Math.cos(18*y-14*x)+.09*Math.sin(23*z+2.4*x);
  const v=.62*wide+.38*local;
  const zone=v<.34?0:v<.48?1:v<.62?2:v<.74?3:4;
  out.wide=wide;
  out.local=local;
  out.value=v;
  out.zone=zone;
  return id==='ochre'?rockField(n,out):out;
}
export function surfaceRegion(id,normal,out={}) {
  const n=xyz(normal), g=geo[id], water=id==='blue';
  const {value:v,zone,local}=surfaceField(id,n,out);
  const lat=clamp(dot(n,g.north)), east=dot(n,g.east), meridian=dot(n,g.meridian);
  const solar=dot(n,sun), polar=Math.abs(lat);
  out.water=water;
  out.lat=Math.asin(lat)*degrees;
  out.lon=Math.abs(east)+Math.abs(meridian)<1e-12?0:Math.atan2(east,meridian)*degrees;
  const region=(water?sea:id==='ochre'?rockSamples:ice)[zone];
  out.site=region[0];
  out.material=region[1];
  out.detail=region[2];
  if(id==='ochre'){
    const temp=-18+65*solar-18*polar+6*(local-.5);
    out.reading='岩温 '+temp.toFixed(1)+' °C · '+(zone===4?'富石英':'粒径 '+(.1+local**2*6).toFixed(1)+' mm');
  } else if(water) {
    const plume=dot(n,echoBayNormal)>.994 ? bayReading(n,localWater).current : 0;
    const temp=Math.max(-1.8,21-22*polar*polar+6*solar+5*(v-.5)-5.3*plume);
    const salt=27+11*v+3*local;
    out.reading='水温 '+temp.toFixed(1)+' °C · 盐度 '+salt.toFixed(1)+'‰';
    if(plume>.58)out.detail+=' 这里的上涌流带来了更冷的水。';
    if(polar>.9) {
      out.site='极地浮冰海';
      out.material='融冰水';
      out.detail='浮冰下的低盐水与下方海水之间有清晰的分界。';
    }
  } else {
    const temp=-82+24*solar-13*polar+8*(v-.5);
    const thickness=4+29*v+8*local;
    out.thickness=thickness;
    out.reading='冰温 '+temp.toFixed(1)+' °C · 冰厚 '+thickness.toFixed(1)+' m';
    if(Math.abs(polar-.78)<.035) {
      out.site='极光雪带';
      out.material='带电霜尘';
      out.detail='细尘附着在探针两极，正上方的磁场信号很强。';
    }
  }
  return out;
}

function specimen(id,normal,tick) {
  const {lat,lon,site,material,detail,reading}=surfaceRegion(id,normal);
  const key=id+'/'+normal.map(x=>Math.round(x*1e5)).join('/');
  return Object.freeze({key,id,tick,normal:Object.freeze(normal.slice()),lat,lon,site,material,reading,detail});
}

// Only the normal and simulation tick are trusted after validation. Derive
// every label again so saved strings can never inject content into the UI.
function createCollection(index,storage) {
  let persistent=true;
  function read() {
    try {
      const raw=storage().getItem(key);
      if(raw==null) return [];
      try {
        const entries=JSON.parse(raw);
        if(Array.isArray(entries)) {
          const records=[];
          for(const entry of entries.slice(-cfg.sampleLimit)) {
            const n=entry?.normal,id=entry?.id,tick=entry?.tick;
            if(!index.has(id) || !Number.isSafeInteger(tick) || tick<0 ||
              !Array.isArray(n) || n.length!==3 || !n.every(Number.isFinite) ||
              Math.abs(Math.hypot(...n)-1)>1e-7 || nearby(records,id,n)) continue;
            records.push(specimen(id,n,tick));
          }
          return records;
        }
      } catch { /* keep damaged input for manual recovery */ }
      storage().setItem(key+':damaged',raw);
    } catch { persistent=false; }
    return [];
  }
  function nearby(records,id,n) {
    const r=index.get(id).radius, limit=Math.cos(cfg.sampleSpacing/r);
    for(let i=records.length-1;i>=0;i--) {
      const a=records[i];
      if(a.id===id && dot(a.normal,n)>limit) return a;
    }
    return null;
  }
  let samples=Object.freeze(read());
  function add(id,n,tick) {
    const joint=read();
    // Other tabs may have collected newer samples and evicted older ones.
    // Merge unsaved local records only after an actual storage failure.
    if(!persistent) for(const a of samples) if(!nearby(joint,a.id,a.normal)) joint.push(a);
    const existing=nearby(joint,id,n);
    const record=existing ?? specimen(id,n,tick);
    if(!existing) joint.push(record);
    samples=Object.freeze(joint.slice(-cfg.sampleLimit));
    try { if(!existing) storage().setItem(key,JSON.stringify(samples)); }
    catch { persistent=false; }
    return {record,fresh:!existing};
  }
  return {add,find:(id,n)=>nearby(samples,id,n),get samples(){return samples;},get persistent(){return persistent;}};
}

function steer(s,angle) {
  const c=Math.cos(angle), d=Math.sin(angle), f=s.forward, r=s.right;
  for(let j=0;j<3;j++) f[j]=c*f[j]+d*r[j];
  normalize(cross(f,s.normal,r));
  cross(s.normal,r,f);
}

// Rotate the normal and forward about the right axis by the travelled
// arc. Signed motion supports reverse, while the odometer stays monotone.
function roll(s,arc,radius) {
  if(!arc) return;
  const c=Math.cos(arc/radius), d=Math.sin(arc/radius), n=s.normal, f=s.forward;
  for(let j=0;j<3;j++) n[j]=c*n[j]+d*f[j];
  normalize(n);
  normalize(cross(n,s.right,f));
  s.distance+=Math.abs(arc);
  s.wheel+=arc/cfg.wheelRadius;
}

function homeVector(s,radius) {
  const x=dot(s.home,s.right), y=dot(s.home,s.forward), z=dot(s.home,s.normal);
  const lateral=Math.hypot(x,y);
  s.range=radius*Math.atan2(lateral,z);
  s.bearing=lateral<1e-12 ? 0 : Math.atan2(Math.abs(x)<1e-12?0:x,y)*degrees;
}

// Signed projection of a sphere centre onto a travelling great circle is
// a*cos(t)+b*sin(t). Find the first entry into its cap, even for an arc
// with both ends outside it. Angles are in radians on the unit sphere.
function entry(a,b,edge,sweep) {
  if(b<=0) return Infinity;
  const top=Math.atan2(b,a), t=Math.min(top,sweep);
  if(a*Math.cos(t)+b*Math.sin(t)<=edge) return Infinity;
  const chord=Math.sqrt(Math.max(0,a*a+b*b-edge*edge));
  return Math.max(0,top-Math.atan2(chord,edge));
}

// Keep steering authority during side slip. Transport the chassis parallel
// to the tangent displacement, without turning its nose into the object.
function slide(s,direction,arc,radius) {
  const c=Math.cos(arc/radius), d=Math.sin(arc/radius), n=s.normal, f=s.forward;
  const along=dot(f,direction);
  for(let j=0;j<3;j++) {
    f[j]+=along*((c-1)*direction[j]-d*n[j]);
    n[j]=c*n[j]+d*direction[j];
  }
  normalize(n);
  normalize(cross(f,n,s.right));
  cross(n,s.right,f);
  s.distance+=arc;
  s.wheel+=Math.sign(s.speed)*arc/cfg.wheelRadius;
}

export function createRover(bodies,storage=()=>localStorage,research) {
  const index=new Map(bodies.filter(b=>Object.hasOwn(geo,b.id) && b.radius>0).map(b=>[b.id,b]));
  const specimens=createCollection(index,storage);
  let s=null, radius=0, scanTicks=0, sequence=0;
  let backing=false, obstacle=null, avoidanceSide=0, lastImpact=-Infinity;
  const centre=[0,0,0], tangent=[0,0,0], stage=[], stageForward=[];
  const current={};
  let transferTick=0, fadeTick=0, held=0, skipDock=false;
  const axisMask=cmd=>(cmd.drive?1:0)|(cmd.turn?2:0)|(cmd.brake?4:0)|(cmd.boost?8:0)|(cmd.scan?16:0);
  function readSite() {
    surfaceRegion(s.id,s.normal,s);
    // Keep the original sample classification and region IDs across saves.
    // The local landmark and water motion are additional observations.
    s.feature='';
    if(s.water && dot(s.normal,echoBayNormal)>.994){
      bayReading(s.normal,current);
      if(current.inBay)s.feature='回声湾 · '+current.label;
    }
    const existing=specimens.find(s.id,s.normal);
    s.sampled=!!existing;
    s.sampleKey=existing?.key ?? null;
  }
  function deploy(ship) {
    const body=index.get(ship?.landed);
    if(s || !body || !ship.position || ship.recoveryFailed) return false;
    const home=ship.position.map((v,j)=>v-body.position[j]);
    if(home.length!==3 || !Number.isFinite(Math.hypot(...home)) || Math.hypot(...home)<1e-9) return false;
    radius=body.radius;
    obstacle=null;
    lastImpact=-Infinity;
    normalize(home);
    const forward=bayHeading(body.id,home,ship.forward);
    transferTick=fadeTick=held=0;
    skipDock=false;
    s={id:body.id,phase:'deploy',home,bay:forward.slice(),normal:home.slice(),forward,right:normalize(cross(forward,home)),
      tick:0,departureTick:ship.tick ?? 0,speed:0,turn:0,wheel:0,distance:0,range:0,bearing:0,
      deployment:0,transfer:0,fade:0,recallProgress:0,aligning:false,
      progress:0,sampled:false,sampleKey:null,sampleSeq:sequence,
      contact:null,bump:0,avoiding:false,dive:null};
    railPose(cfg.rolloutRange,stage,stageForward);
    readSite();
    return true;
  }
  function railPose(distance,n,f) {
    const c=Math.cos(distance/radius), d=Math.sin(distance/radius);
    for(let j=0;j<3;j++) {
      n[j]=s.home[j]*c+s.bay[j]*d;
      f[j]=s.bay[j]*c-s.home[j]*d;
    }
  }
  function rail(distance) {
    railPose(distance,s.normal,s.forward);
    normalize(cross(s.forward,s.normal,s.right));
    s.range=distance;
    s.bearing=distance>0?180:0;
  }
  function beginDock() {
    s.phase='dock';
    s.speed=s.turn=0;
    s.aligning=s.avoiding=false;
    s.progress=scanTicks=0;
  }
  function recall() {
    if(!s || s.phase==='dock' || s.phase==='recall') return false;
    if(s.dive)return surfaceForReturn(s,'recall');
    if(s.phase==='deploy') {beginDock();return true;}
    if(s.phase==='return') return true;
    obstacle=null;
    // Select a gear once per request, not every tick as the nose swings
    // across the line. An obstructed path always reverts to forward travel.
    backing=s.range<=cfg.quickRange && dot(s.forward,stageForward)>.86 &&
      dot(s.normal,stageForward)>0 && dot(s.forward,stage)<0;
    s.phase='return';
    s.progress=scanTicks=0;
    return true;
  }
  function dock() {
    if(!s) return false;
    if(s.dive)return surfaceForReturn(s,'dock');
    if(s.phase==='dock' || s.phase==='recall') {skipDock=true;return true;}
    if(s.phase==='deploy' || (s.phase==='drive' && s.range<=cfg.quickRange)) return recall();
    fadeTick=0;
    s.phase='recall';
    s.aligning=s.avoiding=false;
    s.speed=s.turn=s.progress=scanTicks=0;
    return true;
  }
  function reset() {
    s=null;
    scanTicks=0;
  }
  function transfer(command) {
    transferTick=Math.max(0,transferTick+(s.phase==='deploy'?1:-1));
    s.transfer=transferTick/transferTicks;
    const travel=transferTravel(s.transfer);
    const arc=(travel-s.deployment)*cfg.rolloutRange;
    rail(travel*cfg.rolloutRange);
    s.deployment=travel;
    s.distance+=Math.abs(arc);
    s.wheel+=arc/cfg.wheelRadius;
    s.speed=arc/dt;
    if(transferTick===0) reset();
    else if(transferTick===transferTicks) {
      s.phase='drive';
      held=axisMask(command);
    }
  }
  function quickRecall() {
    // Scene cut at full black. A 0.2 s plateau spans at least two frames
    // even when advance is capped to 0.1 s per display update.
    s.recallProgress=++fadeTick/fadeTicks;
    const t=Math.min(1,3*Math.min(s.recallProgress,1-s.recallProgress));
    s.fade=t*t*(3-2*t);
    if(fadeTick===fadeTicks/2) {
      rail(cfg.rolloutRange);
      s.contact=null;
      s.bump=0;
    }
    if(fadeTick===fadeTicks) beginDock();
  }
  // Aim at the staging point in front of the bay. Treat the rocket as
  // an obstacle until stopped and aligned. Lock the tangent side as the
  // rover approaches a landmark so a head-on approach cannot oscillate.
  function returnHeading(desired,distance) {
    const a=Math.cos(desired), b=Math.sin(desired);
    const sweep=Math.min(cfg.lookAhead,distance)/radius;
    let nearest=Infinity, centreBearing=0, width=0, selected=null, side=0;
    function check(x,y,z,size,id,kind) {
      centre[0]=x;centre[1]=y;centre[2]=z;
      const f=dot(s.forward,centre), r=dot(s.right,centre);
      const ahead=a*f+b*r, lateral=a*r-b*f;
      const inflated=(id===-1?cfg.clearance+.012:size+cfg.footprint+.007)/radius;
      const hit=entry(dot(s.normal,centre),ahead,Math.cos(inflated),sweep);
      if(hit>=nearest) return;
      nearest=hit;
      selected=id*4+kind;
      side=lateral>0?-1:1;
      centreBearing=Math.atan2(r,f);
      width=Math.asin(clamp(Math.sin(inflated)/Math.hypot(f,r)))+.025;
    }
    if(s.range<=cfg.lookAhead+.06) check(...s.home,0,-1,0);
    eachFormation(index.get(s.id),s.normal,s.home,cfg.lookAhead,check);
    if(obstacle!==selected) {obstacle=selected;avoidanceSide=side;}
    s.avoiding=selected!==null;
    if(!s.avoiding) return desired;
    const error=centreBearing+avoidanceSide*width;
    return Math.atan2(Math.sin(error),Math.cos(error));
  }
  function travel(arc) {
    if(!arc) return;
    const sign=Math.sign(arc), sweep=Math.abs(arc)/radius;
    let first=Infinity, landmark=null, type=-1;
    if(s.range<=cfg.clearance+Math.abs(arc)) {
      first=entry(dot(s.normal,s.home),sign*dot(s.forward,s.home),Math.cos(cfg.clearance/radius),sweep);
    }
    eachFormation(index.get(s.id),s.normal,s.home,cfg.footprint+Math.abs(arc),(x,y,z,size,id,kind)=>{
      const n=s.normal,f=s.forward;
      const hit=entry(x*n[0]+y*n[1]+z*n[2],sign*(x*f[0]+y*f[1]+z*f[2]),
        Math.cos((size+cfg.footprint)/radius),sweep);
      if(hit>=first) return;
      first=hit;
      landmark=id;
      type=kind;
      centre[0]=x;centre[1]=y;centre[2]=z;
    });
    if(first===Infinity) {roll(s,arc,radius);return;}
    const travelled=Math.min(Math.abs(arc),first*radius);
    roll(s,sign*travelled,radius);
    const fresh=s.tick-lastImpact>12 || landmark!==s.contact?.id || type!==s.contact?.kind;
    lastImpact=s.tick;
    if(fresh) {
      s.contact={id:landmark,kind:type,tick:s.tick,speed:Math.abs(s.speed)};
      s.bump=Math.max(.22,Math.abs(s.speed)/cfg.boost);
    }
    if(type<0) {s.speed=0;return;}
    normalize(cross(s.normal,centre,tangent));
    const side=dot(s.forward,tangent)*sign;
    if(Math.abs(side)<.06) {s.speed=0;return;}
    if(side<0) for(let i=0;i<3;i++) tangent[i]*=-1;
    // A first impact sheds the inward component. Continued wheel torque
    // follows the tangent until the front clears the edge.
    if(fresh) s.speed*=Math.abs(side);
    slide(s,tangent,(Math.abs(arc)-travelled)*Math.abs(side),radius);
  }
  function move(drive,turn,brake,boost) {
    const rate=cfg.turnRate*(1-.4*Math.abs(s.speed)/cfg.boost);
    if(s.feature && s.phase==='drive' && !brake && drive) {
      // Only a moving float catches the cross-stream. Station keeping, the
      // launch rail and automated docking actively counter the current.
      const drift=dot(s.right,current.flow)*current.current*Math.min(1,Math.abs(s.speed)/cfg.speed);
      turn=clamp(turn+(s.dive?.025:.135)*drift);
    }
    // Loose scree and a dry channel require a slower traverse than the ridge.
    const traction=s.id!=='ochre'?1:s.zone===2?.48:s.zone===3?.76:1;
    const top=s.dive?(boost?diveConfig.boost:diveConfig.cruise):traction*(boost?cfg.boost:cfg.speed);
    let target=drive*top*(drive<0?cfg.reverse:1);
    if(s.phase==='return') {
      const side=dot(s.right,stage),ahead=dot(s.forward,stage);
      const transverse=Math.hypot(side,ahead);
      const distance=radius*Math.atan2(transverse,dot(s.normal,stage));
      if(distance<1e-10 && Math.abs(s.speed)<=cfg.brake*dt) {
        // The final pivot takes place on the ground. Only the rail
        // transfer itself is allowed into the rocket exclusion cap.
        s.aligning=true;
        s.speed=0;
        const yaw=Math.atan2(dot(s.right,stageForward),dot(s.forward,stageForward));
        s.turn=clamp(yaw/(rate*dt));
        steer(s,s.turn*rate*dt);
        if(Math.abs(yaw)<=rate*dt) {
          rail(cfg.rolloutRange);
          beginDock();
        }
        return;
      }
      const desired=transverse<1e-12?0:Math.atan2(side,ahead);
      const heading=returnHeading(desired,distance);
      // Back straight down the departure lane if already facing out. No
      // double U-turn or camera spin just to travel a few vehicle lengths.
      if(s.avoiding) backing=false;
      const error=backing?heading-(heading>=0?Math.PI:-Math.PI):heading;
      turn=clamp(error/(rate*dt));
      // Integrate the exact discrete stopping distance. For n steps the
      // speed sum is n*v - brake*dt*n*(n-1)/2. The continuous sqrt rule
      // overshot by a fraction of a wheel and sent guidance back around.
      const n=Math.max(1,Math.ceil(Math.sqrt(.25+2*distance/(cfg.brake*dt*dt))-.5));
      const stopping=distance/(dt*n)+.5*cfg.brake*dt*(n-1);
      const limit=backing ? cfg.speed*cfg.reverse : s.avoiding ? .38 : cfg.boost;
      target=Math.abs(error)<.08 ? (backing?-1:1)*Math.min(limit,stopping) : 0;
      brake=target*s.speed<0 || Math.abs(target)<Math.abs(s.speed);
    }
    s.turn=turn;
    if(turn) steer(s,turn*rate*dt);
    const acceleration=s.water?cfg.waterAccel:s.id==='ochre'?.53:cfg.iceAccel;
    const drag=s.water?cfg.waterDrag:s.id==='ochre'?.55:cfg.iceDrag;
    if(brake && s.phase==='drive') target=0;
    const impulse=(brake ? cfg.brake : target ? acceleration : drag)*dt;
    s.speed+=Math.max(-impulse,Math.min(impulse,target-s.speed));
    if(s.dive){
      advanceDive(s,research,travel,s.speed*dt,cfg.footprint);
      // Retreating from the overhang can translate the hull independently
      // of its forward axis. Keep the basis tangent for the surface pilot.
      normalize(cross(s.forward,s.normal,s.right));
      cross(s.normal,s.right,s.forward);
    }else travel(s.speed*dt);
  }
  function collect(held) {
    if(!held) {s.progress=scanTicks=0;return;}
    if(s.sampled) {scanTicks=0;s.progress=1;return;}
    s.progress=++scanTicks/(hz*cfg.scanSeconds);
    if(s.progress<1) return;
    const {record,fresh}=specimens.add(s.id,s.normal,s.departureTick+s.tick);
    s.sampled=true;
    s.sampleKey=record.key;
    if(fresh) s.sampleSeq=++sequence;
    scanTicks=0;
  }
  function step(command={}) {
    if(!s) return null;
    if(skipDock) {reset();return null;}
    s.tick++;
    s.bump=Math.max(0,s.bump-4*dt);
    s.avoiding=false;
    if(s.phase==='deploy' || s.phase==='dock') transfer(command);
    else if(s.phase==='recall') quickRecall();
    else {
      held&=axisMask(command);
      const drive=held&1?0:input(command.drive),turn=held&2?0:input(command.turn);
      const brake=!(held&4) && command.brake,boost=!(held&8) && command.boost,scan=!(held&16) && command.scan;
      if(s.phase==='return' && (drive || turn || brake || scan)) {
        s.phase='drive';
        s.aligning=false;
      }
      const dive=s.dive;
      if(dive && !dive.target)move(0,0,true,false);
      else move(drive,turn,brake,boost);
      if(s.phase!=='dock') homeVector(s,radius);
      if(dive && !s.dive) {
        held=axisMask(command);
        if(dive.returning==='recall')recall();
        if(dive.returning==='dock')dock();
      }
      readSite();
      collect(scan && s.phase==='drive' && !dive?.returning);
      return s;
    }
    if(s) readSite();
    return s;
  }
  return {deploy,step,recall,dock,reset,dive:action=>diveCommand(s,action,research),
    get state(){return s;},get samples(){return specimens.samples;},get persistent(){return specimens.persistent;}};
}
