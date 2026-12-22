# Local preview server that tells the browser never to reuse a cached copy,
# so every reload shows the files as they are on disk.
import sys, functools, http.server
class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128   # the default of 5 drops connections when several browsers load the page at once
port, root = int(sys.argv[1]), sys.argv[2]
Server(('127.0.0.1', port), functools.partial(NoCache, directory=root)).serve_forever()
