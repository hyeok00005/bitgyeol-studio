"""Small, user-triggered public-data requests, cached in memory."""
import concurrent.futures
import json
import math
import os
import re
import threading
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

CACHE = {}
LOCK = threading.Lock()
UA = 'BitgyeolLightingPrototype/0.3 (local architectural student prototype)'

def fetch_json(url, data=None, timeout=30):
    req = urllib.request.Request(url, data=data, headers={'User-Agent':UA,'Accept':'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read(12_000_001)
        if len(raw) > 12_000_000:
            raise ValueError('지도 데이터가 너무 큽니다. 조회 반경을 줄여주세요.')
        return json.loads(raw)

def cached(key, fn):
    with LOCK:
        old = CACHE.get(key)
        if old and time.time()-old[0] < 3600:
            return old[1]
    value = fn()
    with LOCK:
        CACHE[key] = (time.time(), value)
        if len(CACHE)>80:
            CACHE.pop(next(iter(CACHE)))
    return value

def search(query):
    query = query.strip()[:240]
    if len(query)<2:
        raise ValueError('주소나 장소를 두 글자 이상 입력하세요.')
    endpoint = os.getenv('BITGYEOL_GEOCODER', 'https://photon.komoot.io/api/')
    data = cached(('search',query), lambda:fetch_json(endpoint+'?'+urllib.parse.urlencode({'q':query,'limit':6})))
    results=[]
    for f in data.get('features',[]):
        p=f.get('properties',{}); lon,lat=f['geometry']['coordinates'][:2]
        label=', '.join(dict.fromkeys(str(p[k]) for k in ['name','housenumber','street','district','city','state','country'] if p.get(k)))
        results.append({'lat':lat,'lon':lon,'label':label})
    return {'results':results,'source':'Photon / OpenStreetMap'}

def number(value):
    try:
        m=re.match(r'^\s*([\d.]+)',str(value))
        return float(m[1]) if m else None
    except (ValueError,TypeError):
        return None

def surroundings(lat,lon,radius):
    lat,lon,radius=float(lat),float(lon),max(60,min(250,int(radius)))
    if not (-65<=lat<=65 and -180<=lon<=180):
        raise ValueError('좌표 범위를 확인하세요.')
    def xy(p):
        return [(p['lon']-lon)*111320*math.cos(math.radians(lat)), -(p['lat']-lat)*111320]
    def osm():
        around=f'(around:{radius},{lat:.6f},{lon:.6f})'
        q=f'[out:json][timeout:22];(way[building]{around};way[highway]{around};node[amenity]{around};);out geom;'
        endpoint=os.getenv('BITGYEOL_OVERPASS','https://overpass.private.coffee/api/interpreter')
        def retrieve():
            try:
                return fetch_json(endpoint+'?'+urllib.parse.urlencode({'data':q}),timeout=8)
            except Exception:
                # Small, cached, user-triggered map excerpt for this local prototype.
                # General/public deployments should use a dedicated Overpass provider.
                dy=radius/111320;dx=dy/math.cos(math.radians(lat))
                bbox=f'{lon-dx:.7f},{lat-dy:.7f},{lon+dx:.7f},{lat+dy:.7f}'
                req=urllib.request.Request('https://api.openstreetmap.org/api/0.6/map?bbox='+bbox,headers={'User-Agent':UA,'Accept':'application/xml'})
                with urllib.request.urlopen(req,timeout=20) as r:
                    raw=r.read(12_000_001)
                if len(raw)>12_000_000:raise ValueError('지도 데이터가 큽니다. 반경을 줄여주세요.')
                xml=ET.fromstring(raw);nodes={};elements=[]
                for node in xml.findall('node'):
                    p={'lat':float(node.attrib['lat']),'lon':float(node.attrib['lon'])}
                    nodes[node.attrib['id']]=p
                    tags={t.attrib['k']:t.attrib['v'] for t in node.findall('tag')}
                    if tags.get('amenity') and math.hypot(*xy(p))<=radius:
                        elements.append({'id':node.attrib['id'],**p,'tags':tags})
                for way in xml.findall('way'):
                    tags={t.attrib['k']:t.attrib['v'] for t in way.findall('tag')}
                    if not(tags.get('building') or tags.get('highway')):continue
                    geo=[nodes[nd.attrib['ref']] for nd in way.findall('nd') if nd.attrib['ref'] in nodes]
                    elements.append({'id':way.attrib['id'],'tags':tags,'geometry':geo})
                return {'elements':elements,'fallback':True}
        data=cached(('osm',round(lat,6),round(lon,6),radius),retrieve)
        buildings=[];roads=[];facilities=[]
        for e in data.get('elements',[]):
            tags=e.get('tags',{}); geo=e.get('geometry',[])
            if tags.get('building') and len(geo)>3:
                points=[xy(p) for p in geo]
                center=[sum(p[k] for p in points)/len(points) for k in [0,1]]
                if math.hypot(*center)>radius*1.8:continue
                if math.dist(points[0],points[-1])>1:
                    continue
                height=number(tags.get('height'));levels=number(tags.get('building:levels'))
                source='높이 태그' if height and height>0 else '층수 × 3 m 추정' if levels and levels>0 else '높이 미상 · 9 m 가정'
                height=max(2,min(250,height if height and height>0 else levels*3 if levels and levels>0 else 9))
                buildings.append({'id':str(e['id']),'name':tags.get('name',tags.get('building','건물')),'points':points,'height':height,'heightSource':source})
            elif tags.get('highway') and len(geo)>1:
                roads.append({'id':str(e['id']),'name':tags.get('name',tags['highway']),'points':[xy(p) for p in geo], 'width': min(25,max(2,number(tags.get('width')) or (4 if tags['highway'] in ['footway','path','service'] else 7)))})
            if tags.get('amenity') and 'lat' in e:
                facilities.append({'name':tags.get('name',tags['amenity']),'point':xy(e)})
        return {'buildings':buildings[:350],'roads':roads[:250],'facilities':facilities[:80],'mapSource':'© OpenStreetMap contributors · ODbL','mapProvider':'OSM 소규모 지도 읽기 (Overpass 대체)' if data.get('fallback') else 'Overpass'}
    def terrain():
        n=7;points=[]
        for j in range(n):
            for i in range(n):
                x=(i/(n-1)*2-1)*radius;z=(j/(n-1)*2-1)*radius
                points.append((lat-z/111320,lon+x/(111320*math.cos(math.radians(lat)))))
        params={'latitude':','.join(f'{p[0]:.6f}' for p in points),'longitude':','.join(f'{p[1]:.6f}' for p in points)}
        data=cached(('terrain',round(lat,6),round(lon,6),radius),lambda:fetch_json('https://api.open-meteo.com/v1/elevation?'+urllib.parse.urlencode(params),timeout=15))
        values=data['elevation']
        if len(values)!=n*n or any(v is None or not math.isfinite(v) for v in values):
            raise ValueError('고도 값이 누락되었습니다.')
        return {'size':n,'radius':radius,'values':values,'source':'Open-Meteo / Copernicus DEM GLO-90 · 약 90 m 해상도'}
    result={'lat':lat,'lon':lon,'radius':radius,'warnings':[]}
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        jobs={pool.submit(osm):'map',pool.submit(terrain):'terrain'}
        for job,kind in jobs.items():
            try:
                value=job.result()
                if kind=='map':result.update(value)
                else:result['terrain']=value
            except Exception as e:
                result['warnings'].append(('주변 지도' if kind=='map' else '지형 고도')+' 조회 실패: '+str(e)[:180])
    result.setdefault('buildings',[]);result.setdefault('roads',[]);result.setdefault('facilities',[])
    result.setdefault('terrain',None)
    return result
