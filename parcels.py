"""Authenticated official cadastral adapter. Credentials stay in server memory."""
import json
import os
import urllib.parse
import urllib.request

SERVER_KEY = os.getenv('VWORLD_API_KEY', '').strip()
KEY = SERVER_KEY
DOMAIN = os.getenv('VWORLD_DOMAIN') or os.getenv('RENDER_EXTERNAL_URL') or 'http://127.0.0.1:18767'

def configure(key, domain):
    global KEY, DOMAIN
    if SERVER_KEY:
        return {'configured': True, 'managedByServer': True}
    KEY = str(key).strip()[:300]
    DOMAIN = str(domain).strip()[:300] or 'http://127.0.0.1:18767'
    return {'configured':bool(KEY)}

def query(bounds):
    if not KEY:
        return {'needsKey':True,'error':'공식 필지 경계를 불러오려면 VWorld 인증키가 필요합니다. 연결 설정 또는 필지 GeoJSON 가져오기를 사용하세요.'}
    west,south,east,north=[float(v) for v in bounds]
    if not (124<=west<east<=132 and 33<=south<north<=39 and east-west<=.012 and north-south<=.012):
        raise ValueError('한국 내 작은 영역으로 확대해서 필지를 불러오세요.')
    params={'service':'data','version':'2.0','request':'GetFeature','key':KEY,'domain':DOMAIN,
            'data':'LP_PA_CBND_BUBUN','format':'json','crs':'EPSG:4326','size':100,'page':1,
            'geometry':'true','attribute':'true','geomFilter':f'BOX({west},{south},{east},{north})'}
    url='https://api.vworld.kr/req/data?'+urllib.parse.urlencode(params)
    try:
        req=urllib.request.Request(url,headers={'User-Agent':'BitgyeolLightingPrototype/0.3'})
        with urllib.request.urlopen(req,timeout=25) as r:
            raw=r.read(8_000_001)
        if len(raw)>8_000_000:raise ValueError('조회 영역을 줄여주세요.')
        data=json.loads(raw).get('response',{})
        if data.get('status')!='OK':
            code=data.get('error',{}).get('code','')
            raise ValueError('VWorld 응답: '+str(code)+' · 인증키, 등록 도메인과 데이터 사용 승인을 확인하세요.')
        collection=data.get('result',{}).get('featureCollection',{'type':'FeatureCollection','features':[]})
        total=int(data.get('record',{}).get('total',len(collection.get('features',[]))))
        return {'collection':collection,'source':'VWorld 연속지적도','truncated':total>100,'total':total}
    except Exception as e:
        raise ValueError(str(e).replace(KEY,'[redacted]')) from None
