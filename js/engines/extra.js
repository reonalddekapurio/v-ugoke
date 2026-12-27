// Parts most illustrations do not bring along: tears, a pale face, slanted blush lines, heart and swirl eyes, > <, a wavy mouth...
// They are drawn here from the size, place and colours of the model, so every PNG / PSD model gets the same expressions.
// A picture of the same name in rig.json always wins.
const TAU = Math.PI * 2;
export const EXPR = ['happy', 'smug', 'surprised', 'annoyed', 'sweat', 'sparkle', 'sleepy', 'soft', 'wink', 'joy', 'moved', 'cry', 'shy', 'love', 'idea', 'puff', 'pale', 'squeeze', 'dizzy', 'blank'];

// a picture around (cx, cy); 1 unit = 1 rig pixel
function pic(cx, cy, w, h, paint) {
  const c = document.createElement('canvas'); c.width = Math.max(4, Math.ceil(w)); c.height = Math.max(4, Math.ceil(h));
  const g = c.getContext('2d'); g.lineCap = g.lineJoin = 'round'; g.translate(c.width / 2, c.height / 2); paint(g, c.width, c.height);
  return { img: c, x: Math.round(cx - c.width / 2), y: Math.round(cy - c.height / 2) };
}
// the usual colour of the solid pixels of a picture
function colourOf(img, fallback) {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 48, 48);
    const d = g.getImageData(0, 0, 48, 48).data, s = [0, 0, 0]; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { for (let k = 0; k < 3; k++) s[k] += d[i + k]; n++; }
    return n > 8 ? `rgb(${s.map(v => Math.round(v / n)).join(',')})` : fallback;
  } catch (e) { return fallback; }
}
// a brush stroke through points, thin at both ends
function stroke(g, P, w, ends = 0.25) {
  const n = 60, L = [], R = [], m = P.length - 1;
  const at = (i, k) => (i < 0 ? 2 * P[0][k] - P[1][k] : i > m ? 2 * P[m][k] - P[m - 1][k] : P[i][k]);
  const pt = t => { const s = t * m, i = Math.min(m - 1, Math.floor(s)), u = s - i; return [0, 1].map(k => { const a = at(i - 1, k), b = at(i, k), c = at(i + 1, k), d = at(i + 2, k); return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u); }); };
  for (let j = 0; j <= n; j++) {
    const t = j / n, a = pt(Math.max(0, t - 0.01)), b = pt(Math.min(1, t + 0.01)), p = pt(t), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const h = w / 2 * (ends + (1 - ends) * Math.pow(Math.sin(Math.PI * t), 0.55)), nx = -(b[1] - a[1]) / l * h, ny = (b[0] - a[0]) / l * h;
    L.push([p[0] + nx, p[1] + ny]); R.unshift([p[0] - nx, p[1] - ny]);
  }
  g.beginPath(); for (const [i, q] of [...L, ...R].entries()) g[i ? 'lineTo' : 'moveTo'](q[0], q[1]); g.closePath(); g.fill();
}
function drop(g, r) {
  g.beginPath(); g.moveTo(0, -r * 1.75); g.bezierCurveTo(r * 0.35, -r * 0.95, r, -r * 0.35, r, r * 0.25); g.arc(0, r * 0.25, r, 0, Math.PI); g.bezierCurveTo(-r, -r * 0.35, -r * 0.35, -r * 0.95, 0, -r * 1.75); g.closePath();
}
function heart(g, r) {
  g.beginPath(); g.moveTo(0, r * 0.95); g.bezierCurveTo(-r * 1.75, -r * 0.2, -r * 0.95, -r * 1.35, 0, -r * 0.5); g.bezierCurveTo(r * 0.95, -r * 1.35, r * 1.75, -r * 0.2, 0, r * 0.95); g.closePath();
}

