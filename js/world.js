// Builds the persistent 3D set (location, props, actors, lights) from plain data.
import * as THREE from 'three';
import { kelvinRGB } from './lens.js';

const D2R = Math.PI / 180;

// ---------- prop library (proxy geometry, metres) ----------
export const PROP_LIBRARY = {
  // furniture
  table: { name: 'Table', size: [1.6, 0.9, 0.76], color: '#8a5a3b' },
  desk: { name: 'Desk', size: [1.4, 0.7, 0.76], color: '#6b4a2f' },
  chair: { name: 'Chair', size: [0.48, 0.5, 0.92], color: '#7a4e2d', seat: 0.46 },
  armchair: { name: 'Armchair', size: [0.85, 0.85, 0.95], color: '#7d2e2e', seat: 0.44 },
  sofa: { name: 'Sofa', size: [2.1, 0.9, 0.85], color: '#5b6b4a', seat: 0.44 },
  bed: { name: 'Bed', size: [1.6, 2.05, 0.6], color: '#d8d2c4' },
  cabinet: { name: 'Cabinet / wardrobe', size: [1.2, 0.55, 2.0], color: '#5e3c24' },
  shelf: { name: 'Bookshelf', size: [1.0, 0.35, 2.0], color: '#6a4529' },
  counter: { name: 'Counter / bar', size: [2.4, 0.65, 1.05], color: '#4c3a2c' },
  rug: { name: 'Rug', size: [2.4, 1.7, 0.02], color: '#8c3b2b' },
  lamp: { name: 'Floor lamp', size: [0.4, 0.4, 1.6], color: '#d9b26a', light: true },
  tablelamp: { name: 'Table lamp', size: [0.3, 0.3, 0.5], color: '#e2c27a', light: true },
  mirror: { name: 'Mirror / painting', size: [0.9, 0.05, 1.2], color: '#9bb3c4', wallMount: 1.0 },
  plant: { name: 'Potted plant', size: [0.6, 0.6, 1.3], color: '#3f6b35' },
  box: { name: 'Generic box', size: [0.6, 0.6, 0.6], color: '#9a9a9a' },
  // architecture
  column: { name: 'Column / pillar', size: [0.5, 0.5, 3.2], color: '#cfc6b4' },
  wall: { name: 'Wall segment', size: [3, 0.25, 3], color: '#bfb6a5' },
  arch: { name: 'Arch / gateway', size: [2.4, 0.6, 3.4], color: '#c8b48e' },
  stairs: { name: 'Stairs (ascending away)', size: [1.2, 3.0, 1.8], color: '#a39a8a' },
  platform: { name: 'Platform / dais', size: [3, 2, 0.4], color: '#a69c8a' },
  fireplace: { name: 'Fireplace', size: [1.6, 0.5, 1.3], color: '#8f8577', light: true },
  // exterior
  building: { name: 'Building block', size: [8, 8, 9], color: '#b9a98f' },
  tree: { name: 'Tree', size: [3, 3, 6], color: '#3b5e2c' },
  palm: { name: 'Palm tree', size: [2.5, 2.5, 7], color: '#4f7a33' },
  rock: { name: 'Rock / boulder', size: [1.5, 1.2, 1.0], color: '#8d8172' },
  car: { name: 'Car', size: [1.8, 4.4, 1.45], color: '#2c3e50' },
  cart: { name: 'Cart / wagon', size: [1.4, 2.4, 1.2], color: '#6d4c2f' },
  lamppost: { name: 'Street lamp', size: [0.3, 0.3, 4.2], color: '#333333', light: true },
  fountain: { name: 'Fountain / well', size: [2.5, 2.5, 1.0], color: '#b7ad9a' },
  fence: { name: 'Fence / railing', size: [3, 0.1, 1.1], color: '#5a4632' },
  dune: { name: 'Dune / mound', size: [10, 8, 2.5], color: '#d6b98a' },
  tent: { name: 'Tent / awning', size: [3, 3, 2.6], color: '#c9a66b' },
};

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.0, ...extra });
}
function boxAt(w, h, d, x, y, z, m) {
  const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  g.position.set(x, y, z);
  return g;
}

