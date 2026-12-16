// Fixed B1 debris. The renderer consumes the same convex hulls that clip
// sight lines, camera clearance, braking predictions and 120 Hz motion.
import {flightGalaxy} from './catalog.mjs';

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const d=Math.hypot(...a);return a.map(x=>x/d);};
const diff=(a,b)=>a.map((x,i)=>x-b[i]);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const fixed=p=>Object.freeze(p);
const layouts=new WeakMap();
export function hasRift(bodies){
  if(!layouts.has(bodies)){
    // A canonical B1 layout, including historical game catalogues. A lone
    // test planet or a translated laboratory scene must not acquire debris.
    const present=['blue','belt','hole'].every(id=>{
      const ref=flightGalaxy.find(b=>b.id===id);
      return bodies.some(b=>b.id===id&&b.radius===ref.radius&&distance(b.position,ref.position)<1e-8);
    });
    layouts.set(bodies,present);
  }
  return layouts.get(bodies);
}

export const riftOrigin=fixed([0,0,0]),riftEntry=fixed([33,-34,-58]);
const forward=unit(riftEntry),right=unit(cross(forward,[0,1,0])),up=cross(right,forward);
const world=(x,y,z)=>forward.map((v,i)=>x*right[i]+y*up[i]+z*v);
export function riftPoint(x,y,z){return fixed(world(x,y,z).map((v,i)=>v+riftEntry[i]));}
export function riftLocal(p){
  const delta=diff(p,riftEntry);
  return [dot(delta,right),dot(delta,up),dot(delta,forward)];
}
export const riftExit=riftPoint(0,0,46);
export const riftMid=fixed({wide:riftPoint(-8,1.3,23),narrow:riftPoint(6,-1.7,23)});
export const riftPaths=fixed({
  wide:fixed([riftEntry,riftPoint(-2,.4,8),riftPoint(-7,1.1,15),riftMid.wide,
    riftPoint(-7,1.8,31),riftPoint(-2,.5,38),riftExit]),
  narrow:fixed([riftEntry,riftPoint(1,.3,8),riftPoint(5.4,1,15),riftMid.narrow,
    riftPoint(5.2,.6,31),riftPoint(1,1,38),riftExit])
});

