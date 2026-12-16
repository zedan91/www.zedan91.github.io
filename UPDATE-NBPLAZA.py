#!/usr/bin/env python3
"""Refresh only NB Plaza laptops. No network actions except public GET requests."""
import argparse, copy, hashlib, json, os, re, sys, time, shutil, tempfile, csv
from datetime import datetime, timezone, timedelta
from decimal import Decimal, ROUND_CEILING
from pathlib import Path
from urllib.parse import urljoin, urlsplit, urlunsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from bs4 import BeautifulSoup

BASE='https://www.nbplaza.com.my/21-laptop'
REQUESTED=BASE+'?order=product.date_add.desc&resultsPerPage=9999'
HOSTS={'www.nbplaza.com.my','nbplaza.com.my'}
PUBLIC='PC-Build/pc-shop-storefront-v1512.json'
INTERNAL='lib/data/pc-shop-catalog-v1512.json'
PLACEHOLDER='/assets/images/pc-product-unavailable.svg'
BRANDS={'acer':'Acer','asus':'ASUS','apple':'Apple','dell':'Dell','gigabyte':'Gigabyte','hp':'HP','joi':'JOI','lenovo':'Lenovo','microsoft':'Microsoft','msi':'MSI','huawei':'Huawei','illegear':'ILLEGEAR','razer':'Razer','samsung':'Samsung'}

def clean(t): return re.sub(r'\s+',' ',str(t or '')).strip()
def safe_url(url):
    u=urlsplit(url); return u.scheme=='https' and u.hostname in HOSTS and not u.username and not u.password and u.port in (None,443)
def product_id(url):
    if not safe_url(url): return None
    m=re.fullmatch(r'/([a-z0-9-]+)-laptop/(\d+)(?:-\d+)?-[^/]+\.html',urlsplit(url).path,re.I)
    return (m.group(2),m.group(1).lower()) if m and m.group(1).lower() in BRANDS else None

def pid_url(url):
    m=re.search(r'/(\d+)(?:-\d+)?-[^/]+\.html$',urlsplit(url).path)
    return m.group(1) if m else None

def is_nb(p): return p.get('type','').lower()=='laptop' and (re.fullmatch(r'nb-plaza-p\d+',str(p.get('id',''))) is not None or p.get('storeId')=='nb-plaza')
def soup(html): return BeautifulSoup(html,'html.parser')
def number_price(s):
    s=clean(s).replace(',','');m=re.fullmatch(r'(?:RM\s*)?(\d+(?:\.\d{1,2})?)',s,re.I)
    if not m:return None
    n=Decimal(m.group(1));return n if 100<=n<=100000 else None

def selling(cost):
    c=Decimal(str(cost));rate=Decimal('0.15' if c<=2500 else '0.12' if c<=4000 else '0.10' if c<=6000 else '0.09' if c<=8000 else '0.08' if c<=10000 else '0.07')
    return int(((c+max(c*rate,Decimal(250)))/10).to_integral_value(rounding=ROUND_CEILING)*10)

class Fetch:
    def __init__(self, delay=0.8):self.delay=delay
    def __call__(self,url):
        if not safe_url(url):raise ValueError('Unapproved source '+url)
        for attempt in range(3):
            time.sleep(self.delay)
            try:
                req=Request(url,headers={'User-Agent':'AZOBSS-Catalog-Refresh/1.0 (public product catalog; contact: www.azobss.com)','Accept':'text/html,application/xhtml+xml','Accept-Language':'en-MY,en;q=0.9'})
                with urlopen(req,timeout=35) as r:
                    if not safe_url(r.url):raise ValueError('Redirect outside NB Plaza')
                    data=r.read(30_000_001)
                    if len(data)>30_000_000:raise ValueError('Page too large')
                    return data.decode(r.headers.get_content_charset() or 'utf-8',errors='replace'),r.url
            except HTTPError as e:
                if e.code in (401,403,429):raise RuntimeError(f'Source denied/rate limited ({e.code}); no bypass attempted') from e
                if e.code not in (500,502,503,504):raise
                if attempt==2:raise
                time.sleep(3*(attempt+1))
            except (OSError,TimeoutError):
                if attempt==2:raise
                time.sleep(3*(attempt+1))

