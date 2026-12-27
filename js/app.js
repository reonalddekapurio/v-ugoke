// Vうごけ — V撮影スタジオ (main)
import { Tracker } from './tracker.js';
import { PngEngine, resolveRig, exportRigZip } from './engines/png.js';
import { readPsd, autoAssign, askMapping, buildRig } from './engines/psd.js';
import { Live2DEngine } from './engines/live2d.js';
import { OneEuro, Follow, Blinker, Idle } from './motion.js';
import { Effects, FX } from './effects.js';
import { initStudio } from './speech/studio.js';
import { analyse } from './lipsync.js';
import { canExport, mixdown, renderVideo, seek } from './export.js';
import { initUI, showTab } from './ui.js';
import { initEditor } from './editor.js';
import { loadSettings, saveSettings, idbGet, idbSet, saveFile, stamp, withPaths, unzipToFiles } from './util.js';

const $ = id => document.getElementById(id);
const out = $('out'), og = out.getContext('2d');
let stT = 0;
const status = t => { const e = $('status'); e.textContent = t; e.classList.remove('old'); clearTimeout(stT); stT = setTimeout(() => e.classList.add('old'), 6000); };

// ---------- settings ----------
const S = Object.assign({
  gain: 100, smooth: 5, eye: 5, mouthSens: 5, mirror: true, roll: false, autoblink: false, breath: true, camview: false,
  size: matchMedia('(max-width:900px) and (orientation:portrait)').matches ? '1080x1920' : '1920x1080', bg: 'green', mouth: 'cam', place: {}, vol: 100, bgvol: 30,
}, loadSettings());
const persist = () => saveSettings(S);

// ---------- expressions ----------
const EXS = [['normal', 'ふつう'], ['happy', 'にっこり'], ['smug', 'ドヤ'], ['surprised', '驚き'], ['annoyed', 'むっ'], ['sweat', '汗'], ['sparkle', 'キラキラ'], ['sleepy', '眠い'],
  ['soft', 'ほほえみ'], ['wink', 'ウィンク'], ['joy', '笑い泣き'], ['moved', 'うるうる'], ['cry', '泣き'], ['shy', '照れ'], ['love', 'ハート目'], ['idea', 'ひらめき'], ['puff', 'ぷくー'], ['pale', '青ざめ'], ['squeeze', '><'], ['dizzy', 'ぐるぐる'], ['blank', '無の目']];
let expr = 'normal';
$('ex').innerHTML = EXS.map(([k, n], i) => `<button class="btn${i ? '' : ' on'}" data-e="${k}" title="${i < 8 ? 'キー ' + (i + 1) : n}">${n}</button>`).join('');
$('ex').addEventListener('click', e => { const b = e.target.closest('button'); if (b) userExpr(b.dataset.e); });
function setExpr(k) { expr = k; for (const b of $('ex').children) b.classList.toggle('on', b.dataset.e === k); const on = $('ex').querySelector('.on'); if (on && on.scrollIntoView && !exporting) on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }

// ---------- controls ----------
function bindRange(id, key, label, fmt = v => v) {
  const el = $(id); el.value = S[key];
  const upd = () => { S[key] = +el.value; $(label).textContent = fmt(el.value); persist(); applyTrackerOpts(); };
  el.addEventListener('input', upd); upd();
}
function bindCheck(id, key, fn) {
  const el = $(id); el.checked = !!S[key];
  el.addEventListener('change', () => { S[key] = el.checked; persist(); applyTrackerOpts(); fn && fn(); });
}
const tracker = new Tracker($('cam'));
function applyTrackerOpts() { Object.assign(tracker.opts, { mirror: S.mirror, eyeSens: S.eye, mouthSens: S.mouthSens }); }
bindRange('r-gain', 'gain', 'v-gain', v => v + '%');
bindRange('r-smooth', 'smooth', 'v-smooth');
bindRange('r-eye', 'eye', 'v-eye');
bindRange('r-mouth', 'mouthSens', 'v-mouth');
bindCheck('c-mirror', 'mirror');
bindCheck('c-roll', 'roll');
bindCheck('c-autoblink', 'autoblink');
bindCheck('c-breath', 'breath');
bindCheck('c-camview', 'camview', () => { $('cam').style.display = S.camview && tracker.running ? 'block' : 'none'; });

$('s-size').value = S.size;
function applySize() { const [w, h] = S.size.split('x').map(Number); out.width = w; out.height = h; }
$('s-size').addEventListener('change', e => { S.size = e.target.value; persist(); applySize(); });
applySize();

let bgImg = null;
$('s-bg').value = S.bg === 'image' || S.bg === 'video' ? 'green' : S.bg;
S.bg = $('s-bg').value;
$('s-bg').addEventListener('change', e => { S.bg = e.target.value; $('f-bg').style.display = S.bg === 'image' ? 'block' : 'none'; if (S.bg !== 'image' && S.bg !== 'video') persist(); if (S.bg === 'video' && !bgVid) $('f-video').click(); syncVideo(); });
$('f-bg').addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; const im = new Image(); im.onload = () => { bgImg = im; }; im.src = URL.createObjectURL(f); });

// ---------- camera ----------
let mode = 'idle', pointer = null, camBusy = false;
function camOff() { tracker.stop(); $('cam').style.display = 'none'; $('b-cam').textContent = 'カメラで動かす'; }
tracker.onEnded = () => { camOff(); mode = 'idle'; $('b-idle').classList.add('on'); status('カメラが外れました。「カメラなし」で動かしています'); };
$('b-cam').addEventListener('click', async () => {
  if (camBusy) return;
  if (tracker.running) { camOff(); mode = 'idle'; $('b-idle').classList.add('on'); status('カメラを止めました'); return; }
  camBusy = true;
  status('カメラを準備中…(初回は数秒かかります)');
  try {
    await tracker.start();
    mode = 'cam'; $('b-idle').classList.remove('on');
    $('b-cam').textContent = 'カメラを止める';
    $('cam').style.display = S.camview ? 'block' : 'none';
    status('カメラで動かしています。最初の1秒は正面を向いてください(R でいつでも合わせ直せます)');
  } catch (e) {
    if (e && e.code === 'nolib') status('顔の読み取りの部品を読み込めませんでした。「カメラなし」で動かせます');
    else if (e && e.name === 'NotFoundError') status('カメラが見つかりません。「カメラなし」で動かせます');
    else status('カメラを使えませんでした。ブラウザでカメラを許可して、もう一度押してください');
  } finally { camBusy = false; }
});
$('b-idle').addEventListener('click', () => {
  if (tracker.running) camOff();
  mode = 'idle'; $('b-idle').classList.add('on');
  status('カメラなし:撮影画面の上でマウスを動かすと、その方向を見ます');
});
$('b-calib').addEventListener('click', () => { tracker.calibrate(); status('今の顔の向きを「正面」にしました'); });

