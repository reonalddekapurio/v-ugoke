// Movement that is not read from the camera: smoothing, blinking and the idle performance.
const rnd = (a, b) => a + Math.random() * (b - a);
const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * t * (t * (6 * t - 15) + 10); };   // slow - quick - slow

// One Euro filter: steady when you hold still, quick when you move (removes camera jitter without lag)
export class OneEuro {
  constructor() { this.reset(); }
  reset() { this.x = this.raw = null; this.dx = 0; }
  filter(v, dt, minCut, beta) {
    dt = Math.max(dt, 1e-3);
    if (this.x == null) { this.x = this.raw = v; return v; }
    const al = c => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += ((v - this.raw) / dt - this.dx) * al(1.5);
    this.raw = v;
    this.x += (v - this.x) * al(minCut + beta * Math.abs(this.dx));
    return this.x;
  }
}

// Follows a target without overshoot and without a jerky start. Exact for any frame time.
export class Follow {
  constructor(x = 0) { this.x = x; this.v = 0; }
  to(target, dt, w) {
    const d = this.x - target, e = Math.exp(-w * dt), t = (this.v + w * d) * dt;
    this.x = target + (d + t) * e;
    this.v = (this.v - w * t) * e;
    return this.x;
  }
}

// Blinks: quick close, a short hold, slower open; sometimes twice
const CLOSE = 0.08, HOLD = 0.04, OPEN = 0.18;
export class Blinker {
  constructor() { this.t = -1; this.wait = 1.5; }
  now() { if (this.t < 0) this.t = 0; }
  // speed: 1 = natural, 2 = twice as quick, 0 = never blinks by itself
  update(dt, speed = 1) {
    if (this.t < 0) {
      if (speed <= 0) return 0;
      this.wait -= dt;
      if (this.wait > 0) return 0;
      this.t = -this.wait;
      this.wait = Math.random() < 0.14 ? rnd(0.06, 0.12) : rnd(1.8, 5.8);
    } else this.t += dt * Math.max(0.25, speed);
    const t = this.t;
    if (t < CLOSE) { const x = t / CLOSE; return x * x * (3 - 2 * x); }
    if (t < CLOSE + HOLD) return 1;
    const x = (t - CLOSE - HOLD) / OPEN;
    if (x >= 1) { this.t = -1; return 0; }
    return Math.pow(1 - x, 2) * (1 + 2 * x);
  }
}

// Smooth noise that does not visibly repeat, about -1..1
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
export const noise = (t, seed) => { const i = Math.floor(t), f = t - i; return hash(i + seed * 57) * (1 - ease(f)) + hash(i + 1 + seed * 57) * ease(f); };

// Idle: looks at something, rests there, then looks elsewhere. The eyes go first, the head follows.
export class Idle {
  constructor(blinker) {
    this.blinker = blinker; this.t = 0; this.wait = 1.2;
    this.from = { yaw: 0, pitch: 0, roll: 0 }; this.goal = { ...this.from }; this.pos = { ...this.from };
    this.k = 1; this.dur = 1; this.delay = 0;
  }
  update(dt) {
    this.t += dt;
    if (this.k >= 1) {
      this.wait -= dt;
      if (this.wait <= 0) {
        const home = Math.random() < (Math.abs(this.pos.yaw) < 0.12 ? 0.12 : 0.55),   // not twice in a row, or it looks frozen
          far = Math.random() < 0.22;
        const yaw = home ? rnd(-0.08, 0.08) : rnd(0.16, far ? 0.62 : 0.36) * (Math.random() < 0.5 ? -1 : 1);
        this.from = { ...this.pos };
        this.goal = { yaw, pitch: home ? rnd(-0.06, 0.08) : rnd(-0.26, 0.26), roll: yaw * rnd(-3, 7) + rnd(-2.2, 2.2) };
        const d = Math.hypot(yaw - this.from.yaw, this.goal.pitch - this.from.pitch);
        this.dur = 0.55 + d * 0.9 + rnd(0, 0.35);
        this.delay = 0.13; this.k = 0; this.wait = rnd(0.9, 4.2);
        if (d > 0.3 && Math.random() < 0.6) this.blinker.now();       // people blink on larger looks
      }
    } else if (this.delay > 0) this.delay -= dt;
    else this.k = Math.min(1, this.k + dt / this.dur);
    for (const k in this.pos) this.pos[k] = this.from[k] + (this.goal[k] - this.from[k]) * ease(this.k);
    const t = this.t, p = this.pos;
    return {
      yaw: p.yaw + 0.035 * noise(t * 0.43, 1) + 0.014 * noise(t * 1.1, 2),
      pitch: p.pitch + 0.03 * noise(t * 0.37, 3) + 0.012 * noise(t * 0.97, 4),
      roll: p.roll + 0.9 * noise(t * 0.29, 5) + 0.25 * noise(t * 0.83, 6),
      lookX: this.goal.yaw, lookY: this.goal.pitch,
    };
  }
}
