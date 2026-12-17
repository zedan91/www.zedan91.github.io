#!/usr/bin/env python3
"""Fetch only missing NB Plaza laptop photographs; never changes prices or stock.
Fetch -> local visual review -> explicit approval -> apply. Requires Pillow/BS4.
"""
import argparse, hashlib, html, io, json, os, re, shutil, sys, time
from pathlib import Path
from urllib.parse import urlsplit, urljoin
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from PIL import Image, ImageOps
from bs4 import BeautifulSoup

INTERNAL='lib/data/pc-shop-catalog-v1512.json'
PUBLIC='PC-Build/pc-shop-storefront-v1512.json'
PLACEHOLDER='/assets/images/pc-product-unavailable.svg'
HOSTS={'www.nbplaza.com.my','nbplaza.com.my','cdn.nbplaza.com.my'}
Image.MAX_IMAGE_PIXELS=30_000_000

def safe(u):
    p=urlsplit(u)
    return p.scheme=='https' and p.hostname in HOSTS and not p.username and not p.password and p.port in (None,443)
def pid(u):
    m=re.search(r'/([0-9]+)(?:-[0-9]+)?-[^/]+\.html$',urlsplit(u).path)
    return m.group(1) if m else ''
def normal(s):return re.sub(r'[^a-z0-9]','',str(s).lower())
def active(p):return p.get('storeId')=='nb-plaza' and p.get('type')=='laptop' and p.get('supplierStock')!='not-listed'
def pending(p):return active(p) and p.get('photoUnavailable') is True

def get(u,limit):
    if not safe(u):raise ValueError('Unapproved source URL')
    time.sleep(.35)
    with urlopen(Request(u,headers={'User-Agent':'Mozilla/5.0 (AZOBSS catalog photo review; public product pages)'}),timeout=25) as r:
        if not safe(r.url):raise ValueError('Redirect outside supplier')
        b=r.read(limit+1)
        if len(b)>limit:raise ValueError('Response too large')
        return b,r.url

def details(p,raw,url):
    if pid(url)!=str(p['variantId']):raise ValueError('Redirect product ID mismatch')
    s=BeautifulSoup(raw,'html.parser');h=s.select_one('h1[itemprop=name],h1.h1,h1')
    if not h or normal(h.get_text(' ',strip=True))!=normal(p['name']):raise ValueError('Product title changed; manual verification needed')
    imgs=[]
    def add(u):
        if not u:return
        u=urljoin(url,u)
        if safe(u) and u not in imgs:imgs.append(u)
    # Detail gallery only, never related-product cards or global site artwork.
    for x in s.select('.product-cover img,.product-images img,.images-container img,.js-qv-product-images img,.product-cover picture source'):
        for key in ('data-image-large-src','data-full-size-image-url','data-src','src'):add(x.get(key))
    og=s.select_one('meta[property="og:image"]');add(og.get('content') if og else '')
    return imgs[:8]

def encode(raw):
    with Image.open(io.BytesIO(raw)) as im:
        im=ImageOps.exif_transpose(im); im.load()
        if min(im.size)<160:raise ValueError('Too small')
        if im.mode in ('RGBA','LA') or 'transparency' in im.info:
            im=im.convert('RGBA'); bg=Image.new('RGBA',im.size,'white');bg.alpha_composite(im);im=bg.convert('RGB')
        else:im=im.convert('RGB')
        im.thumbnail((800,800));b=io.BytesIO();im.save(b,'WEBP',quality=92,method=4);return b.getvalue()