// ---------- placing the model (drag / wheel) ----------
const stage = $('stage');
let model = null, modelKey = 'none';
const place = () => (S.place[modelKey] = S.place[modelKey] || { x: 0, y: 0, s: 1 });
// one finger or the mouse moves the model, two fingers also change its size
const touches = new Map(); let drag = null;
const mid = () => { const v = [...touches.values()], n = v.length; return { x: v.reduce((a, q) => a + q.x, 0) / n, y: v.reduce((a, q) => a + q.y, 0) / n, d: n > 1 ? Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) : 0 }; };
const grab = () => { drag = touches.size ? { ...mid(), p: { ...place() } } : null; };
out.addEventListener('pointerdown', e => { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); out.setPointerCapture(e.pointerId); grab(); });
out.addEventListener('pointermove', e => {
  const r = out.getBoundingClientRect();
  if (e.pointerType === 'mouse') pointer = { x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.4 };
  if (!drag || !touches.has(e.pointerId)) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const m = mid(), pl = place();
  pl.x = drag.p.x + (m.x - drag.x) / r.width;
  pl.y = drag.p.y + (m.y - drag.y) / r.height;
  if (drag.d && m.d) pl.s = Math.max(0.2, Math.min(5, drag.p.s * m.d / drag.d));
});
for (const ev of ['pointerup', 'pointercancel']) out.addEventListener(ev, e => { if (touches.delete(e.pointerId)) { grab(); persist(); } });
out.addEventListener('pointerleave', () => { pointer = null; });
out.addEventListener('wheel', e => { e.preventDefault(); const pl = place(); pl.s = Math.max(0.2, Math.min(5, pl.s * Math.exp(-e.deltaY * 0.0015))); persist(); }, { passive: false });
$('b-pos').addEventListener('click', () => { S.place[modelKey] = { x: 0, y: 0, s: 1 }; persist(); });

// ---------- audio (file / mic) ----------
let actx = null, analyser = null, recDest = null, abuf = null, aPeak = 0.04, audioEl = null, audioSrc = null, micStream = null, micSrc = null;
function ensureAudio() {
  if (actx) return;
  actx = new (window.AudioContext || window.webkitAudioContext)();
  analyser = actx.createAnalyser(); analyser.fftSize = 1024;
  recDest = actx.createMediaStreamDestination();
  abuf = new Float32Array(analyser.fftSize);
}
function stopMic() {
  if (micSrc) { micSrc.disconnect(); micSrc = null; }
  if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
}
const playText = on => { for (const k of ['b-play', 'b-play2']) $(k).textContent = on ? '■ 停止' : '▶ 再生'; };
function pauseAudio() { if (audioEl && !audioEl.paused) audioEl.pause(); playText(false); syncVideo(); }
// a file and the microphone need a new choice after every reload
if (S.mouth !== 'cam') S.mouth = 'cam';
$('s-mouth').value = S.mouth;
$('s-mouth').addEventListener('change', async e => {
  S.mouth = e.target.value; persist();
  if (S.mouth === 'audio' && !audioEl) { showTab('voice'); status('「音声」タブで音声ファイルを選んでください'); }
  stopMic();
  if (S.mouth !== 'audio') pauseAudio();
  aPeak = 0.04;
  if (S.mouth === 'mic') {
    try {
      ensureAudio(); await actx.resume();
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (S.mouth !== 'mic' || micStream) { st.getTracks().forEach(t => t.stop()); return; }   // changed while asking
      micStream = st;
      micSrc = actx.createMediaStreamSource(st); micSrc.connect(analyser);
      status('マイクの声で口が動きます');
    } catch (err) {
      if (S.mouth === 'mic') { S.mouth = 'cam'; $('s-mouth').value = 'cam'; persist(); }
      status('マイクを使えませんでした。ブラウザでマイクを許可して、もう一度選んでください');
    }
  }
});
let voice = null, voiceBuf = null, voiceGain = null;           // voice: mouth opening for every moment of the file
$('f-audio').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  ensureAudio(); status('音声を読み取り中…');
  let buf;
  try { buf = await actx.decodeAudioData(await f.arrayBuffer()); }
  catch (err) { status('この音声は読めませんでした。wav か mp3 で試してください'); return; }
  useVoice(f, buf);
});
function useVoice(f, buf) {
  if (audioEl) { pauseAudio(); audioSrc.disconnect(); URL.revokeObjectURL(audioEl.src); }
  voiceBuf = buf; voice = analyse(buf);
  const el = audioEl = new Audio(URL.createObjectURL(f));
  if (!voiceGain) { voiceGain = actx.createGain(); voiceGain.connect(actx.destination); voiceGain.connect(recDest); }
  voiceGain.gain.value = S.vol / 100;
  audioSrc = actx.createMediaElementSource(el); audioSrc.connect(voiceGain);
  el.addEventListener('ended', () => {
    if (el !== audioEl) return;
    playText(false); syncVideo();
    if (rec && rec.state === 'recording' && $('c-sync').checked) setTimeout(() => { if (rec && rec.state === 'recording') stopRec(); }, 500);
  });
  stopMic(); S.mouth = 'audio'; $('s-mouth').value = 'audio';
  $('audio-ui').hidden = $('mark-ui').hidden = false; $('mark-note').textContent = '再生しながらエフェクトや表情を押すと、その位置を覚えます。書き出した動画にも同じ所で出ます。'; markAt = 0; $('b-export-video').disabled = false; $('voice-note').textContent = '波形を押すと、そこから再生できます。';
  drawWave(); status('音声を読み込みました。「再生」で口の動きを確かめられます');
}
initStudio({
  expressions: EXS, status, save: saveFile, context: () => { ensureAudio(); return actx; }, stopApp: () => { if (audioEl && !audioEl.paused) pauseAudio(); },
  async onVoice(blob, buf, ex) {                             // the expressions chosen for the lines replace those of the last script; effects stay
    useVoice(blob, buf); if (!marks.some(m => m.ex)) baseExpr = expr;
    marks = marks.filter(m => !m.auto && m.t < buf.duration).concat(ex.map(m => ({ ...m, auto: true }))); listMarks(); await playVoice(0);
  },
});
for (const k of ['b-play', 'b-play2']) $(k).addEventListener('click', async () => {
  if (!audioEl) return; await actx.resume();
  if (!audioEl.paused) { pauseAudio(); return; }
  if (S.mouth !== 'audio') { stopMic(); S.mouth = 'audio'; $('s-mouth').value = 'audio'; }
  await playVoice(audioEl.ended ? 0 : audioEl.currentTime);
});
async function playVoice(from) {
  seekMarks(from > 0 ? from : -0.01); audioEl.currentTime = from; await audioEl.play().catch(() => {}); playText(true); syncVideo(true);
}
const clock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
function drawWave() { if (!voice) return; for (const [c, l] of [['wave', 'v-time'], ['wave2', 'v-time2']]) if ($(c).clientWidth) paintWave($(c), $(l)); }
function paintWave(c, label) {
  const d = devicePixelRatio, w = Math.round(c.clientWidth * d), h = Math.round(56 * d);
  if (c.width !== w) c.width = w; if (c.height !== h) c.height = h;
  const g = c.getContext('2d'), n = Math.floor(w / (3 * d)), N = voice.wave.length, at = audioEl.currentTime / voice.duration;
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    let m = 0; for (let k = Math.floor(i / n * N); k < Math.max(Math.floor(i / n * N) + 1, (i + 1) / n * N); k++) m = Math.max(m, voice.wave[k] || 0);
    const y = Math.max(2, m * h * 0.8); g.fillStyle = i / n < at ? '#2457f5' : '#b9c0cf'; g.fillRect(i / n * w, (h - y) / 2, w / n * 0.62, y);
  }
  for (const m of marks) { const x = m.t / voice.duration * w; g.fillStyle = m.ex ? '#e08600' : '#e5284b'; g.fillRect(x - d, 0, 2 * d, h); g.beginPath(); g.arc(x, 5 * d, 4 * d, 0, 7); g.fill(); }
  g.fillStyle = '#15171d'; g.fillRect(Math.min(w - 2 * d, at * w), 0, 1.5 * d, h);
  label.textContent = clock(audioEl.currentTime) + ' / ' + clock(voice.duration);
}
for (const k of ['wave', 'wave2']) $(k).addEventListener('click', e => { const r = $(k).getBoundingClientRect(); audioEl.currentTime = (e.clientX - r.left) / r.width * voice.duration; seekMarks(audioEl.currentTime); drawWave(); syncVideo(true); });
document.addEventListener('v:tab', drawWave);

