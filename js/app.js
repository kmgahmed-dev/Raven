// RAVEN — AI Virtual Cinematography Studio
import * as THREE from 'three';
import * as store from './store.js';
import { h, $, num, slider, sel, txt, chk, color, btn, row, section, toast, modal, pickFiles } from './ui.js';
import { World, PROP_LIBRARY, POSES, GESTURES, EXPRESSIONS } from './world.js';
import { Viewport } from './viewport.js';
import { newCamera, frameSubject, lerpCam, lerpActor, describeMove, lookAtAngles } from './camera.js';
import { FOCALS, STOPS, ASPECTS, SENSORS, SHOT_SIZES, sunFromTime, warmthForElevation, dof, vFovDeg, hFovDeg } from './lens.js';
import { renderPass } from './passes.js';
import { analyzeShot, buildPrompt } from './analyze.js';
import { PROVIDERS, generateImage, aiLayout, blobsToRefs } from './gen.js';
import { storyboardSheet, exportPackage, download } from './export.js';
import { createDemo } from './demo.js';

const app = $('#app');
const uid = store.uid;
let settings = { provider: 'gemini', keys: {}, models: {}, resolution: '2K', layoutModel: 'gemini-2.5-flash', continuity: true, controlPass: 'beauty', sendDepth: false };
let cleanup = null;

const VIEWS = { master: 'Master photo', front: 'Front view', reverse: 'Reverse view', left: 'Left view', right: 'Right view', corner: 'Diagonal / corner', plan: 'Floor plan (top-down)', detail: 'Architectural detail', prop: 'Furniture / prop', material: 'Material / lighting' };
const LOOKS = { 'Kodak Vision3 500T 5219': 'Kodak Vision3 500T 5219 tungsten stock, rich shadows', 'Kodak Vision3 250D 5207': 'Kodak Vision3 250D daylight stock, natural color', 'Kodak Vision3 50D 5203': 'Kodak Vision3 50D fine-grain daylight stock, crisp', 'Fuji Eterna 500': 'Fuji Eterna 500 stock, muted cyan-green shadows', 'Kodak Double-X B&W': 'Kodak Double-X 5222 black-and-white stock', 'ARRI Alexa 35 digital': 'ARRI Alexa 35 digital cinema look, clean, LogC to Rec709', 'none': '' };

// ---------- routing ----------
window.addEventListener('hashchange', route);
async function route() {
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  app.innerHTML = '';
  try {
    if (parts[0] === 'loc' && parts[1]) await locationEditor(parts[1]);
    else if (parts[0] === 'char' && parts[1]) await characterEditor(parts[1]);
    else if (parts[0] === 'scene' && parts[1]) await director(parts[1], parts[2]);
    else if (parts[0] === 'board' && parts[1]) await storyboard(parts[1], parts[2]);
    else await home(parts[0] || 'productions');
  } catch (e) { console.error(e); app.append(h('div', { class: 'pad' }, h('p', { class: 'err' }, 'Error: ' + e.message), btn('Home', () => (location.hash = '#/')))); }
}
const go = p => { location.hash = p; };

function topbar(title, left = [], right = []) {
  return h('header', { class: 'top' }, h('div', { class: 'row' }, ...left, h('h1', {}, title)), h('div', { class: 'row' }, ...right));
}

function debounce(fn, ms = 400) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---------- home ----------
async function home(tab) {
  const tabs = { productions: 'Productions', locations: 'Locations', cast: 'Cast', settings: 'Settings' };
  app.append(topbar('RAVEN', [h('span', { class: 'logo' }, '◆')], [h('span', { class: 'muted small' }, 'Virtual Cinematography Studio')]));
  app.append(h('nav', { class: 'tabs' }, Object.entries(tabs).map(([k, v]) => h('a', { href: '#/' + k, class: k === tab ? 'on' : '' }, v))));
  const body = h('main', { class: 'pad' }); app.append(body);
  if (tab === 'locations') {
    const locs = await store.allDocs('location');
    body.append(row(btn('+ New interior', () => newLocation('interior'), 'pri'), btn('+ New exterior', () => newLocation('exterior'))));
    body.append(h('p', { class: 'muted' }, 'A location becomes a reusable Master Location once you approve and lock it. Its geometry, landmarks and light direction then stay fixed for every camera and every production.'));
    body.append(h('div', { class: 'cards' }, await Promise.all(locs.map(async l => h('a', { class: 'card', href: '#/loc/' + l.id },
      h('div', { class: 'thumb', style: { backgroundImage: `url(${await store.blobURL(l.refs?.find(r => r.view === 'master')?.imageId || l.refs?.[0]?.imageId)})` } }),
      h('b', {}, l.name), h('span', { class: 'chip ' + (l.locked ? 'ok' : '') }, l.locked ? '● Master (locked)' : 'Draft'), h('small', { class: 'muted' }, `${l.kind} · ${l.dims.w}×${l.dims.d} m · ${(l.props || []).length} props`))))));
  } else if (tab === 'cast') {
    const chars = await store.allDocs('character');
    body.append(row(btn('+ New character', newCharacter, 'pri')));
    body.append(h('div', { class: 'cards' }, await Promise.all(chars.map(async c => h('a', { class: 'card', href: '#/char/' + c.id },
      h('div', { class: 'thumb', style: { backgroundImage: `url(${await store.blobURL(c.sheetId)})` } }), h('b', {}, c.name), h('small', { class: 'muted' }, `${c.height} m · ${c.wardrobe || ''}`))))));
  } else if (tab === 'settings') {
    body.append(settingsPanel());
  } else {
    const prods = await store.allDocs('production');
    body.append(row(btn('+ New production', newProduction, 'pri'), btn('Load demo production', async () => { const id = await createDemo(); toast('Demo created'); go('#/scene/' + id + '/0'); })));
    if (!prods.length) body.append(h('div', { class: 'empty' }, h('h2', {}, 'Workflow'), h('ol', {}, ['Upload location references and establish the set', 'Approve and lock it as a Master Location', 'Upload character reference sheets', 'Create a production and a scene in that location', 'Block characters, set movement and eyelines', 'Place cameras, choose lenses and lighting', 'Preview compositions (free, offline)', 'Generate photoreal keyframes', 'Export the storyboard and the Kling / Flow package'].map(s => h('li', {}, s)))));
    for (const p of prods) {
      body.append(h('div', { class: 'prod' }, h('div', { class: 'row between' }, h('h2', {}, p.name), row(btn('+ Scene', () => newScene(p)), btn('Rename', async () => { const n = prompt('Production name', p.name); if (n) { p.name = n; await store.putDoc(p); route(); } }, 'ghost'), btn('Delete', async () => { if (confirm('Delete production ' + p.name + '?')) { await store.delDoc(p.id); route(); } }, 'ghost danger'))),
        h('div', { class: 'cards' }, p.scenes.map((s, i) => h('a', { class: 'card', href: `#/scene/${p.id}/${i}` }, h('b', {}, s.name), h('small', { class: 'muted' }, `${s.cameras.length} cameras · ${s.shots.length} shots · ${s.cast.length} cast`))))));
    }
  }
}

function settingsPanel() {
  const s = settings;
  const save = () => store.kvSet('settings', s);
  const wrap = h('div', { class: 'settings' });
  const draw = () => {
    wrap.innerHTML = '';
    const P = PROVIDERS[s.provider];
    wrap.append(section('Image generation',
      sel('Provider', s.provider, Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, v.name])), v => { s.provider = v; save(); draw(); }, { wide: true }),
      P.keyLabel ? txt(P.keyLabel, s.keys[s.provider] || '', v => { s.keys[s.provider] = v.trim(); save(); }, { ph: 'Stored only on this device' }) : null,
      P.defaultModel ? txt('Model / endpoint', s.models[s.provider] || P.defaultModel, v => { s.models[s.provider] = v.trim(); save(); }) : null,
      sel('Output resolution', s.resolution, [['1K', '1K'], ['2K', '2K'], ['4K', '4K']], v => { s.resolution = v; save(); }),
      sel('Layout control image', s.controlPass, [['beauty', 'Shaded grey-box (recommended)'], ['lineart', 'Line-art'], ['seg', 'Segmentation']], v => { s.controlPass = v; save(); }),
      chk('Also send depth map', s.sendDepth, v => { s.sendDepth = v; save(); }),
      chk('Use approved frames of the same moment as continuity reference', s.continuity, v => { s.continuity = v; save(); }),
      h('p', { class: 'muted small' }, 'Your keys are stored only in this browser and sent only to the provider you pick. Each generation is one paid API call; RAVEN shows the call count before you generate. Planning, previews and control renders are free and work offline.')));
    wrap.append(section('AI location layout', txt('Gemini model for layout analysis', s.layoutModel, v => { s.layoutModel = v.trim(); save(); }), h('p', { class: 'muted small' }, 'Uses the Gemini key above to read your reference photos and propose a first layout (room size, openings, furniture). You then correct and lock it.')));
    wrap.append(section('Library backup',
      row(btn('Export backup (.json)', async () => { const d = await store.exportAll(); download(new Blob([JSON.stringify(d)], { type: 'application/json' }), `raven-backup-${new Date().toISOString().slice(0, 10)}.json`); }),
        btn('Import backup', async () => { const [f] = await pickFiles('.json,application/json', false); if (!f) return; await store.importAll(JSON.parse(await f.text())); toast('Library restored'); })),
      h('p', { class: 'muted small', id: 'quota' }, '')));
    navigator.storage?.estimate?.().then(e => { const q = $('#quota'); if (q) q.textContent = `Local storage used: ${(e.usage / 1e6).toFixed(1)} MB of ${(e.quota / 1e6).toFixed(0)} MB`; });
    if (navigator.storage?.persist) navigator.storage.persist();
  };
  draw();
  return wrap;
}