// Cut eight uneven facets into each tilted slab. Intersect triples of
// support planes once and sort the surviving vertices around each normal.
// The resulting indexed faces wind counterclockwise seen from outside.
function slab([x,y,z,w,h,d,tilt=.1],index){
  const center=riftPoint(x,y,z);
  let seed=7171+index*147;
  function random(){seed=Math.imul(seed,1664525)+1013904223>>>0; return seed/4294967296;}
  const a=(random()*2-1)*tilt,b=(random()*2-1)*tilt,c=(random()*2-1)*tilt;
  const planes=[];
  function plane(i,j,k,limit){
    let x=i/w,y=j/h,z=k/d;
    [x,y]=[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
    [y,z]=[y*Math.cos(b)-z*Math.sin(b),y*Math.sin(b)+z*Math.cos(b)];
    [z,x]=[z*Math.cos(c)-x*Math.sin(c),z*Math.sin(c)+x*Math.cos(c)];
    const normal=world(x,y,z);
    planes.push(fixed({normal:fixed(unit(normal)),offset:limit/Math.hypot(...normal)}));
  }
  const signs=[-1,1];
  for(const i of signs){
    plane(i,0,0,1);plane(0,i,0,1);plane(0,0,i,1);
    for(const j of signs)for(const k of signs)
      plane(i*(.85+random()*.3),j*(.85+random()*.3),k*(.85+random()*.3),1.32+random()*.45);
  }
  const points=[];
  for(let i=0;i<planes.length;i++)for(let j=0;j<i;j++)for(let k=0;k<j;k++){
    const A=planes[i],B=planes[j],C=planes[k];
    const u=cross(B.normal,C.normal),det=dot(A.normal,u);
    if(Math.abs(det)<1e-8)continue;
    const v=cross(C.normal,A.normal),t=cross(A.normal,B.normal);
    const p=u.map((n,m)=>(A.offset*n+B.offset*v[m]+C.offset*t[m])/det);
    if(planes.every(q=>dot(q.normal,p)<=q.offset+1e-8))points.push(p);
  }
  const faces=planes.map(({normal,offset})=>{
    const u=unit(cross(normal,Math.abs(normal[0])<.9?[1,0,0]:[0,1,0])),v=cross(normal,u);
    const face=points.map((p,i)=>i).filter(i=>Math.abs(dot(points[i],normal)-offset)<1e-8);
    const centroid=[0,1,2].map(j=>face.reduce((s,i)=>s+points[i][j],0)/face.length);
    const angle=i=>{
      const p=diff(points[i],centroid);
      return Math.atan2(dot(p,v),dot(p,u));
    };
    return fixed(face.sort((i,j)=>angle(i)-angle(j)));
  });
  const vertices=points.map(p=>fixed(p.map((n,i)=>n+center[i])));
  const half=fixed([0,1,2].map(i=>Math.abs(planes[0].normal[i])*w+
    Math.abs(planes[1].normal[i])*h+Math.abs(planes[2].normal[i])*d));
  return fixed({id:'rock-'+index,center,radius:Math.hypot(w,h,d),half,
    vertices:fixed(vertices),faces:fixed(faces),planes:fixed(planes)});
}
export const riftRocks=fixed([
  // The spine hides both mouths. A high left ledge, or a low slot under
  // the right overhang between two teeth, lead around the same fracture.
  [0,0,23,3.55,6.3,8,.045],
  [-9.5,-1,5,3.9,7,5.8],[-13.6,0,14,3.6,8,6],[-15,1.3,25,3.9,9,7],
  [-13.4,-.6,34,3.9,7,5.5],[-9.5,0,41,4.1,6,5],
  [7.7,1,5,4,7,5.6],[11.4,-1,14,3.9,8,6.2],[11.4,.5,24,3.5,8,6.5],
  [10.9,.8,33,3.8,7,5.4],[7.6,-1,41,4.1,7,5.5],
  [5.7,4.9,22.4,4.5,4.7,4.2,.07],[5.9,-5,14,2.9,4,3,.18],[6,-4.6,32,3.1,3.4,3,.11],
  [-6,-7.2,24,6,4.6,6.4,.24],[-5,9.4,18,6,3.3,6,.23],
  [-.5,-8.5,8,7.8,4.4,6,.2],[2,9,39,8,4.1,6,.18],
  // Split edges and outlying fragments are solid at every quality level.
  [-4.3,4.1,6,1.6,1,1.2,.4],[4.2,-3.1,9,1.4,1.1,2,.44],
  [-12.8,8.4,4,3,1.8,2.2,.44],[-4.5,7.8,30,3.2,2.1,4.1,.35],
  [12.4,8.6,36,1.7,1.3,1.7,.74],[3.4,-6,42,2.3,2,2.9,.32],
  [10,-7.4,45,1.9,1,1.2,.55],[-6.2,-8,38,1.8,1.5,1.2,.6],
  [-9.4,6.4,46,1.3,1.1,.9,.44],[8.7,8.5,2,1.1,1.1,1.8,.55],
  [-9.3,5.4,28,1.3,1.2,.8,.35],[7.2,-4.8,24,.9,1.4,.9,.4],
  // A sparse spray outside the walls breaks up the silhouette from B1.
  [-17,9,1,1.6,1.1,1.3,.9],[-14.5,12,-1,.6,.5,.8,1],[-11,15,4,.5,.9,.75,1],
  [-20,7,14,.7,.4,.7,1],[-23,-2,30,1.2,1.6,1.1,.6],[-25,1,33,.45,.5,.3,1],
  [-18,-10,11,1.6,.7,.9,1],[-12,-12,7,.6,1,.8,1],[-13,-13,36,1.4,1,1.7,.7],
  [-8,-16,12,.6,.6,1.3,1],[3.5,-14,2,1.7,.9,1.1,.8],[7,-13,-3,.5,.4,.55,1],
  [19,-7,8,1.1,1.6,.9,1],[17,-9,4,.35,.5,.6,1],[21,1.5,28,.7,.9,1.1,.8],
  [17,7,0,.9,.5,1.4,.9],[15,11,4,1.7,1.4,1,1],[14,14,7,.6,.8,1,1],
  [8,15,30,.6,.45,.55,1],[6,14,17,1.2,.65,.9,1]
].map(slab));
const middle=riftPoint(0,0,23);
const envelope=Math.max(...riftRocks.map(r=>distance(middle,r.center)+r.radius));
export const riftSkin=.08;
export function nearRift(p,margin=0){
  const x=p[0]-middle[0],y=p[1]-middle[1],z=p[2]-middle[2];
  return x*x+y*y+z*z<=(envelope+margin)**2;
}

// Signed supporting-plane clearance, conservative near a corner. Padding
// offsets the same planes, including at sharp seams. No inflated mesh or
// render-only occluders are needed.
export function riftClearance(p,rocks=riftRocks){
  let gap=Infinity;
  for(let i=0;i<rocks.length;i++){
    const {center:c,planes}=rocks[i],x=p[0]-c[0],y=p[1]-c[1],z=p[2]-c[2];
    let h=-Infinity;
    for(let k=0;k<planes.length;k++){
      const {normal:n,offset}=planes[k];
      h=Math.max(h,x*n[0]+y*n[1]+z*n[2]-offset);
      if(h>=gap)break;
    }
    if(h<gap)gap=h;
  }
  return gap;
}

// Flat preorder tree. A rejected node skips its whole subtree, without a
// stack or temporary vectors in the fixed-step and prediction loops.
const boxes=[];
function indexRocks(rocks){
  const axes=[0,1,2];
  const low=axes.map(j=>Math.min(...rocks.map(r=>r.center[j]-r.half[j])));
  const high=axes.map(j=>Math.max(...rocks.map(r=>r.center[j]+r.half[j])));
  const box={low,high,rock:rocks.length===1?rocks[0]:null,skip:0};
  boxes.push(box);
  if(!box.rock){
    const j=axes.reduce((a,b)=>high[a]-low[a]>high[b]-low[b]?a:b);
    const mid=rocks.length>>1;
    rocks.sort((a,b)=>a.center[j]-b.center[j]);
    indexRocks(rocks.slice(0,mid));indexRocks(rocks.slice(mid));
  }
  box.skip=boxes.length;
}
indexRocks(riftRocks.slice());

function misses(a,b,c,r){
  return (a[0]<c[0]-r&&b[0]<c[0]-r)||(a[0]>c[0]+r&&b[0]>c[0]+r)||
    (a[1]<c[1]-r&&b[1]<c[1]-r)||(a[1]>c[1]+r&&b[1]>c[1]+r)||
    (a[2]<c[2]-r&&b[2]<c[2]-r)||(a[2]>c[2]+r&&b[2]>c[2]+r);
}
// Clip the whole segment against the half-spaces, even if a single tick
// traverses a thin shard. A visual tangent occludes. A separating ship
// touching the skin is free to fly out, as with ordinary solid bodies.
export function riftRay(a,b,padding=0,physical=false){
  const expand=padding*Math.sqrt(3)+1e-10;
  if(misses(a,b,middle,envelope+expand))return null;
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
  let first=Infinity,rock,normal;
  const x0=Math.min(a[0],b[0])-expand,y0=Math.min(a[1],b[1])-expand,z0=Math.min(a[2],b[2])-expand;
  const x1=Math.max(a[0],b[0])+expand,y1=Math.max(a[1],b[1])+expand,z1=Math.max(a[2],b[2])+expand;
  outer:for(let i=0;i<boxes.length;){
    const {rock:r,low,high,skip}=boxes[i++];
    if(x1<low[0]||x0>high[0]||y1<low[1]||y0>high[1]||z1<low[2]||z0>high[2]){
      i=skip;continue;
    }
    if(!r)continue;
    const c=r.center;
    const x=a[0]-c[0],y=a[1]-c[1],z=a[2]-c[2];
    let enter=-Infinity,leave=Infinity,face;
    for(let j=0;j<r.planes.length;j++){
      const {normal:n,offset}=r.planes[j];
      const gap=x*n[0]+y*n[1]+z*n[2]-offset-padding;
      const rate=dx*n[0]+dy*n[1]+dz*n[2];
      if(Math.abs(rate)<1e-12){
        if(gap>1e-10||(physical&&gap>=-1e-10))continue outer;
      }else if(rate<0){
        const t=-gap/rate;
        if(t>enter){enter=t;face=n;}
      }else leave=Math.min(leave,-gap/rate);
      if(enter>leave+1e-12||enter>1+1e-12||leave< -1e-12)continue outer;
    }
    if(physical&&leave<=Math.max(enter,0)+1e-12)continue;
    const t=Math.max(0,Math.min(1,enter));
    if(t<first){first=t;rock=r;normal=face??r.planes[0].normal;}
  }
  return rock?{id:rock.id,rock,t:first,normal,position:a.map((n,i)=>n+(b[i]-n)*first)}:null;
}

// A safety margin for straight cruise legs must not trap a ship already
// within that margin. The actual hull always blocks an inward departure.
export function riftBlocker(p,x,y,z,margin){
  const end=[p[0]+x,p[1]+y,p[2]+z];
  const hit=riftRay(p,end,margin,true);
  if(!hit)return null;
  return hit.t>0?hit:riftRay(p,end,riftSkin,true);
}
