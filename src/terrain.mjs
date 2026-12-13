import * as T from 'three';
import {eachFormation,eachSite} from './landforms.mjs';
import {surfaceRegion} from './rover.mjs';
import {ridgeHeight,canyonNormal,canyonHome,rockRadius} from './rock.mjs';

const TAU=2*Math.PI;
// Local meshes use x,z in [-1,1], y=0 at the surface. Flat faces retain
// their silhouette and internal reflections even at the lowest detail tier.
function shape(type) {
  const vertices=[];
  function loft(count,levels,point) {
    let first;
    for(let j=0;j<levels;j++) {
      const row=Array.from({length:count},(_,i)=>point(j,i,TAU*i/count));
      if(first) for(let i=0;i<count;i++) {
        const k=(i+1)%count;
        vertices.push(...first[i],...row[i],...first[k],...first[k],...row[i],...row[k]);
      }
      first=row;
    }
  }
  if(type==='pebble') {
    loft(6,3,(row,i,a)=>{
      const r=[1,.76,0][row]*(.82+.14*Math.sin(i*17));
      return [r*Math.cos(a),[-.13,.46+.12*Math.sin(i),1][row],r*Math.sin(a)];
    });
  } else if(type==='ridge') {
    loft(11,5,(row,i,a)=>{
      const r=[1,.95,.73,.36,0][row]*(.91+.12*Math.cos(17*i+row));
      const h=[-.14,.18,.56,.87,.95][row]+(row===4?0:.077*Math.cos(i*4+row));
      return [Math.cos(a)*r+.24*h,h,Math.sin(a)*r-.08*h];
    });
  } else if(type==='mesa') {
    // A wind-cut pedestal and a broad, harder cap rock. Flat strata meet
    // again at the same polygon, so the silhouette survives the low tier.
    const ledges=[[-.44,1],[.13,.98],[.25,.81],[.48,.77],[.55,.67],[.73,.65],
      [.755,.82],[.85,.79],[.91,.64],[.986,.61],[1,0]];
    loft(11,ledges.length,(j,i,a)=>{
      const [h,span]=ledges[j];
      const r=span*(.9+.065*Math.cos(3*a)+.05*Math.sin(17*i+2*h));
      return [r*Math.cos(a)-.095*h,h+span*.032*Math.sin(3*a+h),r*Math.sin(a)+.03*h];
    });
  } else if(type==='karst') {
    // Tide-cut notch, harder rock reaching over it and a weathered cap.
    // The small flank columns fit inside the same collision cylinder.
    loft(15,10,(j,i,a)=>{
      const h=[-.13,.054,.137,.245,.34,.408,.643,.856,.927,1][j];
      const width=[1,.98,.95,.84,.78,.87,.68,.53,.29,0][j];
      const r=width*(.84+.10*Math.sin(19*i+1.1*h)+.09*Math.cos(4*a+3*h));
      return [Math.cos(a)*r+.16*h,h+.064*Math.cos(3*a+2*h)*width,
        Math.sin(a)*r-.078*h];
    });
    for(const [x,z,r,h] of [[-.57,.37,.27,.64],[.58,.32,.32,.53],[-.38,-.60,.24,.78]]){
      loft(7,5,(j,i,a)=>{
        const radius=r*[1,.94,.74,.53,0][j];
        return [x+radius*Math.cos(a),h*[-.11,.41,.79,.94,1][j],z+radius*Math.sin(a)];
      });
    }
  } else if(type==='crystal') {
    for(const [x,z,width,height,lean] of [[0,0,.36,1,.21],[-.41,.15,.28,.72,-.42],
      [.45,.24,.21,.57,.48],[.23,-.48,.26,.64,-.08],[-.1,.54,.2,.4,-.19]]) {
      loft(6,4,(row,i,a)=>{
        const r=width*[1,.93,.81,0][row];
        const h=height*[-.18,.61,.83+.061*Math.sin(a+.9),1][row];
        return [x+lean*h+r*Math.cos(a),h,z+r*Math.sin(a)+.29*h*z];
      });
    }
  } else if(type==='fan') {
    // Branching, flat-tipped corals grow from a common basalt holdfast.
    function branch(x,z,start,end,width,bend,lean) {
      loft(6,5,(row,i,a)=>{
        const t=[0,.42,.81,.95,1][row],r=width*[1,.78,.8,.67,0][row];
        return [x+bend*Math.sin(t*1.57)+r*Math.cos(a),start+t*(end-start),
          z+lean*t+r*Math.sin(a)];
      });
    }
    branch(0,0,-.15,1,.22,.13,0);
    branch(.06,0,.19,.68,.17,.58,.16);
    branch(0,0,.13,.82,.16,-.53,-.25);
    branch(-.28,-.1,.34,.66,.11,-.51,.11);
    branch(.12,0,.51,.92,.13,.26,-.24);
    branch(.1,0,.48,.84,.091,-.24,.28);
    branch(.42,.11,.36,.59,.12,.42,-.15);
  } else {
    // Curved lintel, with each foot resting on its own collision cylinder.
    loft(8,17,(j,i,a)=>{
      const arc=Math.PI*j/16, t=.28+.054*Math.cos(j*1.31+i*3)+.04*Math.sin(arc*5);
      return [(1+Math.cos(a)*t)*Math.cos(arc),(.89+.57*Math.cos(a)*t)*Math.sin(arc),
        t*Math.sin(a)+.14*Math.sin(arc*2)];
    });
  }
  const g=new T.InstancedBufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.computeVertexNormals();
  return g;
}

