#!/bin/bash
# 雙擊此檔案即可啟動遊戲
# 會在本機開啟一個簡易伺服器，並用瀏覽器打開遊戲

cd "$(dirname "$0")"
PORT=8080

# 檢查 port 是否已被佔用，若是則換一個
while lsof -i :$PORT > /dev/null 2>&1; do
  PORT=$((PORT + 1))
done

echo "=============================="
echo "  大量傷患後送訓練"
echo "=============================="
echo ""
echo "遊戲伺服器已啟動：http://localhost:$PORT"
echo "請不要關閉此視窗。"
echo "要結束伺服器，請按 Ctrl+C 或直接關閉此視窗。"
echo ""

# 用預設瀏覽器打開
open "http://localhost:$PORT"

# 啟動 Python 簡易 HTTP 伺服器
# 優先使用 Homebrew Python（系統 Python 可能無法存取 Dropbox 資料夾）
if [ -x /opt/homebrew/bin/python3 ]; then
  /opt/homebrew/bin/python3 -m http.server $PORT
elif [ -x /usr/local/bin/python3 ]; then
  /usr/local/bin/python3 -m http.server $PORT
else
  python3 -m http.server $PORT
fi
