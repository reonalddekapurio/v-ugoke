// 演出: manga-style effects painted onto the output canvas, so recordings and exports contain them.
// Everything depends only on the effect clock, never on real time: an export looks the same as the preview.
export const FX = [
  ['zoom', '拡大', 'Z'], ['focus', '集中線', 'X'], ['shake', 'ゆれ', 'C'], ['flash', 'フラッシュ', 'V'],
  ['speed', '流線', 'A'], ['gloom', 'どんより', 'S'], ['sparkle', 'キラキラ', 'D'], ['heart', 'ハート', 'G'],
  ['snow', '雪', 'N'], ['mono', '白黒', 'M'], ['text', '文字', 'T'],
];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const IN = { zoom: 0.16, focus: 0.08, shake: 0.03, flash: 0.04, text: 0.16, speed: 0.12, mono: 0.35, gloom: 0.4, snow: 0.8, sparkle: 0.1, heart: 0.1 };
const OUT = { zoom: 0.28, focus: 0.14, shake: 0.25, flash: 0.35, text: 0.14, speed: 0.18, mono: 0.35, gloom: 0.4, snow: 1.2, sparkle: 0.3, heart: 0.3 };

export class Effects {
  constructor() { this.t = 0; this.on = []; }
  step(dt) { this.t += dt; this.on = this.on.filter(e => this.t < e.t0 + e.dur); }
  // o: {dur (Infinity = until stopped), power 0..1, color, text, only (zoom the model, not the background)}
  fire(k, o = {}) {
    this.on = this.on.filter(e => e.k !== k);                // the same effect starts again instead of piling up
    const e = { k, t0: this.t, dur: 1.5, power: 0.5, color: '#111318', text: '', only: false, seed: Math.round(this.t * 1000) % 9973, ...o };
    this.on.push(e); return e;
  }
  has(k) { return this.on.find(e => e.k === k && this.t < e.t0 + e.dur - OUT[k]); }
  stop(k) { for (const e of this.on) if (e.k === k) e.dur = Math.min(e.dur, this.t - e.t0 + OUT[k]); }
  clear() { this.on = []; }
  level(e) { const a = this.t - e.t0; return Math.min(smooth(a / IN[e.k]), smooth((e.dur - a) / OUT[e.k])); }

  // how the picture is moved: point p is drawn at p * z + (x, y). f: the face {x, y, r} on the canvas
  camera(W, H, f) {
    let z = 1, x = 0, y = 0, sx = 0, sy = 0, only = false;
    for (const e of this.on) {
      const v = this.level(e);
      if (e.k === 'zoom') {
        const a = this.t - e.t0, bounce = 1 + 0.07 * Math.exp(-a * 9) * Math.sin(a * 32) * (a > IN.zoom * 0.6 ? 1 : 0);
        z = 1 + (0.25 + e.power * 1.3) * v * bounce; only = e.only;
        const s = v * 0.75;                                  // the face moves towards the middle of the picture
        x = f.x + (W / 2 - f.x) * s - f.x * z; y = f.y + (H * 0.46 - f.y) * s - f.y * z;
      } else if (e.k === 'shake') {
        const m = Math.min(W, H) * (0.008 + 0.035 * e.power) * v, k = Math.floor(this.t * 30);
        sx += (hash(k + e.seed) * 2 - 1) * m; sy += (hash(k * 1.7 + e.seed + 9) * 2 - 1) * m;
      }
    }
    if (!only && (sx || sy)) { const g = 1 + 2.2 * Math.max(Math.abs(sx), Math.abs(sy)) / Math.min(W, H); if (z < g) { x += W / 2 * (z - g); y += H / 2 * (z - g); z = g; } }
    x += sx; y += sy;
    if (!only) { x = clamp(x, W - W * z, 0); y = clamp(y, H - H * z, 0); }      // the background always fills the picture
    return { z, x, y, only };
  }

  // f: the face where it is now. keep: the background is transparent and must stay so
  draw(g, W, H, f, keep) {
    const U = Math.min(W, H);
    for (const e of [...this.on].sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k))) {
      const v = this.level(e), a = this.t - e.t0;
      if (v <= 0.002 || !PAINT[e.k]) continue;
      g.save(); PAINT[e.k]({ g, W, H, U, f, e, v, a, t: this.t, keep }); g.restore();
    }
  }
}
const ORDER = ['mono', 'gloom', 'snow', 'speed', 'focus', 'heart', 'sparkle', 'flash', 'text'];