def listing(html,url):
    s=soup(html); cards=s.select('#js-product-list article.product-miniature, #js-product-list .product-miniature, .products article.product-miniature, .products .product-miniature')
    if not cards:raise ValueError('No product cards; source layout changed or access blocked')
    total=None
    for node in s.select('#js-product-list-top, .total-products, .pagination, #js-product-list-bottom'):
        m=re.search(r'(?:showing\s+[\d,]+\s*[-–]\s*[\d,]+\s+of\s+|there\s+are\s+)([\d,]+)\s+(?:item|product)',clean(node.get_text(' ',strip=True)),re.I)
        if m:total=int(m.group(1).replace(',',''));break
    if total is None:
        m=re.search(r'Showing\s+[\d,]+\s*[-–]\s*[\d,]+\s+of\s+([\d,]+)\s+item',clean(s.get_text(' ',strip=True)),re.I)
        if m:total=int(m.group(1).replace(',',''))
    if total is None or total<1 or total>5000:raise ValueError('Cannot verify category item count')
    rows={}
    for c in cards:
        a=c.select_one('.product-title a[href], h2 a[href], h3 a[href], a.product-thumbnail[href], a.thumbnail[href]')
        if not a:raise ValueError('Product card missing link')
        href=urljoin(url,a['href']); pid=pid_url(href)
        if not pid or not safe_url(href):raise ValueError('Cannot identify category product: '+href)
        title=clean(a.get_text(' ',strip=True) or a.get('title'))
        if not title:
            t=c.select_one('.product-title');title=clean(t.get_text(' ',strip=True)) if t else ''
        if not title:raise ValueError('No listing product title')
        rows[pid]={'url':href,'title':title}
    nxt=None
    for a in s.select('.pagination a[rel=next][href], .pagination a.next[href], a[rel=next][href], link[rel=next][href]'):
        u=urljoin(url,a['href'])
        if safe_url(u) and urlsplit(u).path.rstrip('/')=='/21-laptop':nxt=u;break
    return rows,total,nxt

def crawl_listing(fetch):
    try:
        html,url=fetch(REQUESTED);rows,total,nxt=listing(html,url)
        if len(rows)==total:return rows,total
        print(f'Full-page request returned {len(rows)}/{total}; using pagination.')
    except (ValueError,HTTPError,RuntimeError) as e:
        if isinstance(e,RuntimeError):raise
        print('Full-page URL unavailable; using category pagination:',e)
    url=BASE; seen=set(); allrows={}; expected=None
    while url:
        if url in seen or len(seen)>=250:raise ValueError('Pagination loop or page limit')
        seen.add(url);html,actual=fetch(url);rows,total,nxt=listing(html,actual)
        if expected is None:expected=total
        if expected!=total:raise ValueError('Category count changed while reading')
        if set(allrows)&set(rows):raise ValueError('Duplicate products across pages; rerun after category stabilizes')
        allrows.update(rows);print(f'Category {len(allrows)}/{expected}',flush=True)
        if len(allrows)==expected:return allrows,expected
        if len(allrows)>expected or not nxt:raise ValueError('Incomplete category pagination')
        url=nxt
    raise ValueError('Incomplete category')

def norm(t):return re.sub('[^a-z0-9]','',str(t).lower())
def text_lines(node):
    if not node:return []
    return [clean(x) for x in node.stripped_strings if 2<=len(clean(x))<=350]