function sm(mesh, sx, sy, sz, y) { mesh.scale.set(sx, sy, sz); mesh.position.y = y; return mesh; }

// Builds a proxy prop. Sizes: w = x extent, d = z extent, h = height. Origin at floor centre.
export function buildProp(p) {
  const def = PROP_LIBRARY[p.type] || PROP_LIBRARY.box;
  const [w, d, h] = [p.w ?? def.size[0], p.d ?? def.size[1], p.h ?? def.size[2]];
  const m = mat(p.color || def.color);
  const dark = mat(new THREE.Color(p.color || def.color).multiplyScalar(0.6));
  const g = new THREE.Group();
  const t = p.type;
  if (t === 'table' || t === 'desk') {
    g.add(boxAt(w, 0.05, d, 0, h - 0.025, 0, m));
    const lx = w / 2 - 0.06, lz = d / 2 - 0.06;
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.add(boxAt(0.06, h - 0.05, 0.06, sx * lx, (h - 0.05) / 2, sz * lz, dark));
    if (t === 'desk') g.add(boxAt(w * 0.35, h * 0.8, d * 0.9, w * 0.3, h * 0.4, 0, dark));
  } else if (t === 'chair') {
    const s = def.seat;
    g.add(boxAt(w, 0.05, d, 0, s, 0, m));
    g.add(boxAt(w, h - s, 0.05, 0, s + (h - s) / 2, -d / 2 + 0.025, m));
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.add(boxAt(0.04, s, 0.04, sx * (w / 2 - 0.03), s / 2, sz * (d / 2 - 0.03), dark));
  } else if (t === 'armchair' || t === 'sofa') {
    const s = def.seat;
    g.add(boxAt(w, s, d, 0, s / 2, 0.05, m));
    g.add(boxAt(w, h, 0.22, 0, h / 2, -d / 2 + 0.11, m));
    g.add(boxAt(0.18, s + 0.2, d, -w / 2 + 0.09, (s + 0.2) / 2, 0, dark));
    g.add(boxAt(0.18, s + 0.2, d, w / 2 - 0.09, (s + 0.2) / 2, 0, dark));
  } else if (t === 'bed') {
    g.add(boxAt(w, h * 0.55, d, 0, h * 0.275, 0, dark));
    g.add(boxAt(w * 0.98, h * 0.3, d * 0.98, 0, h * 0.7, 0, m));
    g.add(boxAt(w, 1.1, 0.08, 0, 0.55, -d / 2, dark));
    g.add(boxAt(w * 0.35, 0.12, 0.4, -w * 0.22, h * 0.92, -d / 2 + 0.3, mat('#ffffff')));
    g.add(boxAt(w * 0.35, 0.12, 0.4, w * 0.22, h * 0.92, -d / 2 + 0.3, mat('#ffffff')));
  } else if (t === 'shelf') {
    g.add(boxAt(w, h, 0.03, 0, h / 2, -d / 2 + 0.015, dark));
    g.add(boxAt(0.03, h, d, -w / 2, h / 2, 0, m)); g.add(boxAt(0.03, h, d, w / 2, h / 2, 0, m));
    for (let i = 0; i <= 5; i++) g.add(boxAt(w, 0.03, d, 0, (h / 5) * i, 0, m));
  } else if (t === 'rug') {
    g.add(boxAt(w, Math.max(h, 0.01), d, 0, 0.006, 0, m));
  } else if (t === 'lamp') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 16), dark).translateY(0.02));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, h - 0.3, 8), dark).translateY((h - 0.3) / 2));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(w * 0.3, w * 0.5, 0.32, 20, 1, true), mat(def.color, { emissive: '#ffcc88', emissiveIntensity: 0.6, side: THREE.DoubleSide })).translateY(h - 0.16));
  } else if (t === 'tablelamp') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, h * 0.55, 12), dark).translateY(h * 0.275));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(w * 0.3, w * 0.5, h * 0.45, 16, 1, true), mat(def.color, { emissive: '#ffcc88', emissiveIntensity: 0.6, side: THREE.DoubleSide })).translateY(h * 0.77));
  } else if (t === 'mirror') {
    const y = (p.y ?? def.wallMount) + h / 2;
    g.add(boxAt(w, h, d, 0, y, 0, dark));
    g.add(boxAt(w * 0.88, h * 0.88, d + 0.01, 0, y, 0, m));
  } else if (t === 'plant') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(w * 0.3, w * 0.22, 0.4, 14), mat('#8a5236')).translateY(0.2));
    g.add(sm(new THREE.Mesh(new THREE.SphereGeometry(w * 0.5, 14, 10), m), 1, (h - 0.4) / w, 1, 0.4 + (h - 0.4) / 2));
  } else if (t === 'column') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, h - 0.3, 20), m).translateY(h / 2));
    g.add(boxAt(w * 1.3, 0.15, d * 1.3, 0, 0.075, 0, dark)); g.add(boxAt(w * 1.3, 0.15, d * 1.3, 0, h - 0.075, 0, dark));
  } else if (t === 'arch') {
    const sh = new THREE.Shape();
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h); sh.lineTo(-w / 2, h); sh.lineTo(-w / 2, 0);
    const ow = w * 0.6, oh = h * 0.78, r = ow / 2;
    const hole = new THREE.Path();
    hole.moveTo(-ow / 2, 0); hole.lineTo(-ow / 2, oh - r); hole.absarc(0, oh - r, r, Math.PI, 0, true); hole.lineTo(ow / 2, 0); hole.lineTo(-ow / 2, 0);
    sh.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false });
    geo.translate(0, 0, -d / 2);
    g.add(new THREE.Mesh(geo, m));
  } else if (t === 'stairs') {
    const n = Math.max(3, Math.round(h / 0.18));
    for (let i = 0; i < n; i++) {
      const sh = (h / n) * (i + 1), sd = d / n;
      g.add(boxAt(w, sh, sd, 0, sh / 2, d / 2 - sd * (i + 0.5), m));
    }
  } else if (t === 'fireplace') {
    g.add(boxAt(w, h, d, 0, h / 2, 0, m));
    g.add(boxAt(w * 0.55, h * 0.5, 0.05, 0, h * 0.25, d / 2, mat('#1a1a1a', { emissive: '#ff6a1a', emissiveIntensity: 0.5 })));
    g.add(boxAt(w * 1.1, 0.08, d * 1.2, 0, h, 0, dark));
  } else if (t === 'building') {
    g.add(boxAt(w, h, d, 0, h / 2, 0, m));
    const floors = Math.max(1, Math.round(h / 3));
    const win = mat('#2b3440');
    for (let f = 0; f < floors; f++) for (let i = -1; i <= 1; i++) {
      const y = 1.6 + f * 3;
      if (y + 1 > h) continue;
      g.add(boxAt(w * 0.14, 1.3, 0.04, i * w * 0.3, y, d / 2 + 0.01, win));
    }
    g.add(boxAt(1.2, 2.3, 0.05, 0, 1.15, d / 2 + 0.02, dark));
  } else if (t === 'tree' || t === 'palm') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, h * 0.65, 10), mat('#5a4030')).translateY(h * 0.325));
    if (t === 'tree') g.add(sm(new THREE.Mesh(new THREE.SphereGeometry(w / 2, 16, 12), m), 1, (h * 0.55) / w, 1, h * 0.68));
    else for (let i = 0; i < 7; i++) {
      const leaf = boxAt(w * 0.5, 0.04, 0.35, w * 0.25, 0, 0, m);
      const pivot = new THREE.Group(); pivot.position.y = h * 0.65; pivot.rotation.y = (i / 7) * Math.PI * 2; leaf.rotation.z = -0.4; pivot.add(leaf); g.add(pivot);
    }
  } else if (t === 'rock') {
    g.add(sm(new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), m), w, h * 1.6, d, h * 0.45));
  } else if (t === 'car') {
    g.add(boxAt(w, h * 0.5, d, 0, h * 0.35, 0, m));
    g.add(boxAt(w * 0.9, h * 0.38, d * 0.5, 0, h * 0.78, -d * 0.05, mat('#223')));
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 16), mat('#111'));
      wh.rotation.z = Math.PI / 2; wh.position.set(sx * (w / 2 - 0.1), 0.33, sz * d * 0.32); g.add(wh);
    }
  } else if (t === 'cart') {
    g.add(boxAt(w, h * 0.45, d, 0, h * 0.6, 0, m));
    for (const sx of [1, -1]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 16), dark); wh.rotation.z = Math.PI / 2; wh.position.set(sx * (w / 2 + 0.05), 0.45, 0); g.add(wh); }
  } else if (t === 'lamppost') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, h, 10), m).translateY(h / 2));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), mat('#ffe9b0', { emissive: '#ffd27a', emissiveIntensity: 0.8 })).translateY(h));
  } else if (t === 'fountain') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, h * 0.6, 24), m).translateY(h * 0.3));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(w / 2 - 0.15, w / 2 - 0.15, 0.05, 24), mat('#5f8aa6')).translateY(h * 0.6));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, h, 12), m).translateY(h / 2));
  } else if (t === 'fence') {
    g.add(boxAt(w, 0.06, d, 0, h, 0, m)); g.add(boxAt(w, 0.06, d, 0, h * 0.5, 0, m));
    const n = Math.max(2, Math.round(w / 0.5));
    for (let i = 0; i <= n; i++) g.add(boxAt(0.06, h, d, -w / 2 + (w / n) * i, h / 2, 0, m));
  } else if (t === 'dune') {
    g.add(sm(new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), m), w, h * 2, d, 0));
  } else if (t === 'tent') {
    const geo = new THREE.ConeGeometry(Math.max(w, d) * 0.7, h, 4, 1);
    geo.rotateY(Math.PI / 4);
    g.add(new THREE.Mesh(geo, m).translateY(h / 2));
  } else {
    g.add(boxAt(w, h, d, 0, h / 2, 0, m));
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ---------- actor mannequin ----------
export const POSES = { stand: 'Standing', walk: 'Walking', run: 'Running', sit: 'Sitting', kneel: 'Kneeling', lie: 'Lying down' };
export const GESTURES = { neutral: 'Arms relaxed', point: 'Pointing forward', raise: 'Hand raised', cross: 'Arms crossed', hips: 'Hands on hips', reach: 'Reaching forward', face: 'Hands to face', phone: 'Holding object at chest' };
export const EXPRESSIONS = ['neutral', 'calm', 'smiling', 'laughing', 'serious', 'worried', 'sad', 'angry', 'surprised', 'fearful', 'thoughtful', 'determined'];

function limb(len, rad, m) {
  const geo = new THREE.CapsuleGeometry(rad, Math.max(0.01, len - rad * 2), 4, 10);
  geo.translate(0, -len / 2, 0);
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  return mesh;
}

export function buildActor(char, st) {
  const H = char.height || 1.75;
  const body = mat(char.color || '#c0603a');
  const skin = mat(char.skin || '#d7a98a');
  const dark = mat(new THREE.Color(char.color || '#c0603a').multiplyScalar(0.55));
  const root = new THREE.Group();
  const hipH = H * 0.53, thigh = H * 0.245, shin = H * 0.255, torsoL = H * 0.29, upper = H * 0.17, fore = H * 0.16, headR = H * 0.065;
  const hips = new THREE.Group(); hips.position.y = hipH; root.add(hips);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(H * 0.09, torsoL - H * 0.09, 4, 12), body);
  torso.scale.set(1.15, 1, 0.7); torso.position.y = torsoL / 2 + 0.02; torso.castShadow = true; hips.add(torso);
  const neck = new THREE.Group(); neck.position.y = torsoL + H * 0.04; hips.add(neck);
  const head = new THREE.Group(); neck.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(headR, 18, 14), skin); skull.scale.set(0.9, 1.1, 1); skull.position.y = headR; skull.castShadow = true; head.add(skull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(headR * 0.18, headR * 0.45, 8), skin); nose.rotation.x = Math.PI / 2; nose.position.set(0, headR * 0.95, headR * 0.95); head.add(nose);
  for (const sx of [-1, 1]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.13, 8, 6), mat('#111111')); eye.position.set(sx * headR * 0.36, headR * 1.15, headR * 0.86); head.add(eye); }
  const hair = new THREE.Mesh(new THREE.SphereGeometry(headR * 1.04, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(char.hair || '#2a1d14')); hair.position.y = headR * 1.08; hair.rotation.x = -0.35; head.add(hair);
  const mkLeg = sx => {
    const hip = new THREE.Group(); hip.position.set(sx * H * 0.055, 0, 0); hips.add(hip);
    hip.add(limb(thigh, H * 0.045, dark));
    const knee = new THREE.Group(); knee.position.y = -thigh; hip.add(knee);
    knee.add(limb(shin, H * 0.038, dark));
    const foot = boxAt(H * 0.06, H * 0.035, H * 0.15, 0, -shin, H * 0.04, mat('#222')); knee.add(foot);
    return { hip, knee };
  };
  const mkArm = sx => {
    const sh = new THREE.Group(); sh.position.set(sx * H * 0.12, torsoL - H * 0.02, 0); hips.add(sh);
    sh.add(limb(upper, H * 0.032, body));
    const el = new THREE.Group(); el.position.y = -upper; sh.add(el);
    el.add(limb(fore, H * 0.028, skin));
    return { sh, el };
  };
  const L = mkLeg(1), R = mkLeg(-1), LA = mkArm(1), RA = mkArm(-1);
  const j = { root, hips, neck, head, L, R, LA, RA, H, hipH, thigh, shin, torsoL };
  root.userData.joints = j;
  applyPose(root, st);
  return root;
}