// ---------- effects, and the places in the voice where effects and expressions happen ----------
const fx = new Effects(), FXN = Object.fromEntries(FX.map(([k, n]) => [k, n])), EXN = Object.fromEntries(EXS);
let marks = [], baseExpr = 'normal', markAt = 0;             // mark: {t, fx, o} or {t, ex}
$('fxs').innerHTML = FX.map(([k, n, key]) => `<button class="btn small" data-k="${k}">${n}<kbd>${key}</kbd></button>`).join('');
$('fxs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) userFx(b.dataset.k); });
$('r-dur').addEventListener('input', () => { $('v-dur').textContent = (+$('r-dur').value).toFixed(1) + '秒'; }); $('v-dur').textContent = '1.5秒';
$('r-pow').addEventListener('input', () => { $('v-pow').textContent = $('r-pow').value + '%'; }); $('v-pow').textContent = '50%';
$('c-hold').addEventListener('change', () => { $('dur-box').hidden = $('c-hold').checked; });
const marking = () => voice && !exporting && S.mouth === 'audio' && $('c-mark').checked;
const nowT = () => Math.floor(audioEl.currentTime * 100) / 100;
function userFx(k) {
  if (exporting) return;
  const live = fx.has(k);
  if (live && live.dur === Infinity) {                       // the second press ends it
    fx.stop(k);
    if (live.mark && marks.includes(live.mark)) { live.mark.o.dur = Math.max(0.3, Math.round((nowT() - live.mark.t) * 100) / 100); if (nowT() <= live.mark.t) live.mark.o.dur = Infinity; listMarks(); }
    return;
  }
  const o = { dur: $('c-hold').checked ? Infinity : +$('r-dur').value, power: $('r-pow').value / 100, color: $('s-line').value, text: $('i-text').value.trim(), only: $('c-only').checked };
  if (k === 'text' && !o.text) { status('「文字の内容」に出したい言葉を入れてください'); return; }
  const e = fx.fire(k, o);
  if (marking()) { const m = { t: nowT(), fx: k, o }; e.mark = m; addMark(m); }
}
function userExpr(k) {
  if (exporting) return;
  if (marking() && !audioEl.paused) { if (!marks.some(m => m.ex)) baseExpr = expr; addMark({ t: nowT(), ex: k }); }
  setExpr(k);
}
function addMark(m) {
  marks = marks.filter(x => !(Math.abs(x.t - m.t) < 0.05 && x.fx === m.fx && !!x.ex === !!m.ex)); marks.push(m);
  listMarks(); status(`${clock(m.t)} に「${m.ex ? EXN[m.ex] : FXN[m.fx]}」を記録しました`);
}
function listMarks() {
  marks.sort((a, b) => a.t - b.t);
  const ul = $('marks'); ul.textContent = ''; $('b-unmark').hidden = !marks.length;
  for (const m of marks) {
    const li = document.createElement('li'), dot = document.createElement('i'), name = document.createElement('b'), del = document.createElement('button');
    dot.style.background = m.ex ? '#e08600' : '#e5284b'; name.textContent = m.ex ? '表情:' + EXN[m.ex] : m.fx === 'text' ? m.o.text : FXN[m.fx];
    const num = (label, v, set) => { const l = document.createElement('label'), i = document.createElement('input'); i.type = 'number'; i.step = 0.1; i.min = 0; i.value = v; l.append(label, ' ', i); i.addEventListener('change', () => { if (i.value !== '' && +i.value >= 0) set(+i.value); listMarks(); }); return l; };
    const at = num('開始', m.t.toFixed(1), v => { m.t = Math.min(v, voice.duration); });
    const len = m.ex ? document.createElement('span') : num('秒', Number.isFinite(m.o.dur) ? m.o.dur.toFixed(1) : '', v => { m.o.dur = Math.max(0.2, v); });
    if (!m.ex && !Number.isFinite(m.o.dur)) len.lastChild.placeholder = '最後';
    del.textContent = '×'; del.setAttribute('aria-label', name.textContent + ' を消す'); del.addEventListener('click', () => { marks = marks.filter(x => x !== m); fx.on = fx.on.filter(e => e.mark !== m); listMarks(); });
    li.append(dot, name, at, len, del); ul.appendChild(li);
  }
  drawWave();
}
$('b-unmark').addEventListener('click', () => { marks = []; fx.on = fx.on.filter(e => !e.mark); listMarks(); status('記録をぜんぶ消しました'); });
// jump: the state that belongs to this place (expression, and effects that are still running)
function seekMarks(t) {
  fx.on = fx.on.filter(e => !e.mark); markAt = t;
  if (marks.some(m => m.ex)) { const m = marks.filter(x => x.ex && x.t <= t).pop(); setExpr(m ? m.ex : baseExpr); }
  for (const m of marks) if (m.fx && m.t < t && m.t + m.o.dur > t) { const e = fx.fire(m.fx, m.o); e.t0 -= t - m.t; e.mark = m; }
}
function runMarks(t) {
  if (t < markAt - 0.05 || t > markAt + 1) seekMarks(t);
  for (const m of marks) if (m.t > markAt && m.t <= t) { if (m.ex) setExpr(m.ex); else { const e = fx.fire(m.fx, m.o); e.t0 -= t - m.t; e.mark = m; } }
  markAt = t;
}

// ---------- a video behind the model ----------
let bgVid = null, bgFile = null, bgVidSrc = null, bgGain = null, delay = 0;
$('f-video').addEventListener('change', e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const v = document.createElement('video'); v.playsInline = true; v.loop = true; v.preload = 'auto'; v.muted = true; v.src = URL.createObjectURL(f);
  v.addEventListener('error', () => status('この動画は読めませんでした。MP4(H.264)で試してください'));
  v.addEventListener('loadeddata', () => {
    if (bgVid) { bgVid.pause(); if (bgVidSrc) bgVidSrc.disconnect(); URL.revokeObjectURL(bgVid.src); }
    bgVid = v; bgFile = f; bgVidSrc = null;
    S.bg = $('s-bg').value = 'video'; $('s-bg').dispatchEvent(new Event('change'));
    $('video-ui').hidden = false;
    status('動画を読み込みました。モデルはドラッグで動かせます');
  }, { once: true });
});
// the picture runs while the voice plays, and stands still otherwise
function syncVideo(jump) {
  if (!bgVid || exporting) return;
  if (S.bg !== 'video' || !audioEl || audioEl.paused) { bgVid.pause(); return; }
  if (actx && !bgVidSrc) {
    bgVid.muted = false; bgVidSrc = actx.createMediaElementSource(bgVid);
    if (!bgGain) { bgGain = actx.createGain(); bgGain.connect(actx.destination); bgGain.connect(recDest); }
    bgGain.gain.value = S.bgvol / 100; bgVidSrc.connect(bgGain);
  }
  if (jump) bgVid.currentTime = (audioEl.currentTime + delay) % (bgVid.duration || 1e9);
  bgVid.play().catch(() => {});
}
const SPOT = { left: [-0.31, 0.62], mid: [0, 1], right: [0.31, 0.62] };
$('spots').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const [x, s] = SPOT[b.dataset.s], tall = out.height > out.width; S.place[modelKey] = { x: tall ? x * 0.7 : x, y: 0, s: tall ? Math.min(1, s * 1.1) : s }; persist(); });
const vol = (id, key, lab, g) => { const el = $(id); el.value = S[key]; const u = () => { S[key] = +el.value; $(lab).textContent = el.value + '%'; if (g()) g().gain.value = S[key] / 100; persist(); }; el.addEventListener('input', u); u(); };
vol('r-vol', 'vol', 'v-vol', () => voiceGain); vol('r-bgvol', 'bgvol', 'v-bgvol', () => bgGain);
$('r-delay').addEventListener('input', e => { delay = +e.target.value; $('v-delay').textContent = delay + '秒'; }); $('v-delay').textContent = '0秒';