// F: the face box {x, y, w, h, cx}
export function addExtras(rig, F) {
  const P = rig.parts, U = F.w, fx = P.fx = P.fx || {};
  const boxes = ['eyeL', 'eyeR'].map((k, i) => {              // where the eyes are, from whatever the eye is made of
    const e = P[k]; if (!e) return { cx: F.cx + (i ? 1 : -1) * U * 0.26, cy: F.y + F.h * 0.55, w: U * 0.28, h: U * 0.2, low: F.y + F.h * 0.64, none: true };
    const l = e.layers && e.layers.white ? [e.layers.white] : e.frames ? [e.frames[0]] : [];
    if (!l.length || !l[0].img) return { cx: F.cx + (i ? 1 : -1) * U * 0.26, cy: F.y + F.h * 0.55, w: U * 0.28, h: U * 0.2, low: F.y + F.h * 0.64, none: true };
    const a = l[0]; return { cx: a.x + a.img.width / 2, cy: a.y + a.img.height / 2, w: a.img.width, h: a.img.height, low: a.y + a.img.height };
  });
  Object.defineProperty(rig, 'eyeBox', { value: boxes, configurable: true, writable: true, enumerable: false });
  const low = (boxes[0].low + boxes[1].low) / 2;

  // ---------- eyes ----------
  ['eyeL', 'eyeR'].forEach((k, i) => {
    const e = P[k], b = boxes[i]; if (!e || b.none) return;
    const L = e.layers || {}, alt = e.alt = e.alt || {}, ink = colourOf((L.lash || (e.frames || [])[0] || {}).img, '#1c1018'), side = i ? -1 : 1;
    if (!alt.squeeze) alt.squeeze = pic(b.cx, b.cy + b.h * 0.14, b.w * 1.15, b.h * 0.95, g => {          // > <
      const w = b.w * 0.4, h = b.h * 0.37; g.fillStyle = L.lash ? ink : '#1c1018';
      stroke(g, [[-side * w, -h], [-side * w * 0.1, -h * 0.42], [side * w, 0]], b.w * 0.085, 0.3);
      stroke(g, [[-side * w, h], [-side * w * 0.1, h * 0.42], [side * w, 0]], b.w * 0.085, 0.3);
      g.beginPath(); g.arc(side * w * 0.985, 0, b.w * 0.03, 0, TAU); g.fill();
    });
    if (!L.iris || !L.white) return;
    const r = L.iris.img.width / 2, cx = L.iris.x + r, cy = L.iris.y + L.iris.img.height / 2;
    if (!alt.heart) alt.heart = pic(cx, cy, r * 2.3, r * 2.3, g => {
      const q = g.createLinearGradient(0, -r, 0, r); q.addColorStop(0, '#c4123f'); q.addColorStop(0.55, '#f0386b'); q.addColorStop(1, '#ff8fae');
      heart(g, r * 0.88); g.fillStyle = q; g.fill(); g.lineWidth = r * 0.09; g.strokeStyle = '#7d0a2a'; g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(-r * 0.42, -r * 0.36, r * 0.2, r * 0.14, -0.6, 0, TAU); g.fill(); g.beginPath(); g.arc(r * 0.3, r * 0.2, r * 0.07, 0, TAU); g.fill();
    });
    if (!alt.swirl) alt.swirl = pic(cx, cy, r * 2.2, r * 2.2, g => {
      g.strokeStyle = L.lash ? ink : '#2a1a22'; g.lineWidth = r * 0.13; g.beginPath();
      for (let j = 0; j <= 150; j++) { const t = j / 150, a = t * TAU * 2.6 * side, q = r * (0.04 + 0.86 * t); g[j ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } g.stroke();
    });
    if (!alt.wet) alt.wet = pic(cx, cy, r * 2, r * 2, g => {                                              // welling up: light gathers at the bottom
      g.beginPath(); g.arc(0, 0, r * 0.97, 0, TAU); g.clip();
      const q = g.createLinearGradient(0, r * 0.2, 0, r); q.addColorStop(0, 'rgba(255,255,255,0)'); q.addColorStop(1, 'rgba(255,238,240,.85)'); g.fillStyle = q; g.fillRect(-r, 0, r * 2, r);
      g.fillStyle = '#fff'; for (const [x, y, a, c] of [[-0.42, 0.5, 0.2, 0.15], [0.12, 0.66, 0.15, 0.1], [0.5, 0.02, 0.1, 0.12], [-0.62, 0.12, 0.07, 0.07]]) { g.beginPath(); g.ellipse(x * r, y * r, a * r, c * r, -0.3, 0, TAU); g.fill(); }
    });
  });

  // ---------- mouth ----------
  const M = P.mouth, ref = M && (M.closed || M.smile || M.frown);
  if (ref && ref.img && !M.wave) {
    const w = Math.max(ref.img.width * 0.92, U * 0.12), cx = ref.x + ref.img.width / 2, cy = ref.y + ref.img.height * 0.55, a = U * 0.011, col = colourOf(ref.img, '#8b2f3f');
    M.wave = pic(cx, cy, w * 1.1, a * 5, g => { g.fillStyle = col; stroke(g, [-3, -2, -1, 0, 1, 2, 3].map(i => [i / 3 * w / 2, (i % 2 ? -a : a) * (Math.abs(i) === 3 ? 0.6 : 1)]), U * 0.0095, 0.35); });
  }

  // ---------- on the face ----------
  if (!fx.tear) fx.tear = pic(F.cx, low, U * 0.09, U * 0.13, g => {
    const r = U * 0.031; g.translate(0, r * 0.35); drop(g, r); const q = g.createLinearGradient(0, -r * 1.7, 0, r * 1.2); q.addColorStop(0, '#eaf6ff'); q.addColorStop(1, '#8fc8f7');
    g.fillStyle = q; g.fill(); g.lineWidth = U * 0.0055; g.strokeStyle = '#5b9fe0'; g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(-r * 0.36, r * 0.25, r * 0.17, r * 0.34, 0.25, 0, TAU); g.fill();
  });
  if (!fx.blushLine) fx.blushLine = pic(F.cx, low + U * 0.055, U * 1.0, U * 0.13, g => {
    g.fillStyle = 'rgba(232,82,104,.8)';
    for (const [i, b] of boxes.entries()) for (let j = -1; j <= 1; j++) { const x = b.cx - F.cx + (i ? 1 : -1) * U * 0.02 + j * U * 0.038; stroke(g, [[x + U * 0.013, -U * 0.026], [x, 0], [x - U * 0.013, U * 0.026]], U * 0.009, 0.4); }
  });
  if (!fx.pale && P.face) fx.pale = pic(F.cx, F.y + F.h * 0.42, U * 1.1, F.h * 0.86, (g, w, h) => {
    const q = g.createLinearGradient(0, -h / 2, 0, h / 2); q.addColorStop(0, 'rgba(70,84,150,.78)'); q.addColorStop(0.55, 'rgba(92,108,176,.5)'); q.addColorStop(1, 'rgba(120,136,200,0)');
    g.fillStyle = q; g.fillRect(-w / 2, -h / 2, w, h); g.fillStyle = 'rgba(48,56,112,.7)';
    for (let i = 0; i < 13; i++) { const x = (i - 6) * U * 0.066, e = [0.22, 0.12, 0.27, 0.16, 0.24, 0.1, 0.2][i % 7]; stroke(g, [[x, -h * 0.5], [x, -h * 0.1], [x, h * (e - 0.1)]], U * 0.0065, 0.3); }
  });
  if (!fx.idea) fx.idea = pic(F.x + U * 1.3, F.y - U * 0.13, U * 0.36, U * 0.4, g => {
    const r = U * 0.085; g.lineWidth = U * 0.011; g.strokeStyle = '#7a4a00';
    const q = g.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.1, 0, 0, r * 1.1); q.addColorStop(0, '#fffbe0'); q.addColorStop(1, '#ffcf33');
    g.beginPath(); g.arc(0, -r * 0.2, r, Math.PI * 0.72, Math.PI * 0.28); g.quadraticCurveTo(r * 0.42, r * 0.85, r * 0.4, r * 1.05); g.lineTo(-r * 0.4, r * 1.05); g.quadraticCurveTo(-r * 0.42, r * 0.85, -r * 0.588, r * 0.609); g.closePath(); g.fillStyle = q; g.fill(); g.stroke();
    g.fillStyle = '#c9ced9'; g.beginPath(); g.roundRect ? g.roundRect(-r * 0.4, r * 1.05, r * 0.8, r * 0.5, r * 0.14) : g.rect(-r * 0.4, r * 1.05, r * 0.8, r * 0.5); g.fill(); g.stroke();
    g.lineWidth = U * 0.008; g.beginPath(); g.moveTo(-r * 0.22, r * 0.95); g.lineTo(-r * 0.2, r * 0.1); g.lineTo(0, r * 0.35); g.lineTo(r * 0.2, r * 0.1); g.lineTo(r * 0.22, r * 0.95); g.stroke();
    g.fillStyle = '#ffb400'; for (const a of [-2.75, -2.15, -1.57, -0.99, -0.39]) { const c = Math.cos(a), s = Math.sin(a); stroke(g, [[c * r * 1.35, s * r * 1.35 - r * 0.2], [c * r * 1.6, s * r * 1.6 - r * 0.2], [c * r * 1.85, s * r * 1.85 - r * 0.2]], U * 0.015, 0.5); }
  });

  // the shadow of the bangs on the forehead, for models drawn without one
  if (rig.hairShadow && P.frontHair && P.face && !P.hairShadow) {
    const h = P.frontHair, c = document.createElement('canvas'); c.width = h.img.width; c.height = h.img.height; const g = c.getContext('2d');
    g.drawImage(h.img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgba(206,128,140,.42)'; g.fillRect(0, 0, c.width, c.height);
    P.hairShadow = { img: c, x: h.x, y: Math.round(h.y + U * 0.03) };
  }
}
