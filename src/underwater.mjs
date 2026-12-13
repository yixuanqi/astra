import * as T from 'three';
import {eachFormation,eachSite} from './landforms.mjs';
import {bayNormal,bayReading,bayForward,bayRight,archCenter} from './echo-bay.mjs';
import {diveConfig,archCeiling} from './dive.mjs';

const {scale,archY,halfLength,halfWidth,roofTop}=diveConfig;
const V=T.Vector3,Y=new V(0,1,0),tau=2*Math.PI;
const {clamp}=T.MathUtils;

// World-space shafts, refracted sunlight and distance haze are shared by
// the water column and the seabed. No screen-locked overlay when looking up.
const light=/*glsl*/`
  uniform float time,radius;
  uniform vec3 eye,up,tangent,across;
  uniform sampler2D field;
  vec2 chart(vec3 p){return vec2(dot(p,tangent),dot(p,across));}
  float silk(vec2 p){
    vec2 w=texture2D(field,p*.27+vec2(time*.024,0.)).gb;
    vec2 q=p+.073*w;
    return texture2D(field,q+vec2(.032,-.021)*time).r*
      texture2D(field,q.yx*1.19+.029*time).r;
  }
  vec3 water(vec3 ray) {
    float y=dot(ray,up),depth=radius-length(eye);
    vec3 sun=normalize(up+.49*across-.25*tangent);
    float beam=max(.0,dot(ray,sun));
    vec3 haze=mix(vec3(.003,.026,.077),vec3(.015,.305,.416),smoothstep(-.38,.66,y));
    vec2 q=chart(eye+sun*depth);
    vec2 uv=chart(ray-sun*dot(ray,up));
    float rays=texture2D(field,6.*q+1.8*uv+.023*time).g;
    float fine=texture2D(field,11.*q+4.*uv+vec2(.01,-.016)*time).g;
    haze+=vec3(.036,.21,.192)*(.56*rays+.34*fine)*(.42+beam);
    return haze*exp(-5.*depth);
  }
`;

const ceiling=/*glsl*/`
  ${light}
  varying vec3 direction;
  #ifdef ANCHORAGE
    varying vec3 site;
  #endif
  void main(){
    vec3 ray=normalize(direction);
    vec3 col=water(ray);
    float b=dot(eye,ray);
    if(b>-.15){
      float path=sqrt(max(.0,b*b+radius*radius-dot(eye,eye)))-b;
      vec2 p=chart(eye+ray*path);
      float facets=texture2D(field,p*5.7+.035*time).g;
      float wave=silk(p*7.1);
      float cosA=dot(up,ray)+.14*(facets-.5)+.12*wave;
      float window=smoothstep(.58,.736,cosA);
      float sun=max(0.,dot(ray,normalize(up+.49*across-.25*tangent)));
      float glow=pow(sun,16.)+.89*pow(sun,165.);
      vec3 ice=vec3(.018,.27,.35)+vec3(.11,.43,.46)*facets;
      vec3 sky=mix(ice,vec3(.34,.78,.77),window);
      sky+=vec3(.55,.64,.51)*(wave+glow*(.21+window));
      col=mix(col,sky,exp(-4.6*path)*smoothstep(-.01,.32,cosA));
    }
    gl_FragColor=vec4(col,1.);
    #ifdef ANCHORAGE
      float distanceToShip=length(site);
      float wake=sin(distanceToShip*650.-time*3.3);
      float ring=exp(-abs(distanceToShip-.037)*68.);
      gl_FragColor=vec4(.81*col+vec3(.24,.39,.46)*ring*max(.0,wake),
        (.53+.19*ring)*(1.-smoothstep(.069,.14,distanceToShip)));
    #endif
    #include <colorspace_fragment>
  }
`;

const terrainVertex=/*glsl*/`
  uniform float time;
  uniform vec3 sub,eye,up;
  varying vec3 point;
  varying float tip;
  void main(){
    vec4 local=vec4(position,1.);
    tip=.0;
    #ifdef USE_INSTANCING
      tip=max(.0,local.y);
      #ifdef GRASS
        local.x+=sin(time*1.35+instanceMatrix[3].x*47.)*.34*tip*tip;
        float wake=1.-smoothstep(.015,.037,distance(sub,instanceMatrix[3].xyz));
        local.y*=1.-.79*wake;
      #endif
      #ifdef REEF
        // Cut away a whole column if the orbiting camera passes through
        // it. Looking along or down onto the beam never opens a hole in it.
        vec3 v=instanceMatrix[3].xyz-eye,arm=sub-eye;
        arm-=up*dot(arm,up);
        v-=up*dot(v,up);
        float t=clamp(dot(v,arm)/max(.000001,dot(arm,arm)),.0,1.);
        if(length(v-t*arm)<length(instanceMatrix[0].xyz)+.006){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
      #endif
      local=instanceMatrix*local;
    #endif
    point=local.xyz;
    gl_Position=projectionMatrix*modelViewMatrix*local;
  }
`;

