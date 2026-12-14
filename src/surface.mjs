import {canyonHome,canyonRight,canyonForward} from './rock.mjs';
import * as THREE from 'three';
import {createCubeSphere} from './cube-sphere.mjs';
import {hasRelief,lagoonCenter,satelliteTerrainSites} from './relief.mjs';
import {satelliteLand,satelliteMaterial} from './satellite-material.mjs';
import {gloamMaterial,remoteLand,remoteSky} from './remote-material.mjs';
import {bayRight,bayForward,echoBayNormal,bayReefs} from './echo-bay.mjs';

// Bake the collision footprints, once, into the close and distant surface
// material. Driving the CPU and shader projections from one survey frame
// keeps the inlet, pilings and sill fixed while clouds move over them.
const vector=values=>`vec3(${values.map(v=>v.toFixed(10)).join(',')})`;
const reefSilhouettes=bayReefs.map(({normal,radius})=>{
  const coord=axis=>(10*axis.reduce((sum,v,i)=>sum+v*normal[i],0)).toFixed(6);
  return `reef=min(reef,length(uv-vec2(${coord(bayRight)},${coord(bayForward)}))-${radius.toFixed(5)});`;
}).join('\n');

// Back faces provide conservative ray coverage outside and inside each shell.
// The analytic datum fills the sea and bare patches between raised terrain.
const vertexShader = /* glsl */ `
  varying vec3 vRay;
  uniform vec3 uEye;
  void main() {
    vec3 eye = (mat3(modelMatrix) * position) - uEye;
    vRay = eye;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * eye, 1.);
  }
`;

const common = /* glsl */ `
  uniform sampler3D uField;
  uniform vec3 uSun, uEye, uAxis, uTransmission;
  uniform vec2 uDetail;
  uniform vec4 uContact;
  uniform float uTime, uRadius;
  uniform int uLayers;
  uniform bool uWater,uRock;
  varying vec3 vRay;

  float field(vec3 p) {
    return textureLod(uField, p / 64., 0.).r;
  }
  float filaments(vec3 p) {
    return .55*field(p) + .29*field(2.1*p.yzx+12.) + .16*field(4.1*p.zxy+23.);
  }
  float turbulence(vec3 p) {
    float sum = 0., gain = .5;
    for (int i = 0; i < uLayers; i++) {
      sum += gain * field(p);
      p = 2.09 * p.yzx + vec3(18.1, 7.9, 4.3);
      gain *= .51;
    }
    return sum / (1.-gain*2.);
  }
  vec3 spin(vec3 p, float a) {
    return p*cos(a) + cross(uAxis,p)*sin(a) + uAxis*dot(uAxis,p)*(1.-cos(a));
  }
  float clouds(vec3 n) {
    vec3 q = spin(n, -.011*uTime - .55*dot(n,uAxis));
    vec3 storm = normalize(vec3(.61,.34,.72));
    float radius = length(q-storm);
    float a = 3.8*exp(-radius*6.);
    q = q*cos(a) + cross(storm,q)*sin(a) + storm*dot(storm,q)*(1.-cos(a));
    vec3 flow = vec3(field(q*4.),field(q*4.+11.),field(q*4.+26.));
    float vapor = turbulence(q*vec3(9.,16.,9.) + 2.4*flow);
    float cloud = smoothstep(.47,.71,vapor+.045*sin(q.y*22.)) * smoothstep(.013,.045,radius);
    float cirrus = smoothstep(.51,.72,turbulence(q*37. + flow*5.));
    return clamp(cloud + .21*cirrus,0.,1.);
  }

  vec4 layer(vec3 eye, vec3 ray, float start, float end) {
    if (end<=start) return vec4(0.);
    vec3 p = eye + ray * mix(start,end,.45);
    vec3 n = normalize(p);
    float light = dot(n,uSun);
    float coverage = clouds(n);
    vec3 q = spin(p,-.011*uTime);
    float grain = filaments(q*11. + field(q*2.)*3.);
    float height = length(p)-uRadius + .082*(grain-.48);
    float profile = smoothstep(.24,.32,height)*(1.-smoothstep(.34,.43,height));
    float mass = profile*smoothstep(.04,.98,coverage*.76+.54*(grain-.42));
    float alpha = 1.-exp(-mass * min(1.7,end-start) * 8.);
    vec3 cloud = mix(vec3(.012,.024,.062),vec3(.78,.87,.96),smoothstep(-.14,.52,light));
    cloud += vec3(.95,.33,.096)*exp(-80.*light*light);
    cloud *= .44 + .62 * grain + .23*(1.-mass);
    return vec4(cloud*alpha,alpha);
  }

  // Clip both halves of the spherical layer to avoid a seam at tangency.
  // Premultiplied composition also handles an observer inside the cloud deck.
  vec4 weather(vec3 eye, vec3 ray, float limit) {
    float b = dot(eye,ray);
    float d2 = dot(eye,eye)-b*b;
    float top = uRadius+.43, base = uRadius+.24;
    float topChord = sqrt(max(0.,top*top-d2));
    float baseChord = sqrt(max(0.,base*base-d2));
    vec4 front = layer(eye,ray,max(0.,-b-topChord),min(limit,-b-baseChord));
    vec4 back = layer(eye,ray,max(0.,-b+baseChord),min(limit,-b+topChord));
    vec4 deck = front + (1.-front.a)*back;
    float incidence = abs(dot(ray,normalize(eye)));
    return deck * (.18+.82*smoothstep(.03,.31,incidence));
  }

  vec3 aurora(vec3 n) {
    float lat = abs(dot(n,uAxis));
    vec3 q = n + cross(uAxis,n)*.16*sin(uTime*.26);
    float ribbon = lat + .11*(filaments(q*6.+.08*uTime)-.5) - .78;
    float threads = filaments(q*vec3(56.,8.,46.)+.2*uTime);
    float glow = exp(-abs(ribbon)*23.) * (.15 + threads*threads*1.5);
    return glow * mix(vec3(.05,1.,.5),vec3(.25,.21,.85),smoothstep(.0,.048,ribbon));
  }

  vec3 skylight(float elevation, float solar, float cosine) {
    float daylight = smoothstep(-.14,.4,solar);
    float dusk = exp(-58.*solar*solar);
    vec3 zenith = mix(vec3(.002,.007,.025),vec3(.018,.15,.54),daylight);
    vec3 haze = mix(vec3(.017,.05,.106),vec3(.34,.73,.98),daylight);
    haze = mix(haze,vec3(1.12,.36,.11),dusk);
    float forward = clamp(cosine,0.,1.);
    float glow = .16*pow(forward,7.)+.76*pow(forward,160.)+3.*pow(forward,2500.);
    return mix(zenith,haze,exp(-3.4*max(0.,elevation))) +
           vec3(1.,.78,.53)*glow*smoothstep(-.09,.075,solar);
  }
  vec3 compress(vec3 color) {
    vec3 mapped = color / (1. + .32*color);
    return min(mapped,.68) + .29*(1.-exp(-max(mapped-.68,vec3(0.))/.29));
  }
`;