function audioLevel(dt) {
  const k = 0.7 + S.mouthSens * 0.06;
  if (exporting) return Math.min(1, voice.at(exporting.t) * k);
  if (S.mouth === 'audio') return voice && audioEl && !audioEl.paused ? Math.min(1, voice.at(audioEl.currentTime - (actx.outputLatency || 0)) * k) : 0;
  if (!analyser) return 0;
  if (S.mouth !== 'mic' || !micStream) return 0;
  analyser.getFloatTimeDomainData(abuf);
  let s = 0; for (const v of abuf) s += v * v;
  const rms = Math.sqrt(s / abuf.length);
  aPeak = Math.max(aPeak * Math.exp(-dt * 0.12), rms, 0.01);
  const x = rms / aPeak;
  const gate = 0.1 + (10 - S.mouthSens) * 0.02;
  return Math.max(0, Math.min(1, (x - gate) / 0.7));
}

// ---------- model loading ----------
const setModelName = n => { $('model-name').textContent = n; };
async function useEngine(engine, key, kindLabel) {
  if (model) model.dispose();
  model = engine; modelKey = key; $('empty').hidden = true; $('hint').hidden = false; $('b-default').hidden = false; $('b-default').textContent = sample ? '最初のキャラ' : 'キャラを外す';
  setModelName(`${engine.name}(${kindLabel})`);
  const ex = engine.expressions ? engine.expressions() : [];
  $('model-ex-wrap').style.display = ex.length ? 'block' : 'none';
  $('model-ex').innerHTML = '';
  for (const n of ex) {
    const b = document.createElement('button'); b.className = 'btn small'; b.textContent = n;
    b.addEventListener('click', () => engine.setModelExpression(n));
    $('model-ex').appendChild(b);
  }
  await editor.setModel(engine);
}

// which model stands on the stage at the first visit: models/index.json {"default": folder or null}. ?model=folder overrides it
let sample = null;
async function findSample() {
  const q = new URLSearchParams(location.search).get('model'); if (q && /^[\w-]+$/.test(q)) return q;
  try { const j = await (await fetch(new URL('../models/index.json', import.meta.url))).json(); return /^[\w-]+$/.test(j.default || '') ? j.default : null; } catch (e) { return null; }
}
async function noModel() {
  if (model) model.dispose(); model = null; modelKey = 'none'; lastFiles = lastRoles = null;
  setModelName('キャラなし'); $('model-ex-wrap').style.display = 'none'; $('empty').hidden = false; $('b-default').hidden = true; $('hint').hidden = true;
  await editor.setModel(null); status('最初に、キャラのファイルを開いてください');
}
async function loadDefault() {
  if (!sample) { await noModel(); return; }
  status('キャラを読み込み中…');
  const base = new URL(`../models/${sample}/`, import.meta.url);
  const rig = await (await fetch(new URL('rig.json', base))).json();
  await resolveRig(rig, n => fetch(new URL(n, base)).then(r => { if (!r.ok) throw new Error(n); return r.blob(); }));
  const e = new PngEngine(); e.load(rig);
  await useEngine(e, sample, 'PNGパーツ');
  status('準備OK。「カメラで動かす」を押すと、顔の動きに合わせて動きます');
}