const terrainFragment=/*glsl*/`
  ${light}
  uniform vec3 sub,heading,lateral,arch;
  uniform float lamps;
  varying vec3 point;
  varying float tip;
  void main(){
    vec3 v=point-eye;
    float dist=length(v);
    vec3 n=normalize(cross(dFdx(point),dFdy(point)));
    vec3 sun=normalize(up+.49*across-.25*tangent);
    float slope=abs(dot(n,up));
    float depth=radius-length(point);
    vec2 p=chart(point)+vec2(.43,.93)*depth;
    float coarse=texture2D(field,p*2.37).g;
    float rough=texture2D(field,p*14.).b;
    float grain=texture2D(field,p*81.).b;
    float direct=max(0.,dot(n,sun));
    vec3 delta=point-sub;
    // Shaft of each lamp follows vehicle pitch, including at a drop-off.
    float forward=dot(delta,heading);
    vec3 side=delta-heading*forward+.18*forward*up;
    float cone=length(side-lateral*sign(dot(side,lateral))*.01064)/(.007+.42*max(.0,forward));
    float spot=lamps*(1.-smoothstep(.18,1.,cone))*smoothstep(.009,.023,forward)
      *(1.-smoothstep(.024,.24,forward));
    vec3 relative=point-arch;
    float shadow=1.-smoothstep(.045,.118,abs(dot(relative,across)));
    shadow*=1.-smoothstep(.125,.207,abs(dot(relative,tangent)));
    shadow*=smoothstep(.025,.064,depth);
    float ripple=sin(1140.*p.x+380.*p.y+6.*coarse+1.67*sin(83.*p.y));
    vec3 sand=mix(vec3(.09,.298,.288),vec3(.62,.635,.425),coarse);
    sand*=.96+.08*ripple*(1.-smoothstep(.06,.26,dist));
    vec3 rock=mix(vec3(.010,.023,.061),vec3(.138,.32,.262),.64*rough+.36*coarse);
    float band=fract(depth*51.+.92*coarse+.075*rough+sin(p.x*42.+p.y*36.)*.24);
    rock+=vec3(.06,.08,.07)*smoothstep(.74,.91,band);
    vec3 albedo=rock;
    #ifdef BED
      albedo=mix(rock,sand,smoothstep(.70,.97,slope+.17*(rough-.5)));
    #endif
    #ifdef REEF
      float veins=texture2D(field,p*3.05+coarse*.34).g;
      float shelf=smoothstep(.1,.77,slope+.63*veins-.43*rough);
      albedo*=.51+.81*coarse+.28*rough;
      albedo+=vec3(.19,.21,.045)*shelf*veins;
    #endif
    #ifdef GRASS
      vec3 coral=mix(vec3(.95,.107,.051),vec3(1.,.84,.27),tip*tip);
      vec3 frond=mix(vec3(.002,.089,.116),vec3(.13,.99,.52),tip*tip);
      albedo=mix(frond,coral,smoothstep(.50,.58,coarse));
    #endif
    float beams=silk(chart(point+sun*depth)*5.4);
    float sunlit=(.45+.65*direct)*(1.-.75*shadow);
    vec3 col=albedo*(vec3(.71,1.,.95)*sunlit*(.66+.25*rough+.34*grain+1.59*beams)+.14);
    col*=exp(-vec3(17.,7.,4.)*max(0.,depth));
    col+=spot*(albedo+vec3(.13,.19,.18))*.69;
    col*=1.-.57*lamps*(1.-smoothstep(.009,.027,length(chart(delta))))*
      (1.-smoothstep(.02,.10,-dot(delta,up)));
    #ifdef GRASS
      col+=.32*albedo*pow(max(.0,tip),4.);
    #endif
    #ifdef REEF
      // Brightly coloured mineral seams follow the eroded outcrop.
      float seam=smoothstep(.56,.92,band)*smoothstep(.45,.85,veins+.23*coarse);
      col+=vec3(.034,.183,.164)*seam*(.36+.64*rough);
    #endif
    vec3 haze=water(v/dist);
    float fog=1.-exp(-7.*dist*dist);
    col=mix(col,haze,max(fog,smoothstep(.32,.485,dist)));
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
  }
`;

