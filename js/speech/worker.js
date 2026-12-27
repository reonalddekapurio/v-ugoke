// The voice itself: Kokoro-82M (Apache-2.0), run in the browser. Nothing leaves this computer.
// The weights are stored as int8 (int16 for the part that decides timing and melody) with one scale per row and turned back into float32 here: a quarter of the download, full speed.
import * as ort from '../../vendor/ort/ort.wasm.min.mjs';
import { G2P } from './g2p.js';
const BASE = new URL('../../vendor/kokoro/', import.meta.url), STORE = 'v-ugoke-voice-1';
const VOCAB = Object.fromEntries([...';:,.!?'].map((c, i) => [c, i + 1]).concat(Object.entries({ '—': 9, '…': 10, '"': 11, '(': 12, ')': 13, '“': 14, '”': 15, ' ': 16, A: 24, I: 25, O: 31, Q: 33, S: 35, T: 36, W: 39, Y: 41, 'ᵊ': 42, a: 43, b: 44, d: 46, e: 47, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, o: 57, p: 58, r: 60, s: 61, t: 62, u: 63, v: 64, w: 65, x: 66, z: 68, 'ɑ': 69, 'ɐ': 70, 'ɒ': 71, 'æ': 72, 'ɔ': 76, 'ð': 81, 'ʤ': 82, 'ə': 83, 'ɛ': 86, 'ɜ': 87, 'ɡ': 92, 'ɪ': 102, 'ŋ': 112, 'θ': 119, 'ɹ': 123, 'ɾ': 125, 'ʃ': 131, 'ʧ': 133, 'ʊ': 135, 'ʌ': 138, 'ʒ': 147, 'ʔ': 148, 'ˈ': 156, 'ˌ': 157, 'ː': 158, 'ᵻ': 177 })));

async function get(name, onBytes) {
  const url = new URL(name, BASE).href; let store = null;
  try { store = await caches.open(STORE); const r = await store.match(url); if (r) { const b = await r.arrayBuffer(); if (onBytes) onBytes(b.byteLength); return b; } } catch (e) { store = null; }
  const r = await fetch(url); if (!r.ok) throw new Error('声のデータを読み込めませんでした(' + name + ')');
  const parts = [], rd = r.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; if (onBytes) onBytes(value.length); }
  const b = new Uint8Array(n); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; }
  if (store) try { await store.put(url, new Response(b)); } catch (e) { /* no room: it is loaded again next time */ }
  return b.buffer;
}
const json = async n => JSON.parse(new TextDecoder().decode(await get(n)));

let session = null, loading = null; const g2p = {}, voices = {};
function load(say) {
  return loading = loading || (async () => {
    const meta = await json('weights.json'); let got = 0;
    const step = n => { got += n; say(Math.min(0.92, got / meta.bytes * 0.92)); };
    const chunks = []; for (let i = 0; i < meta.parts; i++) chunks.push(new Uint8Array(await get(`weights${i}.bin`, step)));
    const size = chunks[0].length, full = new Float32Array(meta.full / 4), one = new Uint8Array(4), f1 = new Float32Array(one.buffer);
    let at = 0, out = 0; const byte = i => chunks[Math.floor(i / size)][i % size];
    for (const [kind, rows, cols] of meta.tensors) {
      if (!kind) { for (let i = 0; i < rows * cols; i++) { for (let k = 0; k < 4; k++) one[k] = byte(at++); full[out++] = f1[0]; } continue; }
      const sc = new Float32Array(rows); for (let i = 0; i < rows; i++) { for (let k = 0; k < 4; k++) one[k] = byte(at++); sc[i] = f1[0]; }
      if (kind === 2) { for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) { const lo = byte(at++); full[out++] = ((byte(at++) << 24 >> 16) | lo) * sc[r]; } at = (at + 3) & ~3; continue; }
      for (let r = 0; r < rows; r++) { const s = sc[r]; let c = Math.floor(at / size), o = at - c * size, d = chunks[c]; for (let i = 0; i < cols; i++) { if (o === size) { d = chunks[++c]; o = 0; } full[out++] = (d[o++] << 24 >> 24) * s; } at += cols; }
      at = (at + 3) & ~3;
    }
    chunks.length = 0; say(0.94);
    ort.env.wasm.wasmPaths = new URL('../../vendor/ort/', import.meta.url).href;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1)) : 1;
    session = await ort.InferenceSession.create(new Uint8Array(await get('graph.onnx')), { executionProviders: ['wasm'], externalData: [{ path: 'w.bin', data: new Uint8Array(full.buffer) }] });
    say(1);
  })().catch(e => { loading = null; throw e; });
}
async function reader(lang) { return g2p[lang] = g2p[lang] || new G2P(await json(lang + '.json'), lang === 'gb'); }

export async function handle(q, say) {
  const lang = q.voice[0] === 'b' ? 'gb' : 'us', G = await reader(lang), own = new Map(q.words || []);
  if (q.type === 'read') return G.run(q.text, own);
  await load(say);
  const { ps, unsure } = G.run(q.text, own);
  const V = voices[q.voice] = voices[q.voice] || new Float32Array(await get(`voice_${q.voice}.bin`));
  const ids = [...ps].map(c => VOCAB[c]).filter(v => v !== undefined).slice(0, 508); if (!ids.length) return { ps, unsure, audio: new Float32Array(0) };
  const input = Object.fromEntries(session.inputNames.map(n => [n, /tok|ids/.test(n) ? new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0].map(BigInt)), [1, ids.length + 2])
    : n === 'style' ? new ort.Tensor('float32', V.slice((ids.length - 1) * 256, ids.length * 256), [1, 256]) : new ort.Tensor('float32', [q.speed], [1])]));
  const r = await session.run(input);
  return { ps, unsure, audio: Float32Array.from(r[session.outputNames[0]].data) };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let line = Promise.resolve();
  self.onmessage = e => { const { id, ...q } = e.data; line = line.then(async () => {
    try { const r = await handle(q, p => self.postMessage({ id, progress: p })); self.postMessage({ id, result: r }, r.audio ? [r.audio.buffer] : []); }
    catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
  }); };
  self.postMessage({ ready: true });
}
