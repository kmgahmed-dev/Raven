// Demo production: two very different locations, two characters, four cameras each (the proof-of-concept layout).
import * as store from './store.js';
import { newCamera, frameSubject } from './camera.js';
import { sunFromTime, warmthForElevation } from './lens.js';

const uid = store.uid;
function light(time, extra = {}) {
  const s = sunFromTime(time, extra.north || 0);
  return { time, north: 0, sunAz: s.az, sunEl: s.el, sunTemp: warmthForElevation(s.el), sunIntensity: 1, ambient: 0.55, shadowSoftness: 3, practicals: [], timeLabel: time > 16.9 ? 'late-afternoon golden hour, 17:30' : 'midday, 12:30', ...extra };
}
const P = (type, label, x, z, rotY, w, d, h, color, notes = '') => ({ id: uid('p_'), type, label, x, z, rotY, w, d, h, color, notes });

export async function createDemo() {
  const apt = {
    type: 'location', id: uid('loc_'), name: 'Cairo apartment, 1948', kind: 'interior', locked: true, approvedAt: new Date().toISOString(),
    period: 'Cairo, 1948. Art Deco apartment, high ceilings, patterned cement-tile floor, worn cream plaster, dark wood furniture',
    dims: { w: 5.4, d: 6.6, h: 3.4 }, wallColor: '#d9ccb0', floorColor: '#8a6f55', ceilingColor: '#efe7d6',
    walls: { N: {}, E: {}, S: { unknown: true }, W: {} },
    openings: [
      { id: uid('op_'), wall: 'W', type: 'window', offset: -1.2, width: 1.3, height: 2.0, sill: 0.8, label: 'tall shuttered window (left)' },
      { id: uid('op_'), wall: 'W', type: 'window', offset: 1.2, width: 1.3, height: 2.0, sill: 0.8, label: 'tall shuttered window (right)' },
      { id: uid('op_'), wall: 'N', type: 'door', offset: 1.6, width: 1.1, height: 2.5, label: 'double wooden door to hallway' },
    ],
    props: [
      P('sofa', 'green velvet sofa', 0.4, -2.75, 0, 2.1, 0.9, 0.85, '#4f6b48', 'faded green velvet, carved dark wood frame'),
      P('rug', 'Persian rug', 0.2, -0.6, 0, 2.6, 2.0, 0.02, '#8c3b2b', 'deep red and navy Persian rug'),
      P('table', 'low coffee table', 0.3, -1.2, 0, 1.1, 0.6, 0.45, '#5b3a22', 'dark walnut, brass tray with tea glasses'),
      P('armchair', 'leather armchair', 0.0, 0.9, -135, 0.85, 0.85, 0.95, '#6e3b23', 'cracked oxblood leather'),
      P('shelf', 'tall bookshelf', 2.45, -1.0, -90, 1.0, 0.35, 2.2, '#5a3b25', 'packed with old Arabic and French books'),
      P('desk', 'writing desk', 1.9, 1.6, -90, 1.3, 0.65, 0.76, '#5e3c24', 'green leather top, brass lamp, letters'),
      P('chair', 'desk chair', 1.35, 1.6, 90, 0.48, 0.5, 0.92, '#6b4428', 'bentwood chair'),
      P('lamp', 'brass floor lamp', -2.2, -2.7, 0, 0.45, 0.45, 1.65, '#c9a45c', 'fabric shade, warm glow'),
      P('plant', 'potted palm', -2.25, 2.6, 0, 0.7, 0.7, 1.6, '#3f6b35', 'terracotta pot'),
      P('cabinet', 'carved wardrobe', -0.6, 2.95, 180, 1.4, 0.6, 2.2, '#4d311f', 'mashrabiya carved doors'),
      P('mirror', 'framed mirror', 0.4, -3.27, 0, 1.0, 0.05, 1.2, '#9bb3c4', 'gilt Art Deco frame', ),
    ],
    refs: [], lighting: light(17.5, { north: -40, practicals: [{ id: uid('pl_'), label: 'brass floor lamp (warm)', x: -2.2, y: 1.55, z: -2.7, temp: 2700, intensity: 0.7, range: 6 }], atmosphere: 'faint dust visible in the window light beams' }),
    uncertain: ['south wall (behind the master camera) not photographed: plain plaster, no new openings'],
  };
  apt.props[10].y = 1.0;
  const court = {
    type: 'location', id: uid('loc_'), name: 'Desert caravanserai courtyard', kind: 'exterior', locked: true, approvedAt: new Date().toISOString(),
    period: 'Ottoman-era desert caravanserai, sun-bleached sandstone, wooden gates, timeless',
    dims: { w: 22, d: 22, h: 9 }, floorColor: '#cdb38a', skyColor: '#a9c8e6', walls: {}, openings: [],
    props: [
      P('building', 'sandstone arcade wing (north)', 0, -10, 0, 22, 3, 6, '#c9ad80', 'arched arcade, weathered sandstone'),
      P('building', 'sandstone wing (west)', -10, 0, 90, 16, 3, 5, '#c4a77a', 'small square windows'),
      P('building', 'sandstone wing (east)', 10, 0, -90, 16, 3, 5, '#c4a77a', 'wooden balconies'),
      P('arch', 'great wooden gate arch (south)', 0, 10, 180, 4, 1.4, 6, '#bf9f70', 'massive studded wooden gate, half open'),
      P('fountain', 'stone well', 0, 0, 0, 2.6, 2.6, 1.0, '#b7ad9a', 'octagonal stone well with rope pulley'),
      P('palm', 'date palm', -4.5, -4.5, 0, 3, 3, 7.5, '#4f7a33', ''),
      P('palm', 'date palm', 5, 4, 0, 3, 3, 6.5, '#4f7a33', ''),
      P('cart', 'wooden cart', 4, -3, 30, 1.4, 2.4, 1.2, '#6d4c2f', 'loaded with rugs and clay jars'),
      P('tent', 'striped awning', -6, 5, 0, 3, 3, 2.6, '#b8925c', 'faded indigo and sand stripes'),
      P('rock', 'stacked crates', 2.5, 2, 0, 1.2, 1.0, 0.9, '#8a6a45', 'wooden crates and sacks'),
    ],
    refs: [], lighting: light(12.5, { north: 20 }), uncertain: [],
  };
  const omar = { type: 'character', id: uid('chr_'), name: 'Omar', height: 1.8, color: '#3a3f47', skin: '#b98a68', hair: '#1b1410', wardrobe: 'charcoal 1940s double-breasted wool suit, white shirt open collar, brown shoes', description: 'Egyptian man, mid-30s, lean, neat short black hair, trimmed moustache, tired intelligent eyes', sheetId: null, extraRefs: [] };
  const layla = { type: 'character', id: uid('chr_'), name: 'Layla', height: 1.65, color: '#7d2e3a', skin: '#c99a7c', hair: '#20140d', wardrobe: 'burgundy 1940s tea dress with white collar, pearl earrings', description: 'Egyptian woman, late 20s, dark wavy shoulder-length hair pinned on one side, composed, watchful', sheetId: null, extraRefs: [] };
  for (const d of [apt, court, omar, layla]) await store.putDoc(d);

  const mkScene = (name, loc, mom, camSpecs, look) => {
    const cams = camSpecs.map((cs, i) => {
      const c = { ...newCamera(i + 1), aspect: '9:16', focal: cs.focal };
      const a = mom[0].actors[cs.subject];
      Object.assign(c, cs.pose || frameSubject({ actorPos: a, actorRotY: a.rotY, height: cs.subject === omar.id ? 1.8 : 1.65, size: cs.size, side: cs.side, angle: cs.angle || 'eye', focal: cs.focal, aspect: '9:16', seated: a.pose === 'sit' || !!a.seatOn, other: cs.other ? { x: mom[0].actors[cs.other].x, z: mom[0].actors[cs.other].z, h: cs.other === omar.id ? 1.8 : 1.65, seated: mom[0].actors[cs.other].pose === 'sit' } : null }));
      c.focusTarget = cs.subject; c.fstop = cs.fstop || 2.8; c.name = cs.name; c.focal = Math.round(c.focal);
      return c;
    });
    const shots = cams.map((c, i) => ({ id: uid('sh_'), name: `${i + 1}. ${c.name}`, cameraId: c.id, startMoment: mom[0].id, endMoment: null, camEnd: null, move: 'static', duration: 5, notes: '', frames: { start: [], mid: [], end: [] } }));
    return { id: uid('scn_'), name, locationId: loc.id, cast: [omar.id, layla.id], moments: mom, sceneProps: [], cameras: cams, shots, axis: { a: omar.id, b: layla.id }, lighting: null, look };
  };
  const armchair = apt.props[3];
  const m1 = [{ id: uid('m_'), name: 'The letter', action: 'Omar stands by the window holding a letter; Layla sits in the armchair watching him', actors: { [omar.id]: { x: -2.0, z: -1.15, rotY: 45, pose: 'stand', gesture: 'phone', expression: 'worried', lookAt: layla.id, action: 'holding a folded letter' }, [layla.id]: { x: armchair.x, z: armchair.z, rotY: -135, pose: 'sit', gesture: 'neutral', expression: 'serious', lookAt: omar.id, seatOn: armchair.id } } },
  { id: uid('m_'), name: 'He crosses', action: 'Omar crosses to the coffee table and puts the letter down', actors: { [omar.id]: { x: 0.65, z: -0.75, rotY: -20, pose: 'stand', gesture: 'reach', expression: 'determined', lookAt: layla.id }, [layla.id]: { x: armchair.x, z: armchair.z, rotY: -135, pose: 'sit', gesture: 'neutral', expression: 'worried', lookAt: omar.id, seatOn: armchair.id } } }];
  const s1 = mkScene('The letter', apt, m1, [
    { name: 'A — wide establishing', subject: omar.id, focal: 18, pose: { x: 2.3, y: 1.75, z: 2.9, yaw: 38, pitch: -10, roll: 0, focusDist: 4.5 } },
    { name: 'B — medium on Omar', subject: omar.id, size: 'MS', side: 'q-left', focal: 40 },
    { name: 'C — OTS Layla → Omar', subject: omar.id, size: 'MCU', side: 'ots', other: layla.id, focal: 50 },
    { name: 'D — close-up Layla', subject: layla.id, size: 'CU', side: 'q-right', focal: 75, fstop: 2 },
  ], { stock: 'Kodak Vision3 500T 5219', grade: 'warm amber window light, deep brown shadows, gentle contrast', grain: true, halation: true });
  s1.shots.push({ id: uid('sh_'), name: '5. A — Omar crosses (moving)', cameraId: s1.cameras[1].id, startMoment: m1[0].id, endMoment: m1[1].id, camEnd: null, move: 'track', duration: 5, notes: '', frames: { start: [], mid: [], end: [] } });
  const well = court.props[4];
  const m2 = [{ id: uid('m_'), name: 'Arrival', action: 'Omar has just arrived; Layla waits by the well', actors: { [omar.id]: { x: 0.5, z: 4.5, rotY: 180, pose: 'stand', gesture: 'neutral', expression: 'determined', lookAt: layla.id }, [layla.id]: { x: -0.6, z: 1.9, rotY: 15, pose: 'stand', gesture: 'cross', expression: 'serious', lookAt: omar.id } } }];
  const s2 = mkScene('Courtyard meeting', court, m2, [
    { name: 'A — extreme wide', subject: layla.id, focal: 21, pose: { x: 7, y: 4.5, z: 9, yaw: 38, pitch: -14, roll: 0, focusDist: 9 } },
    { name: 'B — full body Omar', subject: omar.id, size: 'FS', side: 'q-right', focal: 35 },
    { name: 'C — OTS Omar → Layla', subject: layla.id, size: 'MS', side: 'ots', other: omar.id, focal: 50 },
    { name: 'D — low-angle Layla', subject: layla.id, size: 'MWS', side: 'q-left', angle: 'low', focal: 28 },
  ], { stock: 'Kodak Vision3 250D 5207', grade: 'bleached warm highlights, dusty ochre palette, hard noon contrast', grain: true, halation: false });
  void well;
  const prod = { type: 'production', id: uid('prd_'), name: 'Demo — proof of concept', scenes: [s1, s2] };
  await store.putDoc(prod);
  return prod.id;
}