// A repeatable tile of cell edges, filtered low-frequency currents and
// sediment. Generated once on first dive, mipmapped for grazing angles.
function makeField(){
  const size=192,array=new Uint8Array(size*size*4);
  let seed=11821;
  function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  const cells=Array.from({length:64},()=>[random(),random(),random()]);
  for(let i=0;i<size*size;i++){
    const x=(i%size)*8/size,y=Math.floor(i/size)*8/size;
    let first=10,second=10,s=0,w=0;
    for(let u=Math.floor(x)-1;u<=Math.floor(x)+1;u++){
      for(let v=Math.floor(y)-1;v<=Math.floor(y)+1;v++){
        const cell=cells[((u+8)%8)*8+(v+8)%8];
        const d=(u+.19+.62*cell[0]-x)**2+(v+.19+.62*cell[1]-y)**2;
        if(d<first){second=first;first=d;}else second=Math.min(second,d);
        const weight=Math.max(0,1-d*.64)**3;
        s+=cell[2]*weight;w+=weight;
      }
    }
    array[i*4]=56+199*Math.exp(-11*(second-first));
    array[i*4+1]=255*s/w;
    array[i*4+2]=255*random();
    array[i*4+3]=255;
  }
  const field=new T.DataTexture(array,size,size);
  field.wrapS=field.wrapT=T.RepeatWrapping;
  field.magFilter=T.LinearFilter;
  field.minFilter=T.LinearMipmapLinearFilter;
  field.generateMipmaps=field.needsUpdate=true;
  return field;
}

function mesh(vertices){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  return g;
}
function loft(verts,row,prev){
  if(!prev)return row;
  for(let i=0;i<row.length;i++){
    const k=(i+1)%row.length;
    verts.push(...prev[i],...row[i],...prev[k],...prev[k],...row[i],...row[k]);
  }
  return row;
}

// Sample the physical inner curve. Intermediate rock bands erode inward,
// preserving the clear span under the lintel and the flat upper ledge.
function lintel(radius){
  const verts=[];
  let prev;
  for(let j=0;j<=36;j++){
    const x=halfWidth*(j/18-1),bottom=archCeiling(x);
    const row=[];
    for(let i=0;i<12;i++){
      const a=i*tau/12;
      const bevel=z=>Math.sign(z)*Math.pow(Math.abs(z),.31);
      const edge=bevel(Math.cos(a))*(.91+.05*Math.sin(3*j+4*i)+.04*Math.cos(.59*j+i));
      const y=archY+edge*halfLength;
      const erosion=i===3 || i===9 ? 0 : .06+.049*Math.sin(27*i+9*j);
      const depth=roofTop+.5*(bottom-roofTop)*(1+(1-erosion)*bevel(Math.sin(a)));
      row.push(bayNormal(x,y).map(v=>v*(radius-depth*scale)));
    }
    prev=loft(verts,row,prev);
    if(j===0 || j===36)loft(verts,row,row.map(()=>row[0]));
  }
  return mesh(verts);
}
function pillar(){
  const verts=[];
  let prev;
  for(let j=0;j<16;j++){
    const row=[];
    for(let i=0;i<19;i++){
      const a=i*tau/19;
      const r=.845+.081*Math.sin(i*48+j*.21)+.046*Math.cos(5*a+j*.52)+.049*Math.sin(j*47+i*.36);
      row.push([Math.cos(a)*r,-j/15,Math.sin(a)*r]);
    }
    prev=loft(verts,row,prev);
  }
  for(let i=0;i<9;i++){
    const a=i*tau/9,offset=.71+.06*Math.sin(i*82),height=.033+.16*(.5+.5*Math.cos(13*i));
    let ring;
    for(let j=0;j<5;j++){
      const w=[.01,.18,.23,.20,.15][j];
      const row=[];
      for(let m=0;m<7;m++){
        const b=m*tau/7;
        row.push([Math.cos(a)*offset+w*Math.cos(b),-height-j*.19+.013*Math.sin(m),
          Math.sin(a)*offset+w*Math.sin(b)]);
      }
      ring=loft(verts,row,ring);
    }
  }
  return mesh(verts);
}
function fronds(){
  const verts=[];
  for(let i=0;i<8;i++){
    const a=i*2.41,dx=Math.cos(a),dz=Math.sin(a);
    let prev;
    for(let j=0;j<=4;j++){
      const t=j*.25,w=.073*(1-.92*t*t),lean=(.10+.65*t)*(i/8)+.053*Math.sin(8*t);
      const row=[-1,1].map(s=>[dx*lean-s*dz*w,t*(1-.06*i)-.045,dz*lean+s*dx*w]);
      if(prev)verts.push(...prev[0],...row[0],...prev[1],...prev[1],...row[0],...row[1]);
      prev=row;
    }
  }
  return mesh(verts);
}

