// English text -> the sound symbols the voice understands.
// A port of the rules of misaki (hexgrad, Apache-2.0) with its dictionaries, without the grammar tagger: a few cue words decide noun or verb.
// Added here: Japanese names written in Roman letters are read the Japanese way.
const VOWELS = new Set('AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ'), CONS = new Set('bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ'), TAUS = new Set('AIOWYiuæɑəɛɪɹʊʌ');
const P1 = 'ˈ', P2 = 'ˌ', has = (s, set) => [...s].some(c => set.has(c));

function restress(ps) {                                       // a stress mark stands right before its vowel
  const a = [...ps].map((c, i) => [i, c]);
  a.forEach(([i, c], k) => { if (c === P1 || c === P2) { let j = k; while (j < a.length && !VOWELS.has(a[j][1])) j++; a[k][0] = j - 0.5; } });
  return a.sort((x, y) => x[0] - y[0]).map(x => x[1]).join('');
}
function stressTo(ps, s) {
  if (s == null || !ps) return ps;
  const p = ps.includes(P1), q = ps.includes(P2);
  if (s < -1) return ps.replaceAll(P1, '').replaceAll(P2, '');
  if (s === -1 || (s <= 0 && s >= -0.5 && p)) return ps.replaceAll(P2, '').replaceAll(P1, P2);
  if (s >= 0 && s <= 1 && !p && !q) return has(ps, VOWELS) ? restress(P2 + ps) : ps;
  if (s >= 1 && !p && q) return ps.replaceAll(P2, P1);
  if (s > 1 && !p && !q) return has(ps, VOWELS) ? restress(P1 + ps) : ps;
  return ps;
}

// ---------- Japanese names ----------
// places and words that English dictionaries read wrongly or not at all
const JAPANESE = new Set(('gifu hida takayama shirakawa shirakawago furukawa gujo hachiman gero seki mino minokamo ogaki ena nakatsugawa tajimi toki magome tsumago kiso shinhotaka okuhida hirayu sekigahara yoro ibi '
  + 'aichi nagoya inuyama tokoname asuke korankei okazaki toyota toyohashi gamagori seto arimatsu meijo osu sakae atsuta chita ise toba matsusaka kanazawa matsumoto nagano nikko kamakura hakone izumo '
  + 'sake miso ramen udon soba onsen ryokan izakaya matcha mochi dango gohei goheimochi keichan wagyu bento taiyaki tebasaki hitsumabushi kishimen tenmusu ohagi sansai ayu ukai gassho gasshozukuri zukuri sarubobo noren tatami torii matsuri odori haiku kawaii oishii arigato konnichiwa itadakimasu').split(' '));
