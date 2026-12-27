// Small helpers shared by the app.
const loaded = new Map();
export function loadScript(src) {
  if (loaded.has(src)) return loaded.get(src);
  const p = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('読み込めませんでした: ' + src));
    document.head.appendChild(s);
  });
  loaded.set(src, p);
  return p;
}

// ---------- settings (localStorage) ----------
const KEY = 'v-ugoke:settings';
export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
}
export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode */ }
}

// ---------- IndexedDB: last model + Live2D core ----------
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('v-ugoke', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function idbSet(key, val) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch (e) { /* storage unavailable */ }
}
export async function idbGet(key) {
  try {
    const d = await db();
    return await new Promise((res, rej) => { const r = d.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  } catch (e) { return undefined; }
}

// ---------- saving a file ----------
// In a claude.ai artifact the page asks the "downloads" capability; elsewhere a normal download link.
let dlCap;
export async function saveFile(name, blob) {
  if (dlCap === undefined) {
    try { dlCap = window.claude ? await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 4000))]) : null; }
    catch (e) { dlCap = null; }
  }
  if (dlCap) { await dlCap.save({ filename: name, data: blob }); return; }
  // phones: the share sheet can put the video straight into Photos
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare) {
    const f = new File([blob], name, { type: blob.type.split(';')[0] });
    if (navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f] }); return; }
      catch (e) { if (e.name === 'AbortError') throw Object.assign(new Error('declined'), { code: 'declined' }); }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export const stamp = () => {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
};

// File list helpers: give every file a path, so Live2D can find its textures etc.
export function withPaths(files) {
  return files.map(f => {
    if (!f.webkitRelativePath) Object.defineProperty(f, 'webkitRelativePath', { value: f.name });
    return f;
  });
}
export async function unzipToFiles(blob) {
  const zip = await window.JSZip.loadAsync(blob);
  const out = [];
  const entries = Object.values(zip.files).filter(e => !e.dir && !/__MACOSX|\.DS_Store/.test(e.name));
  for (const e of entries) {
    const b = await e.async('blob');
    const f = new File([b], e.name.split('/').pop());
    Object.defineProperty(f, 'webkitRelativePath', { value: e.name });
    out.push(f);
  }
  return out;
}
