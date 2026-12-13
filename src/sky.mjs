// ASTRA single-lens flight view. Noise, disk emission and RK2 ray equation adapted
// from yixuanqi/PhotoGallery, docs/gravity-lens/index.html (blob 62ffee7).
import * as THREE from 'three';
import {sceneryQuality} from './catalog.mjs';

// Seeded lattice, 256 KiB. Smooth interpolation is done by the sampler
// instead of hashing the eight corners for every octave of every fragment.
function turbulenceField() {
  const voxels = new Uint8Array(64 ** 3);
  let seed = 1729;
  for (let i = 0; i < voxels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    voxels[i] = seed >>> 24;
  }
  const field = new THREE.Data3DTexture(voxels, 64, 64, 64);
  field.format = THREE.RedFormat;
  field.wrapS = field.wrapT = field.wrapR = THREE.RepeatWrapping;
  field.minFilter = field.magFilter = THREE.LinearFilter;
  field.needsUpdate = true;
  return field;
}

const vertexShader = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vNdc;
out vec3 vWorldRay;
uniform mat4 uRayBasis;
void main() {
  vNdc = position.xy;
  vWorldRay = (uRayBasis * vec4(position.xy, 0.0, 1.0)).xyz;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
in vec2 vNdc;
in vec3 vWorldRay;
out vec4 fragColor;

// All integration distances are in optical Schwarzschild radii, independent
// of the flight simulation's safety boundary. p=0 is the black hole.
uniform vec3 uObserver;
uniform vec3 uNearStars, uFarStars;
uniform vec2 uDustTide;
uniform mat4 uClipFromLocal;
uniform float uTime;
uniform highp sampler3D uTurbulence;
uniform vec3 uDiskRight, uDiskNormal, uDiskForward;
uniform bool uLow, uLensing, uVariableStars;
uniform int uRaySteps;
uniform float uRayStride;
const float uDiskInner = 2.2;
const float uDiskOuter = 8.0;

/* ---------------- Procedural 3D Noise & Starfield ---------------- */
float hash31(vec3 p) {
  p = fract(p * vec3(443.8975, 397.2973, 491.1871));
  p += dot(p, p.yxz + 19.19);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(443.8975, 397.2973, 491.1871));
  p += dot(p, p.yxz + 19.19);
  return fract((p.xxy + p.yxx) * p.zyx);
}

// C2-continuous quintic value noise (eliminates grid creases in disk plasma)
float noise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  return textureLod(uTurbulence, (i + u + 0.5) / 64., 0.).r;
}

float fbm4(vec3 p) {
  float val = 0.0;
  float amp = 0.52;
  for (int i = 0; i < (uLow ? 3 : 4); i++) {
    val += amp * noise3D(p);
    p = p * 2.03 + vec3(11.3, 7.7, 19.1);
    amp *= 0.5;
  }
  return val + (uLow ? 0.0325 : 0.);
}

vec3 starColorTemp(float t) {
  vec3 blueWhite = vec3(0.43, 0.75, 1.0);
  vec3 pureWhite = vec3(0.98, 0.97, 0.95);
  vec3 warmGold  = vec3(1.00, 0.84, 0.56);
  vec3 deepAmber = vec3(1.00, 0.69, 0.45);
  if (t < 0.35) return mix(blueWhite, pureWhite, t / 0.35);
  if (t < 0.72) return mix(pureWhite, warmGold, (t - 0.35) / 0.37);
  return mix(warmGold, deepAmber, (t - 0.72) / 0.28);
}

