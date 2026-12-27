// Vうごけ — V撮影スタジオ (main)
import { Tracker } from './tracker.js';
import { PngEngine, resolveRig, exportRigZip } from './engines/png.js';
import { readPsd, autoAssign, askMapping, buildRig } from './engines/psd.js';
import { Live2DEngine } from './engines/live2d.js';
import { VrmEngine } from './engines/vrm.js';
import { loadSettings, saveSettings, idbGet, idbSet, saveFile, stamp, withPaths, unzipToFiles } from './util.js';

const $ = id => document.getElementById(id);
const out = $('out'), og = out.getContext('2d');
const status = t => { $('status').textContent = t; };

// ---------- settings ----------
const S = Object.assign({
  gain: 100, smooth: 5, eye: 5, mouthSens: 5, mirror: true, roll: false, autoblink: false, breath: true, camview: false,
  size: '1920x1080', bg: 'green', mouth: 'cam', place: {},
}, loadSettings());
const persist = () => saveSettings(S);

// ---------- expressions ----------
const EXS = [['normal', 'ふつう'], ['happy', 'にっこり'], ['smug', 'ドヤ'], ['surprised', '驚き'], ['annoyed', 'むっ'], ['sweat', '汗'], ['sparkle', 'キラキラ'], ['sleepy', '眠い']];
let expr = 'normal';
$('ex').innerHTML = EXS.map(([k, n], i) => `<button class="btn${i ? '' : ' on'}" data-e="${k}" title="キー ${i + 1}">${n}</button>`).join('');
$('ex').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setExpr(b.dataset.e); });
function setExpr(k) { expr = k; for (const b of $('ex').children) b.classList.toggle('on', b.dataset.e === k); }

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
$('s-bg').value = S.bg === 'image' ? 'green' : S.bg;
S.bg = $('s-bg').value;
$('s-bg').addEventListener('change', e => { S.bg = e.target.value; $('f-bg').style.display = S.bg === 'image' ? 'block' : 'none'; if (S.bg !== 'image') persist(); });
$('f-bg').addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; const im = new Image(); im.onload = () => { bgImg = im; }; im.src = URL.createObjectURL(f); });

// ---------- camera ----------
let mode = 'idle', pointer = null;
$('b-cam').addEventListener('click', async () => {
  if (tracker.running) { tracker.stop(); $('cam').style.display = 'none'; $('b-cam').textContent = 'カメラで動かす'; status('カメラを止めました'); return; }
  status('カメラを準備中…(初回は数秒かかります)');
  try {
    await tracker.start();
    mode = 'cam'; $('b-idle').classList.remove('on');
    $('b-cam').textContent = 'カメラを止める';
    $('cam').style.display = S.camview ? 'block' : 'none';
    status('カメラで動かしています。正面を向いて R を押すと、まっすぐの位置を合わせられます');
  } catch (e) {
    if (e && e.code === 'nolib') status('顔の読み取りの部品を読み込めませんでした。「カメラなし」で動かせます');
    else if (e && e.name === 'NotFoundError') status('カメラが見つかりません。「カメラなし」で動かせます');
    else status('カメラを使えませんでした。ブラウザでカメラを許可して、もう一度押してください');
  }
});
$('b-idle').addEventListener('click', () => {
  if (tracker.running) { tracker.stop(); $('cam').style.display = 'none'; $('b-cam').textContent = 'カメラで動かす'; }
  mode = 'idle'; $('b-idle').classList.add('on');
  status('カメラなし:撮影画面の上でマウスを動かすと、その方向を見ます');
});
$('b-calib').addEventListener('click', () => { tracker.calibrate(); status('今の顔の向きを「正面」にしました'); });

// ---------- placing the model (drag / wheel) ----------
const stage = $('stage');
let model = null, modelKey = 'koyuki';
const place = () => (S.place[modelKey] = S.place[modelKey] || { x: 0, y: 0, s: 1 });
let drag = null;
out.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, p: { ...place() } }; out.setPointerCapture(e.pointerId); });
out.addEventListener('pointermove', e => {
  const r = out.getBoundingClientRect();
  pointer = { x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.4 };
  if (!drag) return;
  const k = out.width / r.width, pl = place();
  pl.x = drag.p.x + (e.clientX - drag.x) * k / out.width;
  pl.y = drag.p.y + (e.clientY - drag.y) * k / out.height;
});
out.addEventListener('pointerup', () => { if (drag) { drag = null; persist(); } });
out.addEventListener('pointerleave', () => { pointer = null; });
out.addEventListener('wheel', e => { e.preventDefault(); const pl = place(); pl.s = Math.max(0.2, Math.min(5, pl.s * Math.exp(-e.deltaY * 0.0015))); persist(); }, { passive: false });
$('b-pos').addEventListener('click', () => { S.place[modelKey] = { x: 0, y: 0, s: 1 }; persist(); });

