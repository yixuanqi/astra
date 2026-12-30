// Adapted from yixuanqi/yixuanqi.github.io assets/rocket-warp.html,
// buildChibiRocket3D and its dual-layer exhaust (Git blob 7f931abf5a7f50a4433ac689f26af29d4459cec8).
import * as THREE from 'three';

const FLAME_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uFlamePower;
  uniform float uFlameStretch;
  uniform float uPhaseOffset;

  varying float vT;
  varying vec3  vNormalView;
  varying vec3  vViewDir;

  void main() {
    vT = clamp(uv.y, 0.0, 1.0);

    vec3 pos = position;
    pos.y *= uFlameStretch;

    float wobbleAmt = (0.022 + uFlamePower * 0.020) * vT * vT;
    pos.x += sin(uTime * 15.5 + uPhaseOffset + pos.y * 5.2) * wobbleAmt;
    pos.z += cos(uTime * 13.2 + uPhaseOffset * 1.7 + pos.y * 4.6) * wobbleAmt;

    float breathe = 1.0 + sin(uTime * 23.0 + uPhaseOffset - vT * 5.5) * (0.055 + uFlamePower * 0.03) * vT;
    pos.xz *= breathe;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);

    gl_Position = projectionMatrix * mvPos;
  }
`;

const FLAME_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uFlamePower;
  uniform float uPhaseOffset;
  uniform vec3  uColorTop;
  uniform vec3  uColorTip;
  uniform float uOpacityScale;

  varying float vT;
  varying vec3  vNormalView;
  varying vec3  vViewDir;

  void main() {
    float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
    float fresnel = pow(clamp(ndotv, 0.0, 1.0), 0.72);

    float nozzleFade = smoothstep(0.0, 0.14, vT);
    float tipFade = pow(max(1.0 - vT, 0.0001), 0.75);
    float pulse = 0.88 + 0.12 * sin(uTime * 26.0 + uPhaseOffset - vT * 6.5);

    vec3 col = mix(uColorTop, uColorTip, smoothstep(0.08, 0.92, vT));
    float gain = (0.85 + uFlamePower * 0.82) * pulse;
    float alpha = clamp(fresnel * nozzleFade * tipFade * uOpacityScale * (0.72 + uFlamePower * 0.28), 0.0, 1.0);

    if (alpha < 0.003) discard;
    gl_FragColor = vec4(col * gain, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const TAU = Math.PI * 2;
const vec = (x, y) => new THREE.Vector2(x, y);

function part(parent, name, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function cabin(hull, gold) {
  const port = new THREE.Group();
  port.name = 'porthole';
  port.position.set(0, .05, .562);
  port.rotation.x = -.05;
  hull.add(port);
  part(port, 'bezel', new THREE.TorusGeometry(.242, .048, 16, 48), gold);
  const rivets = new THREE.InstancedMesh(new THREE.SphereGeometry(.017, 10, 6), gold, 8);
  rivets.name = 'rivets';
  for (let i = 0; i < rivets.count; ++i) {
    const a = (i + .5) * TAU / rivets.count;
    rivets.setMatrixAt(i, new THREE.Matrix4().makeTranslation(.242 * Math.cos(a), .242 * Math.sin(a), .044));
  }
  port.add(rivets);

  // Sit just above the curved shell so the cream hull never covers the star field.
  part(port, 'cabin', new THREE.CircleGeometry(.225, 48), new THREE.MeshStandardMaterial({
    color: 0x0b1a44, emissive: 0x0a1b4d, emissiveIntensity: .60,
    roughness: .52, metalness: .08,
  }), 0, 0, .022);

  const shape = new THREE.Shape();
  for (let i = 0; i < 8; ++i) {
    const a = i * TAU / 8;
    const r = i % 2 ? .042 : .1;
    if (i === 0) shape.moveTo(r, 0);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const starGeo = new THREE.ExtrudeGeometry(shape, {
    depth: .026, bevelThickness: .016, bevelSize: .014, bevelSegments: 4,
  }).center();
  const star = part(port, 'cabin-star', starGeo, new THREE.MeshStandardMaterial({
    color: 0xfff5cc, emissive: 0xffdc78, emissiveIntensity: 1.4, roughness: .24, metalness: .15,
  }), 0, 0, .038);

  const glass = new THREE.SphereGeometry(.228, 32, 16, 0, TAU, 0, Math.PI * .46);
  glass.rotateX(Math.PI / 2).scale(1, 1, .42);
  part(port, 'glass', glass, new THREE.MeshPhysicalMaterial({
    color: 0x9cd9ff, emissive: 0x1e5494, emissiveIntensity: .2, roughness: .06, metalness: .02,
    transparent: true, opacity: .34, clearcoat: 1, clearcoatRoughness: .05,
    reflectivity: .92, depthWrite: false,
  }), 0, 0, .014);

  const shine = new THREE.MeshBasicMaterial({ transparent: true, opacity: .8, depthWrite: false });
  const glint = new THREE.SphereGeometry(.036, 12, 8).scale(1.45, .68, .32);
  part(port, 'glint', glint, shine, -.095, .088, .088).rotation.z = .62;
  part(port, 'glint-dot', new THREE.SphereGeometry(.015, 10, 8), shine, -.135, .036, .072);
  return star;
}

function exhaust(hull, name, radius, length, offset, top, tip, opacity, phase) {
  const points = [];
  for (let i = 0; i <= 20; ++i) {
    const t = i / 20;
    points.push(vec(radius * Math.sin(t ** .56 * Math.PI), -t * length));
  }
  const material = new THREE.ShaderMaterial({
    vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG,
    uniforms: {
      uTime: { value: 0 }, uFlamePower: { value: 0 }, uFlameStretch: { value: 1 },
      uPhaseOffset: { value: phase }, uOpacityScale: { value: opacity },
      uColorTop: { value: new THREE.Color(top) }, uColorTip: { value: new THREE.Color(tip) },
    },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
  });
  return part(hull, name, new THREE.LatheGeometry(points, 32), material, 0, offset);
}

// The body is modelled nose-up (+Y), with the porthole facing +Z. Paired
// inclined jets cancel lateral recoil during vertical and retro burns.
function maneuverJets(hull,metal) {
  const source = exhaust(hull,'rcs',.14,.94,0,0xe1ffff,0x369aff,1.25,1.7);
  const ports = new THREE.InstancedMesh(new THREE.CylinderGeometry(.048,.064,.078,14),metal,8);
  ports.name = 'maneuver-ports';
  hull.add(ports);
  const axis = new THREE.Vector3(0,-1,0), jets = [];
  function add(channel,sign,x,y,z,dx,dy,dz) {
    const plume = jets.length ? source.clone() : source;
    plume.name = 'jet-'+channel+'-'+jets.length;
    plume.position.set(x,y,z);
    const direction = new THREE.Vector3(dx,dy,dz).normalize();
    plume.quaternion.setFromUnitVectors(axis,direction);
    plume.updateMatrix();
    ports.setMatrixAt(jets.length,plume.matrix);
    plume.position.addScaledVector(direction,.028);
    if (plume !== source) hull.add(plume);
    jets.push({channel,sign,plume});
  }
  for (const sign of [-1,1]) {
    add('strafe',-sign,sign*.55,.14,.115,sign,0,0);
    add('lift',-1,sign*.412,.245,.389,sign*.69,0,.72);
    add('lift',1,sign*.412,.245,-.389,sign*.69,0,-.72);
    add('retro',1,sign*.545,-.19,.153,sign*.32,1,.04);
  }
  const uniforms = source.material.uniforms;
  uniforms.uFlamePower.value = .95;
  return (t,state) => {
    uniforms.uTime.value = t;
    for (const {channel,sign,plume} of jets) {
      const level = sign * (state[channel] ?? 0);
      plume.visible = level > .015;
      if (plume.visible) {
        const size = Math.min(1,Math.sqrt(level));
        plume.scale.set(.34+.29*size,.22+.53*size,.34+.29*size);
      }
    }
  };
}

// Contact points lie on a circle so that one radial offset seats all three
// soles on the sphere, including at the smaller polar world.
export const stance = Object.freeze({radius:1.19, sole:1.25+.028});

// In ship coordinates the cabin faces up (+Y). Three belly hardpoints open
// into a broad stance. The lower struts slide into the sleeves on touchdown.
function landingGear(parent,cream,coral,gold,metal) {
  const gear = new THREE.Group();
  gear.name = 'landing-gear';
  parent.add(gear);
  const batches = [];
  function batch(name,geometry,material) {
    const mesh = new THREE.InstancedMesh(geometry,material,3);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    gear.add(mesh);
    batches.push(mesh);
    return mesh;
  }
  const rod = batch('pistons',new THREE.CylinderGeometry(.036,.043,1,12),metal);
  const sleeve = batch('sleeves',new THREE.CylinderGeometry(.073,.06,1,16),cream);
  const collar = batch('gear-collars',new THREE.CylinderGeometry(.079,.079,.072,16),gold);
  const cushion = batch('shock-boots',new THREE.CylinderGeometry(.065,.116,.12,16),coral);
  const feet = batch('footpads',new THREE.CylinderGeometry(.142,.16,.056,24),metal);
  const trim = batch('pad-trim',new THREE.CylinderGeometry(.126,.14,.03,24),gold);
  const shade = new THREE.CircleGeometry(1,36);
  const tint = new Float32Array(shade.attributes.position.count*4);
  for (let i=0;i<tint.length;i+=4) {
    tint[i]=tint[i+1]=tint[i+2]=1;
    tint[i+3]=i===0?1:0;
  }
  shade.setAttribute('color',new THREE.BufferAttribute(tint,4));
  const shadow = part(gear,'contact-shadow',shade,new THREE.MeshBasicMaterial({
    color:0x021525,vertexColors:true,transparent:true,depthWrite:false,
  }));
  shadow.rotation.x = -Math.PI/2;
  shadow.scale.set(1.66,1.47,1);
  const pads=batch('pad-shadows',shade,shadow.material.clone());
  const footprint = Math.sqrt(stance.radius**2-.5**2);
  const pose = new THREE.Object3D(), axis = new THREE.Vector3(0,1,0);
  const root = new THREE.Vector3(), lower = new THREE.Vector3(), link = new THREE.Vector3();
  function place(mesh,i,start,along,size,length=1) {
    pose.position.copy(start).addScaledVector(link,along);
    pose.scale.set(size,size*length,size);
    pose.updateMatrix();
    mesh.setMatrixAt(i,pose.matrix);
  }
  let last = 0, lastCompression = 0, lastLevel = -1, onGround = false, changed = 0, from = 0;
  return (t,state) => {
    const extension = THREE.MathUtils.clamp(state.gear ?? 0,0,1);
    gear.visible = extension > .001;
    if (!gear.visible) {
      onGround = false;
      parent.position.y = last = lastCompression = from = 0;
      return;
    }
    if (Boolean(state.landed) !== onGround) {
      onGround = !onGround;
      from = lastCompression;
      changed = t;
    }
    // Closed-form damped response avoids frame-rate-dependent spring steps.
    const dt = Math.max(0,t-changed), rest = onGround ? .14 : 0;
    const compression = dt>1 ? rest : rest+(from-rest)*Math.exp(-9*dt)*(Math.cos(12*dt)+.75*Math.sin(12*dt));
    const level = state.groundWeight ?? 0;
    if (extension === last && lastCompression === compression && level === lastLevel) return;
    lastLevel=level;
    last = extension;
    lastCompression = compression;
    parent.position.y = -compression*extension;
    const size = Math.min(1,extension*2.5);
    const floor = -.28-.97*extension-parent.position.y;
    shadow.position.set(0,floor-.019,.08);
    shadow.material.opacity = extension**4*(.18+compression*1.8+.17*level);
    pads.visible = level>0;
    pads.material.opacity = .94*level;
    for (let i=0;i<3;i++) {
      const side = i-1;
      // Open enough room between the sleeves for both wheel tracks.
      root.set((.32+.15*extension)*side,-.28,side?-.2:.34);
      lower.set(footprint*side,floor,side?-.5:stance.radius);
      lower.x = THREE.MathUtils.lerp(root.x,lower.x,extension);
      lower.z = THREE.MathUtils.lerp(root.z,lower.z,extension);
      link.subVectors(lower,root);
      const length = link.length();
      pose.quaternion.setFromUnitVectors(axis,link.normalize());
      place(rod,i,root,length*.5,size,length/size);
      place(sleeve,i,root,length*.29,size,length*.58/size);
      place(collar,i,root,length*.57,size);
      pose.quaternion.identity();
      link.copy(axis);
      place(feet,i,lower,0,size);
      place(trim,i,lower,.04*size,size);
      place(cushion,i,lower,.107*size,size);
      pose.position.copy(lower);
      pose.position.y-=.024;
      pose.rotation.x=-Math.PI/2;
      pose.scale.setScalar(.34*size);
      pose.updateMatrix();
      pads.setMatrixAt(i,pose.matrix);
    }
    for (const batch of batches) batch.instanceMatrix.needsUpdate = true;
  };
}

export function createRocket() {
  const root = new THREE.Group();
  root.name = 'astra';
  const attitude = new THREE.Group();
  root.add(attitude);
  const hull = new THREE.Group();
  // The original portal model points up (+Y) with its window facing +Z.
  // Keep mesh coordinates intact and correct the art frame exactly once.
  hull.rotation.x = -Math.PI / 2;
  attitude.add(hull);

  const cream = new THREE.MeshPhysicalMaterial({
    color: 0xfbf5ea, roughness: .4, metalness: .03, clearcoat: .32, clearcoatRoughness: .28,
  });
  const coral = new THREE.MeshPhysicalMaterial({
    color: 0xf2645e, roughness: .38, metalness: .03, clearcoat: .36, clearcoatRoughness: .26,
  });
  const gold = new THREE.MeshPhysicalMaterial({
    color: 0xecc368, roughness: .3, metalness: .58, clearcoat: .35, clearcoatRoughness: .22,
  });

  const seam = .14;
  const r = .55 * Math.cos(seam);
  const y = .35 + .55 * Math.sin(seam);
  const belly = new THREE.CubicBezierCurve(
    vec(.275, -.68), vec(.615, -.57), vec(.598, .0467), vec(r, y),
  );
  const profile=[vec(0,-.68),...belly.getPoints(30)];
  const shell=part(hull,'hull',new THREE.LatheGeometry(profile,64),cream);
  // Remove just the aft sector between the cargo sill and the gold collar.
  // Keep both immutable index buffers, including the original flight mesh.
  const skin=shell.geometry, cut=skin.clone(), panels=[];
  for(let i=0;i<64;i++) for(let j=0;j<profile.length-1;j++) {
    if(i>=22 && i<42 && profile[j].y>-.41) continue;
    const start=6*(i*(profile.length-1)+j);
    panels.push(...skin.index.array.subarray(start,start+6));
  }
  cut.setIndex(panels);
  const lining=part(hull,'cargo-lining',cut,new THREE.MeshStandardMaterial({
    color:0x172942,roughness:.78,side:THREE.BackSide,
  }));
  lining.visible=false;
  const dome = [];
  for (let i = 0; i <= 24; ++i) {
    const a = seam + i / 24 * (Math.PI / 2 - seam);
    dome.push(vec(i === 24 ? 0 : .55 * Math.cos(a) + .0025, .35 + .55 * Math.sin(a)));
  }
  part(hull, 'red-dome', new THREE.LatheGeometry(dome, 64), coral);
  part(hull, 'collar', new THREE.TorusGeometry(r + .009, .028, 14, 64), gold, 0, y).rotation.x = Math.PI / 2;
  part(hull, 'tail-ring', new THREE.TorusGeometry(.292, .03, 14, 48), gold, 0, -.665).rotation.x = Math.PI / 2;

  const star = cabin(hull, gold);
  const blushGeo = new THREE.SphereGeometry(.068, 18, 12).scale(1.28, .72, .16);
  const blush = new THREE.MeshPhysicalMaterial({
    color: 0xff9ea6, emissive: 0xff7b89, emissiveIntensity: .14, roughness: .58,
    clearcoat: .18, clearcoatRoughness: .4, transparent: true, opacity: .76,
  });
  const cheek = belly.getPoint(.54), tangent = belly.getTangent(.54);
  for (const side of [-1, 1]) {
    const az = side * .54;
    const patch = part(hull, 'blush', blushGeo, blush, Math.sin(az) * (cheek.x + .002),
      cheek.y, Math.cos(az) * (cheek.x + .002));
    patch.rotation.set(Math.atan2(-tangent.x, tangent.y), az, -side * .12, 'YXZ');
  }

  const finShape = new THREE.Shape();
  finShape.moveTo(.32, -.14);
  finShape.bezierCurveTo(.65, -.17, .88, -.39, .84, -.66);
  finShape.bezierCurveTo(.81, -.82, .64, -.86, .52, -.78);
  finShape.bezierCurveTo(.41, -.70, .33, -.60, .22, -.56);
  finShape.lineTo(.22, -.16);
  finShape.closePath();
  const fin = new THREE.ExtrudeGeometry(finShape, {
    depth: .044, bevelThickness: .082, bevelSize: .07, bevelSegments: 7, curveSegments: 14,
  }).translate(0, 0, -.022);
  const hinge=new THREE.Group();
  hinge.name='aft-hinge';
  hinge.position.set(0,.42,-.605);
  hull.add(hinge);
  for (let i = 0; i < 3; ++i) {
    const wing=part(i?hull:hinge,'fin',fin,coral);
    if(!i) wing.position.copy(hinge.position).negate();
    wing.rotation.y = Math.PI / 2 + i * TAU / 3;
  }
  const aft=hinge.children[0];
  function hatch(open) {
    lining.visible=open>0;
    shell.geometry=open>0?cut:skin;
    hinge.rotation.x=open;
  }

  const nozzle = new THREE.LatheGeometry([
    vec(.185, -.74), vec(.235, -.885), vec(.268, -.885), vec(.285, -.855),
    vec(.275, -.8), vec(.22, -.69), vec(.19, -.66),
  ], 48);
  const metal = new THREE.MeshPhysicalMaterial({
    color: 0x454e63, metalness: .62, roughness: .34, clearcoat: .25, clearcoatRoughness: .3,
  });
  part(hull, 'nozzle', nozzle, metal);
  const jets = maneuverJets(hull,metal);
  const gear = landingGear(attitude,cream,coral,gold,metal);
  const ember = new THREE.MeshBasicMaterial({ color: 0xffc27a });
  part(hull, 'ember', new THREE.CircleGeometry(.215, 32), ember, 0, -.785).rotation.x = Math.PI / 2;
  const flames = [
    exhaust(hull, 'outer-flame', .255, .8, -.80, 0xffaa64, 0xf25b4e, .92, 0),
    exhaust(hull, 'inner-flame', .155, .55, -.79, 0xfffce0, 0xffd466, 1.25, 2.4),
  ];
  const light = new THREE.PointLight(0xff9f5a, 0, 2.1, 2);
  light.name = 'nozzle-light';
  light.position.set(0, -1.04, .16);
  hull.add(light);
  const nozzleAnchor = new THREE.Group();
  nozzleAnchor.name = 'nozzle-anchor';
  nozzleAnchor.position.y = -.885;
  hull.add(nozzleAnchor);

  function update(t, state = {},load=1) {
    const {throttle=0, cruise=0, angularVelocity, scan=false} = state;
    jets(t,state);
    gear(t,state);
    // Fold the aft stabiliser against the outside of its carrier. Restoring
    // the flight transform preserves the original silhouette on take-off.
    const folded=THREE.MathUtils.smoothstep(state.groundWeight??0,.1,.99)*THREE.MathUtils.smoothstep(state.gear??0,.1,.99);
    aft.position.set(0,-.42+.327*folded,.605-.603*folded);
    aft.scale.set(1-.651*folded,1-.266*folded,1);
    // Keep the original flying attitude out in space. As the legs extend
    // the tail rotates between them, independently of the pilot's aim.
    hull.rotation.x = ((state.groundWeight ?? 0)-1)*Math.PI/2;
    const pitch = angularVelocity?.[0] ?? 0, yaw = -(angularVelocity?.[1] ?? 0), roll = -(angularVelocity?.[2] ?? 0);
    // Cosmetic banking stays independent of the physics pose on root.
    const bank = 1-THREE.MathUtils.clamp(state.gear ?? 0,0,1);
    attitude.rotation.set(.045 * pitch * bank, -.045 * yaw * bank, (-.13 * yaw - .08 * roll)*bank, 'YXZ');
    star.rotation.z = Math.sin(t * 2.1) * .25;
    star.position.y = Math.sin(t * 3) * .012;
    const pulse = scan ? .5 + .5 * Math.sin(t * 7) : 0;
    star.scale.setScalar(1 + .16 * pulse);
    star.material.emissiveIntensity = 1.4 + pulse * 1.15;

    // A negative throttle is reverse thrust. The aft engine stays dark.
    const power = THREE.MathUtils.clamp(throttle, 0, 1)*load;
    const flicker = .9 + .1 * Math.sin(t * 28);
    for (const flame of flames) {
      flame.visible = power > 0;
      const u = flame.material.uniforms;
      u.uTime.value = t;
      u.uFlamePower.value = power;
      u.uFlameStretch.value = (.33 + power * (1.12 + .63*cruise + .05*Math.sin(t*22))) * (flame === flames[0] ? 1 : .95);
    }
    // Point-light range and inverse-square intensity are world units,
    // independent of the model's scale change at the terrain handoff.
    light.distance = 2.1 * root.scale.x;
    light.intensity = (.38 + .24*cruise) * power * flicker * root.scale.x**2;
    flames[0].material.uniforms.uColorTop.value.setRGB(1-.72*cruise,.42+.26*cruise,.13+.87*cruise);
    flames[0].material.uniforms.uColorTip.value.setRGB(.89-.78*cruise,.10+.29*cruise,.08+.92*cruise);
    ember.color.setRGB(.035 + power * .965, .025 + power * .875, .036 + power * .6);
  }

  function dispose() {
    const resources = new Set([cut,skin]);
    root.traverse(object => {
      if (object.isMesh) {
        resources.add(object.geometry);
        resources.add(object.material);
      }
      if (object.isInstancedMesh || object.isLight) resources.add(object);
    });
    root.removeFromParent();
    for (const resource of resources) resource.dispose();
    root.clear();
  }

  update(0);
  return { root, nozzleAnchor, update, hatch, dispose };
}
