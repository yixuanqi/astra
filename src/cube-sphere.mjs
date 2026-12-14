import * as T from 'three';
import {reliefHeight,reliefLimit,terrainKind} from './relief.mjs';

// Each face uses a right handed pair of tangents. The same cube edge (and
// corner) projects to exactly the same direction, irrespective of face.
function cube(face,u,v,p) {
  const a=face>>1, sign=face&1?-1:1;
  p[a]=sign;p[(a+1)%3]=sign*u;p[(a+2)%3]=v;
  return p;
}
export function cubeDirection(face,u,v,p=[]) {
  cube(face,u,v,p);
  const scale=1/Math.sqrt(1+u*u+v*v);
  p[0]*=scale;p[1]*=scale;p[2]*=scale;
  return p;
}
const cells=12, side=cells+1, count=side*side, depthLimit=8;
const capacity=294, stride=10, size=count*stride, patchIndices=cells*cells*6;

// A one-vertex apron is used to differentiate *positions*, not just
// heights. This keeps the radial curvature in the shading normals.
function sampleTile(tile,body) {
  const {face,u,v,span}=tile, row=side+2, p=[];
  const apron=new Float64Array(3*row*row);
  const data=new Float32Array(size);
  let at=0;
  for(let j=-1;j<=side;j++)for(let i=-1;i<=side;i++){
    cubeDirection(face,u+span*i/cells,v+span*j/cells,p);
    const h=reliefHeight(body.id,p),r=body.radius+h;
    // Interpolate one-hot material weights rather than the region number.
    // At an ice/crevasse boundary there is no third region in between.
    if(h>0 && i>=0 && j>=0 && i<side && j<side){
      const kind=terrainKind(body.id,p,h);
      if(kind)data[(j*side+i)*stride+5+kind]=1;
    }
    for(let k=0;k<3;k++)apron[at++]=p[k]*r;
  }
  const a=new T.Vector3(),b=new T.Vector3();
  const s=row*3;
  at=0;
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const k=3*((j+1)*row+i+1);
    a.set(apron[k+3]-apron[k-3],apron[k+4]-apron[k-2],apron[k+5]-apron[k-1]);
    b.set(apron[k+s]-apron[k-s],apron[k+s+1]-apron[k-s+1],apron[k+s+2]-apron[k-s+2]);
    data[at]=apron[k];data[at+1]=apron[k+1];data[at+2]=apron[k+2];
    a.cross(b).normalize().toArray(data,at+3);
    at+=stride;
  }
  return data;
}

function split(node,body) {
  const span=node.span/2, children=[];
  for(let i=0;i<4;i++){
    const u=node.u+(i&1)*span,v=node.v+(i>>1)*span;
    children.push(makeNode(node.face,u,v,span,node.depth+1,body));
  }
  return children;
}
function makeNode(face,u,v,span,depth,body) {
  const p=cubeDirection(face,u+span*.5,v+span*.5);
  const r=body.radius+reliefHeight(body.id,p);
  const center=new T.Vector3().fromArray(p).multiplyScalar(r);
  return {face,u,v,span,depth,center,children:null,data:null};
}

// Locate the neighbouring leaf even across rotated cube edges. Walk
// across by a small epsilon only for the lookup, never for the vertices.
function adjacent(roots,t,edge) {
  const x=edge<2?edge:.5,y=edge>=2?edge-2:.5;
  const p=cube(t.face,t.u+t.span*x+(x-.5)*1e-6,t.v+t.span*y+(y-.5)*1e-6,[]);
  const a=Math.abs(p[0])>Math.abs(p[1])?0:1, axis=Math.abs(p[2])>Math.abs(p[a])?2:a;
  const u=p[(axis+1)%3]/p[axis],v=p[(axis+2)%3]/Math.abs(p[axis]);
  let n=roots[axis*2+Number(p[axis]<0)];
  while(n.children) {
    const i=Number(u>=n.u+n.span*.5)+2*Number(v>=n.v+n.span*.5);
    n=n.children[i];
  }
  return n;
}

