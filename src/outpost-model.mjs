import * as T from 'three';
import {allTerrainSites,reliefHeight,reliefNormal} from './relief.mjs';
import {bayHeading,surfaceHeading} from './rover.mjs';
import {eachFormation} from './landforms.mjs';

const V=T.Vector3, pi=Math.PI, unit=.01;
const sites=new Map(allTerrainSites.map(site=>[site.id+':'+site.kind,site.normal]));

// Build once at deployment. Keep the launch rail clear and favour the left
// shoulder of the parked view, also visible from the end of the ramp.
export function outpostAnchor(body,home,forward,away=false){
  const radial=new V().fromArray(home).normalize();
  const heading=new V().fromArray(away?surfaceHeading(home,forward):bayHeading(body.id,home,forward));
  const left=new V().crossVectors(radial,heading);
  const obstacles=[];
  eachFormation(body,home,away?null:home,.34,(x,y,z,radius)=>{
    obstacles.push({axis:new V(x,y,z),radius});
  });
  const elevation=reliefHeight(body.id,home);
  const up=new V().fromArray(reliefNormal(body.id,home));
  const origin=up.dot(radial)*(body.radius+elevation);
  // A rover beside the ship can just reach a surveyed site while its bay
  // is still outside. Turn inland if the preferred arc crosses the coast.
  const slope=new V(),candidate=new V(),siteAxis=new V();
  const site=allTerrainSites.find(s=>s.id===body.id &&
    siteAxis.fromArray(s.normal).distanceTo(radial)*body.radius<.4);
  let best=Infinity,anchor;
  const arc=[0,-.075,.075,-.25,.25,-.33,.33,-.65,.65,1,-1,-1.5,1.5,-2,2,-2.5,2.5,pi];
  for(const [i,angle] of arc.entries()){
    if(i>=3 && best<.5 || i>=5 && anchor)break;
    const bearing=(away?.34:.86)+angle;
    for(const distance of [.184,.16,.205,.135]){
      const step=distance/body.radius;
      candidate.copy(radial).multiplyScalar(Math.cos(step))
        .addScaledVector(heading,Math.sin(step)*Math.cos(bearing))
        .addScaledVector(left,Math.sin(step)*Math.sin(bearing)).normalize();
      if(site && siteAxis.distanceTo(candidate)*body.radius>.505)continue;
      const n=candidate.toArray();
      const height=reliefHeight(body.id,n);
      if(body.id==='blue' && height<=0)continue;
      slope.fromArray(reliefNormal(body.id,n));
      const drop=origin-up.dot(candidate)*(body.radius+height);
      let score=1-candidate.dot(slope)+.29*Math.abs(angle)+.6*Math.abs(distance-.184)
        +Math.max(0,elevation-height-.008)+Math.max(0,drop-.055)*14;
      for(const {axis,radius} of obstacles){
        score+=Math.max(0,radius+.075-candidate.distanceTo(axis)*body.radius)*8;
      }
      if(score<best){best=score;anchor=n;}
    }
  }
  return anchor??radial.toArray();
}

// Bake the small parts of each rigid assembly into a single draw call.
// The dish and corer can then move independently of the fixed laboratory.
function assembly(root,name,material,draw){
  const p=[],n=[],c=[],indices=[];
  const color=new T.Color(),euler=new T.Euler();
  function part(geometry,tint,x,y,z,rx=0,ry=0,rz=0){
    const base=p.length/3;
    geometry.applyQuaternion(new T.Quaternion().setFromEuler(euler.set(rx,ry,rz,'YXZ')));
    geometry.translate(x,y,z);
    const {position,normal}=geometry.attributes;
    p.push(...position.array);n.push(...normal.array);
    color.setHex(tint);
    for(let i=0;i<position.count;i++)c.push(color.r,color.g,color.b);
    for(const index of geometry.index.array)indices.push(base+index);
    geometry.dispose();
  }
  const box=(t,w,h,d,...pose)=>part(new T.BoxGeometry(w,h,d),t,...pose);
  const drum=(t,top,bottom,h,...pose)=>part(new T.CylinderGeometry(top,bottom,h,16),t,...pose);
  function strut(t,r,a,b){
    const start=new V(...a),end=new V(...b);
    const rod=new T.CylinderGeometry(r,r,start.distanceTo(end),8);
    rod.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V(0,1,0),end.sub(start).normalize()));
    part(rod,t,...start.lerp(new V(...b),.5).toArray());
  }
  draw({part,box,drum,strut});
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(p,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(n,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(c,3));
  geometry.setIndex(indices);
  const mesh=new T.Mesh(geometry,material);
  mesh.name=name;
  root.add(mesh);
  return mesh;
}