def preview(root,work):
    work.mkdir(parents=True,exist_ok=True);(work/'images').mkdir(exist_ok=True)
    data=json.loads((root/INTERNAL).read_text(encoding='utf-8'));items=[p for p in data['products'] if pending(p)];results=[]
    cache=work/'review.json'
    old={r['id']:r for r in json.loads(cache.read_text(encoding='utf-8'))} if cache.exists() else {}
    for n,p in enumerate(items,1):
        id=p['id']; r=old.get(id)
        if r and r.get('name')==p['name'] and r.get('candidates') and all((work/c['file']).is_file() for c in r['candidates']):results.append(r);continue
        r={'id':id,'name':p['name'],'sourceUrl':p.get('sourceUrl',''),'candidates':[],'errors':[]}; urls=[]
        # The stored listing image is bound to this exact catalogue record. Still requires human visual approval.
        u=p.get('listingImageUrl','')
        if u and safe(u):urls.append(u)
        try:
            raw,url=get(p['sourceUrl'],8_000_000);urls.extend(details(p,raw,url))
        except HTTPError as e:
            r['errors'].append('Detail HTTP '+str(e.code))
            if e.code in (401,403,429):
                results.append(r);print('Supplier denied/rate limited; stopped without bypass.');break
        except Exception as e:r['errors'].append('Detail: '+str(e))
        denied=False
        for u in dict.fromkeys(urls):
            try:
                raw,_=get(u,15_000_000); data=encode(raw);digest=hashlib.sha256(data).hexdigest();file='images/'+digest[:24]+'.webp';(work/file).write_bytes(data)
                if not any(c['file']==file for c in r['candidates']):r['candidates'].append({'file':file,'source':u,'sha256':digest,'sourceSha256':hashlib.sha256(raw).hexdigest()})
            except HTTPError as e:
                r['errors'].append('Image HTTP '+str(e.code))
                if e.code in (401,403,429):denied=True;break
            except Exception as e:r['errors'].append('Image: '+str(e))
        results.append(r);print(f'{n}/{len(items)} {id}: {len(r["candidates"])} candidate(s)',flush=True)
        cache.write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
        if denied:print('Supplier denied/rate limited; stopped without bypass.');break
    cache.write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
    build_html(work,results);print('Review:',work/'review.html')

def build_html(work,rows):
    e=html.escape; body=[]
    for r in rows:
        cards=[]
        for j,c in enumerate(r['candidates']):
            # Optional crop removes only a detached top promotional banner. Reviewer verifies device stays intact.
            cards.append(f'<label class="card"><img loading="lazy" src="{e(c["file"],quote=True)}"><span><input type="radio" name="{e(r["id"])}" value="{j}"> Pilih foto {j+1}</span><a href="{e(c["source"],quote=True)}" target="_blank" rel="noopener">Sumber</a></label>')
        body.append(f'<section data-id="{e(r["id"])}"><h3>{e(r["name"])}</h3><p>{e(r["id"])} · <a href="{e(r["sourceUrl"],quote=True)}" target="_blank" rel="noopener">Produk asal</a></p><div class="grid">{"".join(cards) or "Tiada calon foto"}</div><label>Potong header atas (%): <input type="number" class="crop" value="0" min="0" max="45" step="1"></label> <label><input type="checkbox" class="approved"> Saya semak model, warna, grafik Office dan kawasan crop; foto sesuai.</label><p class="error">{e("; ".join(r["errors"]))}</p></section>')
    (work/'review.html').write_text('''<!doctype html><html lang="ms"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AZOBSS NB Plaza Photo Review</title><style>body{font:16px system-ui;margin:24px;background:#f4f6fa;color:#142237}header{position:sticky;top:0;background:white;padding:16px;border-bottom:1px solid #ccc;z-index:2}section{background:white;padding:18px;margin:14px 0;border-radius:10px}.grid{display:flex;flex-wrap:wrap;gap:10px}.card{border:1px solid #ccc;padding:8px;width:210px;display:grid;gap:6px}.card img{width:210px;height:210px;object-fit:contain}.error{color:#a33}button{padding:12px 24px;font-weight:bold}input[type=number]{width:60px}</style><header><h1>AZOBSS · NB Plaza Photo Review</h1><p>Pilih foto sebenar yang tepat. Utamakan foto tanpa iklan. Jika perlu, potong hanya header di atas produk; jangan potong laptop atau tanda pada produk. Semak semula preview selepas apply. Produk tanpa calon kekal pending.</p><button onclick="save()">Export approvals.json</button></header>'''+''.join(body)+'''<script>function save(){let result={};document.querySelectorAll('section').forEach(s=>{let x=s.querySelector('input[type=radio]:checked');if(x&&s.querySelector('.approved').checked){let crop=Number(s.querySelector('.crop').value);if(Number.isInteger(crop)&&crop>=0&&crop<=45)result[s.dataset.id]={candidate:Number(x.value),cropTopPercent:crop};}});let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));a.download='approvals.json';a.click();}</script></html>''',encoding='utf-8')