async function openFiles(list, { remember = true, roles = null, ask = null } = {}) {
  let files = withPaths([...list]);
  try {
    const zip = files.find(f => /\.zip$/i.test(f.name));
    if (zip && files.length === 1) files = await unzipToFiles(zip);
    const psd = files.find(f => /\.psd$/i.test(f.name));
    const l2d = files.find(f => /\.model3\.json$/i.test(f.name));
    const rigf = files.find(f => /(^|\/)rig\.json$/i.test(f.webkitRelativePath || f.name));
    if (psd) {
      status('PSDを読み込み中…(大きいファイルは少し時間がかかります)');
      const doc = autoAssign(await readPsd(psd));
      if (roles && roles.length === doc.layers.length) doc.layers.forEach((l, i) => { l.role = roles[i]; });
      else {
        if (ask && ask.length === doc.layers.length) doc.layers.forEach((l, i) => { l.role = ask[i]; });
        status('パーツの割り当てを確認してください');
        const ok = await askMapping(doc);
        if (!ok) { status('PSDの読み込みをやめました'); return; }
      }
      const rig = buildRig(doc);
      lastFiles = files; lastRoles = doc.layers.map(l => l.role);
      const e = new PngEngine(); e.load(rig);
      await useEngine(e, 'psd:' + psd.name, 'PSD');
      roles = doc.layers.map(l => l.role);
    } else if (l2d) {
      status('Live2Dモデルを読み込み中…');
      const e = new Live2DEngine(); await e.load(files);
      await useEngine(e, 'l2d:' + l2d.name, 'Live2D');
    } else if (rigf) {
      status('PNGパーツのモデルを読み込み中…');
      const dir = (rigf.webkitRelativePath || '').replace(/rig\.json$/i, '');
      const rig = JSON.parse(await rigf.text());
      const byPath = new Map(files.map(f => [f.webkitRelativePath || f.name, f]));
      await resolveRig(rig, n => { const f = byPath.get(dir + n) || files.find(x => x.name === n.split('/').pop()); return f ? Promise.resolve(f) : Promise.reject(new Error(n + ' がありません')); });
      const e = new PngEngine(); e.load(rig);
      await useEngine(e, 'rig:' + (rig.name || rigf.name), 'PNGパーツ');
    } else {
      status('対応していないファイルです(.psd / Live2Dのフォルダかzip / rig.json)');
      return;
    }
    status('読み込みました。ドラッグで位置、ホイールで大きさを変えられます');
    if (remember) idbSet('lastModel', { files: files.map(f => ({ name: f.name, path: f.webkitRelativePath || f.name, blob: f })), roles });
  } catch (err) {
    console.error(err);
    if (err && err.code === 'nocore') status('Live2Dを使うには、「モデル」タブの「Cubism Core を入れる」で live2dcubismcore.min.js を入れてください');
    else status('読み込めませんでした: ' + (err && err.message || err));
  }
}

$('f-model').addEventListener('change', e => { if (e.target.files.length) openFiles(e.target.files); e.target.value = ''; });
$('f-folder').addEventListener('change', e => { if (e.target.files.length) openFiles(e.target.files); e.target.value = ''; });
$('b-default').addEventListener('click', () => { idbSet('lastModel', null); loadDefault(); });
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('dragging'); });
stage.addEventListener('dragleave', e => { if (e.target === stage || !stage.contains(e.relatedTarget)) stage.classList.remove('dragging'); });
stage.addEventListener('drop', async e => {
  e.preventDefault(); stage.classList.remove('dragging');
  const items = [...(e.dataTransfer.items || [])];
  const entries = items.map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (entries.some(en => en.isDirectory)) openFiles(await readEntries(entries));
  else if (e.dataTransfer.files.length) openFiles(e.dataTransfer.files);
});
async function readEntries(entries) {
  const files = [];
  const walk = (en, path) => new Promise(res => {
    if (en.isFile) en.file(f => { Object.defineProperty(f, 'webkitRelativePath', { value: path + f.name }); files.push(f); res(); }, () => res());
    else {
      const r = en.createReader(); const all = [];
      const read = () => r.readEntries(async es => { if (!es.length) { for (const c of all) await walk(c, path + en.name + '/'); res(); } else { all.push(...es); read(); } }, () => res());
      read();
    }
  });
  for (const en of entries) await walk(en, '');
  return files;
}

// Live2D Cubism Core (added once by the user, kept in this browser)
$('f-core').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  const head = await f.slice(0, 4000).text();
  if (!/Live2DCubismCore/.test(head) && !/Live2DCubismCore/.test(await f.text())) { status('これは Cubism Core のファイルではないようです'); return; }
  await idbSet('cubismCore', f);
  $('l2d-note').textContent = 'Cubism Core を入れました。Live2Dモデルを開けます。';
  status('Cubism Core を入れました');
});
idbGet('cubismCore').then(b => { if (b) $('l2d-note').textContent = 'Cubism Core は入っています。Live2Dモデルを開けます。'; });

async function exportModel() {
  if (!model || model.kind !== 'png') return;
  try { await saveFile(`${model.name || 'model'}_rig.zip`, await exportRigZip(model.rig)); status('モデルをzipで保存しました'); }
  catch (e) { status(e && e.code === 'declined' ? '保存をやめました' : '保存できませんでした'); }
}
// open the PSD again with the assignment dialog
let lastFiles = null, lastRoles = null;
const editor = initEditor({
  status, getKey: () => modelKey, onExport: exportModel,
  canReassign: () => modelKey.startsWith('psd:') && !!lastFiles,
  onReassign: () => openFiles(lastFiles, { ask: lastRoles }),
});
initUI({ onMode: m => editor.setActive(m === 'rig') });

