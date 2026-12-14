import * as THREE from 'three';
import {mediumConfig} from './tuning.mjs';
import {flightSystems} from './catalog.mjs';

const V = THREE.Vector3;
const Y = new V(0,1,0);
const additive = {
  transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
};
const vertexShader = /* glsl */ `
  varying vec3 local, vRay, normalWorld;
  varying vec2 coord;
  #ifdef GIANT_CLOUDS
    uniform vec3 uEye;
    uniform float uRadius;
  #endif
  void main() {
    #ifdef GIANT_CLOUDS
      // Warm the shader on approach. Until the deck fades in, send
      // degenerate triangles outside the frustum so no ray is marched.
      if (length(uEye)>=uRadius+2.) {
        gl_Position = vec4(2.,2.,2.,1.);
        return;
      }
    #endif
    local = position;
    normalWorld = mat3(modelMatrix)*normal;
    coord = uv;
    vec4 eye = modelViewMatrix * vec4(position,1.);
    vRay = eye.xyz * mat3(viewMatrix);
    gl_Position = projectionMatrix * eye;
  }
`;
const header = /* glsl */ `
  varying vec3 local, vRay, normalWorld;
  varying vec2 coord;
  uniform sampler3D uField;
  uniform float uTime;
  uniform vec3 uEye, uSun, uAxis, uTransmission;
  uniform vec2 uDetail;
  uniform float uRadius;
  #ifdef GALACTIC_GIANT
    uniform vec3 uPigment, uSunlight, uCyclone;
    uniform vec4 uBands;
  #endif
  float noiseAt(vec3 p) { return textureLod(uField, p/64., 0.).r; }
  float filaments(vec3 p) {
    return .55 * noiseAt(p) + .29 * noiseAt(2.1*p.yzx+12.) + .16 * noiseAt(4.1*p.zxy+23.);
  }
`;

function surface(parent, geometry, uniforms, fragment, options = {}) {
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader:header + fragment, ...options,
  }));
  parent.add(mesh);
  return mesh;
}

const ringProfile = /* glsl */ `
  uniform vec2 uRings;
  // Narrow lanes are analytically softened when projected below a pixel.
  float lanes(float r) {
    float x = (r - uRings.x) / (uRings.y - uRings.x);
    float w = clamp(fwidth(x), .0001, .05);
    float edge = smoothstep(-w,.08+w,x) * (1. - smoothstep(.84-w,1.+w,x));
    float gap = smoothstep(.025-w,.035+w,abs(x-.61));
    gap *= .36 + .64 * smoothstep(.003-w,.011+w,abs(x-.80));
    float ripple = .12 * sin(68.*x) * (1. - smoothstep(.012,.046,w))
                 + .16 * sin(316.*x + 2.*sin(x*44.)) * (1. - smoothstep(.003,.012,w));
    return edge * gap * (.69 + .12*sin(18.*x) + ripple);
  }
`;