def apply(root,work,approval_file):
    reviews={r['id']:r for r in json.loads((work/'review.json').read_text(encoding='utf-8'))};approvals=json.loads(approval_file.read_text(encoding='utf-8'));paths=[root/INTERNAL,root/PUBLIC]; originals=[p.read_bytes() for p in paths];cat=[json.loads(b) for b in originals]; maps=[{x['id']:x for x in d['products']} for d in cat]; changes=[]; assets={}
    for id,a in approvals.items():
        p=maps[0].get(id);q=maps[1].get(id);r=reviews.get(id)
        if not p or not q or not r or not pending(p) or p['name']!=r['name'] or q['name']!=p['name'] or not q.get('photoUnavailable'):raise ValueError('Stale or invalid approval: '+id)
        idx=a['candidate'];top=a.get('cropTopPercent',0)
        if type(idx)!=int or not 0<=idx<len(r['candidates']) or type(top)!=int or not 0<=top<=45:raise ValueError('Invalid approval: '+id)
        c=r['candidates'][idx];file=(work/c['file']).resolve()
        if file.parent!=(work/'images').resolve():raise ValueError('Invalid image path')
        data=file.read_bytes()
        if hashlib.sha256(data).hexdigest()!=c['sha256'] or not safe(c['source']):raise ValueError('Candidate changed')
        if top:
            with Image.open(io.BytesIO(data)) as img:
                img=img.convert('RGB'); w,h=img.size; im=img.crop((0,round(h*top/100),w,h)); canvas=Image.new('RGB',(w,h),'white');canvas.paste(im,(0,(h-im.height)//2));b=io.BytesIO();canvas.save(b,'WEBP',quality=95,method=4);data=b.getvalue()
        dest='/PC-Build/images/shop/'+hashlib.sha256(data).hexdigest()[:24]+'.webp';assets[dest]=data
        for x in (p,q):x.update(image=dest,photoUnavailable=False,localImageVerified=True,imageCrop='full-image')
        p.update(mediaVerified=True,imageType='exact-product-photo-local',imageAudit='nb-photo-manual-review-v1757');q.update(imagePolicy='local-locked',replacedImage='')
        changes.append({'id':id,'name':p['name'],'source':c['source'],'image':dest,'cropTopPercent':top})
    if not changes:print('No approved photos. Nothing changed.');return
    if any(p.read_bytes()!=b for p,b in zip(paths,originals)):raise ValueError('Catalogue changed during approval. Rerun preview.')
    backup=work/('backup-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(exist_ok=False)
    for p,b in zip(paths,originals): (backup/p.name).write_bytes(b)
    for dest,data in assets.items():
        path=root/dest.lstrip('/');path.parent.mkdir(parents=True,exist_ok=True)
        if path.exists() and path.read_bytes()!=data:raise ValueError('Hash collision')
        if not path.exists():path.write_bytes(data)
    done=[]
    try:
        for p,d in zip(paths,cat):
            tmp=p.with_suffix('.photos.tmp');tmp.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');os.replace(tmp,p);done.append(p)
    except Exception:
        for p in done:p.write_bytes(originals[paths.index(p)])
        raise
    (backup/'applied.json').write_text(json.dumps(changes,ensure_ascii=False,indent=2),encoding='utf-8');print('Applied',len(changes),'approved photos. Backup:',backup);audit(root)

def audit(root):
    data=json.loads((root/INTERNAL).read_text(encoding='utf-8')); pub={p['id']:p for p in json.loads((root/PUBLIC).read_text(encoding='utf-8'))['products']}; rows=[p for p in data['products'] if active(p)];missing=[p for p in rows if p.get('photoUnavailable')];bad=[p['id'] for p in rows if not (root/p['image'].lstrip('/')).is_file() or pub.get(p['id'],{}).get('image')!=p['image'] or pub.get(p['id'],{}).get('photoUnavailable')!=p.get('photoUnavailable')];print(f'Active: {len(rows)} | Photos: {len(rows)-len(missing)} | Pending: {len(missing)} | Broken/mismatch: {len(bad)}');
    if bad:raise ValueError('Broken paths / inconsistent catalogs: '+', '.join(bad))

def main():
    a=argparse.ArgumentParser();a.add_argument('action',choices=['preview','apply','audit']);a.add_argument('--root',type=Path,default=Path(__file__).resolve().parent);a.add_argument('--work',type=Path,default=Path.home()/'AZOBSS-NBPLAZA-PHOTO-REVIEW');a.add_argument('--approvals',type=Path);args=a.parse_args();root=args.root.resolve();work=args.work.resolve()
    if args.action=='preview':preview(root,work)
    elif args.action=='apply':
        if not args.approvals:raise ValueError('--approvals is required')
        apply(root,work,args.approvals)
    else:audit(root)
if __name__=='__main__':
    try:main()
    except Exception as e:print('STOP:',e,file=sys.stderr);sys.exit(1)
