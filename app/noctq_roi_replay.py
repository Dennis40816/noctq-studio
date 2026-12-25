"""Isolated, offline ROI replay package. Never submits a workflow or writes a board DB.

The package checks internal consistency, not authorship. It contains image data and
prompt text; treat it as sensitive. Only single-reference, large-canvas ROI jobs
with their original staged ComfyUI input and raw render are supported.
"""
import argparse
import hashlib
import io
import json
import re
import sqlite3
import sys
import zipfile
from contextlib import closing
from pathlib import Path
from PIL import Image, ImageChops, ImageOps

# The embedded Windows interpreter omits the script directory from sys.path.
if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from noctq_crop_composite import audit_decoded_png, compose_crop, plan_roi
from noctq_large_region import CONTEXT, aligned_crop, check_roi, widened
from noctq_quality import ring_offset, shift_colour
from noctq_region_grow import connected
from noctq_sizes import side_of
from noctq_workflow_receipt import export_png

SCHEMA = 'noctq-roi-replay/1'
MEMBERS = ('manifest.json','source.png','mask.png','roi.png','staged.png','raw.png','final.png')
OLD_RECIPE = {'context_px':90, 'reference_max_edge':1024, 'resize':'Pillow LANCZOS', 'max_aspect_error':0.032, 'compositor':'inward-feather-v1'}
# Since 16.0 the crop reaches the encoder at full size, and its shape is checked against the encoder's own rounding.
RECIPE = {'context_px':90, 'reference_max_edge':2752, 'resize':'Pillow LANCZOS', 'shape':'encoder-rounding-32', 'compositor':'inward-feather-v2-colour-match'}
# With the connected changes around the selection. They follow from the pictures in the package.
GROWN = {**RECIPE, 'compositor':'inward-feather-v3-connected'}
RECIPES = RECIPE, GROWN, {**RECIPE, 'reference_max_edge':2048}, OLD_RECIPE
MAX_FILE = 40 * 1024 * 1024
MAX_TOTAL = 160 * 1024 * 1024
ID = re.compile(r'[a-f0-9]{32}\Z')
OUTPUT = re.compile(r'NoctQ_Ref_([a-f0-9]{32})_00003_\.png\Z')

def sha(data): return hashlib.sha256(data).hexdigest()
def parse(data):
    def unique(pairs):
        d={}
        for k,v in pairs:
            if k in d: raise ValueError('Duplicate JSON key')
            d[k]=v
        return d
    return json.loads(data, object_pairs_hook=unique, parse_constant=lambda _: (_ for _ in ()).throw(ValueError('Invalid number')))

def read_file(root, name):
    root=Path(root).resolve(strict=True)
    if not isinstance(name,str) or Path(name).name != name: raise ValueError('Invalid filename')
    p=(root/name).resolve(strict=True)
    if p.parent != root or not p.is_file() or not 0 < p.stat().st_size <= MAX_FILE: raise ValueError('File outside authorized root or too large')
    return p.read_bytes()

def image(data):
    if not 0 < len(data) <= MAX_FILE: raise ValueError('Invalid image size')
    with Image.open(io.BytesIO(data),formats=['PNG']) as im:
        if getattr(im,'is_animated',False) or im.width*im.height>20_000_000 or max(im.size)>4096: raise ValueError('Unsupported PNG')
        im.verify()
    with Image.open(io.BytesIO(data),formats=['PNG']) as im:
        im.load()
        return im.copy(), dict(im.text)

def pixels_equal(a,b):
    return a.size==b.size and ImageChops.difference(a.convert('RGB'),b.convert('RGB')).getbbox() is None