// ---------- main loop ----------
const OE = { yaw: new OneEuro(), pitch: new OneEuro(), roll: new OneEuro(), eyeL: new OneEuro(), eyeR: new OneEuro() };
const cam = { yaw: 0, pitch: 0, roll: 0, eyeL: 0, eyeR: 0 };       // filtered camera values
const head = { yaw: new Follow(), pitch: new Follow(), roll: new Follow(), eyeX: new Follow(), eyeY: new Follow() };
const lids = { L: 0, R: 0 }, EW = Object.fromEntries(EXS.map(([k]) => [k, 0]));
const BLUSH = { happy: 1, joy: 1, shy: 1, love: 1, puff: 0.8, soft: 0.55, wink: 0.6, moved: 0.5, cry: 0.6 };
const blinker = new Blinker(), idle = new Idle(blinker);
let last = performance.now(), T = 0, camSeq = 0, camT = 0, camW = 0, blush = 0, mouthS = 0, smile = 0;
const toward = (v, t, dt, tau) => v + (t - v) * (1 - Math.exp(-dt / tau));
const mixv = (a, b, w) => a + (b - a) * w;

// everything that decides the pose of this moment
function pose(dt) {
  T += dt;
  const tp = tracker.p, faceOk = tracker.ok && !exporting;
  // camera samples are filtered when they arrive (~30 per second), not on every screen frame
  if (faceOk && tracker.seq !== camSeq) {
    const cdt = Math.min(0.2, Math.max(0.005, tracker.last / 1000 - camT)), mc = 0.3 + (10 - S.smooth) * 0.28;
    if (camW < 0.01) for (const k in OE) OE[k].reset();
    camSeq = tracker.seq; camT = tracker.last / 1000;
    cam.yaw = OE.yaw.filter(tp.yaw, cdt, mc, 1.2);
    cam.pitch = OE.pitch.filter(tp.pitch, cdt, mc, 1.2);
    cam.roll = OE.roll.filter(tp.roll * (S.roll ? -1 : 1), cdt, mc, 0.05);
    cam.eyeL = OE.eyeL.filter(tp.eyeL, cdt, 4, 1.2); cam.eyeR = OE.eyeR.filter(tp.eyeR, cdt, 4, 1.2);
  }
  // when the face is lost the camera fades out into the idle movement, and back in
  camW = Math.max(0, Math.min(1, camW + (faceOk ? dt / 0.5 : -dt / 0.9)));
  const w = camW * camW * (3 - 2 * camW);
  let r = idle.update(dt);
  if (mode === 'idle' && pointer && !exporting) {
    const y = Math.max(-1, Math.min(1, pointer.x * 2)), q = Math.max(-1, Math.min(1, pointer.y * 1.7));
    r = { yaw: y + (r.yaw - idle.pos.yaw), pitch: q + (r.pitch - idle.pos.pitch), roll: y * 5 + (r.roll - idle.pos.roll), lookX: y, lookY: q };
  }
  // the editor can hold any target; it still passes through the smoothing and the physics
  const fo = hook.force || {}, want = (k, v) => (fo[k] == null ? v : fo[k]);
  const f = mode === 'idle' ? 9 - S.smooth * 0.5 : 9, om = mixv(f, 38, w);
  const yaw = head.yaw.to(want('yaw', mixv(r.yaw, cam.yaw, w)), dt, om);
  const pitch = head.pitch.to(want('pitch', mixv(r.pitch, cam.pitch, w)), dt, om);
  const roll = head.roll.to(want('roll', mixv(r.roll, cam.roll, w)), dt, om * 0.85);
  // the eyes reach the new place before the head does
  const lead = (goal, now) => Math.max(-1, Math.min(1, (goal - now) * 1.8 + now * 0.35));
  const eyeX = head.eyeX.to(lead(want('yaw', mixv(r.lookX, yaw, w)), yaw), dt, 32);
  const eyeY = head.eyeY.to(lead(want('pitch', mixv(r.lookY, pitch, w)), pitch), dt, 32);

  // expressions fade in and out
  const ex = want('expr', expr);
  for (const k in EW) EW[k] = toward(EW[k], ex === k ? 1 : 0, dt, 0.085);
  blush = toward(blush, want('blush', $('c-blush').checked ? 1 : BLUSH[ex] || 0), dt, 0.13);
  // eyelids: camera, blink and expression together
  const bs = model && model.rig && model.rig.tune ? model.rig.tune.blinkSpeed : 1;
  const auto = w < 1 || S.autoblink ? blinker.update(dt, bs) * (S.autoblink ? 1 : 1 - w) : 0;
  const shut = Math.max(EW.happy, EW.joy, EW.squeeze), full = v => (v > 0.985 ? 1 : v);
  const lid = (c, side) => { const b = Math.max(full(shut), side === 'R' ? full(EW.wink) : 0, 0.48 * EW.sleepy, 0.16 * EW.cry, 0.1 * EW.soft, 0.26 * EW.blank, 0.12 * EW.puff, c * w); return b + (1 - b) * auto; };
  for (const [s, k] of [['L', 'eyeL'], ['R', 'eyeR']]) lids[s] = fo[k] == null ? lid(cam[k], s) : toward(lids[s], fo[k], dt, 0.03);
  // mouth: opens at once, closes a little slower
  const tm = want('mouth', S.mouth !== 'cam' ? audioLevel(dt) : tp.mouth * w);
  mouthS = toward(mouthS, tm, dt, S.mouth === 'audio' ? 0.012 : tm > mouthS ? 0.022 : 0.06);   // a file is already smooth
  smile = toward(smile, want('smile', tp.smile * w), dt, 0.1);
  const g = S.gain / 100;
  return {
    yaw: yaw * g, pitch: pitch * g, roll: roll * g * 0.85, eyeX, eyeY,
    eyeL: lids.L, eyeR: lids.R, mouth: mouthS, shape: want('shape', S.mouth === 'cam' && tp.mouthO && faceOk ? 'o' : null), smile,
    expr: ex, ex: EW, blush, breath: want('breath', S.breath ? breathing(T) : 0),
  };
}
// in, a short stop, a longer out; every breath is a little different
let bPhase = 0, bT = 0;
function breathing(t) {
  bPhase += Math.max(0, Math.min(0.1, t - bT)) / (3.7 + 0.5 * Math.sin(t * 0.13)); bT = t;
  const x = bPhase % 1;
  return x < 0.42 ? -Math.cos(Math.PI * x / 0.42) : x < 0.48 ? 1 : Math.cos(Math.PI * (x - 0.48) / 0.52);
}

// for the editor:  P = the pose drawn last; force = {yaw, pitch, roll, mouth, eyeL, expr, …} to hold targets (null = off);
//                  outputRect() = where the model is on the output canvas (rig x -> rect.x + x * rect.scale)
// for tests:       manual = true stops the clock; step(seconds, {final values}) draws one exact moment
let drawn = null;
const hook = window.__vugoke = {
  P: {}, force: null, fx, getModel: () => model, outputRect: () => drawn,
  manual: false, step: (dt, over) => tick(dt, over), setExpr,
};

