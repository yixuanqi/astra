import * as T from 'three';
import {riftEntry,riftExit,riftPaths,riftPoint,riftRocks} from './rift-hull.mjs';

const vec=p=>new T.Vector3(...p);
const paths=[riftPaths.wide,riftPaths.narrow].map(path=>path.map(vec));
const axis=vec(riftPoint(1,0,0)).sub(vec(riftEntry));
const up=vec(riftPoint(0,1,0)).sub(vec(riftEntry));
const center=vec(riftEntry).lerp(vec(riftExit),.5);

function walls(field,random) {
  const positions=[],normals=[],corners=[],ores=[];
  const lines=paths.map(path=>path.slice(1).map((p,i)=>new T.Line3(path[i],p)));
  const q=new T.Vector3();
  function distance(p,line){
    let d=Infinity;
    for(const edge of line)d=Math.min(d,edge.closestPointToPoint(p,true,q).distanceToSquared(p));
    return Math.sqrt(d);
  }
  const ore=p=>[distance(p,lines[0]),distance(p,lines[1])];
  for(const rock of riftRocks){
    const vertices=rock.vertices.map(vec);
    const smooth=vertices.map(()=>new T.Vector3());
    const tilt=random()-.5;
    const pathDistances=vertices.map(ore);
    const planes=rock.planes.map(p=>vec(p.normal));
    rock.faces.forEach((face,i)=>{
      for(const index of face)smooth[index].add(planes[i]);
    });
    for(const n of smooth)n.normalize();
    // Fan only within a collision plane. Distance to the actual perimeter
    // reaches zero on its edges, never on a triangulation diagonal.
    rock.faces.forEach((face,index)=>{
      const n=planes[index];
      function vertex(p,corner,d,distances){
        positions.push(p.x,p.y,p.z);
        normals.push(n.x,n.y,n.z);
        corners.push(corner.x,corner.y,corner.z,d);
        ores.push(...distances,tilt);
      }
      const center=new T.Vector3();
      for(const i of face)center.add(vertices[i]);
      center.multiplyScalar(1/face.length);
      const distances=ore(center);
      face.forEach((i,j)=>{
        const next=face[(j+1)%face.length],a=vertices[i],b=vertices[next];
        const span=new T.Line3(a,b).closestPointToPoint(center,false,q).distanceTo(center);
        vertex(center,n,span,distances);
        vertex(a,smooth[i],0,pathDistances[i]);
        vertex(b,smooth[next],0,pathDistances[next]);
      });
    });
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  geometry.setAttribute('corner',new T.Float32BufferAttribute(corners,4));
  geometry.setAttribute('ore',new T.Float32BufferAttribute(ores,3));
  const material=new T.ShaderMaterial({
    uniforms:{uField:{value:field},uRight:{value:axis},uUp:{value:up},uCenter:{value:center}},
    vertexShader:/* glsl */`
      attribute vec4 corner;
      attribute vec3 ore;
      varying vec4 vCorner;
      varying vec3 vNormal,vPoint,vOre;
      uniform vec3 uCenter;
      void main(){
        vPoint=position-uCenter;
        vNormal=normal;
        vCorner=corner;
        vOre=ore;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:/* glsl */`
      uniform highp sampler3D uField;
      uniform vec3 uRight,uUp,uCenter;
      varying vec4 vCorner;
      varying vec3 vNormal,vPoint,vOre;
      float field(vec3 p){return textureLod(uField,(p+.5)/64.,0.).r-.5;}
      // Limit bumps and bright flecks to resolvable frequencies. Changing
      // resolution never replaces the seam or displaces a contact point.
      float grain(vec3 p,float scale,float pixel){
        return field(p*scale)*(1.-smoothstep(.26,1.3,pixel*scale));
      }
      void main(){
        vec3 view=(cameraPosition-uCenter)-vPoint;
        float range=length(view);
        vec3 V=view/range;
        vec3 dx=dFdx(vPoint),dy=dFdy(vPoint);
        float pixel=max(length(dx),length(dy));
        float tilt=vOre.z;
        float tint=smoothstep(-1.3,1.3,vOre.x-vOre.y+.14*dot(vPoint,uRight));
        vec3 p=vPoint+tilt*13.;
        float swell=field(p*.64);
        float fault=grain(p,1.86,pixel);
        float chip=grain(p+ .13*swell,5.8,pixel);
        float grit=grain(p,19.,pixel);
        float mica=grain(p,63.,pixel);
        float dust=grain(p,220.,pixel);
        float salt=grain(p,826.,pixel);
        float speck=grain(p,3041.,pixel);
        float silt=grain(p,8421.,pixel);

        // A continuous folded bed cuts across all the faces of a shard.
        vec3 bed=normalize(uUp+tilt*1.24*uRight+vec3(-.14,.02,.2));
        float layer=dot(p,bed)+1.08*swell+.38*fault+.09*chip;
        float band=grain(p+bed*layer*4.,1.61,pixel*4.);
        float seam=abs(fract(layer*(.28+.15*tilt)+.07*band+.021*grit)-.5);
        float aa=min(.22,.44*pixel);
        float heat=smoothstep(-.14,.21,swell+.91*fault+.46*chip-.23*grit);
        float vein=1.-smoothstep(.001,.012+aa,seam);
        float halo=exp(-17.*seam);
        float thread=abs(seam-.053-.109*chip-.09*fault);
        float branch=1.-smoothstep(.002,.008+.6*aa,thread);
        float fissure=abs(fault+.3*chip+.11*grit+.06*mica);
        float split=1.-smoothstep(.017,.087+.29*aa,fissure);
        split*=1.-smoothstep(.04,.15,pixel);
        // Finer cleavages, frost and inclusions appear on a close pass.
        vec3 grainAxis=bed*(1.-tint)+uRight*tint;
        float micro=grain(p+grainAxis*(2.*dot(grainAxis,p)+.005*silt),231.,pixel*2.);
        float chips=abs(mica+.44*dust+.19*salt+.089*speck);
        float crack=(1.-smoothstep(.008,.048,chips))*(1.-smoothstep(.0009,.006,pixel));

        // The field is R8. Differentiating it would amplify a single step
        // into moving bars at the 0.08 u clearance of the closest pass.
        vec3 rough=vec3(chip,band,fault)+.72*vec3(grit,mica,chip)+.52*vec3(dust,salt,speck);
        rough+=.55*vec3(micro,silt,salt);
        vec3 n=normalize(vNormal+.64*(rough-vNormal*dot(vNormal,rough)));
        float edge=1.-smoothstep(0.,.23+.2*fault+.17*chip,vCorner.w);
        n=normalize(mix(n,vCorner.xyz,.58*edge));
        float facing=max(0.,dot(V,n));
        vec3 key=normalize(uRight*.8+uUp*.96+vec3(-.2,0.,-.75));
        float direct=max(0.,dot(key,n));
        float fill=max(0.,dot(n,-uRight-.5*uUp));
        float rim=pow(max(0.,1.-facing),3.);
        float shine=pow(max(0.,dot(normalize(key+V),n)),22.);

        float proximity=1.-smoothstep(4.,11.,min(vOre.x,vOre.y));
        vec3 ore=mix(vec3(1.,.44,.13),vec3(.09,.96,.87),tint);
        float pigment=clamp(.67+.34*swell+.32*chip+.38*band+.38*grit+.35*mica+
                      .35*dust+.46*salt+.43*speck+.47*silt+.51*micro-.19*split-.24*crack,.13,1.36);
        vec3 light=vec3(.064,.075,.121)+vec3(.67,.73,.8)*direct+
                   vec3(.27,.132,.102)*fill+.094*ore*proximity;
        vec3 col=light*pigment;
        col+=vec3(.56,.74,1.)*(.21*rim+.21*shine+.24*edge*direct);
        col+=vec3(.72,.85,1.)*rim*edge*.37;
        float sparks=smoothstep(.37,.59,mica+.54*dust+.35*salt+.23*micro);
        float crystal=smoothstep(.23,.52,speck+.77*silt+.44*salt);
        col+=vec3(1.,.86,.73)*(.27+shine)*(sparks+.62*crystal);
        float fleck=.44*split*smoothstep(.06,.32,chip+grit)*halo;
        float glow=(.105+.895*heat)*(.24+.76*proximity);
        col+=glow*ore*(.89*vein+.36*branch+.68*halo+.07+fleck);
        col+=vec3(.39,.34,.26)*glow*vein;
        float haze=smoothstep(3.,35.,range);
        col=mix(col,vec3(.111,.151,.221),.39*haze);
        col=col/(1.+.24*col);
        gl_FragColor=vec4(col,1.);
      }
    `,
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.name='rift-walls';
  return mesh;
}

// The two trails are lit by their neighbouring seams. Only fine grains
// and translucent light sit off the hulls. Their parallax comes from flight.
function clouds(field,random){
  const geometry=new T.InstancedBufferGeometry();
  geometry.setIndex([0,1,2,0,2,3]);
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  const seeds=[],tints=[];
  function sprinkle(tint,index,fraction,radius,spread){
    const line=paths[tint];
    const center=line[index].clone().lerp(line[index+1],fraction);
    center.addScaledVector(axis,spread*(random()+random()-1));
    center.addScaledVector(up,spread*(random()+random()-1));
    seeds.push(...center.toArray(),radius);
    tints.push(tint);
  }
  paths.forEach((line,tint)=>{
    for(let i=0;i<line.length-1;i++)sprinkle(tint,i,.5,5.4,2.6);
  });
  const layers=tints.length;
  for(let i=0;i<2600;i++)sprinkle(i%2,Math.floor(random()*(paths[i%2].length-1)),
    random(),.004+.025*random()**3,14);
  geometry.setAttribute('seed',new T.InstancedBufferAttribute(new Float32Array(seeds),4));
  geometry.setAttribute('tint',new T.InstancedBufferAttribute(new Float32Array(tints),1));
  const material=new T.ShaderMaterial({
    uniforms:{uField:{value:field}},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:/* glsl */`
      attribute vec4 seed;
      attribute float tint;
      varying vec2 vUV;
      varying vec3 vPoint;
      varying vec4 vTint;
      varying float vCloud;
      void main(){
        vec3 p=seed.xyz-cameraPosition;
        float r=length(p);
        vCloud=step(1.,seed.w);
        float radius=mix(min(.019*r,max(seed.w,.002*r)),seed.w,vCloud);
        vec3 offset=vec3(position.xy*radius,0.);
        vUV=position.xy;
        vPoint=seed.xyz+offset*mat3(viewMatrix);
        vec3 amber=vec3(1.,.5,.21),teal=vec3(.16,.87,.98);
        float fade=(1.-smoothstep(29.,108.,r))*smoothstep(.06+vCloud,1.+vCloud*3.,r);
        vTint=vec4(mix(amber,teal,tint),fade);
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*p+offset,1.);
      }
    `,
    fragmentShader:/* glsl */`
      uniform highp sampler3D uField;
      varying vec2 vUV;
      varying vec3 vPoint;
      varying vec4 vTint;
      varying float vCloud;
      float noise3(vec3 p){return textureLod(uField,p/64.,0.).r;}
      void main(){
        float r2=dot(vUV,vUV);
        float a=.44*exp(-5.*r2);
        if(vCloud>.5){
          float broad=noise3(vPoint*.51);
          float detail=noise3(vPoint*1.73+broad);
          float grain=noise3(6.8*vPoint+detail);
          a=.105*(1.-smoothstep(.01,1.,r2))*broad*(.47+detail+.43*grain);
        }
        gl_FragColor=vec4(vTint.rgb,vTint.a*a);
      }
    `,
  });
  const mist=new T.Mesh(geometry,material);
  geometry.boundingSphere=new T.Sphere(center,42);
  mist.name='rift-dust';
  mist.userData.layers=layers;
  return mist;
}

export function addRift(scene,field,random) {
  const rock=walls(field,random),mist=clouds(field,random);
  scene.add(rock,mist);
  return (camera,quality)=>{
    const distanceSq=camera.position.distanceToSquared(center);
    mist.visible=distanceSq<145**2;
    mist.geometry.instanceCount=mist.userData.layers+(quality==='low'?1300:2600);
  };
}
