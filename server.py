#!/usr/bin/env python3
"""本機試玩伺服器。

用法：python3 server.py [連接埠] [--lan]
預設只有這台電腦連得進來；加上 --lan 時，同一個 Wi-Fi 的手機也能連線試玩。
不論哪一種，都不提供隱藏檔（.git、.claude 等）與資安報告，也不列出資料夾內容。
"""
import functools
import http.server
import os
import socket
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        # translate_path 已處理 %2e、.. 等寫法，用解析後的實際路徑判斷才不會被繞過
        parts = os.path.relpath(self.translate_path(self.path), ROOT).split(os.sep)
        if any((p.startswith('.') and p != '.') or p.upper().startswith('SECURITY_') for p in parts):
            self.send_error(404)
            return None
        return super().send_head()

    def end_headers(self):
        # 每次都向伺服器確認有沒有新版；否則手機可能混用暫存的舊檔，看不到剛改好的內容
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)
        return None


def lan_address():
    """這台電腦在區域網路的位址；UDP 的 connect 只查路由，不會送出任何資料。"""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(('192.0.2.1', 9))
            return s.getsockname()[0]
        except OSError:
            return ''


def main():
    args = [a for a in sys.argv[1:] if a != '--lan']
    lan = '--lan' in sys.argv[1:]
    port = int(args[0]) if args else 8080
    handler = functools.partial(Handler, directory=ROOT)
    httpd = http.server.ThreadingHTTPServer(('0.0.0.0' if lan else '127.0.0.1', port), handler)
    print(f'這台電腦：http://localhost:{port}', flush=True)
    if lan:
        print(f'同一個 Wi-Fi 的手機：http://{lan_address() or "這台電腦的 IP 位址"}:{port}', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
