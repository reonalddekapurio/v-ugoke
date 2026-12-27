// Layered eye: closes by BENDING the lash, not by swapping pictures.
//   lash     the stroke is bent along a centre spline, from the open arch to the closed curve;
//            every point keeps its distance from the spline, so thickness and flicks stay as drawn
//   white    squeezed column by column between the lash and the lower lid
//   iris     never squeezed: it is seen through the white (the shader cuts it out there) and follows the gaze
//   lashLow  rises with the lower lid;  crease slides down with the lash and flattens
// Curves are five [x, y] points from left to right in rig pixels: open, closed, low, and optionally smile.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const N = 40;                                  // samples per curve

export const isLayered = e => !!(e && e.layers && e.layers.white && e.layers.white.img && e.layers.lash && e.layers.lash.img);

// Catmull-Rom through the points
function sample(P) {
  const n = P.length - 1, at = (i, k) => (i < 0 ? 2 * P[0][k] - P[1][k] : i > n ? 2 * P[n][k] - P[n - 1][k] : P[i][k]);
  const out = new Float64Array((N + 1) * 2);
  for (let j = 0; j <= N; j++) {
    const s = j / N * n, i = Math.min(n - 1, Math.floor(s)), t = s - i;
    for (let k = 0; k < 2; k++) {
      const a = at(i - 1, k), b = at(i, k), c = at(i + 1, k), d = at(i + 2, k);
      out[j * 2 + k] = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    }
  }
  return out;
}
// place on a curve (0..N) at this x; beyond the ends it stays at the end
function find(C, x) {
  if (x <= C[0]) return 0;
  if (x >= C[N * 2]) return N;
  let a = 0, b = N;
  while (b - a > 1) { const m = (a + b) >> 1; if (C[m * 2] <= x) a = m; else b = m; }
  return a + clamp((x - C[a * 2]) / Math.max(1e-6, C[b * 2] - C[a * 2]), 0, 1);
}
const get = (C, s, k) => { const i = Math.min(N - 1, Math.floor(s)); return C[i * 2 + k] + (C[i * 2 + 2 + k] - C[i * 2 + k]) * (s - i); };
const yAt = (C, x) => get(C, find(C, x), 1);
const angle = (C, s) => { const a = clamp(s - 1.5, 0, N - 3), b = a + 3; return Math.atan2(get(C, b, 1) - get(C, a, 1), get(C, b, 0) - get(C, a, 0)); };

// nearest place on a curve: [place 0..N, distance past an end, signed distance across (+ = below)]
const J = [0, 0, 0];
function project(C, x, y) {
  let best = Infinity, s = 0;
  for (let i = 0; i < N; i++) {
    const ax = C[i * 2], ay = C[i * 2 + 1], dx = C[i * 2 + 2] - ax, dy = C[i * 2 + 3] - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1), ex = x - ax - dx * t, ey = y - ay - dy * t, d = ex * ex + ey * ey;
    if (d < best) { best = d; s = i + t; }
  }
  const a = angle(C, s), co = Math.cos(a), si = Math.sin(a), X = x - get(C, s, 0), Y = y - get(C, s, 1);
  J[0] = s; J[1] = X * co + Y * si; J[2] = Y * co - X * si;
  return J;
}