const reliefVertex = /* glsl */ `
  uniform vec3 uEye;
  uniform float uRadius;
  attribute vec4 region;
  varying vec4 vRegion;
  varying vec3 vRay, vSlope;
  varying float vSteep;
  void main(){
    float scale=1.-smoothstep(18.,32.,length(uEye)/uRadius);
    vec3 base=normalize(position)*uRadius;
    vec3 point=mix(base,position,scale);
    vRegion=region;
    vSlope=normal;
    vSteep=1.-dot(normal,normalize(position));
    vRay=point-uEye;
    gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*vRay,1.);
  }
`;

const ground = common + /* glsl */ `
  #ifdef SATELLITE
  ${satelliteLand}
  #elif defined(REMOTE)
  ${remoteLand}
  #endif
  #ifdef RELIEF
  varying vec3 vSlope;
  varying vec4 vRegion;
  varying float vSteep;

  // Read height and inclination from the same displaced vertices that
  // write depth. No rotating texture coordinates on land or on snow.
  vec3 highlands(vec3 color,vec3 p,vec3 n,float height,float range,float limb){
    vec3 face=normalize(vSlope);
    float steep=mix(1.-max(0.,dot(n,face)),vSteep,.76);
    float slope=smoothstep(.004,.105,steep);
    float day=smoothstep(-.35,.4,dot(n,uSun));
    float sun=max(0.,dot(face,uSun));
    float diffuse=.24+.31*day+.69*sun;
    vec3 key=normalize(vec3(.73,.51,-.45)+.18*n);
    float edge=clamp(dot(face-n,key)*1.8,-.55,.58);
    float fine=filaments(p*17.);
    float grit=filaments(p*145.);
    float vein=sin(83.*height+fine*5.5+1.5*grit+3.*filaments(5.*p));
    float local=1.-smoothstep(1.7,13.,range);
    float grain=.85+.24*fine+.20*(grit-.5)*local;
    vec3 stone;
    if(uRock) {
      vec3 sand=mix(vec3(.34,.083,.036),vec3(.84,.36,.13),.55+.32*vein+.13*fine);
      vec3 cliff=mix(vec3(.19,.043,.023),vec3(.54,.174,.075),smoothstep(-.74,.58,vein));
      stone=mix(sand,cliff,slope);
      stone=mix(stone,vec3(.92,.64,.35),.58*smoothstep(.31,.44,height)*(1.-slope));
      stone=mix(color,stone*grain*diffuse,.33+.36*slope);
      // Oxidized terraces, charred vent rock and pale ejecta. The lava
      // seam follows the same inclined channel as the physical relief.
      vec3 terrace=mix(vec3(.27,.075,.038),vec3(.95,.49,.20),smoothstep(-.83,.64,vein));
      stone=mix(stone,terrace*grain*diffuse,.43*vRegion.y);
      vec3 ash=mix(vec3(.20,.13,.105),vec3(.84,.59,.38),.5+.26*vein+.21*grit);
      stone=mix(stone,ash*diffuse,.64*vRegion.w);
      if(vRegion.z>0.){
        float run=dot(p,vec3(-.6,0.,-.8))*uRadius/length(p);
        float path=abs(n.y*uRadius-.18*sin(4.*run)-.21*sin(2.*run));
        float flow=(1.-smoothstep(.035,.16,path+.063*(fine-.5)))*
          smoothstep(.69,1.04,run)*(1.-smoothstep(1.6,2.29,run));
        float throat=1.-smoothstep(.18,.34,height);
        vec3 basalt=mix(vec3(.055,.032,.034),vec3(.40,.127,.061),.55+.38*vein);
        float vent=length(n-vec3(-.8,0.,.6))*uRadius;
        float caldera=1.-smoothstep(.16,.47,vent);
        float embers=smoothstep(.61,.87,fine+.19*(grit-.5))*throat;
        float fracture=abs(filaments(p*6.5+.32*grit)-.52);
        float edgeHeat=1.-smoothstep(.018,.072,fracture);
        float heat=(.22+.62*edgeHeat+.2*grit)*(flow+caldera*throat);
        vec3 hot=vec3(1.2,.112,.008)*(.62+.48*grit)*(heat+.33*embers);
        hot+=vec3(.58,.31,.035)*heat*heat;
        float flank=1.-smoothstep(1.86,2.35,vent);
        stone=mix(stone,basalt*grain*diffuse+hot,.87*vRegion.z*flank);
      }
      stone*=1.+edge;
    } else if(uWater) {
      float wet=smoothstep(.002,.021,height);
      vec3 beach=mix(vec3(.12,.60,.53),vec3(.91,.74,.47),wet);
      vec3 grass=mix(vec3(.026,.167,.108),vec3(.24,.46,.19),smoothstep(.24,.76,fine));
      vec3 bluff=mix(vec3(.094,.088,.075),vec3(.42,.34,.24),.44+.27*vein+.25*grit);
      stone=mix(beach,grass,smoothstep(.022,.068,height+.012*(fine-.5)));
      stone=mix(stone,bluff,max(slope,smoothstep(.15,.29,height)));
      vec3 coral=mix(vec3(.89,.75,.54),vec3(.025,.36,.225),smoothstep(.26,.7,fine+.14*vein));
      stone=mix(stone,coral,.78*vRegion.z*smoothstep(.009,.07,height));
      stone=mix(stone,mix(vec3(.98,.82,.57),vec3(.32,.43,.18),fine),.66*vRegion.w);
      stone*=grain*diffuse*(1.+edge);
      float breaker=sin(height*510.+uTime*1.5+fine*7.);
      stone+=vec3(.43,.62,.65)*smoothstep(.46,.99,breaker)*
        (1.-smoothstep(.002,.014,height))*(.53+.47*day);
      stone+=vec3(.21,.35,.27)*(1.-smoothstep(.002,.010,height))*(.45+.55*day);
      vec4 deck=weather(uEye,normalize(vRay),range);
      stone=stone*(1.-deck.a)+deck.rgb;
      stone=mix(stone,color,.29*smoothstep(5.,14.,range));
    } else {
      vec3 snow=mix(vec3(.22,.51,.69),vec3(.81,.93,1.),smoothstep(.028,.23,height));
      vec3 ice=mix(vec3(.014,.068,.16),vec3(.034,.41,.61),.42+.27*vein+.29*fine);
      stone=mix(snow,ice,slope)*grain*(.15+.38*day+.67*sun);
      stone=mix(color,stone,.48+.23*slope)*(1.+edge);
      vec3 ledge=mix(vec3(.09,.45,.68),vec3(.86,.97,1.),smoothstep(.24,.85,1.-slope+.21*vein));
      stone=mix(stone,ledge*(.36+.64*diffuse)*grain,.77*vRegion.w);
      float fissure=vRegion.z*(1.-smoothstep(.048,.108,height));
      vec3 glass=mix(vec3(.007,.045,.122),vec3(.018,.59,.85),smoothstep(.024,.11,height));
      float hairline=1.-smoothstep(.002,.043,abs(fine+.12*grit-.56));
      stone=mix(stone,glass*(.53+.56*day)+vec3(.11,.44,.54)*hairline*.45,.88*fissure);
      stone+=vec3(.01,.063,.082)*(1.-day)*(1.-slope);
    }
    float air=(1.-exp(-.20*range))*(.45+.44*limb);
    vec3 haze=uRock?vec3(.56,.245,.117):uWater?vec3(.25,.59,.79):vec3(.09,.25,.38);
    stone=mix(stone,haze*(.22+.78*day),air*local);
    return mix(color,stone,smoothstep(.0001,uWater?.002:.02,height));
  }
  #endif
  uniform mat4 projectionMatrix;

  // Screen-space differential of a world-anchored height field. This avoids
  // latitude seams and the collapsed tangent frame at a pole.
  vec3 relief(vec3 p, vec3 n, float h) {
    vec3 a = dFdx(p), b = dFdy(p);
    vec3 da = cross(b,n), db = cross(n,a);
    float det = dot(a,da);
    vec3 grad = (da*dFdx(h)+db*dFdy(h)) * sign(det);
    return normalize(max(1.e-12,abs(det))*n - grad);
  }
  float filterAt(float pixel, float frequency) {
    return 1.-smoothstep(.18,.62,pixel*frequency);
  }

  float wave(vec3 p) {
    vec3 f = fract(p);
    return field(floor(p)+f*f*(3.-2.*f)+.5);
  }
  vec3 lagoon(vec3 water, vec3 up, float pixel) {
    float d=length(up-${vector(echoBayNormal)})*uRadius;
    if(d>=1.37)return water;
    vec2 uv=uRadius*vec2(dot(up,${vector(bayRight)}),dot(up,${vector(bayForward)}));
    float aa=clamp(pixel,.002,.085);
    float ledge=uv.y-.067*sin(uv.x*8.)-.035*sin(uv.x*18.);
    float channel=uv.y-.13-.058*sin(uv.x*8.);
    float current=1.-smoothstep(.014,.122,abs(channel));
    float drop=smoothstep(.18,.38,ledge);
    float reef=1.;
    ${reefSilhouettes}
    float speckle=filaments(24.*up*uRadius)-.5;
    reef+=.105*speckle+.017*sin(33.*uv.x+9.*uv.y);
    float sand=1.-smoothstep(-.01,.128+aa,reef);
    vec3 color=mix(vec3(.018,.54,.46),vec3(.002,.058,.153),drop);
    color=mix(color,vec3(.005,.012,.066),smoothstep(.60,.95,ledge));
    color=mix(color,vec3(.077,.76,.61),sand);
    color*=.88+speckle*.78;
    // Along-channel ripples stretch as they cross the shelf. Their leading
    // faces travel with the float, not with the observer.
    float plume=filaments(vec3((uv.x-uTime*.067)*10.,channel*70.,1.4));
    float froth=smoothstep(.46,.72,plume)*filterAt(pixel,66.);
    float trail=channel+.009*(speckle-.15)+.008*sin(16.*uv.x-uTime*.93);
    float thread=abs(fract(trail*51.+.18*plume)-.5);
    float lace=(1.-smoothstep(.01,.128,thread))*froth*filterAt(pixel,80.);
    float jet=cos(uv.x*148.-uTime*12.+7.*plume);
    color+=current*(.32+.78*froth)*vec3(.025,.61,.87);
    color+=current*lace*(1.+.38*jet)*vec3(.88,.97,.76);
    float wash=reef+.018*speckle+.006*sin(uTime*2.4+uv.x*16.);
    color+=vec3(.58,.68,.64)*(1.-smoothstep(0.,.024+aa,abs(wash-.02)))*(.19+.8*plume);
    color=mix(color,vec3(.018,.091,.065)+.08*speckle,1.-smoothstep(-.017-aa,.006+aa,wash));
    return mix(water,color,.68*(1.-smoothstep(.93,1.37,d)));
  }
  // Match surfaceRegion() and terrainHeight() in the rover simulation.
  // The underlying bed stays fixed while water flows across the shallows.
  vec2 geology(vec3 p, float pixel) {
    float wide=.5+.23*sin(.7*p.x+.56*p.z+.55*sin(.9*p.y))
      +.16*cos(1.4*p.y+.38*p.x)+.11*sin(.65*p.z-1.3*p.y);
    float local=.24*sin(11.*p.x+9.*p.z+sin(12.*p.y))
      +.17*cos(18.*p.y-14.*p.x)+.09*sin(23.*p.z+2.4*p.x);
    float slope=.65*sin(dot(p,vec3(32.,43.,-54.)))*cos(dot(p,vec3(39.,-25.,17.)))
      +.35*sin(dot(p,vec3(92.,-68.,-41.)));
    return vec2(.62*wide+.38*(.5+local*filterAt(pixel,6.)),slope*filterAt(pixel,160.));
  }
  vec3 waves(vec3 p, vec3 up, vec3 ray, float pixel, float solar) {
    vec2 bed=geology(p,pixel);
    float shelf=smoothstep(.31,.75,bed.x);
    vec3 wind = vec3(.24,.08,-.17)*uTime;
    float current = filaments(p*13.+wind*.28);
    float swell = wave(p*53. + wind + current);
    float ripple = wave(p.yzx*196.-wind*1.6+swell*.83);
    float fine = wave(p.zxy*740.+wind*2.7+ripple*.94);
    float caps = wave(p.yxz*2150.+wind*3.1+fine*1.64);
    float height = .0008*bed.y*shelf+.0028*current*filterAt(pixel,52.)
                 + .0027*swell*filterAt(pixel,53.)
                 + .00058*ripple*filterAt(pixel,196.)
                 + .00013*fine*filterAt(pixel,740.)
                 + .000042*caps*filterAt(pixel,2150.);
    vec3 n = relief(p,up,height);
    vec3 reflected = reflect(ray,n);
    float edge = pow(1.-max(.0,-dot(n,ray)),4.);
    float spec = max(0.,dot(reflected,uSun));
    float day = smoothstep(-.13,.32,solar);
    float crest = smoothstep(.5,.77,.26*current+.42*swell+.32*ripple) * filterAt(pixel,196.);
    float foam = crest * smoothstep(.47,.87,fine+.25*(caps-.5)) * filterAt(pixel,740.);
    // Broken windrows, with a thin sunlit lip and patches of bubbles
    // that recede at different rates from each local wave crest.
    float roll=wave(17.*p+.21*swell+.66*wind)+.14*current;
    float surf=abs(roll-.69+.064*(ripple-.5));
    float whitecap=(1.-smoothstep(.006,.076,surf))*
                   smoothstep(.22,.79,.47*ripple+.39*fine+.14*caps);
    foam=min(1.,foam+whitecap*(.26+1.1*shelf)*filterAt(pixel,220.));
    float folds = exp(-26.*abs(.76*ripple+.24*fine-.48));
    float capillary = exp(-17.*abs(.79*fine+.21*caps-.54))*filterAt(pixel,2150.);
    float vein = (folds+.36*capillary)*smoothstep(.08,.71,swell)*filterAt(pixel,196.);
    vec3 water = mix(vec3(.002,.024,.134),vec3(.008,.48,.48),
                     clamp(-.18+.6*shelf+.27*current+.68*(swell-.46)+.3*dot(n,uSun)+.15*ripple,0.,1.));
    water+=vec3(.16,.24,.086)*smoothstep(.69,.84,bed.x+.06*bed.y)*(.33+.67*fine);
    water = mix(water,vec3(.65,.93,.97),foam);
    water *= (.077 + .62*day + .35*max(0.,dot(n,uSun)));
    float twilight=exp(-48.*solar*solar);
    water+=vec3(.001,.39,.59)*(.18+.65*shelf+.29*current)*twilight;
    water+=vec3(.15,.54,.63)*foam*(1.-day);
    water += vec3(.008,.81,.82) * (.5*vein + .55*foam) * (1.-.46*day);
    float bay=1.-smoothstep(.8,1.4,length(up-${vector(echoBayNormal)})*uRadius);
    water = lagoon(water,up,pixel) + vec3(.14,.27,.29) * foam * bay;
    vec3 sky = skylight(dot(up,reflected),solar,spec);
    vec3 color = mix(water,sky,.042+.82*edge*(1.-.63*twilight));
    color += vec3(1.,.82,.53)*smoothstep(-.04,.12,solar) *
             (.29*pow(spec,95.)+2.8*pow(spec,1024.));
    return color;
  }

  float iceSlope(vec3 p) {
    return uLayers>=6 ? filaments(p) : .55*field(p);
  }
  vec3 frost(vec3 p, vec3 up, vec3 ray, float pixel) {
    vec2 bed=geology(p,pixel);
    // Filter *all* influences of the small grains, including displacement
    // of larger features. Otherwise the distant horizon shimmers on descent.
    float stone = filterAt(pixel,126.);
    float grain = filterAt(pixel,710.);
    float splinter = filterAt(pixel,1450.);
    float drift = mix(.5,filaments(8.*p),filterAt(pixel,32.));
    float ice = mix(.5,filaments(34.*p+drift),stone);
    float salt = mix(.5,filaments(215.*p.yzx+.66*ice),grain);
    float crystals = wave(1450.*p.zxy+salt);
    float ridge = abs(ice-.47);
    float fracture = 1.-smoothstep(.003,.036,ridge);
    float vein = 1.-smoothstep(.001,.028,abs(salt-.58));
    float snow = smoothstep(.44,.73,.62*salt+.38*crystals)*splinter;
    // Estimate the slope of the large seams over several pixels. Single
    // screen derivatives of quantized noise leave a grid under a parked eye.
    vec3 q = 34.*p+drift;
    vec2 offset = vec2(.068,0.);
    vec3 slope = vec3(iceSlope(q+offset.xyy),iceSlope(q+offset.yxy),iceSlope(q+offset.yyx))
               - vec3(iceSlope(q-offset.xyy),iceSlope(q-offset.yxy),iceSlope(q-offset.yyx));
    float wall = sign(ice-.47)*fracture*(1.-fracture);
    vec3 n = relief(p,up,.0014*bed.y+.00022*salt+.000045*splinter*crystals);
    n = normalize(n - stone * (.65 + wall*17.) * slope);
    float shade = smoothstep(.26,.72,.52*drift+.18*ice+.3*salt);
    float exposed=1.-smoothstep(.36,.74,bed.x+.10*bed.y);
    vec3 color = mix(vec3(.008,.038,.143),vec3(.33,.57,.8),shade);
    color=mix(color,vec3(.005,.057,.19)+vec3(.016,.087,.22)*shade,.64*exposed);
    color+=vec3(.24,.31,.32)*smoothstep(.46,.82,bed.x+.12*bed.y);
    color = mix(color,vec3(.62,.82,.95),.7*snow);
    // At one-unit orbit the contact-scale fissures have already filtered
    // away. Reveal larger floes, with a snowbank on one side of each lead.
    // Fade thin seams before their width falls below a sample.
    float floes = smoothstep(.0008,.0035,pixel)*filterAt(pixel,9.);
    if (floes>0.) {
      float edge = filaments(2.95*p+.28*drift)-.48;
      float width = .013+pixel*.66;
      float crack = 1.-smoothstep(.16,1.,abs(edge)/width);
      float bank = exp(-abs(edge-width*1.2)/(width*.64));
      color += floes*bank*vec3(.22,.31,.36);
      color = mix(color,vec3(.006,.075,.13),crack*floes*.92);
    }
    float sun = max(0.,dot(up,uSun));
    float light = max(.0,dot(n,uSun));
    color *= .11 + .89*light + .42*sun;
    // Long snow drifts straddle the darker, exposed blue ice. Their
    // highlights remain visible under diffuse auroral light at night.
    float rim=abs(bed.y+.58*(drift-.5)+.44*(ice-.5)-.38);
    float windward=(1.-smoothstep(.0,.34,rim))*stone;
    color+=vec3(.049,.095,.14)*windward*(.19+salt+.45*sun);
    color *= 1. - .76*stone*fracture - .19*grain*vein;
    float width = .0055 + min(.065,pixel*16.);
    float blue = exp(-ridge/width)*stone*.0055/width + .10*vein*grain;
    color += vec3(.04,.83,.92)*blue*(.15+salt*salt+.3*exposed);
    float glitter = pow(max(0.,dot(reflect(ray,n),uSun)),185.);
    color += vec3(.48,.91,1.) * (.2*glitter+splinter*smoothstep(.82,.99,crystals)*.32);
    return color;
  }

  // The same body-fixed seam and channel are visible at both orbital and wheel scales.
  vec3 regolith(vec3 p,vec3 n,float pixel,float limb) {
    float x=dot(p,${vector(canyonRight)}), y=dot(p,${vector(canyonForward)});
    float face=smoothstep(.92,.965,dot(n,${vector(canyonHome)}));
    float region=face*(1.-smoothstep(.91,1.4,abs(x)))*smoothstep(-.52,-.18,y)*(1.-smoothstep(1.62,2.,y));
    float seam=y+.075*sin(10.*x)-.14*smoothstep(.18,.33,x)-1.295;
    float vein=region*(1.-smoothstep(.052,.095+pixel,abs(seam)));
    float wash=region*(1.-smoothstep(.09,.15+pixel,abs(x+.024*sin(13.*y))))*smoothstep(.08,.28,y);
    float rough=filaments(7.*n+.88*field(4.6*n));
    float shelf=filaments(3.*p.yzx+rough*2.);
    float beds=dot(n,uAxis)*16.+rough*8.+.8*shelf;
    float ribs=sin(beds*4.)*.5+.5;
    float dust=filterAt(pixel,19.);
    float grain=mix(.5,filaments(p*33.),dust);
    float grit=mix(.5,field(p*215.),filterAt(pixel,180.));
    float highland=smoothstep(.36,.67,shelf*.58+rough*.42+.13*(ribs-.5));
    vec3 base=mix(vec3(.19,.048,.035),vec3(.85,.325,.105),highland);
    base=mix(base,vec3(.82,.49,.25),wash*.85);
    float quartz=1.-smoothstep(.018,.078+pixel,abs(sin(2.24*beds+.12*grain)));
    base=mix(base,vec3(.98,.77,.5),.42*quartz+.53*smoothstep(.88,.97,abs(dot(uAxis,n))));
    base=mix(base,vec3(1.,.88,.62),vein*(.64+.32*grain));
    base*=.59+.54*grain+.26*grit+.09*ribs;
    vec3 normal=relief(p,n,.066*rough+.028*shelf+.007*grain+.0016*grit+.0028*vein);
    float light=max(0.,dot(normal,uSun));
    float day=smoothstep(-.25,.31,dot(n,uSun));
    vec3 shade=mix(vec3(.16,.115,.16),vec3(.55,.48,.47),day);
    return base*(shade+.85*light)+vec3(.58,.173,.052)*pow(limb,4.)*(.18+.55*day);
  }

  vec3 orbit(vec3 n, float incidence, float limb) {
    if(uRock)return regolith(n*uRadius,n,max(length(dFdx(n)),length(dFdy(n)))*uRadius,limb);
    if (!uWater) {
      float cracks = smoothstep(.32,.51,filaments(n*14.));
      vec3 glacier = mix(vec3(.018,.032,.08),vec3(.13,.24,.35),cracks);
      glacier *= .055 + .44*max(0.,incidence);
      // Scattered auroral light outlines the fractured ice on the night
      // side as the pinprick resolves into an otherwise dark disk.
      float scatter = .46+.54*filaments(n*5.);
      glacier += vec3(.009,.056,.119)*scatter*(1.-smoothstep(-.15,.32,incidence));
      return glacier + vec3(.04,.17,.31)*pow(limb,3.) + aurora(n);
    }
    vec3 p = spin(n,-.009*uTime);
    float shelf = smoothstep(.46,.76,turbulence(p*3.7+vec3(12.1,3.3,31.)));
    vec3 ocean = mix(vec3(.002,.043,.25),vec3(.008,.51,.58),shelf*shelf);
    vec3 view = normalize(uEye-n*uRadius);
    float shine = max(dot(reflect(-uSun,n),view),0.);
    ocean += vec3(.62,.86,.91)*(.26*pow(shine,14.)+.76*pow(shine,185.));
    float day = smoothstep(-.10,.29,incidence);
    float cloud = clouds(n);
    float shadow = field(p*vec3(9.,16.,9.)+.14*uSun/max(.27,incidence));
    ocean *= 1.-.37*smoothstep(.47,.73,shadow)*day;
    ocean = lagoon(ocean,n,max(length(dFdx(n)),length(dFdy(n)))*uRadius);
    vec3 color = mix(ocean,vec3(.78,.88,.96),cloud);
    color *= vec3(.002,.005,.019)+day*vec3(.055,.13,.21)
           + pow(max(.0,incidence),.65)*vec3(1.,.97,.88);
    color += vec3(.001,.004,.014);
    color += exp(-124.*incidence*incidence)*vec3(.154,.045,.016)*(.17+.7*cloud+.38*limb);
    color += vec3(.012,.24,.87)*pow(limb,2.3)*(.09+day);
    color += vec3(.49,.86,1.)*pow(limb,8.)*(.04+day);
    return compress(color);
  }

  void main() {
    vec3 eye = uEye;
    vec3 ray = normalize(vRay);
    #ifdef RELIEF
    float distance=length(vRay);
    vec3 p=eye+vRay;
    float height=length(p)-uRadius;
    if(height<=.00003)discard;
    #else
    float b = dot(eye,ray);
    float c = dot(eye,eye)-uRadius*uRadius;
    vec3 offset = eye-ray*b;
    float disc = uRadius*uRadius-dot(offset,offset);
    if (b>=0. || disc<0.) discard;
    // Helpers across the limb still participate in dFdx/dFdy on SwiftShader.
    // Keep the extension finite even for discarded rays just above the horizon.
    float distance = c / max(.0001,-b+sqrt(max(0.,disc)));
    vec3 p = eye+ray*distance;
    #endif
    vec3 n = normalize(p);
    float alt = length(eye)-uRadius;
    float nearMix = 1.-smoothstep(.052,.38,alt/uRadius);
    float solar = dot(n,uSun);
    float limb = 1.-clamp(-dot(n,ray),0.,1.);
    #ifdef REMOTE
      #ifdef RELIEF
        vec3 color=remoteSurface(p,n,normalize(vSlope),vRegion,distance,limb);
      #else
        vec3 color=remoteSurface(p,n,n,vec4(0.),distance,limb);
      #endif
    #else
    vec3 color = vec3(0.);
    if (nearMix<1.) {
      // Match the mean albedo while the weather is still sub-pixel.
      if (uDetail.y<1.) color = (uRock ? vec3(.65,.24,.09) : uWater ? vec3(.09,.35,.69) : vec3(.056,.19,.27))
        * (.42+.58*max(0.,solar)+.32*limb);
      if (uDetail.y>0.) color = mix(color,orbit(n,solar,limb),uDetail.y);
      color *= uDetail.x;
    }
    if (nearMix>0.) {
      float pixel = max(length(dFdx(p)),length(dFdy(p)));
      vec3 surface = uRock ? regolith(p,n,pixel,limb) : uWater ? waves(p,n,ray,pixel,solar) : frost(p,n,ray,pixel);
      vec3 haze = uWater ? skylight(0.,solar,dot(ray,uSun)) : vec3(.078,.24,.32);
      float amount = mix(.18,.94,pow(limb,3.)) * (1.-exp(-distance*2.6));
      if (uWater) {
        float shadow = field(n*29.+.11*uTime);
        surface *= .72+.28*shadow;
        float reflected=exp(-46.*solar*solar);
        haze=mix(haze,vec3(.035,.39,.52),.68*reflected);
        amount*=1.-.43*reflected;
        vec4 deck = weather(eye,ray,distance);
        surface = surface*(1.-deck.a)+deck.rgb;
        // An outward-running impulse on the local tangent plane. Its crest
        // widens as it spreads, then dissolves back into the normal swell.
        if (uContact.y>0. && uContact.w<.5) {
          float age = uContact.x;
          float radius = length(p-uRadius*normalize(eye));
          float f = radius-.021-age*.32;
          float ridge = exp(-abs(f)/(.003+age*.012));
          float foam = ridge*(1.-smoothstep(.28,.75,age))*uContact.y;
          surface += foam*vec3(.56,.95,.96);
        }
      } else if (uRock) {
        haze=mix(vec3(.19,.069,.064),vec3(.93,.46,.21),smoothstep(-.3,.5,solar));
        amount*=.68;
      } else {
        haze += .26*aurora(n)*smoothstep(.09,.55,distance);
        amount *= .42;
      }
      color = mix(color,compress(mix(surface,haze,amount)),nearMix);
    }
    if(uWater){
      float d=length(n-vec3(${vector(lagoonCenter)}))*uRadius;
      if(d<2.8){
        float ripples=filaments(p*8.+vec3(0.,.034*uTime,0.));
        float reef=1.-smoothstep(.96,1.72,d);
        float shoal=1.-smoothstep(2.23,2.8,d);
        vec3 turquoise=mix(vec3(.008,.27,.39),vec3(.08,.78,.67),ripples);
        color=mix(color,turquoise*(.39+.61*smoothstep(-.1,.57,solar)),(.26*shoal+.51*reef)*(1.-.59*limb));
      }
    }
    #ifdef RELIEF
    color=highlands(color,p,n,height,distance,limb);
    #endif
    #endif
    #ifndef RELIEF
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix)*ray*distance,1.);
    gl_FragDepth = clamp(.5+.5*clip.z/clip.w,0.,1.);
    #endif
    gl_FragColor = vec4(color*uTransmission,1.);
    #include <colorspace_fragment>
  }
`;

