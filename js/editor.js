// モデル調整: the in-app rig editor (what Live2D Cubism's modeller is used for, reduced to what matters here).
// Edits are kept per model in this browser and written into rig.json when the model is exported.
import { idbGet, idbSet } from './util.js';

const TUNE = [
  ['向きと体', [['turn', '左右の向き'], ['nod', '上下の向き'], ['tilt', '首のかたむき'], ['body', '体の連動'], ['breath', '呼吸']]],
  ['髪', [['hair', '長い髪の揺れ'], ['hairSoft', '髪のやわらかさ'], ['bangs', '前髪の揺れ']]],
  ['表情', [['eyeDepth', '目の立体感'], ['blinkSpeed', 'まばたきの速さ'], ['brow', '眉の動き'], ['mouth', '口の開き']]],
];
const PARTS = [['face', '顔'], ['eyeL', '目(画面の左)'], ['eyeR', '目(画面の右)'], ['eyes', '両目'], ['browL', '眉(画面の左)'], ['browR', '眉(画面の右)'], ['mouth', '口'],
  ['frontHair', '前髪'], ['ornament', '髪飾り'], ['sideHairL', '横髪(画面の左)'], ['sideHairR', '横髪(画面の右)'], ['backHair', '後ろ髪'], ['neck', '首'], ['body', '体'],
  ['fx.blush', '頬の赤み'], ['fx.sweat', '汗'], ['fx.anger', '怒りマーク'], ['fx.sparkle', 'キラキラ'], ['fx.idea', 'ひらめき'], ['fx.blushLine', '照れの線']];
const C = { face: '#2457f5', neck: '#e5284b', hair: '#12a36b', waist: '#e08600' };
const ZERO = { yaw: 0, pitch: 0, roll: 0, eyeL: 0, eyeR: 0, mouth: 0, eyeX: 0, eyeY: 0 };
const TESTS = [
  ['all', 'ぜんぶ', t => { const s = Math.sin; return { yaw: s(t * 1.5), pitch: 0.7 * s(t * 1.1 + 1), roll: 12 * s(t * 0.9), mouth: Math.max(0, s(t * 7)) * (s(t * 0.8) > 0 ? 1 : 0), eyeL: s(t * 1.9) > 0.93 ? 1 : 0, eyeR: s(t * 1.9) > 0.93 ? 1 : 0 }; }],
  ['yaw', '左右', t => ({ yaw: Math.sin(t * 2) })], ['pitch', '上下', t => ({ pitch: Math.sin(t * 2) })], ['roll', 'かしげる', t => ({ roll: 16 * Math.sin(t * 2) })],
  ['eye', '目', t => { const v = Math.max(0, Math.min(1, Math.sin(t * 2.5) * 1.4)); return { eyeL: v, eyeR: v }; }], ['mouth', '口', t => ({ mouth: Math.max(0, Math.sin(t * 5)) })],
];