const vertexShader=/*glsl*/`
  uniform float uRadius,uDescent,uReef;
  uniform vec3 uFocus,uHome;
  attribute vec4 iSite,iAxis,iScale;
  attribute float iRise;
  varying vec3 vLocal,vNormal,vUp,vView;
  varying vec4 vInfo;
  void main() {
    vec3 up=iSite.xyz;
    vec3 tx=iAxis.xyz,tz=cross(tx,up);
    vec3 extent=vec3(iAxis.w,iScale.xy);
    float d=length(uFocus-up)*uRadius;
    float amount=(1.-smoothstep(1.58,1.98,d))*(iScale.w>3.5?uReef:uDescent);
    if(iScale.w<0.) {
      amount*=(1.-smoothstep(.51,.74,d))*smoothstep(.016,.035,d)
             *smoothstep(.034,.049,length(uHome-up)*uRadius);
    } else if(d<.39) {
      // Project the chase line onto this local tangent plane. Ease only
      // the occluding instance below the eye, without cutting individual
      // triangles or changing the vehicle's physical contact boundary.
      vec3 center=(modelMatrix*vec4(uRadius*up,1.)).xyz;
      vec3 pilot=uRadius*(uFocus-up);
      vec3 path=cameraPosition-center-pilot;
      path-=up*dot(up,path);
      float span=max(.00001,length(path));
      vec3 dir=path/span;
      float t=clamp(-dot(pilot,dir),0.,span);
      float miss=length(pilot+t*dir);
      float margin=iAxis.w*(iScale.w>1.5?1.32:1.04);
      float block=1.-smoothstep(margin+.004,margin+.026,miss);
      if(iScale.w>4.5 && iScale.w<5.5) {
        // Keep the arch overhead when driving through the opening.
        block*=smoothstep(.38,.67,abs(dot(pilot,tx))/iAxis.w);
      }
      amount*=1.-block*smoothstep(.005,.029,t);
    }
    vec3 p=position*extent;
    if(iScale.w>3.5 && iScale.w<4.5) {
      p.xz+=extent.xz*position.y*(.26*sin(iSite.w*67.));
      p.y*=1.+.16*position.x*sin(69.*iSite.w)+.22*position.z*cos(51.*iSite.w);
    }
    if(iScale.w>5.5) p.y*=1.+.085*position.x*sin(17.*iSite.w)-.073*position.z*cos(31.*iSite.w);
    vec3 pos=(uRadius+iRise*uReef)*up+tx*p.x+tz*p.z+up*(p.y*amount-(1.-amount)*.006);
    vec4 eye=modelViewMatrix*vec4(pos,1.);
    vLocal=position;
    vec3 n=normal/extent;
    vNormal=normalize(n.x*tx+n.y*up+n.z*tz);
    vUp=up;
    vView=cameraPosition-(modelMatrix*vec4(pos,1.)).xyz;
    vInfo=vec4(iSite.w,iScale.zw,d);
    gl_Position=projectionMatrix*eye;
  }
`;
const fragmentShader=/*glsl*/`
  uniform bool uSea,uRock;
  varying vec3 vLocal,vNormal,vUp,vView;
  varying vec4 vInfo;
  const vec3 sun=vec3(.815,.483,-.322);
  float strataHash(vec3 p) {
    p=fract(p*.1031);
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float mineral(vec3 p){
    vec3 cell=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    vec2 v=vec2(1.,0.);
    return mix(
      mix(mix(strataHash(cell),strataHash(cell+v.xyy),f.x),
          mix(strataHash(cell+v.yxy),strataHash(cell+v.xxy),f.x),f.y),
      mix(mix(strataHash(cell+v.yyx),strataHash(cell+v.xyx),f.x),
          mix(strataHash(cell+v.yxx),strataHash(cell+v.xxx),f.x),f.y),f.z);
  }
  void main() {
    vec3 normal=normalize(vNormal), view=normalize(vView);
    float incidence=dot(vUp,sun);
    float day=smoothstep(-.23,.26,incidence), light=max(0.,dot(normal,sun));
    float top=max(0.,dot(normal,vUp));
    float edge=pow(1.-clamp(dot(normal,view),0.,1.),3.);
    float seed=vInfo.x, region=vInfo.y, kind=abs(vInfo.z);
    float h=clamp(vLocal.y,0.,1.);
    float strata=h*33.+3.3*vLocal.x+1.8*sin(4.8*vLocal.z+seed*9.)+sin(6.*vLocal.x);
    float band=sin(strata)*.5+.5;
    float layer=1.-smoothstep(.04,.25,abs(band-.75));
    float facets=pow(max(0.,dot(reflect(-view,normal),sun)),42.);
    float peak=smoothstep(.46,.88,.45*top+.52*h+.14*band);
    float lift=smoothstep(-.05,.27,h);
    vec3 c;
    if(uRock) {
      float grit=mineral(vLocal*vec3(9.,27.,9.)+seed*29.);
      float seams=sin(strata*.83+2.5*grit)+.4*sin(strata*2.7);
      vec3 hematite=mix(vec3(.125,.028,.021),vec3(.62,.192,.067),seed*.58+.42*grit);
      c=mix(hematite,vec3(.79,.383,.133),.52*smoothstep(-.6,.9,seams));
      c*=.58+.42*lift;
      if(kind>5.5){
        // Eroded pale seam and alternating basalt and oxide layers.
        float line=h+.035*vLocal.x-.028*vLocal.z+.01*grit;
        c=mix(c,vec3(.76,.57,.335),.78*(1.-smoothstep(.012,.032,abs(line-.586))));
        c*=.52+.48*smoothstep(.01,.14,abs(line-.714));
        c=mix(c,vec3(.83,.396,.126),.36*top);
      }else if(kind>.9 && kind<1.1){
        c=mix(vec3(.25,.111,.052),vec3(.99,.873,.618),.42*top+.56*h+.21*edge);
        c+=vec3(.94,.754,.475)*facets;
      }
      c*=.36+.36*day+.9*light+.21*top;
      c+=vec3(.29,.089,.028)*edge;
    } else if(uSea) {
      // Weathered, ochre basalt with bright tide marks and glowing fans.
      c=mix(vec3(.019,.034,.05),vec3(.126,.077,.061),seed);
      c=mix(c,vec3(.18,.49,.28),(.08*band+.49*peak)*region);
      c*=.62+.6*day+light*.9+top*.31;
      c+=vec3(.01,.19,.24)*pow(1.-lift,2.);
      if(kind>3.5) {
        vec3 p=vLocal*vec3(7.,12.,7.)+seed*46.;
        float rock=.6*mineral(p)+.28*mineral(p*3.9)+.12*mineral(p*12.7);
        float fissure=abs(sin(.55*strata+4.*rock+seed*60.));
        vec3 basalt=mix(vec3(.012,.017,.041),vec3(.18,.103,.079),rock*rock);
        basalt*=1.-.56*(1.-smoothstep(.01,.14,fissure));
        basalt+=vec3(.19,.10,.056)*smoothstep(.66,.91,rock+.14*layer);
        float patina=smoothstep(.91,1.2,top*.23+.65*h+.54*rock);
        c=mix(basalt,vec3(.055,.31,.19),patina)*(.54+.69*day+1.5*light+.35*top);
        c+=vec3(.015,.41,.52)*exp(-abs(h-.059)*19.)*rock;
        c+=vec3(.11,.68,.54)*smoothstep(.68,.87,rock)*(.36*patina+.19*edge);
        c+=vec3(.72,.35,.11)*edge*.24;
      } else if(kind>.9 && kind<1.1) {
        vec3 tip=mix(vec3(.045,.99,.65),vec3(1.,.144,.054),smoothstep(.27,.54,seed));
        c+=tip*(.19+.79*peak+.24*edge+.05*layer)*(.55+region)*lift;
      } else {
        c+=vec3(.11,.29,.22)*layer*.19*smoothstep(.42,.81,region);
      }
    } else {
      // Blue translucent-looking core, alternating mineral bands, frost cap.
      vec3 core=mix(vec3(.014,.056,.18),vec3(.026,.33,.56),seed);
      vec3 vein=mix(vec3(.18,.61,.97),vec3(.07,.93,.76),region);
      if(kind>.9 && kind<1.1) {
        core=mix(core,vec3(.33,.14,.58),smoothstep(.54,.96,seed));
        c=core*(.52+top+.72*light)+(.16+.35*h+.31*edge)*vein*lift;
      } else {
        c=core*(.36+.41*band+.7*top+light*.85)+vein*(.28*layer+.20*edge)*lift;
      }
      c=mix(c,vec3(.65,.86,1.),peak*(.54+.43*region));
      c*=.44+.52*day+.18*top;
    }
    c*=.56+.44*lift;
    c+=vec3(.64,.92,1.)*(.09*edge+facets*.57*day);
    float mist=smoothstep(.23,1.98,vInfo.w);
    c=mix(c,(uRock?vec3(.68,.255,.106):uSea?vec3(.086,.38,.49):vec3(.12,.27,.46))*(.23+.77*day),.72*mist);
    gl_FragColor=vec4(min(c,vec3(.965)),1.);
    #include <colorspace_fragment>
  }
`;