function makeSeabed(root,uniforms){
  function material(key){
    return new T.ShaderMaterial({uniforms,defines:{[key]:1},
      side:T.DoubleSide,vertexShader:terrainVertex,fragmentShader:terrainFragment});
  }
  const reef=material('REEF');
  const gate=new T.Mesh(lintel(uniforms.radius.value),reef);
  const columns=new T.InstancedMesh(pillar(),reef,64);
  const rocks=new T.InstancedMesh(new T.DodecahedronGeometry(1),material('STONE'),1100);
  const grass=new T.InstancedMesh(fronds(),material('GRASS'),770);
  const detail=[columns,rocks,grass];
  const size=84;
  const geometry=new T.PlaneGeometry(1,1,size,size);
  const positions=geometry.attributes.position;
  const bed=new T.Mesh(geometry,material('BED'));
  for(const obj of [bed,...detail]){
    obj.frustumCulled=false;
    root.add(obj);
  }
  root.add(gate);
  const anchor=new V(),home=new V(),right=new V(),forward=new V(),p=new V();
  const pose=new T.Object3D(),sample=[],reading={};
  let quality;
  function put(group,x,y,z,depth,width,height,length,angle){
    if(group.count>=group.instanceMatrix.count)return;
    p.set(x,y,z);
    pose.position.copy(p).multiplyScalar(uniforms.radius.value-depth);
    pose.quaternion.setFromUnitVectors(Y,p);
    pose.rotateY(angle);
    pose.scale.set(width,height,length);
    pose.updateMatrix();
    group.setMatrixAt(group.count++,pose.matrix);
  }
  function update(body,r,normal,tier){
    const R=body.radius;
    if(anchor.distanceTo(normal)*R<.104 && home.equals(p.fromArray(r.home)) && quality===tier)return;
    anchor.copy(normal);home.fromArray(r.home);
    quality=tier;
    for(const group of detail)group.count=0;
    // The patch follows the sphere. Its cover extends past the fully
    // opaque haze even after a camera orbit and a complete update interval.
    right.fromArray(bayRight);
    if(Math.abs(right.dot(normal))>.86)right.fromArray(bayForward);
    right.projectOnPlane(normal).normalize();
    forward.crossVectors(normal,right);
    for(let i=0;i<=size;i++)for(let j=0;j<=size;j++){
      p.copy(normal).addScaledVector(right,(i-size/2)*.0168/R)
        .addScaledVector(forward,(j-size/2)*.0168/R).normalize();
      const depth=bayReading(p.toArray(sample),reading).depth;
      p.multiplyScalar(R-scale*depth);
      positions.setXYZ(i+j*(size+1),p.x,p.y,p.z);
    }
    positions.needsUpdate=true;
    eachFormation(body,r.normal,r.home,.81,(x,y,z,width,id,kind,angle,span)=>{
      put(columns,x,y,z,-.008,width,.29,width,id*1.04);
      if(!(span>.13))return;
      // Encrusted shelves on both feet make the opening recognizable
      // even from deep water looking back toward the lagoon.
      for(let j=0;j<42;j++){
        const a=j*2.4,s=.5+.5*Math.sin(38*j);
        const base=.057+.101*((j*.618)%1);
        const reach=.052-.004*s;
        const n=bayNormal((kind===2?-halfWidth:halfWidth)+reach*Math.cos(a),archY+reach*Math.sin(a));
        put(rocks,...n,base,.013,.003+.002*s,.013,a);
        if(s>.42)put(grass,...n,base,.012,.018*s,.016,a);
      }
    });
    eachSite(R,r.normal,.65,.022,(x,y,z,id)=>{
      if((id&255)>(tier==='low'?83:148))return;
      sample[0]=x;sample[1]=y;sample[2]=z;
      const depth=bayReading(sample,reading).depth*scale;
      const s=((id>>>8)&255)/255,a=(id>>>16)*tau/65536;
      const radius=.002+.012*s*s;
      if(id&1)put(rocks,x,y,z,depth+.0009,radius,.002+.006*s,.85*radius,a);
      else put(grass,x,y,z,depth+.0005,.003+.011*s,.004+.017*s,.004+.010*s,a);
    },.97);
    for(const group of detail)group.instanceMatrix.needsUpdate=true;
  }
  return update;
}