def parse_detail(html,url,expected):
    s=soup(html);identity=product_id(url)
    if not identity or identity[0]!=expected:raise ValueError('Product identity mismatch after redirect')
    pid,brand=identity
    h=s.select_one('h1[itemprop=name], h1.h1, h1')
    title=clean(h.get_text(' ',strip=True)) if h else ''
    if not title or not re.search(r'\b(laptop|notebook|macbook|surface)\b',title,re.I) or re.search(r'\b(?:printer|all.in.one pc|desktop pc|laptop bag|laptop stand|laptop sleeve|laptop charger)\b',title,re.I):raise ValueError('Not a verified laptop title')
    main=s.select_one('#main') or s
    form=s.select_one('#add-to-cart-or-refresh, form#add-to-cart-or-refresh, form[action*="cart"] input[name=id_product]')
    if form and form.name=='input':form=form.find_parent('form')
    if form:
        ids=form.select('input[name=id_product]')
        if ids and any(str(i.get('value'))!=pid for i in ids):raise ValueError('Form product ID mismatch')
    # Exact visible current price, not crossed-out price, related products or price ranges.
    prices=set()
    for node in main.select('.product-prices .current-price [itemprop=price], .product-prices .current-price [content], .product-prices .current-price .current-price-value, .product-prices .current-price span, .product-price [itemprop=price]'):
        p=number_price(node.get('content') or node.get('data-price') or node.get_text(' ',strip=True))
        if p is not None:prices.add(p)
    if not prices:
        node=main.select_one('.product-prices .current-price')
        if node:
            p=number_price(node.get_text(' ',strip=True))
            if p:prices.add(p)
    if len(prices)!=1:raise ValueError('Missing or conflicting current price')
    price=prices.pop()
    # Stock only from selected product availability, never nearby recommendations.
    labels=[]
    for n in main.select('#product-availability, .product-availability'):
        labels.append(clean(n.get_text(' ',strip=True)))
    t=' '.join(labels).lower(); t=re.sub(r'\s+',' ',t)
    out=bool(re.search(r'out.of.stock|sold out|not in stock|not available|unavailable|no stock|habis stok',t))
    avail=bool(re.search(r'\bin stock\b|\bavailable\b|ready stock',t)) and not out
    stock='out-of-stock' if out else 'in-stock' if avail else 'unknown'
    if re.search(r'pre.order|back.order|on order|coming soon|lead time',t):stock='unknown'
    # If multiple options are offered, only the explicitly selected/base configuration
    # is recorded, and it remains quote-only. No other option inherits its price/stock.
    variants=s.select('.product-variants select, .product-variants input[type=radio]')
    selected=[]; has_options=False; unresolved=False
    for n in s.select('.product-variants .product-variants-item'):
        label=n.select_one('.control-label');label=clean(label.get_text(' ',strip=True)) if label else 'Option'
        opts=n.select('select option, input[type=radio]'); has_options|=len(opts)>1
        chosen=n.select_one('select option[selected], input[type=radio][checked]')
        if chosen:
            val=clean(chosen.get_text(' ',strip=True) or chosen.get('title') or chosen.get('aria-label') or chosen.get('data-label'))
            if not val and chosen.parent:val=clean(chosen.parent.get_text(' ',strip=True))
            if not val:unresolved=True
            else:selected.append(label+': '+val)
        elif len(opts)>1:unresolved=True
    specs=[]
    def add(x):
        x=clean(x)
        if x and len(x)<=350 and x not in specs and not re.search(r'https?://|add to cart|whatsapp|\bRM\s*[\d,]+',x,re.I):specs.append(x)
    add('Model: '+title)
    for x in selected:add(x)
    for dt in main.select('.product-features dt, dl.data-sheet dt'):
        dd=dt.find_next_sibling('dd')
        if dd:add(clean(dt.get_text(' ',strip=True))+': '+clean(dd.get_text(' ',strip=True)))
    for n in main.select('[id^=product-description-short] li, .product-description-short li, .product-information .product-description li'):
        add(n.get_text(' ',strip=True))
    # fallback to explicit title components, with no inferred configuration.
    if len(specs)<4:
        m=re.search(r'\(([^()]*)\)\s*[^()]*$',title)
        if m:
            for part in m.group(1).split(','):add('Configuration: '+part.strip())
    if len(specs)<3:raise ValueError('Insufficient source specifications')
    # Existing stable product IDs refer to product-level records, not all combinations.
    # Do not publish ambiguous selection, unknown stock or zero price as current.
    if variants and not selected and has_options:unresolved=True
    # Variant groups not recognized by the parser are not priced as a single SKU.
    if variants and not s.select('.product-variants .product-variants-item'):unresolved=True
    if unresolved:stock='unknown'
    return {'id':'nb-plaza-p'+pid,'pid':pid,'brand':BRANDS[brand],'title':title,'url':url,'cost':float(price),'stock':stock,'specs':specs[:40],'selectedOptions':selected,'hasOptions':has_options,'unresolvedOptions':unresolved}

