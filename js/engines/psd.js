// PSD -> PNG rig. Reads a layered PSD in the browser (ag-psd, MIT),
// guesses each layer's role from its name, lets the user correct it, then builds a rig.
// Shapes the artist did not draw (closed eyes, open mouths) are made from the ones that exist.
import { loadScript } from '../util.js';

export const ROLES = [
  ['none', '使わない'],
  ['body', '体・服・手'],
  ['neck', '首'],
  ['face', '顔・鼻・耳'],
  ['brow', '眉(左右は自動)'],
  ['backHair', '後ろ髪'],
  ['frontHair', '前髪・髪飾り'],
  ['sideHair', '横髪(左右は自動)'],
  ['eyeWhite', '目:白目(左右は自動)'],
  ['eyeIris', '目:黒目・瞳・ハイライト'],
  ['eyeLash', '目:上まつげ'],
  ['eyeLashLow', '目:下まつげ'],
  ['eyeCrease', '目:二重の線'],
  ['eyeOpen', '目(開き・1枚にまとまった絵)'],
  ['eyeClosed', '目(閉じ)'],
  ['mouth.closed', '口:閉じ'],
  ['mouth.half', '口:少し開き'],
  ['mouth.open', '口:開き'],
  ['mouth.wide', '口:大きく開き'],
  ['mouth.o', '口:お'],
  ['mouth.smile', '口:にっこり'],
  ['mouth.frown', '口:への字'],
  ['mouth.laugh', '口:大笑い'],
  ['fx.blush', '効果:頬の赤み'],
  ['fx.sweat', '効果:汗'],
  ['fx.anger', '効果:怒りマーク'],
  ['fx.sparkle', '効果:キラキラ'],
];
const SINGLE = r => r.startsWith('mouth.') || r.startsWith('fx.') || r === 'eyeClosed';

export async function readPsd(file) {
  await loadScript(new URL('../../vendor/ag-psd.bundle.js', import.meta.url).href);
  const buf = await file.arrayBuffer();
  const psd = window.agPsd.readPsd(buf, { skipThumbnail: true, skipCompositeImageData: true });
  const layers = [];
  const walk = (node, path, hidden) => {
    for (const ch of node.children || []) {
      const h = hidden || !!ch.hidden;
      if (ch.children) walk(ch, path.concat(ch.name || ''), h);
      else if (ch.canvas && ch.canvas.width > 0 && ch.canvas.height > 0) {
        layers.push({ name: ch.name || '', path, hidden: h, left: ch.left || 0, top: ch.top || 0, canvas: ch.canvas, opacity: ch.opacity == null ? 1 : ch.opacity });
      }
    }
  };
  walk(psd, [], false);
  return { width: psd.width, height: psd.height, layers, name: file.name.replace(/\.psd$/i, '') };
}