export function initEditor({ status, getKey, onExport, onReassign, canReassign }) {
  const $ = id => document.getElementById(id), svg = $('handles'), out = $('out'), stage = $('stage');
  const hook = () => window.__vugoke;
  let blink = -1, both = true, eng = null, any = false, base = null, active = false, test = null, t0 = 0, part = null, undo = [], drag = null, saveT = 0;

  // ---------- state of one model: tune + pivot + ball + part offsets ----------
  const get = path => path.split('.').reduce((o, k) => o && o[k], eng && eng.rig.parts);
  const leaves = path => { const l = []; const w = o => { if (o && typeof o === 'object') { if (o.img) l.push(o); else Object.values(o).forEach(w); } }; w(get(path)); return l; };
  const curves = () => (eng && eng.eyeCurves && eng.eyeCurves()) || {};
  const hasCurves = () => Object.values(curves()).some(c => c && c.closed && c.closed.length);
  const snap = () => ({ eye: JSON.parse(JSON.stringify(curves())), tune: { ...eng.rig.tune }, pivot: JSON.parse(JSON.stringify(eng.rig.pivot)), ball: { ...eng.rig.ball }, off: { ...eng.rig._off } });
  function apply(s) {
    const r = eng.rig;
    for (const [k] of PARTS) {                       // move parts by the difference between the wanted and the present offset
      const a = (r._off || {})[k] || [0, 0], b = (s.off || {})[k] || [0, 0], dx = b[0] - a[0], dy = b[1] - a[1];
      if (dx || dy) for (const p of leaves(k)) { p.x += dx; p.y += dy; }
    }
    Object.defineProperty(r, '_off', { value: { ...s.off }, writable: true, configurable: true, enumerable: false });
    const now = curves();                            // written into the live points, so the engine sees them at once
    for (const e in s.eye || {}) for (const c in s.eye[e]) (s.eye[e][c] || []).forEach((q, i) => { const t = now[e] && now[e][c] && now[e][c][i]; if (t) { t[0] = q[0]; t[1] = q[1]; } });
    Object.assign(r.tune, s.tune); Object.assign(r.pivot, JSON.parse(JSON.stringify(s.pivot || {}))); Object.assign(r.ball, s.ball);
  }
  function nudge(to) {                               // place the chosen part at an offset; the points of an eye go with it
    const s = snap(), a = s.off[part] || [0, 0], dx = to[0] - a[0], dy = to[1] - a[1];
    s.off[part] = to;
    for (const c of Object.values((s.eye || {})[part] || {})) for (const q of c || []) { q[0] += dx; q[1] += dy; }
    apply(s);
  }
  const changed = () => { clearTimeout(saveT); const key = 'rigEdit:' + getKey(); saveT = setTimeout(() => idbSet(key, { ...snap(), size: [eng.width, eng.height] }), 300); };
  const remember = () => { undo.push(snap()); if (undo.length > 60) undo.shift(); $('e-undo').disabled = false; };

  async function setModel(e) {
    any = !!e; eng = e && e.kind === 'png' ? e : null; undo = []; part = null;
    if (eng) {
      Object.defineProperty(eng.rig, '_off', { value: {}, writable: true, configurable: true, enumerable: false });
      base = snap();
      const key = getKey(), saved = await idbGet('rigEdit:' + key);
      if (!eng || eng !== e) return;
      if (saved && String(saved.size || [760, 1000]) === String([eng.width, eng.height])) { apply(saved); rebuild(); }   // edits of an older picture size do not fit
    }
    draw();
  }
  function rebuild() { eng.load(eng.rig); }

  // ---------- panel ----------
  function draw() {
    const el = $('rig-pane');
    if (!eng) {
      el.innerHTML = any ? '<div class="sec"><h2>モデル調整</h2><p class="note" style="margin:0">Live2Dモデルは、作ったときの骨組みのまま動きます。この画面で調整できるのは、PSDとPNGパーツのモデルです。</p></div>' : '<div class="sec"><h2>モデル調整</h2><p class="note" style="margin:0">先にキャラのファイルを開いてください。</p></div>';
      return;
    }
    el.innerHTML = `
      <div class="sec"><h2>動きを確かめる</h2><div class="row" id="e-tests">${TESTS.map(([k, n]) => `<button class="btn small" data-k="${k}">${n}</button>`).join('')}</div></div>
      <div class="sec"><h2>骨組み</h2><div class="legend">
        <span><i style="background:${C.face}"></i>顔の中心と丸み(四角の点で大きさ)</span>
        <span><i style="background:${C.neck}"></i>首:頭が回る中心</span>
        <span><i style="background:${C.hair}"></i>横髪が揺れはじめる高さ</span>
        <span><i style="background:${C.waist}"></i>腰:体が傾く中心</span></div></div>
      ${hasCurves() ? `<div class="sec"><h2>まばたきの形</h2>
        <button class="btn small wide" id="e-blink" aria-pressed="false">閉じた目の形を直す</button>
        <div id="e-lidbox" hidden><label class="l" for="e-lid">まぶた <span>開く ↔ 閉じる</span></label><input type="range" id="e-lid" min="0" max="1" step="0.01" value="1">
        <label class="chk"><input type="checkbox" id="e-both" checked> 左右の目を同じ形にする</label></div>
        <p class="note">まつげの線に沿った点をドラッグして、閉じたときの弧を決めます。途中の形は自動でつながります。</p></div>` : ''}
      ${TUNE.map(([h, l]) => `<div class="sec"><h2>${h}</h2>${l.map(([k, n]) => `<label class="l" for="e-${k}">${n} <span id="ev-${k}"></span></label><input type="range" id="e-${k}" data-k="${k}" min="0" max="2" step="0.05">`).join('')}</div>`).join('')}
      <div class="sec"><h2>パーツの位置</h2>
        <select id="e-part" aria-label="動かすパーツ"><option value="">パーツを選ぶ</option>${PARTS.filter(([k]) => leaves(k).length).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
        <p class="note">選ぶと、撮影画面のドラッグか矢印キーでそのパーツだけ動かせます。</p></div>
      <div class="sec"><div class="row eq"><button class="btn small" id="e-undo" disabled>元に戻す</button><button class="btn small" id="e-reset">最初の状態</button></div>
        <button class="btn small wide" id="e-map" style="margin-top:8px" ${canReassign() ? '' : 'hidden'}>PSDの割り当てを直す</button>
        <button class="btn main wide" id="b-export" style="margin-top:8px">モデルをzipで保存</button>
        <p class="note">調整はこのブラウザに自動で保存されます。zipにすると、別のパソコンでもそのまま使えます。</p></div>`;
    sync();
    $('e-tests').addEventListener('click', e => { const b = e.target.closest('button'); if (b) run(test === b.dataset.k ? null : b.dataset.k); });
    el.querySelectorAll('input[type=range]').forEach(r => {
      let first = true;
      r.addEventListener('input', () => { if (first) { remember(); first = false; } eng.rig.tune[r.dataset.k] = +r.value; $('ev-' + r.dataset.k).textContent = pct(r.value); changed(); });
      r.addEventListener('change', () => { first = true; });
      r.addEventListener('dblclick', () => { remember(); eng.rig.tune[r.dataset.k] = 1; sync(); changed(); });
    });
    blink = -1; if (hook()) hook().zoom = null;
    if ($('e-blink')) {
      $('e-blink').addEventListener('click', () => { const on = blink < 0; blink = on ? 1 : -1; run(null); hook().zoom = on ? closeUp : null; $('e-blink').classList.toggle('on', on); $('e-blink').setAttribute('aria-pressed', on); $('e-blink').textContent = on ? 'できた' : '閉じた目の形を直す'; $('e-lidbox').hidden = !on; $('e-lid').value = 1; });
      $('e-lid').addEventListener('input', e => { blink = +e.target.value; });
      $('e-both').checked = both; $('e-both').addEventListener('change', e => { both = e.target.checked; });
    }
    $('e-part').addEventListener('change', e => { part = e.target.value || null; e.target.blur(); });
    $('e-undo').addEventListener('click', back);
    $('e-reset').addEventListener('click', () => { remember(); apply(base); rebuild(); sync(); changed(); status('最初の状態に戻しました(「元に戻す」で取り消せます)'); });
    $('e-map').addEventListener('click', onReassign);
    $('b-export').addEventListener('click', onExport);
  }
  const pct = v => Math.round(v * 100) + '%';
  function sync() {
    for (const [, l] of TUNE) for (const [k] of l) { const v = eng.rig.tune[k] ?? 1; $('e-' + k).value = v; $('ev-' + k).textContent = pct(v); }
    $('e-undo').disabled = !undo.length;
  }
  function back() { if (!undo.length) return; apply(undo.pop()); rebuild(); sync(); changed(); }

  // ---------- test movement ----------
  function run(k) {
    test = k; t0 = performance.now();
    if ($('e-tests')) for (const b of $('e-tests').children) { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-pressed', b.dataset.k === k); }
  }
  function loop() {
    if (!active) return;
    const h = hook();
    if (h && eng) {
      const def = TESTS.find(x => x[0] === test);
      h.force = Object.assign({}, ZERO, def ? def[2]((performance.now() - t0) / 1000) : blink >= 0 ? { eyeL: blink, eyeR: blink } : null);
      handles(!def);
    } else svg.innerHTML = '';
    requestAnimationFrame(loop);
  }
  function setActive(on) {
    active = on;
    if (on) { draw(); run(null); requestAnimationFrame(loop); } else { run(null); part = null; blink = -1; if (hook()) { hook().force = null; hook().zoom = null; } svg.innerHTML = ''; }
  }

  // while the eyelids are edited the picture shows the eyes large
  function closeUp(o, m) {
    const f = m.bounds().face, base = Math.min(o.height * 0.96 / m.height, o.width * 0.96 / m.width), fit = Math.min(o.width, o.height * 1.3) * 0.86 / f.w;
    return { s: fit / base, x: (m.width / 2 - f.x - f.w / 2) * fit / o.width, y: ((m.height - f.y - f.h * 0.5) * fit - o.height / 2) / o.height };
  }

  // ---------- drag handles over the picture ----------
  let shown = '';
  function handles(show) {
    const r = hook().outputRect && hook().outputRect(), c = out.getBoundingClientRect(), s = stage.getBoundingClientRect();
    if (!r || !show) { if (shown) { svg.innerHTML = shown = ''; } return; }
    Object.assign(svg.style, { left: c.left - s.left + 'px', top: c.top - s.top + 'px', width: c.width + 'px', height: c.height + 'px' });
    const k = c.width / out.width, X = x => (r.x + x * r.scale) * k, Y = y => (r.y + y * r.scale) * k;
    const B = eng.rig.ball, P = eng.rig.pivot, W = eng.width, L = X(W * 0.12), R = X(W * 0.88);
    const fat = matchMedia('(pointer:coarse)').matches ? 1.45 : 1;
    const dot = (id, x, y, col, cur = 'grab') => `<circle data-h="${id}" cx="${x}" cy="${y}" r="${9 * fat}" fill="${col}" stroke="#fff" stroke-width="3" style="pointer-events:all;cursor:${cur};filter:drop-shadow(0 1px 3px #0006)"/>`;
    const sq = (id, x, y, cur) => `<rect data-h="${id}" x="${x - 7 * fat}" y="${y - 7 * fat}" width="${14 * fat}" height="${14 * fat}" rx="3" fill="#fff" stroke="${C.face}" stroke-width="3" style="pointer-events:all;cursor:${cur}"/>`;
    const line = (y, col) => `<line x1="${L}" x2="${R}" y1="${y}" y2="${y}" stroke="#fff" stroke-width="4" opacity=".7"/><line x1="${L}" x2="${R}" y1="${y}" y2="${y}" stroke="${col}" stroke-width="2" stroke-dasharray="7 6"/>`;
    if (blink >= 0) {
      const h = Object.entries(curves()).map(([e, c]) => {
        const q = c.closed || []; if (!q.length) return '';
        const path = q.map(a => X(a[0]) + ',' + Y(a[1])).join(' ');
        return `<polyline points="${path}" fill="none" stroke="#fff" stroke-width="4" opacity=".8"/><polyline points="${path}" fill="none" stroke="${C.face}" stroke-width="1.6" stroke-dasharray="4 4"/>` +
          q.map((a, i) => dot(`eye.${e}.${i}`, X(a[0]), Y(a[1]), C.face).replace(/ r="[^"]+"/, ` r="${6 * fat}"`)).join('');
      }).join('');
      if (h !== shown) svg.innerHTML = shown = h;
      return;
    }
    const bx = X(B.cx), by = Y(B.cy), rx = B.rx * r.scale * k, ry = B.ry * r.scale * k, hy = Y(P.sideHairY), wy = Y(P.waistY);
    const html = `<ellipse cx="${bx}" cy="${by}" rx="${rx}" ry="${ry}" fill="none" stroke="#fff" stroke-width="4" opacity=".7"/><ellipse cx="${bx}" cy="${by}" rx="${rx}" ry="${ry}" fill="none" stroke="${C.face}" stroke-width="2"/>
      ${line(hy, C.hair)}${line(wy, C.waist)}${dot('ball', bx, by, C.face)}${sq('rx', bx + rx, by, 'ew-resize')}${sq('ry', bx, by + ry, 'ns-resize')}
      ${dot('neck', X(P.neck[0]), Y(P.neck[1]), C.neck)}${dot('hair', R, hy, C.hair, 'ns-resize')}${dot('waist', L, wy, C.waist, 'ns-resize')}`;
    if (html !== shown) svg.innerHTML = shown = html;
  }
  const rigPoint = e => { const r = hook().outputRect(), c = out.getBoundingClientRect(), k = out.width / c.width; return [((e.clientX - c.left) * k - r.x) / r.scale, ((e.clientY - c.top) * k - r.y) / r.scale]; };
  stage.addEventListener('pointerdown', e => {
    if (!active || !eng || e.button) return;
    const h = e.target.dataset && e.target.dataset.h;
    if (!h && !part) return;
    e.preventDefault(); e.stopPropagation(); remember();
    drag = { h, from: rigPoint(e), s: snap() }; stage.setPointerCapture(e.pointerId);
  }, true);
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    e.stopPropagation();
    const [x, y] = rigPoint(e), dx = x - drag.from[0], dy = y - drag.from[1], o = drag.s, r = eng.rig, H = eng.height;
    const cl = (v, a, b) => Math.max(a, Math.min(b, v));
    if (!drag.h) { const a = o.off[part] || [0, 0]; nudge([Math.round(a[0] + dx), Math.round(a[1] + dy)]); }
    else if (drag.h.startsWith('eye.')) {
      const [, e2, i] = drag.h.split('.'), n = +i, now = curves();
      const set = (k, j, ax) => { const t = now[k] && now[k].closed[j], f = o.eye[k] && o.eye[k].closed[j]; if (t && f) { t[0] = f[0] + ax; t[1] = f[1] + dy; } };
      set(e2, n, dx);
      if (both) { const k = e2 === 'eyeL' ? 'eyeR' : 'eyeL'; if (now[k]) set(k, now[k].closed.length - 1 - n, -dx); }
    }
    else if (drag.h === 'ball') { r.ball.cx = o.ball.cx + dx; r.ball.cy = o.ball.cy + dy; }
    else if (drag.h === 'rx') r.ball.rx = Math.max(20, o.ball.rx + dx);
    else if (drag.h === 'ry') r.ball.ry = Math.max(20, o.ball.ry + dy);
    else if (drag.h === 'neck') r.pivot.neck = [o.pivot.neck[0] + dx, o.pivot.neck[1] + dy];
    else if (drag.h === 'hair') r.pivot.sideHairY = cl(o.pivot.sideHairY + dy, 0, H);
    else if (drag.h === 'waist') r.pivot.waistY = cl(o.pivot.waistY + dy, 0, H * 1.5);
  }, true);
  for (const ev of ['pointerup', 'pointercancel']) stage.addEventListener(ev, e => { if (!drag) return; e.stopPropagation(); drag = null; rebuild(); changed(); sync(); }, true);
  addEventListener('keydown', e => {
    if (!active || !eng) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); back(); return; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d && part && !/INPUT|SELECT/.test(e.target.tagName)) {
      e.preventDefault(); if (!e.repeat) remember();
      const n = (e.shiftKey ? 10 : 1) * Math.max(1, Math.round(eng.width / 760)), a = (eng.rig._off || {})[part] || [0, 0];
      nudge([a[0] + d[0] * n, a[1] + d[1] * n]); rebuild(); changed();
    }
  });
  return { setModel, setActive };
}