function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  if (!hook.manual && !exporting) { tick(dt); if (audioEl && !audioEl.paused) drawWave(); }
  requestAnimationFrame(frame);
}
function tick(dt, over) {
  if (exporting) runMarks(exporting.t);
  else if (S.mouth === 'audio' && audioEl && !audioEl.paused) runMarks(audioEl.currentTime);
  fx.step(dt);
  for (const b of $('fxs').children) b.classList.toggle('on', !!fx.has(b.dataset.k));
  const F = hook.P = Object.assign(pose(dt), over);
  $('meter').style.width = (F.mouth * 100).toFixed(0) + '%';

  // background
  og.setTransform(1, 0, 0, 1, 0, 0);
  og.clearRect(0, 0, out.width, out.height);
  const W = out.width, H = out.height, face = faceAt(), cm = document.body.dataset.mode === 'rig' ? { z: 1, x: 0, y: 0 } : fx.camera(W, H, face);
  if (!cm.only) og.setTransform(cm.z, 0, 0, cm.z, cm.x, cm.y);
  const bgc = { green: '#00b140', blue: '#0047bb', magenta: '#ff00ff' }[S.bg];
  if (bgc) { og.fillStyle = bgc; og.fillRect(0, 0, out.width, out.height); }
  else if (S.bg === 'image' && bgImg) { const s = Math.max(out.width / bgImg.width, out.height / bgImg.height); og.drawImage(bgImg, (out.width - bgImg.width * s) / 2, (out.height - bgImg.height * s) / 2, bgImg.width * s, bgImg.height * s); }

  else if (S.bg === 'video' && bgVid && bgVid.readyState >= 2) { const a = bgVid.videoWidth, b = bgVid.videoHeight, s = Math.max(out.width / a, out.height / b); og.drawImage(bgVid, (out.width - a * s) / 2, (out.height - b * s) / 2, a * s, b * s); }
  og.setTransform(1, 0, 0, 1, 0, 0);

  if (model) {
    // v: the part of the model's own coordinates that its canvas shows (it can be larger than the model)
    const pl = (hook.zoom && hook.zoom(out, model)) || place(), v = model.view || { x: 0, y: 0, w: model.width, h: model.height };
    const fit0 = Math.min(H * 0.96 / model.height, W * 0.96 / model.width) * pl.s, fit = fit0 * cm.z;
    // enlarged pictures are drawn larger, not stretched (in steps, so the canvas is not rebuilt on every frame)
    if (model.setScale) model.setScale(cm.z === 1 ? fit : fit0 * Math.ceil(cm.z * 4) / 4);
    model.update(F, dt);
    model.render();
    const c = model.canvas, x = ((W - model.width * fit0) / 2 + pl.x * W) * cm.z + cm.x, y = (H + pl.y * H) * cm.z + cm.y;
    drawn = { x, y: y - model.height * fit, w: model.width * fit, h: model.height * fit, scale: fit };
    const same = Math.abs(c.height - v.h * fit) < 1;               // already the right size: copy pixel for pixel
    const w = same ? c.width : v.w * fit, h = same ? c.height : v.h * fit;
    og.imageSmoothingQuality = 'high';
    og.drawImage(c, Math.round(x + v.x * fit), Math.round(y - h), w, h);
  }
  if (document.body.dataset.mode !== 'rig') fx.draw(og, W, H, { x: face.x * cm.z + cm.x, y: face.y * cm.z + cm.y, r: face.r * cm.z }, S.bg === 'alpha');
}
// where the face stands on the output canvas before any camera effect
function faceAt() {
  if (!model) return { x: out.width / 2, y: out.height * 0.4, r: out.height * 0.15 };
  const pl = place(), fit = Math.min(out.height * 0.96 / model.height, out.width * 0.96 / model.width) * pl.s;
  const b = model.bounds ? model.bounds().face : { x: model.width * 0.36, y: model.height * 0.12, w: model.width * 0.28, h: model.height * 0.2 };
  return { x: (out.width - model.width * fit) / 2 + pl.x * out.width + (b.x + b.w / 2) * fit, y: out.height + pl.y * out.height + (b.y + b.h / 2 - model.height) * fit, r: Math.max(b.w, b.h) / 2 * fit };
}