function guess(l) {
  const t = (l.path.join('/') + '/' + l.name).toLowerCase();
  const n = l.name.toLowerCase();
  const has = re => re.test(t), nm = re => re.test(n);
  // short English words must stand alone ("ear", but not "wear" or "heart")
  const word = s => new RegExp('(^|[^a-z])(' + s + ')s?([^a-z]|$)').test(t);
  if (has(/参考|元の立ち絵|reference|下書き|ラフ|guide/)) return 'none';
  if (nm(/半目/)) return 'none';
  if (has(/閉じ目|目閉|closed ?eye|eye ?closed|blink/) || (has(/目|eye/) && nm(/閉じ|closed/))) return 'eyeClosed';
  if (has(/眉|brow/)) return 'brow';
  // separate eye parts: with white + lash the eye closes by bending the lash
  if (nm(/下まつ|下睫|下マツ|lower.?(eye)?lash|lash.?(low|bottom|under)|bottom.?lash/)) return 'eyeLashLow';
  if (nm(/二重(?!あご|顎)|crease|double.?(eye)?lid/)) return 'eyeCrease';
  if (nm(/まつ毛|まつげ|睫|マツゲ|lash|アイライン|eye.?liner/)) return 'eyeLash';
  if (nm(/黒目|瞳|虹彩|iris|pupil/) || (nm(/ハイライト|highlight/) && has(/目|瞳|eye|iris/))) return 'eyeIris';
  if (nm(/白目|sclera|eye.?white|white.?eye/)) return 'eyeWhite';
  if (has(/白目|まつ毛|まつげ|睫|黒目|瞳|ハイライト|iris|pupil|sclera|lash/) || ((has(/目/) && !has(/目差分|目元|目隠/)) || has(/eye/) && !has(/eye ?(patch|liner|shadow)/))) return 'eyeOpen';
  if (has(/口|mouth|唇|teeth|歯|舌|tongue/) || word('lip')) {
    if (nm(/大笑|laugh/)) return 'mouth.laugh';
    if (nm(/あ_大|あ大|wide|大きく/)) return 'mouth.wide';
    if (nm(/お|(^|_)o($|_)|ou?$/)) return 'mouth.o';
    if (nm(/にっこり|ω|smile|笑/)) return 'mouth.smile';
    if (nm(/への字|むっ|frown|angry|怒/)) return 'mouth.frown';
    if (nm(/あ|(^|_)a($|_)|open|開/)) return 'mouth.open';
    if (nm(/[いえう]|half|半/)) return 'mouth.half';
    return 'mouth.closed';
  }
  if (has(/赤面|頬|blush|cheek/)) return 'fx.blush';
  if (has(/汗|sweat/)) return 'fx.sweat';
  if (has(/怒りマーク|anger|怒り/)) return 'fx.anger';
  if (has(/キラ|sparkle/) || word('star')) return 'fx.sparkle';
  if (has(/前髪|bangs?|front ?hair|hair ?front|髪飾り|ornament|アクセ|accessor/)) return 'frontHair';
  if (has(/横髪|もみあげ|side ?hair|sidelock|side ?lock/)) return 'sideHair';
  if (has(/後ろ髪|後髪|back ?hair|hair ?back/)) return 'backHair';
  if (has(/顔|face|輪郭|鼻|nose|耳|頭/) || word('ear|head|skin')) return 'face';
  if (nm(/首|neck/) && !nm(/首飾|手首|足首|neck(lace|tie)/)) return 'neck';
  if (has(/体|body|胴|服|首|neck|手|腕|袖|sleeve|脚|足|torso|着物|羽織|袴|帯|shirt|dress|cloth/) || word('arm|hand|leg')) return 'body';
  if (has(/髪|hair/)) return 'hair?';
  return l.hidden ? 'none' : '?';
}

export function autoAssign(doc) {
  const used = new Set();
  const isFace = l => !l.hidden && guess(l) === 'face';
  const fi = doc.layers.reduce((m, l, i) => (isFace(l) && (m < 0 || l.canvas.width * l.canvas.height > doc.layers[m].canvas.width * doc.layers[m].canvas.height) ? i : m), -1), F = doc.layers[fi];
  doc.layers.forEach((l, i) => {
    let r = guess(l);
    // unclear layers: decided by where they are. In front of the face and near it = moves with the head
    const cx = l.left + l.canvas.width / 2, cy = l.top + l.canvas.height / 2;
    const near = F && i > fi && Math.abs(cx - F.left - F.canvas.width / 2) < F.canvas.width * 0.8 && cy > F.top - F.canvas.height * 0.6 && cy < F.top + F.canvas.height;
    if (r === 'hair?') {
      const side = near && l.canvas.width < F.canvas.width * 0.55 && l.canvas.height > F.canvas.height * 0.9;
      r = !(F && i > fi) ? 'backHair' : side ? 'sideHair' : 'frontHair';
    } else if (r === '?') r = near ? 'frontHair' : F && cy < F.top ? 'backHair' : 'body';
    if (l.hidden && !SINGLE(r)) r = 'none';
    if (SINGLE(r) && r !== 'eyeClosed') { if (used.has(r)) r = 'none'; else used.add(r); }
    l.role = r;
  });
  return doc;
}

