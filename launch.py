"""Open Bitgyeol outside ChatGPT, without a shell or script-policy changes."""
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.request
import webbrowser

root = Path(__file__).resolve().parent
url = 'http://127.0.0.1:18767/'

def healthy():
    try:
        with urllib.request.urlopen(url + '__bitgyeol_health', timeout=1) as reply:
            return reply.read() == b'bitgyeol-v5'
    except Exception:
        return False

if not healthy():
    subprocess.Popen([sys.executable, str(root / 'serve.py')], cwd=root,
                     creationflags=subprocess.CREATE_NO_WINDOW,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(30):
        if healthy():
            break
        time.sleep(.2)
    else:
        raise SystemExit('Could not start Bitgyeol. Port 18767 may be in use.')

candidates = []
for base in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'):
    candidates.append(Path(os.environ.get(base, 'C:/')) / 'Microsoft/Edge/Application/msedge.exe')
    candidates.append(Path(os.environ.get(base, 'C:/')) / 'Google/Chrome/Application/chrome.exe')
browser = next((p for p in candidates if p.is_file()), None)
if browser:
    subprocess.Popen([str(browser), '--app=' + url])
else:
    webbrowser.open(url)
