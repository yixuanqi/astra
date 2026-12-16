import * as T from 'three';
import {reliefHeight,terrainKind} from './relief.mjs';
import {capability,workshop} from './catalog.mjs';
import {flightConfig,recoveryConfig} from './tuning.mjs';

// A single cloud of repeatable seeds follows the observer. In debris and
// plasma, grains stay in a periodic world cell. On contact, the same seeds
// become jets of spray or tumbling shards in the local tangent frame.
const vertexShader = /* glsl */ `
  uniform vec4 uContact, uMedium;
  uniform vec3 uUp, uVelocity, uCell;
  uniform float uTime, uFocal, uHeight;
  varying vec4 tint;
  varying float facet;
  varying vec2 spin;
  void main() {
    vec3 seed = position;
    vec3 p;
    float size;
    float age = uContact.x, strength = uContact.y;
    float sliding = uContact.z, ice = min(1.,uContact.w);
    float sparkle = fract(29.73*seed.z);
    float rotation = 6.28*seed.y + uTime*(sparkle-.5)*3.;
    spin = vec2(cos(rotation),sin(rotation));
    if (strength>0.) {
      // Expand the first impact as a crown. Continuous lateral spray
      // inherits less forward speed than the skimming hull.
      vec3 axis = abs(uUp.y)<.94 ? vec3(0.,1.,0.) : vec3(1.,0.,0.);
      vec3 side = normalize(cross(axis,uUp));
      vec3 track = cross(uUp,side);
      float a = 6.283185*seed.x;
      vec3 radial = side*cos(a)+track*sin(a);
      float life = .31+.44*seed.y;
      bool wake = sliding>0. && (age>.75 || seed.z<.64);
      float t = wake ? fract(uTime/life+seed.z*13.) : age/life;
      float power = wake ? sliding : strength;
      float height = (.018+.10*power)*(.24+.76*seed.z)*4.*t*(1.-t);
      float r = .026 + (.048+.19*power)*t*(.6+seed.y);
      // The same finite pool covers a few low flakes on the mirror,
      // sharp chips at the ledge and a spreading fan of finer powder.
      bool mirror=uContact.w==3.,powder=uContact.w==5.;
      if(mirror)height*=.43;
      if(powder){height*=.72;r*=1.25;}
      p = radial*r + uUp*(height-uHeight);
      if (wake) p += uVelocity*(.032-.14*t);
      tint.rgb = uContact.w>1.5 ? vec3(.94,.52,.26) : mix(vec3(.71,.98,1.),vec3(.48,.88,1.),ice);
      tint.a = (.48+.44*sparkle)*(1.-smoothstep(.35,1.,t))*smoothstep(0.,.08,t);
      facet = ice;
      size = (.00045+.0015*sparkle)*(.48+power);
      if(uContact.w>=6.){
        tint.rgb=mix(vec3(.54,.33,.94),vec3(.68,.97,1.),sparkle);
        facet=.92;
        if(uContact.w==9.){tint.rgb+=vec3(.26,.35,.06);size*=1.26;}
        else tint.a*=.57;
      }else if(uContact.w>2.5){
        tint.rgb=mix(vec3(.89,.47,.07),vec3(1.,.89,.51),sparkle);
        if(mirror)tint.a*=.46;
        if(powder){facet=.07;tint.a*=.57;size*=1.6;}
      }
    } else {
      float ring = uMedium.x, belt = uMedium.y, gas = uMedium.z, beam = uMedium.w;
      float density = max(max(ring,belt),max(gas,beam));
      p = mod(seed*6.-uCell+3.,6.)-3.;
      float d = length(p);
      // Backlit shards need a dark facet against the bright gas giant.
      vec3 grit = mix(vec3(.75,.64,.54),vec3(.91,.97,1.),ring);
      tint.rgb = mix(grit,vec3(1.,.5,.13),gas);
      tint.rgb = mix(tint.rgb,vec3(.52,.85,1.),beam);
      tint.a = density*(.55+.45*sparkle) * smoothstep(.10,.38,d) * (1.-smoothstep(1.7,2.95,d));
      facet = max(ring,belt);
      size = mix(.004,.019,sparkle*sparkle) * (1.2+2.9*facet+2.6*gas);
    }
    vec3 eye = mat3(viewMatrix)*p;
    gl_Position = projectionMatrix*vec4(eye,1.);
    gl_PointSize = clamp(size*uFocal/max(.016,-eye.z),1.,strength>0. ? 17. : 24.);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec4 tint;
  varying float facet;
  varying vec2 spin;
  void main() {
    vec2 uv = mat2(spin,vec2(-spin.y,spin.x))*(gl_PointCoord*2.-1.);
    vec2 q = abs(uv);
    float r = mix(length(q),dot(q,vec2(1.34,.94)),facet);
    float alpha = tint.a*(1.-smoothstep(mix(.18,.85,facet),1.,r));
    float sheen = mix(1.,.22+.78*step(uv.x,.0),facet);
    gl_FragColor = vec4(tint.rgb*sheen,alpha);
  }
`;