let spare = null;                                            // colour changes on a transparent background are cut back to the picture
function within(g, W, H, keep, paint) {
  if (!keep) { paint(); return; }
  spare = spare || document.createElement('canvas'); if (spare.width !== W || spare.height !== H) { spare.width = W; spare.height = H; }
  const s = spare.getContext('2d'); s.clearRect(0, 0, W, H); s.drawImage(g.canvas, 0, 0);
  paint(); g.globalCompositeOperation = 'destination-in'; g.globalAlpha = 1; g.drawImage(spare, 0, 0);
}

const PAINT = {
  // wedges from the edge towards the face; a new set about 12 times a second, like hand-drawn frames
  focus({ g, W, H, f, e, v, t }) {
    const k = Math.floor(t * 12), n = Math.round(90 + 90 * e.power), R = Math.hypot(Math.max(f.x, W - f.x), Math.max(f.y, H - f.y)) * 1.05;
    const rx = Math.max(f.r * 1.55, W * 0.2) * (1.5 - 0.35 * e.power), ry = Math.max(f.r * 1.75, H * 0.27) * (1.5 - 0.35 * e.power), open = 1 + (1 - v) * 1.6;
    g.fillStyle = e.color; g.beginPath();
    for (let i = 0; i < n; i++) {
      const s = i * 13.7 + k * 91.3 + e.seed, an = (i + hash(s)) / n * Math.PI * 2, c = Math.cos(an), q = Math.sin(an);
      const r0 = open * (1 + 0.55 * hash(s + 1) ** 2) / Math.hypot(c / rx, q / ry), w = (0.0025 + 0.012 * hash(s + 2) ** 2) * (0.7 + e.power * 0.7);
      if (r0 > R) continue;
      g.moveTo(f.x + c * r0, f.y + q * r0);
      g.lineTo(f.x + Math.cos(an - w) * R, f.y + Math.sin(an - w) * R); g.lineTo(f.x + Math.cos(an + w) * R, f.y + Math.sin(an + w) * R); g.closePath();
    }
    g.fill();
  },
  // streaks rushing past, with the face left free
  speed({ g, W, H, U, f, e, v, t }) {
    const n = Math.round(40 + 50 * e.power); g.fillStyle = e.color; g.globalAlpha = v; g.beginPath();
    for (let i = 0; i < n; i++) {
      const y = H * hash(i * 3.1 + e.seed), near = clamp(Math.abs(y - f.y) / (f.r * 1.7), 0, 1), len = W * (0.25 + 0.5 * hash(i * 5.3)), sp = W * (2.2 + 2.4 * hash(i * 7.7));
      const x = W + len - ((t * sp + hash(i * 9.1) * (W + 2 * len)) % (W + 2 * len)), h = U * (0.0012 + 0.006 * hash(i * 2.3) ** 2) * (0.6 + e.power) * (0.25 + 0.75 * near);
      if (near < 0.55 && hash(i) > near) continue;
      g.moveTo(x, y); g.lineTo(x + len * 0.25, y - h); g.lineTo(x + len, y); g.lineTo(x + len * 0.25, y + h); g.closePath();
    }
    g.fill();
  },
  gloom({ g, W, H, U, f, e, v, keep }) {
    within(g, W, H, keep, () => {
      const q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, `rgba(38,44,92,${0.8 * v * (0.5 + e.power * 0.5)})`); q.addColorStop(0.75, `rgba(60,66,120,${0.18 * v})`); q.addColorStop(1, 'rgba(60,66,120,0)');
      g.fillStyle = q; g.fillRect(0, 0, W, H);
    });
    g.globalCompositeOperation = 'source-over'; g.strokeStyle = 'rgba(24,27,62,.85)'; g.globalAlpha = v; g.lineCap = 'round';
    const n = 26, w = f.r * 2.6;                             // the vertical lines of a face that has given up
    for (let i = 0; i < n; i++) {
      const x = f.x - w / 2 + w * (i + 0.5) / n, top = f.y - f.r * 1.75; g.lineWidth = U * (0.0014 + 0.0016 * hash(i + 3));
      g.beginPath(); g.moveTo(x, top); g.lineTo(x, top + f.r * (0.55 + 0.75 * hash(i * 1.9)) * v); g.stroke();
    }
  },
  mono({ g, W, H, v, keep }) {
    within(g, W, H, keep, () => { g.globalCompositeOperation = 'saturation'; g.globalAlpha = v; g.fillStyle = '#808080'; g.fillRect(0, 0, W, H); });
  },
  flash({ g, W, H, e, v }) { g.globalAlpha = v * (0.55 + 0.45 * e.power); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); },
  snow({ g, W, H, U, e, v, t }) {
    const n = Math.round(50 + 170 * e.power); g.fillStyle = '#fff'; g.shadowColor = 'rgba(110,140,190,.55)'; g.shadowBlur = U * 0.004;
    for (let i = 0; i < n; i++) {
      const d = 0.35 + 0.65 * hash(i * 1.7), r = U * (0.002 + 0.0055 * d * d), sp = H * (0.07 + 0.13 * d), L = H + r * 4;
      const y = (hash(i * 3.3) * L + t * sp) % L - r * 2, x = ((hash(i * 7.1) * W + Math.sin(t * (0.5 + d) + i) * U * 0.025 + t * W * 0.012) % W + W) % W;
      g.globalAlpha = v * (0.4 + 0.6 * d); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  },
  sparkle({ g, U, f, e, v, t }) {
    const n = Math.round(8 + 14 * e.power);
    for (let i = 0; i < n; i++) {
      const L = 0.55 + 0.5 * hash(i * 2.2), p = t / L + hash(i * 4.1), c = Math.floor(p), k = p - c, s = i * 17 + c * 5.3 + e.seed, an = hash(s) * Math.PI * 2, d = f.r * (1.35 + 1.25 * hash(s + 1));
      const r = U * (0.014 + 0.03 * hash(s + 2)) * Math.sin(Math.PI * k) * v, x = f.x + Math.cos(an) * d, y = f.y + Math.sin(an) * d * 1.05;
      g.beginPath(); for (let j = 0; j < 8; j++) { const q = j * Math.PI / 4, m = j % 2 ? r * 0.2 : j % 4 ? r * 0.7 : r; g[j ? 'lineTo' : 'moveTo'](x + Math.sin(q) * m, y - Math.cos(q) * m); } g.closePath();
      g.lineJoin = 'round'; g.lineWidth = r * 0.22; g.strokeStyle = '#f2b705'; g.stroke(); g.fillStyle = '#fff8d6'; g.fill();
    }
  },
  heart({ g, U, f, e, v, t }) {
    const n = Math.round(6 + 10 * e.power);
    for (let i = 0; i < n; i++) {
      const L = 1.3 + 0.8 * hash(i * 2.9), p = t / L + hash(i * 6.1), c = Math.floor(p), k = p - c, s = i * 11 + c * 3.7 + e.seed;
      const r = U * (0.016 + 0.022 * hash(s + 2)) * smooth(k * 6) * v, x = f.x + (hash(s) < 0.5 ? -1 : 1) * f.r * (1.15 + 1.1 * hash(s + 5)) + Math.sin(k * 6 + i) * r * 0.8, y = f.y + f.r * 1.1 - k * f.r * 3;
      g.globalAlpha = v * smooth((1 - k) * 3); g.beginPath(); g.moveTo(x, y + r);
      g.bezierCurveTo(x - r * 1.9, y - r * 0.3, x - r * 0.9, y - r * 1.5, x, y - r * 0.5); g.bezierCurveTo(x + r * 0.9, y - r * 1.5, x + r * 1.9, y - r * 0.3, x, y + r);
      g.lineJoin = 'round'; g.lineWidth = r * 0.3; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#ff4f7b'; g.fill();
    }
  },
  text({ g, W, H, U, f, e, v, a }) {
    if (!e.text) return;
    const font = s => `900 ${s}px "Hiragino Maru Gothic ProN","Hiragino Sans","Yu Gothic UI","Noto Sans CJK JP",system-ui,sans-serif`;
    let s = U * (0.09 + 0.11 * e.power); g.font = font(s); const w = g.measureText(e.text).width; if (w > W * 0.86) s *= W * 0.86 / w; g.font = font(s);
    const half = Math.min(w, W * 0.86) / 2 + s * 0.2, pop = v * (1 + 0.25 * Math.exp(-a * 11) * Math.sin(a * 30 + 1));
    // beside the face where there is room, otherwise over it
    const right = W - f.x - f.r * 1.5, left = f.x - f.r * 1.5; let x = f.x, y = f.y - f.r * 1.9;
    if (Math.max(left, right) > half * 2) { x = right >= left ? f.x + f.r * 1.5 + half : f.x - f.r * 1.5 - half; y = f.y - f.r * 0.5; }
    x = clamp(x, half, W - half); y = clamp(y, s * 0.75, H - s * 0.75);
    g.translate(x, y); g.rotate(-0.06); g.scale(pop, pop); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = s * 0.3; g.strokeStyle = '#111318'; g.strokeText(e.text, 0, 0); g.lineWidth = s * 0.18; g.strokeStyle = '#fff'; g.strokeText(e.text, 0, 0); g.fillStyle = '#e5284b'; g.fillText(e.text, 0, 0);
  },
};