vec3 starLayer(vec3 dir, float scale, float densityPow, float brightness, float radius, float angle) {
  vec3 p = dir * scale;
  vec3 cell = floor(p);
  vec3 f = fract(p);

  vec3 rnd = hash33(cell);
  vec3 diff = f - (0.16 + 0.68 * rnd);
  float d2 = dot(diff, diff);

  float prob = hash31(cell + 17.31);
  float mag = pow(prob, densityPow);
  // Widen sub-pixel stars while limiting their integrated brightness.
  // Fade unresolved caustics instead of drawing moving strings of hot pixels.
  float pixel = scale * angle;
  float r2 = radius * radius;
  float variance = min(.027, r2 + pixel * pixel * .125);
  float core = exp(-d2 / variance) * r2 / variance;
  float halo = exp(-d2 / (r2 * 8.5)) * 0.12 * smoothstep(0.68, 1.0, prob);
  mag *= 1. - smoothstep(.28, 1.25, pixel);

  return starColorTemp(hash31(cell + 91.7)) * (core + halo) * mag * brightness;
}

// Intersect the already-lensed ray with two consecutive world planes. A
// source stays at one position on its plane until it has faded completely.
// Sampling cell coordinates in 2D avoids slicing through (and losing) stars
// as the observer advances. Measure the footprint normal to the ray so a
// round star stays round even at the overlap of two projection axes.
vec3 starPlane(vec3 eye, vec3 ray, float plane, float grid, float angle, float power) {
  float distanceToStar = (plane-eye.z)/ray.z;
  vec2 hit = (eye.xy+distanceToStar*ray.xy)*grid;
  vec3 cell = mod(vec3(floor(hit),plane),512.);
  vec3 rnd = hash33(cell+7.0);
  vec2 f = fract(hit);
  vec2 delta = f-(.24+.52*rnd.xy);
  float along = dot(delta,ray.xy);
  float d2 = max(0.,dot(delta,delta)-along*along);
  float pixel = distanceToStar*grid*angle;
  float radius = .041+.037*rnd.z;
  float r2 = radius*radius;
  float variance = min(.028,r2+pixel*pixel*.125);
  float core = exp(-d2/variance)*r2/variance;
  float halo = .086*exp(-d2/(8.*r2));
  float mag = pow(hash31(cell+17.31),power);
  if (uVariableStars && mag>.015) {
    mag *= 1.+.15*sin(uTime*(.83+.91*rnd.z)+6.283185*rnd.x);
  }
  vec2 edge = min(f,1.-f);
  float coverage = smoothstep(0.,.085,min(edge.x,edge.y))*(1.-smoothstep(.32,1.25,pixel));
  return starColorTemp(hash31(cell+91.7)) * (core+halo) * mag * coverage;
}

vec3 starPair(vec3 eye, vec3 ray, float grid, float angle, float power) {
  float side = sign(ray.z);
  float start = eye.z*side+.68;
  float plane = ceil(start);
  float blend = smoothstep(0.,1.,plane-start);
  vec3 front = starPlane(eye,ray,side*plane,grid,angle,power);
  vec3 back = starPlane(eye,ray,side*(plane+1.),grid,angle,power);
  return mix(back,front,blend);
}

// Independent lattices for the three axes, blended away from grazing
// incidence. The cosine corrects the projected area of each sheet.
vec3 fieldAlong(vec3 dir, vec3 nearEye, vec3 farEye, float angle) {
  return 2.24*starPair(nearEye,dir,22.,angle,15.)
       + 1.06*starPair(farEye,dir,50.,angle,16.);
}

vec3 movingStars(vec3 dir, float angle) {
  vec3 weight = smoothstep(vec3(.46),vec3(.94),abs(dir));
  weight *= weight*abs(dir)/dot(weight,weight);
  vec3 col = vec3(0.);
  if (weight.z>0.) col += weight.z*fieldAlong(dir,uNearStars,uFarStars,angle);
  if (weight.x>0.) col += weight.x*fieldAlong(dir.yzx,uNearStars.yzx+31.,uFarStars.yzx+29.,angle);
  if (weight.y>0.) col += weight.y*fieldAlong(dir.zxy,uNearStars.zxy+63.,uFarStars.zxy+61.,angle);
  return col;
}

