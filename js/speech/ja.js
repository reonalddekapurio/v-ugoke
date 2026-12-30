// 日本語のセリフ: kanji and kana -> the sound symbols the voice understands + the right pitch accent for every sound.
// OpenJTalk (vendor/openjtalk) reads the kanji and finds the accents; the sound table follows misaki (Apache-2.0).
// The voice alone gets about half of the accents right, so graph2.onnx takes the pitch of every sound from here.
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
// nodes -> breath groups of accent phrases of words of morae
function phrases(nodes) {
  const G = [[]];
  for (const n of nodes) {
    const p = n.pron.replace(/[’']/g, ''), g = G.at(-1);
    if (n.pos === '記号' || !n.mora_size || !p) { const mark = PAUSE[n.string] || PAUSE[p]; if (mark && g.length) { g.end = mark; G.push([]); } else if (mark && G.length > 1 && mark === '?') G.at(-2).end = '?'; continue; }
    if (n.chain_flag !== 1 && !/^[ーッン]/.test(p) || !g.length) g.push({ acc: n.acc, words: [] });
    const W = g.at(-1).words, m = morae(p);
    const glue = /^[ーッン]/.test(p) || W.length && (/ッ$/.test(W.at(-1).at(-1)) || n.pos === '助動詞' || n.pos_group1 === '接続助詞' && /^[テデ]$/.test(p) || /非自立|接尾/.test(n.pos_group1 || ''));
    if (glue && W.length) W.at(-1).push(...m); else W.push(m);
  }
  if (!G.at(-1).length) G.pop(); return G;
}
// natural-log steps: high, start of a phrase, after the fall, each later phrase, slow sinking, question
const H = 0.235, START = 0.13, FALL = 0.27, STEP = 0.1, SINK = 0.008, ASK = 0.3;
function group(g) {
  const cs = [], put = (s, v, len = 1) => { for (const c of s) cs.push([c, v, len]); }, all = g.flatMap(p => p.words.flat()); let base = H, k = 0, last = 0;
  g.forEach((p, i) => {
    const M = p.words.flat(), a = p.acc; let j = 0; if (i) put(' ', last);
    p.words.forEach((w, wi) => {
      if (wi) put(' ', last);
      for (const m of w) {
        const high = a === 1 ? j === 0 : j > 0 && (!a || j < a), heavy = /[ーンッ]/.test(M[1] || '');
        let v = base - Math.min(k, 14) * SINK + (high ? 0 : j === 0 ? -(heavy ? START * 0.4 : START) * (i ? 0.75 : 1) : -FALL);
        if (g.end === '?' && k === all.length - 1) v = base + ASK;
        put(ipa(m, m === 'ン' && all[k + 1] ? ipa(all[k + 1], '') : ''), v, m === 'ー' ? 1.3 : m === 'ッ' ? 1.25 : 1); last = v; j++; k++;
      }
    });
    if (a && a <= M.length) base = Math.max(base - STEP, H - 0.22);
  });
  put(g.end || '.', last); put(' ', 0); return cs;
}

let tool = null;
async function open(get, onBytes) {
  const V = new URL('../../vendor/openjtalk/', import.meta.url), [{ default: make }, bin] = await Promise.all([import('../../vendor/openjtalk/openjtalk.mjs'), get(new URL('dic.bin', V).href, onBytes)]);
  if (typeof DecompressionStream !== 'function') throw new Error('このブラウザは古いため、日本語の声を作れません。新しくしてからお試しください');
  const m = await make({ locateFile: () => new URL('openjtalk.wasm', V).href }), rd = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let rest = new Uint8Array(0); const more = async () => { const { done, value } = await rd.read(); if (done) throw new Error('日本語の辞書を読み込めませんでした'); return value; };
  const need = async n => { while (rest.length < n) { const v = await more(), b = new Uint8Array(rest.length + v.length); b.set(rest); b.set(v, rest.length); rest = b; } const o = rest.subarray(0, n); rest = rest.subarray(n); return o; };
  const n = new DataView((await need(4)).slice().buffer).getUint32(0, true);
  for (const [name, size] of JSON.parse(new TextDecoder().decode(await need(n)))) { const f = m.file(name, size); let left = size; while (left) { if (!rest.length) rest = await more(); const b = rest.subarray(0, left); f.write(b); left -= b.length; rest = rest.subarray(b.length); } f.close(); }
  if (m.start() < 0) throw new Error('日本語の辞書を開けませんでした'); return m;
}

// -> { parts: [[symbol, pitch, length], ...][], ps }   own: Map(word -> reading);  english(text) -> symbols
export async function read(text, own, get, onBytes, english) {
  const m = await (tool = tool || open(get, onBytes).catch(e => { tool = null; throw e; }));
  const t = text.normalize('NFKC').replace(/[〜~]+/g, 'ー').replace(/!\?|\?!/g, '?').replace(/\.{2,}/g, '…').replace(/[“”"「」『』()（）\[\]【】]/g, '、').replace(/\n/g, '。'), list = [...own].concat(OWN);
  const known = new Set(list.map(x => x[0].normalize('NFKC').toLowerCase()).concat('youtube', 'google', 'instagram', 'twitter')), out = [];
  // English words inside the sentence are spoken as English; capitals (AI, JR) letter by letter in Japanese
  const say = [], text2 = t.replace(/[A-Za-z]+(?:['’ -]+[A-Za-z]+)*/g, w => !/[a-z]/.test(w) || w.length < 2 || known.has(w.toLowerCase()) ? w : `\n${say.push(w) - 1}\n`);
  text2.split('\n').forEach((s, i) => {
    if (!s.trim()) return;
    if (i % 2) { const p = out.at(-1); if (p && !p.stop) p.splice(-2, 1); const c = [...english(say[s])].map(x => [x, 0, 1]); c.push([' ', 0, 1]); c.stop = /[.!?,]$/.test(say[s]); out.push(c); return; }
    for (const g of phrases(fix(m.read(s), list))) { const c = group(g); c.stop = !!g.end; out.push(c); }
  });
  const parts = [[]]; for (const c of out) { if (parts.at(-1).length + c.length > 240 && parts.at(-1).length) parts.push([]); parts.at(-1).push(...c); }
  return { parts: parts.filter(p => p.length), ps: out.map(c => c.map(x => x[0]).join('')).join('').trim() };
}
