// Renders the finished video frame by frame (not in real time): sound and mouth cannot drift, no frame is lost.
// Needs WebCodecs; app.js falls back to a normal recording where it is missing.
export async function canExport(w, h, fps) {
  if (!window.VideoEncoder || !window.AudioEncoder || !window.VideoFrame) return null;
  const ok = async (E, c) => { try { return (await E.isConfigSupported(c)).supported; } catch (e) { return false; } };
  const base = { width: w, height: h, framerate: fps, bitrate: w * h > 1.5e6 ? 10e6 : 6e6 };
  let video = null, audio = null;
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) if (await ok(VideoEncoder, { ...base, codec })) { video = { ...base, codec }; break; }
  for (const [codec, name] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
    const c = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 };
    if (await ok(AudioEncoder, c)) { audio = { c, name }; break; }
  }
  return video && audio ? { video, audio } : null;
}

// tracks: [{ buffer, gain, start, loop }] -> one 48 kHz stereo AudioBuffer
export async function mixdown(tracks, seconds) {
  const o = new OfflineAudioContext(2, Math.ceil(seconds * 48000), 48000);
  for (const t of tracks) {
    if (!t.buffer || !(t.gain > 0)) continue;
    const s = o.createBufferSource(), g = o.createGain();
    s.buffer = t.buffer; s.loop = !!t.loop; g.gain.value = t.gain;
    s.connect(g); g.connect(o.destination); s.start(t.start || 0);
  }
  return o.startRendering();
}

// draw(t, dt) paints the canvas for that moment (may be async); progress(0..1); stopped() -> true to cancel
export async function renderVideo({ canvas, cfg, fps, seconds, mix, draw, progress, stopped }) {
  const { Muxer, StreamTarget } = await import('../vendor/mp4-muxer.mjs');
  // the file is collected in pieces, so a long video does not need one huge block of memory
  const parts = [];
  const onData = (data, pos) => {
    const last = parts[parts.length - 1], end = last ? last.pos + last.size : 0;
    if (pos >= end) { parts.push({ pos, size: data.length, bytes: parts.length ? null : data.slice(), blob: parts.length ? new Blob([data]) : null }); return; }
    parts[0].bytes.set(data, pos);                           // sizes written into the header at the end
  };
  const mux = new Muxer({
    target: new StreamTarget({ onData, chunked: true, chunkSize: 8 << 20 }), fastStart: false, firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width: canvas.width, height: canvas.height, frameRate: fps },
    audio: { codec: cfg.audio.name, numberOfChannels: 2, sampleRate: 48000 },
  });
  let fail = null; const error = e => { fail = fail || e; };
  const ve = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error }), ae = new AudioEncoder({ output: (c, m) => mux.addAudioChunk(c, m), error });
  ve.configure(cfg.video); ae.configure(cfg.audio.c);
  const L = mix.getChannelData(0), R = mix.getChannelData(1), total = Math.max(1, Math.round(seconds * fps));
  let a = 0, paused = performance.now();
  try {
    for (let i = 0; i < total; i++) {
      if (fail) throw fail;
      if (stopped()) return null;
      await draw(i / fps, 1 / fps);
      const f = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      ve.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
      const need = i === total - 1 ? L.length : Math.min(L.length, Math.ceil((i + 1) / fps * 48000));
      while (a < need) {
        const n = Math.min(4800, need - a), d = new Float32Array(n * 2);
        d.set(L.subarray(a, a + n), 0); d.set(R.subarray(a, a + n), n);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(a / 48000 * 1e6), data: d });
        ae.encode(ad); ad.close(); a += n;
      }
      while (ve.encodeQueueSize > 6 && !fail) await new Promise(r => setTimeout(r, 4));
      if (performance.now() - paused > 60) { progress((i + 1) / total); await new Promise(r => setTimeout(r)); paused = performance.now(); }
    }
    await ve.flush(); await ae.flush(); if (fail) throw fail;
    mux.finalize(); progress(1);
    return new Blob(parts.map(p => p.bytes || p.blob), { type: 'video/mp4' });
  } finally { for (const x of [ve, ae]) if (x.state !== 'closed') x.close(); }
}

// one exact picture of a video file
export function seek(video, t) {
  if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) return Promise.resolve();
  return new Promise(res => {
    const done = () => { clearTimeout(to); video.removeEventListener('seeked', done); res(); }, to = setTimeout(done, 3000);
    video.addEventListener('seeked', done); video.currentTime = t;
  });
}