const giant = ringProfile + /* glsl */ `
  void main() {
    vec3 n = normalize(local);
    vec3 view = normalize(-vRay);
    float lat = dot(uAxis,n);
    float a = .27*sin(11.*lat) - .04*uTime;
    #ifdef GALACTIC_GIANT
      // Differential rotation bends fine filaments. Keep the long-lived
      // storm close to its original meridian while the cloud belts move.
      a=.23*sin(11.*lat*uBands.x + uBands.y + .14*uTime);
    #endif
    vec3 flow = n*cos(a) + cross(uAxis,n)*sin(a) + uAxis*lat*(1.-cos(a));
    float small = 1. - smoothstep(.003,.018,fwidth(lat));
    // An elliptical cyclone wrapped into the same zonal flow as its belt.
    // Keep polar coordinates local to the storm to avoid a longitude seam.
    #ifdef GALACTIC_GIANT
      vec3 eye=uCyclone;
    #else
      vec3 eye=normalize(vec3(.66,.14,.71));
    #endif
    vec3 east=normalize(cross(uAxis,eye)),north=cross(eye,east);
    vec2 p=vec2(dot(flow,east),1.64*dot(flow,north));
    float r=length(p);
    float cyclone=small*smoothstep(.89,.98,dot(eye,flow))*(1.-smoothstep(.09,.31,r));
    float spin=cyclone*(3.7-.64*sin(.11*uTime));
    vec2 spiral=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*p;
    flow+=east*(spiral.x-p.x)+north*(spiral.y-p.y)*.61;
    float eddies = filaments(11.*flow);
    float latitude = lat + .044 * (eddies-.5)+.42*(spiral.y-p.y);
    #ifdef GALACTIC_GIANT
      latitude=latitude*uBands.x + .05*uBands.y + .022*sin(17.*latitude+uBands.z);
    #endif
    float band = .56 + .24*sin(latitude*21.) + .14*sin(latitude*43.)
                    + small*(.12*sin(latitude*147.) + .30*(eddies-.5));
    vec3 warm = mix(vec3(.24,.083,.053),vec3(1.,.76,.48),clamp(band,0.,1.));
    vec3 surface = mix(warm, vec3(.23,.14,.28), smoothstep(.56,.96,abs(lat)));
    float wall=r+.053*(eddies-.5);
    vec3 storm=mix(vec3(.44,.093,.082),vec3(.91,.4,.14),smoothstep(.014,.115,wall));
    storm+=vec3(.38,.52,.45)*exp(-38.*abs(wall-.134));
    #ifdef GALACTIC_GIANT
      vec3 vapor=mix(uPigment,vec3(1.),.32);
      vec3 trough=uPigment*uPigment*.49+vec3(.012,.014,.022);
      float polar=smoothstep(.50,.93,abs(lat)+.13*(eddies-.5));
      surface=mix(trough,vapor,smoothstep(.14,.94,band));
      surface=mix(surface,.34*uPigment + .16*trough,polar);
      vec3 flecks=filaments(32.*flow+uBands.y)*vapor;
      surface+=small*(.2*flecks-.07*vapor);
      storm=mix(trough*.7,vapor,smoothstep(.03,.105,wall));
      storm+=.34*vapor*exp(-45.*abs(wall-.13));
    #endif
    surface=mix(surface,storm*(.68+.7*eddies),cyclone*.84);
    // Project each cloud top sunwards onto the plane, reusing the visible ring profile.
    float d = dot(uSun,uAxis);
    float hit = -lat / (abs(d)<.001 ? .001 : d);
    float shade = lanes(length(n + uSun*hit)) * step(.0,hit);
    #ifdef GALACTIC_GIANT
      shade*=uBands.w;
    #endif
    float light = max(.0, dot(n,uSun));
    vec3 color = surface * (vec3(.038,.045,.08) + pow(light,.65)*(1.-.86*shade));
    #ifdef GALACTIC_GIANT
      float limb=pow(1.-clamp(dot(n,view),0.,1.),3.5);
      color+=sqrt(uPigment)*limb*(.14+.78*light) + .035*surface;
      color=mix(uPigment*(.14+.86*light),color,uDetail.y)*uSunlight;
    #else
    color += vec3(.81,.43,.20) * pow(1.-clamp(dot(n,view),0.,1.),4.)*(.09+light);
    color = mix(vec3(.86,.46,.23)*(.12+.88*light),color,uDetail.y);
    #endif
    gl_FragColor = vec4(color*uTransmission*uDetail.x,1.);
    #include <colorspace_fragment>
  }
`;

