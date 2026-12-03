// Offscreen control-pass renderer: proxy beauty, depth, normals, line-art, segmentation.
import * as THREE from 'three';
import { applyToThree } from './camera.js';
import { aspectValue } from './lens.js';

let R = null;
function renderer() {
  if (R) return R;
  R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
  R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.25;
  R.outputColorSpace = THREE.SRGBColorSpace;
  return R;
}

export function passSize(aspect, long = 1344) {
  const a = aspectValue(aspect);
  return a >= 1 ? { w: long, h: Math.round(long / a / 8) * 8 } : { w: Math.round((long * a) / 8) * 8, h: long };
}

const depthMat = new THREE.ShaderMaterial({
  uniforms: { uNear: { value: 0.3 }, uFar: { value: 30 } },
  vertexShader: `varying float vDepth; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uNear; uniform float uFar; varying float vDepth; void main(){ float d = clamp((vDepth-uNear)/(uFar-uNear),0.0,1.0); d = 1.0 - pow(d, 0.6); gl_FragColor = vec4(vec3(d),1.0); }`,
});
const normalMat = new THREE.MeshNormalMaterial();
const whiteMat = new THREE.MeshBasicMaterial({ color: '#ffffff', polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const edgeCache = new Map();
const lineMat = new THREE.LineBasicMaterial({ color: '#000000' });

function hide(world) {
  const hidden = [];
  world.scene.traverse(o => {
    if ((o.userData.helper || o.userData.isHelper) && o.visible) { o.visible = false; hidden.push(o); }
  });
  if (world.helperGroup.visible) { world.helperGroup.visible = false; hidden.push(world.helperGroup); }
  return hidden;
}

export function renderPass(world, cam, pass = 'beauty', opts = {}) {
  const r = renderer();
  const { w, h } = opts.size || passSize(cam.aspect, opts.long || 1344);
  r.setSize(w, h, false);
  const c3 = applyToThree(cam, new THREE.PerspectiveCamera(), w / h);
  const hidden = hide(world);
  const ceilWas = world.ceiling ? world.ceiling.visible : null;
  if (world.ceiling) world.ceiling.visible = true;
  const bg = world.scene.background;
  const swaps = [];
  const added = [];
  if (pass === 'depth') {
    const L = world.loc ? Math.hypot(world.loc.dims.w, world.loc.dims.d) : 30;
    depthMat.uniforms.uFar.value = Math.max(8, L * 1.2);
    world.scene.overrideMaterial = depthMat; world.scene.background = new THREE.Color('#000');
  } else if (pass === 'normal') {
    world.scene.overrideMaterial = normalMat; world.scene.background = new THREE.Color('#8080ff');
  } else if (pass === 'lineart') {
    world.scene.overrideMaterial = null; world.scene.background = new THREE.Color('#fff');
    world.root.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      swaps.push([o, o.material]); o.material = whiteMat;
      let eg = edgeCache.get(o.geometry.uuid);
      if (!eg) { eg = new THREE.EdgesGeometry(o.geometry, 28); edgeCache.set(o.geometry.uuid, eg); }
      const ls = new THREE.LineSegments(eg, lineMat); o.add(ls); added.push([o, ls]);
    });
  } else if (pass === 'seg') {
    world.scene.background = new THREE.Color('#000');
    world.root.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const owner = o.userData.owner;
      const col = (owner && owner.userData && owner.userData.seg) || o.userData.seg || '#777777';
      swaps.push([o, o.material]); o.material = new THREE.MeshBasicMaterial({ color: col });
    });
  }
  const tm = r.toneMapping;
  if (pass !== 'beauty') r.toneMapping = THREE.NoToneMapping;
  r.render(world.scene, c3);
  const url = r.domElement.toDataURL(opts.type || 'image/png', 0.92);
  r.toneMapping = tm;
  world.scene.overrideMaterial = null; world.scene.background = bg;
  for (const [o, m] of swaps) { if (pass === 'seg') o.material.dispose(); o.material = m; }
  for (const [o, ls] of added) o.remove(ls);
  for (const o of hidden) o.visible = true;
  if (world.ceiling && ceilWas !== null) world.ceiling.visible = ceilWas;
  return url;
}

export async function dataURLtoBlob(u) { return (await fetch(u)).blob(); }