export function applyPose(root, st = {}) {
  const j = root.userData.joints; if (!j) return;
  const { H, hipH, thigh, shin } = j;
  for (const o of [j.hips, j.neck, j.head, j.L.hip, j.L.knee, j.R.hip, j.R.knee, j.LA.sh, j.LA.el, j.RA.sh, j.RA.el]) o.rotation.set(0, 0, 0);
  j.hips.position.set(0, hipH, 0);
  j.LA.sh.rotation.z = 0.08; j.RA.sh.rotation.z = -0.08;
  const pose = st.pose || 'stand';
  if (pose === 'walk' || pose === 'run') {
    const a = pose === 'run' ? 0.7 : 0.4;
    j.L.hip.rotation.x = -a; j.R.hip.rotation.x = a * 0.8; j.R.knee.rotation.x = a * 0.9;
    j.L.knee.rotation.x = 0.15;
    j.LA.sh.rotation.x = a * 0.8; j.RA.sh.rotation.x = -a * 0.8; j.LA.el.rotation.x = -0.3; j.RA.el.rotation.x = -0.3;
    if (pose === 'run') { j.hips.rotation.x = 0.15; j.LA.el.rotation.x = -1.2; j.RA.el.rotation.x = -1.2; }
    j.hips.position.y = hipH - 0.02;
  } else if (pose === 'sit') {
    const seat = st.seat ?? 0.46;
    j.hips.position.y = seat + 0.04;
    j.L.hip.rotation.x = -Math.PI / 2; j.R.hip.rotation.x = -Math.PI / 2;
    j.L.knee.rotation.x = Math.PI / 2; j.R.knee.rotation.x = Math.PI / 2;
    j.LA.sh.rotation.x = -0.5; j.RA.sh.rotation.x = -0.5; j.LA.el.rotation.x = -0.7; j.RA.el.rotation.x = -0.7;
  } else if (pose === 'kneel') {
    j.hips.position.y = shin + 0.05;
    j.L.hip.rotation.x = -Math.PI / 2; j.L.knee.rotation.x = Math.PI / 2;
    j.R.hip.rotation.x = 0; j.R.knee.rotation.x = Math.PI / 2;
  } else if (pose === 'lie') {
    j.hips.position.set(0, 0.12, 0);
    j.hips.rotation.x = -Math.PI / 2;
  }
  const g = st.gesture || 'neutral';
  if (pose !== 'walk' && pose !== 'run') {
    const arm = (A, sx) => ({ sh: (x, y, z) => A.sh.rotation.set(x, y * sx, z * sx), el: (x, y, z) => A.el.rotation.set(x, y * sx, z * sx) });
    const Lf = arm(j.LA, 1), Rt = arm(j.RA, -1);
    if (g === 'point') { Rt.sh(-1.5, 0, 0); }
    else if (g === 'raise') { Rt.sh(-2.7, 0, -0.1); Rt.el(-0.25, 0, 0); }
    else if (g === 'cross') { for (const a of [Lf, Rt]) { a.sh(-0.35, -1.15, 0.12); a.el(-1.6, 0, 0); } }
    else if (g === 'hips') { for (const a of [Lf, Rt]) { a.sh(0, 0, 0.6); a.el(0, 0, -1.7); } }
    else if (g === 'reach') { Lf.sh(-1.3, 0, 0); Rt.sh(-1.3, 0, 0); }
    else if (g === 'face') { for (const a of [Lf, Rt]) { a.sh(-0.7, -0.35, 0.15); a.el(-2.3, 0, 0); } }
    else if (g === 'phone') { Rt.sh(-0.3, -0.35, 0); Rt.el(-1.45, 0, 0); }
  }
  // head look (yaw/pitch in actor local frame, radians)
  j.neck.rotation.y = st.headYaw || 0;
  j.neck.rotation.x = -(st.headPitch || 0);
}

