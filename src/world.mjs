import * as THREE from 'three';
import {sceneryQuality,systems} from './catalog.mjs';
import {createStarLanes} from './starlanes.mjs';
import {addPhenomenon} from './phenomena.mjs';
import {addSurface} from './surface.mjs';
import {hasRift} from './rift-hull.mjs';
import {addRift} from './rift-art.mjs';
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

// A warm molecular cloud surrounds Gloam's three planets. Intersect two
// concentric layers in the star system's frame so flight through the system
// separates the dark rifts from the more distant lit edges. The outer edge
// fades before the camera crosses it, and all planets occlude the cloud.
function gloamDust(scene,field){
  const center=new V().fromArray(systems.find(s=>s.id==='gloam').position);
  const uOpacity={value:0},uObserver={value:new V()};
  const material=new THREE.ShaderMaterial({
    uniforms:{uField:{value:field},uOpacity,uObserver},
    side:THREE.BackSide,transparent:true,premultipliedAlpha:true,depthWrite:false,
    vertexShader:/* glsl */`
      uniform vec3 uObserver;
      varying vec3 vRay;
      void main(){
        vRay=position-uObserver;
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*vRay*950.,1.);
      }
    `,
    fragmentShader:/* glsl */`
      uniform highp sampler3D uField;
      uniform vec3 uObserver;
      uniform float uOpacity;
      varying vec3 vRay;
      float dust(vec3 p){return textureLod(uField,p/64.,0.).r;}
      void main(){
        vec3 ray=normalize(vRay);
        vec3 closest=uObserver-ray*dot(uObserver,ray);
        float offset=dot(closest,closest);
        vec3 farLayer=closest+ray*sqrt(max(0.,1.-offset));
        vec3 nearLayer=closest+ray*sqrt(max(0.,.81-offset));
        vec3 q=vec3(5.,9.,5.)*farLayer;
        float plume=dust(q);
        float grain=dust(2.7*q+1.73*plume);
        float wisps=dust(7.2*q+1.47*grain);
        float eddy=(plume-.5)*.36+(grain-.5)*.21+(wisps-.5)*.085;
        float y=farLayer.y+.24*farLayer.x-.17*farLayer.z+eddy;
        float limb=exp(-48.*abs(y-.109));
        float gas=exp(-10.*y*y)*(.23+.77*plume);
        float veil=nearLayer.y+.24*nearLayer.x-.17*nearLayer.z+.106+
          .40*(dust(nearLayer*8.+2.*wisps)-.5);
        float rift=exp(-17.*abs(veil))*(.32+.68*grain);
        vec3 light=mix(vec3(.29,.093,.325),vec3(.87,.277,.121),smoothstep(-.34,.28,y));
        light*=gas*(.21+.32*wisps)+.24*limb;
        light+=vec3(.19,.076,.033)*limb*grain;
        gl_FragColor=vec4(light*(1.-.85*rift),.25*gas+.64*rift)*uOpacity;
      }
    `
  });
  const cloud=new THREE.Mesh(new THREE.SphereGeometry(1,32,20),material);
  cloud.name='gloam-dust';
  cloud.position.copy(center);cloud.scale.setScalar(950);
  cloud.visible=false;cloud.renderOrder=-2;
  scene.add(cloud);
  return camera=>{
    uObserver.value.subVectors(camera.position,center);
    uOpacity.value=1-THREE.MathUtils.smoothstep(uObserver.value.length(),320,825);
    cloud.visible=uOpacity.value>0;
    uObserver.value.multiplyScalar(1/950);
  };
}