// ---------- curves that are not given are read from the pictures ----------
function alphaOf(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  return (x, y) => d[(y * c.width + x) * 4 + 3];
}
// usual thickness of the lash stroke
function strokeWidth(img) {
  const a = alphaOf(img), v = [];
  for (let x = 0; x < img.width; x++) { let n = 0, b = 0; for (let y = 0; y <= img.height; y++) { if (y < img.height && a(x, y) > 110) n++; else { b = Math.max(b, n); n = 0; } } if (b) v.push(b); }
  return v.length ? v.sort((p, q) => p - q)[v.length >> 1] : img.height * 0.3;
}
export function ensureCurves(eye) {
  const L = eye.layers, C = eye.curve = eye.curve || {}, W = L.white, S = L.lash;
  if (!eye.strip) Object.defineProperty(eye, 'strip', { value: null, writable: true, configurable: true, enumerable: false });
  const good = a => Array.isArray(a) && a.length >= 3;
  Object.defineProperty(eye, 'thick', { value: strokeWidth(S.img), writable: true, configurable: true, enumerable: false });
  if (good(C.open) && good(C.low) && good(C.closed)) { smileOf(C); eye.strip = stripOf(S, C.open); return; }
  const x0 = Math.max(S.x + 1, W.x), x1 = Math.min(S.x + S.img.width - 2, W.x + W.img.width - 1);
  const xs = [0, 0.25, 0.5, 0.75, 1].map(t => x0 + (x1 - x0) * t);
  // one value per x: the middle one of the columns around it, so a single hair does not disturb it
  const scan = (part, x, f) => {
    const a = part.alpha, r = Math.max(1, Math.round((x1 - x0) * 0.025)), v = [];
    for (let i = -r; i <= r; i++) { const c = Math.round(x) + i - part.x; if (c >= 0 && c < part.img.width) { const y = f(a, c, part.img.height); if (y != null) v.push(y + part.y); } }
    return v.length ? v.sort((p, q) => p - q)[v.length >> 1] : null;
  };
  const stroke = (a, x, h) => {                 // centre of the thickest run in this column
    let best = 0, mid = null, from = -1;
    for (let y = 0; y <= h; y++) {
      const on = y < h && a(x, y) > 110;
      if (on && from < 0) from = y;
      if (!on && from >= 0) { if (y - from > best) { best = y - from; mid = (y + from) / 2; } from = -1; }
    }
    return mid;
  };
  const under = (a, x, h) => { for (let y = h - 1; y >= 0; y--) if (a(x, y) > 110) return y + 1; return null; };
  const line = (part, f) => {
    const p = { ...part, alpha: alphaOf(part.img) }, v = xs.map(x => scan(p, x, f));
    return xs.map((x, i) => {
      let y = v[i];
      for (let d = 1; y == null && d < 5; d++) y = v[i - d] != null ? v[i - d] : v[i + d];
      return [Math.round(x * 10) / 10, y == null ? part.y + part.img.height / 2 : y];
    });
  };
  if (!good(C.open)) C.open = line(S, stroke);
  if (!good(C.low)) C.low = line(W, under);
  if (!good(C.closed)) {
    const O = C.open, n = O.length - 1, top = Math.min(...O.map(p => p[1])), h = Math.max(4, Math.max(...C.low.map(p => p[1])) - top);
    const mid = top + h * 0.68, end = p => Math.min(mid - h * 0.12, p[1] + (top + h * 0.5 - p[1]) * 0.7), a = end(O[0]), b = end(O[n]);
    C.closed = O.map((p, i) => { const t = i / n; return [p[0], Math.round((a + (b - a) * t + (mid - (a + b) / 2) * 4 * t * (1 - t)) * 10) / 10]; });
  }
  smileOf(C);
  eye.strip = stripOf(S, C.open);
}
// the laughing eye: an arch, high in the middle, its ends low
function smileOf(C) {
  if (Array.isArray(C.smile) && C.smile.length === C.closed.length) return;
  const n = C.closed.length - 1, top = Math.min(...C.open.map(p => p[1])), h = Math.max(4, Math.max(...C.low.map(p => p[1])) - top);
  C.smile = C.closed.map((p, i) => { const t = 2 * i / n - 1; return [Math.round((p[0] - t * h * 0.03) * 10) / 10, Math.round((top + h * (0.34 + 0.37 * Math.pow(Math.abs(t), 1.8))) * 10) / 10]; });
}
// how far the drawn lash reaches along and across its centre line
function stripOf(part, open) {
  const O = sample(open), a = alphaOf(part.img), step = Math.max(1, Math.round(part.img.width / 130));
  let len = 0; for (let i = 0; i < N; i++) len += Math.hypot(O[i * 2 + 2] - O[i * 2], O[i * 2 + 3] - O[i * 2 + 1]);
  const unit = len / N, r = { s0: 0, s1: N, n0: 0, n1: 0, unit };
  for (let y = 0; y < part.img.height; y += step) for (let x = 0; x < part.img.width; x += step) {
    if (a(x, y) < 8) continue;
    const j = project(O, x + part.x, y + part.y), s = j[0] + (j[0] <= 0.01 || j[0] >= N - 0.01 ? j[1] / unit : 0);
    r.s0 = Math.min(r.s0, s); r.s1 = Math.max(r.s1, s); r.n0 = Math.min(r.n0, j[2]); r.n1 = Math.max(r.n1, j[2]);
  }
  const m = step + 2; r.s0 -= m / unit; r.s1 += m / unit; r.n0 -= m; r.n1 += m;
  return r;
}

