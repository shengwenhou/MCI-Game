#!/usr/bin/env python3
import http.server
import os
import sys

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
directory = os.path.dirname(os.path.abspath(__file__))
os.chdir(directory)

handler = http.server.SimpleHTTPRequestHandler
httpd = http.server.HTTPServer(("", port), handler)
print(f"Serving on http://localhost:{port}")
httpd.serve_forever()
