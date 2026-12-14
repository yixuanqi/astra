// Local medium sampled at the very same pose and time as the gravity kicks.
// No rendering dependencies. All lengths are in flight units.
import {mediumConfig as limits} from './tuning.mjs';

const clamp = x=>Math.max(0,Math.min(1,x));
function ramp(a,b,x) {
  const t=clamp((x-a)/(b-a));
  return t*t*(3-2*t);
}
const sub = (a,b)=>a.map((v,i)=>v-b[i]);
const unit = a=>{
  const d=Math.hypot(...a)||1;
  return a.map(v=>v/d);
};
const dot = (a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

// Same cubic and tube radius as the optical binary stream. A 64-segment
// polyline is enough to query distance by projection without a root solver.
function bridge(a,b) {
  const span=sub(b.position,a.position), size=Math.hypot(...span);
  const bend=unit(cross([0,1,0],span));
  bend[1]+=1.3;
  const path=[];
  let prev=[0,0,0];
  for(let i=1;i<=64;i++) {
    const t=i/64, v=1-t;
    const along=t*t*t+3*v*t*t+1.32*v*v*t;
    const side=.21*size*3*v*t*(t-.16*v);
    const p=span.map((x,j)=>x*along+bend[j]*side);
    const delta=sub(p,prev);
    path.push({start:prev,delta,inv:1/dot(delta,delta),direction:unit(delta)});
    prev=p;
  }
  // The force vanishes outside a 1.16 u tube. Bound the centre line and
  // reject off-stream positions before testing any of its 64 segments.
  const lo=[], hi=[];
  for(let j=0;j<3;j++) {
    const coords=path.map(s=>s.start[j]);
    lo.push(Math.min(...coords,span[j])-1.16);
    hi.push(Math.max(...coords,span[j])+1.16);
  }
  return {span,path,size,lo,hi};
}

function binary(out,p,link,other,forcesOnly) {
  // The angular discs overlap when the companion is behind the foreground star.
  if(!forcesOnly) {
    const d1=Math.max(1e-9,Math.hypot(...p));
    const x=p[0]-link.span[0], y=p[1]-link.span[1], z=p[2]-link.span[2];
    const d2=Math.hypot(x,y,z);
    const along=(x*p[0]+y*p[1]+z*p[2])/Math.max(1e-9,d1*d2);
    const sum=Math.asin(clamp(link.primary.radius/d1))+Math.asin(clamp(other.radius/d2));
    out.eclipse=(1-ramp(3,4,d1/link.size))*(1-ramp(0,sum,Math.acos(Math.max(-1,Math.min(1,along)))));
  }
  for(let i=0;i<3;i++) if(p[i]<link.lo[i] || p[i]>link.hi[i]) return;
  let best=Infinity, dir;
  for(const {start,delta,inv,direction} of link.path) {
    const a=p[0]-start[0], b=p[1]-start[1], c=p[2]-start[2];
    const f=clamp(inv*(a*delta[0]+b*delta[1]+c*delta[2]));
    const d=(a-f*delta[0])**2+(b-f*delta[1])**2+(c-f*delta[2])**2;
    if(d<best) { best=d; dir=direction; }
  }
  out.stream=1-ramp(.14,1.16,Math.sqrt(best));
  const a=limits.flowAccel*out.stream;
  out.ax+=dir[0]*a; out.ay+=dir[1]*a; out.az+=dir[2]*a;
}

function setup(b,index) {
  const spec={b,origin:b.position,range:b.radius+20,axis:unit(b.axis ?? [0,1,0])};
  if(b.kind==='belt') {
    const parent=index.get(b.parent);
    if(!parent) return null;
    const radial=sub(b.position,parent.position);
    spec.origin=parent.position;
    spec.ring=Math.hypot(...radial);
    spec.axis=unit(cross(radial,cross([.15,1,.35],radial)));
    spec.range=spec.ring+6;
  } else if(b.kind==='nebula') spec.range=b.visualRadius;
  else if(b.kind==='lens') spec.range=80;
  else if(b.kind==='pulsar') {
    const n=spec.axis;
    // Images of X and Z under the minimal rotation from Y to the spin axis.
    if(!b.period || !b.beamLength || !b.scanRange) return null;
    const k=n[1] < -.999999 ? 0 : 1/(1+n[1]);
    spec.x=[1-k*n[0]*n[0],-n[0],-k*n[0]*n[2]];
    spec.z=[-k*n[0]*n[2],-n[2],1-k*n[2]*n[2]];
    spec.range=4*b.scanRange;
  } else if(b.companion && index.has(b.companion)) {
    spec.other=index.get(b.companion);
    spec.link={...bridge(b,spec.other),primary:b};
    spec.range=4*spec.link.size;
  }
  return spec;
}

export function createEnvironment(bodies) {
  const index=new Map(bodies.map(b=>[b.id,b]));
  const volumes=bodies.filter(b=>b.kind).map(b=>setup(b,index)).filter(Boolean);
  const physical=volumes.filter(s=>s.link || ['pulsar','ocean','giant'].includes(s.b.kind));
  const p=[0,0,0];
  function sample(position,time,out={},velocity,forcesOnly=false) {
    out.generatedGiant=0;
    out.drag=out.ax=out.ay=out.az=out.atmosphere=out.cloud=out.pressure=out.ring=0;
    out.aurora=out.pulse=out.beam=out.stream=out.eclipse=out.dust=out.belt=out.tide=out.heat=0;
    const list=forcesOnly?physical:volumes;
    for(let i=0;i<list.length;i++) {
      const spec=list[i], {b,origin,axis,range}=spec;
      if(Math.abs(position[0]-origin[0])>=range)continue;
      for(let j=0;j<3;j++) p[j]=position[j]-origin[j];
      const d2=dot(p,p);
      if(d2>=range*range) continue;
      const d=Math.max(1e-9,Math.sqrt(d2)), h=Math.max(0,d-b.radius);
      switch(b.kind) {
        case 'ocean':
          out.atmosphere=1-ramp(0,limits.airHeight,h);
          out.cloud=ramp(.24,.32,h)*(1-ramp(.34,.43,h));
          break;
        case 'rogue':
          // The journal's aurora crossing is a discovery on ASTR-009.
          // Prism's optical curtains have no corresponding magnetic survey.
          if(b.id==='drift')out.aurora=Math.exp(-23*Math.abs(Math.abs(dot(p,axis)/d)-.78))*(1-ramp(.57,3,h));
          break;
        case 'lens':
          out.tide=(1-ramp(70,80,d))*Math.min(1,(b.radius/d)**3);
          break;
        case 'giant': {
          out.pressure=1-ramp(0,limits.giantCloudTop,h);
          if(forcesOnly) break;
          out.generatedGiant=b.generated?1:0;
          out.cloud=1-ramp(.15,limits.giantCloudTop,h);
          if(b.ring===false)break;
          const height=dot(p,axis);
          const radius=Math.sqrt(Math.max(0,d2-height*height))/b.radius;
          const [inner,outer]=b.rings ?? [1.27,2.36], f=(radius-inner)/(outer-inner);
          const gap=ramp(.025,.035,Math.abs(f-.61))*(.36+.64*ramp(.003,.011,Math.abs(f-.8)));
          out.ring=(1-ramp(.03,.44,Math.abs(height)))*ramp(0,.08,f)*(1-ramp(.84,1,f))*gap
            *(.83+.17*Math.sin(68*f));
          break;
        }
        case 'pulsar': {
          const phase=time*2*Math.PI/b.period, k=Math.sin(b.obliquity ?? 0);
          const l=dot(p,axis)*Math.cos(b.obliquity ?? 0)+k*(dot(p,spec.z)*Math.sin(phase)-dot(p,spec.x)*Math.cos(phase));
          const axial=Math.abs(l);
          const miss=Math.sqrt(Math.max(0,d2-l*l));
          out.beam=(1-ramp(.02,.08+.109*axial,miss))*(1-ramp(.75,1,axial/b.beamLength));
          out.pulse=(1-ramp(b.scanRange,range,d))*(.08+.92*clamp(axial/d)**32);
          const a=limits.beamAccel*out.beam/d;
          out.ax+=p[0]*a; out.ay+=p[1]*a; out.az+=p[2]*a;
          out.heat=Math.max(out.heat,1-ramp(0,6,h));
          break;
        }
        case 'star':
          out.heat=Math.max(out.heat,1-ramp(0,b.radius*1.75,h));
          if(spec.link) binary(out,p,spec.link,spec.other,forcesOnly);
          break;
        case 'nebula': {
          const y=(p[1]+.36*p[0])/range+.29*Math.sin(5*p[2]/range);
          out.dust=Math.exp(-6*y*y)*(1-ramp(.29,1,d2/(range*range)));
          break;
        }
        case 'belt': {
          const vertical=Math.abs(dot(p,axis));
          const radial=Math.sqrt(Math.max(0,d2-vertical*vertical))-spec.ring;
          const centre=1-ramp(0,2.1,Math.abs(radial));
          const sides=.42*(1-ramp(0,2.1,Math.abs(radial+3.4)))+.31*(1-ramp(0,2.1,Math.abs(radial-2.5)));
          out.belt=clamp(centre*(1-ramp(0,1.4,vertical))+sides*(1-ramp(0,.64,vertical)));
          break;
        }
      }
    }
    // Quiescent gas only. The ring and belt are transparent tracer fields.
    if(velocity && (out.atmosphere || out.pressure)) {
      const speed=Math.sqrt(dot(velocity,velocity));
      if(speed>0) out.drag=Math.min(limits.maxAirDrag/speed,limits.airDrag*out.atmosphere*speed)
        +Math.min(limits.maxGasDrag/speed,limits.gasDrag*out.pressure*speed);
    }
    if (!forcesOnly) out.signal=(1-.8*out.dust)*(1-.9*out.tide)*(1-.65*out.pressure)*(1-.4*out.eclipse);
    return out;
  }
  return {sample};
}

export function applyMedium(v,field,seconds) {
  // Clamp each half-step to guarantee non-positive work without reversal.
  const factor=Math.max(0,1-field.drag*seconds);
  for(let j=0;j<3;j++) v[j]*=factor;
}

// Keep counter changes through display-frame batching. A crossing can
// enter and leave a narrow layer between two reads by the renderer.
const crossings=['ring','belt','dust','atmosphere','pressure','beam','cloud','stream','eclipse','aurora','tide'];
export function createCrossings(field) {
  return Object.fromEntries(crossings.map(key=>[key,{active:field[key]>1e-6,entries:0,exits:0,tick:0,seenTick:0,x:0,y:0,z:0}]));
}
export function trackCrossings(state,field) {
  for(const key of crossings) {
    const marker=state.fields[key], active=field[key]>1e-6;
    // At cruise speed a cloud or beam can disappear between display frames.
    // Only primitives enter the reusable public snapshot, never a trajectory reference.
    // Encounters elsewhere still affect drag, audio and the display. Only
    // the original planet can supply the local ring and pressure studies.
    const foreign=field.generatedGiant&&(key==='ring'||key==='pressure');
    if (!foreign && !marker.seenTick && field[key]>.2 && (key!=='cloud' || field.atmosphere>0)) {
      marker.seenTick=state.tick;
      [marker.x,marker.y,marker.z]=state.position;
    }
    if (active===marker.active) continue;
    marker.active=active;
    marker.tick=state.tick;
    if (active) marker.entries++;
    else marker.exits++;
  }
}