const KANA = { sh: 'ʃ', ch: 'ʧ', ts: 'ts', j: 'ʤ', g: 'ɡ', r: 'ɹ', y: 'j', ky: 'kj', gy: 'ɡj', ry: 'ɹj', hy: 'hj', ny: 'nj', my: 'mj', by: 'bj', py: 'pj' };
export function romaji(word) {
  const w = word.toLowerCase().replace(/[āâ]/g, 'a').replace(/[ōô]/g, 'o').replace(/[ūû]/g, 'u').replace(/ē/g, 'e').replace(/ī/g, 'i').replace(/m(?=[bp])/g, 'n');
  const S = []; let r = w;
  while (r) {
    let m;
    if ((m = /^(kk|pp|tt|ss|cc|tc)(?=[kpstch])/.exec(r))) { r = r.slice(1); continue; }
    if ((m = /^n(?![aiueoy])'?/.exec(r)) && S.length) { S[S.length - 1][2] += 'n'; r = r.slice(m[0].length); continue; }
    m = /^(sh|ch|ts|[kgrhnmbp]y|[kgsztdnhfbpmyrwj])?(ou|oo|uu|ei|ai|[aiueo])/.exec(r);
    if (!m || (m[1] || '').length === 0 && S.length && /^[aiueo]{3}/.test(r)) return null;
    S.push([KANA[m[1]] || m[1] || '', m[2], '']); r = r.slice(m[0].length);
  }
  if (!S.length) return null;
  const n = S.length, main = n < 2 ? 0 : n - 2;
  return S.map(([c, v, e], i) => {
    const strong = i === main || n > 3 && i === (main > 2 ? 0 : main - 2);
    const V = { a: strong ? 'ɑ' : 'ə', i: 'i', u: 'u', e: i === n - 1 ? 'A' : 'ɛ', o: 'O', ou: 'O', oo: 'O', uu: 'u', ei: 'A', ai: 'I' }[v];
    return c + (i === main ? P1 : strong ? P2 : '') + V + e;
  }).join('');
}
// a last resort for words nobody knows: letters to sounds, roughly
const RULES = [['tion$', 'ʃən'], ['ough', 'ʌf'], ['igh', 'I'], ['eigh', 'A'], ['tch', 'ʧ'], ['ch', 'ʧ'], ['sh', 'ʃ'], ['th', 'θ'], ['ph', 'f'], ['wh', 'w'], ['ck', 'k'], ['ng', 'ŋ'], ['qu', 'kw'], ['ee|ea|ie', 'i'], ['oo', 'u'], ['ou|ow', 'W'], ['oi|oy', 'Y'], ['ai|ay|ei|ey', 'A'], ['au|aw', 'ɔ'], ['ar', 'ɑɹ'], ['or', 'ɔɹ'], ['er|ir|ur', 'əɹ'], ['oa', 'O'],
  ['a(?=[^aeiou]e$)', 'A'], ['i(?=[^aeiou]e$)', 'I'], ['o(?=[^aeiou]e$)', 'O'], ['u(?=[^aeiou]e$)', 'u'], ['e$', ''], ['y$', 'i'], ['c(?=[eiy])', 's'], ['([bcdfgklmnprstvz])\\1', '='], ['a', 'æ'], ['e', 'ɛ'], ['i', 'ɪ'], ['o', 'ɑ'], ['u', 'ʌ'], ['y', 'j'], ['c', 'k'], ['g', 'ɡ'], ['j', 'ʤ'], ['q', 'k'], ['r', 'ɹ'], ['x', 'ks']];
function guess(word) {
  let i = 0, out = ''; const w = word.toLowerCase().replace(/[^a-z]/g, '');
  while (i < w.length) {
    let hit = null;
    for (const [p, s] of RULES) { const m = new RegExp(p, 'y'); m.lastIndex = i; const k = m.exec(w); if (k) { hit = [k[0].length, s === '=' ? guess1(k[0][0]) : s]; break; } }
    if (!hit) hit = [1, w[i]]; out += hit[1]; i += hit[0];
  }
  return has(out, VOWELS) ? restress(P1 + out) : out;
}
const guess1 = c => ({ c: 'k', g: 'ɡ', r: 'ɹ' }[c] || c);

// ---------- numbers ----------
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function spell(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + spell(n % 100) : '');
  for (const [v, w] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]) if (n >= v) return spell(Math.floor(n / v)) + ' ' + w + (n % v ? ' ' + spell(n % v) : '');
}
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const ordinal = n => spell(n).replace(/\w+$/, w => ORD[w] || (w.endsWith('y') ? w.slice(0, -1) + 'ieth' : w + 'th'));
const year = n => (n % 1000 < 10 ? spell(n) : spell(Math.floor(n / 100)) + ' ' + (n % 100 ? (n % 100 < 10 ? 'oh ' : '') + spell(n % 100) : 'hundred'));
const MONEY = { '$': ['dollar', 'dollars'], '¥': ['yen', 'yen'], '￥': ['yen', 'yen'], '€': ['euro', 'euros'], '£': ['pound', 'pounds'] };
function plain(text) {
  const num = s => { const [a, b] = s.replace(/,/g, '').split('.'); return (+a > 999999999999 ? [...a].map(d => ONES[d]).join(' ') : spell(+a)) + (b ? ' point ' + [...b].map(d => ONES[d]).join(' ') : ''); };
  return text.normalize('NFKC').replace(/[‘’`]/g, "'").replace(/\.{2,}|。/g, '…').replace(/\s*[–—]\s*|\s+-+\s+/g, ' — ').replace(/["“”]([^"“”]*)["“”]/g, '“$1”')
    .replace(/([$¥￥€£])\s?(\d[\d,]*(?:\.\d+)?)/g, (_, c, n) => (c === '$' && /\.\d\d$/.test(n) ? num(n.split('.')[0]) + ' dollars and ' + spell(+n.split('.')[1]) + ' cents' : num(n) + ' ' + MONEY[c][n === '1' ? 0 : 1]))
    .replace(/\b(\d{1,2}):(\d\d)\b/g, (_, h, m) => spell(+h) + (m === '00' ? '' : ' ' + (+m < 10 ? 'oh ' : '') + spell(+m)))
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, (_, n) => ordinal(+n)).replace(/\b(1[1-9]|20)\d\d\b(?!,\d|\.\d|\s*(?:yen|dollars|meters|metres|people|years|km|m)\b)/g, m => year(+m))
    .replace(/(\d[\d,]*(?:\.\d+)?)\s?°\s?C\b/g, (_, n) => num(n) + ' degrees').replace(/(\d)\s?km\b/g, '$1 kilometers').replace(/(\d)\s?m\b/g, '$1 meters').replace(/(\d)\s?kg\b/g, '$1 kilograms')
    .replace(/\d[\d,]*(?:\.\d+)?/g, m => num(m.replace(/,$/, '')) + (m.endsWith(',') ? ',' : '')).replace(/%/g, ' percent').replace(/&/g, ' and ').replace(/\+/g, ' plus ').replace(/@/g, ' at ');
}

export class G2P {
  constructor(dict, british) {
    this.british = british;
    const grow = d => { const e = {}; for (const k in d) { if (k.length < 2) continue; const l = k.toLowerCase(), c = l[0].toUpperCase() + l.slice(1); if (k === l) { if (k !== c) e[c] = d[k]; } else if (k === c) e[l] = d[k]; } return new Map(Object.entries({ ...e, ...d })); };
    this.gold = grow(dict.gold); this.silver = grow(dict.silver);
  }
  known(w) { return this.gold.has(w) || this.silver.has(w) || /^[A-Za-z]$/.test(w) || w === w.toUpperCase() && this.gold.has(w.toLowerCase()); }
  letters(w) { const s = [...w].filter(c => /[a-z]/i.test(c)).map(c => this.gold.get(c.toUpperCase())); const p = stressTo(s.join(''), 0), i = p.lastIndexOf(P2); return i < 0 ? p : p.slice(0, i) + P1 + p.slice(i + 1); }
  look(w, tag, stress, ctx) {
    if (w === w.toUpperCase() && !this.gold.has(w)) { if (w.length > 1 && w.length < 5 && !this.gold.has(w.toLowerCase())) return this.letters(w); w = w.toLowerCase(); }
    let p = this.gold.get(w) ?? this.silver.get(w);
    if (w.toLowerCase() === 'live' && tag !== 'NOUN') tag = 'VERB';
    if (p && typeof p === 'object') p = ctx && ctx.vowel === null && 'None' in p ? p.None : p[tag] || p.DEFAULT;
    return p == null ? null : stressTo(p, stress);
  }
  _s(s) { return 'ptkfθ'.includes(s.at(-1)) ? s + 's' : 'szʃʒʧʤ'.includes(s.at(-1)) ? s + (this.british ? 'ɪ' : 'ᵻ') + 'z' : s + 'z'; }
  _ed(s) { const e = this.british ? 'ɪ' : 'ᵻ', c = s.at(-1); return 'pkfθʃsʧ'.includes(c) ? s + 't' : c === 'd' ? s + e + 'd' : c !== 't' ? s + 'd' : !this.british && TAUS.has(s.at(-2)) ? s.slice(0, -1) + 'ɾᵻd' : s + e + 'd'; }
  _ing(s) { return !this.british && s.at(-1) === 't' && TAUS.has(s.at(-2)) ? s.slice(0, -1) + 'ɾɪŋ' : s + 'ɪŋ'; }
  word(w, tag, stress, ctx) {
    const l = w.toLowerCase();
    if (l === 'a') return 'ɐ'; if (l === 'an') return 'ɐn'; if (w === 'I') return P2 + 'I';
    if (l === 'am') return ctx.vowel === null || w !== 'am' ? this.gold.get('am') : 'ɐm';
    if (l === 'to') return ctx.vowel === null ? this.gold.get('to') : ctx.vowel ? 'tʊ' : 'tə';
    if (l === 'the') return ctx.vowel ? 'ði' : 'ðə';
    if (l === 'used') return this.gold.get('used')[ctx.to ? 'VBD' : 'DEFAULT'];
    if (/^([A-Za-z]\.){2,}$/.test(w + '.')) return this.letters(w);
    if (this.known(w)) return this.look(w, tag, stress, ctx);
    if (w.endsWith("'") && this.known(w.slice(0, -1))) return this.look(w.slice(0, -1), tag, stress, ctx);
    const stem = (list, f, st = stress) => { for (const s of list) if (s && s.length > 1 && this.known(s)) { const p = this.look(s, tag, st, ctx); if (p) return f.call(this, p); } return null; };
    let p = null;
    if (/s$/.test(l) && !/ss$/.test(l)) p = stem([w.slice(0, -1), /('s|es)$/.test(l) && w.slice(0, -2), /ies$/.test(l) && w.length > 4 && w.slice(0, -3) + 'y'], this._s);
    if (!p && /'(ll|ve|re|d)$/.test(l)) { const [a, b] = w.split("'"), x = this.known(a) && this.look(a, null, stress, ctx); if (x) p = x + { ll: 'əl', ve: 'əv', re: 'əɹ', d: 'd' }[b.toLowerCase()]; }
    if (!p && /d$/.test(l)) p = stem([!/dd$/.test(l) && w.slice(0, -1), /[^e]ed$/.test(l) && w.slice(0, -2), /(.)\1ed$/.test(l) && w.slice(0, -3)], this._ed);
    if (!p && /ing$/.test(l)) p = stem([w.slice(0, -3), w.slice(0, -3) + 'e', /([bcdgklmnprstvxz])\1ing$|cking$/.test(l) && w.slice(0, -4)], this._ing, stress == null ? 0.5 : stress);
    return p;
  }
  // own: Map(lower-case word -> reading in Roman letters, or /symbols/)
  run(text, own = new Map()) {
    const unsure = new Set(), T = plain(text).match(/[A-Za-zÀ-ɏ]+(?:'[A-Za-z]+)*'?(?:-(?=[A-Za-z]))?|[;:,.!?—…“”()]|\s+/g) || [], out = new Array(T.length).fill('');
    let ctx = { vowel: null, to: false };
    const before = i => { for (let j = i - 1; j >= 0; j--) if (!/^\s+$/.test(T[j])) return T[j].toLowerCase(); return ''; };
    for (let i = T.length - 1; i >= 0; i--) {
      const t = T[i]; let p = t;
      if (/^\s+$/.test(t)) { out[i] = ' '; continue; }
      if (/^[A-Za-zÀ-ɏ]/.test(t)) {
        const w = t.replace(/-$/, ''), base = w.replace(/'s?$/i, '').toLowerCase(), poss = /'s$/i.test(w), mine = own.get(w.toLowerCase()) ?? own.get(base);
        const stress = w === w.toLowerCase() ? null : w.length > 1 && w === w.toUpperCase() ? 2 : 0.5, prev = before(i);
        const tag = /^(to|will|can|could|would|should|must|may|might|don't|didn't|won't|can't|do|did|does|let's|i|you|we|they|please|never|always)$/.test(prev) ? 'VERB' : /^(the|a|an|my|your|his|her|our|their|this|that|some|no)$/.test(prev) ? 'NOUN' : null;
        p = null;
        if (mine) p = mine.startsWith('/') ? mine.replace(/\//g, '') : romaji(mine) || mine.split(/\s+/).map(x => this.word(x.toLowerCase(), null, null, ctx) || guess(x)).join(' ');
        else if (JAPANESE.has(base)) p = romaji(base === 'shirakawago' ? 'shirakawagou' : base);
        if (p) { if (poss && !(own.has(w.toLowerCase()))) p = this._s(p); }
        else {
          p = this.word(w, tag, stress, ctx) || (w !== w.toLowerCase() && this.word(w.toLowerCase(), tag, stress, ctx)) || null;
          if (!p) { p = /^[aiueokgsztdnhfbpmyrwjcāīūēō]+$/i.test(base) && romaji(base) || guess(base); if (poss) p = this._s(p); unsure.add(base); }
        }
        const c = [...p].find(c => VOWELS.has(c) || CONS.has(c));
        ctx = { vowel: c ? VOWELS.has(c) : ctx.vowel, to: w.toLowerCase() === 'to' };
      } else if (/[;:,.!?—…]/.test(t)) ctx = { vowel: null, to: false };
      out[i] = p;
    }
    return { ps: out.join('').replace(/\s+/g, ' ').trim(), unsure: [...unsure] };
  }
}