vec3 sampleDeepSpaceSky(vec3 dir, float angle) {
  // The band is anchored in world space, with a turbulent dust lane.
  float broad = fbm4(3.8 * dir + vec3(1.2, -0.5, 2.4));
  float detail = fbm4(dir * 14.0 + broad * 2.5);
  float height = dot(dir, vec3(-0.385, 0.917, -0.096)) + (broad - 0.48) * 0.32;
  float band = exp(-height * height * 12.0);
  float dust = height + (detail - 0.48) * 0.35;
  float shadow = 1.0 - exp(-dust * dust * 150.0) * 0.79;
  float knot = max(0.0, 0.82 * broad + 0.76 * detail - 0.5);
  vec3 haze = mix(vec3(0.058, 0.036, 0.21), vec3(0.012, 0.19, 0.27),
                  smoothstep(0.22, 0.82, broad + 0.14 * dir.x));
  vec3 col = vec3(0.002, 0.005, 0.014);
  col += haze * (0.035 + knot * knot * (0.24 + 1.85 * band)) * shadow;
  col += vec3(0.19, 0.24, 0.38) * max(0.0, detail - 0.48) * band * broad * shadow;
  float spread = 0.75 + 0.82 * band * shadow;
  col += vec3(.22, .098, .048) * band * shadow * smoothstep(.56, .91, detail) * broad;
  col += movingStars(dir,angle)*spread;
  col += starLayer(dir, 217.0, 8.0, 0.44 * spread, 0.085, angle);
  if (!uLow) col += starLayer(dir, 353.0, 5.2, 0.30 * band * shadow, 0.115, angle);
  col *= 1. - .49 * smoothstep(.03, .27, angle);
  return col;
}