const atmosphere = common + /* glsl */ `
  #ifdef REMOTE
  ${remoteSky}
  #endif
  void main() {
    vec3 eye = uEye;
    vec3 ray = normalize(vRay);
    float b = dot(eye,ray);
    vec3 tangent = eye-ray*min(0.,b);
    float height = length(tangent)/uRadius-1.;
    if (height<-.0001) discard;
    height = max(0.,height);
    float alt = length(eye)-uRadius;
    float local = 1.-smoothstep(.04,.17,alt/uRadius);
    vec3 up = normalize(eye);
    float solar = dot(normalize(tangent),uSun);
    float day = smoothstep(-.28,.45,solar);
    float alpha = (.81*exp(-68.*height)+.19*exp(-17.*height))
                * (1.-smoothstep(.09,.16,height))*(.09+.91*day);
    #ifdef REMOTE
    vec4 shell=remoteAtmosphere(ray,up,day,height,local);
    vec3 color=shell.rgb;
    float opacity=shell.a;
    #else
    vec3 sky = mix(vec3(.016,.18,1.),vec3(.27,.94,1.),exp(-66.*height));
    sky = mix(sky,vec3(.94,.32,.094),exp(-90.*solar*solar));
    if (uRock) {
      sky=mix(vec3(.5,.095,.025),vec3(1.,.55,.23),exp(-70.*height));
      alpha*=.72;
    } else if (!uWater) alpha *= .17;
    vec3 color = sky;
    float opacity = 0.;
    if (local>0.) {
      float h = dot(ray,up);
      if (uWater) {
        vec4 deck = weather(eye,ray,3.*uRadius);
        vec3 atmosphere = skylight(h,solar,dot(ray,uSun));
        color = mix(sky,compress(atmosphere*(1.-deck.a)+deck.rgb),local);
        float haze = (.22+.76*day)*(.95+.05*exp(-5.*max(h,0.)));
        opacity = max(deck.a,max(haze,.95*(1.-smoothstep(-.16,.06,h))))*local;
      } else if(uRock) {
        float dusk=exp(-5.*max(0.,h));
        float sand=filaments(5.*ray+.004*uTime);
        vec3 dust=mix(vec3(.082,.039,.074),vec3(.9,.35,.105),dusk);
        color=mix(sky,dust*(.12+.84*day)+vec3(1.,.48,.24)*pow(max(0.,dot(ray,uSun)),26.),local);
        opacity=local*(.3+.58*dusk+.1*sand);
      } else {
        float layer = uRadius+.57;
        float t = sqrt(max(0.,b*b-dot(eye,eye)+layer*layer))-b;
        vec3 q = normalize(eye+ray*max(.01,t));
        vec3 glow = aurora(q);
        float curtains = filaments(q*vec3(122.,16.,128.)+.32*uTime);
        color = mix(sky,vec3(.032,.18,.28)+glow*(.8+curtains),local);
        opacity = (.045+.4*exp(-7.*max(0.,h))+.6*glow.g)*local;
      }
    }
    #endif
    gl_FragColor = vec4(color*uTransmission,clamp(opacity,0.,1.));
    #include <colorspace_fragment>
    // Thin sky at orbital distance adds a halo. Near the surface the
    // atmosphere also attenuates the stars behind it.
    gl_FragColor.rgb *= max(gl_FragColor.a,alpha*(1.-local))*uDetail.x;
  }
`;