const rings = ringProfile + /* glsl */ `
  void main() {
    vec3 p = (vRay + uEye) / uRadius;
    float r = length(p);
    float density = lanes(r);
    float shadow = length(p - uSun*min(dot(p,uSun),0.));
    float lit = smoothstep(.97,1.04,shadow);
    vec3 color = mix(vec3(.27,.17,.16), vec3(.98,.81,.58), density);
    #ifdef GALACTIC_GIANT
      color=mix(.23*sqrt(uPigment),mix(vec3(1.),uPigment,.21),density)*uSunlight;
    #endif
    color *= mix(vec3(.047,.055,.09), vec3(.94,.94,1.),lit);
    gl_FragColor = vec4(color*uTransmission,density*uDetail.x);
    #include <colorspace_fragment>
  }
`;

// The giant's quoted radius is the pressure boundary, not the cloud top.
// Clip the integration to the visible chord, including the case where the
// observer is already in the banks. There is no walkable surface here.
const storm = /* glsl */ `
  uniform float uCloudHeight, uNear;
  uniform int uLayers;
  void main() {
    vec3 ray = normalize(vRay);
    float b = dot(uEye,ray);
    float h = length(uEye)-uRadius;
    float outer = uRadius+uCloudHeight;
    float miss = dot(uEye,uEye)-b*b;
    float span = sqrt(max(0.,outer*outer-miss));
    float front = max(0.,-b-span);
    float bottom = uRadius*uRadius-miss;
    bool hitsCore = bottom>0. && b<0.;
    float end = hitsCore ? -b-sqrt(bottom) : -b+span;
    float ds = clamp(end-front,0.,2.4)/float(uLayers);
    float pressure = 1.-smoothstep(.0,uCloudHeight,h);
    vec3 color = vec3(0.);
    float trans = 1.;
    float phase = fract(.43*uTime);
    float flash = exp(-46.*abs(phase-.16))+.54*exp(-57.*abs(phase-.206));
    for (int i=0; i<uLayers; ++i) {
      vec3 p = uEye+ray*(front+(float(i)+.5)*ds);
      float depth = 1.-smoothstep(.0,uCloudHeight,length(p)-uRadius);
      vec3 n = normalize(p);
      float angle = .007*uTime;
      vec3 flow = p*cos(angle)+cross(uAxis,p)*sin(angle)+uAxis*dot(uAxis,p)*(1.-cos(angle));
      float roll = filaments(flow*6.+filaments(p*2.)*3.);
      float lace = filaments(flow*27.+roll*3.);
      float fine = filaments(flow*144.+vec3(0.,lace,roll)*4.);
      float billow = mix(.5*roll+.5*lace,.35*lace+.65*fine,pressure*pressure);
      float density = smoothstep(.29,.68,billow);
      float tau = depth*(.13+density)*(ds*9.+pressure*pressure*3./float(uLayers));
      float opacity = 1.-exp(-tau);
      vec3 light = mix(vec3(.06,.014,.044),vec3(1.,.76,.47),smoothstep(.30,.66,billow));
      #ifdef GALACTIC_GIANT
        light=mix(.12*uPigment,sqrt(uPigment),smoothstep(.30,.66,billow))*uSunlight;
      #endif
      float daylight = smoothstep(-.22,.48,dot(n,uSun));
      color += trans*opacity*light*(.22+.78*daylight)*(1.-.65*pressure);
      // Diffuse lightning confined to a moving bank, with a dimmer
      // return stroke. Neither the clear sky nor the hull flashes.
      float cell = smoothstep(.54,.72,roll)*smoothstep(.42,.7,lace);
      color += trans*opacity*cell*flash*vec3(.42,.56,1.1);
      trans *= 1.-opacity;
    }
    float local = 1.-smoothstep(uCloudHeight+.16,2.,h);
    // At the last fraction of a unit the pressure boundary may be in
    // front of the near clip plane. Seal only rays that reach the core.
    if (hitsCore) {
      float viewDepth = -end*(mat3(viewMatrix)*ray).z;
      trans *= smoothstep(uNear,4.*uNear,viewDepth);
      // The sampled chord collapses at the pressure surface. Approximate
      // diffuse light from neighbouring turbulent cells over the last
      // mean free path, even where that chord is shorter than a pixel.
      float deep = 1.-smoothstep(.006,.19,end);
      if (deep>0.) {
        vec3 q = uEye+ray*.12+cross(uAxis,uEye)*(.006*uTime);
        float bank = filaments(q*16.);
        float tendril = filaments(q*53.+bank*2.8);
        float jet = smoothstep(.28,.72,.56*bank+.44*tendril);
        color *= mix(1.,.39+1.13*jet,deep);
        color += deep*flash*vec3(.15,.26,.54)*smoothstep(.52,.91,jet);
      }
    }
    gl_FragColor = vec4(color/max(.00001,1.-trans),(1.-trans)*local);
    #include <colorspace_fragment>
  }
`;