// ---------- the eye at this moment ----------
// k: 0 open .. 1 closed (a little below 0 = wide open); smile: 0..1; gx, gy: gaze -1..1
// returns point movers in rig pixels (before the head turns)
// lift: the lower lid pushed up by a smiling cheek; sc, rot: size and turn of the iris; shine: size of the highlights
export function eyeAt(eye, k, smile, gx, gy, { lift = 0, sc = 1, rot = 0, shine = 1, sx = 0 } = {}) {
  const c = eye.curve, L = eye.layers, mix = (A, B, t) => A.map((p, i) => [p[0] + (B[i][0] - p[0]) * t, p[1] + (B[i][1] - p[1]) * t]);
  const O = sample(c.open), T = c.smile && smile > 0 ? mix(c.closed, c.smile, smile) : c.closed;
  const C = sample(mix(c.open, T, k)), T0 = sample(T), B = sample(c.low);
  const rise = Math.pow(Math.max(0, k), 2.2);
  const bl = B[0], bw = Math.max(1, B[N * 2] - bl), bh = Math.max(...c.low.map(p => p[1])) - Math.min(...c.open.map(p => p[1]));
  const lowY = x => { const u = clamp((x - bl) / bw * 2 - 1, -1, 1), y = yAt(B, x) - lift * bh * 0.2 * (1 - 0.75 * u * u); return y + (yAt(T0, x) - y) * rise; };
  const ic = L.iris ? [L.iris.x + L.iris.img.width / 2, L.iris.y + L.iris.img.height / 2] : [0, 0], iw = L.iris ? L.iris.img.width : 0;
  const room = Math.max(iw * 0.1, (L.white.img.width - iw) / 2 + iw * 0.06);
  const kk = Math.max(0, k), sy = 1 - 0.1 * kk;
  const under = (eye.thick || 8) * 0.75;
  const cx = ic[0] + gx * Math.min(iw * 0.19, room), cy = ic[1] + gy * iw * 0.13 + 0.15 * kk * (get(T0, N / 2, 1) - ic[1]);
  const co = Math.cos(rot), si = Math.sin(rot);
  const lid = (x, y, q) => { const o = yAt(O, x), h = yAt(B, x) - o, up = yAt(C, x), s = h > 3 ? clamp((lowY(x) - up) / h, 0, 1.3) : clamp(1 - k, 0, 1.1); q[0] = x; q[1] = up + (y - o) * s; };
  return {
    // the lash is a strip of mesh along its stroke: s = place along it (0..N, a little past the ends), n = distance across it.
    // It is read from the open curve and set down on the bent one, so nothing folds and the thickness stays right
    strip: eye.strip,
    lash(s0, n0, q) {
      const s = clamp(s0, 0, N), end = Math.min(s, N - s) / N, u = (s0 - s) * eye.strip.unit;
      const o = angle(O, s), oc = Math.cos(o), os = Math.sin(o);
      q[4] = get(O, s, 0) + oc * u - os * n0; q[5] = get(O, s, 1) + os * u + oc * n0;
      let n = n0;
      const lim = under;                       // the downward hook at the corner folds up into the stroke as the lid comes down
      if (n > lim) n = lim + (n - lim) * (1 - smooth(0.15, 0.8, kk) * (1 - smooth(0.25, 0.32, end)));   // (squeezing empty picture would smear, so only near the ends)
      // closed, the stroke is a little finer and runs out to its ends; the flicks (far above it) keep their length
      const thin = 1 - kk * (0.2 + 0.42 * (1 - smooth(0, 0.22, end)));
      n = n < -lim ? -lim * thin + (n + lim) * (1 - 0.25 * kk) : n * thin;
      const c1 = angle(C, s), co = Math.cos(c1), si = Math.sin(c1);
      q[0] = get(C, s, 0) + co * u - si * n; q[1] = get(C, s, 1) + si * u + co * n;
    },
    // also tells which point of the iris picture lies here (q[2], q[3])
    white(x, y, q) {
      lid(x, y, q);
      const X = (q[0] - cx) / sc, Y = (q[1] - cy) / sy / sc;
      q[2] = ic[0] + X * co + Y * si; q[3] = ic[1] + Y * co - X * si;
    },
    // the highlights follow the gaze a little less than the iris: they belong to the light, not to the eye
    shine(x, y, q) {
      lid(x, y, q);
      q[2] = ic[0] + (q[0] - ic[0] - (cx - ic[0]) * 0.86 - sx) / shine; q[3] = ic[1] + (q[1] - ic[1] - (cy - ic[1]) * 0.86) / sy / shine;
    },
    lashLow(x, y, q) { q[0] = x; q[1] = y + lowY(x) - yAt(B, x); },
    crease(x, y, q) { q[0] = x; q[1] = y + (yAt(C, x) - yAt(O, x)) * 0.4; },
    shift: get(C, N / 2, 1) - get(O, N / 2, 1),
  };
}