// Interpolate the exact neighbouring chord on a fine edge. Sampling the
// height function again there would leave an open T-junction on a ridge.
function stitch(t,edge,neighbor,dst,start) {
  if(neighbor.depth>=t.depth)return;
  const a=neighbor.face>>1, p=[],src=neighbor.data;
  const unit=2**(t.depth-neighbor.depth);
  for(let i=0;i<side;i++){
    const x=edge<2?edge*cells:i,y=edge>=2?(edge-2)*cells:i;
    cube(t.face,t.u+x*t.span/cells,t.v+y*t.span/cells,p);
    const u=(p[(a+1)%3]/p[a]-neighbor.u)*cells/neighbor.span;
    const v=(p[(a+2)%3]/Math.abs(p[a])-neighbor.v)*cells/neighbor.span;
    const l=Math.max(0,Math.min(cells,Math.round(u*unit)/unit));
    const m=Math.max(0,Math.min(cells,Math.round(v*unit)/unit));
    const j=(Math.floor(l)+side*Math.floor(m))*stride;
    const end=(Math.ceil(l)+side*Math.ceil(m))*stride;
    const mix=Math.max(l%1,m%1);
    for(let k=0;k<stride;k++)dst[start+(x+y*side)*stride+k]=src[j+k]*(1-mix)+src[end+k]*mix;
  }
}

export function createCubeSphere(body,material) {
  const geo=new T.BufferGeometry();
  const buffer=new T.InterleavedBuffer(new Float32Array(capacity*size),stride).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',new T.InterleavedBufferAttribute(buffer,3,0));
  geo.setAttribute('normal',new T.InterleavedBufferAttribute(buffer,3,3));
  geo.setAttribute('region',new T.InterleavedBufferAttribute(buffer,4,6));
  const index=new Uint16Array(capacity*patchIndices);
  let w=0;
  for(let k=0;k<capacity;k++)for(let j=0;j<cells;j++)for(let i=0;i<cells;i++){
    const a=k*count+j*side+i;
    index[w++]=a;index[w++]=a+1;index[w++]=a+side;
    index[w++]=a+1;index[w++]=a+side+1;index[w++]=a+side;
  }
  geo.setIndex(new T.BufferAttribute(index,1));
  geo.boundingSphere=new T.Sphere(new T.Vector3(),body.radius+reliefLimit(body.id));
  geo.setDrawRange(0,0);
  const mesh=new T.Mesh(geo,material);
  mesh.name=body.id+'-relief';
  mesh.position.fromArray(body.position);
  mesh.visible=false;
  const roots=Array.from({length:6},(_,face)=>makeNode(face,-1,-1,2,0,body));
  const previous=new T.Vector3(Infinity,0,0),eye=new T.Vector3(),focus=[];
  let lastTier,threshold=0,prior=[];
  function update(camera,tier) {
    eye.subVectors(camera.position,mesh.position);
    const radius=body.radius,distance=eye.length();
    mesh.visible=distance<radius*32 && distance>radius-.01;
    if(!mesh.visible)return;
    if(lastTier===tier && previous.distanceToSquared(eye)<threshold)return;
    lastTier=tier;
    previous.copy(eye);
    for(let j=0;j<3;j++)focus[j]=eye.getComponent(j)/distance;
    const gap=Math.max(.015,distance-radius-reliefHeight(body.id,focus));
    threshold=Math.max(.008,gap*.048)**2;
    const limit=tier==='low'?210:capacity;
    const leaves=roots.slice();
    // Refine the largest angular error first. The fixed draw buffer bounds
    // residency and cost, even above a cube corner or a near-vertical wall.
    const rank=n=>{
      if(n.depth>=depthLimit)return 0;
      const d2=n.center.distanceToSquared(eye);
      // Retain the silhouette of narrower landforms in orbit. At low
      // altitude concentrate that budget on the near hemisphere.
      const span=n.span*radius;
      const angular=span*span/Math.max(.0001,d2);
      const orbital=Math.min(1,distance/(radius*2));
      return angular*(1+18*orbital*orbital);
    };
    for(const n of leaves)n.score=rank(n);
    while(leaves.length+3<=limit) {
      let best=-1,score=tier==='low'?1.08:.66;
      for(let j=0;j<leaves.length;j++)if(leaves[j].score>score){score=leaves[j].score;best=j;}
      if(best<0)break;
      const parent=leaves[best];
      const children=parent.children??=split(parent,body);
      for(const n of children)n.score=rank(n);
      leaves[best]=children[0];
      leaves.push(children[1],children[2],children[3]);
    }
    if(leaves.length===prior.length && leaves.every((n,i)=>n===prior[i]))return;
    // Prune old branches. Retain samples of ancestors for the return trip.
    for(const t of leaves) {
      t.children=null;
      t.data??=sampleTile(t,body);
    }
    for(let i=0;i<leaves.length;i++){
      const t=leaves[i];
      buffer.array.set(t.data,i*size);
      for(let edge=0;edge<4;edge++)stitch(t,edge,adjacent(roots,t,edge),buffer.array,i*size);
    }
    prior=leaves;
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0,leaves.length*size);
    buffer.needsUpdate=true;
    geo.setDrawRange(0,leaves.length*patchIndices);
  }
  return {mesh,update};
}