// Suspended matter wraps around a volume in world coordinates rather than
// following a turn. Small vent bubbles rise and fade at the air interface.
function motes(uniforms){
  const vertices=[];
  for(let i=0;i<890;i++){
    vertices.push((i*.75487766)%1,(i*.56984029)%1,(i*.43865842)%1);
  }
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:/*glsl*/`
      uniform float time,radius,lamps;
      uniform vec3 eye,up,sub,lateral,heading;
      varying float alpha,vent;
      void main(){
        vec3 p;
        vent=gl_VertexID<42?1.:0.;
        if(vent>.5){
          float t=fract(time*.94+position.y);
          vec3 dir=normalize(cross(lateral,heading));
          p=sub-heading*(.012+.023*t)+lateral*(.0106*sign(position.z-.5)+.003*t*sin(position.x*30.+time*4.));
          p+=up*t*t*.055-dir*.002;
          alpha=.72*(1.-t)*lamps;
        }else{
          vec3 seed=position*.41+up*(time*.006);
          p=eye+mod(seed-eye,.41)-.205;
          alpha=.48*(1.-smoothstep(.054,.205,distance(p,eye)));
        }
        alpha*=smoothstep(.0,.004,radius-length(p));
        vec4 w=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*w;
        gl_PointSize=clamp((.078+.17*position.y+.49*vent)/max(.008,-w.z),1.,6.+8.*vent);
      }
    `,
    fragmentShader:/*glsl*/`
      varying float alpha,vent;
      void main(){
        float r=length(2.*gl_PointCoord-1.);
        float a=(1.-smoothstep(.61,1.,r))*alpha;
        a*=mix(1.,.16+smoothstep(.44,.67,r),vent);
        gl_FragColor=vec4(.45,.96,1.,a);
        #include <colorspace_fragment>
      }
    `
  });
  const cloud=new T.Points(mesh(vertices),material);
  cloud.frustumCulled=false;
  return cloud;
}

