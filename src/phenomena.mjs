import * as THREE from 'three';

const V = THREE.Vector3;
const Y = new V(0,1,0);
const additive = {
  transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
};
const vertexShader = /* glsl */ `
  varying vec3 local, world, normalWorld;
  varying vec2 coord;
  void main() {
    local = position;
    normalWorld = mat3(modelMatrix)*normal;
    coord = uv;
    vec4 p = modelMatrix * vec4(position,1.);
    world = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;
const header = /* glsl */ `
  varying vec3 local, world, normalWorld;
  varying vec2 coord;
  uniform sampler3D uField;
  uniform float uTime;
  uniform vec3 uCenter, uSun, uAxis;
  uniform float uRadius;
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
    vec3 view = normalize(cameraPosition - world);
    float lat = dot(uAxis,n);
    float a = .27*sin(11.*lat) - .04*uTime;
    vec3 flow = n*cos(a) + cross(uAxis,n)*sin(a) + uAxis*lat*(1.-cos(a));
    float eddies = filaments(11.*flow);
    float latitude = lat + .044 * (eddies-.5);
    float small = 1. - smoothstep(.003,.018,fwidth(lat));
    float band = .56 + .24*sin(latitude*21.) + .14*sin(latitude*43.)
                    + small*(.12*sin(latitude*147.) + .30*(eddies-.5));
    vec3 warm = mix(vec3(.24,.083,.053),vec3(1.,.76,.48),clamp(band,0.,1.));
    vec3 surface = mix(warm, vec3(.23,.14,.28), smoothstep(.56,.96,abs(lat)));
    // Project each cloud top sunwards onto the plane, reusing the visible ring profile.
    float d = dot(uSun,uAxis);
    float hit = -lat / (abs(d)<.001 ? .001 : d);
    float shade = lanes(length(n + uSun*hit)) * step(.0,hit);
    float light = max(.0, dot(n,uSun));
    vec3 color = surface * (vec3(.038,.045,.08) + pow(light,.65)*(1.-.86*shade));
    color += vec3(.81,.43,.20) * pow(1.-clamp(dot(n,view),0.,1.),4.)*(.09+light);
    gl_FragColor = vec4(color,1.);
    #include <colorspace_fragment>
  }
`;

const rings = ringProfile + /* glsl */ `
  void main() {
    vec3 p = (world - uCenter) / uRadius;
    float r = length(p);
    float density = lanes(r);
    float shadow = length(p - uSun*min(dot(p,uSun),0.));
    float lit = smoothstep(.97,1.04,shadow);
    vec3 color = mix(vec3(.27,.17,.16), vec3(.98,.81,.58), density);
    color *= mix(vec3(.047,.055,.09), vec3(.94,.94,1.),lit);
    gl_FragColor = vec4(color,density);
    #include <colorspace_fragment>
  }
`;

const ice = /* glsl */ `
  void main() {
    vec3 n = normalize(local);
    vec3 view = normalize(cameraPosition - world);
    float lat = abs(dot(n,uAxis));
    float f = filaments(n * 14.);
    float cracks = smoothstep(.32,.51,f);
    float limb = pow(1.-clamp(dot(n,view),0.,1.),3.);
    vec3 color = mix(vec3(.018,.032,.08),vec3(.13,.24,.35),cracks);
    color *= .055 + .44*max(0.,dot(uSun,n));
    color += vec3(.04,.17,.31)*limb;
    vec3 q = n + cross(uAxis,n)*.16*sin(uTime*.26);
    float wave = lat + .11*(filaments(q*6.+.08*uTime)-.5);
    float ribbon = wave - .78;
    float threads = filaments(q*vec3(56.,8.,46.)+.2*uTime);
    float glow = exp(-abs(ribbon)*23.) * (.15 + threads*threads*1.5);
    color += glow * mix(vec3(.05,1.,.5), vec3(.25,.21,.85), smoothstep(.0,.048,ribbon));
    gl_FragColor = vec4(color,1.);
    #include <colorspace_fragment>
  }
