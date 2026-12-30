// かわいい声の仕上げ: a younger voice = shorter throat (all resonances up) + higher, livelier melody.
// The resonances move by plain resampling (the line was spoken that much slower); the melody then moves on its own with TD-PSOLA.
const RATE = 24000;

export function resample(x, r) {                              // played r times faster
  if (r === 1) return x;
  const n = Math.floor(x.length / r), y = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = i * r, k = Math.floor(p), t = p - k, a = x[k - 1] || 0, b = x[k] || 0, c = x[k + 1] || 0, d = x[k + 2] || 0; y[i] = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); }
  return y;
}

// pitch every 5 ms, 0 where there is none
const HOP = 120;
export function track(x) {
  const n = x.length >> 1, d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = (x[2 * i] + x[2 * i + 1]) / 2;
  const R = RATE / 2, lo = Math.floor(R / 650), hi = Math.ceil(R / 120), W = 300, F = Math.ceil(x.length / HOP), cand = [];
  let top = 0; for (const v of d) top = Math.max(top, Math.abs(v));
  for (let f = 0; f < F; f++) {
    const c = (f * HOP) >> 1, a = c - ((W + hi) >> 1), L = [[0, 0.45]], at = i => (i >= 0 && i < n ? d[i] : 0); let e0 = 0; for (let i = 0; i < W; i++) e0 += at(a + i) ** 2;
    if (Math.sqrt(e0 / W) > top * 0.012) {
      const q = new Float32Array(hi + 2); let e = 0; for (let i = 0; i < W; i++) e += at(a + lo - 1 + i) ** 2;
      for (let k = lo - 1; k <= hi + 1; k++) { let s = 0; for (let i = 0; i < W; i++) s += at(a + i) * at(a + k + i); q[k] = s / Math.sqrt(e0 * e + 1e-9); e += at(a + k + W) ** 2 - at(a + k) ** 2; }
      for (let k = lo; k <= hi; k++) if (q[k] > 0.4 && q[k] >= q[k - 1] && q[k] > q[k + 1]) { const z = q[k - 1] - 2 * q[k] + q[k + 1], o = z ? 0.5 * (q[k - 1] - q[k + 1]) / z : 0; L.push([R / (k + o), q[k] - 0.0012 * k]); }
    }
    cand.push(L);
  }
  // the path that is strong and does not jump
  const back = []; let cost = cand[0] ? cand[0].map(c => -c[1]) : [];
  for (let f = 1; f < F; f++) { const b = [], nx = cand[f].map(([p, s]) => { let m = 1e9, w = 0; cand[f - 1].forEach(([o], j) => { const v = cost[j] + (!p !== !o ? 0.14 : p ? 0.6 * Math.abs(Math.log2(p / o)) : 0); if (v < m) { m = v; w = j; } }); b.push(w); return m - s; }); back.push(b); cost = nx; }
  const out = new Float32Array(F); let j = cost.indexOf(Math.min(...cost)); for (let f = F - 1; f >= 0; f--) { out[f] = cand[f][j][0]; if (f) j = back[f - 1][j]; }
  return out;
}

