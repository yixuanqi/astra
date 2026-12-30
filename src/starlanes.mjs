import * as T from 'three';
import {sceneryQuality} from './catalog.mjs';

const V = T.Vector3;

// A rotated repeating lattice prevents an obvious loop along the launch axis.
// Each point fades out inside the inscribed sphere before wrapping. Use a
// double-precision camera remainder, never an integrated particle position.
function tracers(scene, random, span, count, middle) {
  const lattice = new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromEuler(
    middle ? new T.Euler(.37,-.58,.21) : new T.Euler(-.48,.62,-.27)));
  const inverse = lattice.clone().transpose();
  const geometry = new T.InstancedBufferGeometry();
  const seeds = Float32Array.from({length:count*4},random);
  geometry.setAttribute('grain',new T.InstancedBufferAttribute(seeds,4));
  geometry.setAttribute('position',new T.Float32BufferAttribute([
    0,-1,0, 1,-1,0, 1,1,0, 0,1,0,
  ],3));
  geometry.setIndex([0,1,2,0,2,3]);
  geometry.instanceCount = count;
  const uniforms = {
    uCell:{value:new V()}, uVelocity:{value:new V()}, uLattice:{value:lattice},
    uTouch:{value:globalThis.matchMedia?.('(pointer:coarse)').matches?1:0},
    uSpan:{value:span}, uMiddle:{value:middle?1:0}, uGain:{value:1}, uPixels:{value:720},
  };
  const material = new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 grain;
      uniform vec3 uCell,uVelocity;
      uniform mat3 uLattice;
      uniform float uSpan,uMiddle,uGain,uPixels,uTouch;
      varying vec4 light;
      varying vec2 shape;
      varying float tail;
      void main() {
        vec3 offset = uLattice*((fract(grain.xyz-uCell+.5)-.5)*uSpan);
        vec3 eye = mat3(viewMatrix)*offset;
        vec3 v = mat3(viewMatrix)*uVelocity;
        float d = length(eye);
        float z = max(.4,-eye.z);
        float visibility = (1.-smoothstep(.34,.495,d/uSpan)) *
          mix(smoothstep(.5,2.,-eye.z),smoothstep(12.,28.,d)*smoothstep(3.,10.,-eye.z),uMiddle);
        if(visibility<=0. || uGain<=0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
        vec2 ndc = vec2(projectionMatrix[0][0],projectionMatrix[1][1])*eye.xy/z;
        float rim = smoothstep(.12,.94,length(ndc));
        float speed = length(v);
        float flow = smoothstep(.3,13.,speed);
        float cruise = smoothstep(12.,32.,speed);
        float glint = grain.w*grain.w;
        float warm = smoothstep(.82,.91,grain.x);
        vec3 tint = mix(vec3(.56,.83,1.), vec3(1.,.82,.56),warm);
        float intensity = (.25+.66*glint) * (.32+.60*flow+.19*cruise);
        light = vec4(tint,visibility*uGain*intensity*(.22+.78*rim)*mix(1.,1.14,uMiddle));
        // Opposite the apparent flow, towards the previous projected position.
        // Use the full velocity even with engines off or the nose turned away.
        vec2 delta = v.xy + eye.xy*v.z/z;
        float transverse = length(delta);
        vec2 axis = transverse>.0001 ? delta/transverse : vec2(1.,0.);
        vec2 perp = vec2(-axis.y,axis.x);
        float pixel = 2.*z/(uPixels*projectionMatrix[1][1]);
        float width = mix(.009+.004*z,.10+.0035*z,uMiddle)*(.75+.61*glint);
        width = max(2.2*pixel,min(width,7.5*pixel));
        float exposure = (.011*flow+.029*cruise)*(.48+.52*rim)*(.63+.55*glint);
        // Keep the centre clear and let nearby grains move faster across the rim.
        float edge = uTouch*rim*flow*(1.-.65*uMiddle);
        light.a *= 1.+.42*edge;
        float trail = min(transverse*exposure*(1.+.65*edge),pixel*uPixels*(.076+.03*edge));
        tail = trail/width;
        shape = vec2(mix(-1.,1.+tail,position.x),position.y);
        eye.xy += width*(shape.x*axis+shape.y*perp);
        gl_Position = projectionMatrix*vec4(eye,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 light;
      varying vec2 shape;
      varying float tail;
      void main() {
        vec2 q = vec2(shape.x-clamp(shape.x,0.,tail),shape.y);
        float r2 = dot(q,q);
        float fade = 1.-smoothstep(0.,tail+.65,max(shape.x,0.));
        float core = exp(-10.*r2);
        float glow = .25*exp(-3.*r2);
        gl_FragColor = vec4(mix(light.rgb,vec3(1.),.31*core*fade),light.a*(core+glow)*fade);
      }
    `,
  });
  const mesh = new T.Mesh(geometry,material);
  mesh.name = middle ? 'midfield' : 'parallax';
  mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    update(camera,velocity,gain,instances) {
      const p = uniforms.uCell.value;
      p.copy(camera).applyMatrix3(inverse).multiplyScalar(1/span);
      p.set(p.x%1,p.y%1,p.z%1);
      if (velocity) uniforms.uVelocity.value.fromArray(velocity);
      else uniforms.uVelocity.value.set(0,0,0);
      uniforms.uGain.value = gain;
      geometry.instanceCount = instances;
    },
    resize(height) {uniforms.uPixels.value = height;},
  };
}

// Long axis, cross section and tilt are in a fixed frame at launch, not
// attached to a target, camera, navigation plan or progress through a trip.
// [bearing, distance, right, up, half length, half width, roll, slant, palette]
const ridges = [
  ['ochre', 430,  53,  37, 215, 60, .38, .38, 'ion'],
  ['ochre', 885, -53,  43, 173, 31,-.55,-.52, 'ice'],
  ['ochre',1310,  58, -42, 231, 81, .27,-.50, 'shadow'],
  ['ochre',1710, -35,  27, 197, 51, .42, .66, 'wind'],
  ['rings', 430, -58, -26, 169, 48,-.54, .16, 'ice'],
  ['drift', 283,  62, -23, 144, 44, .48,-.57, 'ion'],
  ['pulse', 540,  66,  23, 207, 69, .63, .15, 'shadow'],
  ['dawn',  507, -48, -48, 195, 63,-.44, .68, 'wind'],
  ['dawn',  945,  58,  28, 155, 29, .39, .31, 'ice'],
];

// Keep the same cloud-to-world transform for the sky and the receiver.
// Each observer makes its own frames once, even without a WebGL context.
export function createLaneFrames(bodies) {
  const frames = [];
  const skyUp = new V(0,1,0);
  for (const [id,distance,x,y,length,width,roll,slant,key] of ridges) {
    const body = bodies.find(b=>b.id===id);
    if (!body) continue;
    const forward = new V().fromArray(body.position).normalize();
    const right = new V().crossVectors(forward,skyUp).normalize();
    const up = new V().crossVectors(right,forward);
    const center = forward.clone().multiplyScalar(distance).addScaledVector(right,x).addScaledVector(up,y);
    const axis = right.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up,Math.sin(roll))
      .addScaledVector(forward,slant).normalize();
    const vertical = up.clone().multiplyScalar(Math.cos(roll)).addScaledVector(right,-Math.sin(roll));
    const depth = new V().crossVectors(axis,vertical);
    const frame = new T.Matrix4().makeBasis(axis,vertical,depth)
      .scale(new V(length,width,width*.82)).setPosition(center);
    frames.push({key,center,frame});
  }
  return frames;
}

// Emission in display values; the fourth channel is the dust extinction.
const palette = {
  ion:    [.19,.74,1.,.30],
  ice:    [.49,.84,1.,.10],
  shadow: [.72,.38,.83,.94],
  wind:   [1.,.53,.21,.46],
};

// Integrate only inside each ellipsoid. Inverse-project rays into its local
// coordinates so the filaments separate when crossing or looking sideways.
// One instanced draw, one shared 3D noise texture and no full-screen pass.
function clouds(scene,bodies,field,random) {
  const geometry = new T.SphereGeometry(1,24,16);
  const uniforms = {uField:{value:field},uSteps:{value:7}};
  const material = new T.ShaderMaterial({
    uniforms, side:T.BackSide,transparent:true,premultipliedAlpha:true,depthWrite:false,
    vertexShader: /* glsl */ `
      attribute vec4 pigment;
      varying vec3 surface,observer;
      varying vec4 tint;
      varying float strength;
      void main() {
        vec3 offset = cameraPosition-instanceMatrix[3].xyz;
        mat3 frame = mat3(instanceMatrix);
        vec3 scale2 = vec3(dot(frame[0],frame[0]),dot(frame[1],frame[1]),dot(frame[2],frame[2]));
        observer = (offset*frame)/scale2;
        surface = position;
        tint = pigment;
        strength = 1.-smoothstep(510.,815.,length(offset));
        gl_Position = strength<=0. ? vec4(2.,2.,2.,1.) :
          projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform highp sampler3D uField;
      uniform int uSteps;
      varying vec3 surface,observer;
      varying vec4 tint;
      varying float strength;
      float noiseAt(vec3 p) {return textureLod(uField,p/64.,0.).r;}
      void main() {
        vec3 ray = normalize(surface-observer);
        float along = dot(-observer,ray);
        vec3 closest = observer+ray*along;
        float chord = sqrt(max(0.,1.-dot(closest,closest)));
        float start = max(-along,-chord);
        float stepSize = max(0.,chord-start)/float(uSteps);
        float emission = 0.,dust = 0.,sheen = 0.;
        for (int i=0;i<7;i++) {
          if(i>=uSteps) break;
          vec3 p = closest+ray*(start+(float(i)+.5)*stepSize);
          vec3 q = p*vec3(4.,2.,2.6)+tint.rgb*27.;
          float eddy = noiseAt(q);
          float detail = noiseAt(2.45*q+eddy);
          float fine = noiseAt(6.3*q+1.7*detail);
          float warp = .73*(eddy-.5)+.33*(detail-.5)+.12*(fine-.5);
          // Narrow blue filaments, folded violet dust and a second,
          // divergent amber stream have different cross sections.
          float folded = smoothstep(.7,.9,tint.a);
          float wind = smoothstep(.8,1.,tint.r);
          float y = p.y-.49*p.x*p.x+.12+warp+folded*.23*sin(7.*p.x+2.*p.z);
          float branch = y-.7*(.65-p.x);
          float edge = max(0.,1.-dot(p,p));
          float mass = edge*edge*(.14+.86*detail)*stepSize;
          float light = exp(-9.*y*y);
          float thread = exp(-140.*(y-.075)*(y-.075));
          thread += wind*.69*exp(-85.*branch*branch);
          float band = exp(-24.*(y+.24)*(y+.24));
          emission += mass*(.12+.56*light+thread)*(.36+fine);
          sheen += mass*thread*detail;
          dust += mass*(.2+band*2.);
        }
        float veil = min(.8,dust*tint.a)*strength;
        vec3 rgb = tint.rgb*emission*.73+vec3(.38,.47,.55)*sheen;
        gl_FragColor = vec4((1.-.54*veil)*strength*.92*rgb,veil);
      }
    `,
  });
  const frames = createLaneFrames(bodies);
  const mesh = new T.InstancedMesh(geometry,material,frames.length);
  const colors = [], knots = [], points = [], glints = [];
  for (const {key,center,frame} of frames) {
    mesh.setMatrixAt(colors.length/4,frame);
    const hue = palette[key];
    colors.push(...hue);
    // Several loose streams of grains trace the curve at different
    // depths. The icy structures carry an asymmetric, brighter head.
    const ice = key==='ice';
    for (let i=0;i<(ice?1200:460);i++) {
      const t = ice ? .63-1.45*random()**1.7 : 1.68*random()-.84;
      const arm = i%3-1;
      const spread = (ice ? .19-.16*t : .32)*(1.07-.64*t*t);
      const point = new V(t,.49*t*t-.12+arm*spread+.08*Math.sin(8*t+arm)
        +spread*(random()+random()-1),spread*(random()+random()-1)+arm*.17);
      points.push(...point.applyMatrix4(frame).toArray());
      glints.push(hue[0],hue[1],hue[2],random()**3*(ice ? .75 : 1));
      knots.push(...center.toArray());
    }
  }
  mesh.count = colors.length/4;
  geometry.setAttribute('pigment',new T.InstancedBufferAttribute(new Float32Array(colors),4));
  mesh.name = 'filaments';
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  scene.add(mesh);
  const grains = new T.BufferGeometry();
  grains.setAttribute('position',new T.Float32BufferAttribute(points,3));
  grains.setAttribute('tint',new T.Float32BufferAttribute(glints,4));
  grains.setAttribute('anchor',new T.Float32BufferAttribute(knots,3));
  const dust = new T.Points(grains,new T.ShaderMaterial({
    uniforms:{uPixels:{value:720}},
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 tint;
      attribute vec3 anchor;
      uniform float uPixels;
      varying vec4 light;
      void main() {
        vec4 eye = modelViewMatrix*vec4(position,1.);
        float d = length(eye.xyz);
        float fade = (1.-smoothstep(320.,610.,distance(anchor,cameraPosition)))*smoothstep(2.,16.,d);
        float size = (.48+1.24*tint.a)*uPixels*projectionMatrix[1][1]/max(70.,d);
        gl_PointSize = clamp(size,1.7,9.);
        light = vec4(mix(tint.rgb,vec3(1.),.38),(.24+.54*tint.a)*fade*smoothstep(0.,7.,size));
        gl_Position = fade<=0. ? vec4(2.,2.,2.,1.) : projectionMatrix*eye;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 light;
      void main() {
        vec2 q = gl_PointCoord-.5;
        float r2 = dot(q,q);
        gl_FragColor = vec4(light.rgb,light.a*(exp(-42.*r2)+.18*exp(-12.*r2)));
      }
    `,
  }));
  dust.name = 'ice-grains';
  dust.frustumCulled = false;
  scene.add(dust);
  return {
    update(steps) {uniforms.uSteps.value = steps;},
    resize(height) {dust.material.uniforms.uPixels.value = height;},
  };
}

export function createStarLanes(scene,bodies,field,random) {
  const near = tracers(scene,random,30,sceneryQuality.high.streaks,false);
  const middle = tracers(scene,random,300,sceneryQuality.high.midfield,true);
  const lanes = clouds(scene,bodies,field,random);
  const eye = new V();
  return {
    update(state,settings,motion,camera) {
      if (camera) eye.copy(camera.position);
      else if (state?.position) eye.fromArray(state.position);
      let gap = Infinity;
      for (const body of bodies) {
        if (!body.radius) continue;
        const [x,y,z] = body.position;
        gap = Math.min(gap,Math.hypot(eye.x-x,eye.y-y,eye.z-z)-body.radius);
      }
      const gain = state?.landed ? 0 : T.MathUtils.smoothstep(gap,1.2,14);
      const velocity = motion ? state?.velocity : null;
      near.update(eye,velocity,motion ? gain : 0,settings.streaks);
      middle.update(eye,velocity,motion ? gain : gain*.4,settings.midfield);
      lanes.update(settings.wispSamples);
    },
    resize(height) {
      near.resize(height);
      middle.resize(height);
      lanes.resize(height);
    },
  };
}
