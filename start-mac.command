#!/bin/bash
# Vうごけ をこのMacで起動します(ダブルクリック)
cd "$(dirname "$0")"
PORT=8787
if ! command -v python3 >/dev/null 2>&1; then
  osascript -e 'display dialog "python3 が見つかりません。ターミナルで xcode-select --install を実行してから、もう一度開いてください。" buttons {"OK"}'
  exit 1
fi
( sleep 1; open "http://localhost:$PORT/" ) &
echo "Vうごけ を起動しました: http://localhost:$PORT/  (終了するときはこのウィンドウを閉じる)"
python3 -m http.server $PORT --bind 127.0.0.1
