// PNG parts rig ("v-ugoke/png-rig@1").
// A rig is a set of transparent images placed on one canvas, grouped by role.
// See docs/RIG_FORMAT.md. PSD files are converted into this same structure.
//
// Motion works like a Live2D rig: the head is a rounded surface with depth (_head), the body
// leans from the waist (_body), and long hair is a chain of springs that hangs from the head.
// All distances are multiples of the face width, so a rig of any resolution moves the same.
import { MeshRenderer } from './mesh.js';
import { isLayered, ensureCurves, eyeAt } from './eye.js';
import { addExtras, EXPR } from './extra.js';

const MOUTH_FALLBACK = {
  half: ['half', 'open', 'wide', 'closed'],
  open: ['open', 'wide', 'half', 'closed'],
  wide: ['wide', 'open', 'half', 'closed'],
  o: ['o', 'open', 'half', 'closed'],
  smile: ['smile', 'closed'],
  frown: ['frown', 'closed'],
  laugh: ['laugh', 'wide', 'open', 'closed'],
  closed: ['closed'],
  wave: ['wave', 'frown', 'closed'],
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const boxOf = l => [Math.min(...l.map(p => p.x)) - 1, Math.min(...l.map(p => p.y)) - 1,
  Math.max(...l.map(p => p.x + p.img.width)) + 1, Math.max(...l.map(p => p.y + p.img.height)) + 1];
const TUNE = ['turn', 'nod', 'tilt', 'body', 'breath', 'hair', 'hairSoft', 'bangs', 'brow', 'eyeDepth', 'blinkSpeed', 'mouth'];
const TAU = Math.PI * 2, RAD = Math.PI / 180;
const STEP = 1 / 240;                          // physics always runs at this rate, whatever the screen does
const TIP = 1.2;                               // degrees the head tips when it turns all the way
const NODES = 5;                               // points of a hair chain, root to tip

class Spring {
  constructor(hz, damp) { this.w = this.w0 = TAU * hz; this.z = damp; this.x = 0; this.v = 0; }
  step(target) { this.v += ((target - this.x) * this.w * this.w - 2 * this.z * this.w * this.v) * STEP; this.x += this.v * STEP; }
}

export class PngEngine {
  constructor() {
    this.kind = 'png';
    this.canvas = document.createElement('canvas');
    this.mesh = new MeshRenderer(this.canvas);
    if (!this.mesh.ok) this.g = this.canvas.getContext('2d');       // no WebGL: parts move without bending
    this.rig = null;
    this.scale = 1;
    this.acc = 0; this.time = 0;
    this.body = { yaw: new Spring(0.95, 0.85), pitch: new Spring(0.95, 0.9), roll: new Spring(0.85, 0.8) };
    // three bunches of bangs with their own rhythm: one picture, bent differently from left to right, so there are no seams
    this.bangs = [2.35, 2.75, 2.1].map(f => ({ x: new Spring(f, 0.4), r: new Spring(f * 0.92, 0.4) }));
    this.orn = { x: new Spring(3.1, 0.22), r: new Spring(3.1, 0.22) };        // the hair ornament swings a little longer
    this.sleeve = { x: new Spring(1.25, 0.34), r: new Spring(1.15, 0.34) };
    this.chains = {};
    this.m = { cur: null, prev: null, mix: 1, hold: 0, lv: 0, sy: 1 };
    this.w = {};                               // eased expression weights
  }

  // rig: parsed rig.json where every {src} has been replaced by {img, x, y}
  load(rig) {
    this.rig = rig;
    this.name = rig.name || 'PNGモデル';
    [this.width, this.height] = rig.size;
    const W = this.width, H = this.height, P = rig.parts;
    const f = P.face || P.body;
    rig.pivot = Object.assign({}, rig.pivot);
    if (!rig.pivot.neck) rig.pivot.neck = f ? [f.x + f.img.width / 2, f.y + f.img.height * (P.face ? 0.9 : 0.1)] : [W / 2, H * 0.45];
    if (rig.pivot.sideHairY == null) {
      const s = P.sideHairL || P.sideHairR;
      rig.pivot.sideHairY = s ? s.y : rig.pivot.neck[1] * 0.6;
    }
    // F: the face box every movement is measured from
    const F = P.face ? { x: P.face.x, y: P.face.y, w: P.face.img.width, h: P.face.img.height }
      : { x: W * 0.32, y: H * 0.12, w: W * 0.36, h: H * 0.32 };
    this.F = { x: F.x, y: F.y, w: F.w, h: F.h, cx: F.x + F.w / 2, chin: F.y + F.h };
    const bottom = P.body ? Math.min(H, P.body.y + P.body.img.height) : H;
    // a bust moves from its lower edge, a full figure from the waist (the legs stand still)
    if (rig.pivot.waistY == null) rig.pivot.waistY = Math.round(bottom - this.F.chin > F.h * 2.6 ? this.F.chin + F.h * 1.75 : bottom);
    // the rounded surface of the head; tune: strength of each movement. Both are read every frame, so edits show at once
    rig.ball = Object.assign({ cx: F.x + F.w / 2, cy: Math.round(F.y + F.h * 0.52), rx: F.w / 2, ry: F.h / 2 }, rig.ball);
    rig.tune = Object.assign(Object.fromEntries(TUNE.map(k => [k, 1])), rig.tune);
    // the picture is a little larger than the rig, so a tilted head is never cut. The lower edge stays the rig's.
    const px = Math.round(W * 0.14), py = Math.round(H * 0.08);
    this.view = { x: -px, y: -py, w: W + px * 2, h: H + py };
    const imgs = [];
    const walk = o => { if (o && typeof o === 'object') { if (o.img) imgs.push(o.img); else Object.values(o).forEach(walk); } };
    addExtras(rig, this.F);
    walk(P);
    for (const k of ['eyeL', 'eyeR', 'eyes']) if (isLayered(P[k])) ensureCurves(P[k]);
    for (const k of ['sideHairL', 'sideHairR', 'backHair']) {
      if (!P[k]) continue;
      // the back hair hangs in three bunches (left, middle, right)
      for (const [j, at] of (k === 'backHair' ? [0.1, 0.5, 0.9] : [0.5]).entries()) {
        const c = { part: k, at, cx: 0, d: [], back: k === 'backHair' };
        for (let i = 1; i < NODES; i++) c.d.push(new Spring((c.back ? [3.05, 2.7, 2.9][j] : k === 'sideHairL' ? 2.95 : 2.8) - i * 0.28, 0.48));
        this.chains[c.back ? k + j : k] = c;
      }
    }
    this._hang();
    if (this.mesh.ok) this.mesh.preload(imgs);
    this._resize();
  }

  // the app tells how large the rig is shown, so it is drawn at that size directly (sharper than scaling twice)
  setScale(s) {
    s = clamp(s, 0.1, Math.min(2, 4096 / Math.max(this.view.w, this.view.h)));
    if (Math.abs(s - this.scale) > 1e-4) { this.scale = s; this._resize(); }
  }
  _resize() {
    this.canvas.width = Math.max(1, Math.round(this.view.w * this.scale));
    this.canvas.height = Math.max(1, Math.round(this.view.h * this.scale));
  }

  expressions() { return []; }
  setModelExpression() {}

  // the points and sizes an editor needs, in rig pixels
  bounds() {
    const { x, y, w, h } = this.F, R = this.rig.pivot;
    return { neck: [...R.neck], face: { x, y, w, h }, hairRootY: R.sideHairY, waistY: R.waistY };
  }

  // the curves of the layered eyes, as live objects: move a point and the next frame shows it
  eyeCurves() {
    const P = this.rig.parts;
    return Object.fromEntries(['eyeL', 'eyeR', 'eyes'].filter(k => isLayered(P[k])).map(k => [k, P[k].curve]));
  }

  // ---------- movement ----------
  // beside the face the hair follows the head; below y0 it hangs
  _hang() {
    const { chin } = this.F, r = this.rig.pivot.sideHairY, soft = 1.6 - 0.6 * this.rig.tune.hairSoft;
    for (const c of Object.values(this.chains)) {
      const a = this.rig.parts[c.part], end = a.y + a.img.height;
      c.y0 = clamp(r + Math.max(0, chin - r) * 0.8, a.y, a.y + (end - a.y) * 0.65);
      c.len = Math.max(1, end - c.y0); c.cx = a.x + a.img.width * c.at;
      for (const s of c.d) s.w = s.w0 * soft;
    }
  }
  _pose(p) {
    const T = this.rig.tune;
    return {
      yaw: clamp(p.yaw * T.turn, -1.6, 1.6), pitch: clamp(p.pitch * T.nod, -1.6, 1.6),
      roll: clamp(p.roll * T.tilt, -32, 32), breath: (p.breath || 0) * T.breath,
    };
  }

  // body: fixed at the lower edge, moving more and more towards the shoulders
  _body(x, y, q) {
    const F = this.F, S = this.s;
    const W = Math.max(this.rig.pivot.waistY, F.chin + F.h * 0.1), h = clamp((W - y) / (W - F.chin), 0, 1.3), e = Math.pow(h, 1.35);
    const n = (x - F.cx) / (F.w * 0.9), yaw = S.byaw;
    const rise = S.breath * smooth(0.25, 0.95, h);
    q[0] = x + F.w * (yaw * 0.085 * e + yaw * 0.05 * Math.exp(-n * n) * Math.min(1, h * 1.4) * h)
      + Math.sin(S.broll * RAD) * (W - F.chin) * e + n * rise * F.w * 0.003;
    q[1] = y + Math.sin(S.broll * RAD) * (x - F.cx) * e * 0.8 + F.w * (S.bpitch * 0.022 * e - rise * 0.0085);
  }

  // head: a rounded surface turning left/right and up/down. depth 1 = skin, more = in front of it
  _head(x, y, depth, q) {
    const B = this.rig.ball, S = this.s, [nx, ny] = this.rig.pivot.neck;
    const u = (x - B.cx) / B.rx, v = (y - B.cy) / B.ry;
    const zy = Math.exp(-(v > 0 ? 0.75 : 0.5) * v * v);
    // left/right: a wide, flat bulge. The middle line (nose, mouth, chin) stays nearly straight and neither half is stretched much
    const z = Math.exp(-0.4 * u * u) * Math.exp(-(v > 0 ? 0.2 : 0.3) * v * v) * depth;
    let X = x + B.rx * S.yaw * 0.25 * z - (x - B.cx) * S.yaw * S.yaw * 0.03 * zy;
    // up/down: the middle moves more than the sides, so the line of the eyes becomes an arc
    let Y = y + B.ry * S.pitch * (0.28 * Math.exp(-0.42 * u * u) * zy * depth - 0.044);
    // turning tips the head a little too, which keeps it from looking like a slide
    const a = (S.roll + S.yaw * TIP) * RAD, c = Math.cos(a), s = Math.sin(a);
    X -= nx; Y -= ny;
    q[0] = nx + X * c - Y * s + S.neckX;
    q[1] = ny + X * s + Y * c + S.neckY;
  }

  // eyes, brows and mouth keep their shape: the surface decides where the middle of the part goes, the drawing around it is
  // moved almost as one piece (only 30% of the bending is let through) and the far side gets a little narrower
  _keep(x, y, depth, ax, ay, q) {
    const B = this.rig.ball, S = this.s, a = (S.roll + S.yaw * TIP) * RAD, c = Math.cos(a), s = Math.sin(a), K = 0.3;
    this._head(ax, ay, depth, q); const mx = q[0], my = q[1];
    this._head(x, y, depth, q);
    const far = clamp((ax - B.cx) / (B.rx * 0.5), -1, 1) * S.yaw, w = 1 - 0.02 * Math.abs(S.yaw) - 0.065 * Math.max(0, far);
    const X = (x - ax) * w, Y = y - ay;
    q[0] = (mx + X * c - Y * s) * (1 - K) + q[0] * K; q[1] = (my + X * s + Y * c) * (1 - K) + q[1] * K;
  }

  // the neck is a straight column: it stands on the body, keeps its width, and leans a little towards the head.
  // Its foot is hidden by the collar and its top by the jaw, so nothing in between ever has to bend
  _column(x, y, q) {
    const F = this.F, N = this.col;
    if (y >= N.y0) { this._body(x, y, q); return; }
    const d = N.y0 - y;
    q[0] = N.x + (x - F.cx) + d * N.lean; q[1] = N.y - d + (x - F.cx) * N.tilt + d * N.rise;
  }
  _setColumn() {
    const F = this.F, S = this.s, y0 = F.chin + F.h * 0.12, len = y0 - F.chin, py = F.chin - F.h * 0.1, a = [0, 0], b = [0, 0], h = [0, 0];
    this._body(F.cx, y0, a); this._body(F.cx, y0 - len, b); const own = (b[0] - a[0]) / len;      // the slope the body already has
    this._head(F.cx, py, 1, h); this._body(F.cx, py, b);
    const lean = clamp(own + (h[0] - b[0]) * 0.235 / len + Math.sin(S.roll * 0.18 * RAD), -0.177, 0.177);
    this._body(F.cx + 50, y0, b);
    this.col = { y0, x: a[0], y: a[1], lean, tilt: (b[1] - a[1]) / 50 + lean * 0.35, rise: clamp(-(h[1] - this._bodyY(py)) * 0.35 / len, -0.25, 0.25) };
  }
  _bodyY(y) { const q = [0, 0]; this._body(this.F.cx, y, q); return q[1]; }

  // models without a neck of their own (drawn on the body): the lower end belongs to the body, the upper end to the head
  _neck(x, y, q) {
    const F = this.F;
    this._body(x, y, q);
    const w = 0.85 * smooth(F.chin + F.h * 0.03, F.chin - F.h * 0.22, y);
    if (w <= 0) return;
    const bx = q[0], by = q[1];
    this._head(x, y, 1, q);
    q[0] = bx + (q[0] - bx) * w; q[1] = by + (q[1] - by) * w;
  }

  _setState(t) {
    const B = this.body, q = [0, 0], T = this.rig.tune.body;
    this.s = {
      yaw: t.yaw, pitch: t.pitch, roll: t.roll, breath: t.breath,
      byaw: B.yaw.x * T, bpitch: B.pitch.x * T, broll: B.roll.x * T, neckX: 0, neckY: 0,
    };
    const [nx, ny] = this.rig.pivot.neck, y = Math.max(ny, this.F.chin);
    this._body(nx, y, q);
    this.s.neckX = q[0] - nx; this.s.neckY = q[1] - y;
    this._setColumn();
  }

  _physics(t, first) {
    const B = this.body, q = [0, 0];
    const run = (s, v) => { if (first) { s.x = v; s.v = 0; } else s.step(v); };
    run(B.yaw, t.yaw); run(B.pitch, t.pitch); run(B.roll, t.roll * 0.17 + t.yaw * 1.1);
    for (const b of this.bangs) { run(b.x, t.yaw); run(b.r, t.roll); }
    run(this.orn.x, t.yaw); run(this.orn.r, t.roll);
    run(this.sleeve.x, B.yaw.x); run(this.sleeve.r, B.roll.x);
    this._setState(t);
    for (const [k, c] of Object.entries(this.chains)) {
      const L = c.len / (NODES - 1);
      this._head(c.cx, c.y0, 1, q);
      let x = c.root = q[0] - c.cx;
      let ang = -Math.sin((t.roll + t.yaw * TIP) * RAD) * L;
      const air = this.F.w * 0.004 * (Math.sin(this.time * 1.13 + c.cx) + Math.sin(this.time * 0.71 + c.cx * 2));
      c.d.forEach((s, i) => {
        ang *= 0.5;                            // gravity: the further down, the more upright
        this._body(c.cx, c.y0 + L * (i + 1), q);
        const rest = c.back ? 0.1 : 0.16;      // it also lies on the body a little
        run(s, (x + ang) * (1 - rest) + (q[0] - c.cx) * rest + air * (i + 1) / NODES);
        x = s.x;
      });
    }
  }

  update(p, dt) {
    const t = this._pose(p), first = !this.p;
    if (first) this.last = t;
    this.p = p;
    this._hang();
    this.acc += Math.min(dt, 0.25);
    const n = Math.floor(this.acc / STEP + 1e-6), o = this.last, m = {};
    this.acc = Math.max(0, this.acc - n * STEP);
    if (first) this._physics(t, true);
    for (let i = 1; i <= n; i++) {             // the input is spread over the steps, so 20 fps and 144 fps swing alike
      for (const k in t) m[k] = o[k] + (t[k] - o[k]) * i / n;
      this.time += STEP;
      this._physics(m, false);
    }
    if (n) this.last = t;

    // expressions fade in and out
    for (const k of EXPR) {
      const w = p.ex ? p.ex[k] || 0 : null, c = this.w[k] || 0;
      this.w[k] = w != null ? w : c + ((p.expr === k ? 1 : 0) - c) * (1 - Math.exp(-dt / 0.09));
    }
    this._updateMouth(p, dt);
  }

  _updateMouth(p, dt) {
    const M = this.m, e = p.expr, v = clamp(p.mouth * this.rig.tune.mouth, 0, 1);
    // level with hysteresis, so it does not flicker between two shapes
    const T = [0.1, 0.38, 0.7], Y = 0.045;
    while (M.lv < 3 && v > T[M.lv] + Y) M.lv++;
    while (M.lv > 0 && v < T[M.lv - 1] - Y) M.lv--;
    let key;
    if (M.lv > 0) {
      key = ['', 'half', 'open', 'wide'][M.lv];
      if (p.shape === 'o' || e === 'surprised') key = 'o';
      if ((e === 'happy' || e === 'joy') && M.lv >= 2) key = 'laugh';
    } else key = { smug: 'smile', annoyed: 'frown', surprised: 'o', happy: 'smile', joy: 'laugh', wink: 'smile', love: 'smile', idea: 'smile', puff: 'frown', cry: 'wave', squeeze: 'wave', pale: 'wave', dizzy: 'wave' }[e] || 'closed';
    const part = this._mouthPart(key);
    M.hold -= dt;
    if (!M.cur) M.cur = part;
    else if (part && part !== M.cur && M.mix >= 1 && M.hold <= 0) {
      M.prev = M.cur; M.cur = part; M.mix = 0; M.hold = 0.075;
    }
    M.mix = Math.min(1, M.mix + dt / 0.055);
    // between the shapes the opening itself keeps moving
    const mid = [0, 0.25, 0.54, 0.85][M.lv];
    const sy = M.lv ? clamp(1 + (v - mid) * 1.1, 0.78, 1.18) : e === 'surprised' ? 0.8 : 1;
    M.sy += (sy - M.sy) * (1 - Math.exp(-dt / 0.03));
  }

  _mouthPart(key) {
    const M = this.rig.parts.mouth || {};
    for (const k of MOUTH_FALLBACK[key] || [key]) if (M[k] && M[k].img) return M[k];
    return null;
  }

  // ---------- drawing ----------
  _part(a, f, o = {}) {
    if (!a || !a.img) return;
    const box = o.box || boxOf([a]);
    const alpha = o.alpha == null ? 1 : o.alpha;
    if (alpha <= 0.003) return;
    if (this.mesh.ok) { this.mesh.draw(box, o.nx || 10, o.ny || 10, a, o.b, o.mix || 0, alpha, f, o.inside); return; }
    // no WebGL: the head moves and tilts as one flat piece, the body stands still
    const g = this.g, k = this.scale, w = a.w || a.img.width, h = a.h || a.img.height, S = this.s, B = this.rig.ball, q = [0, 0];
    const t = o.body ? 0 : (S.roll + S.yaw * TIP) * RAD, c = Math.cos(t) * k, s = Math.sin(t) * k, X = a.x + w / 2 - B.cx, Y = a.y + h / 2 - B.cy;
    if (o.body) { q[0] = B.cx; q[1] = B.cy; } else this._head(B.cx, B.cy, 0.35, q);
    g.setTransform(c, s, -s, c, (q[0] - this.view.x) * k + X * c - Y * s, (q[1] - this.view.y) * k + X * s + Y * c);
    g.globalAlpha = alpha; g.drawImage((o.mix > 0.5 && o.b ? o.b : a).img, -w / 2, -h / 2, w, h);
    g.globalAlpha = 1;
  }

  _hair(k, depth) {
    const L = Object.values(this.chains).filter(c => c.part === k), c = L[0], F = this.F, hang = this.rig.tune.hair, a = this.rig.parts[k];
    const N = NODES - 1, stiff = -Math.sin((this.s.roll + this.s.yaw * TIP) * RAD) * c.len / N;
    // how far each bunch has moved sideways at a height (0..N)
    const swing = L.map(c => {
      const nd = [c.root, ...c.d.map(s => s.x)];
      // hair 0 = stays in line with the head, 1 = hangs and swings, more = swings wider
      for (let i = 1; i <= N; i++) { const st = c.root + stiff * i; nd[i] = st + (nd[i] - st) * hang; }
      const at = i => nd[clamp(i, 0, N)];
      // slope at the root = the direction the head gives it, so there is no kink
      const slope = i => (i <= 0 ? stiff : i >= N ? at(N) - at(N - 1) : (at(i + 1) - at(i - 1)) / 2);
      return s => { const i = Math.min(N - 1, Math.floor(s)), t = s - i, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * at(i) + (t3 - 2 * t2 + t) * slope(i) + (3 * t2 - 2 * t3) * at(i + 1) + (t3 - t2) * slope(i + 1) - nd[0]; };
    });
    this._part(a, (x, y, q) => {
      const yy = Math.min(y, c.y0);
      this._head(x, yy, depth, q);
      // the back goes the other way, but its outline stays with the side hair (no step between them)
      if (c.back) q[0] -= F.w * this.s.yaw * 0.06 * smooth(F.y - F.h * 0.08, F.y + F.h * 0.62, yy) * (1 - smooth(0.6, 1.15, Math.abs(x - F.cx) / (F.w * 0.5)));
      if (y <= c.y0) return;
      const s = clamp((y - c.y0) / c.len, 0, 1) * N;
      let d = swing[0](s);
      if (swing.length > 1) { const u = (x - a.x) / a.img.width, m = swing[1](s); d = u < 0.5 ? d + (m - d) * smooth(0.12, 0.42, u) : m + (swing[2](s) - m) * smooth(0.58, 0.88, u); }
      q[0] += d;
      q[1] += (y - c.y0) - Math.abs(d) * 0.08;
    }, { nx: c.back ? 16 : 8, ny: 28 });
  }

  // a facial part on the head surface: moved by (dx, dy), scaled by sy (and turned by rot) around (ax, ay)
  _feature(depth, o = {}) {
    const { dx = 0, dy = 0, sx = 1, sy = 1, rot = 0, ax = 0, ay = 0 } = o, c = Math.cos(rot), s = Math.sin(rot);
    return (x, y, q) => {
      const X = (x - ax) * sx, Y = (y - ay) * sy;
      if (ax || ay) this._keep(ax + X * c - Y * s + dx, ay + X * s + Y * c + dy, depth, ax + dx, ay + dy, q);
      else this._head(X * c - Y * s + dx, X * s + Y * c + dy, depth, q);
    };
  }

  _layeredEye(eye, amount, k0) {
    const p = this.p, w = this.w, E = this.rig.tune.eyeDepth, L = eye.layers, A = eye.alt || {}, depth = 0.98 + 0.05 * E, t = this.time;
    const arch = Math.max(w.happy, w.joy, k0 === 'eyeR' ? w.wink : 0), wet = Math.max(w.moved, w.cry, w.sparkle * 0.7);
    const lift = clamp(Math.max(w.soft, 0.8 * (p.smile || 0), w.love * 0.6, w.moved * 0.4, w.idea * 0.35, w.wink * 0.6), 0, 1);
    // another iris (heart, swirl): the old one shrinks, the new one grows
    const other = w.love > w.dizzy ? A.heart : A.swirl, sw = other ? Math.max(w.love, w.dizzy) : 0, iris = sw > 0.5 ? other : L.iris;
    const pulse = w.love > 0.5 ? 1 + 0.06 * Math.sin(t * 7) : 1;
    const o = { lift, sc: Math.max(0.08, Math.abs(1 - 2 * sw)) * (1 - 0.24 * w.surprised - 0.14 * w.pale) * pulse, rot: sw > 0.5 && w.dizzy > w.love ? t * 4 * (k0 === 'eyeR' ? -1 : 1) : 0,
      shine: (1 - 0.2 * w.surprised) * (1 + wet * (0.2 + 0.05 * Math.sin(t * 8.5))), sx: wet * L.white.img.width * 0.008 * Math.sin(t * 11) };
    const k = clamp(amount, 0, 1), e = eyeAt(eye, k - 0.09 * w.surprised * (1 - k), arch, sw > 0.5 ? 0 : clamp((p.eyeX || 0) * E, -1.2, 1.2), sw > 0.5 ? 0 : clamp((p.eyeY || 0) * E, -1.2, 1.2), o);
    const sq = A.squeeze ? smooth(0.45, 0.8, w.squeeze) : 0, S0 = 1 - sq;
    const mx = L.white.x + L.white.img.width / 2, my = L.white.y + L.white.img.height / 2;
    const on = f => (x, y, q) => { f(x, y, q); this._keep(q[0], q[1], depth, mx, my, q); };
    if (!this.mesh.ok) {                       // flat fallback: the lash moves down, the eye behind it disappears
      if (k < 0.6) { this._part(L.white); this._part(L.iris); this._part(L.lashLow); }
      this._part(L.crease); this._part({ ...L.lash, y: L.lash.y + e.shift });
      return;
    }
    if (k < 0.995) {
      this._part(L.white, on(e.white), { b: iris, inside: 1, nx: 24, ny: 8 });
      const seen = (1 - smooth(0.2, 0.6, sw)) * (1 - w.blank);
      if (wet > 0.01 && A.wet) this._part(L.white, on(e.shine), { b: A.wet, inside: 2, nx: 24, ny: 8, alpha: wet * seen });
      if (L.shine) this._part(L.white, on(e.shine), { b: L.shine, inside: 2, nx: 24, ny: 8, alpha: seen });
    }
    this._part(L.lashLow, on(e.lashLow), { nx: 20, ny: 3, alpha: (1 - smooth(0.85, 1, k)) * S0 });
    this._part(L.crease, on(e.crease), { nx: 20, ny: 3, alpha: S0 });
    this._part(L.lash, on(e.lash), { alpha: S0, nx: 44, ny: 12, box: [e.strip.s0, e.strip.n0, e.strip.s1, e.strip.n1] });
    if (sq) this._part(A.squeeze, this._feature(depth, { sx: 0.8 + 0.2 * sq, ax: A.squeeze.x + A.squeeze.img.width / 2, dx: Math.sin(t * 40) * this.F.w * 0.0012 * w.squeeze }), { alpha: sq });
  }

  _eye(k, amount) {
    const eye = this.rig.parts[k];
    if (isLayered(eye)) { this._layeredEye(eye, amount, k); return; }
    if (!eye || !eye.frames || !eye.frames.length) return;
    const fr = eye.frames, n = fr.length, p = this.p, w = this.w, F = this.F, b = boxOf(fr);
    const E = this.rig.tune.eyeDepth, depth = 0.98 + 0.05 * E;
    const o = { dx: (p.eyeX || 0) * F.w * 0.011 * E, dy: (p.eyeY || 0) * F.w * 0.007 * E, ax: (b[0] + b[2]) / 2, ay: b[1] + (b[3] - b[1]) * 0.6 };
    amount = clamp(amount, 0, 1);
    if (n === 2) {
      // only open + closed exist: press the open eye onto the closed line, then swap
      const line = fr[1].y + fr[1].img.height * 0.6, m = smooth(0.72, 0.92, amount);
      const press = this._feature(depth, { ...o, ay: line, sy: 1 - 0.86 * smooth(0, 0.9, amount) + 0.05 * w.surprised });
      if (m < 1) this._part(fr[0], press, { alpha: m > 0.5 ? 2 - 2 * m : 1 });
      if (m > 0) this._part(fr[1], this._feature(depth, { ...o, ay: line }), { alpha: Math.min(1, m * 2) });
      return;
    }
    const s = amount * (n - 1), i = Math.min(n - 1, Math.floor(s + 1e-6)), t = s - i;
    this._part(fr[i], this._feature(depth, { ...o, sy: 1 + 0.05 * w.surprised * (1 - amount) }), { box: b, b: fr[i + 1], mix: i + 1 < n ? clamp(t, 0, 1) : 0 });
  }

  _brow(k, side) {
    const a = this.rig.parts[k];
    if (!a || !a.img) return;
    const w = this.w, F = this.F, p = this.p;
    const K = this.rig.tune.brow, closed = side < 0 ? p.eyeL : p.eyeR;
    const inner = side < 0 ? 1 : -1;
    const up = w.moved * 0.03 + w.cry * 0.014 + w.joy * 0.02 + w.soft * 0.008 + w.love * 0.026 + w.idea * 0.042 + w.shy * 0.01 + w.pale * 0.016 + w.wink * (side < 0 ? 0.022 : -0.012) - w.squeeze * 0.024 - w.puff * 0.014 + w.surprised * 0.05 + w.sparkle * 0.022 + w.happy * 0.018 + w.sweat * 0.012 + w.smug * (side < 0 ? 0.026 : -0.004)
      - w.annoyed * 0.03 - w.sleepy * 0.012 + Math.min(1, p.mouth) * 0.014 - closed * 0.013;
    // + = inner end down (annoyed), - = inner end up (troubled)
    const tilt = w.squeeze * 9 + w.puff * 7 - w.moved * 7 - w.cry * 12 - w.pale * 9 - w.shy * 7 - w.dizzy * 6 + w.annoyed * 11 - w.sweat * 9 - w.surprised * 3 - w.sleepy * 4;
    // bend: + = rounder, - = straighter. troubled brows bend up at the inner end only
    const bend = (0.5 * (w.happy + w.joy + w.soft + w.love) + 0.8 * w.surprised + 0.6 * w.idea - 0.8 * w.annoyed - 0.7 * w.squeeze - 0.5 * w.puff) * F.w * 0.014 * K;
    const sad = (w.moved * 0.6 + w.cry + w.pale * 0.7 + w.shy * 0.5) * F.w * 0.016 * K;
    const hw = a.img.width / 2, ax = a.x + hw, f = this._feature(1.03, { dy: -up * F.w * K, rot: -side * tilt * K * RAD, ax, ay: a.y + a.img.height / 2 });
    this._part(a, (x, y, q) => { const u = (x - ax) / hw, i = Math.max(0, u * inner); f(x, y + bend * (u * u - 0.35) - sad * i * i, q); }, { nx: 12, ny: 4 });
  }

  render() {
    const p = this.p, P = this.rig && this.rig.parts;
    if (!p || !P) return;
    if (this.mesh.ok) { if (this.mesh.lost) return; this.mesh.begin(this.view, this.scale); }
    else { this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.clearRect(0, 0, this.canvas.width, this.canvas.height); }
    this._setState(this.last);
    const S = this.s, F = this.F, w = this.w, fx = P.fx || {};
    const head = (d, o) => this._feature(d, o);

    if (P.backHair) this._hair('backHair', 1);
    if (P.neck) this._part(P.neck, (x, y, q) => this._column(x, y, q), { body: true, nx: 6, ny: 16 });
    // the sleeves swing after the body has stopped
    const sl = this.rig.tune.hair, sx = clamp((this.sleeve.x.x - this.body.yaw.x) * 0.1 + (this.sleeve.r.x - this.body.roll.x) * 0.012, -0.06, 0.06) * F.w * sl, W0 = this.rig.pivot.waistY;
    if (P.body) this._part(P.body, (x, y, q) => { if (P.neck) this._body(x, y, q); else this._neck(x, y, q); if (y < W0 + F.h) q[0] += sx * smooth(0.6, 1.25, Math.abs(x - F.cx) / F.w) * smooth(F.chin + F.h * 0.2, F.chin + F.h * 1.2, y); }, { body: true, nx: 18, ny: 24 });
    // puffed cheeks push the outline of the face outwards
    const puff = w.puff * F.w * 0.092, skin = head(1);
    const face = (x, y, q) => { if (puff > 0.01) { const u = clamp((x - F.cx) / (F.w / 2), -1.1, 1.1), v = (y - F.y - F.h * 0.82) / (F.h * 0.15); x += puff * u * Math.abs(u) * Math.exp(-v * v); } skin(x, y, q); };
    this._part(P.face, face, { nx: 18, ny: 24 });
    const lagOf = i => clamp((this.bangs[i].x.x - S.yaw) * 0.058 - (this.bangs[i].r.x - S.roll) * 0.003 - S.roll * 0.0006, -0.04, 0.04) * F.w * this.rig.tune.bangs;
    const lags = [0, 1, 2].map(lagOf), fh = P.frontHair;
    const lagAt = x => { const u = fh ? (x - fh.x) / fh.img.width : 0.5; return u < 0.5 ? lags[0] + (lags[1] - lags[0]) * smooth(0.22, 0.42, u) : lags[1] + (lags[2] - lags[1]) * smooth(0.55, 0.75, u); };
    if (P.hairShadow && P.face) this._part(P.face, (x, y, q) => { face(x, y, q); q[2] = x - S.yaw * F.w * 0.02 - lagAt(x) * 0.7; q[3] = y - S.pitch * F.w * 0.012; }, { b: P.hairShadow, inside: 2, nx: 18, ny: 24 });
    if (fx.pale && P.face) this._part(P.face, face, { b: fx.pale, inside: 2, nx: 18, ny: 24, alpha: w.pale });
    this._part(fx.blush, head(1), { alpha: p.blush });
    this._part(fx.blushLine, head(1), { alpha: Math.max(w.shy, w.love * 0.8) });

    // mouth, with a quick mix when the shape changes
    const M = this.m;
    if (M.cur) {
      // both shapes are stretched to one box that grows from the old size to the new one: a morph, not a double image
      const c = M.cur, pr = M.mix < 1 && M.prev ? M.prev : c, t = smooth(0, 1, M.mix), mid = (a, b) => a + (b - a) * t;
      const r = { x: mid(pr.x, c.x), y: mid(pr.y, c.y), w: mid(pr.img.width, c.img.width), h: mid(pr.img.height, c.img.height) };
      const o = { box: [r.x - 1, r.y - 1, r.x + r.w + 1, r.y + r.h + 1], nx: 8, ny: 6 };
      if (pr !== c) { o.b = { ...r, img: c.img }; o.mix = t; }
      this._part({ ...r, img: pr.img }, head(1.05, { sy: M.sy * (1 - 0.1 * w.puff), sx: 1 - 0.42 * w.puff, ax: r.x + r.w / 2, ay: r.y + r.h * 0.3 }), o);
    }
    if (P.eyes) this._eye('eyes', Math.max(p.eyeL, p.eyeR));
    this._eye('eyeL', p.eyeL); this._eye('eyeR', p.eyeR);
    this._tears();
    this._brow('browL', -1); this._brow('browR', 1);

    if (P.sideHairL) this._hair('sideHairL', 1);
    if (P.sideHairR) this._hair('sideHairR', 1);
    if (P.frontHair) {
      const f = P.frontHair, h = f.img.height;
      this._part(f, (x, y, q) => { this._head(x, y, 1.1, q); const s = clamp((y - f.y) / h, 0, 1); q[0] += lagAt(x) * s * s; }, { nx: 20, ny: 12 });
    }
    if (P.ornament && P.ornament.img) {
      const a = P.ornament, ax = a.x + a.img.width / 2, ay = a.y + a.img.height / 2, s = fh ? clamp((ay - fh.y) / fh.img.height, 0, 1) : 0.5;
      const rot = clamp((this.orn.x.x - S.yaw) * 13 - (this.orn.r.x - S.roll) * 0.7, -14, 14) * RAD * this.rig.tune.bangs;
      this._part(a, this._feature(1.12, { dx: lagAt(ax) * s * s, rot, ax, ay }), { nx: 8, ny: 8 });
    }
    const pop = (a, v) => { if (a && a.img) this._part(a, head(1, { sx: 0.75 + 0.25 * v, sy: 0.75 + 0.25 * v, ax: a.x + a.img.width / 2, ay: a.y + a.img.height / 2 }), { alpha: v }); };
    pop(fx.sweat, w.sweat); pop(fx.anger, w.annoyed); pop(fx.sparkle, Math.max(w.sparkle, w.smug)); pop(fx.idea, w.idea);
  }

  // tears: beads in the corners of a laughing eye, or drops that run down the cheeks
  _tears() {
    const a = (this.rig.parts.fx || {}).tear, w = this.w, B = this.rig.eyeBox, F = this.F;
    if (!a || !B || (w.cry < 0.02 && w.joy < 0.02)) return;
    const ax = a.x + a.img.width / 2, ay = a.y + a.img.height / 2;
    const put = (x, y, s, alpha, rot = 0) => this._part(a, this._feature(1, { dx: x - ax, dy: y - ay, sx: s, sy: s, rot, ax, ay }), { nx: 4, ny: 4, alpha });
    B.forEach((b, i) => {
      const o = i ? 1 : -1;
      if (w.joy > 0.02) put(b.cx + o * b.w * 0.36, b.cy + b.h * 0.42 + Math.sin(this.time * 5 + i) * F.w * 0.002, 0.82 * w.joy, w.joy, -o * 0.35);
      if (w.cry > 0.02) for (const n of [0, 1]) {
        const c = (this.time / 1.7 + n * 0.5 + i * 0.23) % 1, run = Math.max(0, c - 0.22) / 0.78, y = b.low - F.h * 0.012 + F.h * 0.27 * run * run;
        put(b.cx + o * (b.w * 0.1 + F.w * 0.008 * run), y, 0.35 + 0.6 * smooth(0, 0.22, c), w.cry * smooth(0, 0.08, c) * (1 - smooth(0.82, 1, c)));
      }
    });
  }

  dispose() { this.mesh.dispose(); this.rig = null; }
}

// ---------- loading a rig package (rig.json + images) ----------
const loadImg = blob => new Promise((res, rej) => {
  const im = new Image();
  im.onload = () => res(im);
  im.onerror = () => rej(new Error('画像を読めませんでした'));
  im.src = URL.createObjectURL(blob);
});

// getFile(name) -> Promise<Blob>
export async function resolveRig(rig, getFile) {
  if (!rig || !rig.parts || !rig.size) throw new Error('rig.json の形式が違います');
  const jobs = [];
  const walk = obj => {
    if (!obj || typeof obj !== 'object') return;
    if (typeof obj.src === 'string') {
      jobs.push(getFile(obj.src).then(loadImg).then(im => { obj.img = im; obj.x = obj.x || 0; obj.y = obj.y || 0; }));
      return;
    }
    for (const v of Object.values(obj)) walk(v);
  };
  walk(rig.parts);
  await Promise.all(jobs);
  return rig;
}

// ---------- export a rig as a zip (rig.json + PNGs) ----------
export async function exportRigZip(rig) {
  const zip = new window.JSZip();
  const out = JSON.parse(JSON.stringify(rig, (k, v) => (k === 'img' ? undefined : v)));
  let n = 0;
  const jobs = [];
  const walk = (src, dst) => {
    if (!src || typeof src !== 'object') return;
    if (src.img) {
      const name = `part_${String(n++).padStart(3, '0')}.png`;
      dst.src = name;
      const c = document.createElement('canvas'); c.width = src.img.width; c.height = src.img.height;
      c.getContext('2d').drawImage(src.img, 0, 0);
      jobs.push(new Promise(r => c.toBlob(b => { zip.file(name, b); r(); }, 'image/png')));
      return;
    }
    for (const k of Object.keys(src)) walk(src[k], dst[k]);
  };
  walk(rig.parts, out.parts);
  await Promise.all(jobs);
  out.format = 'v-ugoke/png-rig@1';
  zip.file('rig.json', JSON.stringify(out, null, 1));
  return zip.generateAsync({ type: 'blob' });
}
