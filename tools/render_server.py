"""Local server for rendering the mountain header to image files.

Serves the site folder and accepts PUT /save/<name>.png, written to the folder
given as the second argument. Open /render.html?... to render.

    python3 tools/render_server.py 4561 /path/to/outdir
"""
import sys, re
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

PORT = int(sys.argv[1])
OUT = Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
ROOT = Path(__file__).resolve().parent.parent


class H(SimpleHTTPRequestHandler):
    def do_PUT(self):
        m = re.fullmatch(r"/save/([\w-]+\.png)", self.path)
        if not m:
            self.send_error(400); return
        n = int(self.headers.get("Content-Length", 0))
        if n > 60_000_000:
            self.send_error(413); return
        (OUT / m.group(1)).write_bytes(self.rfile.read(n))
        self.send_response(204); self.end_headers()


ThreadingHTTPServer(("127.0.0.1", PORT), partial(H, directory=str(ROOT))).serve_forever()
