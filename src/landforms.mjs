import {workshop} from './catalog.mjs';
import {terrainKind,reliefHeight} from './relief.mjs';
import {canyonHome,canyonRocks} from './rock.mjs';
import {bayReefs,echoBayNormal,archCenter,archSpan,bayRight} from './echo-bay.mjs';

// Static, planet-fixed landmarks. The renderer and the rover query the same
// spherical cap. Coordinates are unit normals, all distances are flight units.
const TAU = 2*Math.PI;
const clamp = x=>Math.max(-1,Math.min(1,x));

function scramble(a) {
  a=Math.imul(a^(a>>>16),0x7feb352d);
  a=Math.imul(a^(a>>>15),0x846ca68b);
  return (a^(a>>>16))>>>0;
}

// Under-wheel relief, also sampled by the surface material. No time input:
// waves move over the sand and the ice beneath a stopped rover stays still.
export function terrainHeight(id,normal) {
  const ice=id==='drift'||id==='prism'||id==='brine'||workshop.get(id)?.body.kind==='rogue';
  const R=workshop.get(id)?.body.radius??(ice?6.5:id==='blue'?10:8);
  const x=normal[0]*R,y=normal[1]*R,z=normal[2]*R;
  return (ice?.0014:.0008)*(.65*Math.sin(32*x+43*y-54*z)*Math.cos(39*x-25*y+17*z)
    +.35*Math.sin(92*x-68*y-41*z));
}

// Equal spacing along latitude bands, including one pass per column when
// the cap straddles a pole. Only the few rows intersecting the cap are read.
export function eachSite(R,normal,range,pitch,visit,jitter=.49) {
  const x=normal[0],y=normal[1],z=normal[2];
  const lat=Math.asin(clamp(y)), lon=Math.atan2(z,x);
  const rows=Math.ceil(Math.PI*R/pitch), step=Math.PI/rows;
  const width=range/R, start=Math.max(0,Math.floor((lat-width)/step+rows*.5));
  const stop=Math.min(rows,Math.ceil((lat+width)/step+rows*.5));
  const horizontal=Math.hypot(x,z), cutoff=Math.cos(width);
  for (let row=start;row<stop;row++) {
    const a=step*(row+.5-rows*.5);
    const cols=Math.max(1,Math.round(TAU*R*Math.cos(a)/pitch));
    // A larger unjittered cap bounds all sampled positions in this row.
    const band=Math.cos(a)*horizontal;
    const span=band<1e-10 ? Math.PI :
      Math.acos(clamp((Math.cos(width+step)-Math.sin(a)*y)/band));
    const delta=TAU/cols;
    const first=Math.floor((lon-span)/delta);
    const last=Math.min(first+cols,Math.ceil((lon+span)/delta)+1);
    for (let j=first;j<last;j++) {
      const column=(j+cols)%cols;
      const id=scramble((row*65536+column)^Math.imul(rows,0x9e3779b9));
      const phi=a+step*jitter*((id&65535)/65536-.5);
      const theta=delta*(column+.5+jitter*((id>>>16)/65536-.5));
      const c=Math.cos(phi),nx=c*Math.cos(theta),ny=Math.sin(phi),nz=c*Math.sin(theta);
      if(nx*x+ny*y+nz*z>=cutoff) visit(nx,ny,nz,scramble(id+333));
    }
  }
}