// ---------- data constructors ----------
function defaultLighting(kind) {
  const L = { time: kind === 'exterior' ? 15 : 16.5, north: 0, sunIntensity: 1, ambient: 0.6, shadowSoftness: 3, practicals: [] };
  setTime(L, L.time); return L;
}
function setTime(L, hours) {
  L.time = hours;
  const s = sunFromTime(hours, L.north || 0);
  L.sunAz = s.az; L.sunEl = s.el; L.sunTemp = warmthForElevation(s.el);
  const hh = Math.floor(hours), mm = Math.round((hours - hh) * 60);
  const name = hours < 5 ? 'night' : hours < 6.5 ? 'dawn / blue hour' : hours < 8 ? 'sunrise golden hour' : hours < 11 ? 'morning' : hours < 14 ? 'midday' : hours < 17 ? 'afternoon' : hours < 18.6 ? 'late-afternoon golden hour' : hours < 19.5 ? 'dusk / blue hour' : 'night';
  L.timeLabel = `${name}, ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
async function newLocation(kind) {
  const loc = { type: 'location', id: uid('loc_'), name: kind === 'interior' ? 'New interior' : 'New exterior', kind, locked: false, dims: kind === 'interior' ? { w: 5, d: 6, h: 2.9 } : { w: 24, d: 24, h: 10 }, wallColor: '#cdbfa8', floorColor: kind === 'interior' ? '#7b6a58' : '#a08f72', walls: { N: {}, S: {}, E: {}, W: {} }, openings: [], props: [], refs: [], lighting: defaultLighting(kind), uncertain: [], period: '' };
  await store.putDoc(loc); go('#/loc/' + loc.id);
}
async function newCharacter() {
  const c = { type: 'character', id: uid('chr_'), name: 'New character', height: 1.78, color: '#7a3b2e', skin: '#c99a7c', hair: '#21160f', wardrobe: '', description: '', sheetId: null, extraRefs: [] };
  await store.putDoc(c); go('#/char/' + c.id);
}
async function newProduction() {
  const name = prompt('Production name', 'My film'); if (!name) return;
  const p = { type: 'production', id: uid('prd_'), name, scenes: [] };
  await store.putDoc(p); await newScene(p);
}
async function newScene(p) {
  const locs = await store.allDocs('location');
  if (!locs.length) { toast('Create a location first'); go('#/locations'); return; }
  const body = h('div', {});
  let locId = (locs.find(l => l.locked) || locs[0]).id, name = `Scene ${p.scenes.length + 1}`;
  body.append(txt('Scene name', name, v => (name = v)), sel('Location', locId, locs.map(l => [l.id, `${l.name}${l.locked ? ' (Master)' : ' (draft)'}`]), v => (locId = v), { wide: true }));
  const ok = await modal('New scene', body, [['Create', true, 'pri']]);
  if (!ok) return;
  p.scenes.push(blankScene(name, locId));
  await store.putDoc(p); go(`#/scene/${p.id}/${p.scenes.length - 1}`);
}
export function blankScene(name, locationId) {
  const cam = newCamera(1);
  return { id: uid('scn_'), name, locationId, cast: [], moments: [{ id: uid('m_'), name: 'Start', actors: {} }], sceneProps: [], cameras: [cam], shots: [], axis: null, lighting: null, look: { stock: 'Kodak Vision3 250D 5207', grade: 'natural, filmic contrast', grain: true, halation: true } };
}

// ---------- location editor ----------
async function locationEditor(id) {
  const loc = await store.getDoc(id);
  if (!loc) throw new Error('Location not found');
  const save = debounce(() => store.putDoc(loc), 300);
  let tab = 'refs', selected = null, placeMode = false;
  const world = new World();
  const rebuild = async () => {
    const plan = loc.refs.find(r => r.view === 'plan');
    loc.planImage = plan ? await store.blobURL(plan.imageId) : null;
    world.setLocation(loc);
    vp.fitOrtho();
    if (selected) { const o = world.objects.get(selected); vp.select(o || null); if (!o) selected = null; }
    vp.drawGizmos({ cameras: previewCams() });
  };
  const header = topbar('', [btn('←', () => go('#/locations'), 'ghost')], []);
  const nameIn = h('input', { class: 'title-in', value: loc.name, onchange: e => { loc.name = e.target.value; save(); } });
  header.firstChild.append(nameIn);
  const lockBtn = btn('', async () => {
    if (loc.locked) { if (!confirm('Unlock this Master Location? Changes will affect every scene that uses it.')) return; loc.locked = false; }
    else { if (!loc.refs.length && !confirm('No references uploaded. Lock anyway?')) return; loc.locked = true; loc.approvedAt = new Date().toISOString(); toast('Approved: this is now a Master Location'); }
    save(); drawHeader(); drawPanel();
  });
  const drawHeader = () => { lockBtn.textContent = loc.locked ? '🔒 Master — unlock' : '✓ Approve & lock'; lockBtn.className = 'btn ' + (loc.locked ? 'ghost' : 'pri'); };
  header.lastChild.append(btn('Delete', async () => { if (confirm('Delete location?')) { await store.delDoc(loc.id); go('#/locations'); } }, 'ghost danger'), lockBtn);
  drawHeader();
  const vpEl = h('div', { class: 'vp' });
  const panel = h('div', { class: 'panel' });
  const toolbar = h('div', { class: 'vp-tools' });
  app.append(header, h('div', { class: 'split' }, h('div', { class: 'vp-wrap' }, vpEl, toolbar), panel));
  const vp = new Viewport(vpEl, world, {
    canEdit: () => !loc.locked,
    onPick: o => { selected = o ? o.userData.id : null; vp.select(o); if (o) tab = 'props'; drawPanel(); },
    onTransform: o => { const p = loc.props.find(q => q.id === o.userData.id); if (p) { p.x = +o.position.x.toFixed(3); p.z = +o.position.z.toFixed(3); p.rotY = +(o.rotation.y * 180 / Math.PI).toFixed(1); save(); vp.drawGizmos(); } },
    placeMode: () => placeMode && selected && !loc.locked,
    onPlace: p => { const pr = loc.props.find(q => q.id === selected); if (pr) { pr.x = +p.x.toFixed(2); pr.z = +p.z.toFixed(2); save(); rebuild(); drawPanel(); } },
    onPickCamera: () => { },
  });
  cleanup = () => vp.dispose();
  const previewCams = () => {
    if (!loc.showCoverage) return [];
    const { w, d } = loc.dims; const m = 0.35;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz], i) => {
      const c = newCamera(i + 1); c.x = sx * (w / 2 - m); c.z = sz * (d / 2 - m); c.y = 1.6; c.focal = 24; c.aspect = '16:9';
      Object.assign(c, lookAtAngles(c, { x: 0, y: 1.2, z: 0 })); c.focusDist = 3; return c;
    });
  };
  const drawTools = () => {
    toolbar.innerHTML = '';
    toolbar.append(btn('Orbit', () => { vp.setMode('orbit'); drawTools(); }, vp.mode === 'orbit' ? 'on' : ''), btn('Plan', () => { vp.setMode('top'); drawTools(); }, vp.mode === 'top' ? 'on' : ''),
      ...previewCams().map(c => btn(c.name.replace('Camera ', 'Cov '), () => { vp.setMode('camera', c); drawTools(); }, vp.activeCam?.name === c.name && vp.mode === 'camera' ? 'on' : '')),
      h('span', { class: 'sep' }),
      btn('Move', () => vp.setTransformMode('translate')), btn('Rotate', () => vp.setTransformMode('rotate')),
      btn(placeMode ? 'Tap floor to place ✓' : 'Tap-to-place', () => { placeMode = !placeMode; drawTools(); }, placeMode ? 'on' : ''));
  };
  const dis = () => loc.locked;
  const drawPanel = async () => {
    panel.innerHTML = '';
    const tabs = { refs: 'References', space: 'Space', props: 'Props', light: 'Light', check: 'Verify' };
    panel.append(h('nav', { class: 'tabs small' }, Object.entries(tabs).map(([k, v]) => h('a', { class: k === tab ? 'on' : '', onclick: () => { tab = k; drawPanel(); } }, v))));
    if (loc.locked) panel.append(h('div', { class: 'banner' }, '🔒 Master Location: geometry, landmarks and light are locked. Every camera in every scene sees the same set.'));
    const body = h('div', { class: 'pbody' }); panel.append(body);
    if (tab === 'refs') {
      body.append(section('Reference photos', h('p', { class: 'muted small' }, 'Upload a master photo plus any other views of the same place: reverse, sides, corners, floor plan, details. Tag each one with the view it shows.'),
        row(btn('+ Add photos', async () => {
          const files = await pickFiles(); if (files.length) toast(`Adding ${files.length} photo${files.length > 1 ? 's' : ''}…`); for (const f of files) { let b; try { b = await store.normalizeImage(f); } catch (e) { toast(e.message, 'err'); continue; } const imageId = await store.putBlob(b); loc.refs.push({ imageId, view: loc.refs.some(r => r.view === 'master') ? 'detail' : 'master', note: '' }); }
          await store.putDoc(loc); drawPanel(); rebuild();
        }, 'pri'))));
      const grid = h('div', { class: 'refgrid' });
      for (const r of loc.refs) {
        grid.append(h('div', { class: 'ref' }, h('img', { src: await store.blobURL(r.imageId) }),
          sel('', r.view, VIEWS, v => { r.view = v; save(); rebuild(); }),
          txt('', r.note, v => { r.note = v; save(); }, { ph: 'note (e.g. "from doorway")' }),
          btn('Remove', async () => { loc.refs = loc.refs.filter(x => x !== r); save(); drawPanel(); rebuild(); }, 'ghost small')));
      }
      body.append(grid);
      const plan = loc.refs.find(r => r.view === 'plan');
      if (plan) body.append(chk('Show floor plan on the floor (for tracing furniture positions)', loc.showPlan, v => { loc.showPlan = v; save(); rebuild(); }));
      body.append(section('Establish the set with AI', h('p', { class: 'muted small' }, 'Reads your tagged photos and proposes room size, doors, windows, furniture and light direction. You then check the layout against the photos, correct it and lock it.'),
        btn('✦ Auto-layout from references', async e => {
          if (dis()) return toast('Unlock first');
          if (!loc.refs.length) return toast('Add reference photos first');
          e.target.disabled = true; e.target.textContent = 'Analysing…';
          try {
            const imgs = await blobsToRefs(await Promise.all(loc.refs.slice(0, 8).map(async r => ({ blob: await store.getBlob(r.imageId), label: VIEWS[r.view] + (r.note ? ' — ' + r.note : '') }))));
            const res = await aiLayout({ apiKey: settings.keys.gemini, model: settings.layoutModel, images: imgs, types: Object.keys(PROP_LIBRARY), notes: loc.kind === 'exterior' ? 'This is an EXTERIOR location.' : '' });
            applyLayout(loc, res); await store.putDoc(loc); toast('Layout proposed. Check it against your photos.'); rebuild(); tab = 'check'; drawPanel();
          } catch (err) { toast(err.message, 'err'); }
          e.target.disabled = false; e.target.textContent = '✦ Auto-layout from references';
        }, 'pri')));
    } else if (tab === 'space') {
      const d = dis();
      body.append(section('Space',
        sel('Type', loc.kind, { interior: 'Interior', exterior: 'Exterior' }, v => { loc.kind = v; save(); rebuild(); drawPanel(); }, { disabled: d }),
        row(num('Width X (m)', loc.dims.w, v => { loc.dims.w = v; save(); rebuild(); }, { disabled: d }), num('Depth Z (m)', loc.dims.d, v => { loc.dims.d = v; save(); rebuild(); }, { disabled: d }), num(loc.kind === 'interior' ? 'Ceiling (m)' : 'Max height', loc.dims.h, v => { loc.dims.h = v; save(); rebuild(); }, { disabled: d })),
        row(color(loc.kind === 'interior' ? 'Walls' : 'Sky', loc.kind === 'interior' ? loc.wallColor : loc.skyColor, v => { if (loc.kind === 'interior') loc.wallColor = v; else loc.skyColor = v; save(); rebuild(); }, { disabled: d }), color(loc.kind === 'interior' ? 'Floor' : 'Ground', loc.floorColor, v => { loc.floorColor = v; save(); rebuild(); }, { disabled: d })),
        txt('Period / continuity notes', loc.period, v => { loc.period = v; save(); }, { ph: 'e.g. Cairo 1948, Art Deco apartment, worn plaster', area: true, rows: 2 })));
      if (loc.kind === 'interior') {
        body.append(section('Walls (N = facing the master camera)', ...['N', 'E', 'S', 'W'].map(s => {
          const w = loc.walls[s] = loc.walls[s] || {};
          return row(h('b', { class: 'tag' }, s), chk('not in references', w.unknown, v => { w.unknown = v; save(); rebuild(); }, { disabled: d }), chk('open / no wall', w.open, v => { w.open = v; save(); rebuild(); }, { disabled: d }));
        })));
        const ops = section('Doors & windows', btn('+ Door', () => { loc.openings.push({ id: uid('op_'), wall: 'N', type: 'door', offset: 0, width: 0.9, height: 2.1, label: 'door' }); save(); rebuild(); drawPanel(); }, '', { disabled: d }), btn('+ Window', () => { loc.openings.push({ id: uid('op_'), wall: 'N', type: 'window', offset: 0, width: 1.2, height: 1.4, sill: 0.9, label: 'window' }); save(); rebuild(); drawPanel(); }, '', { disabled: d }));
        for (const o of loc.openings) {
          ops.append(h('div', { class: 'item' }, row(txt('', o.label, v => { o.label = v; save(); rebuild(); }, { wide: false, disabled: d }), sel('', o.wall, ['N', 'E', 'S', 'W'].map(x => [x, x + ' wall']), v => { o.wall = v; save(); rebuild(); }, { disabled: d }), btn('✕', () => { loc.openings = loc.openings.filter(x => x !== o); save(); rebuild(); drawPanel(); }, 'ghost small', { disabled: d })),
            row(num('Offset (m, L− R+)', o.offset, v => { o.offset = v; save(); rebuild(); }, { disabled: d }), num('Width', o.width, v => { o.width = v; save(); rebuild(); }, { disabled: d }), num('Height', o.height, v => { o.height = v; save(); rebuild(); }, { disabled: d }), o.type === 'window' ? num('Sill', o.sill ?? 0.9, v => { o.sill = v; save(); rebuild(); }, { disabled: d }) : chk('open', o.isOpen, v => { o.isOpen = v; save(); rebuild(); }, { disabled: d }))));
        }
        body.append(ops);
      }
    } else if (tab === 'props') {
      const d = dis();
      let addType = 'table';
      body.append(section('Add furniture / landmark', row(sel('', addType, Object.fromEntries(Object.entries(PROP_LIBRARY).map(([k, v]) => [k, v.name])), v => (addType = v), { disabled: d }), btn('+ Add', () => {
        const def = PROP_LIBRARY[addType];
        const p = { id: uid('p_'), type: addType, label: def.name.split(' /')[0].toLowerCase(), x: 0, z: 0, rotY: 0, w: def.size[0], d: def.size[1], h: def.size[2], color: def.color, notes: '' };
        loc.props.push(p); selected = p.id; placeMode = true; save(); rebuild(); drawPanel(); drawTools(); toast('Tap the floor to place it');
      }, 'pri', { disabled: d }))));
      const p = loc.props.find(q => q.id === selected);
      if (p) body.append(propInspector(p, { disabled: d, onChange: () => { save(); rebuild(); }, onDelete: () => { loc.props = loc.props.filter(x => x !== p); selected = null; save(); rebuild(); drawPanel(); }, onDup: () => { const c = { ...structuredClone(p), id: uid('p_'), x: p.x + 0.5 }; loc.props.push(c); selected = c.id; save(); rebuild(); drawPanel(); } }));
      body.append(section(`Objects in the set (${loc.props.length})`, h('div', { class: 'list' }, loc.props.map(q => h('a', { class: 'li' + (q.id === selected ? ' on' : ''), onclick: () => { selected = q.id; vp.select(world.objects.get(q.id)); drawPanel(); } }, h('i', { class: 'dot', style: { background: q.color } }), q.label, h('small', { class: 'muted' }, ` ${q.x.toFixed(1)}, ${q.z.toFixed(1)}`))))));
    } else if (tab === 'light') {
      body.append(lightingPanel(loc.lighting, { disabled: dis(), onChange: (final) => { world.setLighting(loc.lighting); if (final) save(); } }));
    } else if (tab === 'check') {
      const have = new Set(loc.refs.map(r => r.view));
      const need = loc.kind === 'interior' ? ['master', 'reverse', 'left', 'right', 'plan'] : ['master', 'reverse', 'left', 'right'];
      body.append(section('Reference coverage', h('div', { class: 'list' }, need.map(v => h('div', { class: 'li' }, have.has(v) ? '✅ ' : '⚠️ ', VIEWS[v], have.has(v) ? '' : h('small', { class: 'muted' }, ' — not covered; AI will be told to continue this area plainly'))))));
      const unc = section('Uncertain areas', h('p', { class: 'muted small' }, 'One line per area that is unclear. These lines go into every prompt as constraints.'), txt('', (loc.uncertain || []).join('\n'), v => { loc.uncertain = v.split('\n').map(s => s.trim()).filter(Boolean); save(); }, { area: true, rows: 4, ph: 'e.g. area behind the sofa not visible' }));
      body.append(unc);
      body.append(section('Consistency check', chk('Show 4 coverage cameras (room corners)', loc.showCoverage, v => { loc.showCoverage = v; save(); vp.drawGizmos({ cameras: previewCams() }); drawTools(); }),
        h('p', { class: 'muted small' }, 'Look through each corner camera and compare it with your photos. Windows, doors and furniture must sit where the photos show them. Fix the layout, then approve and lock.'),
        btn('Render coverage contact sheet', async () => {
          const cams = previewCams().length ? previewCams() : (loc.showCoverage = true, previewCams());
          const imgs = cams.map(c => ({ img: renderPass(world, c, 'beauty', { long: 800 }), title: c.name, lines: [`${c.focal}mm from corner`] }));
          const b = await storyboardSheet(imgs, { title: loc.name + ' — coverage check', cols: 2, aspect: 16 / 9 });
          download(b, 'coverage.png');
        })));
    }
  };
  await rebuild(); vp.frameLocation(); drawTools(); drawPanel();
}

