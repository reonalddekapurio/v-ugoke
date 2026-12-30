# CLAUDE.md — Vうごけ 開発メモ

ブラウザだけで動く 2D VTuber 撮影スタジオ(3D/VRM は対象外)。ビルド不要(素の ES modules)。GitHub Pages / PWA で配信する。
ユーザーへの説明・UIの文言は日本語。

## 構成

```
index.html            画面(UIはすべてここ)
css/app.css           見た目
js/app.js             本体:設定、モデル読み込み、毎フレームの合成、録画、音声、キー操作
js/motion.js          動きの部品:なめらかにするフィルター、まばたき、カメラなしの自然な動き
js/tracker.js         MediaPipe Face Mesh で顔を読む → 画面基準の値 (yaw, pitch, roll, eyeL/R, mouth…)
js/lipsync.js         音声ファイルを先に全部読み、口の開き(10ミリ秒ごと)を作る
js/effects.js         演出(拡大・集中線など11種)。出力キャンバスに直接描く。時刻は自前の時計だけで進む(書き出しと再生が同じ絵になる)
js/speech/studio.js   「セリフから声を作る」画面。行ごとの再生・表情・間、声の高さと速さ、読み方の辞書。口パク側へ音声と表情の位置を渡す
js/speech/worker.js   声の本体 Kokoro-82M を ort(wasm)で動かす。重みは int8/int16 で置き、読み込み時に float32 へ戻す(原版と同じ音になる)
js/speech/g2p.js      英語の文 → 発音記号(misaki の移植)。日本の地名とローマ字は日本語読み
js/speech/ja.js       日本語の文 → 発音記号+音ごとの高さ。読みとアクセントは OpenJTalk(vendor/openjtalk、wasm)。地名の読みは OWN に足す(’ = 声が下がる所)。正しい高さと長さを graph3.onnx の入力 lift・want に渡すので、日本語では shape.js の高さ変更を使わない
js/speech/prosody.js  自然な日本語の「音の長さ」と「高さ」の規則(mei_normal.htsvoice の決定木。人の朗読から学んだもの)を読む。元のエンジンと同じ値になることを確認済み。長さは6割だけ混ぜる(worker.js の sing の firm。10割にすると聞き取りが落ちた)
js/speech/shape.js    混ぜた声3種の仕上げ。響きを幼くし(再生速度)、高さと抑揚だけを別に変える(TD-PSOLA)。声のデータは Kokoro の声を混ぜて作ったもの(voice_cute_*.bin。soft = jf_alpha 半分 + af_bella 半分、jp = jf_alpha 7 : af_heart 3(ユーザーのキャラの声に決定。2026-12-28)、clear = 響きは af_bella、話し方は af_bella 6 : af_heart 4)
js/export.js          声+背景動画+モデルを1コマずつ描いてMP4にする(WebCodecs + mp4-muxer)
js/util.js            保存(localStorage / IndexedDB)、ファイル保存、zip展開など
js/engines/png.js     PNGパーツリグの描画(rig.json)。PSDもこれで描く
js/engines/mesh.js    WebGLで画像を格子にして曲げて描く(png.js が使う)
js/engines/eye.js     パーツ分けした目。まつげの線を曲げて閉じる(png.js が使う)
js/engines/extra.js   絵にない部品をその場で描く(涙・青ざめ・照れ線・ハート目・ぐるぐる・><・波線の口・電球・前髪の影)。表情の名前一覧 EXPR もここ
js/engines/psd.js     PSD読み込み(ag-psd)→ レイヤー名から役割を推測 → 割り当て画面 → 足りない目・口を作る → リグ化
js/engines/live2d.js  Live2D(pixi-live2d-display + pixi v6)。Cubism Core は同梱しない
models/index.json     最初に出すキャラ {"default": フォルダ名 または null}。GitHub 版は null(キャラなしで始まる)
models/koyuki/        ユーザーのキャラ。GitHub には上げない(.gitignore)。Claude のアーティファクトにだけ入れる
samples/              声の見本(1つ約5秒のmp3)。声を足したら、ここにも同じ名前で足す
vendor/               ライブラリ(npm から取得したもの。ライセンスは vendor/licenses/)
tools/make_sw.py      sw.js(オフライン用キャッシュ一覧)を作り直す
docs/RIG_FORMAT.md    PNGリグの形式
```

