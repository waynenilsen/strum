"""The web page, the screen behind it, and the sound when the host has none. All of it under a key nobody can guess."""
import os, subprocess
from websockify.websocketproxy import ProxyRequestHandler, WebSocketProxy

KEY = "/" + os.environ["KEY"] + "/"

class Page(ProxyRequestHandler):
    def do_GET(self):
        if not self.path.startswith(KEY):
            self.send_error(404)
            return
        self.path = "/" + self.path[len(KEY):]
        name = self.path.split("?")[0]
        if name == "/sound" and os.path.exists("/tmp/page-sound"): self.sound()
        elif name == "/state": self.state()
        elif name in ("/", "/index.html"): self.give("text/html; charset=utf-8", open("/opt/desktop/index.html", "rb").read())
        else: super().do_GET()

    def list_directory(self, path): self.send_error(404)

    def give(self, kind, body):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(body)

    def state(self):
        import json
        try: url = open("/tmp/open-url").read()
        except OSError: url = ""
        self.give("application/json", json.dumps({"url": url, "sound": os.path.exists("/tmp/page-sound")}).encode())

    def sound(self):
        self.send_response(200)
        self.send_header("Content-Type", "audio/mpeg")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        p = subprocess.Popen(["ffmpeg", "-loglevel", "quiet", "-fflags", "nobuffer", "-f", "pulse", "-fragment_size", "4096", "-i", "page.monitor",
                              "-c:a", "libmp3lame", "-b:a", "192k", "-flush_packets", "1", "-f", "mp3", "-"], stdout=subprocess.PIPE)
        try:
            while True:
                some = p.stdout.read1(8192)
                if not some: break
                self.wfile.write(some)
                self.wfile.flush()
        except OSError: pass
        finally: p.kill(); p.wait()

WebSocketProxy(RequestHandlerClass=Page, listen_host=os.environ.get("LISTEN", "127.0.0.1"), listen_port=int(os.environ.get("PORT", "6080")),
               unix_target="/tmp/vnc.sock", web="/usr/share/novnc", heartbeat=30).start_server()