function applyLayout(loc, r) {
  if (r.kind) loc.kind = r.kind;
  if (r.name && /^New /.test(loc.name)) loc.name = r.name;
  if (r.period) loc.period = r.period;
  if (r.dims) loc.dims = { w: +r.dims.w || loc.dims.w, d: +r.dims.d || loc.dims.d, h: +r.dims.h || loc.dims.h };
  if (r.wallColor) loc.wallColor = r.wallColor;
  if (r.floorColor) loc.floorColor = r.floorColor;
  if (r.walls) for (const s of ['N', 'E', 'S', 'W']) loc.walls[s] = { ...(loc.walls[s] || {}), ...(r.walls[s] || {}) };
  if (Array.isArray(r.openings)) loc.openings = r.openings.map(o => ({ id: uid('op_'), wall: o.wall || 'N', type: o.type === 'window' ? 'window' : 'door', offset: +o.offset || 0, width: +o.width || 1, height: +o.height || (o.type === 'window' ? 1.3 : 2.1), sill: +o.sill || 0.9, label: o.label || o.type }));
  if (Array.isArray(r.props)) loc.props = r.props.filter(p => p && p.type).map(p => { const def = PROP_LIBRARY[p.type] || PROP_LIBRARY.box; return { id: uid('p_'), type: PROP_LIBRARY[p.type] ? p.type : 'box', label: p.label || def.name, x: +p.x || 0, z: +p.z || 0, rotY: +p.rotY || 0, w: +p.w || def.size[0], d: +p.d || def.size[1], h: +p.h || def.size[2], color: p.color || def.color, notes: p.notes || '' }; });
  if (r.lighting) Object.assign(loc.lighting, r.lighting);
  if (Array.isArray(r.uncertain)) loc.uncertain = r.uncertain;
}

function propInspector(p, { disabled, onChange, onDelete, onDup, extra }) {
  const ch = () => onChange();
  return section('Selected: ' + p.label,
    row(txt('Label (used in prompts)', p.label, v => { p.label = v; ch(); }, { disabled }), sel('Type', p.type, Object.fromEntries(Object.entries(PROP_LIBRARY).map(([k, v]) => [k, v.name])), v => { p.type = v; ch(); }, { disabled })),
    row(num('X (m)', p.x, v => { p.x = v; ch(); }, { disabled }), num('Z (m)', p.z, v => { p.z = v; ch(); }, { disabled }), num('Rotate °', p.rotY, v => { p.rotY = v; ch(); }, { disabled, step: 5 }), num('Lift Y', p.y || 0, v => { p.y = v; ch(); }, { disabled })),
    row(num('W', p.w, v => { p.w = v; ch(); }, { disabled }), num('D', p.d, v => { p.d = v; ch(); }, { disabled }), num('H', p.h, v => { p.h = v; ch(); }, { disabled }), color('Color', p.color, v => { p.color = v; ch(); }, { disabled })),
    txt('Look / material notes', p.notes, v => { p.notes = v; ch(); }, { ph: 'e.g. dark walnut, brass handles, faded green velvet', disabled }),
    extra || null,
    row(btn('Duplicate', onDup, '', { disabled }), btn('Delete', onDelete, 'ghost danger', { disabled })));
}

