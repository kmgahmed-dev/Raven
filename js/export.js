// Storyboard sheets and production packages for Kling / Google Flow (Veo).
import { getBlob, blobToDataURL } from './store.js';

export function download(blobOrUrl, name) {
  const a = document.createElement('a');
  a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const slug = s => String(s || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

async function loadImg(src) { const i = new Image(); i.src = src; await i.decode(); return i; }

// panels: [{ img (url), title, lines: [] }]
export async function storyboardSheet(panels, { title = 'Storyboard', cols = 3, aspect = 9 / 16 } = {}) {
  const pw = aspect < 1 ? 420 : 560, ph = Math.round(pw / aspect), pad = 28, textH = 96, headH = 90;
  const rows = Math.ceil(panels.length / cols);
  const c = document.createElement('canvas');
  c.width = pad + cols * (pw + pad); c.height = headH + rows * (ph + textH + pad) + pad;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#111'; g.font = 'bold 34px system-ui, sans-serif'; g.fillText(title, pad, 54);
  g.font = '16px system-ui, sans-serif'; g.fillStyle = '#555'; g.fillText('RAVEN · ' + new Date().toLocaleDateString(), pad, 78);
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i]; const col = i % cols, row = Math.floor(i / cols);
    const x = pad + col * (pw + pad), y = headH + row * (ph + textH + pad);
    g.fillStyle = '#222'; g.fillRect(x - 2, y - 2, pw + 4, ph + 4);
    if (p.img) { try { const im = await loadImg(p.img); const s = Math.max(pw / im.width, ph / im.height); const w = im.width * s, h = im.height * s; g.save(); g.beginPath(); g.rect(x, y, pw, ph); g.clip(); g.drawImage(im, x + (pw - w) / 2, y + (ph - h) / 2, w, h); g.restore(); } catch { } }
    g.fillStyle = '#111'; g.font = 'bold 18px system-ui, sans-serif'; g.fillText(p.title || `Panel ${i + 1}`, x, y + ph + 26);
    g.font = '14px system-ui, sans-serif'; g.fillStyle = '#333';
    (p.lines || []).slice(0, 3).forEach((ln, k) => g.fillText(String(ln).slice(0, Math.floor(pw / 7.2)), x, y + ph + 48 + k * 19));
  }
  return new Promise(r => c.toBlob(r, 'image/png'));
}

function videoPrompt(shot, platform) {
  const m = shot.meta;
  const lines = [];
  if (platform === 'kling') {
    lines.push(`[Start frame: start.png${shot.endFrameId ? ' | End frame: end.png' : ''}]`);
    lines.push(`${m.duration || 5}s, ${m.aspect}. ${m.cameraMove}.`);
    if (m.actorMoves.length) lines.push(m.actorMoves.join(' '));
    lines.push(`Lens ${m.focal}mm look, ${m.angle}. ${m.lighting}.`);
    lines.push(`Keep identity, wardrobe and set exactly as the frames. No new objects, no cuts, no morphing, no camera shake unless stated.`);
  } else {
    lines.push(`Cinematic shot, ${m.aspect}, ${m.duration || 8} seconds, starting exactly on the provided first frame${shot.endFrameId ? ' and ending on the provided last frame' : ''}.`);
    lines.push(`Camera: ${m.focal}mm lens, ${m.angle}; movement: ${m.cameraMove}.`);
    if (m.actorMoves.length) lines.push(`Action: ${m.actorMoves.join(' ')}`);
    lines.push(`Lighting: ${m.lighting}. Look: ${m.look}.`);
    lines.push(`Continuity: same location, same character faces and wardrobe as the reference images; architecture and props stay fixed; no added people, no text.`);
  }
  return lines.join('\n');
}

// pkg: { scene, shots: [{ name, meta, startFrameId, endFrameId, midFrameIds, passes:{start:{beauty,depth,lineart,seg}}, prompt }], charRefs:[{name, imageId}], locRefs:[{view,imageId}] }
export async function exportPackage(pkg) {
  const JSZip = window.JSZip;
  const zip = new JSZip();
  const root = zip.folder(slug(pkg.scene.name));
  const refs = root.folder('references');
  for (const r of pkg.locRefs) { const b = await getBlob(r.imageId); if (b) refs.file(`location_${slug(r.view)}_${r.imageId.slice(-5)}.jpg`, b); }
  for (const r of pkg.charRefs) { const b = await getBlob(r.imageId); if (b) refs.file(`character_${slug(r.name)}.jpg`, b); }
  const manifest = { app: 'RAVEN Virtual Cinematography Studio', exported: new Date().toISOString(), scene: pkg.scene.name, location: pkg.location, characters: pkg.charRefs.map(c => c.name), shots: [] };
  let n = 1;
  for (const s of pkg.shots) {
    const f = root.folder(`${String(n).padStart(2, '0')}_${slug(s.name)}`); n++;
    if (s.startFrameId) { const b = await getBlob(s.startFrameId); if (b) f.file('start.png', b); }
    if (s.endFrameId) { const b = await getBlob(s.endFrameId); if (b) f.file('end.png', b); }
    for (const [i, id] of (s.midFrameIds || []).entries()) { const b = await getBlob(id); if (b) f.file(`intermediate_${i + 1}.png`, b); }
    const ctl = f.folder('control');
    for (const [k, passes] of Object.entries(s.passes || {})) for (const [p, id] of Object.entries(passes || {})) { const b = id && await getBlob(id); if (b) ctl.file(`${k}_${p}.png`, b); }
    f.file('kling_prompt.txt', videoPrompt(s, 'kling'));
    f.file('veo_flow_prompt.txt', videoPrompt(s, 'veo'));
    if (s.prompt) f.file('keyframe_image_prompt.txt', s.prompt);
    f.file('shot.json', JSON.stringify(s.meta, null, 2));
    manifest.shots.push({ name: s.name, ...s.meta });
  }
  root.file('manifest.json', JSON.stringify(manifest, null, 2));
  root.file('README.txt', `RAVEN production package — ${pkg.scene.name}\n\nEach numbered shot folder contains:\n  start.png / end.png  approved keyframes (use as first/last frame in Kling or Flow/Veo)\n  control/*.png        layout, depth, line-art and segmentation passes rendered from the 3D set\n  kling_prompt.txt     paste into Kling (image-to-video, start + end frame)\n  veo_flow_prompt.txt  paste into Google Flow / Veo (frames-to-video)\n  shot.json            camera, lens, movement, blocking and lighting metadata\nreferences/ holds the location and character references used.\n`);
  return zip.generateAsync({ type: 'blob' });
}