export function createSpray(byId,random,time) {
  const geometry = new T.BufferGeometry();
  const seeds = Float32Array.from({length:768*3},random);
  geometry.setAttribute('position',new T.BufferAttribute(seeds,3));
  const impact = new T.Vector4(), medium = new T.Vector4();
  const velocity = new T.Vector3(), up = new T.Vector3(), cell = new T.Vector3();
  const uniforms = {
    uTime:time, uHeight:{value:0}, uFocal:{value:0}, uCell:{value:cell},
    uContact:{value:impact}, uMedium:{value:medium}, uUp:{value:up}, uVelocity:{value:velocity},
  };
  const points = new T.Points(geometry,new T.ShaderMaterial({
    uniforms,vertexShader,fragmentShader,transparent:true,depthWrite:false,
  }));
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.name = 'encounter';
  const size = new T.Vector2();
  points.onBeforeRender = (renderer,scene,camera) => {
    uniforms.uFocal.value = .5*camera.projectionMatrix.elements[5]*renderer.getDrawingBufferSize(size).y;
  };

  function update(state,quality) {
    const field = state?.environment;
    medium.set(field?.ring ?? 0,field?.belt ?? 0,field?.stream ?? 0,field?.beam ?? 0);
    impact.set(0,0,0,0);
    const hit = state?.contact;
    const body = hit && byId.get(hit.id);
    if (state?.position) {
      // Modulo on the CPU keeps sub-metre parallax far from the origin.
      const [x,y,z] = state.position;
      cell.set(x%6,y%6,z%6);
    }
    if (body && state.position && capability(body).surface &&
        (hit.kind==='land' || hit.kind==='skim' || hit.kind==='hard')) {
      const age = (state.tick-hit.tick)/flightConfig.stepHz;
      const sliding = state.sliding===body.id;
      if (age>=0 && (age<.75 || sliding)) {
        const p = state.position, c = body.position;
        up.set(p[0]-c[0],p[1]-c[1],p[2]-c[2]);
        const radius=up.length();
        up.normalize();
        const n=up.toArray(),lift=reliefHeight(body.id,n);
        uniforms.uHeight.value = radius-body.radius-lift;
        velocity.fromArray(state.velocity).projectOnPlane(up);
        const wake = sliding ? Math.min(1,velocity.length()/1.4) : 0;
        const burst = Math.min(1,.32+hit.normalSpeed/recoveryConfig.hardNormal+hit.tangentSpeed*.11);
        const surface=capability(body).surface;
        const profile=workshop.profile(body.id);
        const material=profile==='diamond'?terrainKind(body.id,n,lift)+6:
          profile==='gold'?terrainKind(body.id,n,lift)+1:
          surface==='ice'?1:surface==='rock'||lift>0?2:0;
        impact.set(age,burst,wake,material);
      }
    }
    // A zero draw range still warms the material and attribute bindings.
    // No shader allocation on the first crossing or on a quality switch.
    const active = impact.y>0 || medium.lengthSq()>0;
    geometry.setDrawRange(0,active ? (quality==='high' ? 768 : 384) : 0);
  }
  return {points,update};
}