function lightingPanel(L, { disabled, onChange, inheritNote }) {
  const ch = f => onChange(f);
  const wrap = h('div', {});
  const draw = () => {
    wrap.innerHTML = '';
    wrap.append(section('Sun & sky', inheritNote || null,
      slider('Time of day', L.time ?? 15, (v, f) => { setTime(L, v); ch(f); if (f) draw(); }, { min: 4, max: 21, step: 0.25, disabled, fmt: v => L.timeLabel || v }),
      slider('North offset (rotate the sun path)', L.north || 0, (v, f) => { L.north = v; setTime(L, L.time ?? 15); ch(f); }, { min: -180, max: 180, step: 5, disabled, fmt: v => v + '°' }),
      slider('Sun intensity', L.sunIntensity ?? 1, (v, f) => { L.sunIntensity = v; ch(f); }, { min: 0, max: 2, disabled }),
      slider('Sun colour temperature', L.sunTemp ?? 5200, (v, f) => { L.sunTemp = v; ch(f); }, { min: 1800, max: 9000, step: 100, disabled, fmt: v => v + 'K' }),
      slider('Ambient / sky fill', L.ambient ?? 0.6, (v, f) => { L.ambient = v; ch(f); }, { min: 0, max: 1.5, disabled }),
      slider('Shadow softness', L.shadowSoftness ?? 3, (v, f) => { L.shadowSoftness = v; ch(f); }, { min: 0, max: 12, step: 0.5, disabled }),
      txt('Atmosphere', L.atmosphere, v => { L.atmosphere = v; ch(true); }, { ph: 'e.g. light dust in the air, faint haze through window beams', disabled })));
    const pr = section('Practical / motivated lights', btn('+ Practical light', () => { (L.practicals = L.practicals || []).push({ id: uid('pl_'), label: 'table lamp', x: 0, y: 1.2, z: 0, temp: 2800, intensity: 1, range: 6 }); ch(true); draw(); }, '', { disabled }));
    for (const p of L.practicals || []) pr.append(h('div', { class: 'item' }, row(txt('', p.label, v => { p.label = v; ch(true); }, { wide: false, disabled }), btn('✕', () => { L.practicals = L.practicals.filter(x => x !== p); ch(true); draw(); }, 'ghost small', { disabled })),
      row(num('X', p.x, v => { p.x = v; ch(true); }, { disabled }), num('Y', p.y, v => { p.y = v; ch(true); }, { disabled }), num('Z', p.z, v => { p.z = v; ch(true); }, { disabled }), num('K', p.temp, v => { p.temp = v; ch(true); }, { step: 100, disabled }), num('Power', p.intensity, v => { p.intensity = v; ch(true); }, { disabled }))));
    wrap.append(pr);
  };
  draw();
  return wrap;
}

// ---------- character editor ----------
async function characterEditor(id) {
  const c = await store.getDoc(id);
  if (!c) throw new Error('Character not found');
  const save = debounce(() => store.putDoc(c), 300);
  app.append(topbar('Character', [btn('←', () => go('#/cast'), 'ghost')], [btn('Delete', async () => { if (confirm('Delete character?')) { await store.delDoc(c.id); go('#/cast'); } }, 'ghost danger')]));
  const body = h('main', { class: 'pad narrow' }); app.append(body);
  const draw = async () => {
    body.innerHTML = '';
    body.append(section('Identity', txt('Name', c.name, v => { c.name = v; save(); }),
      h('div', { class: 'sheet' }, c.sheetId ? h('img', { src: await store.blobURL(c.sheetId) }) : h('div', { class: 'empty small' }, 'No reference sheet yet')),
      row(btn(c.sheetId ? 'Replace master sheet' : '+ Upload master reference sheet', async () => { const [f] = await pickFiles('image/*', false); if (!f) return; c.sheetId = await store.putBlob(await store.normalizeImage(f, 2048)); await store.putDoc(c); draw(); }, 'pri'),
        btn('+ Extra refs (face close-up, wardrobe…)', async () => { const fs = await pickFiles(); for (const f of fs) { try { c.extraRefs.push(await store.putBlob(await store.normalizeImage(f, 1536))); } catch (e) { toast(e.message, 'err'); } } await store.putDoc(c); draw(); })),
      h('div', { class: 'refgrid' }, await Promise.all((c.extraRefs || []).map(async r => h('div', { class: 'ref' }, h('img', { src: await store.blobURL(r) }), btn('Remove', () => { c.extraRefs = c.extraRefs.filter(x => x !== r); save(); draw(); }, 'ghost small')))))));
    body.append(section('Body & look',
      row(num('Height (m)', c.height, v => { c.height = v; save(); }, { step: 0.01 }), color('Proxy wardrobe colour', c.color, v => { c.color = v; save(); }), color('Skin', c.skin, v => { c.skin = v; save(); }), color('Hair', c.hair, v => { c.hair = v; save(); })),
      txt('Wardrobe (continuity)', c.wardrobe, v => { c.wardrobe = v; save(); }, { ph: 'e.g. charcoal 1940s double-breasted suit, white shirt, no tie, brown oxford shoes' }),
      txt('Description', c.description, v => { c.description = v; save(); }, { area: true, ph: 'Age, build, hair, distinguishing features. Used as a written backup to the reference sheet.' })));
  };
  draw();
}