def sha(b):return hashlib.sha256(b).hexdigest()
def read_catalog(p):
    data=p.read_bytes();d=json.loads(data)
    if not isinstance(d,dict) or d.get('version')!=1512 or not isinstance(d.get('products'),list):raise ValueError('Unexpected catalogue schema: '+str(p))
    ids=[x.get('id') for x in d['products']]
    if None in ids or len(ids)!=len(set(ids)):raise ValueError('Duplicate or missing existing IDs: '+str(p))
    return d,data

def verified_photo(root,old,new):
    # Preserve only a verified local photo on matching product identity/title; never promote raw supplier art.
    img=str(old.get('image',''))
    return old.get('localImageVerified') is True and norm(old.get('name'))==norm(new['title']) and bool(re.fullmatch(r'/PC-Build/images/shop/[a-f0-9]{24}\.webp',img)) and (root/img.lstrip('/')).is_file()

def build_catalogs(root,internal,public,rows,stamp):
    oldi={p['id']:p for p in internal['products'] if is_nb(p)}; oldp={p['id']:p for p in public['products'] if is_nb(p)}
    newi={};newp={}; audit=[]
    for r in rows:
        id=r['id'];i=copy.deepcopy(oldi.get(id,{}));p=copy.deepcopy(oldp.get(id,{}));
        status=r['stock']; eligible=status=='in-stock' and not r['unresolvedOptions'];price=selling(r['cost']) if eligible else 0
        # Explicitly clear stale image metadata for new/changed title.
        photo=verified_photo(root,i or p,r);img=(i or p).get('image') if photo else PLACEHOLDER
        common={'id':id,'type':'laptop','category':'Laptop','name':r['title'],'displayName':((p.get('displayName') or i.get('displayName') or r['title']) if norm((i or p).get('name'))==norm(r['title']) else r['title']),'brand':r['brand'],'specs':r['specs'],'image':img,'localImageVerified':True,'photoUnavailable':not photo,'imageCrop':'full-image','requiresConfirmation':True,'available':False,'availability':'unknown' if eligible else ('unavailable' if status=='out-of-stock' else 'unknown'),'supplierStock':status,'supplierStockCheckedAt':stamp,'presentationVersion':1517}
        i.update(common);i.update({'variantId':r['pid'],'productTitle':r['title'],'sourceName':'NB Plaza','storeId':'nb-plaza','sourceUrl':r['url'],'sourceProvider':'html','sourceVerified':True,'specVerified':True,'mediaVerified':photo,'sourceMatch':[r['title']],'snapshotPrice':r['cost'],'snapshotPriceClear':eligible,'snapshotCheckedAt':stamp,'sourceCheckedAt':stamp,'importedCatalog':True,'stock':'check' if eligible else status,'requiresSupplierConfirmation':True,'selectedOptions':r['selectedOptions'],'imageType':'exact-product-photo-local' if photo else 'photo-unavailable','imageAudit':'retained-local-verified' if photo else 'pending-local-photo'})
        p.update(common);p.update({'price':price,'priceStatus':'snapshot' if eligible else ('unavailable' if status=='out-of-stock' else 'unverified'),'priceCheckedAt':stamp,'imagePolicy':'local-locked','replacedImage':'','stock':'check' if eligible else status})
        for key in ('snapshotPrice','sourcePrice','unitCost','markupAmount','markupRate','sourceUrl','sourceMatch','sourceName','storeId','productTitle','selectedOptions','variantId'):
            p.pop(key,None)
        newi[id]=i;newp[id]=p
        audit.append({'id':id,'model':r['title'],'status':status,'oldSelling':oldp.get(id,{}).get('price',''),'newSelling':price or '', 'sourcePrice':r['cost'],'sourceURL':r['url'],'photoPending':not photo,'options':' | '.join(r['selectedOptions']),'note':'Quote only; default selection' if r['hasOptions'] else 'Quote only'})
    # Keep historical IDs, but no longer show a current price if absent from a complete category.
    for id in sorted((set(oldi)|set(oldp))-set(newi)):
        if id in oldi:
            i=copy.deepcopy(oldi[id]);i.update(snapshotPriceClear=False,requiresSupplierConfirmation=True,requiresConfirmation=True,available=False,availability='unknown',stock='check',supplierStock='not-listed',supplierStockCheckedAt=stamp);newi[id]=i
        if id in oldp:
            p=copy.deepcopy(oldp[id]);p.update(price=0,priceStatus='unverified',requiresConfirmation=True,available=False,availability='unknown',stock='check',supplierStock='not-listed',supplierStockCheckedAt=stamp);newp[id]=p
        audit.append({'id':id,'model':(oldi.get(id) or oldp[id]).get('name'),'status':'not-listed','oldSelling':oldp.get(id,{}).get('price',''),'newSelling':'','sourcePrice':'','sourceURL':oldi.get(id,{}).get('sourceUrl',''),'photoPending':'','options':'','note':'Not in verified complete category; not assumed out of stock'})
    def merge(d, replacements):
        result=copy.deepcopy(d);done=set();out=[]
        for p in d['products']:
            if is_nb(p):
                id=p['id'];out.append(replacements[id]);done.add(id)
            else:out.append(p)
        out.extend(p for id,p in replacements.items() if id not in done);result['products']=out
        assert [p for p in out if not is_nb(p)]==[p for p in d['products'] if not is_nb(p)]
        assert len({p['id'] for p in out})==len(out)
        return result
    return merge(internal,newi),merge(public,newp),audit

