// Face tracking with MediaPipe Face Mesh (Apache-2.0), runs fully in the browser.
// Output (screen space, as the viewer sees the avatar):
//   yaw   -1..1  (+ = avatar looks to screen right)
//   pitch -1..1  (+ = looks down)
//   roll  degrees (+ = head tilts clockwise on screen)
//   eyeL / eyeR  0 (open) .. 1 (closed)   L = eye on the LEFT side of the screen
//   mouth 0..1   mouthO 0/1   smile 0..1

export class Tracker {
  constructor(video) {
    this.video = video;
    this.fm = null;
    this.stream = null;
    this.running = false;
    this.last = 0;                          // time of the latest face
    this.seq = 0;                           // counts the faces read
    this.run = 0;
    this.onEnded = null;
    this.zero = { yaw: 0, pitch: 0, roll: 0 };
    this._reset();
    this.openL = 0.26; this.openR = 0.26; this.mouthW = null;
    this.opts = { mirror: true, eyeSens: 5, mouthSens: 5 };
    this.p = { yaw: 0, pitch: 0, roll: 0, eyeL: 0, eyeR: 0, mouth: 0, mouthO: 0, smile: 0 };
  }

  _reset() {
    this.raw = null; this.hist = []; this.age = 0; this.last = -1e9;
    this.openL = this.openR = 0.26; this.mouthW = null;
  }

  get ok() { return this.running && performance.now() - this.last < 400; }