function weather(body,star,uniforms,belt) {
  const seed=body.seed>>>0;
  const port=flightSystems.find(s=>s.id===body.system);
  const axis=uniforms.uAxis.value, sun=uniforms.uSun.value;
  // Place the storm between the sunlit meridian and the approach vector.
  // Clamp its latitude away from the poles so the local east is defined.
  const spot=new V().fromArray(port?.position??body.position)
    .sub(new V().fromArray(body.position)).normalize().add(sun).normalize();
  const latitude=THREE.MathUtils.clamp(.76*spot.dot(axis)+.07*((seed>>>24)/128-1),-.63,.63);
  spot.projectOnPlane(axis);
  if (spot.lengthSq()<1e-8) spot.crossVectors(axis,Math.abs(axis.y)<.9?Y:new V(1,0,0));
  spot.setLength(Math.sqrt(1-latitude*latitude)).addScaledVector(axis,latitude);
  uniforms.uCyclone={value:spot};
  uniforms.uPigment={value:new THREE.Color(body.color)};
  uniforms.uSunlight={value:new THREE.Color(star?.color??0xffffff).lerp(new THREE.Color(1,1,1),.74)};
  uniforms.uBands={value:new THREE.Vector4(.72+.68*(seed&255)/255,
    ((seed>>>8)&255)*Math.PI/128,((seed>>>16)&255)*Math.PI/128,belt?1:0)};
  uniforms.uTime=uniforms.uWeatherTime;
}

function planet(root,body,uniforms,shared,star) {
  const belt=body.rings??(body.ring?[1.27,2.36]:null);
  const defines=body.generated?{GALACTIC_GIANT:1}:{};
  if (body.generated) weather(body,star,uniforms,belt);
  uniforms.uRings = {value:new THREE.Vector2(...(belt??[1,2]))};
  const globe = surface(root,shared.sphere,uniforms,giant,{defines});
  globe.scale.setScalar(body.radius);
  if (belt) {
    const ring = surface(root,shared.ring(...belt),uniforms,rings,{
      defines,transparent:true, side:THREE.DoubleSide, forceSinglePass:true, depthWrite:false,
    });
    ring.scale.copy(globe.scale);
    ring.quaternion.setFromUnitVectors(new V(0,0,1),uniforms.uAxis.value);
  }
  uniforms.uCloudHeight = {value:mediumConfig.giantCloudTop};
  uniforms.uNear = {value:0};
  // Active only within the innermost ring gap. The visible chord lies
  // completely in front of the pressure boundary at these distances.
  const deck = surface(root,shared.sphere,uniforms,storm,{
    defines:{...defines,GIANT_CLOUDS:1},
    transparent:true,depthWrite:false,depthTest:false,side:THREE.BackSide,
  });
  deck.onBeforeRender = (renderer,scene,camera) => { uniforms.uNear.value = camera.near; };
  deck.scale.setScalar(body.radius+mediumConfig.giantCloudTop+.02);
  deck.renderOrder = 1;
  // Compile on approach, before crossing the cloud deck.
  return () => { deck.visible = uniforms.uEye.value.length() < body.radius + 80.; };
}