def verify(parts):
    if set(parts)!=set(MEMBERS): raise ValueError('Unexpected package members')
    m=parse(parts['manifest.json'])
    if not isinstance(m,dict) or set(m)!={'schema','board_id','box','feather','recipe','settings','workflow_api','sha256'} or m['schema']!=SCHEMA or not isinstance(m['board_id'],str) or not ID.fullmatch(m['board_id']): raise ValueError('Invalid manifest')
    if m['recipe'] not in RECIPES: raise ValueError('Unsupported replay recipe')
    hashes=m['sha256']
    if not isinstance(hashes,dict) or set(hashes)!=set(MEMBERS[1:]) or any(hashes[k]!=sha(parts[k]) for k in MEMBERS[1:]): raise ValueError('Package hash mismatch')
    ims=[]
    try:
        for name in MEMBERS[1:]: ims.append(image(parts[name]))
        (src,_),(mask,_),(roi,_),(staged,_),(raw,rawmeta),(final,finalmeta)=ims
        if src.mode!='RGB' or mask.mode not in ('1','L') or roi.mode!='RGB' or staged.mode!='RGB' or final.mode!='RGB' or src.size!=mask.size or max(src.size)<=1024: raise ValueError('Unsupported ROI images')
        box,solid=plan_roi(mask,CONTEXT); box=widened(box,src.size); check_roi(box)
        if list(box)!=m['box'] or not pixels_equal(src.crop(box),roi): raise ValueError('ROI does not match source and mask')
        normalized=roi.copy(); normalized.thumbnail((m['recipe']['reference_max_edge'],)*2,Image.Resampling.LANCZOS)
        if not pixels_equal(normalized,staged): raise ValueError('Staged image does not match ROI normalization')
        feather=m['feather']
        if type(feather) is not int or not 0<=feather<=16: raise ValueError('Invalid feather')
        graph=parse(rawmeta.get('prompt',''))
        if graph!=parse(finalmeta.get('prompt','')): raise ValueError('Raw and final workflow differ')
        api={k:{x:v[x] for x in ('class_type','inputs')} for k,v in graph.items()}
        if api!=m['workflow_api']: raise ValueError('Workflow mismatch')
        from noctq_workflow_receipt import validate_graph
        mode,settings,refs,_,_,side=validate_graph(api,src.size,allow_region_4k=True)
        if mode!='reference' or len(refs)!=1 or settings!=m['settings']: raise ValueError('Workflow settings mismatch')
        if graph['4'].get('is_changed') != [sha(parts['staged.png'])]: raise ValueError('Workflow staged image digest mismatch')
        current=m['recipe']!=OLD_RECIPE
        dimensions=(box[2]-box[0],box[3]-box[1])
        if current:
            side=side or side_of(dimensions,raw.size)  # An edit that encodes its words once stores the sizes, not the side.
            if not side: raise ValueError('Raw picture does not have the shape of the crop')
        rendered=aligned_crop(raw,dimensions,side if current else None)
        expected_meta=f'roi-composite; inward-feather={feather}px; crop={box}; raw={raw.size}'
        used=mask
        if current:
            colour=ring_offset(src.crop(box),rendered,mask.crop(box))
            rendered=shift_colour(rendered,colour)
            expected_meta+=f'; colour={colour}'
        if m['recipe']==GROWN:
            used,gained=connected(src,rendered,mask,box)
            if not gained: raise ValueError('The selection did not grow')
            expected_meta+='; connected'
        if finalmeta.get('region_lock')!=expected_meta: raise ValueError('Compositing receipt mismatch')
        rebuilt=compose_crop(src,rendered,used,box,feather=feather)
        if not pixels_equal(rebuilt,final): raise ValueError('Rebuilt pixels differ from final')
        audit=audit_decoded_png(src,rebuilt,used)
        if not audit['passed_pixel_gate']: raise ValueError('Pixel audit failed')
        buf=io.BytesIO();rebuilt.save(buf,'PNG')
        return m,audit,buf.getvalue()
    finally:
        for im,_ in ims: im.close()

def read_package(path):
    path=Path(path)
    if path.stat().st_size>MAX_TOTAL: raise ValueError('Package too large')
    with zipfile.ZipFile(path) as z:
        infos=z.infolist()
        if len(infos)!=len(MEMBERS) or set(x.filename for x in infos)!=set(MEMBERS) or any(x.is_dir() or x.file_size>MAX_FILE or x.flag_bits & 1 for x in infos) or sum(x.file_size for x in infos)>MAX_TOTAL: raise ValueError('Invalid archive members')
        return {i.filename:z.read(i) for i in infos}

def preflight(db,jid,source_root,output_root,input_root):
    """Cheap candidate check: metadata and files only; build() remains authoritative."""
    if not isinstance(jid,str) or not ID.fullmatch(jid): raise ValueError('Invalid job ID')
    uri=Path(db).resolve(strict=True).as_uri()+'?mode=ro'
    with closing(sqlite3.connect(uri,uri=True)) as c:
        row=c.execute('SELECT status,archived_at,reference,result,options FROM jobs WHERE id=?',(jid,)).fetchone()
    if not row or row[0]!='done' or row[1] is not None: raise ValueError('Job unavailable')
    _,_,reference,result,options=row; result=parse(result); options=parse(options)
    expected=f'board-{jid}.png'; mask=f'board-{jid}-mask.png'; roi=f'board-{jid}-roi.png'
    if (reference!=expected or options.get('region_mask')!=mask or options.get('reference2')
        or options.get('reference3') or options.get('size') or result.get('source')!=roi
        or result.get('_region_source')!=roi): raise ValueError('Unsupported ROI job')
    outroot=Path(output_root).resolve(strict=True); final=Path(result['image_path']).resolve(strict=True)
    if final.parent!=outroot or not OUTPUT.fullmatch(final.name): raise ValueError('Invalid output')
    report=export_png(final,authorized_root=outroot,allow_region_4k=True)
    refs=report['reference_assets']; settings=report['settings']
    if (len(refs)!=1 or not refs[0].get('sha256') or report['workflow_api']['8']['inputs']['filename_prefix']!=final.name.removesuffix('_00003_.png')
        or any(result.get(k)!=settings[k] for k in ('seed','steps','cfg'))
        or result.get('size')!=[settings['width'],settings['height']]): raise ValueError('Inconsistent receipt')
    box=result.get('region_roi')
    if (not isinstance(box,list) or len(box)!=4 or any(type(v) is not int for v in box)
        or result.get('_region_roi')!=box or result.get('_region_dimensions')!=[box[2]-box[0],box[3]-box[1]]): raise ValueError('Invalid crop')
    def exists(root,name):
        root=Path(root).resolve(strict=True)
        if not isinstance(name,str) or Path(name).name!=name:raise ValueError('Invalid filename')
        f=(root/name).resolve(strict=True)
        if f.parent!=root or not f.is_file() or not 0<f.stat().st_size<=MAX_FILE:raise ValueError('Missing file')
    for name in (reference,mask,roi):exists(source_root,name)
    exists(outroot,final.name.replace('_00003_','_00001_'));exists(input_root,refs[0]['basename'])
    return True

