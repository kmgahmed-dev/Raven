// Reads the 3D scene from a camera and writes what is actually in frame, in cinematographer language.
import * as THREE from 'three';
import { applyToThree } from './camera.js';
import { aspectValue, classifyShot, dof, SENSORS } from './lens.js';

const R2D = 180 / Math.PI;
const ray = new THREE.Raycaster();

function horiz(x) { return x < -0.36 ? 'frame-left' : x > 0.36 ? 'frame-right' : 'frame-center'; }
function vert(y) { return y > 0.4 ? 'upper frame' : y < -0.4 ? 'lower frame' : 'middle of frame'; }

function samplePoints(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return { box, pts: [] };
  const pts = [];
  const { min, max } = box;
  for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.1, 0.5, 0.9]) for (const fz of [0.1, 0.5, 0.9])
    pts.push(new THREE.Vector3(min.x + (max.x - min.x) * fx, min.y + (max.y - min.y) * fy, min.z + (max.z - min.z) * fz));
  return { box, pts };
}

function ownerOf(o) { while (o) { if (o.userData && (o.userData.kind === 'prop' || o.userData.kind === 'actor')) return o; if (o.userData && o.userData.owner) return o.userData.owner; o = o.parent; } return null; }

export function analyzeShot(world, cam, ctx = {}) {
  const a = aspectValue(cam.aspect);
  const c3 = applyToThree(cam, new THREE.PerspectiveCamera(), a);
  const solids = world.solids().filter(m => !(m.userData.kind === 'ceiling' && false));
  const camPos = c3.position.clone();
  const fwd = new THREE.Vector3(); c3.getWorldDirection(fwd);
  const right = new THREE.Vector3().crossVectors(fwd, c3.up).normalize();
  const items = [];

  const evalObj = (obj, label, kind, extra = {}) => {
    const { box, pts } = samplePoints(obj);
    if (!pts.length) return null;
    let inFrame = 0, visible = 0, occluders = {};
    const scr = { minx: 9, maxx: -9, miny: 9, maxy: -9 };
    let anyCut = false;
    for (const p of pts) {
      const v = p.clone().project(c3);
      const behind = p.clone().sub(camPos).dot(fwd) <= 0.05;
      const inside = !behind && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
      if (!behind) { scr.minx = Math.min(scr.minx, v.x); scr.maxx = Math.max(scr.maxx, v.x); scr.miny = Math.min(scr.miny, v.y); scr.maxy = Math.max(scr.maxy, v.y); }
      if (!inside) { if (!behind) anyCut = true; continue; }
      inFrame++;
      const dir = p.clone().sub(camPos); const dist = dir.length(); dir.normalize();
      ray.set(camPos, dir); ray.far = dist - 0.05;
      const hits = ray.intersectObjects(solids, false);
      const blocker = hits.find(h => { const ow = ownerOf(h.object); return ow !== obj && !obj.getObjectById?.(h.object.id) && h.object.userData.kind !== 'opening'; });
      if (!blocker) visible++;
      else { const ow = ownerOf(blocker.object); const nm = ow ? ow.userData.label : blocker.object.userData.label || 'something'; occluders[nm] = (occluders[nm] || 0) + 1; }
    }
    if (visible === 0) return null;
    const center = box.getCenter(new THREE.Vector3());
    const cv = center.clone().project(c3);
    const dist = center.clone().sub(camPos).dot(fwd);
    const frac = visible / pts.length;
    const occ = Object.entries(occluders).sort((x, y) => y[1] - x[1])[0];
    const sx = Math.max(-1, scr.minx), ex = Math.min(1, scr.maxx);
    const cxClip = (sx + ex) / 2, cyClip = (Math.max(-1, scr.miny) + Math.min(1, scr.maxy)) / 2;
    return {
      label, kind, dist, frac, cut: anyCut, occludedBy: occ && occ[1] >= 3 ? occ[0] : null,
      h: horiz(Math.abs(cv.x) <= 1 ? cv.x : cxClip), v: vert(Math.abs(cv.y) <= 1 ? cv.y : cyClip),
      screenW: (ex - sx) / 2, screenH: (Math.min(1, scr.maxy) - Math.max(-1, scr.miny)) / 2, ...extra,
    };
  };

  // props & architecture items
  for (const g of world.propGroup.children) {
    const r = evalObj(g, g.userData.label, 'prop', { id: g.userData.id, type: g.userData.data?.type, notes: g.userData.data?.notes, owner: g.userData.owner });
    if (r) items.push(r);
  }
  world.locGroup.traverse(o => {
    if (o.isMesh && o.userData.kind === 'opening') { const r = evalObj(o, o.userData.label, 'opening'); if (r) items.push(r); }
  });
  const walls = [];
  world.locGroup.traverse(o => { if (o.isMesh && o.userData.kind === 'wall') { const r = evalObj(o, o.userData.label, 'wall', { side: o.userData.side }); if (r && r.frac > 0.05) walls.push(r); } });

  // actors
  const actors = [];
  for (const g of world.actorGroup.children) {
    const st = g.userData.data || {}; const ch = g.userData.char;
    const vis = evalObj(g, ch.name, 'actor', { id: ch.id });
    const box = new THREE.Box3().setFromObject(g);
    const head = new THREE.Vector3(g.position.x, box.max.y - 0.1, g.position.z);
    const feet = new THREE.Vector3(g.position.x, box.min.y + 0.03, g.position.z);
    const hp = head.clone().project(c3), fp = feet.clone().project(c3);
    const headIn = Math.abs(hp.x) <= 1 && hp.y <= 1 && hp.y >= -1 && head.clone().sub(camPos).dot(fwd) > 0;
    const feetIn = Math.abs(fp.x) <= 1 && fp.y >= -1 && fp.y <= 1;
    if (!vis) { actors.push({ name: ch.name, id: ch.id, inFrame: false, st, char: ch, pos: g.position.clone() }); continue; }
    const personFrac = Math.abs(hp.y - fp.y) / 2;
    const toCam = camPos.clone().sub(g.position).setY(0).normalize();
    const af = new THREE.Vector3(Math.sin((st.rotY || 0) * Math.PI / 180), 0, Math.cos((st.rotY || 0) * Math.PI / 180));
    let ang = Math.acos(THREE.MathUtils.clamp(af.dot(toCam), -1, 1)) * R2D;
    const turn = af.dot(right) > 0 ? 'frame-right' : 'frame-left';
    let facing;
    if (ang < 22) facing = 'facing the camera';
    else if (ang < 65) facing = `three-quarter front view, body turned toward ${turn}`;
    else if (ang < 115) facing = `in profile, facing ${turn}`;
    else if (ang < 158) facing = `three-quarter back view, turned away toward ${turn}`;
    else facing = 'back to the camera';
    actors.push({ ...vis, name: ch.name, inFrame: true, st, char: ch, facing, shot: classifyShot(personFrac, headIn, feetIn), headIn, feetIn, pos: g.position.clone() });
  }
  // eyelines
  for (const ac of actors) {
    const t = ac.st.lookAt;
    if (!t || !ac.inFrame) continue;
    if (t === 'camera') { ac.eyeline = 'looking directly into the lens'; continue; }
    const other = actors.find(o => o.id === t);
    const prop = items.find(i => i.id === t);
    const name = other ? other.name : prop ? prop.label : null;
    if (!name) continue;
    const tp = other ? other.pos.clone().setY(1.5) : world.objects.get(t)?.position.clone();
    if (!tp) continue;
    const side = tp.clone().sub(ac.pos).dot(right) > 0 ? 'frame-right' : 'frame-left';
    const inF = other ? other.inFrame : !!prop;
    ac.eyeline = inF ? `eyeline toward ${name} (${side})` : `eyeline off-frame ${side.replace('frame-', '')}, toward ${name}`;
  }

  // camera language
  const camH = cam.y;
  let angle = 'eye-level';
  if (cam.pitch < -65) angle = 'top-down overhead shot';
  else if (cam.pitch < -12 || (camH > 2.3 && cam.pitch < -4)) angle = `high angle looking down ${Math.abs(cam.pitch).toFixed(0)}°`;
  else if (cam.pitch > 10 || (camH < 0.9 && cam.pitch > 2)) angle = `low angle looking up ${Math.abs(cam.pitch).toFixed(0)}°`;
  else if (camH < 0.5) angle = 'ground-level camera';
  const dutch = Math.abs(cam.roll || 0) > 3 ? `Dutch angle, horizon tilted ${Math.abs(cam.roll).toFixed(0)}° ${cam.roll > 0 ? 'counter-clockwise' : 'clockwise'}` : null;
  const f = cam.focal;
  const lensChar = f < 22 ? 'ultra-wide lens, strong perspective stretch near the edges' : f < 32 ? 'wide-angle lens, deep perspective' : f < 45 ? 'moderate wide lens, natural perspective' : f < 70 ? 'normal lens, human-eye perspective' : f < 110 ? 'portrait telephoto, compressed background' : 'long telephoto, heavy background compression';
  const d = dof(f, cam.fstop || 2.8, cam.focusDist || 4, cam.sensor);
  const focusSubject = cam.focusTarget ? (actors.find(x => x.id === cam.focusTarget)?.name || items.find(x => x.id === cam.focusTarget)?.label) : null;
  const shallow = (d.far - d.near) < Math.max(1.2, (cam.focusDist || 4) * 0.5);
  const dofText = shallow
    ? `shallow depth of field at f/${cam.fstop}: sharp focus ${focusSubject ? 'on ' + focusSubject : 'at ' + (cam.focusDist || 4).toFixed(1) + ' m'}, foreground and background fall off softly`
    : `f/${cam.fstop}, ${focusSubject ? 'focus on ' + focusSubject + ', ' : ''}${d.far === Infinity ? 'deep focus' : 'moderate depth of field'}`;

  // horizon placement (where the eye-level line sits)
  const horizonY = Math.tan(cam.pitch * Math.PI / 180) / Math.tan((c3.fov / 2) * Math.PI / 180);
  const horizon = Math.abs(horizonY) > 1 ? (horizonY > 0 ? 'horizon above the top of frame' : 'horizon below the bottom of frame') : horizonY > 0.33 ? 'horizon line high in frame (upper third)' : horizonY < -0.33 ? 'horizon line low in frame (lower third)' : 'horizon near the middle of frame';

  // lighting into the camera's frame of reference
  const sun = world.sunDir();
  const L = world.lighting || {};
  const sx = sun.dot(right), sz = sun.dot(fwd), sy = sun.y;
  const lightSide = Math.abs(sx) < 0.25 ? '' : sx > 0 ? 'from frame-right' : 'from frame-left';
  const lightDepth = sz > 0.3 ? 'from behind the subject toward camera (backlight / rim light)' : sz < -0.3 ? 'from behind the camera (frontal light)' : 'from the side';
  const exterior = world.loc?.kind === 'exterior';
  let lighting;
  const sunEl = L.sunEl ?? 35;
  const tod = L.timeLabel || '';
  if (exterior) lighting = sunEl < 0 ? `blue-hour ambient light, no direct sun${tod ? ' (' + tod + ')' : ''}` : `${sunEl < 15 ? 'low warm' : sunEl < 40 ? 'angled' : 'high hard'} sunlight ${[lightSide, lightDepth].filter(Boolean).join(', ')}${sy > 0.85 ? ', near overhead, short shadows' : ''}${tod ? ' (' + tod + ')' : ''}`;
  else {
    const wins = items.filter(i => i.kind === 'opening' && /window/i.test(i.label));
    const allWins = []; world.locGroup.traverse(o => { if (o.isMesh && o.userData.kind === 'opening' && /window/i.test(o.userData.label)) allWins.push(o); });
    const winTxt = allWins.map(o => {
      const p = o.getWorldPosition(new THREE.Vector3()).sub(camPos);
      const x = p.dot(right), z = p.dot(fwd);
      const where = z < 0 ? `behind the camera${Math.abs(x) > 1 ? (x > 0 ? ' to the right' : ' to the left') : ''}` : (wins.find(w => w.label === o.userData.label) ? `visible ${x > 0.6 ? 'frame-right' : x < -0.6 ? 'frame-left' : 'in the background'}` : `off-frame ${x > 0 ? 'right' : 'left'}`);
      return `${o.userData.label} ${where}`;
    });
    lighting = `${sunEl > 0 ? 'daylight' : 'night/ambient'} entering through ${winTxt.length ? winTxt.join('; ') : 'the openings'}${sunEl > 0 ? `; direct sun falls ${lightSide || 'across the room'}` : ''}`;
  }
  const practicals = (L.practicals || []).map(p => p.label).filter(Boolean);

  // depth bands
  const maxD = Math.max(4, ...items.map(i => i.dist), ...actors.filter(x => x.inFrame).map(x => x.dist));
  const focusA = actors.find(x => x.inFrame && x.id === cam.focusTarget);
  const refD = focusA ? focusA.dist : null;
  const band = dd => refD ? (dd < refD * 0.62 ? 'foreground' : dd < refD * 1.45 ? 'midground' : 'background')
    : (dd < Math.min(2.2, maxD * 0.25) ? 'foreground' : dd < maxD * 0.6 ? 'midground' : 'background');
  for (const i of items) i.band = band(i.dist);
  for (const ac of actors) if (ac.inFrame) ac.band = band(ac.dist);

  const actorNames = new Set(actors.map(a => a.name));
  return { actorNames, cam, angle, dutch, lensChar, dofText, horizon, items, walls, actors, lighting, practicals, camH, sensorName: (SENSORS[cam.sensor] || SENSORS.ff).name, exterior };
}

