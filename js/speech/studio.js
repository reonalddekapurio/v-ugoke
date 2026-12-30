// セリフから声を作る: type lines, choose a voice, hear them, hand the whole thing to the lip sync.
import { clear, resample, shape } from './shape.js';
import { isJapanese } from './ja.js';
const $ = id => document.getElementById(id), RATE = 24000, KEY = 'vugoke:script';
// the first three are blends of Kokoro voices, made younger by shape.js
export const VOICES = [['cute_jp', 'お姉さん・日本人らしい(おすすめ)'], ['cute_soft', 'かわいい・ふんわり'], ['cute_clear', 'かわいい・英語が自然'], ['af_heart', '自然・落ち着き'], ['af_bella', '明るめ'], ['af_aoede', 'やわらかめ'], ['af_sarah', 'はっきり'], ['af_sky', '軽め'], ['af_nicole', 'ささやき声'], ['bf_emma', 'イギリス英語・上品'], ['bf_isabella', 'イギリス英語・落ち着き'], ['am_michael', '男性・落ち着き'], ['am_puck', '男性・明るめ']];
const SHAPE = { cute_jp: { form: 1.04, semi: -0.5, range: 1.1, pace: 0.968 }, cute_soft: { form: 1.1, semi: 3, range: 1.2 }, cute_clear: { form: 1.12, semi: 4.5, range: 1.3 } };

// ---------- the engine: in a worker, or on the page where workers are not allowed ----------
let worker = null, local = null, seq = 0; const wait = new Map();
function start() {
  return new Promise(done => {
    let w; const fall = () => { if (worker || local) return; local = import('./worker.js'); done(); };
    try { w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); } catch (e) { fall(); return; }
    w.onerror = () => fall();
    w.onmessage = e => {
      const { id, ready, progress, result, error } = e.data;
      if (ready) { worker = w; done(); return; }
      const q = wait.get(id); if (!q) return;
      if (progress != null) { q.say(progress); return; }
      wait.delete(id); error ? q.no(new Error(error)) : q.ok(result);
    };
  });
}
let started = null;
async function ask(q, say = () => {}) {
  await (started = started || start());
  if (local) return (await local).handle(q, say);
  return new Promise((ok, no) => { const id = ++seq; wait.set(id, { ok, no, say }); worker.postMessage({ id, ...q }); });
}