// ---------- director ----------
async function director(prodId, sceneIdx) {
  const prod = await store.getDoc(prodId);
  if (!prod) throw new Error('Production not found');
  const scene = prod.scenes[+sceneIdx || 0];
  if (!scene) throw new Error('Scene not found');
  const loc = await store.getDoc(scene.locationId);
  if (!loc) throw new Error('Location missing');
  const chars = Object.fromEntries((await store.allDocs('character')).map(c => [c.id, c]));
  scene.cast = scene.cast.filter(id => chars[id]);
  const save = debounce(() => store.putDoc(prod), 300);
  const S = { tab: 'blocking', momentId: scene.moments[0].id, camId: scene.cameras[0]?.id, shotId: null, t: 0, selected: null, placeMode: false, busy: false };
  const world = new World();
  const L = () => scene.lighting || loc.lighting;
  const moment = () => scene.moments.find(m => m.id === S.momentId) || scene.moments[0];
  const cam = () => scene.cameras.find(c => c.id === S.camId);
  const shot = () => scene.shots.find(s => s.id === S.shotId);
  const actorState = (m, cid) => (m.actors[cid] = m.actors[cid] || { x: 0, z: 0, rotY: 0, pose: 'stand', gesture: 'neutral', expression: 'neutral' });

  // state of every actor at shot time t (or at current moment when no shot)
  const actorsAt = (sh, t) => {
    if (!sh) return scene.cast.map(cid => ({ char: chars[cid], st: resolveSeat(actorState(moment(), cid)) }));
    const a = scene.moments.find(m => m.id === sh.startMoment) || scene.moments[0];
    const b = sh.endMoment ? scene.moments.find(m => m.id === sh.endMoment) : null;
    return scene.cast.map(cid => ({ char: chars[cid], st: resolveSeat(lerpActor(actorState(a, cid), b ? actorState(b, cid) : null, t)) }));
  };
  const allProps = () => [...(loc.props || []), ...(scene.sceneProps || [])];
  const resolveSeat = st => {
    const s = { ...st };
    if (s.seatOn) { const p = allProps().find(q => q.id === s.seatOn); if (p) { const def = PROP_LIBRARY[p.type]; s.seat = def?.seat ?? (p.h > 0.3 && p.h < 0.8 ? p.h : 0.46); s.seatOn = p.label; s.pose = s.pose === 'stand' ? 'sit' : s.pose; } }
    // head yaw toward eyeline target
    if (st.lookAt) {
      let tp = null;
      if (st.lookAt === 'camera') { const c = shotCamAt(shot(), S.t) || cam(); if (c) tp = { x: c.x, y: c.y, z: c.z }; }
      else { const m = moment(); const o = m.actors[st.lookAt]; if (o) tp = { x: o.x, y: (chars[st.lookAt]?.height || 1.7) * 0.93, z: o.z }; else { const p = allProps().find(q => q.id === st.lookAt); if (p) tp = { x: p.x, y: (p.h || 0.8), z: p.z }; } }
      if (tp) {
        const dx = tp.x - s.x, dz = tp.z - s.z;
        const world = Math.atan2(dx, dz), body = (s.rotY || 0) * Math.PI / 180;
        let yaw = world - body; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        s.headYaw = Math.max(-1.2, Math.min(1.2, yaw));
        const eye = (s.pose === 'sit' ? 1.2 : 1.62);
        s.headPitch = Math.max(-0.5, Math.min(0.5, Math.atan2(tp.y - eye, Math.hypot(dx, dz))));
      }
    }
    return s;
  };
  const shotCamAt = (sh, t) => { if (!sh) return null; const c = scene.cameras.find(x => x.id === sh.cameraId); if (!c) return null; const r = lerpCam(c, sh.camEnd, t); if (sh.move === 'handheld') { r.yaw += Math.sin(t * 17) * 0.6; r.pitch += Math.cos(t * 13) * 0.4; r.roll = (r.roll || 0) + Math.sin(t * 7) * 0.5; } return r; };

  const refreshWorld = () => {
    world.setProps(scene.sceneProps || [], 'scene');
    world.setActors(actorsAt(shot(), S.t));
    world.setLighting(L());
    if (S.selected) { const o = world.objects.get(S.selected); vp.select(o || null); }
    drawGizmos();
  };
  const drawGizmos = () => {
    const m = moment();
    let axis = null;
    if (scene.axis && m.actors[scene.axis.a] && m.actors[scene.axis.b]) axis = { a: m.actors[scene.axis.a], b: m.actors[scene.axis.b] };
    const paths = [];
    const sh = shot();
    if (sh && sh.endMoment) {
      const a = scene.moments.find(x => x.id === sh.startMoment), b = scene.moments.find(x => x.id === sh.endMoment);
      for (const cid of scene.cast) if (a?.actors[cid] && b?.actors[cid]) paths.push({ pts: [a.actors[cid], b.actors[cid]], color: chars[cid].color });
      const c = scene.cameras.find(x => x.id === sh.cameraId);
      if (c && sh.camEnd) paths.push({ pts: [{ x: c.x, y: c.y - 0.04, z: c.z }, { x: sh.camEnd.x, y: sh.camEnd.y - 0.04, z: sh.camEnd.z }], color: c.color });
    }
    vp.drawGizmos({ cameras: scene.cameras, activeCamId: S.camId, axis, paths });
  };
  const lineSide = c => {
    if (!scene.axis) return 0; const m = moment(); const a = m.actors[scene.axis.a], b = m.actors[scene.axis.b]; if (!a || !b) return 0;
    return Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
  };

  // layout
  const header = topbar('', [btn('←', () => go('#/'), 'ghost'), h('div', { class: 'col' }, h('input', { class: 'title-in', value: scene.name, onchange: e => { scene.name = e.target.value; save(); } }), h('small', { class: 'muted' }, `${prod.name} · ${loc.name}${loc.locked ? ' 🔒' : ' (draft location)'}`))],
    [btn('Storyboard ▸', async e => { e.target.disabled = true; e.target.textContent = 'Rendering…'; await new Promise(r => setTimeout(r, 30)); try { await prepareAll(); } catch (err) { toast(err.message, 'err'); } go(`#/board/${prod.id}/${sceneIdx}`); }, 'pri')]);
  const vpEl = h('div', { class: 'vp' }), toolbar = h('div', { class: 'vp-tools' }), timeline = h('div', { class: 'timeline' }), panel = h('div', { class: 'panel' });
  app.append(header, h('div', { class: 'split' }, h('div', { class: 'vp-col' }, h('div', { class: 'vp-wrap' }, vpEl, toolbar), timeline), panel));
  const vp = new Viewport(vpEl, world, {
    canEdit: o => o.userData.kind === 'actor' || o.userData.owner === 'scene',
    onPick: o => {
      if (!o) { S.selected = null; vp.select(null); drawPanel(); return; }
      if (o.userData.kind === 'prop' && o.userData.owner === 'loc') { toast(`${o.userData.label} belongs to the locked Master Location`); return; }
      S.selected = o.userData.id; vp.select(o); S.tab = 'blocking'; drawPanel();
    },
    onTransform: o => {
      if (o.userData.kind === 'actor') { if (S.shotId) { S.shotId = null; S.t = 0; drawTimeline(); } const st = actorState(moment(), o.userData.id); st.x = +o.position.x.toFixed(3); st.z = +o.position.z.toFixed(3); st.rotY = +(o.rotation.y * 180 / Math.PI).toFixed(1); delete st.seatOn; }
      else { const p = scene.sceneProps.find(q => q.id === o.userData.id); if (p) { p.x = +o.position.x.toFixed(3); p.z = +o.position.z.toFixed(3); p.rotY = +(o.rotation.y * 180 / Math.PI).toFixed(1); } }
      save(); drawGizmos();
    },
    placeMode: () => S.placeMode && S.selected,
    onPlace: p => {
      const isActor = scene.cast.includes(S.selected);
      if (isActor) { const st = actorState(moment(), S.selected); st.x = +p.x.toFixed(2); st.z = +p.z.toFixed(2); delete st.seatOn; }
      else { const pr = scene.sceneProps.find(q => q.id === S.selected); if (pr) { pr.x = +p.x.toFixed(2); pr.z = +p.z.toFixed(2); } }
      save(); refreshWorld(); drawPanel();
    },
    onPickCamera: id => { S.camId = id; S.tab = 'cameras'; drawPanel(); drawGizmos(); },
    onCamDrag: c => {
      const real = scene.cameras.find(x => x.id === c.id), sh = shot();
      if (sh && sh.camEnd && sh.cameraId === c.id && S.t > 0.99 && real !== c) Object.assign(sh.camEnd, pick(c));
      else if (real && real !== c && S.t < 0.01) Object.assign(real, pick(c));
      save(); drawGizmos(); syncCamFields();
    },
  });
  cleanup = () => vp.dispose();
  const pick = c => ({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, roll: c.roll, focal: c.focal, focusDist: c.focusDist });
  let syncCamFields = () => { };

  const lookThrough = id => {
    S.camId = id;
    const sh = shot();
    if (sh && sh.cameraId === id && sh.camEnd && S.t > 0) vp.setMode('camera', { ...shotCamAt(sh, S.t), id, name: cam().name });
    else vp.setMode('camera', cam());
    drawTools(); drawGizmos();
  };
  const drawTools = () => {
    toolbar.innerHTML = '';
    toolbar.append(btn('Orbit', () => { vp.setMode('orbit'); drawTools(); }, vp.mode === 'orbit' ? 'on' : ''), btn('Plan', () => { vp.setMode('top'); drawTools(); }, vp.mode === 'top' ? 'on' : ''),
      ...scene.cameras.map(c => { const b = btn(c.name.replace('Camera ', ''), () => lookThrough(c.id), vp.mode === 'camera' && vp.activeCam?.id === c.id ? 'on' : ''); b.style.borderColor = c.color; return b; }),
      h('span', { class: 'sep' }), btn('Move', () => vp.setTransformMode('translate')), btn('Turn', () => vp.setTransformMode('rotate')),
      btn(S.placeMode ? 'Tap floor ✓' : 'Tap-to-place', () => { S.placeMode = !S.placeMode; drawTools(); }, S.placeMode ? 'on' : ''));
  };
  const drawTimeline = () => {
    timeline.innerHTML = '';
    const sh = shot();
    timeline.append(h('div', { class: 'row wrap' }, h('b', { class: 'small' }, 'Moments:'),
      ...scene.moments.map((m, i) => h('a', { class: 'chip click' + (m.id === S.momentId && !sh ? ' on' : ''), onclick: () => { S.momentId = m.id; S.shotId = null; S.t = 0; refreshWorld(); drawTimeline(); drawPanel(); } }, `${i + 1}. ${m.name}`)),
      btn('+ moment', () => { const cur = moment(); const m = { id: uid('m_'), name: `Beat ${scene.moments.length + 1}`, actors: structuredClone(cur.actors) }; scene.moments.push(m); S.momentId = m.id; S.shotId = null; save(); refreshWorld(); drawTimeline(); drawPanel(); toast('New moment copies the current blocking. Now move the actors.'); }, 'small')));
    if (sh) {
      const sc = scene.cameras.find(c => c.id === sh.cameraId);
      timeline.append(h('div', { class: 'row' }, h('b', { class: 'small' }, `▶ ${sh.name}`), slider('', S.t, (v) => { S.t = v; world.setActors(actorsAt(sh, v)); if (vp.mode === 'camera' && vp.activeCam && sc && vp.activeCam.id === sc.id) { if (vp.activeCam === sc) vp.activeCam = { ...shotCamAt(sh, v) }; else Object.assign(vp.activeCam, shotCamAt(sh, v)); } drawGizmos(); }, { min: 0, max: 1, step: 0.01, fmt: v => v < 0.02 ? 'start' : v > 0.98 ? 'end' : Math.round(v * 100) + '%' })));
    }
  };

  const drawPanel = () => {
    panel.innerHTML = '';
    const tabs = { cast: 'Cast', blocking: 'Blocking', cameras: 'Cameras', shots: 'Shots', look: 'Light & Look' };
    panel.append(h('nav', { class: 'tabs small' }, Object.entries(tabs).map(([k, v]) => h('a', { class: k === S.tab ? 'on' : '', onclick: () => { S.tab = k; drawPanel(); } }, v))));
    const body = h('div', { class: 'pbody' }); panel.append(body);
    if (S.tab === 'cast') body.append(...castTab());
    else if (S.tab === 'blocking') body.append(...blockingTab());
    else if (S.tab === 'cameras') body.append(...camerasTab());
    else if (S.tab === 'shots') body.append(...shotsTab());
    else body.append(...lookTab());
  };

  const castTab = () => {
    const out = [];
    const avail = Object.values(chars).filter(c => !scene.cast.includes(c.id));
    out.push(section('Cast in this scene', h('div', { class: 'list' }, scene.cast.map(cid => h('div', { class: 'li' }, h('i', { class: 'dot', style: { background: chars[cid].color } }), chars[cid].name, h('small', { class: 'muted' }, ` ${chars[cid].height} m`), btn('Remove', () => { scene.cast = scene.cast.filter(x => x !== cid); save(); refreshWorld(); drawPanel(); }, 'ghost small'))))));
    if (avail.length) {
      let pickId = avail[0].id;
      out.push(section('Add from library', row(sel('', pickId, avail.map(c => [c.id, c.name]), v => (pickId = v)), btn('+ Add to scene', () => {
        scene.cast.push(pickId);
        const n = scene.cast.length;
        for (const m of scene.moments) m.actors[pickId] = m.actors[pickId] || { x: (n - 1.5) * 1.2, z: 0, rotY: 0, pose: 'stand', gesture: 'neutral', expression: 'neutral' };
        if (scene.cast.length === 2 && !scene.axis) scene.axis = { a: scene.cast[0], b: scene.cast[1] };
        save(); refreshWorld(); drawPanel();
      }, 'pri'))));
    }
    out.push(row(btn('+ Create new character', () => newCharacter(), 'ghost')));
    if (scene.cast.length >= 2) {
      out.push(section('180° line (screen direction)', row(sel('Between', scene.axis?.a, scene.cast.map(c => [c, chars[c].name]), v => { scene.axis = { ...(scene.axis || {}), a: v, b: scene.axis?.b || scene.cast.find(x => x !== v) }; save(); drawGizmos(); }), sel('and', scene.axis?.b, scene.cast.map(c => [c, chars[c].name]), v => { scene.axis = { ...(scene.axis || {}), b: v, a: scene.axis?.a || scene.cast.find(x => x !== v) }; save(); drawGizmos(); })),
        chk('Enforce', !!scene.axis, v => { scene.axis = v ? { a: scene.cast[0], b: scene.cast[1] } : null; save(); drawGizmos(); drawPanel(); }),
        h('p', { class: 'muted small' }, 'The pink dashed line is the action axis. Cameras on the far side of it are flagged in the Cameras tab.')));
    }
    return out;
  };

  const blockingTab = () => {
    const out = [];
    const m = moment();
    out.push(section('Moment', row(txt('Name', m.name, v => { m.name = v; save(); drawTimeline(); }, { wide: false }), btn('Delete moment', () => { if (scene.moments.length < 2) return; scene.moments = scene.moments.filter(x => x !== m); S.momentId = scene.moments[0].id; save(); refreshWorld(); drawTimeline(); drawPanel(); }, 'ghost danger small', { disabled: scene.moments.length < 2 })),
      txt('Action in this moment', m.action, v => { m.action = v; save(); }, { ph: 'e.g. Omar enters and stops when he sees the letter on the table', area: true, rows: 2 })));
    if (shot()) out.push(h('div', { class: 'banner' }, 'Previewing a shot. Edits apply to moment "' + m.name + '". Tap a moment chip to edit it directly.'));
    if (!scene.cast.length) out.push(h('p', { class: 'muted' }, 'Add characters in the Cast tab.'));
    for (const cid of scene.cast) {
      const c = chars[cid]; const st = actorState(m, cid);
      const isSel = S.selected === cid;
      const ch = () => { save(); refreshWorld(); };
      const seats = allProps().filter(p => PROP_LIBRARY[p.type]?.seat || ['bed', 'platform', 'stairs', 'rock', 'fountain'].includes(p.type));
      const box = h('div', { class: 'item' + (isSel ? ' sel' : '') },
        h('div', { class: 'row between' }, h('a', { onclick: () => { S.selected = cid; vp.select(world.objects.get(cid)); drawPanel(); } }, h('i', { class: 'dot', style: { background: c.color } }), h('b', {}, ' ' + c.name)), h('small', { class: 'muted' }, isSel ? 'selected: drag gizmo or tap-to-place' : 'tap to select')),
        row(num('X', st.x, v => { st.x = v; delete st.seatOn; ch(); }), num('Z', st.z, v => { st.z = v; delete st.seatOn; ch(); }), num('Facing °', st.rotY || 0, v => { st.rotY = v; ch(); }, { step: 15 })),
        row(sel('Pose', st.pose, POSES, v => { st.pose = v; ch(); }), sel('Gesture', st.gesture, GESTURES, v => { st.gesture = v; ch(); }), sel('Expression', st.expression, EXPRESSIONS.map(e => [e, e]), v => { st.expression = v; ch(); })),
        row(sel('Eyeline', st.lookAt || '', [['', '— none —'], ['camera', 'into the lens'], ...scene.cast.filter(x => x !== cid).map(x => [x, chars[x].name]), ...allProps().map(p => [p.id, p.label])], v => { st.lookAt = v || null; ch(); }),
          sel('Sit on / contact', st.seatOn || '', [['', '— none —'], ...seats.map(p => [p.id, p.label])], v => { if (v) { const p = allProps().find(q => q.id === v); st.seatOn = v; st.x = p.x; st.z = p.z; st.rotY = p.rotY || 0; st.pose = 'sit'; } else delete st.seatOn; ch(); drawPanel(); })),
        txt('Action / performance note', st.action, v => { st.action = v; save(); }, { ph: 'e.g. picks up the letter with his right hand' }));
      out.push(box);
    }
    out.push(section('Scene set dressing (movable props for this scene only)', row((() => { let t = 'box'; return [sel('', t, Object.fromEntries(Object.entries(PROP_LIBRARY).filter(([k]) => !['building', 'wall', 'arch', 'column', 'dune', 'stairs', 'platform'].includes(k)).map(([k, v]) => [k, v.name])), v => (t = v)), btn('+ Add prop', () => { const def = PROP_LIBRARY[t]; const p = { id: uid('sp_'), type: t, label: def.name.split(' /')[0].toLowerCase(), x: 0, z: 0.8, rotY: 0, w: def.size[0], d: def.size[1], h: def.size[2], color: def.color, notes: '' }; scene.sceneProps.push(p); S.selected = p.id; S.placeMode = true; save(); refreshWorld(); drawPanel(); drawTools(); toast('Tap the floor to place it'); })]; })())));
    const sp = scene.sceneProps.find(p => p.id === S.selected);
    if (sp) out.push(propInspector(sp, { onChange: () => { save(); refreshWorld(); }, onDelete: () => { scene.sceneProps = scene.sceneProps.filter(x => x !== sp); S.selected = null; save(); refreshWorld(); drawPanel(); }, onDup: () => { const c = { ...structuredClone(sp), id: uid('sp_'), x: sp.x + 0.4 }; scene.sceneProps.push(c); save(); refreshWorld(); drawPanel(); } }));
    else if (scene.sceneProps.length) out.push(h('div', { class: 'list' }, scene.sceneProps.map(p => h('a', { class: 'li', onclick: () => { S.selected = p.id; refreshWorld(); drawPanel(); } }, h('i', { class: 'dot', style: { background: p.color } }), p.label))));
    return out;
  };

  const camerasTab = () => {
    const out = [];
    out.push(row(btn('+ Camera', () => { const c = newCamera(scene.cameras.length + 1); const a = scene.cast[0] ? actorState(moment(), scene.cast[0]) : { x: 0, z: 0, rotY: 0 }; Object.assign(c, frameSubject({ actorPos: a, actorRotY: a.rotY || 0, size: 'MS', side: ['q-left', 'q-right', 'front', 'profile-left'][scene.cameras.length % 4], focal: 35, aspect: c.aspect })); scene.cameras.push(c); S.camId = c.id; save(); drawGizmos(); drawTools(); drawPanel(); }, 'pri'),
      h('div', { class: 'row wrap' }, scene.cameras.map(c => { const side = lineSide(c), ref = lineSide(scene.cameras[0]); const cross = scene.axis && side && ref && side !== ref; return h('a', { class: 'chip click' + (c.id === S.camId ? ' on' : ''), style: { borderColor: c.color }, onclick: () => { S.camId = c.id; drawPanel(); drawGizmos(); } }, c.name, cross ? ' ⚠' : ''); }))));
    const c = cam();
    if (!c) return out;
    const side = lineSide(c), ref = lineSide(scene.cameras[0]);
    if (scene.axis && side && ref && side !== ref) out.push(h('div', { class: 'banner warn' }, `⚠ ${c.name} is across the 180° line from ${scene.cameras[0].name}. Screen direction will flip between these two shots.`));
    const ch = (f = true) => { save(); drawGizmos(); if (vp.mode === 'camera' && vp.activeCam?.id === c.id && vp.activeCam !== c) Object.assign(vp.activeCam, c); if (f) drawPanel(); };
    const d = dof(c.focal, c.fstop, c.focusDist, c.sensor);
    const fields = h('div', {});
    const drawFields = () => {
      fields.innerHTML = '';
      fields.append(
        row(num('X', c.x, v => { c.x = v; ch(); }), num('Height Y', c.y, v => { c.y = v; ch(); }, { step: 0.05 }), num('Z', c.z, v => { c.z = v; ch(); })),
        slider('Pan (yaw)', c.yaw, (v, f) => { c.yaw = v; ch(false); }, { min: -180, max: 180, step: 0.5, fmt: v => v.toFixed(1) + '°' }),
        slider('Tilt (pitch)', c.pitch, (v, f) => { c.pitch = v; ch(false); }, { min: -89, max: 89, step: 0.5, fmt: v => v.toFixed(1) + '°' }),
        slider('Roll (Dutch)', c.roll || 0, (v, f) => { c.roll = v; ch(false); }, { min: -45, max: 45, step: 0.5, fmt: v => v.toFixed(1) + '°' }));
    };
    syncCamFields = () => { if (S.tab === 'cameras') drawFields(); };
    drawFields();
    out.push(section(null, row(txt('', c.name, v => { c.name = v; ch(); drawTools(); }, { wide: false }), color('', c.color, v => { c.color = v; ch(); drawTools(); }), btn('👁 Look through', () => lookThrough(c.id), 'pri'), btn('Delete', () => { if (scene.cameras.length < 2) return; scene.cameras = scene.cameras.filter(x => x !== c); S.camId = scene.cameras[0].id; vp.setMode('orbit'); save(); drawGizmos(); drawTools(); drawPanel(); }, 'ghost danger small'))));
    out.push(section('Lens & sensor',
      row(sel('Focal length', FOCALS.includes(c.focal) ? c.focal : '', [...FOCALS.map(f => [f, f + ' mm']), ['', `custom ${c.focal}mm`]], v => { if (v) { c.focal = +v; ch(); } }), num('mm', c.focal, v => { c.focal = v; ch(); }, { step: 1 }), sel('Aspect', c.aspect, Object.keys(ASPECTS).map(a => [a, a]), v => { c.aspect = v; ch(); vp.updateOverlay(); })),
      row(sel('Sensor', c.sensor, SENSORS, v => { c.sensor = v; ch(); }), sel('Aperture', c.fstop, STOPS.map(s => [s, 'f/' + s]), v => { c.fstop = +v; ch(); }), sel('Focus on', c.focusTarget || '', [['', 'manual distance'], ...scene.cast.map(x => [x, chars[x].name])], v => { c.focusTarget = v || null; if (v) { const a = actorState(moment(), v); c.focusDist = +Math.hypot(a.x - c.x, a.z - c.z).toFixed(2); } ch(); })),
      row(num('Focus distance (m)', c.focusDist, v => { c.focusDist = v; ch(); })),
      h('p', { class: 'muted small' }, `FOV ${hFovDeg(c.focal, c.aspect, c.sensor).toFixed(1)}° × ${vFovDeg(c.focal, c.aspect, c.sensor).toFixed(1)}° · DOF ${d.near.toFixed(2)}–${d.far === Infinity ? '∞' : d.far.toFixed(2)} m · hyperfocal ${d.hyperfocal.toFixed(1)} m`),
      h('p', { class: 'muted small' }, 'In look-through mode: drag to pan/tilt, shift-drag (or right-drag) to truck/boom, wheel or pinch to dolly, alt+wheel to zoom.')));
    // framing helper
    if (scene.cast.length) {
      const f = S.frame = S.frame || { subject: scene.cast[0], size: 'MS', side: 'q-left', angle: 'eye', other: scene.cast[1] || '' };
      out.push(section('Frame a subject (operator presets)',
        row(sel('Subject', f.subject, scene.cast.map(x => [x, chars[x].name]), v => (f.subject = v)), sel('Shot size', f.size, Object.fromEntries(Object.entries(SHOT_SIZES).map(([k, v]) => [k, v.name])), v => (f.size = v))),
        row(sel('Side', f.side, { front: 'Frontal', 'q-left': '¾ front, subject\'s left side', 'q-right': '¾ front, subject\'s right side', 'profile-left': 'Profile, subject\'s left side', 'profile-right': 'Profile, subject\'s right side', back: 'From behind', ots: 'Over the shoulder of…', pov: 'POV of subject' }, v => (f.side = v)),
          sel('Angle', f.angle, { eye: 'Eye level', low: 'Low angle', high: 'High angle', overhead: 'Overhead', ground: 'Ground level', dutch: 'Dutch' }, v => (f.angle = v)),
          scene.cast.length > 1 ? sel('Other / OTS', f.other, scene.cast.map(x => [x, chars[x].name]), v => (f.other = v)) : null),
        btn('Apply framing', () => {
          const a = actorState(moment(), f.subject); const o = f.other && f.other !== f.subject ? actorState(moment(), f.other) : null;
          Object.assign(c, frameSubject({ actorPos: a, actorRotY: a.rotY || 0, height: chars[f.subject].height, size: f.size, side: f.side, angle: f.angle, focal: c.focal, aspect: c.aspect, sensor: c.sensor, seated: a.pose === 'sit' || !!a.seatOn, other: o ? { x: o.x, z: o.z, h: chars[f.other].height, seated: o.pose === 'sit' || !!o.seatOn } : null }));
          c.focusTarget = f.side === 'pov' ? null : f.subject;
          ch(); if (vp.mode === 'camera') lookThrough(c.id);
        }, 'pri')));
    }
    return out;
  };

  const momentName = id => scene.moments.find(m => m.id === id)?.name || '?';
  const shotsTab = () => {
    const out = [];
    out.push(row(btn('+ Shot from current camera & moment', () => { const c = cam(); if (!c) return; const s = { id: uid('sh_'), name: `${scene.shots.length + 1}. ${c.name} — ${moment().name}`, cameraId: c.id, startMoment: moment().id, endMoment: null, camEnd: null, move: 'static', duration: 5, notes: '', frames: { start: [], mid: [], end: [] } }; scene.shots.push(s); S.shotId = s.id; S.t = 0; save(); refreshWorld(); drawTimeline(); drawPanel(); }, 'pri'),
      btn('+ Coverage: one shot per camera', () => { for (const c of scene.cameras) scene.shots.push({ id: uid('sh_'), name: `${scene.shots.length + 1}. ${c.name} — ${moment().name}`, cameraId: c.id, startMoment: moment().id, endMoment: null, camEnd: null, move: 'static', duration: 5, notes: '', frames: { start: [], mid: [], end: [] } }); save(); drawPanel(); toast(`${scene.cameras.length} shots of the same moment`); })));
    out.push(h('div', { class: 'list' }, scene.shots.map(s => h('a', { class: 'li' + (s.id === S.shotId ? ' on' : ''), onclick: () => { S.shotId = s.id; S.t = 0; S.camId = s.cameraId; S.momentId = s.startMoment; refreshWorld(); drawTimeline(); drawPanel(); lookThrough(s.cameraId); } },
      h('i', { class: 'dot', style: { background: scene.cameras.find(c => c.id === s.cameraId)?.color } }), s.name, h('small', { class: 'muted' }, ` ${s.frames.start.some(f => f.approved) ? '✓' : ''}${s.frames.start.length ? ' ' + s.frames.start.length + ' img' : ''}`)))));
    const s = shot();
    if (!s) return out;
    const c = scene.cameras.find(x => x.id === s.cameraId);
    out.push(section('Shot',
      row(txt('Name', s.name, v => { s.name = v; save(); drawTimeline(); }, { wide: false }), btn('Delete', () => { scene.shots = scene.shots.filter(x => x !== s); S.shotId = null; save(); refreshWorld(); drawTimeline(); drawPanel(); }, 'ghost danger small')),
      row(sel('Camera', s.cameraId, scene.cameras.map(x => [x.id, x.name]), v => { s.cameraId = v; save(); drawPanel(); }), sel('Start moment', s.startMoment, scene.moments.map(m => [m.id, m.name]), v => { s.startMoment = v; save(); refreshWorld(); }), sel('End moment', s.endMoment || '', [['', '— hold (no action) —'], ...scene.moments.map(m => [m.id, m.name])], v => { s.endMoment = v || null; save(); refreshWorld(); drawPanel(); })),
      row(sel('Camera move', s.move, { static: 'Static / locked-off', dolly: 'Dolly', track: 'Tracking', crane: 'Crane / jib', orbit: 'Orbit', handheld: 'Handheld', steadicam: 'Steadicam', zoom: 'Zoom' }, v => { s.move = v; save(); }), num('Duration (s)', s.duration, v => { s.duration = v; save(); }, { step: 1 })),
      row(btn(s.camEnd ? 'Edit end camera pose' : 'Set end camera pose', () => { if (!s.camEnd) s.camEnd = pick(c); S.t = 1; world.setActors(actorsAt(s, 1)); lookThrough(s.cameraId); save(); drawTimeline(); drawGizmos(); toast('Now framing the END of the shot. Drag in the viewport to adjust it.'); }), s.camEnd ? btn('Clear end pose', () => { s.camEnd = null; save(); drawGizmos(); drawPanel(); }, 'ghost') : null),
      h('p', { class: 'muted small' }, 'Move: ' + describeMove(c, s.camEnd, s.move)),
      txt('Director notes (added to the prompt)', s.notes, v => { s.notes = v; save(); }, { area: true, rows: 2 })));
    // generation
    const gen = section('Keyframes');
    const keys = s.endMoment || s.camEnd ? [['start', 0, 'Start frame'], ['mid', 0.5, 'Intermediate'], ['end', 1, 'End frame']] : [['start', 0, 'Frame']];
    for (const [k, t, label] of keys) {
      const box = h('div', { class: 'item' });
      box.append(h('div', { class: 'row between' }, h('b', {}, label), row(
        btn('Preview passes', () => previewPasses(s, k, t), 'small'),
        btn('Prompt', () => showPrompt(s, k, t), 'small'),
        btn(settings.provider === 'manual' ? 'Export for manual' : '✦ Generate', e => generate(s, k, t, e.target), 'pri small'),
        btn('Import image', async () => { const [f] = await pickFiles('image/*', false); if (!f) return; const id = await store.putBlob(await store.normalizeImage(f, 2400, 'image/png')); s.frames[k].push({ imageId: id, ts: Date.now(), provider: 'import', approved: !s.frames[k].length }); save(); drawPanel(); }, 'ghost small'))));
      const strip = h('div', { class: 'frames' });
      for (const fr of s.frames[k] || []) {
        strip.append(h('div', { class: 'frame-th' + (fr.approved ? ' ok' : '') }, h('img', { src: '', 'data-id': fr.imageId, onclick: async () => { modal(label, h('img', { class: 'full', src: await store.blobURL(fr.imageId) })); } }),
          row(btn(fr.approved ? '✓ Approved' : 'Approve', () => { s.frames[k].forEach(x => (x.approved = x === fr)); save(); drawPanel(); }, fr.approved ? 'pri small' : 'small'), btn('✕', () => { s.frames[k] = s.frames[k].filter(x => x !== fr); save(); drawPanel(); }, 'ghost small'))));
      }
      box.append(strip);
      gen.append(box);
    }
    out.push(gen);
    setTimeout(() => panel.querySelectorAll('img[data-id]').forEach(async im => (im.src = await store.blobURL(im.dataset.id))), 0);
    return out;
  };

  const lookTab = () => {
    const out = [];
    out.push(section('Scene lighting', chk('Override the location lighting for this scene (e.g. a different time of day)', !!scene.lighting, v => { scene.lighting = v ? structuredClone(loc.lighting) : null; save(); refreshWorld(); drawPanel(); }),
      h('p', { class: 'muted small' }, 'Lighting is spatial: the sun and lamps have fixed positions in the set, so every camera sees light from the same world direction.')));
    out.push(lightingPanel(L(), { disabled: !scene.lighting, onChange: f => { world.setLighting(L()); if (f) save(); }, inheritNote: scene.lighting ? null : h('p', { class: 'muted small' }, 'Inherited from the Master Location (read-only here).') }));
    const lk = scene.look;
    out.push(section('Cinematic look', sel('Film stock / sensor', lk.stock, Object.keys(LOOKS).map(k => [k, k]), v => { lk.stock = v; save(); }, { wide: true }),
      txt('Grade', lk.grade, v => { lk.grade = v; save(); }, { ph: 'e.g. warm amber highlights, teal shadows, low contrast' }),
      row(chk('Film grain', lk.grain, v => { lk.grain = v; save(); }), chk('Halation', lk.halation, v => { lk.halation = v; save(); }))));
    return out;
  };

  // ---- rendering / prompts / generation ----
  const prepare = (s, t) => {
    const c = shotCamAt(s, t);
    world.setActors(actorsAt(s, t));
    world.setLighting(L());
    if (vp.world.ceiling) vp.world.ceiling.visible = true;
    return c;
  };
  const restore = () => { world.setActors(actorsAt(shot(), S.t)); if (world.ceiling) world.ceiling.visible = vp.mode === 'camera'; };
  const motionText = (s, k) => {
    if (!s.endMoment) return scene.moments.find(m => m.id === s.startMoment)?.action || '';
    const a = scene.moments.find(m => m.id === s.startMoment), b = scene.moments.find(m => m.id === s.endMoment);
    const phase = k === 'start' ? 'Start of the action' : k === 'end' ? 'End of the action' : 'Midway through the action';
    return `${phase}. ${a?.action || ''} → ${b?.action || ''}`.trim();
  };
  const actorMoves = s => {
    if (!s.endMoment) return [];
    const a = scene.moments.find(m => m.id === s.startMoment), b = scene.moments.find(m => m.id === s.endMoment);
    const c = scene.cameras.find(x => x.id === s.cameraId);
    const fwd = new THREE.Vector3(-Math.sin(c.yaw * Math.PI / 180), 0, -Math.cos(c.yaw * Math.PI / 180)), right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    return scene.cast.map(cid => {
      const p = a.actors[cid], q = b.actors[cid]; if (!p || !q) return null;
      const d = new THREE.Vector3(q.x - p.x, 0, q.z - p.z); const len = d.length();
      const parts = [];
      if (len > 0.2) { const r = d.dot(right), f = d.dot(fwd); parts.push(`${chars[cid].name} ${q.pose === 'run' ? 'runs' : 'walks'} ${len.toFixed(1)} m ${Math.abs(r) > Math.abs(f) ? (r > 0 ? 'toward frame-right' : 'toward frame-left') : (f > 0 ? 'away from camera' : 'toward camera')}`); }
      if (p.pose !== q.pose) parts.push(`${chars[cid].name} goes from ${POSES[p.pose]?.toLowerCase()} to ${POSES[q.pose]?.toLowerCase()}`);
      if (q.action) parts.push(q.action);
      return parts.length ? parts.join(', ') + '.' : null;
    }).filter(Boolean);
  };
  const passesFor = (s, k, t) => {
    const c = prepare(s, t);
    const out = { cam: c, beauty: renderPass(world, c, 'beauty'), depth: renderPass(world, c, 'depth'), lineart: renderPass(world, c, 'lineart'), seg: renderPass(world, c, 'seg') };
    out.analysis = analyzeShot(world, c);
    restore();
    return out;
  };
  const refsFor = async (s, k, an) => {
    const imgs = [];
    imgs.push({ role: 'LAYOUT CONTROL. A grey-box previs render of this exact shot. It fixes camera, lens perspective, composition, and every position, scale and facing. Its plain colours and mannequins are placeholders, not the final look.', label: 'layout control render', pass: settings.controlPass || 'beauty' });
    if (settings.sendDepth) imgs.push({ role: 'DEPTH MAP of the same shot (white = near). Use it for spatial depth only.', label: 'depth map', pass: 'depth' });
    const master = loc.refs.find(r => r.view === 'master') || loc.refs[0];
    if (master) imgs.push({ role: `LOCATION MASTER REFERENCE of "${loc.name}". Take the architecture, materials, textures, colour palette, wear and lighting character from here.`, label: 'location master', imageId: master.imageId });
    // add the location view whose direction best matches this camera, if any
    const viewDir = { front: 0, reverse: 180, left: 90, right: -90 };
    let best = null, bestD = 999;
    for (const r of loc.refs) if (viewDir[r.view] !== undefined) { const d = Math.abs(((an.cam.yaw - viewDir[r.view] + 540) % 360) - 180); if (d < bestD) { bestD = d; best = r; } }
    if (best && best !== master && bestD < 70) imgs.push({ role: `LOCATION ${best.view.toUpperCase()} VIEW: the same place seen from roughly this camera's direction. Use it for the areas visible in this shot.`, label: 'location ' + best.view, imageId: best.imageId });
    for (const a of an.actors.filter(x => x.inFrame)) {
      const ch = chars[a.id];
      if (ch?.sheetId) imgs.push({ role: `CHARACTER REFERENCE for ${ch.name}: face, hair, body proportions and wardrobe${ch.wardrobe ? ' (' + ch.wardrobe + ')' : ''}. Keep identity exact.`, label: 'character ' + ch.name, imageId: ch.sheetId });
    }
    if (settings.continuity) {
      const sib = scene.shots.find(o => o !== s && o.startMoment === s.startMoment && o.frames.start.find(f => f.approved));
      if (sib) imgs.push({ role: 'CONTINUITY REFERENCE: an approved frame of this same moment from another camera. Match wardrobe, prop state, light and colour. Do not copy its camera angle.', label: 'continuity frame', imageId: sib.frames.start.find(f => f.approved).imageId });
    }
    return imgs.slice(0, 8);
  };
  const promptFor = (s, k, an, refs) => {
    const extra = [s.notes, (loc.uncertain || []).length ? 'Uncertain areas, keep plain and consistent: ' + loc.uncertain.join('; ') : '', L().atmosphere ? 'Atmosphere: ' + L().atmosphere : ''].filter(Boolean).join('\n');
    const descs = scene.cast.map(cid => chars[cid]).filter(c => c.description && an.actors.find(a => a.id === c.id && a.inFrame)).map(c => `${c.name}: ${c.description}`).join(' ');
    return buildPrompt(an, { location: loc, refs, look: { ...scene.look, stock: LOOKS[scene.look.stock] || '' }, motion: motionText(s, k), extra: [descs ? 'CHARACTER NOTES: ' + descs : '', extra].filter(Boolean).join('\n') });
  };
  const previewPasses = (s, k, t) => {
    const p = passesFor(s, k, t);
    modal('Control passes (free, offline)', h('div', { class: 'passes' }, ['beauty', 'depth', 'lineart', 'seg'].map(n => h('figure', {}, h('img', { src: p[n] }), h('figcaption', {}, n)))));
  };
  const showPrompt = async (s, k, t) => {
    const p = passesFor(s, k, t);
    const refs = await refsFor(s, k, p.analysis);
    const auto = promptFor(s, k, p.analysis, refs);
    s.promptOverride = s.promptOverride || {};
    const ta = h('textarea', { rows: 22, class: 'mono' }); ta.value = s.promptOverride[k] || auto;
    const r = await modal('Generation prompt (written from the 3D scene)', h('div', {}, h('p', { class: 'muted small' }, `${refs.length} reference images: ` + refs.map((x, i) => `${i + 1}) ${x.label}`).join('  ')), ta), [['Save edit', () => ta.value, 'pri'], ['Reset to auto', '__reset']]);
    if (r === '__reset') delete s.promptOverride[k]; else if (r) s.promptOverride[k] = r === auto ? undefined : r;
    save();
  };
  const generate = async (s, k, t, el) => {
    if (S.busy) return;
    const p = passesFor(s, k, t);
    const refs = await refsFor(s, k, p.analysis);
    const prompt = (s.promptOverride && s.promptOverride[k]) || promptFor(s, k, p.analysis, refs);
    s.passes = s.passes || {}; s.passes[k] = await storePasses(p, s.passes[k]);
    s.lastPrompt = s.lastPrompt || {}; s.lastPrompt[k] = prompt;
    s.meta = shotMeta(s, p);
    save();
    if (settings.provider === 'manual') {
      const zip = await exportPackage(await packageFor([s]));
      download(zip, `${s.name.replace(/[^a-z0-9]+/gi, '_')}_${k}.zip`);
      toast('Package exported. Generate it in your tool of choice, then use "Import image".');
      return;
    }
    const ok = confirm(`Generate 1 image with ${PROVIDERS[settings.provider].name} (${settings.models[settings.provider] || PROVIDERS[settings.provider].defaultModel}, ${settings.resolution}).\n${refs.length} reference images. This is 1 paid API call. Continue?`);
    if (!ok) return;
    S.busy = true; const lbl = el.textContent; el.disabled = true; el.textContent = 'Generating…';
    try {
      const images = [];
      for (const r of refs) {
        if (r.pass) images.push({ dataURL: p[r.pass], label: r.label });
        else { const b = await store.getBlob(r.imageId); if (b) images.push({ dataURL: await store.blobToDataURL(b), label: r.label }); }
      }
      const blob = await generateImage({ provider: settings.provider, apiKey: settings.keys[settings.provider], model: settings.models[settings.provider] || PROVIDERS[settings.provider].defaultModel, prompt, images, aspect: p.cam.aspect, resolution: settings.resolution });
      const id = await store.putBlob(blob);
      s.frames[k].push({ imageId: id, ts: Date.now(), provider: settings.provider, prompt, approved: !s.frames[k].some(f => f.approved) });
      await store.putDoc(prod);
      toast('Keyframe generated');
    } catch (e) { toast(e.message, 'err'); console.error(e); }
    S.busy = false; el.disabled = false; el.textContent = lbl;
    drawPanel();
  };
  const shotMeta = (s, p) => {
    const c = scene.cameras.find(x => x.id === s.cameraId);
    const an = p.analysis;
    return { shot: s.name, scene: scene.name, location: loc.name, duration: s.duration, aspect: c.aspect, camera: { name: c.name, start: pick(c), end: s.camEnd, sensor: SENSORS[c.sensor].name }, focal: c.focal, fstop: c.fstop, focusDistance: c.focusDist, angle: an.angle, cameraMove: describeMove(c, s.camEnd, s.move), actorMoves: actorMoves(s), blocking: an.actors.filter(a => a.inFrame).map(a => ({ name: a.name, frame: a.shot, position: a.h + ', ' + a.band, distance: +a.dist.toFixed(2), facing: a.facing, eyeline: a.eyeline || null })), lighting: an.lighting, timeOfDay: L().timeLabel, look: [scene.look.stock, scene.look.grade].filter(Boolean).join(', '), continuity: ['Location: ' + loc.name + (loc.locked ? ' (locked Master Location)' : ''), ...(loc.uncertain || []).map(u => 'Uncertain: ' + u), ...scene.cast.map(cid => `${chars[cid].name} wardrobe: ${chars[cid].wardrobe || 'as reference sheet'}`)], notes: s.notes };
  };
  const packageFor = async shots => ({
    scene, location: loc.name,
    locRefs: loc.refs.map(r => ({ view: r.view, imageId: r.imageId })),
    charRefs: scene.cast.filter(cid => chars[cid].sheetId).map(cid => ({ name: chars[cid].name, imageId: chars[cid].sheetId })),
    shots: await Promise.all(shots.map(async s => { if (!s.passes?.start) { const p = passesFor(s, 'start', 0); s.passes = { ...(s.passes || {}), start: await storePasses(p) }; s.meta = s.meta || shotMeta(s, p); } return s; })).then(list => list.map(s => ({ name: s.name, meta: s.meta, passes: s.passes, prompt: s.lastPrompt?.start || '', startFrameId: s.frames.start.find(f => f.approved)?.imageId || s.frames.start[0]?.imageId, endFrameId: s.frames.end.find(f => f.approved)?.imageId, midFrameIds: s.frames.mid.filter(f => f.approved).map(f => f.imageId) }))),
  });
  // render control passes + metadata for every shot (used by storyboard & package export)
  const prepareAll = async () => {
    for (const s of scene.shots) {
      const p = passesFor(s, 'start', 0);
      s.passes = { ...(s.passes || {}), start: await storePasses(p, s.passes?.start) };
      s.meta = shotMeta(s, p);
      if (s.endMoment || s.camEnd) { const pe = passesFor(s, 'end', 1); s.passes.end = await storePasses(pe, s.passes?.end); }
    }
    await store.putDoc(prod);
  };
  const storePasses = async (p, old) => {
    if (old) for (const id of Object.values(old)) if (id) store.delBlob(id);
    const out = {};
    for (const n of ['beauty', 'depth', 'lineart', 'seg']) out[n] = await store.putBlob(await (await fetch(p[n])).blob());
    return out;
  };
  window.__raven = { scene, world, passesFor, packageFor, analyzeShot, vp, refsFor, promptFor };

  world.setLocation(loc); vp.fitOrtho(); vp.frameLocation();
  refreshWorld(); drawTools(); drawTimeline(); drawPanel();
  // start looking through camera A if the scene has cast
  if (scene.cast.length && scene.cameras[0]) { vp.controls.target.set(0, 1, 0); }
}