def build(db,jid,source_root,output_root,input_root):
    if not ID.fullmatch(jid): raise ValueError('Invalid job ID')
    uri=Path(db).resolve(strict=True).as_uri()+'?mode=ro'
    with closing(sqlite3.connect(uri,uri=True)) as c:
        row=c.execute('SELECT status,archived_at,reference,result,options FROM jobs WHERE id=?',(jid,)).fetchone()
    if not row or row[0]!='done' or row[1] is not None: raise ValueError('Job unavailable')
    _,_,reference,result,options=row; result=parse(result); options=parse(options)
    expected=f'board-{jid}.png'; mask=f'board-{jid}-mask.png'; roi=f'board-{jid}-roi.png'
    if reference!=expected or options.get('region_mask')!=mask or options.get('reference2') or options.get('reference3') or options.get('size') or result.get('source')!=roi or result.get('_region_source')!=roi: raise ValueError('Unsupported or inconsistent job receipt')
    outroot=Path(output_root).resolve(strict=True); finalpath=Path(result['image_path']).resolve(strict=True)
    match=OUTPUT.fullmatch(finalpath.name)
    if finalpath.parent!=outroot or not match: raise ValueError('Final outside authorized output root')
    rawname=finalpath.name.replace('_00003_','_00001_')
    report=export_png(finalpath,authorized_root=outroot,allow_region_4k=True)
    refs=report['reference_assets']
    if len(refs)!=1 or refs[0]['sha256'] is None: raise ValueError('Missing staged input receipt')
    if report['workflow_api']['8']['inputs']['filename_prefix'] != finalpath.name.removesuffix('_00003_.png'): raise ValueError('Output filename and workflow disagree')
    parts={'source.png':read_file(source_root,reference),'mask.png':read_file(source_root,mask),'roi.png':read_file(source_root,roi),'staged.png':read_file(input_root,refs[0]['basename']),'raw.png':read_file(outroot,rawname),'final.png':read_file(outroot,finalpath.name)}
    settings=report['settings']
    if any(result.get(k)!=settings[k] for k in ('seed','steps','cfg')) or result.get('size')!=[settings['width'],settings['height']]: raise ValueError('Job and workflow settings differ')
    box=result.get('region_roi'); feather=result.get('region_feather',0)
    if result.get('_region_roi')!=box or result.get('_region_dimensions')!=[box[2]-box[0],box[3]-box[1]]: raise ValueError('Job crop fields differ')
    m=dict(schema=SCHEMA,board_id=jid,box=box,feather=feather,recipe=(GROWN if result.get('region_grown') else RECIPE if result.get('encode_side') else OLD_RECIPE).copy(),settings=settings,workflow_api=report['workflow_api'],sha256={k:sha(v) for k,v in parts.items()})
    parts['manifest.json']=json.dumps(m,ensure_ascii=True,sort_keys=True,separators=(',',':')).encode()
    verify(parts)
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for n in MEMBERS: z.writestr(n,parts[n])
    return m,buf.getvalue()

def create(db,jid,source_root,output_root,input_root,dest):
    m,data=build(db,jid,source_root,output_root,input_root)
    with Path(dest).open('xb') as f: f.write(data)
    return m

def main():
    p=argparse.ArgumentParser(description=__doc__); sub=p.add_subparsers(dest='command',required=True)
    c=sub.add_parser('create'); c.add_argument('--db',required=True); c.add_argument('--job',required=True); c.add_argument('--source-root',required=True); c.add_argument('--output-root',required=True); c.add_argument('--input-root',required=True); c.add_argument('--package',required=True)
    r=sub.add_parser('replay'); r.add_argument('--package',required=True); r.add_argument('--output',required=True)
    a=p.parse_args()
    if a.command=='create':
        m=create(a.db,a.job,a.source_root,a.output_root,a.input_root,a.package); print(json.dumps({'created':a.package,'schema':m['schema'],'job':m['board_id']}))
    else:
        m,audit,png=verify(read_package(a.package))
        with Path(a.output).open('xb') as f:f.write(png)
        print(json.dumps({'output':a.output,'job':m['board_id'],'audit':audit,'pixel_match':True}))
if __name__=='__main__': main()