// ---------- sound helpers ----------
function tidy(x) {                                            // cut the silence, same loudness for every line, soft ends
  let a = 0, b = x.length - 1; while (a < b && Math.abs(x[a]) < 0.006) a++; while (b > a && Math.abs(x[b]) < 0.006) b--;
  a = Math.max(0, a - RATE * 0.03 | 0); b = Math.min(x.length, b + RATE * 0.07 | 0); const y = x.slice(a, b);
  let e = 0, n = 0, m = 0; for (const v of y) { const w = Math.abs(v); m = Math.max(m, w); if (w > 0.01) { e += v * v; n++; } }
  const g = n ? Math.min(0.1 / Math.sqrt(e / n), 0.95 / m) : 1, f = Math.min(240, y.length >> 1);
  for (let i = 0; i < y.length; i++) y[i] *= g * Math.min(1, i / f, (y.length - 1 - i) / f);
  return y;
}
export function wav(x) {
  const b = new DataView(new ArrayBuffer(44 + x.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, RATE, true); b.setUint32(28, RATE * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return new Blob([b.buffer], { type: 'audio/wav' });
}

// ---------- the panel ----------
export function initStudio({ expressions, context, status, onVoice, save, stopApp }) {
  let D = { v: 'cute_jp', pitch: 0, speed: 0.95, lines: [{ t: "Wake up, human. It's Saturday.", ex: 'soft', gap: 0.4 }, { t: "Today, we're going somewhere most tourists never see.", ex: 'idea', gap: 0.4 }, { t: '今日は、観光客があまり来ない場所に行くよ。', ex: 'happy', gap: 0.4 }], words: [] };
  try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && Array.isArray(o.lines) && o.lines.length) D = { ...D, ...o }; } catch (e) { /* first visit */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { /* private window */ } };
  const made = new Map(), unsure = new Map(); let busy = false, node = null, stop = false;
  const box = $('say-lines');
  if (!VOICES.some(v => v[0] === D.v)) D.v = 'cute_jp';
  // every voice has a short recording of its own, so it can be heard before the big download
  const list = $('say-voices'), tape = new Audio(); let heard = null;
  list.innerHTML = VOICES.map(([k, n]) => `<li><button class="hear" data-k="${k}" aria-label="${n}の見本を聴く">▶</button><button class="pick" role="radio" data-k="${k}">${n}</button></li>`).join('');
  const showVoice = () => { for (const b of list.querySelectorAll('.pick')) b.setAttribute('aria-checked', b.dataset.k === D.v); }; showVoice();
  const quiet = () => { tape.pause(); heard = null; for (const b of list.querySelectorAll('.hear')) b.textContent = '▶'; };
  tape.addEventListener('ended', quiet);
  list.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const k = b.dataset.k;
    if (b.classList.contains('pick')) { if (D.v !== k) { D.v = k; showVoice(); keep(); stale(); } return; }
    const same = heard === k; quiet(); if (same) return;
    hush(); stopApp(); heard = k; b.textContent = '■'; tape.src = new URL(`../../samples/${k}.mp3`, import.meta.url).href;
    tape.play().catch(err => { if (heard === k && err.name !== 'AbortError') { quiet(); $('say-state').textContent = '見本を再生できませんでした'; } });
  });
  const words = () => D.words.filter(w => w[0] && w[1]).map(([a, b]) => [a.toLowerCase().trim(), b.trim()]);
  const keyOf = l => JSON.stringify([l.t.trim(), D.v, D.pitch, D.speed, words()]);

  const slide = (id, key, fmt) => { const el = $(id), v = $('v-' + id.slice(2)), show = () => { v.textContent = fmt(+el.value); }; el.value = D[key]; show(); el.addEventListener('input', () => { D[key] = +el.value; show(); keep(); stale(); }); };
  slide('r-say-pitch', 'pitch', v => (v > 0 ? '+' : '') + v); slide('r-say-speed', 'speed', v => v.toFixed(2) + '倍');

  // ---------- lines ----------
  function draw(focus) {
    box.textContent = '';
    D.lines.forEach((l, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<button class="btn small say-play" aria-label="${i + 1}行目を再生">▶</button><textarea rows="1" spellcheck="false" placeholder="日本語か英語のセリフ" aria-label="${i + 1}行目のセリフ"></textarea><button class="say-del" aria-label="${i + 1}行目を消す">×</button>
        <div class="say-opt"><label>表情 <select aria-label="${i + 1}行目の表情"><option value="">そのまま</option>${expressions.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label>間 <input type="number" min="0" max="10" step="0.1" aria-label="${i + 1}行目のあとの間(秒)"> 秒</label></div>`;
      const ta = li.querySelector('textarea'), sel = li.querySelector('select'), gap = li.querySelector('input');
      ta.value = l.t; sel.value = l.ex || ''; gap.value = l.gap;
      const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(40, ta.scrollHeight + 2) + 'px'; }; requestAnimationFrame(grow); li._grow = grow;
      ta.addEventListener('input', () => { l.t = ta.value; grow(); keep(); stale(); });
      ta.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); D.lines.splice(i + 1, 0, { t: ta.value.slice(ta.selectionEnd).trim(), ex: '', gap: 0.4 }); l.t = ta.value.slice(0, ta.selectionStart).trimEnd(); keep(); stale(); draw(i + 1); }
        else if (e.key === 'Backspace' && !ta.value && D.lines.length > 1) { e.preventDefault(); D.lines.splice(i, 1); keep(); stale(); draw(Math.max(0, i - 1)); }
      });
      ta.addEventListener('paste', e => {                     // a whole script becomes one line per row
        const L = (e.clipboardData.getData('text') || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean); if (L.length < 2) return;
        e.preventDefault(); const first = ta.value.trim() ? [] : [L.shift()]; if (first.length) l.t = first[0];
        D.lines.splice(i + 1, 0, ...L.map(t => ({ t, ex: '', gap: 0.4 }))); keep(); stale(); draw();
      });
      sel.addEventListener('change', () => { l.ex = sel.value; keep(); stale(); }); gap.addEventListener('change', () => { l.gap = Math.max(0, Math.min(10, +gap.value || 0)); gap.value = l.gap; keep(); stale(); });
      li.querySelector('.say-play').addEventListener('click', () => preview(i));
      li.querySelector('.say-del').addEventListener('click', () => { if (D.lines.length > 1) D.lines.splice(i, 1); else l.t = ''; keep(); stale(); draw(); });
      box.appendChild(li);
      if (focus === i) { ta.focus(); ta.setSelectionRange(0, 0); }
    });
  }
  document.addEventListener('v:tab', () => { for (const li of box.children) li._grow(); });
  $('say-add').addEventListener('click', () => { D.lines.push({ t: '', ex: '', gap: 0.4 }); keep(); stale(); draw(D.lines.length - 1); });
  let ready = false; function stale() { if (ready) { ready = false; $('say-state').textContent = 'セリフか設定を変えました。もう一度「口パクさせる」を押すと反映されます。'; } }

  // ---------- readings ----------
  function drawWords() {
    const ul = $('say-words'); ul.textContent = '';
    D.words.forEach((w, i) => {
      const li = document.createElement('li'); li.innerHTML = '<input type="text" placeholder="単語" aria-label="単語"><span>→</span><input type="text" placeholder="読み" aria-label="読み"><button class="say-del" aria-label="消す">×</button>';
      const [a, b] = li.querySelectorAll('input'); a.value = w[0]; b.value = w[1];
      a.addEventListener('change', () => { w[0] = a.value.trim(); keep(); stale(); }); b.addEventListener('change', () => { w[1] = b.value.trim(); keep(); stale(); });
      li.querySelector('button').addEventListener('click', () => { D.words.splice(i, 1); keep(); stale(); drawWords(); }); ul.appendChild(li);
    });
  }
  $('say-word').addEventListener('click', () => { D.words.push(['', '']); drawWords(); $('say-words').lastChild.querySelector('input').focus(); });
  function tellUnsure() {
    const s = [...new Set(D.lines.flatMap(l => unsure.get(l.t.trim()) || []))].filter(w => !D.words.some(x => x[0].toLowerCase() === w)), p = $('say-unsure'); p.textContent = ''; p.hidden = !s.length; if (!s.length) return;
    p.append('辞書にない単語です。読みを聴いて、違っていたら押して直してください: ');
    for (const w of s) { const b = document.createElement('button'); b.className = 'btn small'; b.textContent = w; b.addEventListener('click', () => { D.words.push([w, '']); drawWords(); $('say-dic').open = true; $('say-words').lastChild.querySelectorAll('input')[1].focus(); tellUnsure(); }); p.append(b); }
  }

  // ---------- making the voice ----------
  const progress = p => { const on = p < 1; $('say-bar').hidden = !on; $('say-fill').style.width = p * 100 + '%'; if (on) $('say-state').textContent = `声のデータを準備中 ${Math.round(p * 100)}%(初回だけ・英語 約110MB、日本語はさらに約24MB)`; };
  async function speak(l) {
    const k = keyOf(l); if (made.has(k)) return made.get(k);
    const S = SHAPE[D.v], fast = S ? S.form : 2 ** (D.pitch / 12);   // spoken slower, then played faster
    // Japanese: the voice sings the right accents itself, so the pitch is set there and not afterwards
    const ja = isJapanese(l.t), lift = ja && S ? Math.log(2) * (S.semi + D.pitch) / 12 - Math.log(S.form) : 0;
    const r = await ask({ type: 'say', text: l.t.trim(), voice: D.v, speed: D.speed * (S && S.pace || 1) * (ja ? 1.1 : 1) / fast, lift, words: words() }, progress);
    const x = tidy(ja && S ? clear(resample(r.audio, S.form)) : S ? shape(r.audio, S, D.pitch) : resample(r.audio, fast)); unsure.set(l.t.trim(), r.unsure); if (made.size > 200) made.delete(made.keys().next().value); made.set(k, x); return x;
  }
  function hush() { if (heard) quiet(); if (node) { node.onended = null; try { node.stop(); } catch (e) { /* already over */ } node = null; } for (const b of box.querySelectorAll('.say-play')) b.textContent = '▶'; }
  async function preview(i) {
    const was = box.children[i] && box.children[i].querySelector('.say-play').textContent === '■'; hush(); if (was || busy) return;
    const l = D.lines[i]; if (!l.t.trim()) return; stopApp();
    busy = true; const b = box.children[i].querySelector('.say-play'), old = $('say-state').textContent; b.textContent = '…';
    try {
      const c = context(), x = await speak(l); await c.resume(); $('say-state').textContent = ready ? old : ''; tellUnsure(); if (!x.length) return;
      const buf = c.createBuffer(1, x.length, RATE); buf.copyToChannel(x, 0); node = c.createBufferSource(); node.buffer = buf; node.connect(c.destination); node.onended = hush; node.start(); b.textContent = '■';
    } catch (e) { $('say-state').textContent = e.message; } finally { busy = false; if (b.textContent === '…') b.textContent = '▶'; }
  }
  async function all() {
    const L = D.lines.filter(l => l.t.trim()); if (!L.length) throw new Error('セリフを入れてください');
    const parts = []; for (const [i, l] of L.entries()) { if (stop) throw new Error('止めました'); if (!made.has(keyOf(l))) $('say-state').textContent = `声を作っています ${i + 1} / ${L.length} 行`; parts.push(await speak(l)); }
    const lead = 0.25, n = parts.reduce((s, x, i) => s + x.length + Math.round(L[i].gap * RATE), Math.round(lead * RATE)) + Math.round(0.2 * RATE), out = new Float32Array(n), marks = []; let o = Math.round(lead * RATE);
    parts.forEach((x, i) => { if (L[i].ex) marks.push({ t: Math.max(0, Math.round((o / RATE - 0.12) * 100) / 100), ex: L[i].ex }); out.set(x, o); o += x.length + Math.round(L[i].gap * RATE); });
    return { out, marks };
  }
  async function run(then) {
    if (busy) { stop = true; return; } hush(); stopApp(); busy = true; stop = false; const b = $('say-go'); b.textContent = '止める';
    try { context(); const r = await all(); tellUnsure(); await then(r); }
    catch (e) { $('say-state').textContent = e.message; } finally { busy = false; b.textContent = 'この声で口パクさせる'; $('say-bar').hidden = true; }
  }
  $('say-go').addEventListener('click', () => run(async ({ out, marks }) => {
    const buf = context().createBuffer(1, out.length, RATE); buf.copyToChannel(out, 0);
    await onVoice(wav(out), buf, marks); ready = true; $('say-state').textContent = `できました(${(out.length / RATE).toFixed(1)}秒)。このまま下の「動画を書き出す」へ進めます。`;
  }));
  $('say-save').addEventListener('click', () => run(async ({ out }) => { await save('serifu.wav', wav(out)); $('say-state').textContent = '音声を保存しました'; }));
  draw(); drawWords(); if (D.words.length) $('say-dic').open = true;
}
