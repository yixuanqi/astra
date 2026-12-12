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
  const ice=id==='drift', R=ice?6.5:10;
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
  const ice=body.kind==='rogue' || body.id==='drift';
  const reserved=home ? Math.cos(.26/R) : 2;
  // At 20% cell jitter the nearest latitude bands are >.24 u apart.
  // Near each pole shorten the longest structures to keep lanes open.
  eachSite(R,normal,range+.14,.31,(x,y,z,id)=>{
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