function projectors(){
  // A translucent cone connects each lamp to its spot on the seafloor.
  const geometry=new T.CylinderGeometry(.0018,.068,.16,48,8,true);
  geometry.translate(0,-.08,0);
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:/*glsl*/`
      varying float power;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        float edge=abs(dot(normalize(-p.xyz),normalMatrix*normal));
        power=pow(uv.y,2.5)*smoothstep(.0,.75,edge);
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:/*glsl*/`
      varying float power;
      void main(){
        gl_FragColor=vec4(.56,.97,1.,.107*power);
        #include <colorspace_fragment>
      }
    `
  });
  const lamps=new T.Group();
  for(const sign of [-1,1]){
    const beam=new T.Mesh(geometry,material);
    beam.position.set(sign*.01064,-.0026,-.0126);
    beam.rotation.x=Math.PI*.5-.18;
    lamps.add(beam);
  }
  return lamps;
}

export function createUnderwater(scene){
  const root=new T.Group();
  const uniforms={time:{value:0},radius:{value:10},lamps:{value:1},field:{value:makeField()}};
  for(const name of ['eye','up','tangent','across','sub','heading','lateral','arch']){
    uniforms[name]={value:new V()};
  }
  const {eye,up,tangent,across,sub,heading,lateral,arch}=uniforms;
  arch.value.fromArray(archCenter).multiplyScalar(uniforms.radius.value);
  const background=new T.Color(0x146782),fog=new T.FogExp2(background,2.78);
  const surface=new T.Mesh(new T.BoxGeometry(2,2,2),new T.ShaderMaterial({
    uniforms,side:T.BackSide,depthWrite:false,
    vertexShader:/*glsl*/`
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:ceiling
  }));
  // A transparent patch at the air-water boundary puts the actual
  // parked rocket behind the moving surface, visible through its wake.
  const anchorage=new T.Mesh(new T.PlaneGeometry(.28,.28,12,12).rotateX(-Math.PI/2),
    new T.ShaderMaterial({
      uniforms,defines:{ANCHORAGE:1},depthWrite:false,side:T.BackSide,transparent:true,
      vertexShader:/*glsl*/`
        uniform float radius;
        varying vec3 direction;
        varying vec3 site;
        void main(){
          site=position;
          vec3 p=position;
          p.y=-dot(p,p)*.5/radius;
          direction=(modelMatrix*vec4(p,1.)).xyz-cameraPosition;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }
      `,
      fragmentShader:ceiling
    }));
  const particles=motes(uniforms),lights=projectors();
  const bed=makeSeabed(root,uniforms);
  surface.renderOrder=-9;
  root.add(surface,anchorage,particles,lights);scene.add(root);

  const tmp=new V(),sample=[],reading={};
  function update(body,r,car,camera,look,normal,time,motion,show,tier){
    root.visible=true;
    // The camera is inside the ocean. Clear the flight pass, whose
    // atmosphere and exterior sphere are only valid from above the water.
    scene.background=background;
    scene.fog=fog;
    root.position.fromArray(body.position);
    const R=body.radius;
    const d=r.dive;
    sub.value.subVectors(car.position,root.position);
    lights.visible=show;
    lights.position.copy(sub.value);
    lights.quaternion.copy(car.quaternion);
    anchorage.visible=show && r.range<.48;
    anchorage.quaternion.setFromUnitVectors(Y,tmp.fromArray(r.home));
    anchorage.position.copy(tmp).multiplyScalar(R);
    heading.value.set(0,0,-1).applyQuaternion(car.quaternion);
    lateral.value.set(1,0,0).applyQuaternion(car.quaternion);
    up.value.copy(normal);
    tangent.value.fromArray(bayRight);
    across.value.fromArray(bayForward);
    if(Math.abs(normal.dot(arch.value)/R)<.72){
      // In the open ocean choose a stable projection on the other faces.
      const axis=Math.abs(normal.dot(tangent.value))>.71?tangent.value:across.value;
      axis.crossVectors(tangent.value,across.value);
    }
    uniforms.time.value=motion?time:0;
    uniforms.lamps.value=show?1:0;
    particles.geometry.setDrawRange(0,tier==='low'?505:890);
    // Constrain only the camera, never the vehicle. The camera can also
    // be angled up into the sunlit surface when the hull is on the bottom.
    const pos=eye.value.subVectors(camera.position,root.position);
    const horizontal=tmp.subVectors(pos,sub.value).projectOnPlane(normal);
    const arm=horizontal.length();
    if(arm<.062)pos.addScaledVector(horizontal,(.062-arm)/Math.max(.0001,arm));
    const depth=R-pos.length();
    let high=.0025,low=.28,over=.28,under=0;
    const hull=d.depth*scale;
    // At a cliff or a lintel both endpoints may be in open water even
    // though the sight line crosses rock. Bound the camera depth at each
    // station along its arm, accounting for the hull's share of the ray.
    for(let j=1;j<=8;j++){
      const t=j/8;
      tmp.lerpVectors(sub.value,pos,t).normalize();
      bayReading(tmp.toArray(sample),reading);
      const offset=(1-t)*hull;
      low=Math.min(low,(reading.depth*scale-.004-offset)/t);
      if(!reading.inBay || Math.abs(reading.y-archY)>halfLength+.001 ||
        Math.abs(reading.x)>halfWidth+.001)continue;
      over=Math.min(over,(roofTop*scale-.004*t-offset)/t);
      under=Math.max(under,(archCeiling(reading.x)*scale+.004*t-offset)/t);
    }
    // When orbiting directly in front of a vertical face, prefer looking
    // over it from shallow water. Never put the eye below the seabed.
    if(under>low || (d.depth<roofTop && over>=high))low=Math.max(high,Math.min(low,over));
    else high=Math.max(high,under);
    pos.setLength(R-clamp(depth,high,low));
    camera.position.copy(pos).add(root.position);
    tmp.copy(camera.up);
    camera.up.copy(normal);
    camera.lookAt(look);
    camera.up.copy(tmp);
    surface.position.copy(pos);
    bed(body,r,normal,tier);
  }
  function hide(){
    root.visible=false;
    scene.background=null;
    scene.fog=null;
  }
  function dispose(){
    hide();
    const resources=new Set();
    root.traverse(o=>{
      if(o.isInstancedMesh)resources.add(o);
      if(o.geometry)resources.add(o.geometry);
      if(o.material)resources.add(o.material);
    });
    for(const item of resources)item.dispose();
    uniforms.field.value.dispose();
    root.removeFromParent();
  }
  return {update,hide,dispose,get active(){return root.visible;}};
}