// ---------- recording ----------
let rec = null, chunks = [], recStart = 0, recBlob = null, recExt = 'webm', timer = null;
function pickType() {
  const list = S.bg === 'alpha'
    ? ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    : ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  for (const m of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
function showResult(blob, ext, text) {
  if ($('pv').src) URL.revokeObjectURL($('pv').src);
  recBlob = blob; recExt = ext;
  $('pv').src = URL.createObjectURL(blob); $('pv').style.display = 'block'; $('b-save').style.display = 'flex'; $('rec-result').hidden = false;
  document.dispatchEvent(new Event('v:recorded'));
  status(`${text}(${(blob.size / 1048576).toFixed(1)}MB・${ext.toUpperCase()})。「動画を保存」で保存できます`);
}

// ---------- voice + picture -> one finished video ----------
let exporting = null;
$('b-export-video').addEventListener('click', async () => {
  if (exporting) { exporting.stop = true; return; }
  if (!voice || !model || (rec && rec.state === 'recording')) return;
  pauseAudio();
  const FPS = 30, withVideo = S.bg === 'video' && bgVid;
  const cfg = S.bg === 'alpha' ? null : await canExport(out.width, out.height, FPS);
  if (!cfg) {                                                  // transparent, or an older browser: play it once and record
    $('c-sync').checked = true; status('再生しながら録画します。声が終わると自動で止まります'); S.mouth = 'audio'; $('s-mouth').value = 'audio'; startRec(); return;
  }
  const start = withVideo ? delay : 0, seconds = withVideo && $('s-len').value === 'video' ? bgVid.duration : start + voice.duration + 0.4;
  const job = exporting = { t: -1, stop: false }, btn = $('b-export-video'), t0 = performance.now(), old = S.mouth;
  S.mouth = 'audio'; seekMarks(-0.01); fx.on.forEach(e => { e.t0 = fx.t - 1; });
  btn.textContent = 'やめる'; $('exp-bar').hidden = false; $('s-size').disabled = $('b-rec').disabled = true;
  try {
    let sound = null;
    if (withVideo && S.bgvol > 0) { try { sound = await actx.decodeAudioData(await bgFile.arrayBuffer()); } catch (e) { sound = null; } }   // a video without sound
    const mix = await mixdown([{ buffer: voiceBuf, gain: S.vol / 100, start }, { buffer: sound, gain: S.bgvol / 100, loop: true }], seconds);
    if (withVideo) bgVid.pause();
    try { wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; }
    const blob = await renderVideo({
      canvas: out, cfg, fps: FPS, seconds, mix, stopped: () => job.stop,
      draw: async (t, dt) => { job.t = t - start; if (withVideo) await seek(bgVid, Math.min(t % bgVid.duration, bgVid.duration - 0.01)); tick(dt); },
      progress: p => { $('exp-fill').style.width = p * 100 + '%'; const left = (performance.now() - t0) / 1000 * (1 - p) / Math.max(p, 1e-3); $('exp-note').textContent = `書き出し中 ${Math.floor(p * 100)}%` + (p > 0.03 ? `・残り約${left < 60 ? Math.ceil(left) + '秒' : Math.ceil(left / 60) + '分'}` : ''); },
    });
    if (blob) showResult(blob, 'mp4', '動画ができました'); else status('書き出しをやめました');
  } catch (e) { console.error(e); status('書き出せませんでした: ' + (e && e.message || e)); }
  finally {
    exporting = null; S.mouth = old; btn.textContent = '動画を書き出す'; $('exp-bar').hidden = true; $('exp-fill').style.width = 0; $('s-size').disabled = $('b-rec').disabled = false;
    $('exp-note').textContent = '声と映像を合わせた1本の動画ができます。大きさと背景は「録画」タブで変えられます。';
    if (wake) { wake.release().catch(() => {}); wake = null; }
    last = performance.now();
  }
});
let recBusy = false;
async function startRec() {
  if (recBusy || exporting) return; recBusy = true;
  try { await beginRec(); }
  catch (e) { rec = null; recEnded(); status('録画を始められませんでした: ' + (e && e.message || e)); }
  finally { recBusy = false; }
}
async function beginRec() {
  if (!window.MediaRecorder) { status('このブラウザは録画に対応していません(Chrome か Safari を使ってください)'); return; }
  const video = out.captureStream(30).getVideoTracks(), tracks = [...video];
  const withAudio = S.mouth === 'audio' && audioEl;
  if (withAudio) { await actx.resume(); tracks.push(...recDest.stream.getAudioTracks()); }
  const type = pickType(); recExt = type.includes('mp4') ? 'mp4' : 'webm';
  const bits = out.width * out.height > 2e6 ? 12e6 : 8e6;
  rec = new MediaRecorder(new MediaStream(tracks), type ? { mimeType: type, videoBitsPerSecond: bits } : undefined);
  chunks = [];
  const parts = chunks;
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  rec.onstop = () => {
    video.forEach(t => t.stop());                                  // the narration track is kept for the next recording
    recEnded();
    if (!parts.length) { status('録画できませんでした。もう一度お試しください'); return; }
    showResult(new Blob(parts, { type: type || 'video/webm' }), recExt, '録画できました');
  };
  rec.start(500); recStart = performance.now();
  if (withAudio && $('c-sync').checked) { playVoice(0); }
  $('s-size').disabled = true;
  $('b-rec').textContent = '録画を止める'; $('b-rec').classList.add('recording');
  $('badge').style.display = 'block';
  try { wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; }   // keep the phone awake
  clearInterval(timer); $('rec-time').textContent = '0:00';
  timer = setInterval(() => { const s = Math.floor((performance.now() - recStart) / 1000); $('rec-time').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 250);
}
let wake = null;
function recEnded() {
  $('b-rec').classList.remove('recording'); if (wake) { wake.release().catch(() => {}); wake = null; }
  clearInterval(timer); $('b-rec').textContent = '録画開始'; $('badge').style.display = 'none'; $('s-size').disabled = false;
}
function stopRec() {
  if (rec && rec.state !== 'inactive') rec.stop();
  recEnded();
  if ($('c-sync').checked) pauseAudio();
}
const toggleRec = () => (rec && rec.state === 'recording' ? stopRec() : startRec());
$('b-rec').addEventListener('click', toggleRec);
$('b-save').addEventListener('click', async () => {
  if (!recBlob) return;
  try { await saveFile(`vugoke_${stamp()}.${recExt}`, recBlob); status('保存しました'); }
  catch (e) { status(e && e.code === 'declined' ? '保存をやめました' : '保存できませんでした(' + (e && e.code || 'error') + ')'); }
});

// ---------- keys & clean view ----------
// a button pressed with the mouse gives the focus back, so Space means "record" again
addEventListener('click', e => { const b = e.detail > 0 && e.target.closest('button'); if (b) b.blur(); });
const toggleClean = () => document.body.classList.toggle('clean');
$('b-clean').addEventListener('click', toggleClean);
addEventListener('keydown', e => {
  if (e.repeat || e.target.tagName === 'SELECT' || /^(text|number|textarea)$/.test(e.target.type) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.getElementById('dlg-psd').classList.contains('open') || document.body.dataset.mode === 'rig') return;
  if (e.code === 'Space' && e.target.matches('button:focus-visible,video')) return;
  if (e.key >= '1' && e.key <= '8') userExpr(EXS[+e.key - 1][0]);
  else if (e.key === 'b' || e.key === 'B') $('c-blush').checked = !$('c-blush').checked;
  else if (e.key === 'r' || e.key === 'R') { tracker.calibrate(); status('今の顔の向きを「正面」にしました'); }
  else if (e.key === 'f' || e.key === 'F') toggleClean();
  else if (FX.some(x => x[2] === e.key.toUpperCase())) userFx(FX.find(x => x[2] === e.key.toUpperCase())[0]);
  else if (e.key === 'Escape') document.body.classList.remove('clean');
  else if (e.code === 'Space') { e.preventDefault(); toggleRec(); }
});

// ---------- start ----------
(async () => {
  applyTrackerOpts();
  requestAnimationFrame(frame);
  sample = await findSample();
  const lastM = await idbGet('lastModel');
  if (lastM && lastM.files && lastM.files.length) {
    const files = lastM.files.map(o => { const f = new File([o.blob], o.name); Object.defineProperty(f, 'webkitRelativePath', { value: o.path }); return f; });
    status('前回のモデルを読み込み中…');
    await openFiles(files, { remember: false, roles: lastM.roles });
    if (!model) await loadDefault();
  } else await loadDefault();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.claude) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