// ---------- mapping dialog ----------
export function askMapping(doc) {
  const dlg = document.getElementById('dlg-psd');
  const body = document.getElementById('map-body');
  body.innerHTML = '';
  const opts = ROLES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  doc.layers.forEach((l, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="th"><canvas width="48" height="48"></canvas></td><td><div class="nm"></div><div class="grp"></div></td><td style="width:190px"><select data-i="${i}">${opts}</select></td>`;
    tr.querySelector('.nm').textContent = l.name + (l.hidden ? '(非表示)' : '');
    tr.querySelector('.grp').textContent = l.path.join(' / ');
    const sel = tr.querySelector('select'); sel.value = l.role;
    const upd = () => tr.classList.toggle('off', sel.value === 'none');
    sel.addEventListener('change', () => { l.role = sel.value; upd(); }); upd();
    const c = tr.querySelector('canvas').getContext('2d');
    const s = Math.min(48 / l.canvas.width, 48 / l.canvas.height);
    c.drawImage(l.canvas, (48 - l.canvas.width * s) / 2, (48 - l.canvas.height * s) / 2, l.canvas.width * s, l.canvas.height * s);
    body.appendChild(tr);
  });
  dlg.classList.add('open');
  return new Promise(res => {
    const done = v => { dlg.classList.remove('open'); ok.onclick = cancel.onclick = null; res(v); };
    const ok = document.getElementById('b-map-ok'), cancel = document.getElementById('b-map-cancel');
    ok.onclick = () => done(doc);
    cancel.onclick = () => done(null);
  });
}

// ---------- build rig ----------
function crop(canvas) {
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  const d = g.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 0) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
  c.getContext('2d').drawImage(canvas, -x0, -y0);
  return { img: c, x: x0, y: y0 };
}

// both sides on one layer (brows, eyes): cut it at the middle of the face
function splitSides(l, cx) {
  const cut = Math.round(cx - l.left), W = l.canvas.width, H = l.canvas.height;
  if (cut <= 0 || cut >= W) return [[cut <= 0 ? 'R' : 'L', l]];
  return [['L', 0, cut], ['R', cut, W]].map(([s, a, b]) => {
    const c = document.createElement('canvas'); c.width = b - a; c.height = H;
    c.getContext('2d').drawImage(l.canvas, -a, 0);
    return [s, { ...l, canvas: c, left: l.left + a }];
  });
}

// ---------- shapes that are missing in the PSD ----------
const pixels = im => im.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, im.width, im.height).data;
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const css = (c, k = 1) => `rgb(${c.map(v => Math.round(Math.max(0, Math.min(255, v * k)))).join(',')})`;
// average colour of the darkest share of the visible pixels = the colour of the drawn line
function lineColor(d, share = 0.15) {
  const v = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 160) v.push([d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, d[i], d[i + 1], d[i + 2]]);
  if (!v.length) return [40, 25, 30];
  v.sort((a, b) => a[0] - b[0]);
  const n = Math.max(1, Math.floor(v.length * share)), s = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) s[k] += v[i][k + 1] / n;
  return s;
}

// the face often has a hole behind an eye: fill it with the skin around it, so the lid has something to close over
function fillFace(face, eye) {
  const m = Math.ceil(Math.max(eye.img.width, eye.img.height) * 0.35), x = eye.x - m, y = eye.y - m, w = eye.img.width + m * 2, h = eye.img.height + m * 2;
  const c = canvasOf(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(face.img, face.x - x, face.y - y);
  const im = g.getImageData(0, 0, w, h), a = im.data, e = pixels(eye.img), ew = eye.img.width;
  let hole = false;
  for (let i = 3, n = 0; i < e.length && !hole; i += 4, n++) if (e[i] > 200 && a[((Math.floor(n / ew) + m) * w + n % ew + m) * 4 + 3] < 250) hole = true;
  if (!hole) return;
  // keep only skin (light, solid), shrink it so the colours spread, and draw it back enlarged and solid
  const lum = i => a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11, L = [];
  for (let i = 0; i < a.length; i += 40) if (a[i + 3] > 250) L.push(lum(i));
  if (!L.length) return;
  const lim = L.sort((p, q) => p - q)[Math.floor(L.length * 0.6)] * 0.9;
  for (let i = 0; i < a.length; i += 4) if (a[i + 3] <= 250 || lum(i) < lim) a[i + 3] = 0;
  g.putImageData(im, 0, 0);
  const out = canvasOf(w, h), og = out.getContext('2d');
  og.imageSmoothingQuality = 'high';
  for (const n of [1, 2, 4, 8]) {                                     // rough first, finer on top where there is skin near
    const t = canvasOf(n, n), tg = t.getContext('2d', { willReadFrequently: true });
    tg.imageSmoothingQuality = 'high'; tg.drawImage(c, 0, 0, n, n);
    const q = tg.getImageData(0, 0, n, n);
    for (let i = 3; i < q.data.length; i += 4) q.data[i] = q.data[i] > 12 ? 255 : 0;
    tg.putImageData(q, 0, 0); og.drawImage(t, 0, 0, w, h);
  }
  const r = Math.max(2, eye.img.width * 0.02);                        // only behind the eye, a hair wider
  const k = canvasOf(w, h), kg = k.getContext('2d');
  for (let i = 0; i < 8; i++) kg.drawImage(eye.img, m + Math.cos(i * Math.PI / 4) * r, m + Math.sin(i * Math.PI / 4) * r);
  for (let i = 0; i < 3; i++) kg.drawImage(k, 0, 0);
  kg.globalCompositeOperation = 'source-in'; kg.drawImage(out, 0, 0);
  const f = canvasOf(face.img.width, face.img.height), fg = f.getContext('2d');
  fg.drawImage(k, x - face.x, y - face.y); fg.drawImage(face.img, 0, 0);
  face.img = f;
}

// closed eye: a lash line that sags to about 60% of the eye's height.
// inner: +1 when the nose is on the right of this eye, -1 when it is on the left
function closedEye(open, inner) {
  const w = open.img.width, h = open.img.height, d = pixels(open.img), pad = Math.ceil(w * 0.12);
  const c = canvasOf(w + pad * 2, h + pad), g = c.getContext('2d');
  const col = css(lineColor(d, 0.12)), t = Math.max(1.5, Math.min(h * 0.14, w * 0.09));
  const x0 = pad + w * 0.05, x1 = pad + w * 0.95, yy = u => h * (0.5 + 0.13 * (1 - Math.pow(2 * u - 1, 2)) - (inner ? (inner > 0 ? 1 - u : u) * 0.03 : 0));
  g.fillStyle = g.strokeStyle = col; g.lineJoin = g.lineCap = 'round';
  // thick towards the outer corner, thin towards the nose
  const N = 32, thick = u => { const o = inner > 0 ? 1 - u : inner < 0 ? u : 0.5; return t * (0.25 + 0.75 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, 0.06 + u * 0.88))), 0.6)) * (0.65 + 0.5 * o); };
  g.beginPath();
  for (let i = 0; i <= N; i++) g.lineTo(x0 + (x1 - x0) * i / N, yy(i / N) - thick(i / N) / 2);
  for (let i = N; i >= 0; i--) g.lineTo(x0 + (x1 - x0) * i / N, yy(i / N) + thick(i / N) / 2);
  g.closePath(); g.fill();
  const lash = (u, dir) => {                                          // two small lashes at the outer corner
    const x = x0 + (x1 - x0) * u, y = yy(u), L = w * 0.11, b = t * 0.42;
    g.beginPath(); g.moveTo(x - b, y); g.quadraticCurveTo(x + dir * L * 0.5, y + L * 0.3, x + dir * L, y + L * 0.12); g.quadraticCurveTo(x + dir * L * 0.45, y + L * 0.05, x + b, y - b); g.closePath(); g.fill();
  };
  if (inner >= 0) { lash(0.03, -1); lash(0.15, -1); }
  if (inner <= 0) { lash(0.97, 1); lash(0.85, 1); }
  const r = crop(c);
  return { img: r.img, x: open.x - pad + r.x, y: open.y + r.y };
}

// the same mouth in another size, hung from its upper edge
function scaled(m, sx, sy) {
  const c = canvasOf(m.img.width * sx, m.img.height * sy), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(m.img, 0, 0, c.width, c.height);
  return { img: c, x: Math.round(m.x + (m.img.width - c.width) / 2), y: m.y };
}
// an open mouth drawn from a closed line: w, h = size, round = 0 (D shape) .. 1 (oval)
function openMouth(m, w, h, round) {
  const line = lineColor(pixels(m.img), 0.3), lw = Math.max(1, w * 0.035), p = Math.ceil(lw + 1), c = canvasOf(w + p * 2, h + p * 2), g = c.getContext('2d');
  const top = p + h * 0.12 * (1 - round), k = 0.5522847;
  const b = new Path2D();
  if (round > 0.5) b.ellipse(p + w / 2, p + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else {
    b.moveTo(p, top); b.quadraticCurveTo(p + w / 2, top - h * 0.12, p + w, top);
    b.bezierCurveTo(p + w, p + h * k, p + w * (0.5 + k / 2), p + h, p + w / 2, p + h);
    b.bezierCurveTo(p + w * (0.5 - k / 2), p + h, p, p + h * k, p, top);
  }
  b.closePath(); g.save(); g.clip(b);
  g.fillStyle = 'rgb(150,52,62)'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgb(232,132,132)'; g.beginPath(); g.ellipse(p + w / 2, p + h * 1.02, w * 0.36, h * 0.42, 0, 0, Math.PI * 2); g.fill();
  g.restore();
  g.lineWidth = lw; g.strokeStyle = css(line); g.lineJoin = 'round'; g.stroke(b);
  return { img: c, x: Math.round(m.x + (m.img.width - c.width) / 2), y: Math.round(m.y + m.img.height * 0.35 - p) };
}
function completeMouth(M) {
  const tall = m => m.img.height / m.img.width > 0.42;
  if (!Object.keys(M).length) return;
  if (!M.open && M.closed && tall(M.closed) && M.closed.img.width > 6) { M.open = M.closed; delete M.closed; }     // the only mouth is an open one
  const op = M.open || M.wide || M.laugh || M.o;
  if (!M.closed && !op) M.closed = M.half || M.smile || M.frown;
  if (!M.closed) {                                                     // a soft line where the open mouth is
    const w = op.img.width * 0.8, h = w * 0.12, lw = Math.max(1.2, w * 0.055), c = canvasOf(w + lw * 2, h + lw * 2), g = c.getContext('2d');
    g.lineWidth = lw; g.lineCap = 'round'; g.strokeStyle = css(lineColor(pixels(op.img), 0.12));
    g.beginPath(); g.moveTo(lw, lw); g.quadraticCurveTo(lw + w / 2, lw + h * 2, lw + w, lw); g.stroke();
    M.closed = { img: c, x: Math.round(op.x + (op.img.width - c.width) / 2), y: Math.round(op.y + op.img.height * 0.3) };
  }
  if (!op) {
    const w = Math.max(6, M.closed.img.width * 0.72);
    M.open = openMouth(M.closed, w, w * 0.6, 0);
    if (!M.half) M.half = openMouth(M.closed, w * 0.82, w * 0.3, 0);
    M.wide = openMouth(M.closed, w * 1.08, w * 0.82, 0);
    M.o = openMouth(M.closed, w * 0.48, w * 0.56, 1);
  } else {
    if (!M.open) M.open = M.wide || M.laugh || M.o;
    if (!M.half) M.half = scaled(M.open, 0.85, 0.5);
    if (!M.wide) M.wide = scaled(M.open, 1.08, 1.22);
    if (!M.o) M.o = scaled(M.open, 0.62, 1.0);
  }
}

export function buildRig(doc) {
  const W = doc.width, H = doc.height;
  const groups = {};
  const add = (key, l) => (groups[key] = groups[key] || []).push(l);
  // face centre decides which eye / side lock is on the left of the screen
  const face = doc.layers.filter(l => l.role === 'face');
  const fx0 = face.length ? Math.min(...face.map(l => l.left)) : 0;
  const fx1 = face.length ? Math.max(...face.map(l => l.left + l.canvas.width)) : W;
  const cx = (fx0 + fx1) / 2, fw = fx1 - fx0;
  for (const l of doc.layers) {
    if (l.role === 'none') continue;
    const mid = l.left + l.canvas.width / 2;
    const side = mid < cx ? 'L' : 'R';
    if (l.role.startsWith('eye')) {
      // assignments saved before the eye parts were separate said only "open eye"
      const g = l.role === 'eyeOpen' ? guess(l) : l.role, st = { eyeClosed: '.closed', eyeWhite: '.white', eyeIris: '.iris', eyeLash: '.lash', eyeLashLow: '.lashLow', eyeCrease: '.crease' }[g] || '.open';
      if (l.canvas.width > fw * 0.55) splitSides(l, cx).forEach(([s, part]) => add('eye' + s + st, part));
      else add('eye' + side + st, l);
    } else if (l.role === 'sideHair') add('sideHair' + side, l);
    else if (l.role === 'brow') {
      if (l.canvas.width > fw * 0.5) splitSides(l, cx).forEach(([s, part]) => add('brow' + s, part));
      else add('brow' + side, l);
    } else add(l.role, l);
  }
  const comp = list => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    let white = false;
    for (const l of list) {
      const isWhite = /白目|sclera|eyewhite/i.test(l.name);
      const isIris = /黒目|瞳|iris|pupil|ハイライト|highlight/i.test(l.name);
      // the iris is usually drawn as a full circle: keep only what lies on the eye white
      g.globalCompositeOperation = isIris && white ? 'source-atop' : 'source-over';
      g.globalAlpha = l.opacity; g.drawImage(l.canvas, l.left, l.top);
      if (isWhite) white = true;
    }
    g.globalCompositeOperation = 'source-over';
    return crop(c);
  };
  const P = { mouth: {}, fx: {} };
  for (const k of ['eyeL', 'eyeR']) {
    const parts = ['white', 'iris', 'lash', 'lashLow', 'crease'].filter(s => groups[k + '.' + s]);
    if (!parts.length) continue;
    const loose = groups[k + '.open'] || [], order = l => doc.layers.findIndex(d => d === l || (d.name === l.name && d.path === l.path));
    const all = [...parts.flatMap(s => groups[k + '.' + s]), ...loose].sort((a, b) => order(a) - order(b));
    if (parts.includes('white') && parts.includes('lash')) {
      const layers = Object.fromEntries(parts.map(s => [s, comp(groups[k + '.' + s])]).filter(e => e[1]));
      // eye pictures without a clear name: behind the white = skin of the lid, in front = moves with the crease
      const w0 = order(groups[k + '.white'][0]), front = loose.filter(l => order(l) > w0), back = loose.filter(l => order(l) < w0);
      if (front.length) layers.crease = comp([...(groups[k + '.crease'] || []), ...front]);
      if (back.length) (groups.face = groups.face || []).push(...back);
      P[k] = { layers, hole: comp(all) };
      delete groups[k + '.open']; delete groups[k + '.closed'];
    } else groups[k + '.open'] = all;        // not enough parts to bend: use them as one picture
    for (const s of parts) delete groups[k + '.' + s];
  }
  for (const [k, list] of Object.entries(groups)) {
    const part = comp(list);
    if (!part) continue;
    if (k.startsWith('mouth.')) P.mouth[k.slice(6)] = part;
    else if (k.startsWith('fx.')) P.fx[k.slice(3)] = part;
    else if (/^eye[LR]?s?\./.test(k)) {
      const [base, st] = k.split('.');
      P[base] = P[base] || { frames: [] };
      P[base][st] = part;
    } else P[k] = part;
  }
  for (const k of ['eyeL', 'eyeR', 'eyes']) {
    if (!P[k]) continue;
    if (P[k].layers) { if (P.face) fillFace(P.face, P[k].hole); delete P[k].hole; continue; }
    if (P.face && P[k].open) fillFace(P.face, P[k].open);
    const e = P[k];
    if (e.open && !e.closed) e.closed = closedEye(e.open, k === 'eyeL' ? 1 : k === 'eyeR' ? -1 : 0);
    e.frames = [e.open, e.closed].filter(Boolean);
    delete e.open; delete e.closed;
    if (!e.frames.length) delete P[k];
  }
  completeMouth(P.mouth);
  return { format: 'v-ugoke/png-rig@1', name: doc.name, size: [W, H], pivot: {}, parts: P };
}