const shell=0xf9efda,steel=0x566a81,shadow=0x1b2b46,gold=0xffb448,trim=0xf26a38;
function laboratory({drum,part,box,strut}){
  // Bevelled pressure hull, observation windows and a ribbed glass cupola.
  drum(steel,2.52,2.14,.38,0,1.19,0);
  drum(trim,2.55,2.55,.14,0,1.42,0);
  drum(shell,2.23,2.47,.72,0,1.85,0);
  drum(shadow,2.12,2.18,.68,0,2.48,0);
  drum(shell,1.87,2.32,.31,0,2.93,0);
  drum(gold,1.73,1.76,.13,0,3.14,0);
  part(new T.SphereGeometry(1.62,24,10,0,2*pi,0,pi/2),0x237399,0,3.18,0);
  for(let i=0;i<4;i++){
    const angle=pi/8+i*pi/4;
    part(new T.TorusGeometry(1.625,.047,6,20,pi),shell,0,3.18,0,0,angle);
  }
  drum(gold,.3,.45,.16,0,4.8,0);
  for(let i=0;i<8;i++){
    const a=pi*i/4;
    box(shell,.2,.84,.18,2.14*Math.sin(a),2.51,2.14*Math.cos(a),0,a);
  }
  // Round airlock and fold-down steps.
  drum(steel,.77,.81,.56,0,1.96,2.22,pi/2);
  drum(gold,.68,.72,.12,0,1.96,2.53,pi/2);
  drum(shadow,.55,.57,.1,0,1.96,2.63,pi/2);
  box(shell,.04,.94,.04,0,1.96,2.69);
  for(let i=0;i<4;i++)box(steel,1.43,.16,.4,0,1.28-i*.24,2.64+i*.37);
  for(const side of [-1,1]){
    strut(gold,.05,[.69*side,1.78,2.48],[.69*side,.94,3.86]);
    strut(steel,.08,[.64*side,1.12,2.36],[.64*side,.38,3.74]);
    strut(steel,.06,[.69*side,.42,3.82],[.69*side,.94,3.82]);
  }
  // Communications mast and the connected core sampler.
  strut(steel,.21,[-1.76,1.23,-1.32],[-2.8,5.1,-1.32]);
  strut(gold,.1,[-2.8,5.1,-1.32],[-4.38,1.12,-.3]);
  drum(shadow,.31,.44,.57,-2.8,5.13,-1.32);
  box(steel,3.2,.34,1.18,-3.42,1.22,0);
  drum(trim,1.1,1.05,.45,-4.63,1.23,0);
  for(const side of [-1,1]){
    box(gold,.2,2.36,.25,-4.63+side*.86,2.48,0);
    strut(steel,.087,[-4.63+side*.86,1.22,.64],[-4.63+side*.86,3.36,0]);
  }
  drum(shell,.78,1.13,.42,-4.63,3.55,0);
  drum(trim,.57,.72,.24,-4.63,3.85,0);
  // Staggered blue photovoltaic cells on the tracking wing.
  strut(steel,.17,[2,1.3,0],[4.73,2.28,0]);
  strut(gold,.085,[2.21,1.83,0],[4.73,2.28,0]);
  box(gold,4.33,.15,3.4,4.91,2.5,0,.52);
  box(shadow,4.2,.14,3.28,4.91,2.54,.02,.52);
  for(let i=0;i<6;i++)for(let j=-2;j<=2;j++){
    box((i+j)%2?0x275198:0x356db0,.628,.06,.579,3.2+i*.686,2.64-j*.321,.09+j*.56,.52);
  }
}

