"""Local raster-to-wall draft. No remote AI requests or semantic claims."""
import base64
import io
import math
import cv2
import numpy as np
from PIL import Image, ImageOps


def image_payload(raw, mime, page=1):
    pages = 1
    if mime == 'application/pdf':
        import pymupdf
        doc = pymupdf.open(stream=raw, filetype='pdf')
        pages = len(doc)
        page = max(1, min(int(page), pages))
        p = doc[page - 1]
        scale = min(2, 1400 / max(p.rect.width, p.rect.height))
        pix = p.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        im = Image.open(io.BytesIO(pix.tobytes('png'))).convert('RGB')
        doc.close()
    else:
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
        if im.width * im.height > 40_000_000:
            raise ValueError('이미지는 4천만 픽셀 이하로 줄여주세요.')
        rgba = im.convert('RGBA')
        im = Image.new('RGBA', rgba.size, 'white')
        im.alpha_composite(rgba)
        im = im.convert('RGB')
    im.thumbnail((1400, 1400))
    b = io.BytesIO()
    im.save(b, format='PNG')
    return im, 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode(), pages


def analyze(payload):
    raw = base64.b64decode(payload['data'], validate=True)
    if len(raw) > 20_000_000:
        raise ValueError('20 MB 이하 도면을 사용하세요.')
    im, preview, pages = image_payload(raw, payload.get('mime', 'image/png'), payload.get('page', 1))
    w, h = im.size
    crop = payload.get('crop', [0, 0, 1, 1])
    x0, y0, x1, y1 = [max(0., min(1., float(n))) for n in crop]
    if x1 - x0 < .05 or y1 - y0 < .05:
        raise ValueError('도면 분석 영역을 더 넓게 지정하세요.')
    a, b, c, d = int(x0*w), int(y0*h), min(w, math.ceil(x1*w)), min(h, math.ceil(y1*h))
    gray = cv2.cvtColor(np.asarray(im)[b:d, a:c], cv2.COLOR_RGB2GRAY)
    threshold = max(30, min(240, int(payload.get('threshold', 160))))
    minimum = max(8, min(200, int(payload.get('minimum', 35))))
    thickness = max(1, min(7, int(payload.get('thickness', 2))))
    mask = cv2.threshold(gray, threshold, 255, cv2.THRESH_BINARY_INV)[1]
    kernel = np.ones((thickness, thickness), np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
    distances = cv2.distanceTransform(mask, cv2.DIST_L2, 3)
    nonzero = distances[distances > 0]
    merge_distance = max(6., min(32., float(np.percentile(nonzero, 90))*2.7)) if nonzero.size else 6.
    edges = cv2.Canny(mask, 50, 150)
    lines = cv2.HoughLinesP(edges, 1, np.pi / 360, threshold=max(15, minimum//2),
                            minLineLength=minimum, maxLineGap=5)
    segments = []
    if lines is not None:
        candidates = sorted(np.asarray(lines).reshape(-1,4).tolist(), key=lambda l: math.hypot(l[2]-l[0], l[3]-l[1]), reverse=True)
        for x, y, xx, yy in candidates:
            length = math.hypot(xx-x, yy-y)
            if length < minimum:
                continue
            duplicate = False
            for old in segments:
                ox, oy, oxx, oyy = old
                vx, vy = oxx-ox, oyy-oy
                olen = math.hypot(vx, vy)
                # Suppress multiple detections across the same thick wall.
                angle = abs((xx-x)*vy - (yy-y)*vx) / (length*olen)
                dist = abs((x-ox)*vy-(y-oy)*vx)/olen
                t0 = ((x-ox)*vx+(y-oy)*vy)/(olen*olen)
                t1 = ((xx-ox)*vx+(yy-oy)*vy)/(olen*olen)
                overlap = min(1., max(t0,t1))-max(0., min(t0,t1))
                if angle < .08 and dist < merge_distance and overlap > .55*length/olen:
                    duplicate = True
                    break
            if not duplicate:
                segments.append([x,y,xx,yy])
            if len(segments) >= 220:
                break
    result = [{'id':i+1,'x1':(x+a)/w,'y1':(y+b)/h,'x2':(xx+a)/w,'y2':(yy+b)/h,
               'kind':'wall','origin':'detected'} for i,(x,y,xx,yy) in enumerate(segments)]
    return {'image':preview,'width':w,'height':h,'pages':pages,'walls':result,
            'crop':[x0,y0,x1,y1], 'method':'로컬 OpenCV 선분 추정 · 벽/문/창 의미 인식 아님',
            'warning': '문자·가구가 벽으로 검출될 수 있습니다. 영역과 굵기를 조절하고 벽·창을 확인하세요.'}
