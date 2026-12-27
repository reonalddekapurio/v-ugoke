// Tabs, background swatches and the 撮影 / モデル調整 switch.
const $ = id => document.getElementById(id);
const TABS = ['move', 'rec', 'model'];
export function showTab(k) {
  for (const t of TABS) { $('t-' + t).setAttribute('aria-selected', t === k); $('t-' + t).tabIndex = t === k ? 0 : -1; $('p-' + t).hidden = t !== k; }
}
export function initUI({ onMode }) {
  TABS.forEach((t, i) => {
    $('t-' + t).addEventListener('click', () => showTab(t));
    $('t-' + t).addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
      const n = TABS[(i + d + TABS.length) % TABS.length]; showTab(n); $('t-' + n).focus();
    });
  });
  showTab('move');
  const sel = $('s-bg'), mark = () => { for (const b of $('sws').children) b.setAttribute('aria-pressed', b.dataset.v === sel.value); };
  $('sws').addEventListener('click', e => { const b = e.target.closest('.sw'); if (!b) return; sel.value = b.dataset.v; sel.dispatchEvent(new Event('change')); });
  sel.addEventListener('change', mark); mark();
  const mode = m => {
    document.body.dataset.mode = m;
    $('m-studio').setAttribute('aria-pressed', m === 'studio'); $('m-rig').setAttribute('aria-pressed', m === 'rig');
    $('studio').hidden = m !== 'studio'; $('rig').hidden = m !== 'rig';
    $('hint').textContent = m === 'rig' ? '色の点をドラッグして骨組みを合わせる' : 'ドラッグで移動・ホイールで拡大';
    onMode(m);
  };
  $('m-studio').addEventListener('click', () => mode('studio'));
  $('m-rig').addEventListener('click', () => mode('rig'));
}