const starlight = /* glsl */ `
  uniform vec3 uColor;
  void main() {
    vec3 n = normalize(local);
    float view = clamp(dot(n,normalize(-vRay)),0.,1.);
    float f = filaments(n*13.+.14*uTime);
    float granules = filaments(56.*n - .24*uTime);
    float flux = .85*f + .15*granules;
    vec3 color = mix(uColor*uColor, vec3(1.), .065 + .42*flux*flux);
    color *= (.62 + .38*sqrt(view)) * (.45+1.27*flux);
    color = mix(uColor*(.74+.2*view),color,uDetail.y);
    gl_FragColor = vec4(color*uTransmission*uDetail.x,1.);
    #include <colorspace_fragment>
  }
`;
const corona = /* glsl */ `
  uniform vec3 uColor, uPole;
  void main() {
    vec3 delta = uEye / uRadius;
    vec3 ray = normalize(vRay);
    float along = min(dot(delta,ray),0.);
    vec3 tangent = delta - ray*along;
    float height = max(length(tangent)-1.,0.);
    float intensity = (.52 * exp(-height*5.) + .29 * exp(-height*.89))
                    * (1.-smoothstep(3.,5.,height)) * smoothstep(.0,1.,-along);
    float pulse = pow(abs(dot(normalize(delta),uPole)),32.);
    gl_FragColor = vec4(sqrt(uColor)*uTransmission,intensity * (1.+2.5*pulse)*uDetail.x);
  }
`;

const beam = /* glsl */ `
  void main() {
    float h = coord.y;
    vec3 n = normalize(local - vec3(0.,local.y,0.));
    // Thin rays carried by the rotating magnetic axis.
    float streams = .66 + .22*sin(5.*n.x + n.z*4.);
    float edge = abs(dot(normalize(normalWorld),normalize(-vRay)));
    float ripple = .82 + .18*sin(29.*h - 7.*uTime);
    float energy = (1.-smoothstep(.05,1.,h)) * streams * ripple;
    gl_FragColor = vec4(vec3(.39,.82,1.)*uTransmission,energy*.90*edge*edge*uDetail.x);
  }
`;
const bridge = /* glsl */ `
  void main() {
    float t = coord.x;
    float gas = filaments(vec3(t*27.-1.6*uTime,local.xy*.6));
    vec3 color = mix(vec3(1.,.47,.16),vec3(.42,.74,1.),t);
    float thickness = abs(dot(normalize(normalWorld),normalize(-vRay)));
    gl_FragColor = vec4(color*uTransmission,uDetail.x*(.17 + 1.33*gas*gas) * pow(thickness,3.) * (.8+.2*cos(t*31.-5.*uTime)));
  }
`;

function star(root, body, uniforms, sphere, companion) {
  uniforms.uColor = {value:new THREE.Color(body.color)};
  uniforms.uPole = {value:new V()};
  const star = surface(root,sphere,uniforms,starlight);
  star.scale.setScalar(body.radius);
  const glow = surface(root,sphere,uniforms,corona,{...additive,side:THREE.BackSide});
  glow.scale.setScalar(body.radius*6);
  if (body.kind === 'pulsar') {
    const magnetic = new THREE.Group();
    root.add(magnetic);
    const length = body.beamLength;
    const geometry = new THREE.CylinderGeometry(.112*length,.08,length,32,1,true);
    for (const sign of [-1,1]) {
      const jet = surface(magnetic,geometry,uniforms,beam,{
        ...additive,side:THREE.DoubleSide,forceSinglePass:true,
      });
      jet.position.y = sign*length/2;
      if (sign<0) jet.rotation.x = Math.PI;
    }
    const align = new THREE.Quaternion().setFromUnitVectors(Y,uniforms.uAxis.value);
    const tilt = new THREE.Quaternion().setFromAxisAngle(new V(0,0,1),body.obliquity);
    return seconds => {
      magnetic.quaternion.setFromAxisAngle(Y,seconds*(2*Math.PI/body.period))
        .premultiply(align).multiply(tilt);
      uniforms.uPole.value.copy(Y).applyQuaternion(magnetic.quaternion);
    };
  }
  if (companion) {
    // Stellar centres remain fixed, just as in the flight solver. Only gas flows.
    const span = new V().fromArray(companion.position).sub(root.position);
    const bend = new V().crossVectors(Y,span).normalize().addScaledVector(Y,1.3).multiplyScalar(.21*span.length());
    const curve = new THREE.CubicBezierCurve3(new V(),span.clone().multiplyScalar(.44).addScaledVector(bend,-.16),
      span.clone().add(bend),span);
    surface(root,new THREE.TubeGeometry(curve,64,1.16,24,false),uniforms,bridge,{
      ...additive,side:THREE.DoubleSide,forceSinglePass:true,
    });
  }
}