  async start() {
    if (!window.FaceMesh) throw Object.assign(new Error('facemesh'), { code: 'nolib' });
    const run = ++this.run;                 // stopping (or starting again) ends the older loop
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    try {
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      if (!this.fm) {
        const fm = new window.FaceMesh({ locateFile: f => new URL('../vendor/mediapipe/' + f, import.meta.url).href });
        fm.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
        fm.onResults(r => { if (this.running) this._onResults(r); });
        await fm.initialize();
        this.fm = fm;
      }
    } catch (e) { this.stop(); throw e; }    // never leave the camera on
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (this.running && this.stream === stream && this.onEnded) this.onEnded(); });
    this._reset();
    this.running = true;
    let vt = -1;
    const loop = async () => {
      if (!this.running || run !== this.run) return;
      if (this.video.readyState >= 2 && this.video.currentTime !== vt) {    // each camera picture once
        vt = this.video.currentTime;
        try { await this.fm.send({ image: this.video }); } catch (e) { /* skip frame */ }
      }
      requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false; this.run++;
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    this.video.srcObject = null;
  }

  // the direction you face now (average of the last moments) becomes "straight ahead"
  calibrate() { if (this.hist.length) { this.zero = this._middle(this.hist.slice(-8)); this.age = 99; } }
  _middle(list) {
    const mid = k => { const v = list.map(r => r[k]).sort((a, b) => a - b), h = v.length >> 1; return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
    return { yaw: mid('yaw'), pitch: mid('pitch'), roll: mid('roll') };
  }

  _onResults(r) {
    const lm = r.multiFaceLandmarks && r.multiFaceLandmarks[0];
    if (!lm) return;
    const now = performance.now(), dt = Math.min(0.2, (now - this.last) / 1000);
    this.last = now; this.seq++;
    const o = this.opts, s = o.mirror ? -1 : 1;     // the camera image is not mirrored; a mirror flips left and right
    // landmarks come as 0..1 of width and height: bring both to the same unit first
    const asp = (this.video.videoWidth || 640) / (this.video.videoHeight || 480);
    const at = i => ({ x: lm[i].x * asp, y: lm[i].y, z: (lm[i].z || 0) * asp });
    const eR = at(33), eL = at(263), nose = at(1), cL = at(234), cR = at(454);
    const roll = Math.atan2(eL.y - eR.y, eL.x - eR.x);
    // measure along the face's own axes, so tilting the head is not read as turning
    const ax = Math.cos(roll), ay = Math.sin(roll);
    const fw = Math.hypot(cR.x - cL.x, cR.y - cL.y, cR.z - cL.z) || 1e-3;       // with depth: does not shrink when turning
    const along = (p, qx, qy) => (p.x - qx) * ax + (p.y - qy) * ay, down = (p, qx, qy) => (p.y - qy) * ax - (p.x - qx) * ay;
    const yaw = along(nose, (cL.x + cR.x) / 2, (cL.y + cR.y) / 2) / fw;
    // eyes to nose only: the chin would make the head nod while talking
    const pitch = down(nose, (eR.x + eL.x) / 2, (eR.y + eL.y) / 2) / fw;
    this.raw = { yaw, pitch, roll: roll * 180 / Math.PI };
    this.hist.push(this.raw); if (this.hist.length > 45) this.hist.shift();
    // "straight ahead" settles during the first second, then stays
    if (this.age < 1.1) { this.zero = this._middle(this.hist); this.age += dt; }
    const soft = v => v / Math.pow(1 + Math.pow(Math.abs(v), 4), 0.25);         // reaches 1 gently instead of stopping hard
    const p = this.p;
    p.yaw = soft((yaw - this.zero.yaw) * 3.6) * s;
    p.pitch = soft((pitch - this.zero.pitch) * 7.5);
    p.roll = 30 * soft((this.raw.roll - this.zero.roll) / 30) * s;

    // eyes: ratio of lid gap to eye width, adaptive "open" level
    const d = (a, b) => { const p = at(a), q = at(b); return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z); };   // with depth, so turning does not change it
    const rRight = d(159, 145) / d(33, 133);                      // person's right eye (image left)
    const rLeft = d(386, 374) / d(362, 263);                      // person's left eye (image right)
    const learn = (open, r) => (r > open ? open + (r - open) * 0.35 : r > open * 0.6 ? open + (r - open) * 0.01 : open);
    this.openR = Math.max(0.12, learn(this.openR, rRight)); this.openL = Math.max(0.12, learn(this.openL, rLeft));
    const k = 0.75 - o.eyeSens * 0.045;                           // higher sensitivity -> closes sooner
    const cl = (open, r) => Math.max(0, Math.min(1, ((open - r) / (open * k) - 0.15) / 0.85));
    let cRight = cl(this.openR, rRight), cLeft = cl(this.openL, rLeft);
    // both eyes move together unless it is clearly a wink (turning the head hides one eye, so ask for more then)
    const lim = 0.35 + Math.abs(p.yaw) * 0.35, diff = Math.abs(cRight - cLeft);
    const q = Math.max(0, Math.min(1, (diff - lim) / 0.2)), wink = q * q * (3 - 2 * q), m = (cRight + cLeft) / 2;
    cRight = m + (cRight - m) * wink; cLeft = m + (cLeft - m) * wink;
    // image-left eye shows on screen left when NOT mirrored
    if (o.mirror) { p.eyeL = cLeft; p.eyeR = cRight; } else { p.eyeL = cRight; p.eyeR = cLeft; }

    // mouth
    const gap = d(13, 14) / (fw * 1.25);
    const mw = d(61, 291) / fw;
    this.mouthW = this.mouthW == null ? mw : Math.max(this.mouthW * 0.999, mw);
    const scale = 0.06 + (10 - o.mouthSens) * 0.006;             // gap that counts as fully open
    p.mouth = Math.max(0, Math.min(1, (gap - 0.008) / scale));
    p.mouthO = p.mouth > (p.mouthO ? 0.2 : 0.3) && mw < this.mouthW * (p.mouthO ? 0.87 : 0.81) ? 1 : 0;
    const c1 = at(61), c2 = at(291), u = at(13), l = at(14);
    p.smile = Math.max(0, Math.min(1, -down({ x: (c1.x + c2.x) / 2, y: (c1.y + c2.y) / 2 }, (u.x + l.x) / 2, (u.y + l.y) / 2) / (fw * 1.25) * 25)) * (1 - Math.min(1, Math.abs(p.pitch)));   // nodding bends the lips too
  }
}