export function addSurface(scene,body,shared,host,primary) {
  const center = new THREE.Vector3().fromArray(body.position);
  const defines=body.system&&body.lightFrom?{REMOTE:1}:{};
  const uniforms = {
    ...shared.uniforms,
    uDetail:shared.detail.get(body),
    uWater:{value:body.kind==='ocean'},
    uRock:{value:body.kind==='rock'},
    uGloam:{value:gloamMaterial(body.id)},
    uRadius:{value:body.radius},
    uEye:shared.eye(center),
    uAxis:{value:new THREE.Vector3().fromArray(body.axis ?? [.19,1.,-.21]).normalize()},
  };
  if(host?.kind==='star')uniforms.uSun={value:new THREE.Vector3().fromArray(host.position).sub(center).normalize()};
  if(body.satellite){
    defines.SATELLITE=1;
    uniforms.uSatellite={value:satelliteMaterial(body.id)};
    uniforms.uPrimary={value:new THREE.Vector3()};
    uniforms.uPrimaryColor={value:new THREE.Color(primary?.color??0)};
    if(primary)uniforms.uPrimary.value.fromArray(primary.position).sub(center).normalize();
    for(const site of satelliteTerrainSites)if(site.id===body.id)
      uniforms['uSite'+site.kind]={value:new THREE.Vector3().fromArray(site.normal)};
  }
  const solid = new THREE.Mesh(shared.sphere,new THREE.ShaderMaterial({
    uniforms, defines, vertexShader, fragmentShader:ground, side:THREE.BackSide,
  }));
  solid.name = body.id;
  solid.position.copy(center);
  solid.scale.setScalar(body.radius*1.01);
  scene.add(solid);
  if(!body.satellite){
    const shell = new THREE.Mesh(shared.sphere,new THREE.ShaderMaterial({
      uniforms, defines, vertexShader, fragmentShader:atmosphere, side:THREE.BackSide,
      transparent:true, depthWrite:false, premultipliedAlpha:true,
    }));
    shell.position.copy(center);
    shell.scale.setScalar(body.radius*1.17);
    scene.add(shell);
  }
  if(!hasRelief(body))return;
  function makeTerrain(){
    const terrain=createCubeSphere(body,new THREE.ShaderMaterial({
      uniforms,defines:{...defines,RELIEF:1},vertexShader:reliefVertex,fragmentShader:ground
    }));
    scene.add(terrain.mesh);
    return terrain;
  }
  if(!body.satellite)return makeTerrain();
  // Do not pay for the three tile buffers on flights that never visit
  // these moons. Allocate just before the relief can become visible.
  let terrain;
  return {update(camera,quality){
    if(!terrain && camera.position.distanceToSquared(center)<(34*body.radius)**2)terrain=makeTerrain();
    terrain?.update(camera,quality);
  }};
}
