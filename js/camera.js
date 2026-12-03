// Virtual cine camera helpers: data <-> THREE camera, framing presets, shot interpolation.
import * as THREE from 'three';
import { vFovDeg, aspectValue, SHOT_SIZES, distanceForFrame, sensorDims } from './lens.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;

export function newCamera(n = 1) {
  return { id: 'cam' + Math.random().toString(36).slice(2, 7), name: 'Camera ' + String.fromCharCode(64 + n), x: 0, y: 1.6, z: 4, yaw: 0, pitch: 0, roll: 0, focal: 35, aspect: '9:16', sensor: 'ff', fstop: 2.8, focusDist: 4, focusTarget: null, color: ['#ff5a5a', '#4fc3f7', '#ffd54f', '#81c784', '#ba68c8', '#ff8a65'][(n - 1) % 6] };
}

export function applyToThree(cam, c3, overrideAspect) {
  c3.fov = vFovDeg(cam.focal, cam.aspect, cam.sensor);
  c3.aspect = overrideAspect || aspectValue(cam.aspect);
  c3.near = 0.05; c3.far = 2000;
  c3.position.set(cam.x, cam.y, cam.z);
  c3.rotation.order = 'YXZ';
  c3.rotation.set(cam.pitch * D2R, cam.yaw * D2R, cam.roll * D2R);
  c3.updateProjectionMatrix();
  c3.updateMatrixWorld(true);
  return c3;
}

export function makeThreeCam(cam) { return applyToThree(cam, new THREE.PerspectiveCamera()); }

export function lookAtAngles(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const yaw = Math.atan2(-dx, -dz) * R2D;
  const pitch = Math.atan2(dy, Math.hypot(dx, dz)) * R2D;
  return { yaw, pitch };
}

export function camForward(cam) {
  const y = cam.yaw * D2R, p = cam.pitch * D2R;
  return new THREE.Vector3(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
}

// Frame a subject like a camera operator would.
// side: front | q-left | q-right | profile-left | profile-right | back | ots | pov
// angle: eye | low | high | overhead | ground | dutch
export function frameSubject({ actorPos, actorRotY, height = 1.75, size = 'MS', side = 'q-left', angle = 'eye', focal = 35, aspect = '9:16', sensor = 'ff', other = null, seated = false }) {
  const S = SHOT_SIZES[size] || SHOT_SIZES.MS;
  // matches the mannequin's real geometry (top of hair)
  const headTop = seated ? 0.5 + height * 0.48 : height * 1.02;
  const effH = headTop;
  const frameH = S.frame(height);
  let dist = distanceForFrame(frameH, focal, aspect, sensor);
  const wide = size === 'WS' || size === 'EWS';
  // put the top of the head just under the top of frame (headroom), like an operator would
  let aimY = headTop + frameH * (S.room ?? 0.08) - frameH / 2;
  if (size === 'ECU') aimY = headTop - height * 0.07;
  if (wide) aimY = Math.min(headTop * 0.55, frameH / 2);
  if (size === 'FS') aimY = Math.max(headTop * 0.5, headTop + frameH * 0.06 - frameH / 2);
  const fwdAng = actorRotY * D2R;
  const sideAng = { front: 0, 'q-left': 40, 'q-right': -40, 'profile-left': 90, 'profile-right': -90, back: 180 }[side] ?? 0;
  const target = new THREE.Vector3(actorPos.x, Math.max(0.15, aimY), actorPos.z);
  let pos;
  if (side === 'pov') {
    const eye = new THREE.Vector3(actorPos.x, headTop - height * 0.06, actorPos.z);
    const dir = new THREE.Vector3(Math.sin(fwdAng), 0, Math.cos(fwdAng));
    eye.add(dir.clone().multiplyScalar(0.12));
    const tgt = other ? new THREE.Vector3(other.x, (other.seated ? 0.76 : 1) * (other.h || 1.65) * 0.92, other.z) : eye.clone().add(dir.multiplyScalar(5));
    const a = lookAtAngles(eye, tgt);
    return { x: eye.x, y: eye.y, z: eye.z, yaw: a.yaw, pitch: a.pitch, roll: 0, focal, focusDist: eye.distanceTo(tgt) };
  }
  if (side === 'ots' && other) {
    // camera behind `other`'s shoulder, looking at the subject
    const o = new THREE.Vector3(other.x, 0, other.z), s = new THREE.Vector3(actorPos.x, 0, actorPos.z);
    const dir = s.clone().sub(o).normalize();
    const right = new THREE.Vector3(dir.z, 0, -dir.x);
    // camera just behind and beside the foreground character's head, so their shoulder frames the shot
    const oh = other.seated ? 0.5 + (other.h || 1.7) * 0.48 : (other.h || 1.7) * 1.02;
    // the DP keeps the camera behind the shoulder, picks the lens that gives the requested size,
    // and backs off far enough that the foreground shoulder only occupies the frame edge
    const sw2 = sensorDims(aspect, sensor).w / 2, D = o.distanceTo(s);
    let back = 0.75, f2 = focal, halfW = 0;
    for (let i = 0; i < 4; i++) {
      f2 = THREE.MathUtils.clamp(focal * (D + back) / dist, 18, 85);
      halfW = back * sw2 / f2;
      if (halfW < 0.26) back = Math.min(2.2, 0.26 * f2 / sw2);
    }
    f2 = Math.round(f2); halfW = back * sw2 / f2;
    pos = o.clone().add(dir.clone().multiplyScalar(-back)).add(right.multiplyScalar(halfW * 0.8 + 0.08));
    pos.y = oh - (other.h || 1.7) * 0.1;
    const a = lookAtAngles(pos, target);
    return { x: pos.x, y: pos.y, z: pos.z, yaw: a.yaw, pitch: a.pitch, roll: 0, focal: f2, focusDist: pos.distanceTo(target) };
  }
  const a = fwdAng + sideAng * D2R;
  const eyeY = size === 'FS' ? effH * 0.62 : size === 'MWS' ? effH * 0.8 : effH * 0.92;
  let camY = { eye: eyeY, low: Math.max(0.35, effH * 0.35), high: effH * 1.45, overhead: effH + dist * 0.9, ground: 0.18, dutch: eyeY }[angle] ?? eyeY;
  if (angle === 'eye' && (size === 'WS' || size === 'EWS')) camY = 1.6;
  let horiz = dist;
  if (angle === 'overhead') horiz = dist * 0.25;
  else if (angle === 'high' || angle === 'low') horiz = Math.sqrt(Math.max(0.2, dist * dist - (camY - target.y) ** 2));
  pos = new THREE.Vector3(actorPos.x + Math.sin(a) * horiz, camY, actorPos.z + Math.cos(a) * horiz);
  const la = lookAtAngles(pos, target);
  return { x: pos.x, y: pos.y, z: pos.z, yaw: la.yaw, pitch: la.pitch, roll: angle === 'dutch' ? 12 : 0, focal, focusDist: pos.distanceTo(target) };
}

const lerp = (a, b, t) => a + (b - a) * t;
const lerpAng = (a, b, t) => { let d = ((b - a + 540) % 360) - 180; return a + d * t; };

export function lerpCam(a, b, t) {
  if (!b) return { ...a };
  return { ...a, x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), yaw: lerpAng(a.yaw, b.yaw, t), pitch: lerp(a.pitch, b.pitch, t), roll: lerp(a.roll || 0, b.roll || 0, t), focal: lerp(a.focal, b.focal ?? a.focal, t), focusDist: lerp(a.focusDist, b.focusDist ?? a.focusDist, t) };
}
export function lerpActor(a, b, t) {
  if (!b) return { ...a };
  if (!a) return { ...b };
  return { ...(t < 0.5 ? a : b), x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y || 0, b.y || 0, t), rotY: lerpAng(a.rotY || 0, b.rotY || 0, t), pose: (a.x !== b.x || a.z !== b.z) && t > 0 && t < 1 ? (a.pose === 'run' || b.pose === 'run' ? 'run' : 'walk') : (t < 0.5 ? a.pose : b.pose) };
}

