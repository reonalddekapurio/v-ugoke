// 日本語のセリフ: kanji and kana -> the sound symbols the voice understands + the right pitch accent for every sound.
// OpenJTalk (vendor/openjtalk) reads the kanji and finds the accents; the sound table follows misaki (Apache-2.0).
// The voice alone gets the accents and the rhythm of Japanese wrong, so graph3.onnx takes both from here: prosody.js knows them.
import { openVoice, plan } from './prosody.js';
const T = { ア:'a',イ:'i',ウ:'ɯ',エ:'e',オ:'o',カ:'ka',キ:'kʲi',ク:'kɯ',ケ:'ke',コ:'ko',ガ:'ɡa',ギ:'ɡʲi',グ:'ɡɯ',ゲ:'ɡe',ゴ:'ɡo',サ:'sa',シ:'ɕi',ス:'sɨ',セ:'se',ソ:'so',ザ:'ʣa',ジ:'ʥi',ズ:'zɨ',ゼ:'ʣe',ゾ:'ʣo',タ:'ta',チ:'ʨi',ツ:'ʦɨ',テ:'te',ト:'to',ダ:'da',ヂ:'ʥi',ヅ:'zɨ',デ:'de',ド:'do',ナ:'na',ニ:'ɲi',ヌ:'nɯ',ネ:'ne',ノ:'no',ハ:'ha',ヒ:'çi',フ:'ɸɯ',ヘ:'he',ホ:'ho',バ:'ba',ビ:'bʲi',ブ:'bɯ',ベ:'be',ボ:'bo',パ:'pa',ピ:'pʲi',プ:'pɯ',ペ:'pe',ポ:'po',マ:'ma',ミ:'mʲi',ム:'mɯ',メ:'me',モ:'mo',ヤ:'ja',ユ:'jɯ',ヨ:'jo',ラ:'ɾa',リ:'ɾʲi',ル:'ɾɯ',レ:'ɾe',ロ:'ɾo',ワ:'βa',ヰ:'i',ヱ:'e',ヲ:'o',ヴ:'vɯ' };
const S = { ャ:'a',ュ:'ɨ',ョ:'o',ァ:'a',ィ:'i',ゥ:'ɯ',ェ:'e',ォ:'o',ヮ:'a' };
const HEAD = { キ:'kʲ',ギ:'ɡʲ',シ:'ɕ',ジ:'ʥ',チ:'ʨ',ヂ:'ʥ',ニ:'ɲ',ヒ:'ç',ビ:'bʲ',ピ:'pʲ',ミ:'mʲ',リ:'ɾʲ',ク:'kᵝ',グ:'ɡᵝ',ツ:'ʦ',フ:'ɸ',ヴ:'v',ウ:'β',イ:'j',テ:'tʲ',デ:'dʲ',ト:'t',ド:'d',ス:'s',ズ:'z' };
const PAUSE = { '、':',','。':'.','？':'?','！':'!','…':'…','・':',' };
export function morae(kana) {
  const out = []; for (const c of kana.replace(/[’']/g, '')) { if (S[c] && out.length && HEAD[out.at(-1)]) out[out.length - 1] += c; else out.push(c); } return out;
}
const ipa = (m, next) => m === 'ー' ? 'ː' : m === 'ッ' ? 'ʔ' : m === 'ン' ? (/^[mpb]/.test(next) ? 'm' : /^[kɡ]/.test(next) ? 'ŋ' : /^[ɲʨʥ]/.test(next) ? 'ɲ' : /^[ntdɾzʣʦs]/.test(next) ? 'n' : 'ɴ') : m.length > 1 ? HEAD[m[0]] + S[m[1]] : T[m] || '';

// ---------- readings ----------
// words OpenJTalk reads wrongly, mostly places around Gifu. ’ = the voice falls after this sound; none = it stays up
const OWN = `岐阜 ギ’フ|岐阜県 ギフ’ケン|岐阜市 ギフ’シ|美濃 ミ’ノ|郡上八幡 グジョーハチ’マン|郡上おどり グジョーオ’ドリ|郡上踊り グジョーオ’ドリ|下呂 ゲ’ロ|下呂温泉 ゲロオ’ンセン|白川郷 シラカワ’ゴー|中津川 ナカツ’ガワ|馬籠宿 マゴメ’ジュク|妻籠宿 ツマゴ’ジュク|高山陣屋 タカヤマジ’ンヤ|飛騨高山 ヒダタカ’ヤマ|宗祇水 ソーギ’スイ|新穂高 シンホ’タカ|関市 セキ’シ|可児 カ’ニ|各務原 カカミガ’ハラ|瑞浪 ミズ’ナミ|土岐 ト’キ|犬山城 イヌヤマ’ジョー|朴葉味噌 ホオバミ’ソ|朴葉 ホオバ|五平餅 ゴヘ’ーモチ|鶏ちゃん ケ’ーチャン|けいちゃん ケ’ーチャン|VTuber ブイチュ’ーバー|YouTuber ユーチュ’ーバー|vlog ブ’イログ|Vlog ブ’イログ`.split('|').map(x => x.split(' '));
const kata = s => s.normalize('NFKC').replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 96)).replace(/['＼\\ꜜ]/g, '’').replace(/[^ァ-ヺー’]/g, '');
const wide = s => s.replace(/[!-~]/g, c => String.fromCharCode(c.charCodeAt(0) + 65248));
export const isJapanese = t => /[ぁ-ゖァ-ヺ一-鿿々]/.test(t);
function fix(nodes, list) {                                   // put the right reading in place of the words that spell one of ours
  const W = list.map(([w, r]) => [wide(w.normalize('NFKC')).toLowerCase(), kata(r)]).filter(x => x[0] && x[1]).sort((a, b) => b[0].length - a[0].length), out = [], low = wide, S = nodes.map(n => low(n.string).toLowerCase());
  for (let i = 0; i < nodes.length;) {
    let hit = null;
    for (const [w, r] of W) { let s = '', j = i; while (j < nodes.length && s.length < w.length && w.startsWith(s + S[j])) s += S[j++]; if (s === w) { hit = [r, j]; break; } }
    if (!hit) { out.push(nodes[i++]); continue; }
    const k = hit[0].indexOf('’'), p = hit[0].replace(/’/g, ''), n = morae(p).length; out.push({ ...nodes[i], string: nodes.slice(i, hit[1]).map(x => x.string).join(''), pos: '名詞', pos_group1: '', pron: p, acc: k < 0 ? 0 : morae(p.slice(0, k)).length, mora_size: n, chain_flag: 0 }); i = hit[1];
  }
  return out;
}

// ---------- the melody ----------
// nodes -> breath groups { end, phrases: [{ acc, n, words: [{ m: morae, mute: [devoiced?], tag }] }] }
const TAG = [['助詞', '連体化|並立', 23], ['助詞', '係助詞', 24], ['助詞', '格助詞', 13], ['助詞', '接続', 12], ['助詞', '終助詞', 14], ['助詞', '副助詞', 11], ['助詞', '', 23], ['助動詞', '', 10], ['動詞', '非自立', 17], ['動詞', '接尾', 15], ['動詞', '', 20], ['形容詞', '', '01'], ['感動詞', '', '09'], ['フィラー', '', '09'], ['連体詞', '', '07'], ['副詞', '', '06'], ['接続詞', '', '08'], ['接頭詞', '', 16],
  ['名詞', '固有', 18], ['名詞', 'サ変', '03'], ['名詞', '数', '05'], ['名詞', '代名詞', '04'], ['名詞', '接尾', 15], ['名詞', '非自立', 22], ['名詞', '形容動詞', 19], ['名詞', '', '02']];
const tag = n => { const t = TAG.find(([p, g]) => n.pos === p && new RegExp('^(' + g + ')').test(n.pos_group1 || '')), c = n.ctype || '*', f = n.cform || '*';
  return [t ? t[2] : 'xx', c === '*' ? 'xx' : /^五段/.test(c) ? 1 : /^一段/.test(c) ? 3 : /^サ変/.test(c) ? 4 : /^カ変/.test(c) ? 5 : 7, f === '*' ? 'xx' : /^連用/.test(f) ? 1 : /^基本/.test(f) ? 2 : /^未然/.test(f) ? 0 : /^仮定/.test(f) ? 4 : /^体言/.test(f) ? 3 : /^命令/.test(f) ? 5 : 'xx']; };
function phrases(nodes) {
  const G = [{ end: '', phrases: [] }];
  for (const n of nodes) {
    const p = n.pron.replace(/[’']/g, ''), g = G.at(-1);
    if (n.pos === '記号' || !n.mora_size || !p) { const mark = PAUSE[n.string] || PAUSE[p]; if (mark && g.phrases.length) { g.end = mark; G.push({ end: '', phrases: [] }); } else if (mark && G.length > 1 && mark === '?') G.at(-2).end = '?'; continue; }
    if (n.chain_flag !== 1 && !/^[ーッン]/.test(p) || !g.phrases.length) g.phrases.push({ acc: n.acc, n: 0, words: [] });
    const P = g.phrases.at(-1), m = morae(p), mute = []; let k = -1; for (const c of n.pron) { if (/[’']/.test(c)) mute[k] = true; else if (!S[c] || k < 0) k++; }
    const before = P.words.at(-1), glue = before && (/ッ$/.test(before.m.at(-1)) || n.pos === '助動詞' || n.pos_group1 === '接続助詞' && /^[テデ]$/.test(p) || /非自立|接尾/.test(n.pos_group1 || ''));   // endings are said in one go with the word before
    P.words.push({ m, mute, tag: tag(n), glue }); P.n += m.length;
  }
  if (!G.at(-1).phrases.length) G.pop(); return G;
}
// one mora -> the sound names of the timing rules
const ROW = 'アイウエオ', CONS = { カ: 'k', ガ: 'g', サ: 's', ザ: 'z', タ: 't', ダ: 'd', ナ: 'n', ハ: 'h', バ: 'b', パ: 'p', マ: 'm', ラ: 'r' };
const PH = { ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o', ヤ: 'y a', ユ: 'y u', ヨ: 'y o', ワ: 'w a', ヲ: 'o', ヰ: 'i', ヱ: 'e', ン: 'N', ッ: 'cl', ヴ: 'v u', シ: 'sh i', チ: 'ch i', ツ: 'ts u', フ: 'f u', ジ: 'j i', ヂ: 'j i', ヅ: 'z u' };
for (const r of ['カキクケコ', 'ガギグゲゴ', 'サシスセソ', 'ザジズゼゾ', 'タチツテト', 'ダヂヅデド', 'ナニヌネノ', 'ハヒフヘホ', 'バビブベボ', 'パピプペポ', 'マミムメモ', 'ラリルレロ']) [...r].forEach((c, i) => { PH[c] = PH[c] || CONS[r[0]] + ' ' + 'aiueo'[i]; });
const SV = { ャ: 'a', ュ: 'u', ョ: 'o', ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ヮ: 'a' };
function sounds(m, mute, before) {
  if (m === 'ー') return [/[aiueo]/i.test(before || '') ? before.toLowerCase() : 'a'];
  let r = (PH[m[0]] || 'a').split(' ');
  if (m.length > 1) { let c = r.length > 1 ? r[0] : m[0] === 'ウ' ? 'w' : 'y'; if (/[キギニヒビピミリ]/.test(m[0]) || /[テデ]/.test(m[0]) && m[1] === 'ュ') c += 'y'; r = [c, SV[m[1]]]; }
  if (mute) r[r.length - 1] = r.at(-1).toUpperCase(); return r;
}
// the full-context labels of HTS, the form in which the timing rules ask about a sentence
function labels(G) {
  const S0 = [{ ph: 'sil' }], X = 'xx'; const U = { b: G.length, p: 0, m: 0 }; G.forEach(g => { g.np = g.phrases.length; g.nm = g.phrases.reduce((s, p) => s + p.n, 0); U.p += g.np; U.m += g.nm; });
  let pb = 0, mb = 0; const W = [];
  G.forEach((g, gi) => {
    if (gi) S0.push({ ph: 'pau', gi }); let mg = 0;
    g.phrases.forEach((p, pi) => { p.acc2 = p.acc || p.n; if (p.acc2 > p.n) p.acc2 = p.n; p.q = g.end === '?' && pi === g.np - 1 ? 1 : 0; let k = 0, before = '';
      p.words.forEach(w => { W.push(w); w.id = W.length - 1; w.m.forEach((m, i) => { const r = sounds(m, w.mute[i], before); before = r.at(-1); r.forEach((ph, j) => S0.push({ ph, gi, g, p, pi, w, k, mk: mg + k, pg: pb + pi, mu: mb + mg + k, mora: m, i, first: j === 0 })); k++; }); });
      p.at = mg; mg += p.n; });
    pb += g.np; mb += g.nm;
  });
  S0.push({ ph: 'sil', end: true });
  const A = G.flatMap((g, gi) => g.phrases.map((p, pi) => ({ p, gi, pi }))), t = (w, o) => w ? w.tag[o] : X, ap = p => p ? `${p.n}_${p.acc2}` : 'xx_xx';
  S0.forEach((s, i) => {
    const q = d => S0[i + d] ? S0[i + d].ph : X, sil = !s.p, L = S0.slice(0, i).reverse().find(x => x.p), R = S0.slice(i + 1).find(x => x.p);
    const wp = sil ? L && L.w : W[s.w.id - 1], wn = sil ? R && R.w : W[s.w.id + 1], wc = sil ? null : s.w, ai = sil ? -1 : s.pg, pp = sil ? L && A[L.pg] : A[ai - 1], pn = sil ? R && A[R.pg] : A[ai + 1], gp = sil ? L && L.g : G[s.gi - 1], gn = sil ? R && R.g : G[s.gi + 1];
    s.label = `${q(-2)}^${q(-1)}-${s.ph}+${q(1)}=${q(2)}/A:${sil ? 'xx+xx+xx' : `${s.k + 1 - s.p.acc2}+${s.k + 1}+${s.p.n - s.k}`}/B:${t(wp, 0)}-${t(wp, 1)}_${t(wp, 2)}/C:${t(wc, 0)}_${t(wc, 1)}+${t(wc, 2)}/D:${t(wn, 0)}+${t(wn, 1)}_${t(wn, 2)}` +
      `/E:${ap(pp && pp.p)}!${pp ? pp.p.q : X}_xx-${sil || !pp ? X : pp.gi === s.gi ? 1 : 0}/F:${sil ? 'xx_xx#xx_xx@xx_xx|xx_xx' : `${ap(s.p)}#${s.p.q}_xx@${s.pi + 1}_${s.g.np - s.pi}|${s.p.at + 1}_${s.g.nm - s.p.at}`}/G:${ap(pn && pn.p)}%${pn ? pn.p.q : X}_xx_${sil || !pn ? X : pn.gi === s.gi ? 1 : 0}` +
      `/H:${gp ? `${gp.np}_${gp.nm}` : 'xx_xx'}/I:${sil ? 'xx-xx@xx+xx&xx-xx|xx+xx' : `${s.g.np}-${s.g.nm}@${s.gi + 1}+${U.b - s.gi}&${s.pg - s.pi + 1}-${U.p - (s.pg - s.pi)}|${s.mu - s.mk + 1}+${U.m - (s.mu - s.mk)}`}/J:${gn ? `${gn.np}_${gn.nm}` : 'xx_xx'}/K:${U.b}+${U.p}-${U.m}`;
  });
  return S0;
}

// -> one list per breath group: [symbol, pitch (natural log, around the middle of the voice), length in ms (0 = the voice decides), 1 = gap between words]
const WIDE = 1.4, ASK = 0.28;
function melody(V, G) {
  if (!G.length) return [];
  const L = labels(G), P = plan(V, L.map(x => x.label)), avg = a => a.reduce((x, y) => x + y, 0) / a.length, mid = avg(P.flatMap(p => p.lf0).filter(v => v !== null)), out = [[]];
  const f = P.map(p => { const v = p.lf0.filter(x => x !== null); return v.length ? (avg(v) - mid) * WIDE : null; });
  const g = f.map((v, i) => { if (v !== null) return v; let a = i, b = i; while (a >= 0 && f[a] === null) a--; while (b < f.length && f[b] === null) b++; return a < 0 ? f[b] || 0 : b >= f.length ? f[a] : f[a] + (f[b] - f[a]) * (i - a) / (b - a); });
  const all = G.flatMap(x => x.phrases.flatMap(p => p.words.flatMap(w => w.m)));
  L.forEach((s, i) => {
    const o = out.at(-1), ms = P[i].ms;
    if (!s.p) { if (s.ph === 'pau' || s.end) { const e = s.end ? G.at(-1) : G[s.gi - 1]; o.stop = !!e.end; o.push([e.end || '.', o.at(-1)[1], ms, 0], [' ', s.end ? 0 : g[i + 1], 0, 0]); if (!s.end) out.push([]); } return; }
    const start = s.first && s.i === 0; if (start && (s.k > 0 || s.pi > 0) && !s.w.glue && !/^[ーッン]/.test(s.mora)) o.push([' ', g[i], 0, 1]);
    const c = [...ipa(s.mora, s.mora === 'ン' && all[s.mu + 1] ? ipa(all[s.mu + 1], '') : '')], alone = s.first && !(L[i + 1].p && !L[i + 1].first), part = alone ? c : s.first ? c.slice(0, -1) : c.slice(-1);
    part.forEach((x, j) => o.push([x, g[i] + (s.g.end === '?' && s.mk === s.g.nm - 1 && j === part.length - 1 && (alone || !s.first) ? ASK : 0), ms / part.length, 0]));
  });
  return out;
}

let tool = null;
async function open(get, onBytes) {
  const V = new URL('../../vendor/openjtalk/', import.meta.url), [{ default: make }, bin] = await Promise.all([import('../../vendor/openjtalk/openjtalk.mjs'), get(new URL('dic.bin', V).href, onBytes)]);
  if (typeof DecompressionStream !== 'function') throw new Error('このブラウザは古いため、日本語の声を作れません。新しくしてからお試しください');
  const m = await make({ locateFile: () => new URL('openjtalk.wasm', V).href }), rd = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let rest = new Uint8Array(0); const more = async () => { const { done, value } = await rd.read(); if (done) throw new Error('日本語の辞書を読み込めませんでした'); return value; };
  const need = async n => { while (rest.length < n) { const v = await more(), b = new Uint8Array(rest.length + v.length); b.set(rest); b.set(v, rest.length); rest = b; } const o = rest.subarray(0, n); rest = rest.subarray(n); return o; };
  const n = new DataView((await need(4)).slice().buffer).getUint32(0, true);
  for (const [name, size] of JSON.parse(new TextDecoder().decode(await need(n)))) { const f = m.file(name, size), mine = name === 'v' ? new Uint8Array(size) : null; let left = size; while (left) { if (!rest.length) rest = await more(); const b = rest.subarray(0, left); f.write(b); if (mine) mine.set(b, size - left); left -= b.length; rest = rest.subarray(b.length); } f.close(); if (mine) m.rules = openVoice(mine); }
  if (m.start() < 0) throw new Error('日本語の辞書を開けませんでした'); return m;
}

// -> { parts: [[symbol, pitch, ms, gap], ...][], ps }   own: Map(word -> reading);  english(text) -> symbols
export async function read(text, own, get, onBytes, english) {
  const m = await (tool = tool || open(get, onBytes).catch(e => { tool = null; throw e; }));
  const t = text.normalize('NFKC').replace(/[〜~]+/g, 'ー').replace(/!\?|\?!/g, '?').replace(/\.{2,}/g, '…').replace(/[“”"「」『』()（）\[\]【】]/g, '、').replace(/\n/g, '。'), list = [...own].concat(OWN);
  const known = new Set(list.map(x => x[0].normalize('NFKC').toLowerCase()).concat('youtube', 'google', 'instagram', 'twitter')), out = [];
  // English words inside the sentence are spoken as English; capitals (AI, JR) letter by letter in Japanese
  const say = [], text2 = t.replace(/[A-Za-z]+(?:['’ -]+[A-Za-z]+)*/g, w => !/[a-z]/.test(w) || w.length < 2 || known.has(w.toLowerCase()) ? w : `\n${say.push(w) - 1}\n`);
  text2.split('\n').forEach((s, i) => {
    if (!s.trim()) return;
    if (i % 2) { const p = out.at(-1); if (p && !p.stop) p.splice(-2, 1); const c = [...english(say[s])].map(x => [x, 0, 0, 0]); c.push([' ', 0, 0, 0]); c.stop = /[.!?,]$/.test(say[s]); out.push(c); return; }
    out.push(...melody(m.rules, phrases(fix(m.read(s), list))));
  });
  const parts = [[]]; for (const c of out) { if (parts.at(-1).length + c.length > 240 && parts.at(-1).length) parts.push([]); parts.at(-1).push(...c); }
  return { parts: parts.filter(p => p.length), ps: out.map(c => c.map(x => x[0]).join('')).join('').trim() };
}
