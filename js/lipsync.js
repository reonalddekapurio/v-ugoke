// Lip flap from a narration file. The whole file is read beforehand, so the mouth opens exactly
// with each syllable, closes between them and stays shut in the pauses.
const HOP = 0.01;                                            // one value every 10 ms

export function analyse(buffer) {                            // AudioBuffer -> { at(seconds) -> 0..1, wave, duration }
  const sr = buffer.sampleRate, n = buffer.length, hop = Math.round(sr * HOP), N = Math.max(1, Math.ceil(n / hop));
  const ch = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  // loudness of the voice band only (about 200 - 3500 Hz): rumble, breath and hiss do not open the mouth
  const e = new Float32Array(N), wave = new Float32Array(N), lp = 1 - Math.exp(-2 * Math.PI * 3500 / sr), hp = 1 - Math.exp(-2 * Math.PI * 200 / sr);
  let a = 0, b = 0, low = 0;
  for (let k = 0; k < N; k++) {
    let s = 0, m = 0; const end = Math.min(n, (k + 1) * hop);
    for (let i = k * hop; i < end; i++) {
      let x = 0; for (const c of ch) x += c[i]; x /= ch.length;
      m = Math.max(m, Math.abs(x));
      a += (x - a) * lp; b += (a - b) * lp; low += (b - low) * hp;
      const v = b - low; s += v * v;
    }
    e[k] = Math.sqrt(s / hop); wave[k] = m;
  }
  const loud = Float32Array.from(e).sort()[Math.floor(N * 0.95)] || 0;
  const v = new Float32Array(N);
  if (loud > 1e-4) for (let k = 0; k < N; k++) {
    let top = 0; for (let j = Math.max(0, k - 16); j <= Math.min(N - 1, k + 16); j++) top = Math.max(top, e[j]);
    const voice = Math.max(0, Math.min(1, (20 * Math.log10(top / loud + 1e-6) + 26) / 14));      // is anybody speaking here?
    const syl = Math.max(0, Math.min(1, (e[k] / (top || 1) - 0.2) / 0.5));                     // dip between two syllables -> closed
    v[k] = voice * syl * (0.6 + 0.4 * Math.min(1, top / loud));
  }
  const out = new Float32Array(N), G = [0.06, 0.24, 0.4, 0.24, 0.06];
  for (let k = 0; k < N; k++) for (let j = -2; j <= 2; j++) out[k] += G[j + 2] * (v[Math.max(0, Math.min(N - 1, k + j))]);
  return {
    wave, duration: buffer.duration,
    at(t) {                                                  // the mouth is a touch ahead of the sound, as in real speech
      const x = (t + 0.055) / HOP, i = Math.floor(x), f = x - i;
      return i < 0 || i >= N ? 0 : out[i] * (1 - f) + (i + 1 < N ? out[i + 1] : 0) * f;
    },
  };
}