// Intersect the sight line with the cloud, including from inside it. Sample the
// continuous density field in world space so the dust separates under parallax.
const cloud = /* glsl */ `
  uniform int uSamples;
  void main() {
    vec3 start = uEye / uRadius;
    vec3 ray = normalize(vRay);
    float b = dot(ray,start);
    float halfChord = sqrt(max(.0,b*b-dot(start,start)+1.));
    float nearT = max(0.,-b-halfChord);
    float ds = max(.0,-b + halfChord - nearT)/float(uSamples);
    vec3 p = start + ray*(nearT+.5*ds);
    vec3 color = vec3(.0);
    float trans = 1.;
    for (int i=0;i<uSamples;i++) {
      vec3 q = p*vec3(3.7,5.1,3.7);
      float broad = noiseAt(q+31.);
      float lace = filaments(q*1.8 + broad*1.55);
      float density = smoothstep(.41,.79,.58*broad+.42*lace);
      float height = p.y + .36*p.x + .29*sin(5.*p.z);
      density *= (1.-smoothstep(.29,1.,dot(p,p))) * exp(-6.*height*height);
      vec3 emission = mix(vec3(.22,.32,.85),vec3(1.,.27,.48),smoothstep(.29,.71,lace));
      float absorption = smoothstep(.58,.85,noiseAt(q*1.3 + 2.));
      float alpha = 1.-exp(-density*ds*2.5);
      color += trans * alpha * emission * (1.-absorption);
      trans *= 1.-alpha;
      p += ds*ray;
    }
    gl_FragColor = vec4(color,1.-trans);
  }
`;

export function addPhenomenon(scene, body, byId, shared, root = new THREE.Group()) {
  root.position.fromArray(body.position);
  root.name = body.id;
  scene.add(root);
  const uniforms = {
    ...shared.uniforms,
    uEye:shared.eye(root.position),
    uRadius:{value:body.visualRadius ?? body.radius},
    uAxis:{value:body.axis ? new V().fromArray(body.axis).normalize() : Y},
  };
  if (body.radius>0) uniforms.uDetail = shared.detail.get(body);
  if (body.lightFrom && byId.has(body.lightFrom)) {
    const source = byId.get(body.lightFrom);
    uniforms.uSun = {value:new V().fromArray(source.position).sub(root.position).normalize()};
  }
  switch (body.kind) {
    case 'giant':
      return planet(root,body,uniforms,shared,byId.get(body.lightFrom));
    case 'star':
    case 'pulsar':
      return star(root, body, uniforms, shared.sphere, byId.get(body.companion));
    case 'nebula': {
      const gas = surface(root,shared.sphere,uniforms,cloud,{
        transparent:true, depthWrite:false, side:THREE.BackSide, premultipliedAlpha:true,
      });
      gas.scale.setScalar(body.visualRadius);
      break;
    }
    default: throw new RangeError('Unknown celestial type ' + body.kind);
  }
}