// Small radial patches follow the curvature of the analytic sphere. Each
// supports one solid foot; none spans the vehicle's open driving surface.
function footprint() {
  const g=new T.InstancedBufferGeometry(), vertices=[];
  for(let k=0;k<3;k++) for(let i=0;i<20;i++) {
    const a=TAU*i/20,b=TAU*(i+1)/20,r=k/3,s=(k+1)/3;
    const at=(t,d)=>[d*Math.cos(t),d*Math.sin(t),0];
    vertices.push(...at(a,r),...at(b,s),...at(a,s),...at(a,r),...at(b,r),...at(b,s));
  }
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  return g;
}
const wakeVertex=/*glsl*/`
  uniform float uRadius,uDescent,uReef;
  uniform vec3 uFocus;
  attribute float iRise;
  attribute vec4 iSite,iAxis;
  varying vec2 vP;
  varying float vFade;
  void main() {
    vec3 up=iSite.xyz;
    float d=length(uFocus-up)*uRadius;
    vFade=(1.-smoothstep(1.58,1.98,d))*uDescent;
    vec3 p=up*uRadius+(iAxis.xyz*position.x+cross(iAxis.xyz,up)*position.y)*iAxis.w*2.22;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(normalize(p)*(uRadius+.000125+iRise*uReef),1.);
    vP=position.xy;
  }
`;
const wakeFragment=/*glsl*/`
  uniform bool uSea;
  uniform float uTime;
  varying vec2 vP;
  varying float vFade;
  void main() {
    float r=length(vP);
    float a=(1.-smoothstep(.28,.92,r))*.71;
    vec3 color=vec3(.003,.015,.049);
    if(uSea) {
      float t=uTime*2.;
      float ripples=sin(vP.x*23.+t)*sin(vP.y*34.+2.*vP.x-t);
      float ring=r+.046*ripples+.044*sin(5.*vP.x+t);
      float foam=(1.-smoothstep(.016,.13,abs(.48-ring)))*(.69+.3*ripples);
      foam+=.45*(1.-smoothstep(0.,.05,abs(.67-ring-.05*sin(t))));
      color=mix(color,vec3(.54,1.,.94),foam);
      a=max(a,foam);
    }
    gl_FragColor=vec4(color,a*vFade);
    #include <colorspace_fragment>
  }
`;

