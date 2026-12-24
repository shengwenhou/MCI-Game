#!/bin/bash
# 雙擊此檔案即可啟動遊戲
# 會在本機開啟一個簡易伺服器，並用瀏覽器打開遊戲；只有這台電腦連得進來。
# 想用手機試玩，請改為雙擊「手機試玩.command」

cd "$(dirname "$0")" || exit 1
PORT=8080

# 檢查 port 是否已被佔用，若是則換一個
while lsof -i :$PORT > /dev/null 2>&1; do
  PORT=$((PORT + 1))
done

echo "=============================="
echo "  大量傷患後送訓練"
echo "=============================="
echo ""
if [ "$1" = "--lan" ]; then
  echo "手機試玩模式：同一個 Wi-Fi 的裝置都能開啟遊戲。"
  echo "請只在信任的網路使用，玩完就關閉此視窗。"
else
  echo "只有這台電腦能開啟遊戲。"
fi
echo "請不要關閉此視窗。"
echo "要結束伺服器，請按 Ctrl+C 或直接關閉此視窗。"
echo ""

# 優先使用 Homebrew Python（系統 Python 可能無法存取 Dropbox 資料夾）
PY=python3
if [ -x /opt/homebrew/bin/python3 ]; then
  PY=/opt/homebrew/bin/python3
elif [ -x /usr/local/bin/python3 ]; then
  PY=/usr/local/bin/python3
fi

# 等伺服器準備好，再用預設瀏覽器打開
(sleep 1; open "http://localhost:$PORT") &

if [ "$1" = "--lan" ]; then
  "$PY" server.py $PORT --lan
else
  "$PY" server.py $PORT
fi
