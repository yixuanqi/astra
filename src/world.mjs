import * as THREE from 'three';
import {sceneryQuality} from './catalog.mjs';
import {addPhenomenon} from './phenomena.mjs';

const V = THREE.Vector3;
const SUN = new V(.86, .51, -.34).normalize();
const TAU = 2 * Math.PI;

// Repeatable strata, weather and debris across reloads and capture runs.
function generator(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// A small, tileable 3D field avoids UV seams and repeated hashes per pixel.
function noiseVolume() {
  const random = generator(641);
  const data = new Uint8Array(64 ** 3);
  for (let i = 0; i < data.length; i++) data[i] = random() * 256;
  const tex = new THREE.Data3DTexture(data, 64, 64, 64);
  tex.format = THREE.RedFormat;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const planetVertex = /* glsl */ `
  varying vec3 vNormalWorld, vPositionWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.);
    vNormalWorld = mat3(modelMatrix) * normal;
    vPositionWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const oceanFragment = /* glsl */ `
  uniform sampler3D uField;
  uniform vec3 uSun;
  uniform float uTime;
  uniform int uLayers;
  varying vec3 vNormalWorld, vPositionWorld;

  float noiseAt(vec3 p) {
    return texture(uField, p / 64.).r;
  }

  float turbulence(vec3 p) {
    float sum = 0.;
    float gain = .5;
    for (int i = 0; i < uLayers; i++) {
      sum += gain * noiseAt(p);
      p = 2.09 * p.yzx + vec3(18.1, 7.9, 4.3);
      gain *= .51;
    }
    return sum / (1.-gain*2.);
  }

  vec3 rotateAround(vec3 p, vec3 axis, float a) {
    return p * cos(a) + cross(axis,p) * sin(a) + axis * dot(axis,p) * (1. - cos(a));
  }

  void main() {
    vec3 n = normalize(vNormalWorld);
    vec3 viewDir = normalize(cameraPosition - vPositionWorld);
    float incidence = dot(n, uSun);
    float day = smoothstep(-.10, .29, incidence);
    float light = pow(max(.0, incidence), .65);
    float limb = 1. - clamp(dot(n, viewDir), .0, 1.);

    // Ocean shelves rotate under a faster, differentially advected cloud deck.
    vec3 axis = normalize(vec3(.19, 1., -.21));
    vec3 p = rotateAround(n, axis, -.009 * uTime);
    float relief = turbulence(p * 3.7 + vec3(12.1, 3.3, 31.));
    float shelf = smoothstep(.46, .76, relief);
    vec3 ocean = mix(vec3(.002, .043, .25), vec3(.008, .51, .58), shelf * shelf);
    float shine = max(dot(reflect(-uSun, n), viewDir), .0);
    ocean += vec3(.62,.86,.91) * (.26 * pow(shine, 14.) + .76 * pow(shine, 185.));

    vec3 q = rotateAround(p, axis, -.002 * uTime - .55 * dot(p, axis));
    vec3 storm = normalize(vec3(.61,.34,.72));
    float radius = length(q - storm);
    q = rotateAround(q, storm, 3.8 * exp(-radius * 6.));
    vec3 flow = vec3(noiseAt(q * 4.), noiseAt(q * 4. + 11.), noiseAt(q * 4. + 26.));
    float vapor = turbulence(q * vec3(9., 16., 9.) + 2.4 * flow);
    float cloud = smoothstep(.47, .71, vapor + .045 * sin(q.y * 22.))
                * smoothstep(.013, .045, radius);
    float cirrus = smoothstep(.51, .72, turbulence(q * 37. + flow * 5.));
    // Parallax between the lower deck and its shadow is largest at sunset.
    float shadow = noiseAt(q*vec3(9.,16.,9.) + 2.4*flow + .14*uSun / max(.27,incidence));
    ocean *= 1. - .37*smoothstep(.47,.73,shadow)*day;
    cloud = clamp(cloud + .21 * cirrus, 0., 1.);

    vec3 color = mix(ocean, vec3(.78, .88, .96), cloud);
    color *= vec3(.002, .005, .019) + day * vec3(.055, .13, .21) + light * vec3(1., .97, .88);
    color += vec3(.001, .004, .014);
    float twilight = exp(-124.*incidence*incidence);
    color += twilight * vec3(.154,.045,.016) * (.17 + .7*cloud + .38*limb);
    // Broad blue scattering and a narrow sunlit horizon.
    color += vec3(.012, .24, .87) * pow(limb, 2.3) * (.09 + day);
    color += vec3(.49, .86, 1.) * pow(limb, 8.) * (.04 + day);
    gl_FragColor = vec4(color / (1. + .32*color), 1.);
    #include <colorspace_fragment>
  }
`;

const haloFragment = /* glsl */ `
  uniform vec3 uSun, uCenter;
  uniform float uRadius;
  varying vec3 vPositionWorld;
  void main() {
    // Distance of closest approach to the planet along this view ray.
    vec3 ray = normalize(vPositionWorld - cameraPosition);
    vec3 d = (cameraPosition - uCenter) / uRadius;
    vec3 tangent = d - dot(d, ray) * ray;
    float h = max(0., length(tangent) - 1.);
    float day = smoothstep(-.28, .45, dot(normalize(tangent), uSun));
    float alpha = (.81 * exp(-68. * h) + .19 * exp(-17. * h))
                * (1. - smoothstep(.09, .16, h)) * (.09 + .91 * day);
    vec3 sky = mix(vec3(.016,.18,1.), vec3(.27,.94,1.), exp(-66. * h));
    sky = mix(sky, vec3(.94,.32,.094), exp(-90.*pow(abs(dot(normalize(tangent),uSun)),2.)));
    gl_FragColor = vec4(sky, alpha);
    #include <colorspace_fragment>
  }
`;

function grains(points) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const material = new THREE.ShaderMaterial({

    vertexShader: /* glsl */ `

      varying float vAlpha;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
        vec4 eye = viewMatrix * vec4(p, 1.);
        float d = length(eye.xyz);
        float brightness = fract(dot(position, vec3(27.7, 18.4, 9.1)));
        float fade = 1. - smoothstep(48., 110., d);
        vAlpha = (.11 + .44 * brightness) * fade * smoothstep(.2, 1., d);
        gl_PointSize = clamp((7. + brightness * 12.) / max(.25, -eye.z), 1., 4.);
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float disk = 1. - smoothstep(.1, .5, length(gl_PointCoord - .5));
        gl_FragColor = vec4(.65, .85, 1., disk * vAlpha);
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(geometry, material);
}

// Draw one camera-facing quad per world-anchored mote. Project its previous
// position during a short exposure, retaining the direction of any sideslip.
function parallax() {
  const random = generator(773);
  const geometry = new THREE.InstancedBufferGeometry();
  const seeds = Float32Array.from({length:sceneryQuality.high.streaks*3}, () => random()*30.);
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds,3));
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([
    0,-1,0, 1,-1,0, 1,1,0, 0,1,0,
  ],3));
  geometry.setIndex([0,1,2,0,2,3]);
  geometry.instanceCount = sceneryQuality.high.streaks;
  const material = new THREE.ShaderMaterial({
    uniforms:{uVelocity:{value:new V()}},
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform vec3 uVelocity;
      varying float alpha;
      varying vec2 shape;
      void main() {
        vec3 worldOffset = mod(seed - cameraPosition + 15.,30.) - 15.;
        vec3 eye = mat3(viewMatrix)*worldOffset;
        vec3 vel = mat3(viewMatrix)*uVelocity;
        float d = length(eye);
        float speed = smoothstep(3.,30.,length(vel));
        float b = fract(seed.x*31.76);
        alpha = (.16 + .31*b + .22*speed) * (1.-smoothstep(9.,14.8,d)) * smoothstep(.45,2.,-eye.z);
        vec2 motion = vel.xy - eye.xy*vel.z/min(-.5,eye.z);
        vec2 axis = length(motion) > .0001 ? normalize(motion) : vec2(1.,0.);
        vec2 perp = vec2(-axis.y,axis.x);
        float width = .004+.0023*d;
        vec2 proj = axis * (width*(2.*position.x-1.) + position.x*.033*length(motion)*speed);
        eye.xy += proj + position.y * perp * width;
        shape = position.xy;
        gl_Position = projectionMatrix*vec4(eye,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float alpha;
      varying vec2 shape;
      void main() {
        float glow = (1.-abs(shape.y)) * smoothstep(0.,.19,shape.x) * (1.-smoothstep(.26,1.,shape.x));
        gl_FragColor = vec4(.64,.84,1.,glow*alpha);
      }
    `,
  });
  const motes = new THREE.Mesh(geometry,material);
  motes.frustumCulled = false;
  motes.name = 'parallax';
  return motes;
}

function rockShape(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = 1 + .19 * Math.sin(4*x + 5*z + seed) * Math.cos(3*y + 2*z)
                + .09 * Math.cos(7*y + 6*x - seed);
    p.setXYZ(i, x*r, y*r, z*r);
  }
  g.computeVertexNormals();
  return g;
}

function debris(center, marker) {
  const random = generator(5761);
  const belt = new THREE.Group();
  belt.position.copy(center);
  const radial = marker.clone().sub(center);
  const radius = radial.length();
  radial.normalize();
  // Use the survey location itself as the first radial axis of the orbit.
  const tangent = new V().crossVectors(new V(.15, 1, .35), radial).normalize();
  const normal = new V().crossVectors(radial, tangent);
  const point = new V();
  function sample(a) {
    const lane = random() < .72 ? 0 : (random() < .6 ? -3.4 : 2.5);
    const r = radius + lane + (random() + random() - 1) * 2.1;
    const spread = (random() + random() - 1) * (lane === 0 ? 1.4 : .64);
    return point.copy(radial).multiplyScalar(r * Math.cos(a))
      .addScaledVector(tangent, r * Math.sin(a)).addScaledVector(normal, spread);
  }

  const stone = new THREE.MeshLambertMaterial({ flatShading: true });
  // Small fragments are visual tracers. Shrink them smoothly before the camera
  // enters one, instead of clipping the eye through an opaque triangle.
  stone.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      vec3 center = (modelMatrix*instanceMatrix[3]).xyz;
      float fade = smoothstep(.38,1.68,distance(cameraPosition,center));
      vec3 transformed = position * fade;
    `);
  };
  const palette = [0x92867e, 0x756d73, 0xafb9c7, 0x7c828e, 0xbba994];
  const obj = new THREE.Object3D();
  const color = new THREE.Color();
  for (let k = 0; k < 3; ++k) {
    const rocks = new THREE.InstancedMesh(rockShape(k * 2), stone, 360);
    for (let i = 0; i < rocks.count; i++) {
      const a = (random() - .5) * TAU;
      obj.position.copy(sample(a));
      // Open up the near side at the survey point, behind the chase camera HUD.
      const gap = THREE.MathUtils.smoothstep(Math.abs(a), .07, .23);
      const size = .032 + .12 * random() ** 2 + .46 * random() ** 11;
      obj.scale.set(1, .59 + .43 * random(), .7 + .7 * random()).multiplyScalar(size * (.1 + .9 * gap));
      obj.rotation.set(TAU * random(), TAU * random(), TAU * random());
      obj.updateMatrix();
      rocks.setMatrixAt(i, obj.matrix);
      color.setHex(palette[Math.floor(random() * palette.length)]).multiplyScalar(.46 + .63 * random());
      rocks.setColorAt(i, color);
    }
    belt.add(rocks);
  }

  const ice = [];
  for (let i = 0; i < 4600; ++i) ice.push(...sample(random() * TAU).toArray());
  belt.add(grains(ice));
  return {belt,normal};
}

function ocean(scene, body, shared) {
  const center = new V().fromArray(body.position);
  const radius = body.visualRadius ?? body.radius;
  const planet = new THREE.Mesh(shared.sphere, new THREE.ShaderMaterial({
    vertexShader: planetVertex, fragmentShader: oceanFragment,
    uniforms: shared.uniforms,
  }));
  planet.name = body.id;
  planet.scale.setScalar(radius);
  planet.position.copy(center);
  const halo = new THREE.Mesh(shared.sphere, new THREE.ShaderMaterial({
    vertexShader: planetVertex, fragmentShader: haloFragment,
    uniforms: { uSun:shared.uniforms.uSun, uCenter: { value: center }, uRadius: { value: radius } },
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  halo.position.copy(center);
  halo.scale.setScalar(radius*1.16);
  scene.add(planet,halo);
}

export function createWorld(bodies) {
  const scene = new THREE.Scene();
  const uTime = {value:0}, uLayers = {value:6}, uSamples = {value:24};
  const field = noiseVolume();
  const shared = {
    sphere:new THREE.SphereGeometry(1,112,64),
    uniforms:{uTime,uLayers,uSamples,uSun:{value:SUN},uField:{value:field}},
  };
  const byId = new Map(bodies.map(b => [b.id,b]));
  const animate = [];
  for (const body of bodies) {
    if (body.kind === 'ocean') ocean(scene,body,shared);
    else if (body.kind === 'belt') {
      const parent = byId.get(body.parent);
      const {belt,normal} = debris(new V().fromArray(parent.position),new V().fromArray(body.position));
      belt.name = body.id;
      scene.add(belt);
      animate.push(t => belt.quaternion.setFromAxisAngle(normal,t*.0018));
    } else if (body.kind !== 'lens') {
      const step = addPhenomenon(scene,body,byId,shared);
      if (step) animate.push(step);
    }
  }
  const motes = parallax();
  const sun = new THREE.DirectionalLight(0xffe3c1, 3.5);
  sun.position.copy(SUN);
  const sky = new THREE.HemisphereLight(0xb7d6ff, 0x485da8, 1.04);
  scene.add(motes,sun,sky);

  function update(seconds,state,quality='high',motion=true) {
    const settings = sceneryQuality[quality];
    uTime.value = seconds;
    uLayers.value = settings.cloudLayers;
    uSamples.value = settings.nebulaSamples;
    for (const step of animate) step(seconds);
    motes.geometry.instanceCount = settings.streaks;
    const velocity = motes.material.uniforms.uVelocity.value;
    if (motion && state?.velocity) velocity.fromArray(state.velocity);
    else velocity.set(0,0,0);
  }

  function dispose() {
    const resources = new Set([field,shared.sphere]);
    scene.traverse(object => {
      if (object.geometry) resources.add(object.geometry);
      if (object.material) resources.add(object.material);
      if (object.isInstancedMesh || object.isLight) resources.add(object);
    });
    for (const resource of resources) resource.dispose();
    scene.clear();
  }
  return {scene,update,dispose};
}
