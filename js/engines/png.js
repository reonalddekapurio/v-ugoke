// PNG parts rig ("v-ugoke/png-rig@1").
// A rig is a set of transparent images placed on one canvas, grouped by role.
// See docs/RIG_FORMAT.md. PSD files are converted into this same structure.
const MOUTH_FALLBACK = {
  half: ['half', 'open', 'wide', 'closed'],
  open: ['open', 'wide', 'half', 'closed'],
  wide: ['wide', 'open', 'half', 'closed'],
  o: ['o', 'open', 'half'],
  smile: ['smile', 'closed'],
  frown: ['frown', 'closed'],
  laugh: ['laugh', 'wide', 'open'],
  closed: ['closed'],
};

export class PngEngine {
  constructor() {
    this.kind = 'png';
    this.canvas = document.createElement('canvas');
    this.g = this.canvas.getContext('2d');
    this.rig = null;
    this.hair = 0; this.hairV = 0;
    this.lid = [0, 0];
  }

  // rig: parsed rig.json where every {src} has been replaced by {img, x, y}
  load(rig) {
    this.rig = rig;
    this.name = rig.name || 'PNGモデル';
    [this.width, this.height] = rig.size;
    this.canvas.width = this.width; this.canvas.height = this.height;
    const P = rig.parts;
    const neck = rig.pivot && rig.pivot.neck;
    if (!neck) {
      const f = P.face || P.body;
      rig.pivot = Object.assign({}, rig.pivot, { neck: f ? [f.x + f.img.width / 2, f.y + f.img.height * 0.95] : [this.width / 2, this.height * 0.45] });
    }
    if (rig.pivot.sideHairY == null) {
      const s = P.sideHairL || P.sideHairR;
      rig.pivot.sideHairY = s ? s.y : rig.pivot.neck[1] * 0.6;
    }
  }

  expressions() { return []; }

  update(p, dt) {
    this.p = p;
    // side hair spring
    const tgt = p.roll + p.yaw * 3;
    this.hairV += (tgt - this.hair) * 0.08 * dt * 60;
    this.hairV *= Math.pow(0.82, dt * 60);
    this.hair += this.hairV * dt * 60;
  }

  _draw(part, dx = 0, dy = 0) {
    if (part && part.img) this.g.drawImage(part.img, part.x + dx, part.y + dy);
  }

  _eye(eye, amount, dx, dy) {
    if (!eye || !eye.frames || !eye.frames.length) return;
    const fr = eye.frames, n = fr.length;
    if (n === 2 && amount > 0.2 && amount < 0.8) {
      // only open + closed exist: squash the open eye toward its lower part
      const f = fr[0], h = f.img.height, s = 1 - amount * 0.85, ay = f.y + h * 0.6;
      this.g.save();
      this.g.translate(0, ay + dy); this.g.scale(1, s); this.g.translate(0, -(ay + dy));
      this._draw(f, dx, dy);
      this.g.restore();
      return;
    }
    const i = Math.max(0, Math.min(n - 1, Math.round(amount * (n - 1))));
    this._draw(fr[i], dx, dy);
  }

  _mouth(key) {
    const M = this.rig.parts.mouth || {};
    for (const k of MOUTH_FALLBACK[key] || [key]) if (M[k] && M[k].img) return M[k];
    return null;
  }

  render() {
    const g = this.g, p = this.p, P = this.rig.parts, R = this.rig.pivot;
    if (!p) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    const k = this.width / 760;                 // offsets were tuned for a 760px wide bust
    const yaw = p.yaw * k, pit = p.pitch * k, br = p.breath;
    const [nx, ny] = R.neck;
    const head = () => { g.translate(nx, ny + br * 0.8 * k); g.rotate(p.roll * Math.PI / 180); g.translate(-nx, -ny); };

    g.save(); head(); this._draw(P.backHair, -yaw * 5, -pit * 2); g.restore();
    g.save(); g.translate(yaw * 1.5, br * 0.5 * k); this._draw(P.body); g.restore();

    g.save(); head();
    this._draw(P.face, yaw * 7, pit * 4);
    this._eye(P.eyeL, p.eyeL, yaw * 11, pit * 6);
    this._eye(P.eyeR, p.eyeR, yaw * 11, pit * 6);
    if (P.eyes) this._eye(P.eyes, Math.max(p.eyeL, p.eyeR), yaw * 11, pit * 6);

    // mouth
    let key;
    const e = p.expr, m = p.mouth;
    if (m > 0.12) {
      key = m > 0.72 ? 'wide' : m > 0.4 ? 'open' : 'half';
      if (p.shape === 'o' || e === 'surprised') key = 'o';
      if (e === 'happy') key = m > 0.4 ? 'laugh' : 'smile';
    } else key = { smug: 'smile', annoyed: 'frown', surprised: 'o', happy: 'smile' }[e] || 'closed';
    const mp = this._mouth(key);
    if (mp) this._draw(mp, yaw * 10, pit * 5);

    const fx = P.fx || {};
    if (p.blush > 0 && fx.blush) { g.globalAlpha = p.blush; this._draw(fx.blush, yaw * 9, pit * 5); g.globalAlpha = 1; }
    for (const [part, side] of [[P.sideHairL, -1], [P.sideHairR, 1]]) {
      if (!part) continue;
      g.save();
      const cx = part.x + part.img.width / 2, cy = R.sideHairY;
      g.translate(cx + yaw * 8, cy + pit * 3);
      g.rotate((this.hair - p.roll) * 0.9 * Math.PI / 180);
      g.translate(-cx, -cy);
      this._draw(part);
      g.restore();
    }
    this._draw(P.frontHair, yaw * 13, pit * 7);
    if (e === 'sweat') this._draw(fx.sweat, yaw * 12, pit * 6);
    if (e === 'annoyed') this._draw(fx.anger, yaw * 12, pit * 6);
    if (e === 'sparkle' || e === 'smug') this._draw(fx.sparkle, yaw * 12, pit * 6);
    g.restore();
  }

  dispose() {}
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