// At a fraction of a pixel a sphere would blink with the sample grid. One
// batch of filtered points carries that light into the resolved view. The
// fragment footprint follows projected angular size, including optical zoom.
export function createDistantLights(bodies,transmission) {
  const stars = bodies.filter(b=>b.radius>0);
  const geometry = new T.BufferGeometry();
  const offsets = new T.BufferAttribute(new Float32Array(stars.length*3),3)
    .setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',offsets);
  const tints = stars.flatMap(b=>new T.Color(b.color).convertLinearToSRGB().toArray());
  geometry.setAttribute('tint',new T.Float32BufferAttribute(tints,3));
  const levels = stars.map(b=>({
    body:b, eye:new T.Vector3(), radius:b.kind==='lens' ? 2.6*b.opticalRadius : b.radius,
    intensity:b.kind==='rogue' ? .74 : 1, value:new T.Vector2(1,1), resolved:false, detailed:false,
  }));
  const detail = new Map(levels.map(level=>[level.body,level]));
  geometry.setAttribute('radius',new T.Float32BufferAttribute(levels.map(l=>l.radius),1));
  const strength = new T.BufferAttribute(new Float32Array(stars.length),1).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('strength',strength);
  const uniforms = {uRatio:{value:1},uFar:{value:0},uTransmission:{value:transmission}};
  const material = new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float radius,strength;
      attribute vec3 tint;
      uniform float uRatio,uFar;
      uniform vec3 uTransmission;
      varying vec4 light;
      void main() {
        float d = max(.01,length(position));
        light = vec4(tint*uTransmission,strength);
        // Put the glow at its own near limb. A foreground world and the
        // accretion disk both still occlude it through the depth buffer.
        vec3 ray = mat3(viewMatrix)*position/d;
        vec3 eye = ray*clamp(d-1.02*radius,.01,.98*uFar);
        gl_Position = projectionMatrix*vec4(eye,1.);
        gl_PointSize = 15.*uRatio;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 light;
      void main() {
        vec2 q = abs(gl_PointCoord-.5)*15.;
        float r2 = dot(q,q);
        float core = .69*exp(-.74*r2);
        float bloom = .16*exp(-.092*r2);
        float flare = .18*exp(-.38*(q.x+q.y)-1.6*min(q.x,q.y));
        gl_FragColor = vec4(light.rgb,light.a*(core+bloom+flare));
      }
    `,
  });
  const lights = new T.Points(geometry,material);
  lights.name = 'unresolved';
  lights.renderOrder = -2;
  lights.frustumCulled = false;
  // Signal, coarse sphere and full surface share one angular estimate.
  // Latch tessellation, blend shading continuously (including on reversal).
  const smooth = T.MathUtils.smoothstep;
  function update(camera,focal,ratio) {
    uniforms.uRatio.value = Math.max(.82,ratio);
    uniforms.uFar.value = camera.far;
    for (let i=0;i<levels.length;i++) {
      const level = levels[i], {eye,body,radius} = level;
      eye.fromArray(body.position).sub(camera.position);
      offsets.setXYZ(i,eye.x,eye.y,eye.z);
      const d = level.distance = eye.length();
      // 2*f*tan(asin(R/d)) in CSS pixels, independent of GPU sample budget.
      const pixels = 2*focal*radius/Math.sqrt(Math.max(1e-8,d*d-radius*radius));
      const far = 1-smooth(d,.83*camera.far,.98*camera.far);
      level.resolved = pixels>(level.resolved?1.7:2) && far>0;
      level.detailed = pixels>(level.detailed?11.9:14) && level.resolved;
      level.value.set(smooth(pixels,2,4)*far,smooth(pixels,10,14)*far);
    }
    for (let i=0;i<levels.length;i++) {
      const level = levels[i], {eye,radius,distance:d,body} = level;
      const angle = radius/Math.max(radius,d);
      let glow = 1-level.value.x;
      if (body.kind==='lens') glow = 1-smooth(focal*ratio*angle,.25,1.3);
      // Direction-only points beyond the far plane cannot rely on depth.
      // Reject fully occulted sources even if the foreground is unresolved.
      if (glow>0) {
        for (const other of levels) {
          const r = other.radius-other.distance*angle;
          if (other.distance>=d || r<=0) continue;
          const z = other.eye.dot(eye)/d;
          if (z>0 && other.distance**2-z*z<r*r) { glow=0; break; }
        }
      }
      strength.setX(i,glow*level.intensity*(.42+.58*smooth(focal*angle,0,.35)));
    }
    strength.needsUpdate = offsets.needsUpdate = true;
  }
  return {lights,update,detail};
}
