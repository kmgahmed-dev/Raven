// Local-first storage: IndexedDB for documents and image blobs.
const DB_NAME = 'raven-studio';
const DB_VER = 1;
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('docs')) {
        const s = d.createObjectStore('docs', { keyPath: 'id' });
        s.createIndex('type', 'type');
      }
      if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => rej(t.error);
  }));
}

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

export async function putDoc(doc) {
  doc.updated = Date.now();
  await tx('docs', 'readwrite', s => s.put(structuredClone(doc)));
  return doc;
}
export const getDoc = id => tx('docs', 'readonly', s => s.get(id));
export const delDoc = id => tx('docs', 'readwrite', s => s.delete(id));
export function allDocs(type) {
  return tx('docs', 'readonly', s => s.index('type').getAll(type))
    .then(a => (a || []).sort((x, y) => (y.updated || 0) - (x.updated || 0)));
}

export async function putBlob(blob, id = uid('img_')) {
  await tx('blobs', 'readwrite', s => s.put(blob, id));
  return id;
}
export const getBlob = id => tx('blobs', 'readonly', s => s.get(id));
export const delBlob = id => tx('blobs', 'readwrite', s => s.delete(id));

const urlCache = new Map();
export async function blobURL(id) {
  if (!id) return '';
  if (urlCache.has(id)) return urlCache.get(id);
  const b = await getBlob(id);
  if (!b) return '';
  const u = URL.createObjectURL(b);
  urlCache.set(id, u);
  return u;
}

export const kvGet = k => tx('kv', 'readonly', s => s.get(k));
export const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));

export async function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}
export async function dataURLToBlob(u) { return (await fetch(u)).blob(); }

// Downscale an uploaded image so local storage and API payloads stay reasonable.
// Decode a photo from the phone. createImageBitmap first (fast, applies EXIF rotation),
// then an <img> element as a fallback; HEIC photos cannot be decoded by Chrome on Android.
async function decodeImage(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* fall back */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.decoding = 'async'; img.src = url;
    await img.decode();
    return img;
  } catch (e) {
    const heic = /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name || '');
    throw new Error(heic
      ? `"${file.name}" is a HEIC photo, which the browser can't read. In Samsung Camera turn off Settings → Advanced picture options → High efficiency pictures, or share/save the photo as JPG.`
      : `Couldn't read "${file.name || 'this file'}" as an image. Use a JPG or PNG.`);
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
export async function normalizeImage(file, maxSide = 2048, type = 'image/jpeg', q = 0.9) {
  const bmp = await decodeImage(file);
  const bw = bmp.width || bmp.naturalWidth, bh = bmp.height || bmp.naturalHeight;
  if (!bw || !bh) throw new Error(`"${file.name || 'This file'}" looks empty.`);
  const s = Math.min(1, maxSide / Math.max(bw, bh));
  const c = document.createElement('canvas');
  c.width = Math.round(bw * s); c.height = Math.round(bh * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  const out = await new Promise(r => c.toBlob(r, type, q));
  if (!out) throw new Error('The phone ran out of memory while preparing this image. Try a smaller photo.');
  return out;
}

// Whole-library backup / restore (JSON with embedded images).
export async function exportAll() {
  const docs = await tx('docs', 'readonly', s => s.getAll());
  const keys = await tx('blobs', 'readonly', s => s.getAllKeys());
  const blobs = {};
  for (const k of keys) blobs[k] = await blobToDataURL(await getBlob(k));
  return { app: 'raven', version: 1, exported: new Date().toISOString(), docs, blobs };
}
export async function importAll(data) {
  if (data.app !== 'raven') throw new Error('Not a RAVEN backup file');
  for (const [k, v] of Object.entries(data.blobs || {})) await putBlob(await dataURLToBlob(v), k);
  for (const d of data.docs || []) await tx('docs', 'readwrite', s => s.put(d));
}