// ---------- storyboard ----------
async function storyboard(prodId, sceneIdx) {
  const prod = await store.getDoc(prodId);
  const scene = prod.scenes[+sceneIdx || 0];
  const loc = await store.getDoc(scene.locationId);
  app.append(topbar(scene.name + ' — storyboard', [btn('←', () => go(`#/scene/${prodId}/${sceneIdx}`), 'ghost')], []));
  const body = h('main', { class: 'pad' }); app.append(body);
  const panels = [];
  for (const s of scene.shots) {
    const fr = s.frames.start.find(f => f.approved) || s.frames.start[0];
    const img = fr ? await store.blobURL(fr.imageId) : (s.passes?.start?.beauty ? await store.blobURL(s.passes.start.beauty) : '');
    const end = s.frames.end.find(f => f.approved);
    panels.push({ s, img, end: end ? await store.blobURL(end.imageId) : null, title: s.name, lines: [s.meta ? `${s.meta.focal}mm · ${s.meta.angle}` : '', s.meta?.cameraMove || '', (s.meta?.actorMoves || []).join(' ')] });
  }
  body.append(row(btn('Export storyboard sheet (PNG)', async () => { const b = await storyboardSheet(panels, { title: `${prod.name} — ${scene.name}`, cols: 3, aspect: 9 / 16 }); download(b, 'storyboard.png'); }, 'pri'),
    btn('Export production package (ZIP)', async e => {
      e.target.disabled = true; e.target.textContent = 'Packing…';
      try {
        // build packages without the director's world: use stored passes/meta
        const chars = Object.fromEntries((await store.allDocs('character')).map(c => [c.id, c]));
        const pkg = { scene, location: loc.name, locRefs: loc.refs.map(r => ({ view: r.view, imageId: r.imageId })), charRefs: scene.cast.filter(c => chars[c]?.sheetId).map(c => ({ name: chars[c].name, imageId: chars[c].sheetId })), shots: scene.shots.map(s => ({ name: s.name, meta: s.meta || { shot: s.name, aspect: '9:16', cameraMove: s.move, actorMoves: [], focal: '', angle: '', lighting: '', look: '' }, passes: s.passes || {}, prompt: s.lastPrompt?.start || '', startFrameId: (s.frames.start.find(f => f.approved) || s.frames.start[0])?.imageId, endFrameId: s.frames.end.find(f => f.approved)?.imageId, midFrameIds: s.frames.mid.filter(f => f.approved).map(f => f.imageId) })) };
        download(await exportPackage(pkg), `${scene.name.replace(/[^a-z0-9]+/gi, '_')}_package.zip`);
      } catch (err) { toast(err.message, 'err'); }
      e.target.disabled = false; e.target.textContent = 'Export production package (ZIP)';
    })));
  body.append(h('p', { class: 'muted small' }, 'Each panel shows the approved start frame (and end frame for moving shots), or the layout render if no keyframe is generated yet. Layouts and metadata refresh every time you open the storyboard from the director.'));
  body.append(h('div', { class: 'board' }, panels.map((p, i) => h('div', { class: 'panel-card' }, h('div', { class: 'pimgs' }, p.img ? h('img', { src: p.img }) : h('div', { class: 'empty small' }, 'not rendered'), p.end ? h('img', { src: p.end }) : null), h('b', {}, p.title), ...p.lines.filter(Boolean).map(l => h('small', { class: 'muted' }, l))))));
}

// ---------- boot ----------
(async () => {
  const s = await store.kvGet('settings'); if (s) settings = { ...settings, ...s, keys: { ...(s.keys || {}) }, models: { ...(s.models || {}) } };
  // Never fail silently: show any error from a button action as a message.
  window.addEventListener('unhandledrejection', e => toast(String(e.reason?.message || e.reason || 'Something went wrong'), 'err'));
  if (!window.RAVEN_SINGLE && 'serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
  route();
})();