/* ---------------- Seamless Relativistic Accretion Disk ---------------- */
vec2 rot2(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

// Smooth C1 blackbody temperature color ramp (zero branch jumps)
vec3 blackbodyColor(float t) {
  vec3 c0 = vec3(0.40, 0.055, 0.015); // Deep ember crimson-orange
  vec3 c1 = vec3(0.95, 0.36, 0.075);  // Warm amber-orange
  vec3 c2 = vec3(1.00, 0.76, 0.42);   // Luminous gold
  vec3 c3 = vec3(1.00, 0.96, 0.90);   // Incandescent cream-white
  vec3 c4 = vec3(0.78, 0.90, 1.00);   // Doppler-boosted pale ice-blue
  if (t < 0.45) return mix(c0, c1, smoothstep(0.10, 0.45, t));
  if (t < 0.92) return mix(c1, c2, smoothstep(0.45, 0.92, t));
  if (t < 1.38) return mix(c2, c3, smoothstep(0.92, 1.38, t));
  return mix(c3, c4, smoothstep(1.38, 2.10, t));
}

// Spectral shift for a stationary observer at a finite radius. Circular
// orbital speeds are capped in the stylized inner, unstable disk.
void evalAccretionDiskHit(
  vec3 relHit,
  vec3 rayDirUnit,
  float observerLapse,
  float footprint,
  out vec3 outEmission,
  out float outAlpha
) {
  float lx = dot(relHit, uDiskRight);
  float lz = dot(relHit, uDiskForward);
  vec2 q = vec2(lx, lz);
  float rHit = length(q);

  if (rHit <= uDiskInner || rHit >= uDiskOuter) {
    outEmission = vec3(0.0);
    outAlpha = 0.0;
    return;
  }

  float uNorm = (rHit - uDiskInner) / max(uDiskOuter - uDiskInner, 0.001);

  // Smooth radial profile (soft ISCO ramp + power-law outer taper)
  float innerEnv = smoothstep(0.0, 0.085, uNorm);
  float outerEnv = pow(clamp(1.0 - uNorm, 0.0, 1.0), 1.12);
  float radialEnv = innerEnv * outerEnv;

  // Dual-Phase Flow Advection in rotated 2D Cartesian coordinates (zero atan seam!)
  float rRatio = max(rHit / uDiskInner, 1.0);
  float omega = 1.40 / pow(rRatio, 1.28);
  float spiralWind = log(rRatio) * 5.4;

  float cycle = uTime * .13;
  float ph0 = fract(cycle);
  float ph1 = fract(cycle + 0.5);
  float w0 = 1.0 - abs(2.0 * ph0 - 1.0);
  float w1 = 1.0 - w0;

  vec2 q0 = rot2(q, -(ph0 * 5.2 * omega) + spiralWind);
  vec2 q1 = rot2(q, -(ph1 * 5.2 * omega) + spiralWind);
  float n0 = fbm4(vec3(q0 * 0.44, rHit * 0.52 + ph0 * 0.35));
  float n1 = fbm4(vec3(q1 * 0.44, rHit * 0.52 + ph1 * 0.35));
  float baseFlow = n0 * w0 + n1 * w1;

  vec2 f0 = rot2(q, -(ph0 * 8.6 * omega) + spiralWind * 1.65);
  vec2 f1 = rot2(q, -(ph1 * 8.6 * omega) + spiralWind * 1.65);
  float fine0 = fbm4(vec3(f0 * 1.02, rHit * 1.08 - ph0 * 0.45));
  float fine1 = fbm4(vec3(f1 * 1.02, rHit * 1.08 - ph1 * 0.45));
  float fineFlow = fine0 * w0 + fine1 * w1;

  // Reduce high-frequency contrast as rings become thinner than a pixel.
  float cosInc = abs(dot(rayDirUnit, uDiskNormal));
  float span = footprint / max(.22, cosInc);
  float filaments = sin(9.2 * rHit - uTime * 1.32 + baseFlow * 8.2 + fineFlow * 2.4);
  float rings = .72 + .28 * filaments * (1. - smoothstep(.12, .55, span));
  rings *= .91 + .09 * sin(28. * rHit + fineFlow * 9. - uTime * .55)
                     * (1. - smoothstep(.045, .21, span));
  float density = mix(.16, 1.57, smoothstep(.26,.80,baseFlow * .6 + fineFlow * .4)) * rings;

  // Continuous Relativistic Doppler Beaming + Gravitational Redshift
  vec3 phiHat = normalize(cross(uDiskNormal, relHit));
  float rs0 = 1.0;
  float beta = min(.6, sqrt(.5 / (rHit - 1.)));
  float gammaInv = sqrt(1.0 - beta * beta);
  float cosDoppler = dot(phiHat, -rayDirUnit);
  float gravRedshift = sqrt(1. - rs0 / rHit) / observerLapse;
  float gRaw = (gammaInv / max(1.0 - beta * cosDoppler, 0.24)) * gravRedshift;
  float g = mix(1., gRaw, .88);

  // Temperature falls radially outward and shifts smoothly with Doppler factor g
  float baseTemp = mix(1.18, 0.28, pow(uNorm, 0.62));
  float effTemp = clamp(baseTemp * pow(g, 1.18), 0.12, 2.25);
  vec3 col = blackbodyColor(effTemp);

  float beamPower = pow(clamp(g, .38, 2.05), 3.);
  vec3 emission = col * density * radialEnv * beamPower * 2.55;

  // Subtle incandescent ISCO inner edge
  float iscoRim = exp(-uNorm * 13.5) * innerEnv * (0.65 + 0.35 * fineFlow);
  emission += blackbodyColor(effTemp * 1.15) * iscoRim * beamPower * .95;

  // Grazing incidence thickens optical depth smoothly
  float alpha = clamp(radialEnv * (0.42 + 0.58 * baseFlow) * (0.48 + 0.36 / (cosInc + 0.38)), 0.0, 0.92);

  outEmission = emission;
  outAlpha = alpha;
}

vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

// First-order integral of the transverse acceleration along a straight ray.
// z is the cosine to the local radial direction at the finite observer.
vec3 weakField(vec3 p, vec3 v) {
  if (!uLensing) return v;
  float s = dot(p, v);
  vec3 b = p - v*s;
  float z = s / max(length(p), 0.0001);
  return normalize(v - b * (1.0 - 1.5*z + 0.5*z*z*z) / max(dot(b,b), 0.01));
}

vec3 acceleration(vec3 p, float force) {
  float r2 = max(dot(p,p), 0.25);
  return p * (force * inversesqrt(r2) / (r2*r2));
}

void main() {
  vec3 p = uObserver;
  vec3 v = normalize(vWorldRay);
  float observerR = length(p);
  float pixelWidth = max(length(dFdx(v)), length(dFdy(v))) * observerR;
  float lapse = sqrt(max(.02, 1. - 1. / observerR));
  float s = dot(p, v);
  // Convert the local ray to Schwarzschild coordinate velocity. Its
  // tangential component is scaled by 1/lapse, the radial one is unchanged.
  vec3 radial = p * (s / dot(p,p));
  if (uLensing) v = radial + (v - radial) / lapse;
  float impact = length(cross(p,v));
  float approach = s < 0.0 ? impact : observerR;
  vec3 skyRay = weakField(p,normalize(v));
  vec3 farRay = skyRay;
  float resolved = 1.-smoothstep(2.,10.,pixelWidth);
  vec3 radiance = vec3(0.0);
  float transmission = 1.0;
  bool captured = false;
  bool surface = false;
  vec3 surfacePoint = p;
  gl_FragDepth = 1.0;

  // When a pixel spans the entire disk the world layer supplies the
  // unresolved glow. Avoid expensive, unstable intersections in that limit.
  if (approach < 14.0 && resolved>0.) {
    // Skip the distant inbound segment. For an isolated Schwarzschild
    // lens the angular momentum of the ray is conserved.
    p += max(-s - 48.0, 0.0) / dot(v,v) * v;
    float force = uLensing ? -1.5 * impact * impact : 0.0;
    float halfWidth = .058 + min(.095, pixelWidth * .34);
    for (int i = 0; i < uRaySteps; i++) {
      float r = length(p);
      if (r < 1.02) {
        captured = true;
        break;
      }
      if (r > 9.0 && dot(p,v) > 0.0) break;

      // Adaptive midpoint integration, including all disk crossings.
      float ds = clamp((r - 1.0) * uRayStride, 0.028, 6.0);
      float dt = ds / max(length(v), 1.0);
      vec3 pm = p + dt * 0.5 * v;
      vec3 vm = v + dt * 0.5 * acceleration(p,force);
      vec3 pn = p + dt * vm;
      vec3 vn = v + dt * acceleration(pm,force);
      float h = dot(p, uDiskNormal);
      float hn = dot(pn, uDiskNormal);
      // Integrate a thin slab over each segment. The difference of the
      // smoothstep CDF remains valid across the plane. Its derivative
      // handles coplanar rays, including a camera flying through the slab.
      if (r < 10. && min(h, hn) < halfWidth && max(h, hn) > -halfWidth) {
        float dh = h - hn;
        float x = clamp(.5 + .25 * (h + hn) / halfWidth, 0., 1.);
        float column = abs(dh) < .0001 ? 3. * x * (1. - x) / halfWidth :
            (smoothstep(-halfWidth, halfWidth, h) - smoothstep(-halfWidth, halfWidth, hn)) / dh;
        float t = abs(dh) < .0001 ? .5 :
            .5 * (clamp((h - halfWidth) / dh, 0., 1.) + clamp((h + halfWidth) / dh, 0., 1.));
        vec3 hit = mix(p,pn,t);
        vec3 dir = normalize(mix(v,vn,t));
        float weight = column * max(abs(dh), length(pn - p) * .068);
        // Suppress the immediate foreground in transit so the glowing slab
        // never fills the camera with a uniform veil.
        weight *= smoothstep(.04, .37, distance(hit, uObserver));
        vec3 emission;
        float opacity;
        evalAccretionDiskHit(hit, dir, lapse, pixelWidth, emission, opacity);
        float absorbed = 1. - pow(1. - opacity, weight);
        radiance += transmission * emission * absorbed / max(.00001, opacity);
        transmission *= 1. - absorbed;
        if (!surface && transmission < .87) {
          surfacePoint = hit;
          surface = true;
        }
      }

      // Optically thin atmosphere.
      float rm = length(pm);
      if (rm < 9.0) {
        float height = dot(pm, uDiskNormal);
        float envelope = smoothstep(2.0, 2.7, rm) * (1.0 - smoothstep(3.0, 9.0, rm));
        float fog = exp(-height * height * 12.) * envelope;
        radiance += transmission * ds * vec3(.021,.006,.0015) * fog;
      }
      p = pn;
      v = vn;
    }
    vec3 outgoing = weakField(p,normalize(v));
    skyRay = normalize(mix(outgoing, skyRay, smoothstep(10.0, 14.0, approach)));
  }

  captured = captured || length(p) < 1.5;
  float angle = max(length(dFdx(skyRay)), length(dFdy(skyRay)));
  if ((captured || surface) && resolved>.5) {
    vec4 clip = uClipFromLocal * vec4(surface ? surfacePoint : p, 1.0);
    gl_FragDepth = clamp(0.5 + 0.5 * clip.z / max(clip.w, 0.00001), 0.0, 1.0);
  }
  if (!captured) radiance += transmission * sampleDeepSpaceSky(skyRay, angle);
  // Close enough that the shadow can fill the view, oblique rays still
  // traverse the inner disk atmosphere. Estimate one foreground column,
  // with no background light borrowed by captured rays.
  if (observerR<3.2 && s<0.) {
    vec3 gas = uObserver+.58*normalize(vWorldRay);
    vec2 orbit = vec2(dot(gas,uDiskRight),dot(gas,uDiskForward));
    float h = dot(gas,uDiskNormal);
    vec2 q = rot2(orbit,.28*uTime);
    float stream = fbm4(vec3(q*3.,h*14.));
    float scatter = fbm4(vec3(q*5.,h*32.+3.6*stream));
    float column = exp(-h*h*6.)*(.24+.76*smoothstep(.26,.73,scatter));
    float slant = 1.-pow(clamp(-s/observerR,0.,1.),2.);
    float fade = (1.-smoothstep(2.12,3.2,observerR))*smoothstep(0.,.25,-s);
    radiance += transmission*vec3(.46,.14,.045)*column*slant*slant*fade;
  }
  // Only near-critical rays linger around the photon sphere. Integrating a
  // glowing spherical shell would also tint the center of the shadow.
  if (uLensing && s < 0.) {
    float sigma = max(.016, pixelWidth * .62);
    float ring = (impact - 2.59807621) / sigma;
    float corona = exp(-ring*ring) + .065 * exp(-ring*ring * .1);
    radiance += transmission * transmission * vec3(1.,.52,.21) * (.018 / sigma) * corona;
  }
  float farAngle = max(length(dFdx(farRay)),length(dFdy(farRay)));
  if (resolved<1. && approach<14.) {
    radiance = mix(sampleDeepSpaceSky(farRay,farAngle),radiance,resolved);
  }
  float vignette = 1.0 - 0.115 * dot(vNdc, vNdc);
  // Selective absorption inside the nebula leaves the nearby emissive
  // filaments visible. Tidal redshift grows as the receiver nears capture.
  radiance *= exp(-uDustTide.x*vec3(1.8,2.5,2.9));
  radiance *= mix(vec3(1.),vec3(.76,.36,.22),uDustTide.y);
  vignette *= 1.-.32*uDustTide.y*dot(vNdc,vNdc);
  // Compress the white shoulder before ACES without flattening dark sky.
  radiance /= 1. + .24 * max(radiance.r, max(radiance.g, radiance.b));
  fragColor = vec4(pow(acesFilm(radiance * vignette), vec3(1.0/2.2)), 1.0);
}
`;

// Freeze the v0.3 frame for pre-basis catalog entries. Translation, targeting
// and movement through the disk must not change the orbital plane.
const originalBasis = [13,3,-53];

export function createSky() {
  const uniforms = {
    uTurbulence: { value: turbulenceField() },
    uRayBasis: { value: new THREE.Matrix4() },
    uClipFromLocal: { value: new THREE.Matrix4() },
    uNearStars: { value: new THREE.Vector3() },
    uFarStars: { value: new THREE.Vector3() },
    uObserver: { value: new THREE.Vector3() },
    uDustTide: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uDiskRight: { value: new THREE.Vector3() },
    uDiskNormal: { value: new THREE.Vector3() },
    uDiskForward: { value: new THREE.Vector3() },
    uLow: { value: false },
    uRaySteps: { value: 0 },
    uRayStride: { value: 0 },
    uLensing: { value: true },
    uVariableStars: { value: true },
  };
  const material = new THREE.RawShaderMaterial({
    uniforms, vertexShader, fragmentShader, glslVersion: THREE.GLSL3,
    depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const quad = new THREE.Mesh(geometry, material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);

  const center = new THREE.Vector3();
  const reference = new THREE.Vector3(0, 0, -1);
  const axis = new THREE.Vector3();
  const alignment = new THREE.Quaternion();
  const model = new THREE.Matrix4();

  // The integer cell keys repeat after 512 planes on every axis. Reduce in
  // double precision before uploading so long trips keep sub-pixel motion.
  function starOrigin(out, position, spacing) {
    const span = 512*spacing;
    out.set(position.x%span,position.y%span,position.z%span).multiplyScalar(1/spacing);
  }

  function render(renderer, camera, elapsedSeconds, body, quality, state, motion=true) {
    camera.updateWorldMatrix(true, false);
    const rs = body.opticalRadius ?? body.radius * .5;
    center.fromArray(body.position);
    model.makeScale(rs, rs, rs).setPosition(center);
    uniforms.uClipFromLocal.value.copy(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse).multiply(model);
    uniforms.uRayBasis.value.copy(camera.matrixWorld).setPosition(0, 0, 0)
      .multiply(camera.projectionMatrixInverse);
    uniforms.uObserver.value.setFromMatrixPosition(camera.matrixWorld)
      .sub(center).multiplyScalar(1 / rs);
    uniforms.uDustTide.value.set(state?.environment?.dust ?? 0,state?.environment?.tide ?? 0);

    // Keep the disk plane fixed in world space as the player flies around it.
    const roll = body.diskRoll ?? .12;
    const tilt = body.diskTilt ?? .16;
    alignment.setFromUnitVectors(reference,axis.fromArray(body.diskBasis ?? originalBasis).normalize());
    const right = uniforms.uDiskRight.value.set(Math.cos(roll), Math.sin(roll), 0)
      .applyQuaternion(alignment);
    const normal = uniforms.uDiskNormal.value.set(
      -Math.sin(roll) * Math.cos(tilt), Math.cos(roll) * Math.cos(tilt), Math.sin(tilt)
    ).applyQuaternion(alignment);
    uniforms.uDiskForward.value.crossVectors(right, normal);
    const low = quality === 'low';
    const {raySteps, rayStride} = low ? sceneryQuality.low : sceneryQuality.high;
    uniforms.uLow.value = low;
    uniforms.uRaySteps.value = raySteps;
    uniforms.uRayStride.value = rayStride;
    uniforms.uLensing.value = body.lensing !== false;
    uniforms.uVariableStars.value = motion;
    if (motion) {
      starOrigin(uniforms.uNearStars.value,camera.position,164);
      starOrigin(uniforms.uFarStars.value,camera.position,389);
    }
    uniforms.uTime.value = elapsedSeconds;
    renderer.render(scene, camera);
  }

  function dispose() {
    uniforms.uTurbulence.value.dispose();
    geometry.dispose();
    material.dispose();
  }

  return { render, dispose };
}