function annex({box,drum,strut}){
  // A second-level processing ring and two pressure vessels.
  box(steel,6.1,.47,1.75,0,1.2,-2.53);
  for(const side of [-1,1]){
    const x=side*2.27,z=-2.63;
    drum(steel,.77,.69,.46,x,1.56,z);
    drum(shell,.73,.73,2.16,x,2.79,z);
    drum(trim,.48,.74,.41,x,4.03,z);
    drum(gold,.31,.41,.26,x,4.3,z);
    for(const y of [2.06,3.4])drum(steel,.77,.77,.15,x,y,z);
    strut(steel,.095,[x,3.85,z],[0,3.85,-2.63]);
  }
  box(shadow,1.4,.48,1.31,0,3.88,-2.63);
  for(let i=-2;i<=2;i++)box(gold,.14,1.54,1.15,i*.27,3.02,-2.63);
  strut(steel,.11,[2.21,1.2,1.18],[2.91,4.97,1.22]);
  drum(trim,.21,.29,.47,2.91,5.06,1.22);
}

function dish({part,drum,strut}){
  // A shallow parabolic reflector and its feed horn, aimed along local +Y.
  part(new T.SphereGeometry(.23,12,8),steel,0,-.37,0);
  drum(steel,.19,.18,.32,0,-.22,0);
  const profile=[new T.Vector2(0,-.17),new T.Vector2(.83,.06),new T.Vector2(1.46,.56)];
  for(let i=6;i>=0;i--)profile.push(new T.Vector2(.24*i,.017*i*i));
  part(new T.LatheGeometry(profile,24),shell,0,0,0);
  part(new T.TorusGeometry(1.46,.074,6,24),trim,0,.59,0,pi/2);
  for(let i=0;i<3;i++){
    const a=2*pi*i/3;
    strut(steel,.042,[1.42*Math.cos(a),.59,1.42*Math.sin(a)],[0,1.53,0]);
  }
  drum(shadow,.19,.28,.38,0,1.48,0);
  drum(gold,.15,.21,.21,0,1.75,0);
}