export function createWorld(bodies) {
  const scene = new THREE.Scene();
  const uTime = {value:0}, uWeatherTime = {value:0}, uLayers = {value:6}, uSamples = {value:24};
  const field = noiseVolume();
  const eyes = [];
  const byId = new Map(bodies.map(b => [b.id,b]));
  const rift=hasRift(bodies)?addRift(scene,field,generator(287)):null;
  const dustBank=byId.has('gloam')?gloamDust(scene,field):null;
  const spray = createSpray(byId,generator(452),uTime);
  const transmission = new V(1,1,1);
  const distant = createDistantLights(bodies,transmission);
  const rings=new Map();
  const shared = {
    sphere:new THREE.SphereGeometry(1,112,64), detail:distant.detail,
    ring(inner,outer) {
      const key=inner+':'+outer;
      if (!rings.has(key)) rings.set(key,new THREE.RingGeometry(inner,outer,192));
      return rings.get(key);
    },
    uniforms:{uTime,uWeatherTime,uLayers,uSamples,uSun:{value:SUN},uField:{value:field},
      uTransmission:{value:transmission},uContact:spray.points.material.uniforms.uContact},
    eye(center) {
      const offset = new V();
      eyes.push({center,offset});
      return {value:offset};
    },
  };
  const animate = [], belts = [], terrain = [], outer = [];
  for (const body of bodies) {
    if (body.generated) {
      // Until optically resolved, these worlds cost one vertex each in the
      // existing distant-light batch. Keep the flight catalogue untouched.
      outer.push({level:distant.detail.get(body)});
    } else if (body.kind === 'ocean' || body.kind === 'rogue' || body.kind === 'rock') {
      const relief=addSurface(scene,body,shared,byId.get(body.system),byId.get(body.parent));
      if(relief)terrain.push(relief);
    }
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
  const lanes = createStarLanes(scene,bodies,field,generator(773));
  const sun = new THREE.DirectionalLight(0xffe3c1, 3.5);
  sun.position.copy(SUN);
  const sky = new THREE.HemisphereLight(0xb7d6ff, 0x485da8, 1.04);
  scene.add(spray.points,distant.lights,sun,sky);

  // Both meshes are persistent. Switch near 14 CSS px diameter, where the
  // projected sagitta of the coarse globe is less than 0.03 CSS px.
  const small = new THREE.SphereGeometry(1,40,24);
  const spheres = [], roots = [], size = new THREE.Vector2();
  scene.traverse(o => {
    if (o.geometry===shared.sphere) spheres.push(o);
    const level = o.material?.uniforms?.uDetail ?? distant.detail.get(byId.get(o.name));
    if (o.parent===scene && level && !o.material?.defines?.RELIEF) roots.push({object:o,level});
  });
  scene.onBeforeRender = (renderer,scene,camera) => {
    const ratio = renderer.getPixelRatio?.() ?? 1;
    const focal = .5*camera.projectionMatrix.elements[5]*renderer.getDrawingBufferSize(size).y/ratio;
    distant.update(camera,focal,ratio);
    lanes.resize(size.y);
    for (const {object,level} of roots) object.visible = level.resolved;
    for (const mesh of spheres) {
      const uniforms = mesh.material.uniforms;
      const detailed = uniforms.uDetail?.detailed ?? focal*mesh.scale.x>=32*uniforms.uEye.value.length();
      mesh.geometry = detailed ? shared.sphere : small;
    }
    for (const entry of outer) {
      const {level}=entry;
      if (!level.resolved) {
        if (entry.root) entry.root.visible=false;
        continue;
      }
      if (!entry.root) {
        const root=entry.root=new THREE.Group();
        const eye=entry.eye={value:new V()};
        entry.step=addPhenomenon(scene,level.body,byId,{...shared,eye:()=>eye},root);
        // Three updates world matrices before this hook. The new body must
        // appear at its absolute coordinates on its very first frame.
        root.updateMatrixWorld(true);
        root.traverse(o=>{o.matrixAutoUpdate=false;});
      }
      entry.root.visible=true;
      entry.eye.value.copy(level.eye).negate();
      entry.step?.();
      for (const mesh of entry.root.children) {
        if (mesh.geometry===shared.sphere || mesh.geometry===small)
          mesh.geometry=level.detailed?shared.sphere:small;
      }
    }
    for (const belt of belts) belt.visible = camera.position.distanceToSquared(belt.position)<465**2;
  };

  function update(seconds,state,quality='high',motion=true,camera) {
    const settings = sceneryQuality[quality];
    uTime.value = seconds;
    if(motion)uWeatherTime.value=seconds;
    uLayers.value = settings.cloudLayers;
    uSamples.value = settings.nebulaSamples;
    spray.update(state,quality);
    const dust = state?.environment?.dust ?? 0;
    transmission.set(1-.62*dust,1-.78*dust,1-.85*dust);
    if (camera) {
      dustBank?.(camera);
      rift?.(camera,quality);
      // Subtract in CPU double precision before uploading the offset.
      for (const {center,offset} of eyes) offset.subVectors(camera.position,center);
      for (const tiles of terrain) tiles.update(camera,quality);
    }
    for (const step of animate) step(seconds);
    lanes.update(state,settings,motion,camera);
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
