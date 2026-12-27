// PSD -> PNG rig. Reads a layered PSD in the browser (ag-psd, MIT),
// guesses each layer's role from its name, lets the user correct it, then builds a rig.
import { loadScript } from '../util.js';

export const ROLES = [
  ['none', '使わない'],
  ['body', '体・服・首・手'],
  ['face', '顔・眉・鼻・耳'],
  ['backHair', '後ろ髪'],
  ['frontHair', '前髪・髪飾り'],
  ['sideHair', '横髪(左右は自動)'],
  ['eyeOpen', '目(開き)'],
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
  if (has(/参考|元の立ち絵|reference|下書き|ラフ|guide/)) return 'none';
  if (nm(/半目/)) return 'none';
  if (has(/閉じ目|目閉|closed ?eye|eye ?closed|blink/) || (has(/目|eye/) && nm(/閉じ|closed/))) return 'eyeClosed';
  if (has(/眉|brow/)) return 'face';
  if (has(/白目|まつ毛|まつげ|睫|黒目|瞳|ハイライト|iris|pupil|sclera|lash/) || (has(/(^|[\/_\s])(目|eyes?)($|[\/_\s(（])/) && !has(/目差分/))) return 'eyeOpen';
  if (has(/口|mouth|唇|lip|teeth|歯|舌|tongue/)) {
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
  if (has(/キラ|sparkle|star/)) return 'fx.sparkle';
  if (has(/前髪|bangs?|front ?hair|hair ?front|髪飾り|ornament|アクセ|accessor/)) return 'frontHair';
  if (has(/横髪|もみあげ|side ?hair|sidelock|side ?lock/)) return 'sideHair';
  if (has(/後ろ髪|後髪|back ?hair|hair ?back/)) return 'backHair';
  if (has(/顔|face|輪郭|skin|鼻|nose|耳|ear|head|頭/)) return 'face';
  if (has(/体|body|胴|服|首|neck|手|腕|arm|袖|sleeve|脚|足|leg|torso|着物|羽織|袴|帯/)) return 'body';
  if (has(/髪|hair/)) return 'backHair';
  return l.hidden ? 'none' : 'body';
}

export function autoAssign(doc) {
  const used = new Set();
  for (const l of doc.layers) {
    let r = guess(l);
    if (l.hidden && !SINGLE(r)) r = 'none';
    if (SINGLE(r) && r !== 'eyeClosed') { if (used.has(r)) r = 'none'; else used.add(r); }
    l.role = r;
  }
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
    if (l.role === 'eyeOpen' || l.role === 'eyeClosed') {
      const both = l.canvas.width > fw * 0.55;
      add((both ? 'eyes' : 'eye' + side) + '.' + (l.role === 'eyeOpen' ? 'open' : 'closed'), l);
    } else if (l.role === 'sideHair') add('sideHair' + side, l);
    else add(l.role, l);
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
    const e = P[k];
    e.frames = [e.open, e.closed].filter(Boolean);
    delete e.open; delete e.closed;
    if (!e.frames.length) delete P[k];
  }
  if (!P.mouth.closed) {
    const any = Object.values(P.mouth)[0];
    if (any) P.mouth.closed = any;
  }
  return { format: 'v-ugoke/png-rig@1', name: doc.name, size: [W, H], pivot: {}, parts: P };
}