let ACTORS = new Set();
function vis(i) {
  const bits = [];
  if (i.occludedBy) bits.push(`partly hidden behind ${ACTORS.has(i.occludedBy) ? '' : 'the '}${i.occludedBy}`);
  else if (i.frac < 0.55) bits.push('partly visible');
  if (i.cut) bits.push('cropped by the frame edge');
  return bits.length ? ' (' + bits.join(', ') + ')' : '';
}

// Build the generation prompt. `refs` describes the images attached, in order.
export function buildPrompt(an, ctx) {
  const { location, refs = [], look = {}, moment = {}, motion = '', extra = '' } = ctx;
  const cam = an.cam;
  ACTORS = an.actorNames || new Set();
  const L = [];
  const roleLines = refs.map((r, i) => `Image ${i + 1}: ${r.role}`);
  // Learned in the photoreal test: image models drift tight framings and steep angles back to a
  // comfortable eye-level medium-wide, and add characters who are only talked about. Say these first.
  const inF = an.actors.filter(a => a.inFrame);
  const lead = [];
  const tight = inF.find(a => /close-up/.test(a.shot));
  if (tight) lead.push(`${tight.shot.toUpperCase()} of ${tight.name}: ${tight.shot === 'extreme close-up' ? 'eyes and part of the face fill the frame' : tight.shot === 'close-up' ? 'the face fills most of the frame, frame cuts at the neck/collar' : 'head and shoulders fill the frame, the face sits in the upper half, frame cuts across the upper chest'}; the background is only a soft blur.`);
  if (cam.pitch > 15 || (an.camH < 0.9 && cam.pitch > 5)) lead.push(`STEEP LOW ANGLE: camera at ${an.camH.toFixed(1)} m tilted up ${cam.pitch.toFixed(0)}°, we look up at the subject from below, verticals converge, ${cam.pitch > 25 ? 'mostly sky or ceiling behind the head, ground not visible behind them' : 'background seen from below'}.`);
  else if (cam.pitch < -25) lead.push(`STEEP HIGH ANGLE: camera at ${an.camH.toFixed(1)} m tilted down ${Math.abs(cam.pitch).toFixed(0)}°, we look down on the subject, the floor or ground fills the background.`);
  if (lead.length) { L.push('FRAMING FIRST (this overrides any habit toward a wider, eye-level shot): ' + lead.join(' ')); L.push(''); }
  L.push(inF.length ? `Exactly ${inF.length} ${inF.length === 1 ? 'person' : 'people'} in frame: ${inF.map(a => a.name).join(' and ')}. Nobody else, even if mentioned in the moment.` : 'Nobody in frame.');
  L.push('');
  L.push('Create one photorealistic cinematic film still. The reference images have fixed jobs:');
  L.push(...roleLines);
  L.push('');
  L.push('CAMERA (locked; match image 1 exactly): ' + [
    `${cam.focal} mm ${an.lensChar} on a ${an.sensorName} sensor`,
    `${cam.aspect} ${cam.aspect === '9:16' ? 'vertical' : ''} frame`,
    `camera ${an.camH.toFixed(2)} m above the ground, ${an.angle}`,
    an.dutch, an.horizon, an.dofText,
  ].filter(Boolean).join('; ') + '.');
  const inFrame = an.actors.filter(a => a.inFrame);
  if (inFrame.length) {
    L.push('');
    L.push('CHARACTERS IN FRAME:');
    for (const a of inFrame) {
      const st = a.st;
      const pose = { stand: 'standing', walk: 'walking', run: 'running', sit: 'seated', kneel: 'kneeling', lie: 'lying down' }[st.pose || 'stand'];
      const gestures = { neutral: '', point: 'pointing forward', raise: 'one hand raised', cross: 'arms crossed', hips: 'hands on hips', reach: 'reaching forward', face: 'hands to face', phone: 'holding an object at chest height' };
      const parts = [`${a.name}: ${a.shot}, ${pose}${gestures[st.gesture] ? ', ' + gestures[st.gesture] : ''}`, `${a.h}, ${a.band} (${a.dist.toFixed(1)} m from camera)`, a.facing];
      if (a.eyeline) parts.push(a.eyeline);
      if (st.expression && st.expression !== 'neutral') parts.push(`${st.expression} expression`);
      if (st.action) parts.push(st.action);
      if (st.seatOn) parts.push(`sitting on the ${st.seatOn}, in contact with it`);
      if (!a.headIn) parts.push('head cropped out of frame');
      else if (!a.feetIn && a.shot !== 'full-body shot') parts.push('framed above the feet');
      L.push('- ' + parts.join('; ') + vis(a) + '.');
    }
    L.push('Keep each character’s face, hair, body proportions and wardrobe exactly as in their character reference. The grey mannequin in image 1 gives only position, scale, pose and facing direction; it is not their appearance.');
  } else {
    L.push('', 'No people in frame.');
  }
  const props = an.items.filter(i => i.kind === 'prop').sort((a, b) => a.dist - b.dist);
  const ops = an.items.filter(i => i.kind === 'opening');
  if (props.length || ops.length) {
    L.push('');
    L.push('SET LAYOUT IN FRAME (near to far; every item stays where image 1 puts it):');
    for (const band of ['foreground', 'midground', 'background']) {
      const b = [...props, ...ops].filter(i => i.band === band);
      if (!b.length) continue;
      L.push(`- ${band}: ` + b.map(i => `${i.label}${i.notes ? ' [' + i.notes + ']' : ''} at ${i.h}${vis(i)}`).join('; ') + '.');
    }
  }
  if (an.walls.length && !an.exterior) {
    const unk = (location?.walls) ? an.walls.filter(w => location.walls[w.side]?.unknown).map(w => w.label) : [];
    if (unk.length) L.push(`Not covered by references: ${unk.join(', ')}. Continue them plainly in the established style, with no new doors, windows or features.`);
  }
  L.push('');
  L.push('LIGHTING: ' + an.lighting + (an.practicals.length ? `; practical sources: ${an.practicals.join(', ')}` : '') + '. Keep shadows consistent with this direction.');
  if (motion) L.push('MOMENT: ' + motion);
  const lookBits = [look.stock, look.grade, look.grain ? 'natural fine film grain' : '', look.halation ? 'subtle halation around highlights' : '', 'soft highlight roll-off'].filter(Boolean);
  L.push('LOOK: photographed on a real cinema camera, ' + lookBits.join(', ') + '.');
  if (location?.period) L.push('PERIOD / CONTINUITY: ' + location.period + '.');
  if (extra) L.push(extra);
  L.push('');
  L.push('RULES: Image 1 is a grey-box layout of the exact shot. Keep its viewpoint, lens perspective, horizon, framing, and the position, scale, silhouette and facing of every element. Replace its proxy shapes with the real objects, materials and architecture from the location references. Do not add, remove, duplicate or move furniture, doors, windows or landmarks. Do not redesign the architecture or reverse the light direction. No text, no watermark, no CGI look.');
  return L.join('\n');
}
