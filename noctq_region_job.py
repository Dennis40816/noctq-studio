"""Workbench adapter for same-canvas, explicit mask compositing."""
import base64
import binascii
import io
from pathlib import Path
import re
from urllib.parse import parse_qsl,urlsplit,urlunsplit,urlencode
from PIL import Image, ImageChops, PngImagePlugin, UnidentifiedImageError
from noctq_region_lock import preserve_region, shrink
MASK_LIMIT=4*1024**2
FEATHER=4

def validate_region_upload(text, base, dest):
    if not isinstance(text,str) or len(text)>((MASK_LIMIT+2)//3)*4:
        raise ValueError('遮罩須為 4 MiB 以下的灰階 PNG。')
    try:
        raw=base64.b64decode(text,validate=True)
        if not raw or len(raw)>MASK_LIMIT:
            raise ValueError('遮罩須為 4 MiB 以下的灰階 PNG。')
        with Image.open(io.BytesIO(raw),formats=['PNG']) as mask, Image.open(base) as original:
            if mask.mode not in ('1','L') or getattr(mask,'is_animated',False):
                raise ValueError('遮罩須為單張灰階 PNG（白色改、黑色保留）。')
            if mask.size != original.size or max(original.size)>1024:
                raise ValueError('選區必須和底圖同尺寸，長邊不超過 1024 px。')
            white=mask.convert('L').point([0]*128+[255]*128)
            if white.getextrema() != (0,255) or shrink(white,FEATHER).getbbox() is None:
                raise ValueError('遮罩需同時有保留區、改動區，且選區不能太窄。')
            with dest.open('xb') as stream:
                white.save(stream,'PNG')
    except (UnidentifiedImageError, binascii.Error, Image.DecompressionBombError) as exc:
        raise ValueError('無法讀取灰階 PNG 遮罩。') from exc

def save_locked_region(base, mask_path, result, *, feather=None, exact=True):
    feather=FEATHER if feather is None else feather
    source=Path(result['image_path'])
    if not re.fullmatch(r'NoctQ_Ref_[a-f0-9]{32}_00001_\.png',source.name):
        raise ValueError('找不到可合成的原生改圖輸出。')
    dest=source.with_name(source.name.replace('_00001_','_00003_'))
    with Image.open(base) as original, Image.open(mask_path) as mask, Image.open(source) as render:
        if original.size!=render.size:
            raise ValueError(f'選區無法套用：底圖為 {original.width}×{original.height}，生圖為 {render.width}×{render.height}。未縮放或寫入合成結果。')
        result_image=preserve_region(original,render,mask,feather)
        if ImageChops.difference(original.convert('RGB'),result_image).getbbox() is None:
            raise ValueError('選區沒有產生可見改動，未採用成品；請調整指令或遮罩後重試。')
        meta=PngImagePlugin.PngInfo()
        for key,value in render.text.items():
            if isinstance(value,str):meta.add_text(key,value)
        meta.add_text('region_lock',f'explicit-mask; inward-feather={feather}px')
        with dest.open('xb') as stream:
            result_image.save(stream,'PNG',pnginfo=meta,compress_level=3)
    with Image.open(dest,formats=['PNG']) as check:
        check.verify()
    parts=urlsplit(result['image_url'])
    params=dict(parse_qsl(parts.query));params['filename']=dest.name
    return dict(result,image_path=str(dest),image_url=urlunsplit(parts._replace(query=urlencode(params))))

