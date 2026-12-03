// Image-generation providers. Keys stay on this device (IndexedDB) and are sent only to the chosen provider.
import { blobToDataURL } from './store.js';

export const PROVIDERS = {
  gemini: { name: 'Google Gemini (Nano Banana)', defaultModel: 'gemini-3-pro-image-preview', keyLabel: 'Gemini API key (aistudio.google.com)' },
  fal: { name: 'fal.ai', defaultModel: 'fal-ai/nano-banana-pro/edit', keyLabel: 'fal.ai API key' },
  manual: { name: 'Manual (export → generate anywhere → import)', defaultModel: '', keyLabel: '' },
};

const GEMINI_ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
function nearestAspect(a) {
  const map = { '1.85:1': '16:9', '2.39:1': '21:9' };
  return GEMINI_ASPECTS.includes(a) ? a : (map[a] || '16:9');
}

function splitDataURL(u) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(u);
  return { mime: m[1], data: m[2] };
}

// images: [{ dataURL, label }], returns Blob
export async function generateImage({ provider, apiKey, model, prompt, images, aspect, resolution = '2K', signal }) {
  if (provider === 'gemini') return gemini({ apiKey, model, prompt, images, aspect, resolution, signal });
  if (provider === 'fal') return fal({ apiKey, model, prompt, images, aspect, resolution, signal });
  throw new Error('Manual provider: use Export package, generate externally, then Import result.');
}

async function gemini({ apiKey, model, prompt, images, aspect, resolution, signal }) {
  if (!apiKey) throw new Error('Add your Gemini API key in Settings.');
  const parts = [];
  images.forEach((im, i) => {
    parts.push({ text: `Image ${i + 1} — ${im.label}:` });
    const { mime, data } = splitDataURL(im.dataURL);
    parts.push({ inline_data: { mime_type: mime, data } });
  });
  parts.push({ text: prompt });
  const imageConfig = { aspectRatio: nearestAspect(aspect) };
  if (/pro|3/.test(model) && resolution) imageConfig.imageSize = resolution;
  const body = { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig } };
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error?.message || `Gemini error ${res.status}`);
  const cand = j.candidates?.[0];
  const img = cand?.content?.parts?.find(p => p.inlineData || p.inline_data);
  if (!img) throw new Error('No image returned' + (cand?.finishReason ? ` (${cand.finishReason})` : '') + (j.promptFeedback?.blockReason ? ` — blocked: ${j.promptFeedback.blockReason}` : ''));
  const d = img.inlineData || img.inline_data;
  return (await fetch(`data:${d.mimeType || d.mime_type};base64,${d.data}`)).blob();
}

async function fal({ apiKey, model, prompt, images, aspect, resolution, signal }) {
  if (!apiKey) throw new Error('Add your fal.ai API key in Settings.');
  const body = { prompt, image_urls: images.map(i => i.dataURL), num_images: 1, aspect_ratio: nearestAspect(aspect), output_format: 'png' };
  if (resolution) body.resolution = resolution;
  const res = await fetch(`https://fal.run/${model}`, { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Key ${apiKey}` }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.detail?.[0]?.msg || j.detail || j.error || `fal error ${res.status}`);
  const url = j.images?.[0]?.url;
  if (!url) throw new Error('No image returned by fal.ai');
  return (await fetch(url)).blob();
}

// ---- AI-assisted location layout from reference photos (Gemini text model, JSON out) ----
export const LAYOUT_SCHEMA_HINT = `Return ONLY JSON:
{"kind":"interior"|"exterior","name":string,"period":string,
 "dims":{"w":number,"d":number,"h":number},
 "wallColor":"#hex","floorColor":"#hex",
 "walls":{"N":{"unknown":bool,"open":bool},"S":{...},"E":{...},"W":{...}},
 "openings":[{"wall":"N|S|E|W","type":"door|window","offset":number,"width":number,"height":number,"sill":number,"label":string}],
 "props":[{"type":one of TYPES,"label":string,"x":number,"z":number,"rotY":number,"w":number,"d":number,"h":number,"color":"#hex","notes":string}],
 "lighting":{"sunAz":number,"sunEl":number,"sunTemp":number,"timeLabel":string},
 "uncertain":[string]}
Coordinates in metres. Origin at room/space centre on the floor. +x = right and -z = "north" = the wall facing the camera in the MASTER photo; +z = south = behind the master camera. Opening offset = metres from wall centre, measured left(-) to right(+) as seen from INSIDE facing that wall. rotY in degrees, 0 means the prop's front faces +z (toward the master camera), 90 faces +x. Mark walls the photos do not show as unknown:true. Exterior: use a ground area for dims (h = tallest structure). List uncertain areas briefly.`;

export async function aiLayout({ apiKey, model = 'gemini-2.5-flash', images, types, notes = '' }) {
  if (!apiKey) throw new Error('Add your Gemini API key in Settings to use AI layout.');
  const parts = [{ text: `You are a film production designer and surveyor. The images are references of ONE physical location from different views (labelled). Reconstruct a consistent top-down layout so a 3D previs set can be built. Estimate realistic dimensions from standard object sizes (doors ≈ 2.05 m tall, chairs seat ≈ 0.46 m). TYPES: ${types.join(', ')}. ${notes}\n${LAYOUT_SCHEMA_HINT}` }];
  for (const im of images) {
    parts.push({ text: `View: ${im.label}` });
    const { mime, data } = splitDataURL(im.dataURL);
    parts.push({ inline_data: { mime_type: mime, data } });
  }
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error?.message || `Gemini error ${res.status}`);
  const txt = j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  const m = txt.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI returned no layout');
  return JSON.parse(m[0]);
}

export async function blobsToRefs(list) {
  const out = [];
  for (const { blob, label } of list) if (blob) out.push({ dataURL: await blobToDataURL(blob), label });
  return out;
}
