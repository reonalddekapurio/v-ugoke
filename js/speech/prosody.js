// Natural Japanese timing and melody. The rules (decision trees) were learned from a human reader and come with
// mei_normal.htsvoice (CC BY 3.0, Nagoya Institute of Technology); this file reads them and never uses its sound.
const rx = p => new RegExp('^' + p.replace(/[.+^${}()|[\]\\\/]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
export function openVoice(bytes) {
  const td = new TextDecoder('latin1'), head = td.decode(bytes.subarray(0, 4000)), at0 = head.indexOf('[DATA]') + 7;
  const part = k => { const [a, b] = head.match(new RegExp(k.replace(/[[\]]/g, '\\$&') + ':(\\d+)-(\\d+)')).slice(1).map(Number); return bytes.slice(at0 + a, at0 + b + 1); };
  const trees = b => {
    const s = td.decode(b), Q = new Map(), T = []; for (const m of s.matchAll(/^QS\s+(\S+)\s+\{\s*(.*?)\s*\}/gm)) Q.set(m[1], m[2].split(',').map(x => rx(x.trim().replace(/^"|"$/g, ''))));
    for (const m of s.matchAll(/\{\*\}\[\d+\]\s*\n(?:\{([\s\S]*?)\n\}|\s*("\S+"))/g)) { const N = new Map(); if (m[1]) for (const l of m[1].trim().split('\n')) { const [i, q, no, yes] = l.trim().split(/\s+/); N.set(i, [Q.get(q), no, yes]); } T.push({ N, root: m[1] ? '0' : m[2] }); }
    return T;
  };
  const pdfs = (b, n, width) => { const v = new DataView(b.buffer, b.byteOffset, b.length), c = Array.from({ length: n }, (_, i) => v.getInt32(i * 4, true)); let o = n * 4; return c.map(k => Array.from({ length: k }, () => { const r = []; for (let i = 0; i < width; i++, o += 4) r.push(v.getFloat32(o, true)); return r; })); };
  const V = { dt: trees(part('DURATION_TREE')), lt: trees(part('STREAM_TREE[LF0]')) };
  V.dp = pdfs(part('DURATION_PDF'), V.dt.length, 10); V.lp = pdfs(part('STREAM_PDF[LF0]'), V.lt.length, 7); return V;
}
const find = (t, label) => { let i = t.root; while (i[0] !== '"') { const [q, no, yes] = t.N.get(i); i = q.some(r => r.test(label)) ? yes : no; } return +i.match(/(\d+)"$/)[1] - 1; };
// smooth line through the states (value, slope and curve targets): HTS parameter generation for one number per frame
function smooth(F) {
  const n = F.length, a = Array.from({ length: n }, () => [0, 0, 0]), b = new Float64Array(n), W = [[[0, 1]], [[-1, -0.5], [1, 0.5]], [[-1, 1], [0, -2], [1, 1]]];
  F.forEach((p, i) => W.forEach((w, k) => { if (k && (i === 0 || i === n - 1)) return; const iv = 1 / p[3 + k]; for (const [o, c] of w) { b[i + o] += c * p[k] * iv; for (const [q, d] of w) if (q >= o) a[i + o][q - o] += c * d * iv; } }));
  for (let i = 0; i < n; i++) for (let k = 1; k <= 2 && i + k < n; k++) { const f = a[i][k] / a[i][0]; for (let j = k; j <= 2; j++) a[i + k][j - k] -= f * a[i][j]; b[i + k] -= f * b[i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = 1; k <= 2 && i + k < n; k++) b[i] -= a[i][k] * b[i + k]; b[i] /= a[i][0]; }
  return b;
}
// labels -> [{ ph, ms, lf0: natural-log Hz at every 5 ms or null }]
export function plan(V, labels) {
  const P = labels.map(l => { const d = V.dp[0][find(V.dt[0], l)], n = d.slice(0, 5).map(x => Math.max(1, Math.round(x))); return { ph: l.match(/-(.+?)\+/)[1], n, s: V.lt.map((t, k) => V.lp[k][find(t, l)]) }; });
  const F = P.flatMap(p => p.s.flatMap((x, k) => Array(p.n[k]).fill(x))), y = Array(F.length).fill(null);
  for (let i = 0; i < F.length;) { if (F[i][6] <= 0.5) { i++; continue; } let j = i; while (j < F.length && F[j][6] > 0.5) j++; smooth(F.slice(i, j)).forEach((v, k) => { y[i + k] = v; }); i = j; }
  let o = 0; return P.map(p => { const n = p.n.reduce((s, x) => s + x, 0), r = { ph: p.ph, ms: n * 5, lf0: y.slice(o, o + n) }; o += n; return r; });
}