def stamp_now():return datetime.now(timezone(timedelta(hours=8))).isoformat(timespec='seconds')
def guard(root):
    if not (root/PLACEHOLDER.lstrip('/')).is_file():raise ValueError('Missing existing photo placeholder')
    rt=(root/'lib/azobss-pc-shop-runtime.js').read_text(encoding='utf-8')
    compact=re.sub(r'\s+','',rt)
    checks=['if(cost<=2500)return0.15','if(cost<=4000)return0.12','if(cost<=6000)return0.10','if(cost<=8000)return0.09','if(cost<=10000)return0.08','return0.07','constminMarkup=system?250:150','constmarkup=Math.max(cost*rate,minMarkup)','Math.ceil((cost+markup)/10)*10','pc-shop-catalog-v1512.json']
    if not all(c in compact for c in checks):raise ValueError('Pricing formula or runtime differs from inspected baseline. Stop without changing files.')
    p=root/'PC-Build/pc-shop-products-v1487.json'
    if p.exists() and any(is_nb(x) for x in json.loads(p.read_text(encoding='utf-8'))['products']):raise ValueError('Unexpected second NB laptop catalogue; manual reconciliation needed')

def main():
    a=argparse.ArgumentParser();a.add_argument('root',type=Path);a.add_argument('--apply',action='store_true',help='Apply verified changes after complete crawl; backup outside website');a.add_argument('--delay',type=float,default=.8); args=a.parse_args();root=args.root.resolve();guard(root)
    paths=[root/INTERNAL,root/PUBLIC]; internal,bi=read_catalog(paths[0]);public,bp=read_catalog(paths[1]);before=[bi,bp]
    print('Reading NB Plaza public laptop category; website not yet modified.',flush=True)
    fetch=Fetch(max(.5,args.delay));listing_rows,total=crawl_listing(fetch)
    candidates=[];excluded=[]
    for pid,row in listing_rows.items():
        if product_id(row['url']) and re.search(r'\b(laptop|notebook|macbook|surface)\b',row['title'],re.I) and not re.search(r'\b(?:printer|all.in.one pc|desktop pc|laptop bag|laptop stand|laptop sleeve|laptop charger)\b',row['title'],re.I):candidates.append((pid,row))
        else:excluded.append({'id':pid,**row})
    # Non-laptop category contamination is excluded, but unknown laptop-like links stop the run.
    if any(re.search(r'\b(laptop|notebook|macbook|surface)\b',x['title'],re.I) and not re.search(r'\b(?:printer|all.in.one pc|desktop pc|laptop bag|laptop stand|laptop sleeve|laptop charger)\b',x['title'],re.I) for x in excluded):raise ValueError('Unknown laptop URL/category; no partial update')
    oldcount=sum(is_nb(x) for x in internal['products'])
    if len(candidates)<max(1,oldcount*.7):raise ValueError('Unexpected catalog shrink; no update')
    rows=[]; errors=[]
    for index,(pid,row) in enumerate(candidates,1):
        try:
            html,url=fetch(row['url']);r=parse_detail(html,url,pid)
            # Strict title equality except typographic differences; rejects stale redirects/configuration changes.
            if norm(r['title'])!=norm(row['title']):raise ValueError('Detail title differs from listing')
            rows.append(r);print(f'[{index}/{len(candidates)}] {r["id"]} {r["stock"]}',flush=True)
        except Exception as e:
            errors.append({'id':pid,'url':row['url'],'error':str(e)});print(f'[{index}/{len(candidates)}] FAILED {pid}: {e}',flush=True)
            if isinstance(e,RuntimeError):break
    stamp=stamp_now();report=Path.home()/'AZOBSS-NBPLAZA-AUDIT'/stamp.replace(':','-');report.mkdir(parents=True,exist_ok=False)
    (report/'source-audit.json').write_text(json.dumps({'checkedAt':stamp,'categoryCount':total,'candidateCount':len(candidates),'excluded':excluded,'products':rows,'errors':errors},ensure_ascii=False,indent=2),encoding='utf-8')
    if errors or len(rows)!=len(candidates):raise ValueError(f'Incomplete source review. Original catalogue unchanged. Audit: {report}')
    ni,np,audit=build_catalogs(root,internal,public,rows,stamp)
    with (report/'price-stock-audit.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(audit[0]));w.writeheader();w.writerows(audit)
    counts={k:sum(x['stock']==k for x in rows) for k in ['in-stock','out-of-stock','unknown']}
    print('Verified detail pages:',len(rows),'stock:',counts,'new:',len(set(x['id'] for x in rows)-set(x['id'] for x in internal['products'])),flush=True)
    for rel,d in [(INTERNAL,ni),(PUBLIC,np)]:
        dest=report/'PATCH'/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    shutil.make_archive(str(report/'NBPLAZA-LAPTOPS-PATCH'),'zip',report/'PATCH')
    if args.apply:
        if any(p.read_bytes()!=b for p,b in zip(paths,before)):raise ValueError('Files changed during crawl. Refusing overwrite; rerun against current baseline.')
        for path,content in zip(paths,before):
            dest=report/'BACKUP'/path.relative_to(root);dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(content)
        applied=[]
        try:
            for path in paths:
                data=(report/'PATCH'/path.relative_to(root)).read_bytes();tmp=path.with_suffix('.nbp-refresh.tmp');tmp.write_bytes(data);os.replace(tmp,path);applied.append(path)
        except Exception:
            for p in applied: p.write_bytes(before[paths.index(p)])
            raise
        print('Updated exactly two catalogue files. Push GitHub and deploy backend to refresh website.')
    else:print('Preview only. No website files changed. Patch is available in audit folder.')
    print('Private audit and backup:',report)

if __name__=='__main__':
    try:main()
    except Exception as e:print('STOP:',e,file=sys.stderr);sys.exit(1)
