"""Public JavaScript SDK key, kept in local server memory only."""
import os
import re

JS_KEY = os.getenv('KAKAO_MAPS_JS_KEY', '')

def get():
    return {'javascriptKey':JS_KEY, 'configured':bool(JS_KEY)}

def configure(key):
    global JS_KEY
    value=str(key).strip()
    if value and not re.fullmatch(r'[A-Za-z0-9_-]{16,128}',value):
        raise ValueError('카카오 JavaScript 키 형식을 확인하세요. REST API 키가 아닌 JavaScript 키를 입력하세요.')
    JS_KEY=value
    return {'configured':bool(JS_KEY)}