const supports=[[-1.49,-1.44],[1.49,-1.44],[-1.49,1.44],[1.49,1.44],[-4.63,.73],[-4.63,-.73]];
function build(scene){
  const root=new T.Group(),deck=new T.Group();
  root.name='surface-outpost';
  root.scale.setScalar(unit);
  scene.add(root);
  root.add(deck);
  const hull=new T.MeshPhongMaterial({vertexColors:true,specular:0x465667,shininess:38});
  const lights=new T.MeshBasicMaterial({vertexColors:true});
  assembly(deck,'observatory',hull,laboratory);
  const second=assembly(deck,'processing',hull,annex);
  const antenna=assembly(deck,'antenna',hull,dish);
  // Pivot at the ball joint so the mast clears the bowl at full tilt.
  antenna.geometry.translate(0,.37,0);
  antenna.position.set(-2.8,5.48,-1.32);
  const corer=assembly(deck,'corer',hull,({drum})=>{
    drum(steel,.27,.34,2.91,0,1.97,0);
    drum(shadow,.51,.39,.58,0,2.36,0);
    drum(gold,.36,.48,.28,0,2.02,0);
    drum(steel,.39,.09,.69,0,.31,0);
  });
  const signal=assembly(deck,'signal',lights,({box,drum})=>{
    drum(0xffffff,.21,.24,.24,0,4.99,0);
    drum(0xffffff,.41,.47,.17,-4.63,4.02,0);
    for(const side of [-1,1])box(0xffffff,.48,.1,.11,.83*side,2.46,2.02,0,.39*side);
    box(0xffffff,.58,.12,.08,0,2.22,2.73);
  });
  const legs=new T.InstancedMesh(new T.CylinderGeometry(.14,.28,1,8),new T.MeshPhongMaterial({color:steel}),supports.length);
  legs.name='leveling-jacks';
  root.add(legs);
  const geometry=new T.PlaneGeometry(16,10,16,10).rotateX(-pi/2);
  const pos=geometry.attributes.position,rgba=[];
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i);
    const falloff=Math.max(0,1-(x/8)**2-(z/5)**2);
    rgba.push(.009,.014,.04,.54*falloff**1.45);
  }
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgba,4));
  const shade=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}));
  root.add(shade);

  // Align to the actual relief. Sample the support feet and the contact
  // shadow in this same tangent frame only when changing sites.
  function place(body,station){
    const axis=new V().fromArray(station.anchor);
    const up=new V().fromArray(reliefNormal(body.id,station.anchor));
    const toward=new V().fromArray(sites.get(station.key)).sub(axis);
    if(toward.lengthSq()<1e-12)toward.fromArray(surfaceHeading(station.anchor));
    const right=new V().crossVectors(up,toward).normalize();
    const front=new V().crossVectors(right,up);
    const matrix=new T.Matrix4().makeBasis(right,up,front);
    root.quaternion.setFromRotationMatrix(matrix);
    const origin=axis.multiplyScalar(body.radius+reliefHeight(body.id,station.anchor));
    root.position.fromArray(body.position).add(origin);
    const p=new V(),normal=new V(),n=[];
    function floor(x,z){
      p.copy(origin).addScaledVector(right,unit*x).addScaledVector(front,unit*z);
      let y=0;
      for(let i=0;i<3;i++){
        const radius=p.length();
        normal.copy(p).divideScalar(radius);
        const dy=(body.radius+reliefHeight(body.id,normal.toArray(n))-radius)*normal.dot(up);
        y+=dy;
        if(Math.abs(dy)<.00004)break;
        p.addScaledVector(up,dy);
      }
      return y/unit;
    }
    for(let i=0;i<pos.count;i++)pos.setY(i,floor(pos.getX(i),pos.getZ(i))+.026);
    pos.needsUpdate=true;
    geometry.computeBoundingSphere();
    const feet=supports.map(([x,z])=>floor(x,z));
    deck.position.y=Math.max(0,Math.max(...feet)-.42);
    for(let i=0;i<supports.length;i++){
      const [x,z]=supports[i],low=feet[i]-.09,high=deck.position.y+1.23;
      legs.setMatrixAt(i,matrix.makeScale(1,high-low,1).setPosition(x,(high+low)/2,z));
    }
    legs.instanceMatrix.needsUpdate=true;
    legs.computeBoundingSphere();
  }

  function animate(station,transit,time,motion){
    const t=motion?time:0,full=station.stock>=station.capacity;
    second.visible=station.level>=2;
    antenna.rotation.set(1.04+.13*Math.sin(t*.47),.42+.59*Math.sin(t*.36),0,'YXZ');
    corer.position.set(-4.63,full?.35:.21*Math.sin(t*4.2),0);
    lights.color.setHex(transit?0xffa747:full?0xff6452:0x77fffa).multiplyScalar(.90+.1*Math.cos(t*3));
  }

  function dispose(){
    root.removeFromParent();
    root.traverse(o=>o.geometry?.dispose());
    legs.dispose();
    for(const material of [hull,lights,legs.material,shade.material])material.dispose();
  }
  return {root,place,animate,dispose};
}

// Survey footprints overlap on the small moons. Use the nearest anchor,
// independent of construction order, and reuse the same model.
export function createOutpostModel(scene){
  let model,placed;
  const axis=new V(),ray=new V(),offset=new V(),target=new V();
  function hide(){if(model)model.root.visible=false;}
  function update(network,body,normal,player,camera,time,motion){
    let station,best=1.12**2;
    for(const s of network.stations){
      if(s.id!==body.id)continue;
      const d2=axis.fromArray(s.anchor).distanceToSquared(normal)*body.radius**2;
      if(d2<best){station=s;best=d2;}
    }
    if(!station){hide();return;}
    axis.fromArray(station.anchor);
    model??=build(scene);
    if(placed!==station){
      model.place(body,station);
      placed=station;
    }
    // A vehicle can drive through or park on the anchor. Cut the building
    // away only while it would block the player's line of sight.
    target.copy(player).addScaledVector(normal,.019);
    ray.subVectors(camera.position,target);
    offset.subVectors(model.root.position,target).addScaledVector(axis,.028);
    const t=T.MathUtils.clamp(offset.dot(ray)/ray.lengthSq(),0,1);
    model.root.visible=offset.addScaledVector(ray,-t).lengthSq()>.060**2;
    if(model.root.visible){
      const transit=network.shipments?.some(s=>s.from===station.key || s.to===station.key);
      model.animate(station,transit,time,motion);
    }
  }
  return {update,hide,dispose(){model?.dispose();}};
}
