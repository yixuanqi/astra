import * as THREE from 'three';
import {sceneryQuality} from './catalog.mjs';
import {addPhenomenon} from './phenomena.mjs';
import {addSurface} from './surface.mjs';
import {createSpray,createDistantLights} from './encounters.mjs';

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

function grains(points) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const material = new THREE.ShaderMaterial({

    vertexShader: /* glsl */ `

      varying float vAlpha;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        float d = length(eye.xyz);
        float brightness = fract(dot(position, vec3(27.7, 18.4, 9.1)));
        float fade = 1. - smoothstep(72., 159., d);
        // Keep the broken lanes legible at the B1 survey distance while
        // retaining the sparse, sharp grains as they pass the cockpit.
        float glint = brightness*brightness*smoothstep(35.,77.,d);
        vAlpha = (.11 + .44*brightness + .16*glint) * fade * smoothstep(.2,1.,d);
        gl_PointSize = clamp((7. + brightness * 12.) / max(.25, -eye.z), 1.+1.46*glint, 4.);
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
    uniforms:{uVelocity:{value:new V()},uCell:{value:new V()}},
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform vec3 uVelocity, uCell;
      varying float alpha;
      varying vec2 shape;
      void main() {
        vec3 worldOffset = mod(seed - uCell + 15.,30.) - 15.;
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
      vec3 center = (modelViewMatrix*instanceMatrix[3]).xyz;
      float d = length(center);
      float fade = smoothstep(.38,1.68,d)*(1.-smoothstep(190.,430.,d));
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

export function createWorld(bodies) {
  const scene = new THREE.Scene();
  const uTime = {value:0}, uLayers = {value:6}, uSamples = {value:24};
  const field = noiseVolume();
  const eyes = [];
  const byId = new Map(bodies.map(b => [b.id,b]));
  const spray = createSpray(byId,generator(452),uTime);
  const transmission = new V(1,1,1);
  const distant = createDistantLights(bodies,transmission);
  const shared = {
    sphere:new THREE.SphereGeometry(1,112,64), detail:distant.detail,
    uniforms:{uTime,uLayers,uSamples,uSun:{value:SUN},uField:{value:field},
      uTransmission:{value:transmission},uContact:spray.points.material.uniforms.uContact},
    eye(center) {
      const offset = new V();
      eyes.push({center,offset});
      return {value:offset};
    },
  };
  const animate = [], belts = [];
  for (const body of bodies) {
    if (body.kind === 'ocean' || body.kind === 'rogue' || body.kind === 'rock') addSurface(scene,body,shared);
    else if (body.kind === 'belt') {
      const parent = byId.get(body.parent);
      const {belt,normal} = debris(new V().fromArray(parent.position),new V().fromArray(body.position));
      belt.name = body.id;
      belts.push(belt);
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
  scene.add(motes,spray.points,distant.lights,sun,sky);

  // Both meshes are persistent. Switch near 14 CSS px diameter, where the
  // projected sagitta of the coarse globe is less than 0.03 CSS px.
  const small = new THREE.SphereGeometry(1,40,24);
  const spheres = [], roots = [], size = new THREE.Vector2();
  scene.traverse(o => {
    if (o.geometry===shared.sphere) spheres.push(o);
    const level = o.material?.uniforms?.uDetail ?? distant.detail.get(byId.get(o.name));
    if (o.parent===scene && level) roots.push({object:o,level});
  });
  scene.onBeforeRender = (renderer,scene,camera) => {
    const ratio = renderer.getPixelRatio?.() ?? 1;
    const focal = .5*camera.projectionMatrix.elements[5]*renderer.getDrawingBufferSize(size).y/ratio;
    distant.update(camera,focal,ratio);
    for (const {object,level} of roots) object.visible = level.resolved;
    for (const mesh of spheres) {
      const uniforms = mesh.material.uniforms;
      const detailed = uniforms.uDetail?.detailed ?? focal*mesh.scale.x>=32*uniforms.uEye.value.length();
      mesh.geometry = detailed ? shared.sphere : small;
    }
    for (const belt of belts) belt.visible = camera.position.distanceToSquared(belt.position)<465**2;
  };

  function update(seconds,state,quality='high',motion=true,camera) {
    const settings = sceneryQuality[quality];
    uTime.value = seconds;
    uLayers.value = settings.cloudLayers;
    uSamples.value = settings.nebulaSamples;
    spray.update(state,quality);
    const dust = state?.environment?.dust ?? 0;
    transmission.set(1-.62*dust,1-.78*dust,1-.85*dust);
    if (camera) {
      // Subtract in CPU double precision before uploading the offset.
      for (const {center,offset} of eyes) offset.subVectors(camera.position,center);
      const {x,y,z} = camera.position;
      motes.material.uniforms.uCell.value.set(x%30,y%30,z%30);
    }
    for (const step of animate) step(seconds);
    motes.geometry.instanceCount = settings.streaks;
    const velocity = motes.material.uniforms.uVelocity.value;
    if (motion && state?.velocity) velocity.fromArray(state.velocity);
    else velocity.set(0,0,0);
  }

  function dispose() {
    const resources = new Set([field,shared.sphere,small]);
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
