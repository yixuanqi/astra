import {capability} from './catalog.mjs';
import {recoveryConfig} from './tuning.mjs';

export function contactRadius(b) {
  return b.radius + (capability(b).surface ? recoveryConfig.contact : 0);
}

// Intersect a segment with all boundaries in distance order. Subtract the
// projected centre before squaring to retain grazing contacts on long rays.
// The scanner uses the same geometry without the ship's ground clearance.
export function firstContact(start,end,bodies,except,out,physical=true) {
  const x=end[0]-start[0], y=end[1]-start[1], z=end[2]-start[2];
  const d2=x*x+y*y+z*z;
  let closest=null, fraction=Infinity;
  for (let i=0;i<bodies.length;i++) {
    const b=bodies[i];
    if (b===except || !(b.radius>0)) continue;
    const r=physical ? contactRadius(b) : b.radius;
    const u=b.position[0]-start[0], v=b.position[1]-start[1], w=b.position[2]-start[2];
    const gap=u*u+v*v+w*w-r*r;
    let t=0;
    if (gap>0) {
      const projection=x*u+y*v+z*w;
      if (projection<=0 || !d2) continue;
      const axis=projection/d2;
      const chord2=r*r-(u-x*axis)**2-(v-y*axis)**2-(w-z*axis)**2;
      if (chord2<0) continue;
      // Use the conjugate root to avoid cancellation at a shallow approach.
      t=gap/(projection+Math.sqrt(chord2*d2));
      if (t>1) continue;
    }
    if (t<fraction || (t===fraction && b.id<closest.id)) {
      closest=b;
      fraction=t;
    }
  }
  if (out) out.fraction=fraction;
  return closest;
}
