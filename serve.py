"""Cloud & local server for Bitgyeol (Site & Daylight Studio).

Secrets (VWORLD_API_KEY, VWORLD_DOMAIN) are read exclusively from environment
variables or runtime memory — never stored in code or shared files.
"""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import json
import os
import re
import sys
import threading
import time
from urllib.parse import urlparse, parse_qs
import urllib.request

sys.path.insert(0, str(Path(__file__).parent / '.runtime'))

from geodata import search, surroundings
import parcels
import kakao_config

SEARCH_LOCK = threading.Lock()
LAST_SEARCH = 0
VWORLD_TILE_RE = re.compile(r'^/api/vworld-tile/(Base|gray|midnight|Hybrid|Satellite)/(\d{1,2})/(\d{1,7})/(\d{1,7})\.(png|jpeg)$')


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(Path(__file__).parent / 'dist'), **kwargs)

    def end_headers(self):
        if not self.path.startswith('/api/'):
            self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def _same_origin_ok(self):
        origin = self.headers.get('Origin', '').strip()
        if not origin:
            return True
        parsed = urlparse(origin)
        host = (self.headers.get('Host') or '').strip().lower()
        origin_host = parsed.netloc.lower()
        if host and origin_host == host:
            return True
        return parsed.hostname in ('127.0.0.1', 'localhost')

    def do_GET(self):
        if self.path == '/__bitgyeol_health' or self.path == '/healthz':
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.end_headers()
            self.wfile.write(b'bitgyeol-v3-web')
            return

        tile_match = VWORLD_TILE_RE.match(urlparse(self.path).path)
        if tile_match:
            if not parcels.KEY:
                self.send_response(404)
                self.end_headers()
                return
            layer, z, y, x, ext = tile_match.groups()
            upstream = f'https://api.vworld.kr/req/wmts/1.0.0/{parcels.KEY}/{layer}/{z}/{y}/{x}.{ext}'
            try:
                req = urllib.request.Request(upstream, headers={'User-Agent': 'BitgyeolStudio/3.0'})
                with urllib.request.urlopen(req, timeout=12) as resp:
                    data = resp.read(2_000_000)
                    ctype = resp.headers.get('Content-Type', f'image/{ext}')
                self.send_response(200)
                self.send_header('Content-Type', ctype)
                self.send_header('Cache-Control', 'public, max-age=86400')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except Exception:
                self.send_response(502)
                self.end_headers()
            return

        if self.path.startswith('/api/'):
            try:
                url = urlparse(self.path)
                args = parse_qs(url.query)
                if url.path == '/api/vworld-status':
                    result = {'configured': bool(parcels.KEY), 'provider': 'VWorld' if parcels.KEY else 'OSM'}
                elif url.path == '/api/search':
                    global LAST_SEARCH
                    with SEARCH_LOCK:
                        if time.monotonic() - LAST_SEARCH < 1:
                            return self.send_json({'error': '잠시 후 검색하세요.'}, 429)
                        LAST_SEARCH = time.monotonic()
                    result = search(args.get('q', [''])[0])
                elif url.path == '/api/context':
                    result = surroundings(args['lat'][0], args['lon'][0], args.get('radius', ['150'])[0])
                elif url.path == '/api/parcels':
                    result = parcels.query([args[k][0] for k in ['west', 'south', 'east', 'north']])
                elif url.path == '/api/kakao-config':
                    result = kakao_config.get()
                else:
                    return self.send_json({'error': '없는 API입니다.'}, 404)
                self.send_json(result)
            except Exception as e:
                self.send_json({'error': str(e)[:250]}, 502)
            return

        super().do_GET()

    def send_json(self, value, status=200):
        data = json.dumps(value, ensure_ascii=False, allow_nan=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if not self._same_origin_ok():
            return self.send_json({'error': '다른 웹사이트의 요청은 허용되지 않습니다.'}, 403)
        if self.path not in ('/api/analyze', '/api/parcel-config', '/api/kakao-config'):
            return self.send_json({'error': '없는 API입니다.'}, 404)
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 28_000_000:
                return self.send_json({'error': '20 MB 이하 파일을 사용하세요.'}, 413)
            payload = json.loads(self.rfile.read(length))
            if self.path == '/api/kakao-config':
                result = kakao_config.configure(payload.get('key', ''))
            elif self.path == '/api/parcel-config':
                result = parcels.configure(payload.get('key', ''), payload.get('domain', ''))
            else:
                try:
                    from modeling import analyze
                except ModuleNotFoundError:
                    return self.send_json({'error': '도면 자동 분석 패키지(OpenCV)가 서버에 설치되지 않았습니다.'}, 503)
                result = analyze(payload)
            self.send_json(result)
        except Exception as e:
            self.send_json({'error': str(e)[:200]}, 400)

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    port = int(os.environ.get('PORT', '18767'))
    host = '0.0.0.0' if os.environ.get('PORT') or os.environ.get('RENDER') else '127.0.0.1'
    print(f'Bitgyeol server listening on http://{host}:{port}', flush=True)
    ThreadingHTTPServer((host, port), Handler).serve_forever()