// ---------- audio (file / mic) ----------
let actx = null, analyser = null, recDest = null, abuf = null, aPeak = 0.04, audioEl = null, micStream = null;
function ensureAudio() {
  if (actx) return;
  actx = new (window.AudioContext || window.webkitAudioContext)();
  analyser = actx.createAnalyser(); analyser.fftSize = 1024;
  recDest = actx.createMediaStreamDestination();
  abuf = new Float32Array(analyser.fftSize);
}
$('s-mouth').value = S.mouth === 'audio' ? 'cam' : S.mouth;
S.mouth = $('s-mouth').value;
$('s-mouth').addEventListener('change', async e => {
  S.mouth = e.target.value; persist();
  $('audio-ui').style.display = S.mouth === 'audio' ? 'block' : 'none';
  if (S.mouth === 'mic') {
    try {
      ensureAudio(); await actx.resume();
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      actx.createMediaStreamSource(micStream).connect(analyser);
      status('マイクの声で口が動きます');
    } catch (err) { status('マイクを使えませんでした'); }
  }
});
$('f-audio').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return;
  ensureAudio();
  if (audioEl) audioEl.pause();
  audioEl = new Audio(URL.createObjectURL(f));
  const src = actx.createMediaElementSource(audioEl);
  src.connect(analyser); src.connect(actx.destination); src.connect(recDest);
  aPeak = 0.04;
  audioEl.addEventListener('ended', () => { $('b-play').textContent = '▶ 再生'; });
  $('b-play').disabled = false;
  status('音声を読み込みました: ' + f.name.slice(0, 50));
});
$('b-play').addEventListener('click', async () => {
  if (!audioEl) return; await actx.resume();
  if (audioEl.paused) { if (audioEl.ended) audioEl.currentTime = 0; await audioEl.play().catch(() => {}); $('b-play').textContent = '■ 停止'; }
  else { audioEl.pause(); $('b-play').textContent = '▶ 再生'; }
});
function audioLevel() {
  if (!analyser) return 0;
  const live = (S.mouth === 'audio' && audioEl && !audioEl.paused) || (S.mouth === 'mic' && micStream);
  if (!live) return 0;
  analyser.getFloatTimeDomainData(abuf);
  let s = 0; for (const v of abuf) s += v * v;
  const rms = Math.sqrt(s / abuf.length);
  aPeak = Math.max(aPeak * 0.998, rms, 0.01);
  const x = rms / aPeak;
  const gate = 0.1 + (10 - S.mouthSens) * 0.02;
  return Math.max(0, Math.min(1, (x - gate) / 0.7));
}

// ---------- model loading ----------
const setModelName = n => { $('model-name').textContent = 'モデル: ' + n; };
async function useEngine(engine, key, kindLabel) {
  if (model) model.dispose();
  model = engine; modelKey = key;
  setModelName(`${engine.name}(${kindLabel})`);
  const ex = engine.expressions ? engine.expressions() : [];
  $('model-ex-wrap').style.display = ex.length ? 'block' : 'none';
  $('model-ex').innerHTML = '';
  for (const n of ex) {
    const b = document.createElement('button'); b.className = 'btn small'; b.textContent = n;
    b.addEventListener('click', () => engine.setModelExpression(n));
    $('model-ex').appendChild(b);
  }
  $('b-export').disabled = engine.kind !== 'png';
}

async function loadDefault() {
  status('コユキを読み込み中…');
  const base = new URL('../models/koyuki/', import.meta.url);
  const rig = await (await fetch(new URL('rig.json', base))).json();
  await resolveRig(rig, n => fetch(new URL(n, base)).then(r => { if (!r.ok) throw new Error(n); return r.blob(); }));
  const e = new PngEngine(); e.load(rig);
  await useEngine(e, 'koyuki', 'PNGパーツ');
  status('準備OK。「カメラで動かす」を押すと、顔の動きに合わせて動きます');
}

