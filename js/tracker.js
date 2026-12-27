// Face tracking with MediaPipe Face Mesh (Apache-2.0), runs fully in the browser.
// Output (screen space, as the viewer sees the avatar):
//   yaw   -1..1  (+ = avatar looks to screen right)
//   pitch -1..1  (+ = looks down)
//   roll  degrees (+ = head tilts clockwise on screen)
//   eyeL / eyeR  0 (open) .. 1 (closed)   L = eye on the LEFT side of the screen
//   mouth 0..1   mouthO 0/1   smile 0..1
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class Tracker {
  constructor(video) {
    this.video = video;
    this.fm = null;
    this.stream = null;
    this.running = false;
    this.last = 0;
    this.raw = null;
    this.zero = { yaw: 0, pitch: 0, roll: 0 };
    this.openL = 0.26; this.openR = 0.26; this.mouthW = null;
    this.opts = { mirror: true, eyeSens: 5, mouthSens: 5 };
    this.p = { yaw: 0, pitch: 0, roll: 0, eyeL: 0, eyeR: 0, mouth: 0, mouthO: 0, smile: 0 };
  }

  get ok() { return this.running && performance.now() - this.last < 600; }

  async start() {
    if (!window.FaceMesh) throw Object.assign(new Error('facemesh'), { code: 'nolib' });
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play();
    if (!this.fm) {
      this.fm = new window.FaceMesh({ locateFile: f => new URL('../vendor/mediapipe/' + f, import.meta.url).href });
      this.fm.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
      this.fm.onResults(r => this._onResults(r));
      await this.fm.initialize();
    }
    this.running = true;
    let busy = false;
    const loop = async () => {
      if (!this.running) return;
      if (!busy && this.video.readyState >= 2) {
        busy = true;
        try { await this.fm.send({ image: this.video }); } catch (e) { /* skip frame */ }
        busy = false;
      }
      requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
  }

  calibrate() { if (this.raw) this.zero = { yaw: this.raw.yaw, pitch: this.raw.pitch, roll: this.raw.roll }; }

  _onResults(r) {
    const lm = r.multiFaceLandmarks && r.multiFaceLandmarks[0];
    if (!lm) return;
    this.last = performance.now();
    const o = this.opts;
    const s = o.mirror ? -1 : 1;           // the camera image is not mirrored; a mirror flips x
    const eR = lm[33], eL = lm[263], nose = lm[1], cL = lm[234], cR = lm[454], top = lm[10], chin = lm[152];
    const fw = d2(cL, cR), fh = d2(top, chin);
    const roll = Math.atan2(eL.y - eR.y, eL.x - eR.x) * 180 / Math.PI;
    const yaw = (nose.x - (cL.x + cR.x) / 2) / fw;
    const eyY = (eR.y + eL.y) / 2;
    const pitch = (nose.y - eyY) / (chin.y - eyY);
    if (!this.raw) this.zero = { yaw, pitch, roll };
    this.raw = { yaw, pitch, roll };
    const p = this.p;
    p.yaw = Math.max(-1, Math.min(1, (yaw - this.zero.yaw) * 3.2 * (o.mirror ? -1 : 1)));
    p.pitch = Math.max(-1, Math.min(1, (pitch - this.zero.pitch) * 6));
    p.roll = (roll - this.zero.roll) * (o.mirror ? -1 : 1);

    // eyes: ratio of lid gap to eye width, adaptive "open" level
    const rRight = d2(lm[159], lm[145]) / d2(lm[33], lm[133]);   // person's right eye (image left)
    const rLeft = d2(lm[386], lm[374]) / d2(lm[362], lm[263]);   // person's left eye (image right)
    this.openR = Math.max(this.openR * 0.9985, rRight);
    this.openL = Math.max(this.openL * 0.9985, rLeft);
    const k = 0.75 - o.eyeSens * 0.045;                           // higher sensitivity -> closes sooner
    const cl = (open, r) => Math.max(0, Math.min(1, (open - r) / (open * k)));
    let cRight = cl(this.openR, rRight), cLeft = cl(this.openL, rLeft);
    if (Math.abs(cRight - cLeft) < 0.3) { const m = (cRight + cLeft) / 2; cRight = cLeft = m; }
    // image-left eye shows on screen left when NOT mirrored
    if (o.mirror) { p.eyeL = cLeft; p.eyeR = cRight; } else { p.eyeL = cRight; p.eyeR = cLeft; }

    // mouth
    const gap = d2(lm[13], lm[14]) / fh;
    const mw = d2(lm[61], lm[291]) / fw;
    this.mouthW = this.mouthW == null ? mw : Math.max(this.mouthW * 0.999, mw);
    const scale = 0.06 + (10 - o.mouthSens) * 0.006;             // gap that counts as fully open
    p.mouth = Math.max(0, Math.min(1, (gap - 0.008) / scale));
    p.mouthO = (p.mouth > 0.3 && mw < this.mouthW * 0.82) ? 1 : 0;
    const midY = (lm[13].y + lm[14].y) / 2, cornerY = (lm[61].y + lm[291].y) / 2;
    p.smile = Math.max(0, Math.min(1, (midY - cornerY) / fh * 25));
  }
}