function batch(root,g,material,capacity,patch=false) {
  function attribute(key) {
    const a=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
    a.setUsage(T.DynamicDrawUsage);
    g.setAttribute(key,a);
    return a;
  }
  const site=attribute('iSite'),axis=attribute('iAxis'),scale=patch?null:attribute('iScale');
  const rise=new T.InstancedBufferAttribute(new Float32Array(capacity),1);
  rise.setUsage(T.DynamicDrawUsage);
  g.setAttribute('iRise',rise);
  const mesh=new T.Mesh(g,material);
  mesh.frustumCulled=false;
  root.add(mesh);
  g.instanceCount=0;
  return {
    geometry:g,
    put(x,y,z,tx,ty,tz,w,h,depth,seed,zone,kind,height=0) {
      const i=g.instanceCount++;
      rise.setX(i,height);
      site.setXYZW(i,x,y,z,seed);
      axis.setXYZW(i,tx,ty,tz,w);
      if(scale)scale.setXYZW(i,h,depth,zone,kind);
    },
    finish() {
      rise.needsUpdate=site.needsUpdate=axis.needsUpdate=true;
      if(scale)scale.needsUpdate=true;
    },
  };
}

// The upper route has its own real depth. Sample the same surface as the
// suspension and align the patch boundary to the analytic base sphere.
function ridgePath(root) {
  const cols=64, rows=98, count=(cols+1)*(rows+1);
  const positions=new T.BufferAttribute(new Float32Array(count*3),3);
  const geometry=new T.BufferGeometry(),colors=[],indices=[];
  const normals=[];
  for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
    const x=.115+.91*j/cols,y=.075+1.35*i/rows;
    const n=canyonNormal(x,y),k=normals.length;
    normals.push(n);
    const grain=.5+.25*Math.sin(19.4*i+29.7*j)+.25*Math.cos(13.7*i-2.4*j);
    const strata=Math.sin(21*x+3*Math.sin(y*8)+.18*grain);
    const tint=new T.Color(0xa54f2e).lerp(new T.Color(0xe69961),.38+.21*grain+.19*strata);
    if(surfaceRegion('ochre',n).zone===4)tint.lerp(new T.Color(0xffdf95),.7);
    colors.push(tint.r,tint.g,tint.b,0);
    if(i<rows && j<cols)indices.push(k,k+1,k+cols+1,k+cols+1,k+1,k+cols+2);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position',positions);
  const pigment=new T.Float32BufferAttribute(colors,4);
  geometry.setAttribute('color',pigment);
  // Feather into the analytic regolith before the transparent contact shadows.
  // Keep the plateau lit even above the activation range of the rover lights.
  const material=new T.MeshBasicMaterial({vertexColors:true,transparent:true});
  const mesh=new T.Mesh(geometry,material);
  mesh.renderOrder=-1;
  mesh.visible=false;
  root.add(mesh);
  let previous=null;
  return {
    update(rock,normal,home){
      mesh.visible=rock && normal[0]*canyonHome[0]+normal[1]*canyonHome[1]+normal[2]*canyonHome[2]>.889;
      if(!mesh.visible)return;
      if(previous && previous.every((v,j)=>Math.abs(v-home[j])<1e-7))return;
      previous=home.slice();
      for(let i=0;i<normals.length;i++){
        const n=normals[i],lift=ridgeHeight(n,home),r=rockRadius+lift-.00002;
        positions.setXYZ(i,n[0]*r,n[1]*r,n[2]*r);
        pigment.setW(i,T.MathUtils.smoothstep(lift,.0003,.032));
      }
      positions.needsUpdate=pigment.needsUpdate=true;
      geometry.computeBoundingSphere();
    },
    dispose(){geometry.dispose();material.dispose();}
  };
}