export function melody(x, times, range) {                     // times = how much higher, range = how much livelier; same length, same timbre
  const f0 = track(x), V = Array.from(f0).filter(Boolean).sort((a, b) => a - b); if (V.length < 8) return x;
  const mid = V[V.length >> 1], at = t => { const p = Math.max(0, Math.min(f0.length - 1, t / HOP)), k = Math.floor(p), a = f0[k], b = f0[k + 1]; return a && b ? a + (b - a) * (p - k) : p - k < 0.5 ? a : b || a; }, marks = [];
  // one mark per vibration, on the same peak of the wave each time
  let f = 0, sign = 1; { let p = 0, m = 0; for (const v of x) { if (v > p) p = v; if (v < m) m = v; } if (-m > p) sign = -1; }
  const peak = (a, b) => { let m = -1e9, w = a | 0; for (let i = Math.max(0, a | 0); i <= Math.min(x.length - 1, b); i++) if (x[i] * sign > m) { m = x[i] * sign; w = i; } return w; };
  // the next vibration is where the wave looks most like this one (finer than one sample)
  const like = (t, T, dir) => {
    const c = Math.round(t), h = Math.round(T * 0.6), lo = Math.floor(T * 0.86), hi = Math.ceil(T * 1.14), q = []; let m = -2, w = lo;
    for (let k = lo; k <= hi; k++) { let s = 0, e = 0; for (let i = -h; i <= h; i++) { const u = x[c + i] || 0, v = x[c + dir * k + i] || 0; s += u * v; e += v * v; } q[k] = s / Math.sqrt(e + 1e-9); if (q[k] > m) { m = q[k]; w = k; } }
    const a = q[w - 1], b = q[w + 1], z = a - 2 * m + b, o = a === undefined || b === undefined || !z ? 0 : 0.5 * (a - b) / z; return t + dir * (w + o);
  };
  const cubic = p => { const k = Math.floor(p), t = p - k, a = x[k - 1] || 0, b = x[k] || 0, c = x[k + 1] || 0, d = x[k + 2] || 0; return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); };
  while (f < f0.length) {
    if (!f0[f]) { f++; continue; }
    let g = f; while (g < f0.length && f0[g]) g++;
    const a = Math.max(0, (f - 0.5) * HOP), b = Math.min(x.length - 1, (g - 0.5) * HOP), s = peak(a, b), M = [s]; let t = s;
    for (;;) { const T = RATE / (at(t) || mid); if (t - T < a) break; t = like(t, T, -1); M.unshift(t); }
    for (t = s; ;) { const T = RATE / (at(t) || mid); if (t + T > b) break; t = like(t, T, 1); M.push(t); }
    for (const m of M) marks.push([m, true]); f = g;
  }
  const all = []; let last = 0; const fill = to => { const n = Math.round((to - last) / HOP); for (let i = 1; i < n; i++) all.push([Math.round(last + (to - last) * i / n), false]); };
  for (const m of marks) { if (m[0] - last > RATE / 110) fill(m[0]); all.push(m); last = m[0]; } fill(x.length);
  if (!all.length) return x;
  const y = new Float32Array(x.length), sum = new Float32Array(x.length); let t = all[0][0], k = 0;
  while (t < x.length) {
    while (k + 1 < all.length && Math.abs(all[k + 1][0] - t) <= Math.abs(all[k][0] - t)) k++;
    const [m, v] = all[k], l = Math.min(RATE / 100, k ? m - all[k - 1][0] : HOP), r = Math.min(RATE / 100, k + 1 < all.length ? all[k + 1][0] - m : HOP), b = Math.min(y.length - 1, Math.floor(t + r));
    for (let o = Math.max(0, Math.ceil(t - l)); o <= b; o++) { const i = o - t, w = 0.5 + 0.5 * Math.cos(Math.PI * i / (i < 0 ? l : r)); y[o] += cubic(m + i) * w; sum[o] += w; }
    if (v) { const h = at(m) || mid; t += RATE / Math.max(90, Math.min(800, mid * times * (h / mid) ** range)); }
    else t += Math.max(24, r);
  }
  for (let i = 0; i < y.length; i++) y[i] = sum[i] > 0.05 ? y[i] / Math.max(sum[i], 0.6) : x[i];
  return y;
}

function biquad(x, b0, b1, b2, a0, a1, a2) { let p = 0, q = 0, r = 0, s = 0; for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 * v + b1 * p + b2 * q - a1 * r - a2 * s) / a0; q = p; p = v; s = r; r = y; x[i] = y; } }
export function clear(x) {                                           // less mud, a little more air
  const w = f => 2 * Math.PI * f / RATE; let c = Math.cos(w(110)), a = Math.sin(w(110)) / 1.414; biquad(x, (1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a);
  let A = 10 ** (-2 / 40); c = Math.cos(w(350)); a = Math.sin(w(350)) / 2; biquad(x, 1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A);
  A = 10 ** (2.5 / 40); c = Math.cos(w(6500)); a = Math.sin(w(6500)) / 1.414; const s = 2 * Math.sqrt(A) * a;
  biquad(x, A * (A + 1 + (A - 1) * c + s), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - s), A + 1 - (A - 1) * c + s, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - s);
  return x;
}
// S = { form, semi, range }; semi = how many half steps higher than the plain voice
export const shape = (x, S, extra = 0) => clear(Float32Array.from(melody(resample(x, S.form), 2 ** ((S.semi + extra) / 12) / S.form, S.range)));