async function openFiles(list, { remember = true, roles = null } = {}) {
  let files = withPaths([...list]);
  try {
    const zip = files.find(f => /\.zip$/i.test(f.name));
    if (zip && files.length === 1) files = await unzipToFiles(zip);
    const vrm = files.find(f => /\.vrm$/i.test(f.name));
    const psd = files.find(f => /\.psd$/i.test(f.name));
    const l2d = files.find(f => /\.model3\.json$/i.test(f.name));
    const rigf = files.find(f => /(^|\/)rig\.json$/i.test(f.webkitRelativePath || f.name));
    if (vrm) {
      status('VRMを読み込み中…');
      const e = new VrmEngine(); await e.load(vrm);
      await useEngine(e, 'vrm:' + vrm.name, 'VRM');
    } else if (psd) {
      status('PSDを読み込み中…(大きいファイルは少し時間がかかります)');
      const doc = autoAssign(await readPsd(psd));
      if (roles && roles.length === doc.layers.length) doc.layers.forEach((l, i) => { l.role = roles[i]; });
      else {
        status('パーツの割り当てを確認してください');
        const ok = await askMapping(doc);
        if (!ok) { status('PSDの読み込みをやめました'); return; }
      }
      const rig = buildRig(doc);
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
      status('対応していないファイルです(.vrm / .psd / Live2Dのフォルダ / rig.json)');
      return;
    }
    status('読み込みました。ドラッグで位置、ホイールで大きさを変えられます');
    if (remember) idbSet('lastModel', { files: files.map(f => ({ name: f.name, path: f.webkitRelativePath || f.name, blob: f })), roles });
  } catch (err) {
    console.error(err);
    if (err && err.code === 'nocore') status('Live2Dを使うには、右の「Cubism Core を入れる」で live2dcubismcore.min.js を入れてください');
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

$('b-export').addEventListener('click', async () => {
  if (!model || model.kind !== 'png') return;
  try { await saveFile(`${model.name || 'model'}_rig.zip`, await exportRigZip(model.rig)); status('モデルをzipで保存しました'); }
  catch (e) { status('保存できませんでした'); }
});

// ---------- main loop ----------
const P = { yaw: 0, pitch: 0, roll: 0, eyeL: 0, eyeR: 0, mouth: 0, shape: null, smile: 0, expr: 'normal', blush: 0, breath: 0 };
let last = performance.now(), blinkT = 2, blinkI = -1, happyLid = 0, blush = 0, mouthS = 0;
const BLINK = [0.4, 0.8, 1, 1, 0.9, 0.7, 0.5, 0.3, 0.1];

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const t = now / 1000;
  const tp = tracker.p, faceOk = tracker.ok;
  // targets
  let ty, tpi, tr, teL = 0, teR = 0, tm = 0, tsm = 0, shape = null;
  if (faceOk) { ty = tp.yaw; tpi = tp.pitch; tr = tp.roll * (S.roll ? -1 : 1); teL = tp.eyeL; teR = tp.eyeR; tm = tp.mouth; tsm = tp.smile; shape = tp.mouthO ? 'o' : null; }
  else if (pointer && mode === 'idle') { ty = pointer.x * 2; tpi = pointer.y * 1.2; tr = -pointer.x * 5; }
  else { ty = 0.3 * Math.sin(t / 3.3) + 0.1 * Math.sin(t / 1.7); tpi = 0.12 * Math.sin(t / 4.1); tr = 2 * Math.sin(t / 5.7); }
  if (S.mouth !== 'cam') { tm = audioLevel(); shape = null; }
  else if (!faceOk) tm = 0;
  // auto blink
  let auto = 0;
  if (!faceOk || S.autoblink) {
    blinkT -= dt;
    if (blinkT <= 0 && blinkI < 0) { blinkI = 0; blinkT = 2.5 + Math.random() * 3.5; }
    if (blinkI >= 0) { auto = BLINK[Math.floor(blinkI)] || 0; blinkI += dt * 30; if (blinkI >= BLINK.length) blinkI = -1; }
  }
  // smoothing (frame-rate independent)
  const a = 1 - Math.pow(1 - 1 / (1 + S.smooth * 0.9), dt * 60);
  const ae = Math.min(1, a * 2.2);
  P.yaw += (ty - P.yaw) * a; P.pitch += (tpi - P.pitch) * a; P.roll += (tr - P.roll) * a;
  P.eyeL += (teL - P.eyeL) * ae; P.eyeR += (teR - P.eyeR) * ae;
  mouthS += (tm - mouthS) * Math.min(1, ae * 1.3);
  P.smile += (tsm - P.smile) * a;
  // expressions
  const happy = expr === 'happy';
  happyLid = happy ? Math.min(1, happyLid + dt * 4) : Math.max(0, happyLid - dt * 3);
  blush = (happy || $('c-blush').checked) ? Math.min(1, blush + dt * 4) : Math.max(0, blush - dt * 4);
  const sleepy = expr === 'sleepy' ? 0.5 : 0;
  const g = S.gain / 100;
  const F = {
    yaw: P.yaw * g, pitch: P.pitch * g, roll: P.roll * g * 0.8,
    eyeL: Math.min(1, Math.max(P.eyeL, auto, happyLid, sleepy)), eyeR: Math.min(1, Math.max(P.eyeR, auto, happyLid, sleepy)),
    mouth: mouthS, shape, smile: P.smile, expr, blush,
    breath: S.breath ? Math.sin(t * 2 * Math.PI / 3.6) : 0,
  };
  $('meter').style.width = (mouthS * 100).toFixed(0) + '%';

  // background
  og.setTransform(1, 0, 0, 1, 0, 0);
  og.clearRect(0, 0, out.width, out.height);
  const bgc = { green: '#00b140', blue: '#0047bb', magenta: '#ff00ff' }[S.bg];
  if (bgc) { og.fillStyle = bgc; og.fillRect(0, 0, out.width, out.height); }
  else if (S.bg === 'image' && bgImg) { const s = Math.max(out.width / bgImg.width, out.height / bgImg.height); og.drawImage(bgImg, (out.width - bgImg.width * s) / 2, (out.height - bgImg.height * s) / 2, bgImg.width * s, bgImg.height * s); }

  if (model) {
    model.update(F, dt);
    model.render();
    const c = model.canvas, pl = place();
    const fit = Math.min(out.height * 0.96 / c.height, out.width * 0.96 / c.width) * pl.s;
    const w = c.width * fit, h = c.height * fit;
    const x = (out.width - w) / 2 + pl.x * out.width, y = out.height - h + pl.y * out.height;
    og.drawImage(c, x, y, w, h);
  }
  requestAnimationFrame(frame);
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
async function startRec() {
  if (!window.MediaRecorder) { status('このブラウザは録画に対応していません(Chrome か Safari を使ってください)'); return; }
  const tracks = [...out.captureStream(30).getVideoTracks()];
  const withAudio = S.mouth === 'audio' && audioEl;
  if (withAudio) { await actx.resume(); tracks.push(...recDest.stream.getAudioTracks()); }
  const type = pickType(); recExt = type.includes('mp4') ? 'mp4' : 'webm';
  const bits = out.width * out.height > 2e6 ? 12e6 : 8e6;
  rec = new MediaRecorder(new MediaStream(tracks), type ? { mimeType: type, videoBitsPerSecond: bits } : undefined);
  chunks = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    recBlob = new Blob(chunks, { type: type || 'video/webm' });
    $('pv').src = URL.createObjectURL(recBlob); $('pv').style.display = 'block'; $('b-save').style.display = 'block';
    status(`録画できました(${(recBlob.size / 1048576).toFixed(1)}MB・${recExt.toUpperCase()})。「動画を保存」で保存できます`);
  };
  rec.start(500); recStart = performance.now();
  if (withAudio && $('c-sync').checked) { audioEl.currentTime = 0; audioEl.play().catch(() => {}); $('b-play').textContent = '■ 停止'; }
  $('b-rec').textContent = '■ 録画停止'; $('badge').style.display = 'block';
  timer = setInterval(() => { const s = Math.floor((performance.now() - recStart) / 1000); $('rec-time').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 250);
}
function stopRec() {
  if (rec && rec.state !== 'inactive') rec.stop();
  clearInterval(timer); $('b-rec').textContent = '● 録画開始'; $('badge').style.display = 'none';
  if (audioEl && !audioEl.paused && $('c-sync').checked) { audioEl.pause(); $('b-play').textContent = '▶ 再生'; }
}
const toggleRec = () => (rec && rec.state === 'recording' ? stopRec() : startRec());
$('b-rec').addEventListener('click', toggleRec);
$('b-save').addEventListener('click', async () => {
  if (!recBlob) return;
  try { await saveFile(`vugoke_${stamp()}.${recExt}`, recBlob); status('保存しました'); }
  catch (e) { status(e && e.code === 'declined' ? '保存をやめました' : '保存できませんでした(' + (e && e.code || 'error') + ')'); }
});

// ---------- keys & clean view ----------
const toggleClean = () => document.body.classList.toggle('clean');
$('b-clean').addEventListener('click', toggleClean);
addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.getElementById('dlg-psd').classList.contains('open')) return;
  if (e.key >= '1' && e.key <= '8') setExpr(EXS[+e.key - 1][0]);
  else if (e.key === 'b' || e.key === 'B') $('c-blush').checked = !$('c-blush').checked;
  else if (e.key === 'r' || e.key === 'R') { tracker.calibrate(); status('今の顔の向きを「正面」にしました'); }
  else if (e.key === 'f' || e.key === 'F') toggleClean();
  else if (e.key === 'Escape') document.body.classList.remove('clean');
  else if (e.code === 'Space') { e.preventDefault(); toggleRec(); }
});

// ---------- start ----------
(async () => {
  applyTrackerOpts();
  requestAnimationFrame(frame);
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