## エンジンの約束

各エンジンは同じ形:`canvas`, `width`, `height`, `name`, `kind`, `update(p, dt)`, `render()`, `expressions()`, `setModelExpression(name)`, `dispose()`。
`app.js` が毎フレーム `update → render` を呼び、`engine.canvas` を出力キャンバスに背景つきで描く(録画はこの出力キャンバス)。

`p` の中身(すべて画面基準。L = 画面の左側):
`yaw -1..1`(+で画面右を向く)、`pitch -1..1`(+で下)、`roll` 度(+で時計回り)、`eyeL/eyeR 0..1`(1で閉じ)、
`mouth 0..1`、`shape 'o'|null`、`smile 0..1`、`expr`(normal と extra.js の EXPR。happy/joy/wink の閉じ目は上向きの弧 `curve.smile`)、`blush 0..1`、`breath -1..1`、
`ex` 表情ごとの重み 0..1(ゆっくり変わる)、`eyeX/eyeY -1..1` 視線(頭より先に動く)。

任意:`view {x,y,w,h}` = キャンバスに写っている範囲(モデルの座標。頭が傾いても切れないようモデルより広い)、`setScale(s)` = 表示の倍率で直接描く。
`window.__vugoke`:編集画面とテスト用(`force` で動きを固定、`manual` + `step(秒, 値)` で1コマずつ描く)。

- Live2D の `ParamEyeLOpen` はモデルの左目 = 画面右 → `1 - p.eyeR`

## 守ること

- 外部サーバーへの通信をしない(カメラ映像もモデルも端末の外に出さない)。ライブラリは vendor に置く
- Live2D Cubism Core を同梱・コミットしない(`vendor/live2d/live2dcubismcore*.js` は .gitignore 済み)
- 声のデータ(vendor/kokoro 約120MB、vendor/ort、vendor/openjtalk 約24MB)は sw.js の一覧に入れない。使うときだけ読み、worker.js が Cache に残す。中身の形を変えたら worker.js の STORE の番号を上げる(1つのファイルだけなら名前を変える。graph.onnx → graph3.onnx はその例)
- vendor/kokoro/graph3.onnx は tools/voice_graph.py で作る(元のモデルに lift・want・tune の入力を足したもの。英語は lift 0・want 0・tune [1, 高さ, 0] で元と同じ声)
- キャラの絵を GitHub に上げない。アーティファクトに反映するときは models/index.json を {"default":"koyuki"} にしたものを送る
- 試験は `index.html?model=koyuki` で開く
- ファイルを追加・変更したら `python3 tools/make_sw.py` を実行して sw.js を更新する
- claude.ai のアーティファクトとしても動かす:`window.claude` があるときは保存に downloads 機能を使い、Service Worker は登録しない

## 合格判定(公開の前に必ず通す。1つでも外れたら公開しない)

1. `python3 tools/check_turn.py` が「合格」になること(左右・上下・かしげで、目の幅、鼻〜あごの線、首のまっすぐさ・太さ・傾きを数字で調べる)
2. 全表情を正面と左右±1で画像にして目で見る。見る所:左右の目の大きさ、あごの向き、首、涙や効果が髪や髪飾りに隠れないか、袖や髪の切れ端
3. 急に振り向いた途中のコマも見る(髪・前髪・袖)
4. 録画、書き出し、PSD、zip の保存と読み直し、スマホ表示

- 目・眉・口は `_keep` で形を保って動かす。顔の丸み `_head` をそのまま掛けると、奥の目だけつぶれる
- 首は `_column`:体の上に立つまっすぐな柱。頭と体の間で補間すると、ゴムのように曲がる
- 髪や袖の揺れは、絵を切らずに1枚のまま場所ごとに曲げる(切ると継ぎ目が出る)

## 動作確認

```
python3 -m http.server 8787   # http://localhost:8787
```
Chrome のフェイクカメラで自動テストする場合:`--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`