`;

function planet(root, body, uniforms, sphere) {
  const giantPlanet = body.kind === 'giant';
  const belt = body.rings;
  if (giantPlanet) uniforms.uRings = {value:new THREE.Vector2(...belt)};
  const globe = surface(root,sphere,uniforms,giantPlanet ? giant : ice);
  globe.scale.setScalar(body.radius);
  if (!giantPlanet) return;
  const ring = surface(root,new THREE.RingGeometry(belt[0],belt[1],192),uniforms,rings,{
    transparent:true, side:THREE.DoubleSide, forceSinglePass:true, depthWrite:false,
  });
  ring.scale.copy(globe.scale);
  ring.quaternion.setFromUnitVectors(new V(0,0,1),uniforms.uAxis.value);
}

const starlight = /* glsl */ `
  uniform vec3 uColor;
  void main() {
    vec3 n = normalize(local);
    float view = clamp(dot(n,normalize(cameraPosition - world)),0.,1.);
    float f = filaments(n*13.+.14*uTime);
    float granules = filaments(56.*n - .24*uTime);
    float flux = .85*f + .15*granules;
    vec3 color = mix(uColor*uColor, vec3(1.), .065 + .42*flux*flux);
    color *= (.62 + .38*sqrt(view)) * (.45+1.27*flux);
    gl_FragColor = vec4(color,1.);
    #include <colorspace_fragment>
  }
`;
const corona = /* glsl */ `
  uniform vec3 uColor, uPole;
  void main() {
    vec3 delta = (cameraPosition-uCenter) / uRadius;
    vec3 ray = normalize(world-cameraPosition);
    float along = min(dot(delta,ray),0.);
    vec3 tangent = delta - ray*along;
    float height = max(length(tangent)-1.,0.);
    float intensity = (.52 * exp(-height*5.) + .29 * exp(-height*.89))
                    * (1.-smoothstep(3.,5.,height)) * smoothstep(.0,1.,-along);
    float pulse = pow(abs(dot(normalize(delta),uPole)),32.);
    gl_FragColor = vec4(sqrt(uColor),intensity * (1.+2.5*pulse));
  }
`;

const beam = /* glsl */ `
  void main() {
    float h = coord.y;
    vec3 n = normalize(local - vec3(0.,local.y,0.));
    // Thin rays carried by the rotating magnetic axis.
    float streams = .66 + .22*sin(5.*n.x + n.z*4.);
    float edge = abs(dot(normalize(normalWorld),normalize(cameraPosition-world)));
    float ripple = .82 + .18*sin(29.*h - 7.*uTime);
    float energy = (1.-smoothstep(.05,1.,h)) * streams * ripple;
    gl_FragColor = vec4(.39,.82,1.,energy*.90*edge*edge);
  }
`;
const bridge = /* glsl */ `
  void main() {
    float t = coord.x;
    float gas = filaments(vec3(t*27.-1.6*uTime,local.xy*.6));
    vec3 color = mix(vec3(1.,.47,.16),vec3(.42,.74,1.),t);
    float thickness = abs(dot(normalize(normalWorld),normalize(cameraPosition-world)));
    gl_FragColor = vec4(color,(.17 + 1.33*gas*gas) * pow(thickness,3.) * (.8+.2*cos(t*31.-5.*uTime)));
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
      const jet = surface(magnetic,geometry,uniforms,beam,additive);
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
    surface(root,new THREE.TubeGeometry(curve,64,1.16,24,false),uniforms,bridge,additive);
  }
}

// Intersect the sight line with the cloud, including from inside it. Sample the
// continuous density field in world space so the dust separates under parallax.
const cloud = /* glsl */ `
  uniform int uSamples;
  void main() {
    vec3 start = (cameraPosition - uCenter) / uRadius;
    vec3 ray = normalize(world-cameraPosition);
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

export function addPhenomenon(scene, body, byId, shared) {
  const root = new THREE.Group();
  root.position.fromArray(body.position);
  root.name = body.id;
  scene.add(root);
  const uniforms = {
    ...shared.uniforms,
    uCenter:{value:root.position},
    uRadius:{value:body.visualRadius ?? body.radius},
    uAxis:{value:body.axis ? new V().fromArray(body.axis).normalize() : Y},
  };
  if (body.lightFrom && byId.has(body.lightFrom)) {
    const source = byId.get(body.lightFrom);
    uniforms.uSun = {value:new V().fromArray(source.position).sub(root.position).normalize()};
  }
  switch (body.kind) {
    case 'giant':
    case 'rogue':
      planet(root, body, uniforms, shared.sphere);
      break;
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