export function createTerrain() {
  const root=new T.Group();
  const uniforms={uRock:{value:false},uSea:{value:false},uTime:{value:0},uRadius:{value:1},uDescent:{value:1},uReef:{value:1},
    uFocus:{value:new T.Vector3()},uHome:{value:new T.Vector3()}};
  const stone=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader});
  const foam=new T.ShaderMaterial({uniforms,vertexShader:wakeVertex,fragmentShader:wakeFragment,
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
  const ridge=batch(root,shape('ridge'),stone,512);
  const mesa=batch(root,shape('mesa'),stone,224);
  let highRoad;
  const karst=batch(root,shape('karst'),stone,32);
  const crystal=batch(root,shape('crystal'),stone,1280);
  const fan=batch(root,shape('fan'),stone,512);
  const pebble=batch(root,shape('pebble'),stone,1280);
  const arch=batch(root,shape('arch'),stone,256);
  const patch=batch(root,footprint(),foam,512,true);
  const batches=[ridge,mesa,karst,crystal,fan,pebble,arch,patch];
  const center=new T.Vector3(),parked=new T.Vector3();
  const region={},sample=[0,0,0];
  let last,quality,distant;
  function update(body,normal,home,time,tier,clearance=.04) {
    const R=body.radius, sea=body.id==='blue';
    root.position.fromArray(body.position);
    const rock=body.id==='ochre';
    uniforms.uRock.value=rock;
    uniforms.uSea.value=sea;
    uniforms.uTime.value=time;
    uniforms.uRadius.value=R;
    uniforms.uDescent.value=1-T.MathUtils.smoothstep(clearance,.2,.69);
    uniforms.uReef.value=1-T.MathUtils.smoothstep(clearance,.8,3.16);
    const focus=uniforms.uFocus.value.fromArray(normal);
    const port=uniforms.uHome.value.fromArray(home??normal);
    const far=clearance>=.7;
    if(rock)highRoad??=ridgePath(root);
    highRoad?.update(rock,normal,home??normal);
    if(last===body.id && quality===tier && distant===far && center.distanceTo(focus)*R<.042 &&
       parked.distanceTo(port)*R<.042) return;
    last=body.id;quality=tier;distant=far;
    center.copy(focus);parked.copy(port);
    for(const b of batches)b.geometry.instanceCount=0;
    function place(x,y,z,r,id,kind,angle,span,tx,ty,tz) {
      if(far && !(kind===4 || kind===6 || span>.13))return;
      sample[0]=x;sample[1]=y;sample[2]=z;
      const zone=surfaceRegion(body.id,sample,region).value;
      const seed=(Math.imul(id,0x9e3779b9)>>>0)/4294967296;
      if(span) {
        const s=(kind===2?1:-1)*span/R,c=Math.sqrt(1-s*s);
        const a=(x+s*tx)/c,b=(y+s*ty)/c,d=(z+s*tz)/c;
        const rise=sea?.93+.25*seed:1.38+.72*seed;
        const gate=sea && span>.13;
        if(kind===2)arch.put(a,b,d,tx,ty,tz,span,span*(gate ? .99 : rise),span,seed,zone,gate?5:2);
        tx=c*tx+s*a;ty=c*ty+s*b;tz=c*tz+s*d;
      } else {
        const h=Math.hypot(x,z),u=Math.cos(angle),v=Math.sin(angle);
        tx=(-z*u-x*y*v)/h;ty=h*v;tz=(x*u-z*y*v)/h;
      }
      const heightBase=rock?ridgeHeight(sample,home):0;
      if(kind>=0)patch.put(x,y,z,tx,ty,tz,r,0,0,0,0,kind,heightBase);
      if(kind===6) {
        mesa.put(x,y,z,tx,ty,tz,r,r*(.79+1.05*seed),r,seed,zone,kind,heightBase);
        return;
      }
      if(kind===4 || (span>.13 && sea)){
        const height=r*(.75+1.61*seed);
        karst.put(x,y,z,tx,ty,tz,r,height,r,seed,zone,4);
        // Thin, brightly coloured fans project above the basalt ledges.
        if(seed>.59)fan.put(x,y,z,tx,ty,tz,r*.42,height+r*.27,r*.44,seed,zone,1);
        return;
      }
      const shard=Math.abs(kind)===1;
      let height=kind<0 ? r*(shard?.75:.29) :
        span ? r*1.68 : shard ? r*(2.12+1.82*seed) : r*(.68+1.07*seed);
      if(!span)height*=(sea?.51:1.04)*(.69+.71*zone);
      const detail=shard?(sea?fan:crystal):kind<0?pebble:ridge;
      detail.put(x,y,z,tx,ty,tz,r,height,r*(.68+.32*seed),seed,zone,kind,heightBase);
      if(sea && kind===0 && seed>.28) {
        fan.put(x,y,z,tx,ty,tz,r*.75,height+r*(.31+zone),r*.49,seed,zone,1);
      }
    }
    eachFormation(body,normal,home,2.04,place);
    if(!far)eachSite(R,normal,.805,.05,(x,y,z,id)=>{
      if((id&255)>(tier==='low'?65:131))return;
      const k=(id>>>8)&255;
      place(x,y,z,.0024+.011*(k/256)**2,id,k%(sea?8:5)===0?-1:-2,TAU*(id>>>16)/65536);
    },.95);
    for(const b of batches)b.finish();
  }
  function dispose() {
    for(const b of batches)b.geometry.dispose();
    highRoad?.dispose();
    stone.dispose();foam.dispose();root.clear();
  }
  return {root,update,dispose};
}