// ---------- the world ----------
export class World {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#20242b');
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.locGroup = new THREE.Group(); this.root.add(this.locGroup);
    this.propGroup = new THREE.Group(); this.root.add(this.propGroup);
    this.actorGroup = new THREE.Group(); this.root.add(this.actorGroup);
    this.helperGroup = new THREE.Group(); this.scene.add(this.helperGroup);
    this.objects = new Map();
    this.hemi = new THREE.HemisphereLight('#bcd2ff', '#6b5a48', 0.6); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.practicals = new THREE.Group(); this.scene.add(this.practicals);
    this.loc = null;
  }

  clearGroup(g) {
    while (g.children.length) {
      const c = g.children.pop();
      c.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); });
      for (const [k, v] of this.objects) if (v === c) this.objects.delete(k);
    }
  }

  setLocation(loc) {
    this.loc = loc;
    this.clearGroup(this.locGroup);
    if (!loc) return;
    const { w, d, h } = loc.dims;
    const exterior = loc.kind === 'exterior';
    const floorMat = mat(loc.floorColor || (exterior ? '#a08f72' : '#7b6a58'));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    floor.userData = { kind: 'floor', label: exterior ? 'ground' : 'floor', seg: exterior ? '#806040' : '#504030' };
    this.locGroup.add(floor);
    this.floor = floor;
    if (loc.planImage && loc.showPlan) {
      const tex = new THREE.TextureLoader().load(loc.planImage);
      tex.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false }));
      pm.rotation.x = -Math.PI / 2; pm.position.y = 0.004; pm.userData = { kind: 'plan', helper: true };
      this.locGroup.add(pm);
    }
    if (exterior) {
      // large surrounding ground so far views don't reveal the edge
      const outer = new THREE.Mesh(new THREE.PlaneGeometry(w * 6, d * 6), mat(new THREE.Color(loc.floorColor || '#a08f72').multiplyScalar(0.9)));
      outer.rotation.x = -Math.PI / 2; outer.position.y = -0.01; outer.receiveShadow = true;
      outer.userData = { kind: 'floor', label: 'ground', seg: '#806040' };
      this.locGroup.add(outer);
      this.scene.background = new THREE.Color(loc.skyColor || '#9cc0e0');
    } else {
      this.scene.background = new THREE.Color('#20242b');
      const t = 0.15;
      const walls = loc.walls || {};
      const defs = { N: { len: w, pos: [0, 0, -d / 2 - t / 2], rot: 0 }, S: { len: w, pos: [0, 0, d / 2 + t / 2], rot: Math.PI }, W: { len: d, pos: [-w / 2 - t / 2, 0, 0], rot: Math.PI / 2 }, E: { len: d, pos: [w / 2 + t / 2, 0, 0], rot: -Math.PI / 2 } };
      for (const [side, df] of Object.entries(defs)) {
        const wd = walls[side] || {};
        if (wd.open) continue;
        const sh = new THREE.Shape();
        sh.moveTo(-df.len / 2 - t, 0); sh.lineTo(df.len / 2 + t, 0); sh.lineTo(df.len / 2 + t, h); sh.lineTo(-df.len / 2 - t, h); sh.lineTo(-df.len / 2 - t, 0);
        const ops = (loc.openings || []).filter(o => o.wall === side);
        for (const o of ops) {
          // offset is along the wall as seen from inside facing it: left (-) → right (+)
          const cx = o.offset || 0, ow = o.width || 1, sill = o.type === 'door' ? 0 : (o.sill ?? 0.9), oh = o.height || (o.type === 'door' ? 2.1 : 1.3);
          const hp = new THREE.Path();
          hp.moveTo(cx - ow / 2, sill); hp.lineTo(cx + ow / 2, sill); hp.lineTo(cx + ow / 2, Math.min(sill + oh, h - 0.05)); hp.lineTo(cx - ow / 2, Math.min(sill + oh, h - 0.05)); hp.lineTo(cx - ow / 2, sill);
          sh.holes.push(hp);
        }
        const geo = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false });
        geo.translate(0, 0, -t / 2);
        const wallMat = mat(wd.color || loc.wallColor || '#cdbfa8');
        if (wd.unknown) { wallMat.color.multiplyScalar(0.85); }
        const mesh = new THREE.Mesh(geo, wallMat);
        // local +z of the wall faces into the room
        const grp = new THREE.Group();
        grp.position.set(...df.pos); grp.rotation.y = df.rot;
        grp.userData.wallSide = side;
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.userData = { kind: 'wall', label: `${side} wall`, side, seg: '#9a9080' };
        grp.add(mesh);
        for (const o of ops) {
          const cx = (o.offset || 0), ow = o.width || 1;
          if (o.type === 'window') {
            const sill = o.sill ?? 0.9, oh = o.height || 1.3;
            const glass = new THREE.Mesh(new THREE.PlaneGeometry(ow, Math.min(oh, h - sill - 0.05)), new THREE.MeshStandardMaterial({ color: '#cfe6ff', emissive: '#cfe6ff', emissiveIntensity: 0.35, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
            glass.position.set(cx, sill + Math.min(oh, h - sill - 0.05) / 2, 0);
            glass.userData = { kind: 'opening', label: o.label || 'window', id: o.id, seg: '#80c0ff' };
            grp.add(glass);
            const fm = mat(o.color || '#e8e2d6');
            grp.add(boxAt(ow + 0.1, 0.06, t + 0.06, cx, sill, 0, fm));
            grp.add(boxAt(0.05, Math.min(oh, h - sill - 0.05), t * 0.6, cx, sill + Math.min(oh, h - sill - 0.05) / 2, 0, fm));
          } else {
            const oh = o.height || 2.1;
            const leaf = boxAt(ow * 0.96, oh * 0.98, 0.05, cx, oh * 0.49, 0, mat(o.color || '#5a3a22'));
            leaf.userData = { kind: 'opening', label: o.label || 'door', id: o.id, seg: '#c06030' };
            if (!o.isOpen) grp.add(leaf);
            grp.add(boxAt(ow + 0.12, 0.08, t + 0.04, cx, oh, 0, mat('#4a3020')));
          }
        }
        this.locGroup.add(grp);
      }
      const ceil = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.3, d + 0.3), mat(loc.ceilingColor || '#e8e2d6', { side: THREE.DoubleSide }));
      ceil.rotation.x = Math.PI / 2; ceil.position.y = h;
      ceil.userData = { kind: 'ceiling', label: 'ceiling', seg: '#d0d0d0', ceiling: true };
      this.locGroup.add(ceil);
      this.ceiling = ceil;
    }
    this.setProps(loc.props || [], 'loc');
    this.setLighting(loc.lighting || {});
  }

  setProps(props, owner) {
    if (owner === 'loc') { this.clearGroup(this.propGroup); this.locProps = props; }
    else {
      for (const c of [...this.propGroup.children]) if (c.userData.owner === 'scene') { this.propGroup.remove(c); this.objects.delete(c.userData.id); }
    }
    for (const p of props) {
      const g = buildProp(p);
      g.position.set(p.x || 0, p.y && PROP_LIBRARY[p.type]?.wallMount === undefined ? p.y : 0, p.z || 0);
      g.rotation.y = (p.rotY || 0) * D2R;
      g.userData = { kind: 'prop', id: p.id, label: p.label || PROP_LIBRARY[p.type]?.name || p.type, owner, data: p, seg: segColor(p.label || p.type) };
      g.traverse(o => { if (o.isMesh) o.userData.owner = g; });
      this.propGroup.add(g);
      this.objects.set(p.id, g);
    }
  }

  setActors(list) {
    this.clearGroup(this.actorGroup);
    for (const { char, st } of list) {
      const a = buildActor(char, st);
      a.position.set(st.x || 0, st.y || 0, st.z || 0);
      a.rotation.y = (st.rotY || 0) * D2R;
      a.userData = { ...a.userData, kind: 'actor', id: char.id, label: char.name, data: st, char, seg: segColor('actor:' + char.name) };
      a.traverse(o => { if (o.isMesh) o.userData.owner = a; });
      this.actorGroup.add(a);
      this.objects.set(char.id, a);
    }
  }

  setLighting(L) {
    const az = (L.sunAz ?? 220) * D2R, el = (L.sunEl ?? 35) * D2R;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    const R = 40;
    this.sun.position.copy(dir.clone().multiplyScalar(R));
    this.sun.target.position.set(0, 0, 0);
    const [r, g, b] = kelvinRGB(L.sunTemp || 5200);
    this.sun.color.setRGB(r, g, b);
    const up = Math.max(0, Math.sin(el));
    this.sun.intensity = (L.sunIntensity ?? 1) * 2.6 * Math.min(1, up * 3 + 0.05);
    const sh = this.loc ? Math.max(this.loc.dims.w, this.loc.dims.d) * 0.8 + 4 : 15;
    const cam = this.sun.shadow.camera; cam.left = -sh; cam.right = sh; cam.top = sh; cam.bottom = -sh; cam.near = 1; cam.far = 100; cam.updateProjectionMatrix();
    this.sun.shadow.radius = L.shadowSoftness ?? 3;
    this.hemi.intensity = (L.ambient ?? 0.6) * (0.35 + up) * (this.loc && this.loc.kind !== 'exterior' ? 1.9 : 1);
    const [ar, ag, ab] = kelvinRGB(L.ambientTemp || 7500);
    this.hemi.color.setRGB(ar, ag, ab);
    this.clearGroup(this.practicals);
    for (const p of L.practicals || []) {
      const [pr, pg, pb] = kelvinRGB(p.temp || 3000);
      const pl = new THREE.PointLight(new THREE.Color(pr, pg, pb), (p.intensity ?? 1) * 6, p.range || 8, 1.6);
      pl.position.set(p.x || 0, p.y ?? 1.8, p.z || 0);
      this.practicals.add(pl);
    }
    this.lighting = L;
  }

  sunDir() { const L = this.lighting || {}; const az = (L.sunAz ?? 220) * D2R, el = (L.sunEl ?? 35) * D2R; return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)); }

  pickables() {
    const out = [];
    this.propGroup.traverse(o => o.isMesh && out.push(o));
    this.actorGroup.traverse(o => o.isMesh && out.push(o));
    return out;
  }
  solids() {
    const out = [];
    this.root.traverse(o => { if (o.isMesh && !o.userData.helper && o.visible) out.push(o); });
    return out;
  }
}

export function segColor(label) {
  let h = 0; for (const c of String(label)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return '#' + new THREE.Color().setHSL((h % 360) / 360, 0.75, 0.5).getHexString();
}