// Describe a camera move between two poses, in operator language.
export function describeMove(a, b, type) {
  if (!b) return type && type !== 'static' ? type : 'locked-off static camera';
  const fa = camForward(a);
  const right = new THREE.Vector3(-fa.z, 0, fa.x).normalize();
  const d = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
  const fwd = new THREE.Vector3(fa.x, 0, fa.z).normalize().dot(d), lat = right.dot(d), up = d.y;
  const dyaw = ((b.yaw - a.yaw + 540) % 360) - 180, dp = b.pitch - a.pitch, dz = (b.focal || 0) - (a.focal || 0);
  const parts = [];
  const m = v => Math.abs(v).toFixed(1) + ' m';
  if (type === 'orbit') parts.push(`orbit ${dyaw > 0 ? 'left' : 'right'} around the subject by ${Math.abs(dyaw).toFixed(0)}°`);
  else {
    if (Math.abs(fwd) > 0.15) parts.push(`${type === 'dolly' || !type ? 'dolly' : type} ${fwd > 0 ? 'in' : 'out'} ${m(fwd)}`);
    if (Math.abs(lat) > 0.15) parts.push(`track ${lat > 0 ? 'right' : 'left'} ${m(lat)}`);
    if (Math.abs(up) > 0.15) parts.push(`crane ${up > 0 ? 'up' : 'down'} ${m(up)}`);
    if (Math.abs(dyaw) > 2) parts.push(`pan ${dyaw > 0 ? 'left' : 'right'} ${Math.abs(dyaw).toFixed(0)}°`);
    if (Math.abs(dp) > 2) parts.push(`tilt ${dp > 0 ? 'up' : 'down'} ${Math.abs(dp).toFixed(0)}°`);
  }
  if (Math.abs(dz) > 1) parts.push(`zoom ${dz > 0 ? 'in' : 'out'} ${a.focal.toFixed(0)}→${b.focal.toFixed(0)} mm`);
  let s = parts.length ? parts.join(', ') : 'static camera';
  if (type === 'handheld') s = 'handheld, subtle natural operator sway; ' + s;
  if (type === 'steadicam') s = 'smooth Steadicam glide; ' + s;
  return s;
}