// A traversable arch has two distinct solid feet. An airborne rocket never
// acquires new collision surfaces from these rover-only features.
export function eachFormation(body,normal,home,range,visit) {
  const R=body.radius;
  const ice=body.kind==='rogue' || body.id==='drift' || body.id==='prism' || body.id==='brine';
  const reserved=home ? Math.cos(.26/R) : 2;
  if(body.id==='amber'||body.id==='prism'||body.system==='gloam'||body.satellite){
    // The same cap query provides the collision cylinders and the map.
    // Keep the landing ramp clear even for a player-chosen landing point.
    const ridges=body.id==='caldera',sparse=body.id==='brine'||body.id==='dune';
    eachSite(R,normal,range+.11,sparse?.40:ice?.34:.37,(x,y,z,id)=>{
      if(home&&x*home[0]+y*home[1]+z*home[2]>reserved)return;
      const size=((id>>>8)&255)/256,angle=TAU*(id>>>16)/65536;
      const chance=(id&255)/256;
      if(body.satellite){
        // Angular blocks concentrate on Shoal's talus. The smoother melt
        // hollow, level ice and fine dust pocket have smaller, sparser rocks.
        const n=[x,y,z],height=reliefHeight(body.id,n);
        const region=terrainKind(body.id,n,height);
        if(workshop.profile(body.id)==='diamond'){
          // The grove's spires encircle the pad, fragments pool below the
          // valley walls and the lip of each raised shelf carries a blade.
          // Leave the central transects clear even on a return by rover.
          const tower=region===2 && height>.104;
          const blade=region===4 && (height>.19||height<.17);
          const chip=region===3;
          if(chance>(tower?.97:blade?.88:chip?.76:region===1?.52:.14))return;
          const r=tower?.063+.026*size:blade?.052+.032*size:chip?.014+.03*size:.013+.016*size;
          visit(x,y,z,r,id,tower||blade?6:chance<.4?1:0,blade?.17-Math.PI/2:angle);
          return;
        }
        if(workshop.profile(body.id)==='gold'){
          // Sparse chips on the mirror, sunken fines, then the tall
          // aligned crystal banks. Leave a way through the canyon floor.
          const bank=region===3&&height>.244;
          if(chance>(region===2?.22:region===4?.34:bank?.94:.48))return;
          const crown=bank&&chance<.69;
          const r=crown?.062+.026*size:region===2||region===4?.009+.009*size:.016+.021*size;
          visit(x,y,z,r,id,crown?6:chance<.2?1:0,bank?.28*(size-.5):angle);
          return;
        }
        const flat=ice?region===4:region===2;
        const coarse=region===3;
        if(chance>(flat?.29:coarse?.70:.54))return;
        const slabChance=flat ? 0 : coarse ? .36 : .13;
        const kind=chance<slabChance ? 6 : chance<.25 ? 1 : 0;
        const radius=flat?.011+.009*size:kind===6?.044+.033*size:.017+.021*size;
        // On the ice the compressed slabs all trend along the same rift.
        visit(x,y,z,radius,id,kind,ice?.45*(size-.5):angle);
        return;
      }
      if(chance>(ice?.62:.5))return;
      const kind=chance<(ridges?.20:ice?.17:.078)?6:chance<(ridges?.31:ice?.42:.19)?1:0;
      const radius=kind===6?.045+.035*size:kind===1?.012+.013*size:.023+.025*size;
      visit(x,y,z,radius,id,kind,angle);
    },.18);
    return;
  }
  if(body.id==='ochre') {
    const dot=(x,y,z,n)=>x*n[0]+y*n[1]+z*n[2];
    const cutoff=Math.cos(Math.min(Math.PI,(range+.17)/R));
    for(const {normal:[x,y,z],radius,id,kind} of canyonRocks){
      if(dot(x,y,z,normal)<cutoff || home && dot(x,y,z,home)>Math.cos((radius+.156)/R))continue;
      visit(x,y,z,radius,id,kind,id*2.4);
    }
    // No procedural stone may close the deliberate high and low routes.
    const protectedArea=Math.cos(1.94/R);
    eachSite(R,normal,range+.12,.39,(x,y,z,id)=>{
      if(dot(x,y,z,canyonHome)>protectedArea || home && dot(x,y,z,home)>reserved)return;
      const chance=(id&255)/256;
      if(chance>.63)return;
      const size=((id>>>8)&255)/256;
      const kind=chance<.17?6:chance<.27?1:0;
      const radius=kind===6?.053+.057*size:kind===1?.016+.014*size:.022+.038*size;
      visit(x,y,z,radius,id,kind,TAU*(id>>>16)/65536);
    },.20);
    return;
  }
  const bay=body.id==='blue' && normal[0]*echoBayNormal[0]+normal[1]*echoBayNormal[1]+normal[2]*echoBayNormal[2]>
    Math.cos(Math.min(Math.PI,(range+1.4)/R));
  if(bay) {
    const cutoff=Math.cos(Math.min(Math.PI,(range+.22)/R));
    // Both feet share a lintel. Remove the entire arch when a player has
    // chosen to land on top of either support or underneath the span.
    const clear=!home || home[0]*archCenter[0]+home[1]*archCenter[1]+home[2]*archCenter[2]<Math.cos((archSpan+.23)/R);
    for(const reef of bayReefs){
      const {normal:[x,y,z],id,radius,kind}=reef;
      if(x*normal[0]+y*normal[1]+z*normal[2]<cutoff)continue;
      if(kind===4){
        if(!home || x*home[0]+y*home[1]+z*home[2]<=reserved)visit(x,y,z,radius,id,kind,id*2.4);
      }else if(clear)visit(x,y,z,radius,id,kind,0,archSpan,...bayRight);
    }
  }
  // At 20% cell jitter the nearest latitude bands are >.24 u apart.
  // Near each pole shorten the longest structures to keep lanes open.
  eachSite(R,normal,range+.14,.31,(x,y,z,id)=>{
    if(bay && x*echoBayNormal[0]+y*echoBayNormal[1]+z*echoBayNormal[2]>Math.cos(1.14/R))return;
    if (home && x*home[0]+y*home[1]+z*home[2]>reserved) return;
    const chance=(id&255)/256;
    if(chance>(ice?.65:.46)) return;
    const size=((id>>>8)&255)/256, angle=TAU*(id>>>16)/65536;
    const horizontal=Math.hypot(x,z);
    if(chance>.085 || horizontal*R<.78) {
      const mound=chance<.32;
      const radius=mound ? .025+.047*size : .010+.017*size;
      visit(x,y,z,radius,id,mound?0:1,angle);
    } else {
      const span=.051+.021*size;
      const c=Math.sqrt(1-(span/R)**2),s=span/R;
      const h=horizontal,u=Math.cos(angle),v=Math.sin(angle);
      const tx=(-z*u-x*y*v)/h,ty=h*v,tz=(x*u-z*y*v)/h;
      const foot=.017+.006*size;
      visit(c*x-s*tx,c*y-s*ty,c*z-s*tz,foot,id,2,angle,span,tx,ty,tz);
      visit(c*x+s*tx,c*y+s*ty,c*z+s*tz,foot,id,3,angle,span,tx,ty,tz);
    }
  },.20);
}
