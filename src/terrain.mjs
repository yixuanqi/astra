import * as T from 'three';
import {reliefHeight,reliefNormal,terrainKind} from './relief.mjs';
import {eachFormation,eachSite} from './landforms.mjs';
import {crystalIndex,surfaceRegion} from './rover.mjs';
import {satelliteMaterial} from './satellite-material.mjs';
import {gloamMaterial} from './remote-material.mjs';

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
  } else if(type==='prismatic') {
    // A long hexagonal shaft with a cut crown and two secondary crystals.
    // Squashing this same envelope gives the short chips and tilted plates.
    for(const [x,z,w,h,lean] of [[-.055,0,.60,1,.12],[-.39,.27,.29,.62,-.36],
      [.38,-.34,.32,.56,.36],[.24,.42,.22,.41,.28],[-.27,-.46,.19,.32,-.65]]){
      loft(6,4,(row,i,a)=>{
        const r=w*[1,.92,.74,0][row],u=r*Math.cos(a+x),v=r*Math.sin(a+x);
        const y=h*[-.25,.62-.16*v,.78-.24*v,1][row];
        return [x+u+lean*y,y,z+v];
      });
    }
  } else if(type==='goldCrystal') {
    // Truncated, bevelled prisms meet along a single joint. The flat ends
    // catch separate slivers of sunlight even without the fine gravel pass.
    for(const [x,z,w,h,tilt] of [[-.32,-.18,.47,.79,-.13],[.21,.06,.51,1,.17],[-.18,.48,.36,.52,-.13]]){
      loft(8,4,(row,i,a)=>{
        const r=w*[1,.94,.63,0][row],u=r*Math.cos(a+.39),v=r*Math.sin(a+.39);
        const y=h*[-.27,.8-.17*u,1-.17*u,1][row];
        return [x+u+tilt*y,y,z+v];
      });
    }
  } else if(type==='breccia') {
    // Three welded clasts share one footprint. Small tilted glass faces
    // stand above the darker, coarser fragments at their base.
    for(const [x,z,w,h,lean] of [[-.38,-.12,.44,.63,-.1],[.18,.04,.52,1,.19],[.18,.57,.29,.42,.19]]){
      loft(6,4,(row,i,a)=>{
        const r=w*[1,.88,.68,0][row];
        const y=h*[-.28,.49,.84+.14*Math.cos(a),1][row];
        return [x+r*Math.cos(a)+lean*y,y,z+r*Math.sin(a)];
      });
    }
  } else if(type==='pressureIce') {
    // Tilted, overlapping plates, with fractured, bright exposed lips.
    for(const [x,w,h] of [[-.47,.24,.56],[0,.24,.88],[.44,.25,.71]]){
      loft(4,4,(row,i,a)=>{
        const width=[1,.93,.82,0][row];
        const u=Math.cos(a+Math.PI/4)*width,v=Math.sin(a+Math.PI/4)*width;
        const y=h*[-.29,.56,.95+.23*v-.22*u,1][row];
        return [x+w*u+.23*y,y,v*(1.03-.66*Math.abs(x))];
      });
    }
  } else if(type==='rubble') {
    // A faceted broken block with a sloped, offset crown.
    loft(7,4,(row,i,a)=>{
      const r=[1,.94,.73,0][row]*(.84+.14*Math.cos(19*i+row));
      const y=[-.24,.46,.84+.19*Math.sin(2*a+.2),.93][row];
      return [r*Math.cos(a)+.095*y,y,r*Math.sin(a)-.13*y];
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
  } else if(type==='yardang') {
    // Undercut sandstone spires with a hard, offset cap. A low apron
    // embeds the leeward end in the same footprint as the rover obstacle.
    const levels=[[-.4,.99],[.01,.97],[.16,.64],[.25,.42],[.47,.32],
      [.55,.40],[.60,.38],[.70,.49],[.74,.44],[.79,.82],[.94,.78],[.97,.61],[1,0]];
    loft(12,levels.length,(j,i,a)=>{
      const [h,width]=levels[j];
      const r=width*(.91+.061*Math.sin(17*i)+.029*Math.cos(3*a+5*h));
      return [Math.cos(a)*r+.12*Math.max(0,h),h+.074*r*Math.cos(a),Math.sin(a)*r*.76];
    });
  } else if(type==='geode') {
    // Tilt separate six-sided prisms away from a common root. Two
    // shoulder cuts make the crystal tips reflect a second band of light.
    for(let k=0;k<6;k++){
      const az=k*TAU/5, length=k?.47+.18*Math.cos(k*4.1):1;
      loft(6,5,(j,i,a)=>{
        const r=(k?.214:.35)*[1,.92,.92,.51,0][j];
        const h=length*[-.25,.31,.79,.93,1][j]+.12*r*Math.cos(a+az);
        const span=k?.376+.52*h:0;
        return [Math.cos(az)*span+Math.cos(a)*r+.058*h,h,Math.sin(az)*span+Math.sin(a)*r];
      });
    }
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
  } else if(type==='rosette') {
    // Folded blades collect sand around a dark root. Each one is a closed
    // diamond cross-section with a higher centre rib and a bent tip.
    for(let k=0;k<8;k++) {
      const az=k*2.4,rx=Math.cos(az),rz=Math.sin(az);
      const reach=.95-.09*k, crown=.40+.084*k;
      loft(4,4,(j,i,a)=>{
        const width=[.04,.16,.12,0][j];
        const along=reach*[-.03,.27,.66,1][j]+.36*width*Math.cos(a);
        const across=width*Math.sin(a);
        const h=crown*[-.17,.55,.97,.84][j]-.23*width*Math.cos(a);
        return [rx*along-rz*across,h,rz*along+rx*across];
      });
    }
  } else if(type==='serac') {
    // Interlocking split plates. Slant their tops independently, leaving
    // vertical, blue fracture faces visible between the snowy crests.
    for(const [x,z,w,L,h,tilt] of [[-.42,.09,.28,.77,.65,.26],[.06,-.09,.23,.87,.89,-.24],
        [.50,.11,.22,.67,.56,-.14]]) {
      loft(6,4,(j,i,a)=>{
        const r=[1,.90,.73,0][j],side=r*Math.cos(a),end=r*Math.sin(a);
        const y=h*[-.33,.81,.98,1][j]+r*(tilt*end+.07*side);
        return [x+w*side+.15*y,y,z+L*end-.09*y];
      });
    }
  } else if(type==='columns') {
    // One cooling joint in the centre, six shorter prismatic neighbours.
    // All seven shafts stay inside one pre-existing rock footprint.
    for(let k=0;k<7;k++) {
      const az=k*TAU/6,range=k?.585:0;
      const h=k?.60+.23*Math.cos(k*4.63):1;
      loft(6,5,(j,i,a)=>{
        const r=[.35,.336,.32,.257,0][j],phi=a+Math.PI/6;
        return [range*Math.cos(az)+r*Math.cos(phi),h*[-.42,.63,.92,.98,1][j]+.085*r*Math.sin(phi),
          range*Math.sin(az)+r*Math.sin(phi)];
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
  g.name=type;
  return g;
}

const vertexShader=/*glsl*/`
  uniform float uRadius,uDescent,uReef,uTime;
  uniform bool uSea,uMotion;
  uniform int uSatellite;
  uniform vec3 uFocus,uHome;
  attribute vec4 iSite,iAxis,iScale;
  attribute float iRise;
  attribute vec4 iSlope;
  varying vec3 vLocal,vNormal,vUp,vView;
  varying vec4 vInfo;
  varying float vElevation,vIndex;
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
    if(uSea && iRise>0. && abs(iScale.w)==1. && uMotion){
      float bend=sin(1.9*uTime+dot(up,vec3(27.,0.,34.))+iSite.w);
      p.x+=extent.x*position.y*position.y*.085*bend;
    }
    if(iScale.w>3.5 && iScale.w<4.5) {
      p.xz+=extent.xz*position.y*(.26*sin(iSite.w*67.));
      p.y*=1.+.16*position.x*sin(69.*iSite.w)+.22*position.z*cos(51.*iSite.w);
    }
    if(uSatellite==5){
      if(iScale.z>3.5){
        // A cleavage blade breaks along a plane instead of ending in a point.
        p.y=extent.y*(min(position.y,.57)+position.x*.11);
        p.x*=1.14;
      }else p.x+=extent.x*position.y*(.21*sin(73.*iSite.w));
    }
    if(iScale.w>5.5) p.y*=1.+.085*position.x*sin(17.*iSite.w)-.073*position.z*cos(31.*iSite.w);
    vec3 base=tx*p.x+tz*p.z;
    float tilt=-dot(base,iSlope.xyz)/max(.1,dot(iSlope.xyz,up));
    vec3 pos=(uRadius+iRise)*up+base+up*(p.y*amount+tilt-(1.-amount)*.006);
    vec4 eye=modelViewMatrix*vec4(pos,1.);
    vLocal=position;
    vec3 n=normal/extent;
    // Inverse transpose of the shear that seats the base on the slope.
    vNormal=normalize(n.x*tx+n.y*iSlope.xyz/max(.1,dot(iSlope.xyz,up))+n.z*tz);
    vIndex=iSlope.w;
    vElevation=iRise;
    vUp=up;
    // Use the camera-relative position, even at several thousand units
    // from the origin, for stable reflections on sub-centimetre facets.
    vView=-eye.xyz*mat3(viewMatrix);
    vInfo=vec4(iSite.w,iScale.zw,d);
    gl_Position=projectionMatrix*eye;
  }
`;
const fragmentShader=/*glsl*/`
  uniform bool uSea,uRock,uAmber,uPrism;
  uniform int uGloam,uSatellite;
  varying float vElevation,vIndex;
  varying vec3 vLocal,vNormal,vUp,vView;
  varying vec4 vInfo;
  uniform vec3 sun;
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
    if(uSatellite==1){
      float glass=mineral(6.*vLocal+seed*22.);
      float clast=smoothstep(.41,.61,glass+.21*top+.12*peak);
      c=mix(vec3(.023,.017,.027),vec3(.57,.166,.062),clast);
      c*=.28+.49*day+.72*light;
      c+=vec3(.45,.27,.22)*(.37*edge+facets+.16*layer);
    }else if(uSatellite==2){
      float snow=smoothstep(.31,.94,top+.21*peak+.26*h);
      c=mix(vec3(.014,.115,.32),vec3(.77,.96,1.),snow);
      c*=.43+.39*day+.62*light;
      c+=vec3(.23,.73,.86)*(.17*layer+.29*edge+.11*h);
    }else if(uSatellite==5){
      // Refract a view ray through the actual entry facet. Evaluate an
      // analytic band of light inside the crystal, without copying the
      // framebuffer. The split is deliberately enlarged for small screens.
      bool milky=abs(region-3.)<.5,slab=region>3.5;
      float ior=max(1.,vIndex);
      vec3 inside=refract(-view,normal,1./ior);
      float depth=1./max(.35,-dot(inside,normal));
      float rise=dot(inside,vUp)*depth;
      float across=dot(inside,sun)*depth;
      vec2 uv=vLocal.xz;
      float trace=h+(slab?.10:seed-.43)*uv.x+.32*uv.y+.33*rise+.17*across;
      float line=abs(fract(trace*(slab?2.7:1.25)+seed)-.5);
      float px=max(.006,fwidth(line));
      vec3 bands=1.-smoothstep(vec3(.006),vec3(.032+px),abs(vec3(line)-vec3(.133,.115,.09)));
      // A lighter second surface appears displaced on the viewing side.
      // The interior is darkest when the path exits toward the open sky.
      float back=dot(reflect(inside,vUp),sun);
      float halfLight=smoothstep(-.3,.36,back+.15*sin(12.*trace));
      float facet=dot(reflect(-view,normal),vUp);
      float horizon=1.-smoothstep(.07,.21,abs(facet+.14));
      float rim=smoothstep(.62,.79,h);
      float cut=abs(fract(dot(uv,vec2(.9,-.73))+.47*h+.19*rise)-.5);
      float ridges=1.-smoothstep(.004,.018+px,cut);
      float shade=.24*halfLight+.34*smoothstep(-.7,.32,facet)+.31*light+.085*rim+.13*h;
      vec3 deep=slab?vec3(.043,.009,.114):vec3(.006,.022,.088);
      vec3 shallow=slab?vec3(.71,.41,.99):vec3(.14,.85,.93);
      c=mix(deep,shallow,smoothstep(.24,.98,shade+.18*cut));
      c*=.26+.61*day+.34*light;
      c+=vec3(.47,.73,1.)*(.32*edge+.18*top+.12*ridges+.25*horizon);
      c+=bands*(.21+.66*day)*(.34+.66*h)*(1.-smoothstep(.054,.20,px));
      // Interrupted paths in the loose valley grains diffuse the caustic.
      if(milky){
        float cloud=mineral(6.*vLocal+seed*22.);
        c=mix(c,vec3(.83,.79,1.)*(.27+.23*day+.52*light+.22*cloud),.90);
      }
      c+=vec3(.66,.97,1.)*(.09*rim+facets*.72*day);
    }else if(uSatellite==4){
      float powdered=step(3.5,region);
      vec3 reflected=reflect(-view,normal);
      float gleam=dot(reflected,vUp);
      float shine=1.-smoothstep(.02,.23,abs(gleam+.14));
      float groove=sin(18.*vLocal.x+17.*vLocal.z+seed*4.+h);
      float metal=.16+.31*smoothstep(-.32,.53,dot(normal,sun))+.34*top+.14*peak+.04*groove;
      c=mix(vec3(.061,.017,.009),vec3(1.,.64,.135),metal);
      c*=.32+.47*day+.68*light;
      c+=vec3(1.,.82,.48)*(.24*edge+.59*facets+.46*shine+.014*layer);
      c=mix(c,vec3(.31,.136,.028)*(.36+.55*day+.61*light+.25*band),powdered);
    }else if(uSatellite==3){
      float speck=mineral(19.*vLocal+seed*91.);
      float chip=.44*seed+.46*speck+.16*peak+.23*top;
      c=mix(vec3(.068,.057,.039),vec3(.85,.71,.49),smoothstep(.24,1.1,chip));
      c*=.21+.27*day+.86*light+.12*top;
      c+=vec3(.31,.27,.17)*smoothstep(.62,.79,speck)*.35;
    }else if(uGloam==1){
      float sand=mineral(vLocal*vec3(14.,41.,14.)+seed*21.);
      c=mix(vec3(.18,.029,.04),vec3(.9,.30,.129),.24+band*.35+sand*.36);
      if(kind>5.5)c=mix(c,vec3(.92,.48,.27),.56*layer);
      c*=.38+.31*day+.77*light+.22*top;
      c+=vec3(.52,.123,.067)*edge;
    }else if(uGloam==2){
      float grain=mineral(vLocal*15.+seed*7.);
      c=mix(vec3(.052,.043,.071),vec3(.28,.18,.18),.45*peak+.49*grain);
      c*=.54+.67*light+.31*day;
      c+=vec3(.96,.131,.032)*(.71*layer*(1.-h)*smoothstep(.16,.59,grain)+.14*edge);
    }else if(uGloam==3){
      c=mix(vec3(.043,.246,.275),vec3(.78,.99,.85),.44*peak+.47*h);
      c+=vec3(.19,.42,.34)*layer;
      c*=.47+.49*day+.73*light;
      c+=vec3(.15,.61,.62)*edge;
    }else if(uAmber) {
      float sand=mineral(vLocal*vec3(18.,37.,18.)+seed*13.);
      float layers=sin(h*48.+1.2*sand+vLocal.x*3.1);
      c=mix(vec3(.27,.056,.022),vec3(.87,.44,.094),.55+.24*layers+.2*sand);
      if(kind>5.5){
        c*=.6+.4*smoothstep(.6,.81,h);
        c+=vec3(.39,.25,.113)*(1.-smoothstep(.012,.031,abs(.81-h-.032*vLocal.x)));
      }
      if(kind>.9&&kind<1.1)c=mix(vec3(.65,.44,.27),vec3(.96,.91,.77),peak+.3*edge);
      c*=.31+.43*day+.77*light+.23*top;
      c+=vec3(.43,.143,.024)*edge;
    }else if(uPrism) {
      vec3 cloudy=mix(vec3(.036,.027,.124),vec3(.22,.12,.42),band);
      vec3 tint=mix(vec3(.084,.90,.90),vec3(.70,.18,1.),seed);
      float edgeLight=.17*edge+.15*layer+.34*pow(h,3.);
      c=mix(cloudy,tint,.32*h+.26*top)*(.35+.39*day+.72*light);
      c+=tint*edgeLight+vec3(.32,.83,.95)*smoothstep(.82,.99,h)*(.24+.44*top);
      if(kind<.5)c=mix(c,vec3(.33,.49,.72),.54*top);
    }else if(uRock) {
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
    } else if(uSea && vElevation>0.) {
      // No underwater caustics, coral or foam above the waterline.
      float dry=smoothstep(.001,.024,vElevation);
      float mottled=mineral(vLocal*7.+seed*39.);
      if(kind>.9 && kind<1.1) {
        vec3 rim=mix(vec3(.68,.83,.16),vec3(.17,.94,.63),seed);
        c=mix(vec3(.006,.077,.053),rim,smoothstep(.25,1.07,h+.12*mottled));
        c*=.27+.48*day+.78*light;
        c+=rim*(.16*edge+.09*top);
      }else{
        vec3 sand=mix(vec3(.19,.087,.041),vec3(.79,.605,.31),.24+.68*mottled);
        vec3 basalt=mix(vec3(.028,.062,.059),vec3(.29,.266,.19),mottled);
        c=mix(sand,basalt,smoothstep(.25,.65,seed)*dry);
        c=mix(c,vec3(.124,.36,.103),dry*smoothstep(.61,1.,top+.27*mottled));
        c*=.34+.49*day+.88*light;
        c+=vec3(.20,.45,.51)*(1.-dry)*(.15*edge+.33*facets);
      }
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
      // Narrow, pale seams follow the split faces of block ice.
      if(kind<.5) {
        float fracture=1.-smoothstep(.008,.049,abs(h-.52-.09*vLocal.z-.023*band));
        c=mix(c,vec3(.12,.76,.97),.64*fracture+.26*edge);
        c=mix(c,vec3(.8,.95,1.),smoothstep(.4,.86,top));
      }
      c=mix(c,vec3(.65,.86,1.),peak*(.54+.43*region));
      c*=.44+.52*day+.18*top;
    }
    c*=.56+.44*lift;
    if(uSatellite!=4)c+=vec3(.64,.92,1.)*(.09*edge+facets*.57*day);
    float mist=smoothstep(.23,1.98,vInfo.w);
    vec3 haze=uGloam==1?vec3(.91,.369,.198):uGloam==2?vec3(.42,.141,.192):
      uGloam==3?vec3(.49,.86,.76):uAmber?vec3(.93,.45,.16):uPrism?vec3(.38,.27,.72):
      uRock?vec3(.68,.255,.106):uSea?vec3(.086,.38,.49):vec3(.12,.27,.46);
    if(uSatellite==0)c=mix(c,haze*(.23+.77*day),.72*mist);
    gl_FragColor=vec4(min(c,vec3(.965)),1.);
    #include <colorspace_fragment>
  }
`;

// Small radial patches follow the curvature of the analytic sphere. Each
// supports one solid foot; none spans the vehicle's open driving surface.
function footprint() {
  const g=new T.InstancedBufferGeometry(), vertices=[];
  g.name='footprint';
  for(let k=0;k<3;k++) for(let i=0;i<20;i++) {
    const a=TAU*i/20,b=TAU*(i+1)/20,r=k/3,s=(k+1)/3;
    const at=(t,d)=>[d*Math.cos(t),d*Math.sin(t),0];
    vertices.push(...at(a,r),...at(b,s),...at(a,s),...at(a,r),...at(b,r),...at(b,s));
  }
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  return g;
}
const wakeVertex=/*glsl*/`
  varying float vRise;
  uniform float uRadius,uDescent,uReef;
  uniform int uSatellite;
  uniform vec3 uFocus;
  attribute float iRise;
  attribute vec3 iSlope;
  attribute vec4 iSite,iAxis;
  varying vec2 vP;
  varying float vFade;
  void main() {
    vec3 up=iSite.xyz;
    float d=length(uFocus-up)*uRadius;
    vFade=(1.-smoothstep(1.58,1.98,d))*uDescent;
    if(uSatellite==5)vFade*=.46;
    vec3 p=up*uRadius+(iAxis.xyz*position.x+cross(iAxis.xyz,up)*position.y)*iAxis.w*(uSatellite==5?1.43:2.22);
    float tilt=-dot(p-up*uRadius,iSlope)/max(.1,dot(iSlope,up));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(normalize(p)*(uRadius+.000125+iRise+tilt),1.);
    vP=position.xy;
    vRise=iRise;
  }
`;
const wakeFragment=/*glsl*/`
  varying float vRise;
  uniform bool uSea;
  uniform float uTime;
  varying vec2 vP;
  varying float vFade;
  void main() {
    float r=length(vP);
    float a=(1.-smoothstep(.28,.92,r))*.71;
    vec3 color=vec3(.003,.015,.049);
    if(uSea && vRise<=0.) {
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
  const slope=attribute('iSlope'),face=[],siteNormal=[];
  const mesh=new T.Mesh(g,material);
  mesh.frustumCulled=false;
  root.add(mesh);
  g.instanceCount=0;
  return {
    geometry:g,
    put(x,y,z,tx,ty,tz,w,h,depth,seed,zone,kind,height=0,index=1) {
      const i=g.instanceCount++;
      rise.setX(i,height);
      if(height>0){
        siteNormal[0]=x;siteNormal[1]=y;siteNormal[2]=z;
        reliefNormal(root.userData.planet,siteNormal,face);
        slope.setXYZ(i,face[0],face[1],face[2]);
      }else slope.setXYZ(i,x,y,z);
      slope.setW(i,index);
      site.setXYZW(i,x,y,z,seed);
      axis.setXYZW(i,tx,ty,tz,w);
      if(scale)scale.setXYZW(i,h,depth,zone,kind);
    },
    finish() {
      mesh.visible=g.instanceCount>0;
      if (!mesh.visible) return;
      slope.needsUpdate=rise.needsUpdate=site.needsUpdate=axis.needsUpdate=true;
      if(scale)scale.needsUpdate=true;
    },
  };
}

// Reuse the minor stone anchors for wind. Neither the random phases nor
// the world positions are tied to the order of a rebuilt instance buffer.
// The quads only require a moving uniform, and stop with simulation time.
function createWind(root,anchors,uniforms){
  const g=new T.InstancedBufferGeometry();
  g.name='wind';
  g.instanceCount=0;
  g.setAttribute('position',new T.Float32BufferAttribute(
    [-1,-1,0,1,-1,0,1,1,0,-1,-1,0,1,1,0,-1,1,0],3));
  for(const name of ['iSite','iRise','iSlope'])g.setAttribute(name,anchors.getAttribute(name));
  const material=new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
    vertexShader:/*glsl*/`
      attribute vec4 iSite;
      attribute vec3 iSlope;
      attribute float iRise;
      uniform float uTime,uRadius,uDescent;
      uniform vec3 uFocus;
      uniform int uGloam;
      uniform bool uRock,uSea;
      varying vec2 vUV;
      varying float vFade;
      void main(){
        vec3 up=iSite.xyz;
        float d=length(up-uFocus)*uRadius;
        float seed=iSite.w;
        float gust=fract(seed*131.9);
        float t=fract(seed+uTime*(.24+.17*gust)*(uGloam==1?2.2:1.));
        vec3 flow=normalize(vec3(.63,.43,.68));
        vec3 lateral=flow-up*dot(up,flow);
        vec3 offset=lateral*((t-.5)*.14)+cross(up,flow)*.009*sin(t*5.+seed*29.);
        float altitude=uRock ? .008+.028*gust+.009*sin(3.14*t) :
          uSea ? .018+.07*t+.012*sin(t*4.3) : .008+(.115+.053*gust)*(1.-t);
        if(uGloam==2)altitude=.009+.113*t*(1.+gust);
        // Keep the wind band roughly parallel to the local slope.
        altitude-=dot(offset,iSlope)/max(.1,dot(up,iSlope));
        vec3 p=up*(uRadius+iRise+altitude)+offset;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float range=-eye.z;
        vec2 axis=(mat3(modelViewMatrix)*lateral).xy;
        axis/=max(.001,length(axis));
        vec2 radius=uRock ? vec2(.015,.0032) : uSea ? vec2(.00087) : vec2(.00072,.00051);
        if(uGloam==2)radius=vec2(.00082,.00114);
        vec2 quad=position.xy*radius*(.6+.52*gust);
        eye.xy+=axis*quad.x+vec2(-axis.y,axis.x)*quad.y;
        vUV=position.xy;
        vFade=(1.-smoothstep(.48,.74,d))*uDescent*smoothstep(.072,.19,range);
        vFade*=smoothstep(0.,.22,t)*(1.-smoothstep(.66,1.,t));
        if(uSea)vFade*=smoothstep(.003,.06,iRise);
        gl_Position=projectionMatrix*eye;
      }
    `,
    fragmentShader:/*glsl*/`
      uniform bool uRock,uSea;
      uniform int uGloam;
      varying vec2 vUV;
      varying float vFade;
      void main(){
        float density=1.-smoothstep(.02,1.,dot(vUV,vUV));
        vec4 tone=uRock ? vec4(.91,.41,.13,.18) :
          uSea ? vec4(.94,.83,.39,.54) : vec4(.65,.92,1.,.72);
        if(uGloam==1)tone=vec4(.92,.27,.088,.24);
        if(uGloam==2)tone=vec4(1.,.181,.02,.92);
        if(uGloam==3)tone=vec4(.71,1.,.87,.53);
        gl_FragColor=vec4(tone.rgb,tone.a*density*vFade);
        #include <colorspace_fragment>
      }
    `
  });
  const mesh=new T.Mesh(g,material);
  mesh.frustumCulled=false;
  mesh.visible=false;
  root.add(mesh);
  return mesh;
}

export function createTerrain(bodies=[]) {
  const root=new T.Group();
  const stars=new Map(bodies.filter(b=>b.kind==='star').map(b=>[b.id,b.position]));
  const uniforms={uMotion:{value:true},uRock:{value:false},uSea:{value:false},uTime:{value:0},uRadius:{value:1},uDescent:{value:1},uReef:{value:1},
    uAmber:{value:false},uPrism:{value:false},uSatellite:{value:0},uGloam:{value:0},sun:{value:new T.Vector3()},
    uFocus:{value:new T.Vector3()},uHome:{value:new T.Vector3()}};
  const stone=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader});
  const foam=new T.ShaderMaterial({uniforms,vertexShader:wakeVertex,fragmentShader:wakeFragment,
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
  const ridge=batch(root,shape('ridge'),stone,512);
  const mesa=batch(root,shape('mesa'),stone,224);
  const karst=batch(root,shape('karst'),stone,32);
  const rosette=batch(root,shape('rosette'),stone,512);
  const serac=batch(root,shape('serac'),stone,512);
  const columns=batch(root,shape('columns'),stone,224);
  const yardang=batch(root,shape('yardang'),stone,224);
  const geode=batch(root,shape('geode'),stone,224);
  const crystal=batch(root,shape('crystal'),stone,1280);
  const fan=batch(root,shape('fan'),stone,512);
  const pebble=batch(root,shape('pebble'),stone,1280);
  const arch=batch(root,shape('arch'),stone,256);
  const patch=batch(root,footprint(),foam,512,true);
  const wind=createWind(root,pebble.geometry,uniforms);
  const batches=[ridge,mesa,karst,crystal,fan,pebble,arch,patch,rosette,serac,columns,yardang,geode];
  const formations=new Map();
  const center=new T.Vector3(),parked=new T.Vector3();
  const region={},sample=[0,0,0];
  let last,quality,distant;
  function update(body,normal,home,time,tier,clearance=.04,motion=true) {
    const R=body.radius, sea=body.id==='blue';
    root.position.fromArray(body.position);
    root.userData.planet=body.id;
    const amber=body.id==='amber',prism=body.id==='prism',rock=body.kind==='rock'||body.id==='ochre'||amber;
    const satellite=uniforms.uSatellite.value=satelliteMaterial(body.id);
    uniforms.uGloam.value=gloamMaterial(body.id);
    uniforms.uAmber.value=amber;
    uniforms.uPrism.value=prism;
    const host=stars.get(body.system);
    if(host)uniforms.sun.value.fromArray(host).sub(root.position).normalize();
    else uniforms.sun.value.set(.815,.483,-.322);
    uniforms.uRock.value=rock;
    uniforms.uSea.value=sea;
    uniforms.uTime.value=time;
    uniforms.uMotion.value=motion;
    wind.visible=!!motion && !satellite && clearance<.69;
    uniforms.uRadius.value=R;
    uniforms.uDescent.value=1-T.MathUtils.smoothstep(clearance,.2,.69);
    uniforms.uReef.value=1-T.MathUtils.smoothstep(clearance,.8,3.16);
    const focus=uniforms.uFocus.value.fromArray(normal);
    const port=uniforms.uHome.value.fromArray(home??normal);
    const far=clearance>=.7;
    if(last===body.id && quality===tier && distant===far && center.distanceTo(focus)*R<.042 &&
       parked.distanceTo(port)*R<.042) return;
    last=body.id;quality=tier;distant=far;
    center.copy(focus);parked.copy(port);
    if(satellite&&!formations.has(satellite)){
      const type=['','breccia','pressureIce','rubble','goldCrystal','prismatic'][satellite];
      const group=batch(root,shape(type),stone,256);
      batches.push(group);formations.set(satellite,group);
    }
    for(const b of batches)b.geometry.instanceCount=0;
    function place(x,y,z,r,id,kind,angle,span,tx,ty,tz) {
      if(far && !(kind===4 || kind===6 || span>.13))return;
      sample[0]=x;sample[1]=y;sample[2]=z;
      surfaceRegion(body.id,sample,region);
      const zone=satellite>=4?region.zone:region.value;
      const seed=(Math.imul(id,0x9e3779b9)>>>0)/4294967296;
      if(span) {
        const s=(kind===2?1:-1)*span/R,c=Math.sqrt(1-s*s);
        const a=(x+s*tx)/c,b=(y+s*ty)/c,d=(z+s*tz)/c;
        const rise=sea?.93+.25*seed:1.38+.72*seed;
        const gate=sea && span>.13;
        if(kind===2)arch.put(a,b,d,tx,ty,tz,span,span*(gate ? .99 : rise),span,seed,zone,gate?5:2,reliefHeight(body.id,[a,b,d]));
        tx=c*tx+s*a;ty=c*ty+s*b;tz=c*tz+s*d;
      } else {
        const h=Math.hypot(x,z),u=Math.cos(angle),v=Math.sin(angle);
        tx=(-z*u-x*y*v)/h;ty=h*v;tz=(x*u-z*y*v)/h;
      }
      const heightBase=reliefHeight(body.id,sample);
      const regionKind=terrainKind(body.id,sample,heightBase);
      // Convert a subset of tiny raised beach pebbles to low, flexible
      // tufts without changing the position or count of solid formations.
      if(kind===-2 && sea && heightBase>.01 && ((id>>>8)&3)===1)kind=-1;
      if(kind>=0)patch.put(x,y,z,tx,ty,tz,r,0,0,0,0,kind,heightBase);
      if(satellite){
        const flat=satellite===2?regionKind===4:regionKind===2;
        const coarse=regionKind===3;
        if(kind<0){
          const scale=satellite===5&&coarse?2.16:satellite===4&&regionKind===4?.29:flat?.43:coarse?1.2:.85;
          pebble.put(x,y,z,tx,ty,tz,r*scale,r*scale*(.28+.32*seed),r*scale,seed,zone,kind,heightBase,
            satellite===5?crystalIndex(region.haze):1);
        }else{
          if(satellite===5){
            // A single instanced batch on both quality tiers. Shape, heading
            // and projected footprint correspond to eachFormation's collider.
            const pillar=regionKind===2&&kind===6,blade=regionKind===4&&kind===6;
            const height=r*(pillar?3.2+2.1*seed:blade?2.25+1.55*seed:coarse?1.1+.91*seed:.63+.84*seed);
            formations.get(satellite).put(x,y,z,tx,ty,tz,r,height,blade?.36*r:r,seed,zone,kind,heightBase,crystalIndex(region.haze));
            return;
          }
          const relief=satellite===4?(coarse?1.56:regionKind===4?.29:.73):
            satellite===1?.82:satellite===2?1.41:.67;
          const height=r*relief*(.76+.55*seed)*(flat?.42:coarse?1.33:1);
          formations.get(satellite).put(x,y,z,tx,ty,tz,r,height,r,seed,zone,kind,heightBase);
        }
        return;
      }
      if(kind===6) {
        if(body.system==='gloam'){
          const relief=rock?(body.id==='dune'?yardang:columns):geode;
          const height=r*((rock?1.34:.84)+1.36*seed);
          relief.put(x,y,z,tx,ty,tz,r,height,r,seed,zone,kind,heightBase);
          return;
        }
        if(amber||prism) {
          const height=r*(amber?1.37+1.18*seed:1.8+1.68*seed);
          (amber?yardang:geode).put(x,y,z,tx,ty,tz,r,height,r,seed,zone,kind,heightBase);
          return;
        }
        // Preserve the low and high canyon routes. The volcanic district
        // has cooling joints, with occasional outliers on the outer plain.
        const cliff=regionKind===3 || (regionKind===1 && seed>.58) ? columns : mesa;
        cliff.put(x,y,z,tx,ty,tz,r,r*(.79+1.05*seed),r,seed,zone,kind,heightBase);
        return;
      }
      if(kind===4 || (span>.13 && sea)){
        const height=r*(.75+1.61*seed);
        karst.put(x,y,z,tx,ty,tz,r,height,r,seed,zone,4,heightBase);
        // Thin, brightly coloured fans project above the basalt ledges.
        if(heightBase===0 && seed>.59)fan.put(x,y,z,tx,ty,tz,r*.42,height+r*.27,r*.44,seed,zone,1,heightBase);
        return;
      }
      const shard=Math.abs(kind)===1;
      let height=kind<0 ? r*(shard?.75:.29) :
        span ? r*1.68 : shard ? r*(2.12+1.82*seed) : r*(.68+1.07*seed);
      if(!span)height*=(sea?.51:1.04)*(.69+.71*zone);
      const land=sea && heightBase>0;
      const spall=!rock && !sea && (regionKind===3 || regionKind===4 || seed>.44);
      let detail=kind<0?pebble:ridge;
      if(shard){
        detail=land?rosette:sea?fan:spall && kind<0?serac:crystal;
        if(land)height*=kind<0?2.45:1.26;
      }else if(kind===0 && spall){
        detail=serac;
        if(regionKind===3)height*=1.33;
      }
      detail.put(x,y,z,tx,ty,tz,r,height,r*(.68+.32*seed),seed,zone,kind,heightBase);
      if(land && kind===0 && seed>(regionKind===4?.78:.24)){
        rosette.put(x,y,z,tx,ty,tz,r*.92,height+r*(.63+.73*seed),r*.92,seed,zone,1,heightBase);
      } else if(sea && !land && kind===0 && seed>.28) {
        fan.put(x,y,z,tx,ty,tz,r*.75,height+r*(.31+zone),r*.49,seed,zone,1,heightBase);
      }
    }
    eachFormation(body,normal,home,2.04,place);
    if(!far)eachSite(R,normal,.805,.05,(x,y,z,id)=>{
      if((id&255)>(tier==='low'?65:131))return;
      const k=(id>>>8)&255;
      place(x,y,z,.0024+.011*(k/256)**2,id,k%(sea?8:5)===0?-1:-2,TAU*(id>>>16)/65536);
    },.95);
    wind.geometry.instanceCount=pebble.geometry.instanceCount;
    for(const b of batches)b.finish();
  }
  function dispose() {
    for(const b of batches)b.geometry.dispose();
    wind.material.dispose();wind.geometry.dispose();
    stone.dispose();foam.dispose();root.clear();
  }
  return {root,update,dispose};
}
