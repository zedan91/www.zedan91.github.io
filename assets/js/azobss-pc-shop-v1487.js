(function(){
'use strict';
if(window.__azobssPcShop1509)return;window.__azobssPcShop1509=true;
const CATALOG_API='https://azobss-backend.onrender.com/api/pc-shop/catalog';
const HEALTH_API='https://azobss-backend.onrender.com/api/pc-shop/health?view=checkout';
const BACKEND='https://azobss-backend.onrender.com';
const CART_KEY='azobss_pc_hardware_cart_v1473';
let catalogRequest=null,catalogRetry;let catalogAuthRevision=0,adminCatalogReload=null,adminCatalogReloadAgain=false;let shownRequestedBuild1537=false;let storefrontSnapshot=[];let nbLaptopReferenceRows=[];let viewnetSnapshotMeta=null;let latestLiveRows=null;let customHardwareUpgrades=false,customPerformanceRam=false,customExpandedProfiles=true,customExpandedCpuProfiles=false;let presentationById=new Map();let blockedProductImages=new Set();let catalog=[];let externalBuilds=new Map();let externalBuildsLoaded=false;let currentView='hardware';let modalAbort=null;let modalLastFocus=null;let catalogMeta={mode:'loading',fetchedAt:'',stats:{}};let backendState={checkedAt:0,ready:false,message:'Belum disemak',release:'',apiVersion:'',capabilities:{}};
function timeoutError(label='Request'){const e=new Error(label+' took too long. Please try again.');e.code='AZOBSS_TIMEOUT';return e}
function withTimeout(promise,ms,label='Request'){let t;return Promise.race([Promise.resolve(promise),new Promise((_,reject)=>{t=setTimeout(()=>reject(timeoutError(label)),ms)})]).finally(()=>clearTimeout(t))}
async function fetchWithTimeout(url,options={},ms=22000,label='Server'){const ctrl=new AbortController();const external=options.signal;let externalAbort=null;if(external){if(external.aborted)ctrl.abort(external.reason);else{externalAbort=()=>ctrl.abort(external.reason);external.addEventListener('abort',externalAbort,{once:true})}}const timer=setTimeout(()=>ctrl.abort('timeout'),ms);try{return await fetch(url,{...options,signal:ctrl.signal})}catch(e){if(ctrl.signal.aborted&&!external?.aborted)throw timeoutError(label);throw e}finally{clearTimeout(timer);if(external&&externalAbort)external.removeEventListener('abort',externalAbort)}}
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
const pcLabel=value=>window.AZOBSSPcModel?.intelModelCase?.(value)??value;
const pcLineName=item=>pcLabel(window.AZOBSSCustomPC1707?.cartTitle?.(item)||item.name);
const money=n=>new Intl.NumberFormat('ms-MY',{style:'currency',currency:'MYR',minimumFractionDigits:0,maximumFractionDigits:2}).format(Number(n)||0);
const readCart=()=>{if(window.AZOBSSCustomerHub1538)return window.AZOBSSCustomerHub1538.readTech();try{const x=JSON.parse(localStorage.getItem(CART_KEY)||'[]');return Array.isArray(x)?x:[]}catch(_){return[]}};
const saveCart=x=>{if(window.AZOBSSCustomerHub1538){window.AZOBSSCustomerHub1538.saveTech(x);updateCartFab();return;}try{const first=x.length&&!readCart().length;localStorage.setItem(CART_KEY,JSON.stringify(x.slice(0,40)));if(first)warmCartServer()}catch(_){}updateCartFab()};
function toast(message, showCart=false){
 let notice=document.querySelector('.az-pc-shop-toast');
 if(!notice){notice=document.createElement('div');notice.className='az-pc-shop-toast';document.body.appendChild(notice)}
 const text=document.createElement('span');
 text.setAttribute('role','status');text.textContent=message;
 notice.replaceChildren(text);
 notice.classList.toggle('has-action',showCart);
 if(showCart){
  const link=document.createElement('a');
  link.href='/cart/';link.textContent='View Cart';
  notice.append(link);
 }
 notice.hidden=false;
 clearTimeout(toast.timer);
 const hide=()=>{
  if(notice.matches(':hover,:focus-within')){toast.timer=setTimeout(hide,1000);return;}
  notice.hidden=true;
 };
 toast.timer=setTimeout(hide,showCart?5500:3600);
}
function getSavedUser(){for(const st of [localStorage,sessionStorage])for(const k of ['azobssCurrentUser','azobssUser','azobss_user','azobss_current_user','siteUser','currentUser']){try{const x=JSON.parse(st.getItem(k)||'null');if(x)return x}catch(_){}}return{}}
async function authHeaders(force=false){try{if(typeof window.azobssGetFirebaseAuthHeaders==='function')return await withTimeout(window.azobssGetFirebaseAuthHeaders(force),12000,'Login')}catch(e){if(e?.code==='AZOBSS_TIMEOUT')throw e}return{}}
async function requireLogin(){try{if(window.AZOBSSCustomerSession1546)return await window.AZOBSSCustomerSession1546.headers();const h=await authHeaders(false);if(h.Authorization)return h;const token=await window.azobssWaitForFirebaseAuthToken?.(false,12000);if(token)return{Authorization:'Bearer '+token};throw Object.assign(Error('Please sign in to continue.'),{code:'login_required'});}catch(e){if(e.code==='login_required'){const btn=document.querySelector('[data-auth-open="login"],#siteSignInButton');if(btn)btn.click();toast('Sign in to submit a request or view My Requests.');}else toast(e.message||'Unable to verify your session. Please retry.');throw e;}}
function localImageNameKey(v){return String(v||'').toLowerCase().replace(/&amp;/g,'&').replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim()}
function localImageUrlKey(v){try{const u=new URL(String(v||''),location.origin);u.search='';u.hash='';return u.toString()}catch(_e){return String(v||'')}}
function applyLocalProductImageBase(raw){
 const p={...(raw||{})},m=window.AZOBSS_PC_LOCAL_HARDWARE_IMAGES||{};
 const presentation=typeof presentationById!=='undefined'?presentationById.get(String(p.id||'')):null;
 const conflictingModel=presentation&&/^nb-plaza-p\d+$/i.test(String(p.id||''))&&localImageNameKey(presentation.name)!==localImageNameKey(raw?.name);
 const edited=conflictingModel?null:m.byId?.[String(p.id||'')];if(m.version==='1509'&&/^\/PC-Build\/images\/products\/[a-zA-Z0-9._-]+\.webp$/.test(String(edited||''))){p.image=edited;p.photoUnavailable=false;p.localImageVerified=true;return p;}
 const media=conflictingModel?null:window.AZOBSS_PC_MEDIA_1537?.byId?.[String(p.id||p.productId||'')];if(media){if(media.name)p.name=media.name;if(media.displayName)p.displayName=media.displayName;if(media.brand)p.brand=media.brand;if(media.specs?.length){p.specs=media.specs;p.specSourceUrl=media.specSourceUrl||p.specSourceUrl;}if(media.image){p.image=media.image;p.images=media.images;p.imageKind=media.imageKind||p.imageKind;p.photoUnavailable=false;p.localImageVerified=true;return p;}}
 if(presentation&&!conflictingModel){p.displayName=presentation.displayName||p.displayName;p.specs=presentation.specs||p.specs;if(presentation.replacedImage===p.image){p.image=presentation.image;p.photoUnavailable=presentation.photoUnavailable;}if(presentation.photoUnavailable&&p.image===presentation.image)p.photoUnavailable=true;}
 if(typeof blockedProductImages!=='undefined'&&blockedProductImages.has(p.image)){p.image='/assets/images/pc-product-unavailable.svg';p.photoUnavailable=true;}
 if(p.photoUnavailable===true){p.image='/assets/images/pc-product-unavailable.svg';p.localImageVerified=true;return p;}
 if(p.category==='Case')p.category='Casing';
 if(p.localImageVerified===true&&/^\/PC-Build\/images\/shop\/[a-f0-9]{24}\.webp$/.test(String(p.image||'')))return p;
 let local='';
 if(!conflictingModel&&m.ready===true){
   for(const id of [String(p.id||''),String(p.productId||'')]){if(id&&m.byId?.[id]){local=m.byId[id];break}}
   if(!local){const n=localImageNameKey(p.name);if(n)local=m.byName?.[n]||''}
 }
 if(local){p.image=local;p.imageUrl=local;p.imageFallback='';p.sourceImage=local;p.mediaVerified=true;p.localImageLocked=true;p.imageType='exact-hardware-image-local-v1505'}
 else {p.image='';p.imageUrl='';p.imageFallback='';p.sourceImage='';p.mediaVerified=false;p.localImageLocked=true;p.imageType='hardware-local-image-missing-v1505'}
 return p;
}
function nbListingPhoto(value){
 try{const u=new URL(String(value||''));return u.protocol==='https:'&&u.hostname==='cdn.nbplaza.com.my'&&/^\/img\/p\/(?:\d\/)+\d+-home_default\.jpg$/.test(u.pathname)&&!u.search&&!u.hash?u.href:'';}catch(_){return '';}
}
function applyLocalProductImage(raw){
 const p=applyLocalProductImageBase(raw);
 if(!/^nb-plaza-p\d+$/i.test(String(p.id||''))||String(p.type||'').toLowerCase()!=='laptop')return p;
 const snapshot=presentationById.get(String(p.id))||{};
 // Approved local NB images and listing metadata must belong to the same exact model.
 const sameModel=localImageNameKey(snapshot.name)===localImageNameKey(raw?.name)&&!!snapshot.name;
 if(sameModel){
  for(const key of ['officePackage','officeLabel','officeEvidence','listingImageUrl'])if(snapshot[key]!==undefined)p[key]=snapshot[key];
 }
 const edited=window.AZOBSS_PC_LOCAL_HARDWARE_IMAGES;
 const override=sameModel&&edited?.version==='1509'&&edited.byId?.[String(p.id)]===p.image&&!blockedProductImages.has(p.image)&&/^\/PC-Build\/images\/products\/[a-zA-Z0-9._-]+\.webp$/.test(p.image);
 if(override)return {...p,nbCleanPhotoOnly:true,images:[p.image],listingImageUrl:'',imageUrl:p.image,imageFallback:'',sourceImage:p.image,imageKind:'model'};
 const approvedLocal=sameModel&&snapshot.localImageVerified===true&&snapshot.photoUnavailable===false&&!blockedProductImages.has(snapshot.image)&&/^\/PC-Build\/images\/shop\/[a-f0-9]{24}\.webp$/.test(String(snapshot.image||''));
 const clean=approvedLocal?snapshot:(sameModel&&snapshot.nbCleanPhotoOnly===true?snapshot:(p.nbCleanPhotoOnly===true?p:null));
 if(clean){
  const valid=x=>typeof x==='string'&&!blockedProductImages.has(x)&&/^\/PC-Build\/images\/(?:shop|gallery-v1537)\/[a-f0-9]{24}\.webp$/.test(x);
  const photos=[...new Set([clean.image,...(Array.isArray(clean.images)?clean.images:[])].filter(valid))];
  const photo=photos[0]||'/assets/images/pc-product-unavailable.svg';
  return {...p,nbCleanPhotoOnly:true,image:photo,images:photos,listingImageUrl:'',imageUrl:photo,imageFallback:'',sourceImage:photo,photoUnavailable:!photos.length,localImageVerified:true,imageKind:photos.length?'model':'unavailable',imagePolicy:'nb-clean-photo-only',imageCrop:'full-image',imageCaption:clean.imageCaption||'',imageAlt:clean.imageAlt||p.name};
 }
 const fallback=nbListingPhoto(p.listingImageUrl);
 if(fallback){
  p.listingImageUrl=fallback;
  if(!p.image||p.photoUnavailable===true||p.image==='/assets/images/pc-product-unavailable.svg'){
   p.image=fallback;p.photoUnavailable=false;p.localImageVerified=false;p.imageKind='supplier-listing';p.imagePolicy='nbplaza-listing-fallback';
  }
 }
 return p;
}
function normalizedItem(raw){return{productId:String(raw?.productId||raw?.id||''),name:String(raw?.name||'Item'),category:String(raw?.category||'PC / Hardware'),qty:Math.max(1,Number(raw?.qty||1)||1),unitPrice:Math.max(0,Number(raw?.unitPrice??raw?.price)||0),image:String(raw?.image||''),priceMode:String(raw?.priceMode||'azobss-selling'),priceStatus:String(raw?.priceStatus||'snapshot'),priceCheckedAt:String(raw?.priceCheckedAt||raw?.sourceCheckedAt||''),requiresConfirmation:raw?.requiresConfirmation===true||String(raw?.priceStatus||'snapshot')!=='live',itemType:String(raw?.itemType||raw?.type||'hardware'),sourceName:String(raw?.sourceName||raw?.storeName||''),sourceUrl:String(raw?.sourceUrl||''),specs:Array.isArray(raw?.specs)?raw.specs:(Array.isArray(raw?.parts)?raw.parts.map(x=>Array.isArray(x)?`${x[0]}: ${x[1]}`:String(x)):[])}}
function addCart(raw,buyNow=false,inline=false){
 if(window.AZOBSSCustomPC1707?.isBundleId(raw?.id)){
  const profile=customRows.get(raw.id)?.customProfile;
  try{
   if(!profile||!window.AZOBSSCustomPC1707.profileVisible(profile,window.AZOBSSPcVisibility?.policy?.()))throw Error('Set ini tidak tersedia. Sila semak katalog semula.');
   const custom=window.AZOBSSCustomPC1707;
   const chosen=custom.configure(profile,raw.configuration,window.AZOBSSPcCompatibility);
   const result=custom.prepareCart(chosen,readCart(),raw.qty??1,{buyNow});
   saveCart(result.items);
   if(buyNow){
    const url=new URL('/checkout/',location.origin);
    url.searchParams.set('tech','1');
    url.searchParams.set('custom',JSON.stringify(result.selection));
    location.href=url.href;
   }else if(!inline)toast('Added to cart.',true);
  }catch(error){if(inline)throw error;toast(error.message);}
  return;
 }
 const item=normalizedItem(raw);if(!item.productId){toast('Model tidak dijumpai.');return}
 const c=readCart(),found=c.find(x=>x.productId===item.productId);
 if(!found&&c.length>=24){toast('Maksimum24 model bagi satu permintaan. Hantar senarai ini dahulu.');return}
 if(found){const qty=Math.min(20,Number(found.qty||1)+item.qty);Object.assign(found,item,{qty})}else c.push(item);
 saveCart(c);if(buyNow){openCheckout('quote',[item]);return}
 toast('Added to cart.',true);
}
function syncCartPrices(strict=false){const by=new Map(catalog.map(x=>[String(x.id),x]));for(const [id,b] of externalBuilds)by.set(id,b);const before=readCart(),next=before.map(x=>{const p=by.get(String(x.productId));return p&&Number(p.price)>0?{...normalizedItem({...p,qty:x.qty,itemType:p.itemType||p.type||x.itemType}),requiresConfirmation:true}:{...x,requiresConfirmation:true}});if(JSON.stringify(next)!==JSON.stringify(before))saveCart(next);return 0}
window.azobssPcShopAddExternalItem=(raw,buyNow=false)=>addCart(raw,buyNow);
function openRequestedBuild1537(){
 if(shownRequestedBuild1537)return;const id=new URL(location.href).searchParams.get('model'),b=externalBuilds.get(id)||[...externalBuilds.values()].find(p=>window.AZOBSSPcModel?.matchesProduct(p,id));if(!b||catalog.some(p=>window.AZOBSSPcModel?.matchesProduct(p,id))||window.AZOBSSPcVisibility&&!window.AZOBSSPcVisibility.visible(b,pcShopIsAdmin()))return;shownRequestedBuild1537=true;const parts=(b.parts||b.specs||[]).map(x=>Array.isArray(x)?x.join(': '):typeof x==='string'?x:JSON.stringify(x));const root=modal(b.name||'Requested model',`<div class="az-store-detail">${b.image?`<img src="${esc(b.image)}" alt="${esc(b.name)}">`:''}<div><h3>${esc(b.name)}</h3><div class="az-store-price">${money(b.price)}</div><p>Reference price · Supplier stock and final price require confirmation.</p><ul>${parts.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><button type="button" class="az-pc-shop-btn primary" data-requested-build-orders>My Requests & Orders</button></div></div>`);root.querySelector('[data-requested-build-orders]').onclick=openOrders;
}
window.addEventListener('azobss:pc-visibility-change',openRequestedBuild1537);
window.azobssPcShopRegisterBuildCatalog=(rows)=>{externalBuildsLoaded=true;externalBuilds=new Map((Array.isArray(rows)?rows:[]).filter(x=>x&&x.id).map(x=>[String(x.id),{...x,itemType:'pc-build',category:'PC Build',unitPrice:Number(x.price)||0,requiresConfirmation:String(x.priceStatus||'snapshot')!=='live'||String(x.availability||'')!=='available'}]));syncCartPrices(false);updateCartFab();openRequestedBuild1537()};
if(Array.isArray(window.__azobssPcBuildCatalog))window.azobssPcShopRegisterBuildCatalog(window.__azobssPcBuildCatalog);
function updateCartFab(){const c=readCart(),qty=c.reduce((s,x)=>s+Number(x.qty||1),0);const b=document.querySelector('#azPcShopCartFab');if(b)b.querySelector('.az-pc-shop-cart-count').textContent=qty}
function shellHtml(pricelist=''){return `<section class="az-pc-shop-shell" id="az-pc-hardware-shop" aria-label="Tech Products catalogue"><div class="az-pc-shop-head"><div class="az-pc-price-sync" id="azPcPriceSync" role="status">Harga produk: menyemak sumber rasmi…</div><div class="az-pc-shop-tabs">${pricelist}<button class="az-pc-shop-tab" data-pcshop-orders type="button">My Requests & Orders</button></div></div><div id="azPcShopHardware"><div class="az-pc-shop-toolbar"><div class="az-pc-shop-search"><input class="az-pc-shop-control" id="azPcShopSearch" aria-label="Search products" type="search" placeholder="Search PCs, laptops, components and accessories…"><button class="az-pc-shop-search-clear" data-pcshop-clear-search type="button" aria-label="Clear product search">×</button></div><select class="az-pc-shop-control" id="azPcShopCategory" aria-label="Product category"><option value="all">All categories</option></select><select class="az-pc-shop-control" id="azPcShopSort" aria-label="Sort products"><option value="recommended">Recommended</option><option value="price-asc">Price: Low → High</option><option value="price-desc">Price: High → Low</option><option value="name">Name A → Z</option></select></div><div class="az-pc-shop-grid" id="azPcShopGrid"><div class="az-pc-shop-empty">Menyemak harga hardware live…</div></div></div></section>`}
function ensureShell(){if(document.querySelector('#az-pc-hardware-shop'))return;const anchor=document.querySelector('.az-pc-hub-nav')||document.querySelector('.hero');if(!anchor)return;anchor.insertAdjacentHTML('afterend',shellHtml(document.querySelector('#azPcPricelistDownload')?.innerHTML));document.body.insertAdjacentHTML('beforeend','<button id="azPcShopCartFab" class="az-pc-shop-cart-fab" type="button" aria-label="Open request list">🛒 <span class="az-pc-shop-cart-count">0</span></button>');document.querySelector('#azPcShopCartFab').addEventListener('click',()=>openCart(false));document.querySelector('[data-pcshop-jump-builds]')?.addEventListener('click',()=>{window.AZOBSSPcStorefront?.setHubGroup('prebuilt');document.querySelector('#azStoreResults')?.scrollIntoView({behavior:'smooth',block:'nearest'})});document.querySelector('[data-pcshop-orders]').addEventListener('click',openOrders);const search=document.querySelector('#azPcShopSearch');search.addEventListener('input',renderHardware);document.querySelector('[data-pcshop-clear-search]')?.addEventListener('click',()=>{search.value='';const url=new URL(location.href);if(url.searchParams.has('q')){url.searchParams.delete('q');history.replaceState(history.state,'',url);}search.dispatchEvent(new Event('input',{bubbles:true}));search.focus();});document.querySelector('#azPcShopCategory').addEventListener('change',renderHardware);document.querySelector('#azPcShopSort').addEventListener('change',renderHardware);updateCartFab()}

window.retryProductImage=function(img){if(!img)return;const media=img.closest('.az-pc-product-media');if(media){const repl=document.createElement('div');repl.className='az-pc-product-media az-pc-no-image';repl.textContent='Gambar produk belum tersedia';media.replaceWith(repl)}};
let customRows=new Map();
window.addEventListener('azobss:pc-visibility-change',()=>{
 if(!window.AZOBSSPcStorefront||!viewnetSnapshotMeta)return;
 refreshCustomRows();setSyncStatus();renderHardware();
});
function refreshCustomRows(){
 const custom=window.AZOBSSCustomPC1707,builder=window.AZOBSSPcBuilder1546,compat=window.AZOBSSPcCompatibility;
 const policy=window.AZOBSSPcVisibility?.policy?.();
 if(!custom||!builder||!compat||!policy||!viewnetSnapshotMeta)return;
 customRows=new Map(custom.storefrontRows({...viewnetSnapshotMeta,hardwareUpgrades:customHardwareUpgrades,performanceRam:customPerformanceRam,expandedProfiles:customExpandedProfiles,expandedCpuProfiles:customExpandedCpuProfiles,media:window.AZOBSS_PC_MEDIA_1537?.byId},latestLiveRows||[],policy,builder,compat).map(row=>[row.id,row]));
}
function ageLabel(v){if(!v)return'';const t=Date.parse(v);if(!Number.isFinite(t))return'';const mins=Math.max(0,Math.round((Date.now()-t)/60000));if(mins<2)return'baru dikemas kini';if(mins<60)return`${mins} min lalu`;const h=Math.round(mins/60);if(h<24)return`${h} jam lalu`;return`${Math.round(h/24)} hari lalu`}
function pcShopIsAdmin(){try{return typeof window.isAdminViewer==='function'&&window.isAdminViewer()===true}catch(_){return false}}
function productCard(p){const stock=String(p.stock||'check').replace(/-/g,' '),img=esc(p.image||''),status=String(p.priceStatus||''),live=status==='live'&&p.available===true&&String(p.availability||'')==='available'&&p.requiresConfirmation!==true,source=pcShopIsAdmin()&&p.sourceUrl?`<div class="az-pc-product-source-label" data-pc-admin-source>Sumber kedai: <b>${esc(p.sourceName||'Produk rasmi')}</b></div><a class="az-pc-product-source" data-pc-admin-source href="${esc(p.sourceUrl)}" target="_blank" rel="noopener">Lihat produk asal ↗</a>`:'',media=img?`<button class="az-pc-product-media ${esc(p.imageCrop||'product-focus')}" data-shop-image="${esc(p.id)}" type="button" aria-label="Lihat gambar ${esc(p.name)} lebih besar"><img src="${img}" alt="${esc(p.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="retryProductImage(this)"></button>`:`<div class="az-pc-product-media az-pc-no-image">Gambar produk belum tersedia</div>`,actions=Number(p.price)>0?`<button class="az-pc-shop-btn" data-shop-add="${esc(p.id)}" type="button">Add to Cart</button><button class="az-pc-shop-btn primary" data-shop-buy="${esc(p.id)}" type="button">Checkout</button><a class="az-pc-shop-btn quote" data-store-wa href="+dyn+" target="_blank" rel="noopener">Tanya / Tempah</a>`:'';return `<article class="az-pc-product" data-shop-product="${esc(p.id)}">${media}<div class="az-pc-product-body"><div class="az-pc-product-cat">${esc(p.category)}</div><h3>${esc(p.name)}</h3><div class="az-pc-product-price">${money(p.price)}</div><ul class="az-pc-product-specs">${(p.specs||[]).slice(0,14).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${source}${pcShopIsAdmin()?(window.AZOBSSSourcePrices?.panel(p)||''):''}<div class="az-pc-product-stock">Status: ${esc('Reference price · Stok pembekal perlu disahkan')}</div><div class="az-pc-product-actions">${actions}</div></div></article>`}
function storefrontDeviceRows(){const present=new Set(catalog.map(p=>String(p.id)));const unavailable=new Set((latestLiveRows||[]).filter(p=>p.availability==='unavailable'||p.priceStatus==='unavailable').map(p=>String(p.id)));const references=nbLaptopReferenceRows.filter(p=>!present.has(String(p.id))&&!unavailable.has(String(p.id))).map(p=>applyLocalProductImage({...p,nbLaptopReferenceOnly:true,available:false,availability:'unknown',requiresConfirmation:true,priceStatus:'snapshot'})).filter(p=>p.image);const laptop=p=>String(p.type||'').toLowerCase()==='laptop'||/^(?:laptops?|notebooks?|2-in-1 \/ Convertible)$/i.test(String(p.category||''));const allowed=p=>!laptop(p)||/^nb-plaza-p\d+$/i.test(String(p.id||''))||window.AZOBSSPcModel?.storeKey?.(p)==='nb-plaza';return [...catalog.filter(p=>p.image&&allowed(p)),...references,...customRows.values()];}
function renderHardware(){if(window.AZOBSSPcStorefront){window.AZOBSSPcStorefront.render(storefrontDeviceRows(),{add:addCart,image:openImageViewer,modal,isAdmin:pcShopIsAdmin,catalogMode:catalogMeta.mode,adminCatalogPending:pcShopIsAdmin()&&catalogMeta.includesHidden!==true,retry:retryCatalogue});return;}const q=String(document.querySelector('#azPcShopSearch')?.value||'').trim().toLowerCase(),cat=document.querySelector('#azPcShopCategory')?.value||'all',sort=document.querySelector('#azPcShopSort')?.value||'price-asc';let list=storefrontDeviceRows().filter(p=>!p.nbLaptopReferenceOnly).filter(p=>(cat==='all'||p.category===cat)&&(!q||JSON.stringify(p).toLowerCase().includes(q)));if(sort==='price-desc')list.sort((a,b)=>Number(b.price)-Number(a.price));else if(sort==='name')list.sort((a,b)=>String(a.name).localeCompare(String(b.name)));else list.sort((a,b)=>Number(a.price)-Number(b.price));const box=document.querySelector('#azPcShopGrid');if(!box)return;box.innerHTML=list.length?list.map(productCard).join(''):'<div class="az-pc-shop-empty">Tiada hardware yang lulus semakan live buat masa ini.<div style="margin-top:12px"><button class="az-pc-shop-btn primary" data-shop-retry type="button">Cuba Semula</button></div></div>';box.querySelectorAll('[data-shop-add]').forEach(b=>b.addEventListener('click',()=>addCart(catalog.find(x=>x.id===b.dataset.shopAdd))));box.querySelectorAll('[data-shop-buy]').forEach(b=>b.addEventListener('click',()=>addCart(catalog.find(x=>x.id===b.dataset.shopBuy),true)));box.querySelectorAll('[data-shop-image]').forEach(b=>b.addEventListener('click',()=>openImageViewer(catalog.find(x=>x.id===b.dataset.shopImage))));box.querySelector('[data-shop-retry]')?.addEventListener('click',()=>loadCatalog(1),{once:true})}
function setSyncStatus(){
 const el=document.querySelector('#azPcPriceSync');if(!el)return;
 const shown=storefrontDeviceRows().filter(p=>p.image&&(!window.AZOBSSPcVisibility||window.AZOBSSPcVisibility.visible(p,pcShopIsAdmin()))).length;
 if(catalogMeta.mode==='loading')el.textContent='Memuatkan katalog…';
 else if(catalogMeta.mode==='snapshot')el.textContent='Harga rujukan · Menyemak kemas kini…';
 else if(catalogMeta.mode==='unavailable')el.textContent=shown?'Harga rujukan · Semakan terkini belum tersedia.':'Katalog belum dapat dimuatkan.';
 else el.textContent=`${shown.toLocaleString('ms-MY')} pilihan · Stok pembekal dan harga akhir perlu disahkan.`;
}
function retryCatalogue(){
 window.AZOBSSPcVisibility?.refresh();
 loadCatalog();
}
function onCatalogAuthReady(){
 catalogAuthRevision++;
 return reloadAdminCatalogue();
}
function reloadAdminCatalogue(){
 adminCatalogReloadAgain=true;
 if(adminCatalogReload)return adminCatalogReload;
 adminCatalogReload=(async()=>{
  do{
   adminCatalogReloadAgain=false;
   if(catalogRequest)await catalogRequest;
   await loadCatalog();
  }while(adminCatalogReloadAgain);
 })().finally(()=>{adminCatalogReload=null;});
 return adminCatalogReload;
}
function loadCatalog(attempt=0){
 if(catalogRequest)return catalogRequest;
 clearTimeout(catalogRetry);
 catalogRequest=updateCatalog(attempt).finally(()=>{catalogRequest=null;});
 return catalogRequest;
}
function mergeViewnetSnapshot(rows){
 if(!viewnetSnapshotMeta)return rows;
 const date=viewnetSnapshotMeta.latestSourceDate||'',withdrawn=new Set(viewnetSnapshotMeta.withdrawnIds||[]),by=new Map(storefrontSnapshot.filter(p=>p.sourceRecordId&&/^VNP-/.test(String(p.id))).map(p=>[String(p.id),p]));
 return rows.filter(p=>!withdrawn.has(String(p.id))||String(p.sourceLatestDate||'')>date).map(p=>{const newer=by.get(String(p.id));if(!newer||p.hidden===true||String(p.sourceLatestDate||'')>=date)return p;return {...p,...newer,requiresConfirmation:true};});
}
async function updateCatalog(attempt){
 const revision=catalogAuthRevision;
 let shouldRetry=false;
 try{
  const h=pcShopIsAdmin()?await authHeaders(true):{},includeHidden=pcShopIsAdmin()&&!!h.Authorization;
  const r=await fetch(CATALOG_API+(includeHidden?'?includeHidden=1':''),{cache:'no-store',headers:h,signal:AbortSignal.timeout(22000)});
  const d=await r.json();
  if(revision!==catalogAuthRevision)return;
  if(!r.ok||!d.ok||!Array.isArray(d.products))throw new Error(d.message||d.error||'Catalog unavailable');
  const rows=d.capabilities?.expandedCatalog1512===true?d.products:[...storefrontSnapshot,...d.products];
  if(d.capabilities?.unifiedPcHardware1526!==true)rows.push(...storefrontSnapshot.filter(p=>p.sourceRecordId));
  customHardwareUpgrades=d.capabilities?.customPcCoolingCase1726===true;
  customPerformanceRam=d.capabilities?.customPcRamOptions1734===true;
  customExpandedProfiles=d.capabilities?.customPcExpanded1822!==false;
  customExpandedCpuProfiles=d.capabilities?.customPcCpuExpanded1828===true;
  latestLiveRows=[...new Map(rows.map(p=>[String(p.id),p])).values()];
  catalog=mergeViewnetSnapshot(latestLiveRows).filter(p=>['hardware','laptop','desktop'].includes(String(p.type||'').toLowerCase())&&Number(p.price)>0&&String(p.priceStatus||'')!=='unavailable').map(applyLocalProductImage);
  catalogMeta={mode:'live',hasLiveCatalogue:true,includesHidden:includeHidden,fetchedAt:d.fetchedAt||'',stats:d.stats||{total:catalog.length}};
  window.AZOBSSPcVisibility?.accept(d.visibility);
  shouldRetry=!catalog.length&&Number(catalogMeta.stats?.total||0)>0&&attempt<1;
 }catch(e){
  if(revision!==catalogAuthRevision)return;
  console.warn('AZOBSS hardware catalog unavailable:',e);
  if(!catalogMeta.hasLiveCatalogue)catalog=storefrontSnapshot.map(applyLocalProductImage);
  catalogMeta={...catalogMeta,mode:'unavailable'};
  shouldRetry=attempt<1;
 }
 const sel=document.querySelector('#azPcShopCategory');const previousCategory=sel?.value;
 if(sel&&!window.AZOBSSPcStorefront){
  sel.innerHTML='<option value="all">All categories</option>'+[...new Set(catalog.filter(p=>p.image).map(x=>x.category).filter(Boolean))].sort().map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
  if([...sel.options].some(x=>x.value===previousCategory))sel.value=previousCategory;
 }
 syncCartPrices(catalogMeta.mode==='live');
 refreshCustomRows();
 const activeProfileId=document.querySelector('.az-custom-product-dialog[open]')?.dataset.profileId;
 if(activeProfileId){
  const activeRow=[...customRows.values()].find(row=>row.customProfile.id===activeProfileId);
  window.AZOBSSCustomPCDetails?.refresh(activeRow?.customProfile);
 }
 setSyncStatus();renderHardware();
 if(shouldRetry)catalogRetry=setTimeout(()=>loadCatalog(attempt+1),2000);
}
async function loadStorefrontSnapshot(){
 const files=['pc-shop-storefront-v1512.json','viewnet-storefront-v1526.json'];
 const loaded=new Map();
 await Promise.allSettled(files.map(async file=>{
  const response=await fetch('/PC-Build/'+file+(file==='viewnet-storefront-v1526.json'?'?v=1707':'?v=20261217-nb-media3'),{signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('Storefront snapshot unavailable');
  const data=await response.json();
  if(!Array.isArray(data.products))throw Error('Invalid storefront snapshot');
  loaded.set(file,data);if(file==='viewnet-storefront-v1526.json')viewnetSnapshotMeta=data;
  const sources=files.filter(name=>loaded.has(name)).map(name=>loaded.get(name));
  const products=sources.flatMap(source=>source.products);
  // Old NB Plaza records remain explicitly dated quote-only references, not live offers.
  // Do not expand the live catalogue, change supplier pricing or re-date historical prices.
  nbLaptopReferenceRows=products.filter(p=>String(p.type||'').toLowerCase()==='laptop'&&/^nb-plaza-p\d+$/i.test(String(p.id||''))&&Number(p.price)>0&&p.priceStatus!=='unavailable'&&p.available!==true&&p.requiresConfirmation===true&&Number.isFinite(Date.parse(p.priceCheckedAt||'')));
  const presentation=products.filter(p=>p.presentationVersion===1517);
  presentationById=new Map(presentation.map(p=>[String(p.id),p]));
  blockedProductImages=new Set(sources.flatMap(source=>source.blockedImagePaths||[]));
  storefrontSnapshot=products.filter(p=>Number(p.price)>0&&Date.now()-Date.parse(p.priceCheckedAt||'')<14*24*60*60*1000);
  if(catalogMeta.hasLiveCatalogue)catalog=mergeViewnetSnapshot(latestLiveRows||catalog).filter(p=>['hardware','laptop','desktop'].includes(String(p.type||'').toLowerCase())&&Number(p.price)>0&&String(p.priceStatus||'')!=='unavailable').map(applyLocalProductImage);
  else {
   catalog=storefrontSnapshot.map(applyLocalProductImage);
   if(['loading','snapshot'].includes(catalogMeta.mode)&&catalog.length)catalogMeta={mode:'snapshot',stats:{total:catalog.length}};
  }
  refreshCustomRows();setSyncStatus();renderHardware();
 }));
}
function pcItemFromCard(card){const id=String(card?.dataset.productId||''),name=card?.querySelector('h2')?.textContent?.trim()||'PC Build',price=Number(card?.dataset.price||0)||0,image=card?.dataset.image||card?.querySelector('.build-media img')?.getAttribute('src')||'';return{productId:id,name,category:'PC Build',qty:1,unitPrice:price,image,priceMode:'azobss-selling',priceStatus:'live',requiresConfirmation:false,itemType:'pc-build'}}
function enhancePcCards(){/* v1480: G2 PC Builds owns its own actions. Hardware Shop no longer injects duplicate Add to Cart / Buy Now controls into PC cards. */}
function watchPcCards(){/* intentionally no-op in v1480 */}

let imageViewerKeyHandler=null,imageViewerAbort=null,imageViewerLastFocus=null;
function closeDedicatedImageViewer(restoreFocus=true){try{imageViewerAbort?.abort()}catch(_e){}imageViewerAbort=null;document.querySelectorAll('.az-pc-image-backdrop').forEach(x=>{x.classList.remove('is-open');x.setAttribute('aria-hidden','true');x.style.setProperty('pointer-events','none','important');x.remove()});document.body.classList.remove('az-pc-image-modal-open');if(imageViewerKeyHandler){document.removeEventListener('keydown',imageViewerKeyHandler,true);imageViewerKeyHandler=null}const focusTarget=imageViewerLastFocus;imageViewerLastFocus=null;if(restoreFocus&&focusTarget?.isConnected){requestAnimationFrame(()=>{try{focusTarget.focus({preventScroll:true})}catch(_e){}})}}
function dedicatedImageViewer(title,url,source,crop='product-focus',productKind='',productId='',photos=[]){
  if(!url)return;
  const photoLabels=(productKind==='hardware'?window.AZOBSS_PC_MEDIA_1537?.byId?.[productId]?.imageLabels:null)||{};
  closeDedicatedImageViewer(false);
  imageViewerLastFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
  imageViewerAbort=new AbortController();
  const sig=imageViewerAbort.signal,root=document.createElement('div');
  root.className='az-pc-image-backdrop is-open';root.setAttribute('aria-hidden','false');
  root.setAttribute('data-azobss-image-viewer','1509');
  const pictures=[...new Set([url,...photos].filter(x=>typeof x==='string'&&(/^(?:https:\/\/|\/PC-Build\/images\/)/.test(x))))];let angle=0;
  const canEdit=window.azobssPcImageEditor?.isAdministrator?.()===true;
  root.innerHTML=`<section class="az-pc-image-lightbox" role="dialog" aria-modal="true" aria-label="${esc(title||'Product Image')}"><button class="az-pc-image-close" data-pc-image-close type="button" aria-label="Tutup gambar">×</button>${canEdit?'<button class="az-pc-image-edit" data-pc-image-edit type="button" aria-label="Edit gambar (Administrator)">🎨 Edit Gambar</button>':''}<div class="az-pc-image-stage ${esc(crop||'product-focus')}"><img src="${esc(url)}" alt="${esc(title||'Product')}" referrerpolicy="no-referrer"></div><div class="az-pc-gallery-nav1537"><button type="button" data-gallery-prev aria-label="Previous photo">← Previous</button><span data-gallery-count aria-live="polite">1 / ${pictures.length}</span><button type="button" data-gallery-next aria-label="Next photo">Next →</button></div><div class="az-pc-gallery-thumbnails" role="group" aria-label="Product photos"></div><div class="az-pc-image-caption"><strong>${esc(title||'Product Image')}</strong></div></section>`;
  document.body.appendChild(root);document.body.classList.add('az-pc-image-modal-open');
  const stage=root.querySelector('.az-pc-image-stage'),closeBtn=root.querySelector('[data-pc-image-close]');
  const image=stage.querySelector('img'),previous=root.querySelector('[data-gallery-prev]'),next=root.querySelector('[data-gallery-next]'),count=root.querySelector('[data-gallery-count]');
  const thumbnails=root.querySelector('.az-pc-gallery-thumbnails');
  const caption=root.querySelector('.az-pc-image-caption strong');
  const choices=pictures.length>1?pictures.map((photo,index)=>{
    const button=document.createElement('button');
    button.type='button';
    button.setAttribute('aria-label','View photo '+(index+1));
    if(photoLabels[photo])button.title=photoLabels[photo];
    const preview=document.createElement('img');
    preview.src=photo;
    preview.alt='';
    preview.loading='lazy';
    preview.referrerPolicy='no-referrer';
    button.append(preview);
    button.addEventListener('click',()=>showAngle(index),{signal:sig});
    thumbnails.append(button);
    return button;
  }):[];
  thumbnails.hidden=choices.length===0;
  function showAngle(index){
    angle=Math.max(0,Math.min(pictures.length-1,index));
    stage.classList.remove('is-zoomed');
    image.src=pictures[angle];
    const label=photoLabels[pictures[angle]];
    image.alt=label?(title||'Product')+' · '+label:(title||'Product')+' · photo '+(angle+1);
    caption.textContent=label?(title||'Product Image')+' · '+label:(title||'Product Image');
    count.textContent=(angle+1)+' / '+pictures.length;
    previous.disabled=angle===0;
    next.disabled=angle===pictures.length-1;
    choices.forEach((button,i)=>{
      if(i===angle)button.setAttribute('aria-current','true');
      else button.removeAttribute('aria-current');
    });
  }
  previous.addEventListener('click',()=>showAngle(angle-1),{signal:sig});next.addEventListener('click',()=>showAngle(angle+1),{signal:sig});showAngle(0);
  const closeFromUi=e=>{if(e){e.preventDefault();e.stopPropagation();if(typeof e.stopImmediatePropagation==='function')e.stopImmediatePropagation()}stage?.classList.remove('is-zoomed');closeDedicatedImageViewer()};
  const isCloseTarget=e=>{const t=e?.target;return t instanceof Element&&!!t.closest('[data-pc-image-close]')};
  root.addEventListener('pointerup',e=>{if(isCloseTarget(e))closeFromUi(e)},{capture:true,signal:sig});
  root.addEventListener('click',e=>{if(isCloseTarget(e)){closeFromUi(e);return}if(e.target===root)closeFromUi(e)},{capture:true,signal:sig});
  stage?.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();stage.classList.toggle('is-zoomed')},{signal:sig});
  root.querySelector('[data-pc-image-edit]')?.addEventListener('click',e=>{
    e.preventDefault();e.stopPropagation();
    if(!window.azobssPcImageEditor?.isAdministrator?.())return;
    const returnFocus=imageViewerLastFocus;
    stage?.classList.remove('is-zoomed');
    closeDedicatedImageViewer(false);
    window.azobssPcImageEditor.open({title:title||'Product Image',url:pictures[angle],source,returnFocus,productKind,productId}).catch(err=>console.warn('AZOBSS Photo Editor:',err));
  },{signal:sig});
  imageViewerKeyHandler=e=>{if(e.key==='ArrowRight'){e.preventDefault();showAngle(angle+1);}else if(e.key==='ArrowLeft'){e.preventDefault();showAngle(angle-1);}else if(e.key==='Escape'){e.preventDefault();closeFromUi(e)}};
  document.addEventListener('keydown',imageViewerKeyHandler,{capture:true,signal:sig});
  requestAnimationFrame(()=>{try{closeBtn?.focus({preventScroll:true})}catch(_e){}});
}
function openImageViewer(p){
 if(!p?.image)return;
 dedicatedImageViewer(p.imageCaption?p.imageCaption+' · '+p.imageAlt:p.name||'Product Image',p.image,p.sourceName||'sumber rasmi',p.imageCrop||'product-focus','hardware',String(p.id||p.productId||''),window.AZOBSSPcModel?.gallery(p)||p.images||[]);
}
window.azobssOpenPcProductImage=function(title,url,source,crop,productId){if(!url)return;dedicatedImageViewer(title||'Product Image',url,source||'sumber rasmi',crop||'pc-focus','build',String(productId||''),window.AZOBSS_PC_MEDIA_1537?.byId?.[String(productId||'')]?.images||[])};
function cleanupPcShopModalState(reason='watchdog'){const overlays=[...document.querySelectorAll('.az-pc-shop-backdrop')];let active=overlays.filter(x=>x.classList.contains('is-open')&&x.getAttribute('aria-hidden')!=='true'&&x.querySelector('.az-pc-shop-modal'));if(active.length>1){active.slice(0,-1).forEach(x=>x.remove());active=active.slice(-1)}for(const x of overlays){if(!x.isConnected)continue;const valid=x.classList.contains('is-open')&&x.getAttribute('aria-hidden')!=='true'&&!!x.querySelector('.az-pc-shop-modal');if(!valid){x.remove();continue}if(x.style.pointerEvents==='none'||x.dataset.azobssOrphanOverlayRecovered){x.style.removeProperty('pointer-events');delete x.dataset.azobssOrphanOverlayRecovered}x.style.setProperty('pointer-events','auto','important')}const live=document.querySelector('.az-pc-shop-backdrop.is-open[aria-hidden="false"] .az-pc-shop-modal');document.body.classList.toggle('az-pc-shop-modal-open',!!live);return !!live}
function modal(title,body){
 const checkout=document.getElementById('azCheckoutStage');
 if(checkout){
  modalAbort?.abort();modalAbort=new AbortController();
  checkout.innerHTML='<h2 tabindex="-1">'+esc(title)+'</h2><div class="az-pc-shop-modal-body">'+body+'</div>';
  checkout.firstElementChild.focus();
  return checkout;
 }
 closeModal(false);cleanupPcShopModalState('before-open');modalLastFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;modalAbort=new AbortController();const root=document.createElement('div');root.className='az-pc-shop-backdrop is-open';root.id='azPcShopModal';root.setAttribute('aria-hidden','false');root.setAttribute('data-azobss-overlay','pc-shop');root.dataset.azPcModalOwner='1507';root.innerHTML=`<section class="az-pc-shop-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="az-pc-shop-modal-head"><h3>${esc(title)}</h3><button class="az-pc-shop-close" type="button" aria-label="Close">×</button></div><div class="az-pc-shop-modal-body">${body}</div></section>`;document.body.appendChild(root);document.body.classList.add('az-pc-shop-modal-open');const sig=modalAbort.signal;root.querySelector('.az-pc-shop-close').addEventListener('click',()=>closeModal(),{signal:sig});root.addEventListener('click',e=>{if(e.target===root)closeModal()},{signal:sig});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.az-pc-shop-backdrop.is-open')){e.preventDefault();closeModal()}},{signal:sig});queueMicrotask(()=>cleanupPcShopModalState('after-open'));setTimeout(()=>{cleanupPcShopModalState('focus');root.querySelector('.az-pc-shop-close')?.focus()},0);return root}
function closeModal(restoreFocus=true){try{modalAbort?.abort()}catch(_){}modalAbort=null;document.querySelectorAll('.az-pc-shop-backdrop').forEach(x=>{x.classList.remove('is-open');x.setAttribute('aria-hidden','true');x.style.setProperty('pointer-events','none','important');x.remove()});document.body.classList.remove('az-pc-shop-modal-open');cleanupPcShopModalState('close');if(restoreFocus&&modalLastFocus?.isConnected){try{modalLastFocus.focus({preventScroll:true})}catch(_){}}modalLastFocus=null}
function cartTotals(c){return c.reduce((s,x)=>s+Number(x.unitPrice||0)*Number(x.qty||1),0)}
function cartRows(c){return c.map((x,i)=>`<div class="az-pc-cart-row"><div class="az-pc-cart-thumb">${x.image?`<img src="${esc(x.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`:'🖥️'}</div><div><div class="az-pc-cart-title">${esc(x.name)}</div><div class="az-pc-cart-meta">${esc(x.category)} • reference price</div></div><div><div class="az-pc-cart-price">${x.unitPrice?money(x.unitPrice*x.qty):'Quote'}</div><div class="az-pc-cart-qty"><button data-cart-minus="${i}" type="button">−</button><span>${Number(x.qty||1)}</span><button data-cart-plus="${i}" type="button">+</button></div></div><button class="az-pc-cart-remove" data-cart-remove="${i}" type="button">×</button></div>`).join('')}
function openCart(goCheckout=false){if(window.AZOBSSCustomerHub1538){window.AZOBSSCustomerHub1538.openCart();return;}
 const c=readCart(),tabs=`<div class="az-pc-cart-actions"><button type="button" class="az-pc-shop-btn primary" data-pc-list-tab>My List (${c.reduce((s,x)=>s+x.qty,0)})</button><button type="button" class="az-pc-shop-btn" data-pc-requests-tab>My Requests & Orders ↗</button></div>`;
 const content=c.length?`${cartRows(c)}<div class="az-pc-cart-summary"><div class="az-pc-cart-summary-row total"><span>Reference subtotal</span><b>${money(cartTotals(c))}</b></div></div><div class="az-pc-shop-note">Your list is saved until submitted. Supplier stock and final prices will be confirmed before payment.</div><div class="az-pc-cart-actions"><button class="az-pc-shop-btn primary" data-cart-quote type="button">Checkout</button></div>`:'<div class="az-pc-shop-empty">Your list is empty. Submitted requests and final quotes are available in My Requests & Orders.</div>';
 const root=modal('PC List & Quotes',tabs+content);root.querySelector('[data-pc-requests-tab]').onclick=openOrders;bindCart(root);
}

function bindCart(root){root.querySelectorAll('[data-cart-minus]').forEach(b=>b.onclick=()=>mutateQty(Number(b.dataset.cartMinus),-1));root.querySelectorAll('[data-cart-plus]').forEach(b=>b.onclick=()=>mutateQty(Number(b.dataset.cartPlus),1));root.querySelectorAll('[data-cart-remove]').forEach(b=>b.onclick=()=>{const c=readCart();c.splice(Number(b.dataset.cartRemove),1);saveCart(c);closeModal();openCart(false)});root.querySelector('[data-cart-quote]')?.addEventListener('click',()=>openCheckout('quote'));}
function mutateQty(i,d){const c=readCart();if(!c[i])return;c[i].qty=Math.max(1,Math.min(20,Number(c[i].qty||1)+d));saveCart(c);closeModal();openCart(false)}
function profileDefaults(){const u=getSavedUser();return{name:u.displayName||u.name||u.username||'',phone:u.phone||u.phoneNumber||'',email:u.email||u.authEmail||'',address:u.address||u.fullAddress||u.customerAddress||'',firstName:u.firstName||'',lastName:u.lastName||'',company:u.company||'',city:u.city||'',state:u.state||'',postcode:u.postcode||u.postalCode||''}}
function choiceCards(name,items,selected){return `<div class="az-pc-choice-group">${items.map(x=>`<label class="az-pc-choice"><input type="radio" name="${name}" value="${esc(x.value)}" ${x.value===selected?'checked':''}><span><b>${esc(x.label)}</b>${x.sub?`<small>${esc(x.sub)}</small>`:''}</span></label>`).join('')}</div>`}
function agreedLinePrice(item){
 if(!Number.isFinite(item.confirmedUnitPrice))return '';
 const qty=Number(item.qty)||1;
 return ' · '+money(item.confirmedUnitPrice)+' each'+(qty>1?' · '+money(item.confirmedUnitPrice*qty):'');
}
function bundleDetails(item){
 const raw=item.bundleType==='custom-pc'?(window.AZOBSSCustomPC1707?.cartSpecs?.(item)??item.specs):null;
 const specs=Array.isArray(raw)?raw:[];
 return specs.length?'<details class="az-custom-checkout-components"><summary>View components</summary><ul>'+specs.map(x=>'<li>'+esc(pcLabel(x))+'</li>').join('')+'</ul></details>':'';
}
function checkoutLine(item){
 const raw=String(item.image||'');
 const image=/^(?:https:\/\/|\/(?!\/))/.test(raw)?raw:'/assets/images/pc-product-unavailable.svg';
 const qty=Number(item.qty)||1;
 return '<li class="az-checkout-line" data-checkout-line="'+esc(item.productId)+'">'+
   '<div class="az-checkout-thumb"><img src="'+esc(image)+'" alt="" width="56" height="56" loading="lazy" referrerpolicy="no-referrer"><span aria-hidden="true">'+qty+'</span></div>'+
   '<div class="az-checkout-line-info"><strong>'+esc(pcLineName(item))+'</strong>'+(item.optionLabel?'<small>'+esc(pcLabel(item.optionLabel))+'</small>':'')+
   '<small data-checkout-unit>Quantity: '+qty+'</small>'+bundleDetails(item)+'</div><b data-checkout-line-total>—</b></li>';
}
function quoteSummary(items,total,label,disclosure=false,detailed=false){
 const rows=detailed?'<ul class="az-checkout-lines" tabindex="0" aria-label="Order items">'+items.map(checkoutLine).join('')+'</ul>':'<ul>'+items.map(item=>
   '<li><strong>'+esc(pcLineName(item))+'</strong> × '+Number(item.qty||1)+(item.optionLabel?' · '+esc(pcLabel(item.optionLabel)):'')+agreedLinePrice(item)+bundleDetails(item)+'</li>'
 ).join('')+'</ul>';
 const open=window.matchMedia('(min-width: 701px)').matches?' open':'';
 const itemsCount=items.reduce((sum,item)=>sum+(Number(item.qty)||1),0);
 const summary=disclosure?'<details class="az-pc-summary-items"'+open+'><summary>Order Summary · '+itemsCount+(itemsCount===1?' item':' items')+'</summary>'+rows+'</details>':'<h4>Order Summary</h4>'+rows;
 return '<aside class="az-pc-checkout-summary'+(detailed?' az-checkout-breakdown':'')+'">'+summary+'<div class="az-pc-cart-summary-row total"><span>'+label+'</span><b>'+money(total)+'</b></div></aside>';
}
function checkoutHtml(items){
 return '<div class="az-pc-checkout-layout"><div><p>AZOBSS will check stock and item prices. Choose delivery or self pickup when you’re ready to proceed.</p>'+
   '<label>Notes (optional)<textarea id="azPcNotes" rows="3" maxlength="800" placeholder="Anything we should know about your request?"></textarea></label>'+
   '<p id="azPcBackendStatus" role="status"></p><div class="az-pc-cart-actions"><button class="az-pc-shop-btn" data-checkout-back type="button">Back</button>'+
   '<button class="az-pc-shop-btn primary" data-submit-order type="button">Send Quote Request</button></div></div>'+
   quoteSummary(items,cartTotals(items),'Reference subtotal')+'</div>';
}
function checkoutField(label,control,wide=false){
 return '<label class="az-checkout-field'+(wide?' span-2':'')+'">'+control+'<span class="az-checkout-field-label">'+label+'</span></label>';
}
function checkoutFields(profile,order){
 const name=order.customerName||[profile.firstName,profile.lastName].filter(Boolean).join(' ')||profile.name;
 const input=(field,label,auto,value='',extra='')=>checkoutField(label,
   '<input name="'+field+'" autocomplete="'+auto+'" value="'+esc(value)+'" maxlength="100" placeholder=" " '+extra+'>');
 return '<div class="az-pc-checkout-grid">'+
  input('firstName','Full Name','name',name,'required')+
  input('email','Email','email',String(order.customerEmail||'').toLowerCase().endsWith('@azobss.local')?'':order.customerEmail,'type="email" required')+
  '<details class="span-2 az-checkout-company"><summary>Company Details (optional)</summary>'+input('company','Company Name','organization',profile.company)+'</details>'+
  '</div>';
}
function checkoutShippingDetails(estimate){
 const parcels=estimate?.delivery.shippingParcels;
 if(!Array.isArray(parcels)||!parcels.length)return '';
 const names={small:'Small parcel',standard:'Standard parcel',large:'Large parcel',sensitive:'Sensitive parcel'};
 const single=parcels[0];
 const heading=parcels.length===1?names[single.tier]+' · '+single.billableKg+' kg billable':parcels.length+' parcels';
 const lines=parcels.map((parcel,index)=>{
   const count=parcel.itemCount+(parcel.itemCount===1?' item':' items');
   const base='Base rate '+money(parcel.baseCharge)+' up to '+parcel.includedKg+' kg';
   const extra=parcel.extraCharge?' + '+money(parcel.extraCharge)+' for weight over '+parcel.includedKg+' kg':'';
   const label=(parcels.length===1?'':(index+1)+'. ')+names[parcel.tier]+' · '+count;
   return '<li><strong>'+esc(label)+'</strong><span>'+esc(base+extra)+' · '+esc(money(parcel.charge))+
     '</span><span>'+esc((parcel.estimated?'Estimated ':'')+parcel.kg+' kg actual weight · '+parcel.volumetricKg+' kg volumetric weight · '+parcel.billableKg+' kg billable')+'</span></li>';
 }).join('');
 const weightNote=parcels.some(parcel=>parcel.estimated)?' We estimate the weight and dimensions of items that have not been measured.':'';
 return '<summary>'+esc(heading)+'</summary><ul>'+lines+'</ul>'+
   '<p>We pack items together when they fit. Shipping charges use the higher of actual and volumetric weight.'+weightNote+'</p>';
}
function deliveryCheckoutHtml(order){
 const profile=profileDefaults();
 const checkoutPage=!!document.getElementById('azCheckoutStage');
 const dedicated=order.newRequest||checkoutPage;
 const paymentRail=order.directCheckout&&checkoutPage;
 const shipping=choiceCards('azPcShipping',[{value:'Courier',label:'Shipping (3–6 Business Days)',sub:order.fixedDeliveryOffer?money(order.fixedDeliveryOffer.charge)+' · Peninsular Malaysia only':'Peninsular Malaysia only'},{value:'Pickup at AZOBSS',label:'Pickup at AZOBSS',sub:'Free · No minimum order'}],'Courier');
 const actions='<div class="az-pc-cart-actions'+(order.directCheckout?' az-checkout-actions':'')+'">'+
   (paymentRail?'':'<button class="az-pc-shop-btn" type="button" data-back-to-quote>Back</button>')+
   (order.directCheckout?'<div class="az-checkout-pay-controls">':'')+
   '<button class="az-pc-shop-btn primary" type="submit"'+(paymentRail?' form="azPcDeliveryCheckout"':'')+(order.newRequest?' data-submit-order':'')+' disabled>'+(order.directCheckout?'Pay Now':'Continue')+'</button>'+
   (order.directCheckout?'<div class="az-checkout-methods" data-checkout-methods aria-label="CHIP payment methods" hidden></div>'+
   '<span role="status" data-payment-wake-status hidden></span></div><button class="az-pc-shop-btn" type="button" data-checkout-retry hidden>Try Again</button>':'')+'</div>';
 const summary=quoteSummary(order.items||[],order.confirmedItemTotal,order.newRequest&&!order.directCheckout?'Reference subtotal':'Items subtotal',true,order.directCheckout).replace('</aside>','<div class="az-pc-cart-summary-row az-checkout-shipping-row"><div><span>Shipping</span>'+(order.directCheckout?'<div class="az-checkout-shipping-saving" data-shipping-saving hidden></div><details class="az-checkout-shipping-details" data-shipping-details hidden></details>':'')+'</div><b id="azPcShippingSummary"></b></div>'+(order.directCheckout?'<div class="az-pc-cart-summary-row"><span>Additional charges</span><b id="azCheckoutExtra">—</b></div>':'')+'<div class="az-pc-cart-summary-row total az-checkout-grand-total"><span>Total'+(order.directCheckout?' (MYR)':'')+'</span><b id="azPcCheckoutTotal" aria-live="polite"></b></div>'+(order.directCheckout?'<div class="az-checkout-unavailable" data-checkout-unavailable hidden></div>':'')+'</aside>');
 return '<div class="az-pc-checkout-layout"><form data-delivery-checkout'+(paymentRail?' id="azPcDeliveryCheckout"':'')+'><h4>Contact Details</h4>'+(dedicated?checkoutFields(profile,order):'')+
   '<div class="az-pc-checkout-grid">'+checkoutField('Phone Number','<input id="azPcCustomerPhone" type="tel" autocomplete="tel" required maxlength="60" placeholder=" " value="'+esc(order.customerPhone||profile.phone)+'">',true)+
   '<div class="span-2 az-pc-choice-section"><div class="az-pc-choice-title">Delivery Method</div>'+shipping+'</div>'+
   '<style>[data-profile-address][hidden]{display:none!important}</style><label class="span-2 az-checkout-field" data-profile-address hidden><select aria-label="Saved Address" style="width:100%;min-width:0;text-overflow:ellipsis"><option value="">Enter a new address</option></select><span class="az-checkout-field-label">Saved Address</span></label>'+
   '<label id="azPcAddressField" class="az-checkout-field span-2"><textarea id="azPcCustomerAddress" autocomplete="street-address" rows="3" maxlength="500" placeholder=" ">'+esc(profile.address)+'</textarea><span class="az-checkout-field-label">Delivery Address</span></label>'+
   (dedicated?'<div class="span-2 az-checkout-address" data-checkout-address>'+
     checkoutField('City','<input name="city" autocomplete="address-level2" maxlength="80" placeholder=" " value="'+esc(profile.city)+'">')+
     checkoutField('State','<select name="state" autocomplete="address-level1"><option value="">Select a state</option>'+['Johor','Kedah','Kelantan','Melaka','Negeri Sembilan','Pahang','Perak','Perlis','Pulau Pinang','Selangor','Terengganu','Kuala Lumpur','Putrajaya'].map(state=>'<option'+(state===profile.state?' selected':'')+'>'+state+'</option>').join('')+'</select>')+
     checkoutField('Postcode','<input name="postcode" autocomplete="postal-code" inputmode="numeric" maxlength="5" pattern="[0-9]{5}" placeholder=" " value="'+esc(profile.postcode)+'">')+
     '<div class="az-checkout-field az-checkout-country"><span class="az-checkout-field-label">Country</span><strong>Malaysia</strong></div></div>':'')+
   (order.savedCheckoutAddress?'<label class="span-2 az-checkout-save-address" data-save-address><input type="checkbox" name="saveShippingAddress"> Save as my default delivery address</label>':'')+
   ((order.directCheckout?window.AZOBSSTechDelivery?.pickupCheckout:window.AZOBSSTechDelivery?.checkout)||'')+'</div>'+
   (order.directCheckout?'<section class="az-checkout-payment"><strong>Secure payment via CHIP</strong><p>You’ll complete your payment on CHIP. We issue an invoice at checkout and a receipt once payment is confirmed.</p></section>':'')+
   (order.newRequest?'<details class="az-checkout-notes"'+(String(order.notes||'').trim()?' open':'')+'><summary>Notes (optional)</summary>'+
     checkoutField('Order Notes','<textarea name="notes" rows="3" maxlength="800" placeholder=" ">'+esc(order.notes||'')+'</textarea>')+'</details>':'')+
   '<p role="status" data-delivery-message></p>'+(paymentRail?'':actions)+'</form>'+
   (paymentRail?'<div class="az-checkout-rail">'+summary+actions+'</div>':summary)+'</div>';
}
async function continueToChip(order,root){
 if(root.dataset.pcCustomerOwner!==currentCustomerUid())return;
 const url='/checkout/?order='+encodeURIComponent(order.orderId)+'&document=invoice';
 if(order.paymentStatus==='paid'){await openOrders(order.orderId,'receipt');return;}
 try{
   await window.AZOBSSBusinessCheckout.payInvoice(order,requireLogin);
 }catch(error){
   history.replaceState(null,'',url);
   await openOrders(order.orderId,'invoice');
   toast(error.message||'CHIP is unavailable. Please try again from your invoice.');
 }
}
async function applyCheckoutProfile(root,form,order,signal){
 const uid=root.dataset.pcCustomerOwner;
 if(!uid)return;
 const fields={firstName:form.elements.firstName,phone:form.querySelector('#azPcCustomerPhone'),email:form.elements.email,
   company:form.elements.company,street:form.querySelector('#azPcCustomerAddress'),city:form.elements.city,state:form.elements.state,postcode:form.elements.postcode};
 const shipping=['street','city','state','postcode'];
 const edited=new Set();
 const before={};
 for(const [key,el] of Object.entries(fields))if(el){
   before[key]=el.value;
   for(const event of ['input','change'])el.addEventListener(event,()=>edited.add(key),{signal});
 }
 const baseName=before.firstName,basePhone=before.phone;
 const valid=()=>!signal.aborted&&form.isConnected&&uid===currentCustomerUid();
 const headers=await authHeaders();
 if(!headers.Authorization||!valid())return;
 const response=await fetchWithTimeout(BACKEND+'/api/pc-shop/saved-address',{headers,cache:'no-store',signal},12000,'Saved Address');
 if(!response.ok)return;
 const {address,profile:p={}}=await response.json();
 if(!valid())return;
 const entries=p.addresses?.length?p.addresses:address?[address]:[];
 const main=p.main||0;
 const selector=form.querySelector('[data-profile-address]');
 const choice=selector.querySelector('select');
 const savedLabels=new Map([['Rumah','Home'],['Pejabat','Office'],['Lain-lain','Other']]);
 const addressLabel=value=>savedLabels.get(value)||value?.replace(/^Penghantaran (\d+)$/,'Delivery $1')||'Address';
 entries.forEach((a,i)=>choice.add(new Option([addressLabel(a.label),a.recipient,a.street,a.city,i===main?'★ Default':''].filter(Boolean).join(' · '),String(i))));
 const pickup=()=>form.querySelector('input[name="azPcShipping"]:checked')?.value==='Pickup at AZOBSS';
 const touched=k=>edited.has(k)||fields[k]?.value!==before[k];
 function use(a,manual=false){
   if(!valid())return;
   const put=(key,value)=>{
     const el=fields[key];
     if(el&&(manual||!touched(key))&&(value||manual)){
       el.value=value||'';before[key]=el.value;
       edited.delete(key);
     }
   };
   if(!manual){
     if(!order.customerEmail&&p.email&&!edited.has("email"))fields.email&&(fields.email.value=p.email);
     if(!order.customerCompany)put('company',p.company);
   }
   if(!manual&&(shipping.some(k=>fields[k]&&touched(k))||order.customerAddress))return;
   if(!order.customerName||manual)put('firstName',a?.recipient||p.fullName||baseName);
   if(!order.customerPhone||manual)put('phone',a?.phone||p.phone||basePhone);
   if(!a)return;
   if(fields.city){
     for(const key of shipping)put(key,a[key]);
     fields.postcode.dispatchEvent(new Event('input',{bubbles:true}));
     edited.delete('postcode');
     if(a.state&&!fields.state.value)fields.state.reportValidity();
   }else put('street',[a.street,a.postcode,a.city,a.state].filter(Boolean).join(', '));
 }
 choice.value=shipping.some(k=>fields[k]&&touched(k))||order.customerAddress?'':String(main);
 choice.addEventListener('change',()=>{
   if(choice.value===''){
     for(const k of shipping)if(fields[k]){fields[k].value='';fields[k].dispatchEvent(new Event('input',{bubbles:true}));}
     use(null,true);
     fields.street.focus();
   }else use(entries[Number(choice.value)],true);
 },{signal});
 const update=()=>{
   selector.hidden=pickup()||!entries.length;
   if(pickup()){
     if(!order.customerName&&!touched('firstName')&&fields.firstName)before.firstName=fields.firstName.value=p.fullName||baseName||'';
     if(!order.customerPhone&&!touched('phone'))before.phone=fields.phone.value=p.phone||basePhone||'';
   }else if(choice.value!==''&&entries.length){
     const a=entries[Number(choice.value)];
     if(!order.customerName&&!touched('firstName')&&fields.firstName&&a.recipient)before.firstName=fields.firstName.value=a.recipient;
     if(!order.customerPhone&&!touched('phone')&&a.phone)before.phone=fields.phone.value=a.phone;
   }
 };
 for(const radio of form.querySelectorAll('input[name="azPcShipping"]'))radio.addEventListener('change',update,{signal});
 use(entries[main]);update();
}

function parcelLimitMessage(delivery){
 const {kind,kg,maxKg,estimated}=delivery.parcelLimit||{};
 const pickup=delivery.pickup?' Choose Pickup at AZOBSS.':'';
 if(kind==='size')return 'This parcel exceeds the courier’s size limit.'+pickup;
 if((kind==='weight'||kind==='volumetric')&&Number.isFinite(kg)&&Number.isFinite(maxKg)&&kg>maxKg&&maxKg>0){
   const name=kind==='weight'?'Parcel weight of':'Volumetric weight of';
   return name+(estimated?' (estimated)':'')+' '+kg+' kg exceeds the courier limit of '+maxKg+' kg.'+pickup;
 }
 return 'This parcel exceeds the courier’s weight or size limit.'+pickup;
}
function openDeliveryCheckout(order,preparedRoot=null){
 const root=preparedRoot||modal('Order Details',deliveryCheckoutHtml(order));
 root.dataset.pcCustomerOwner=currentCustomerUid();
 const form=root.querySelector('form'),button=root.querySelector('[type=submit]'),message=form.querySelector('[data-delivery-message]');
 const pickupSlot=form.querySelector('#azTechPickupSlot');
 const email=form.elements.email;
 if(email){
   const uid=root.dataset.pcCustomerOwner;
   const signal=modalAbort.signal;
   let edited=false;
   email.addEventListener('input',()=>{edited=true;},{signal});
   const prefillEmail=async()=>{
     if(edited||email.value||signal.aborted)return;
     const suggestion=await window.azobssGetCheckoutEmail?.();
     if(suggestion&&!edited&&!email.value&&!signal.aborted&&email.isConnected&&uid===currentCustomerUid())
       email.value=suggestion;
   };
   window.addEventListener('azobss:auth-state-ready',prefillEmail,{signal});
   prefillEmail();
 }
 const direct=order.directCheckout;
 const checkoutKey=direct?crypto.randomUUID():'';
 const requested=()=>order.items.map(({productId,qty})=>({productId,qty}));
 const retry=root.querySelector('[data-checkout-retry]');
 const unavailable=root.querySelector('[data-checkout-unavailable]');
 let estimate=null,shippingReady=false,busy=false,submitTotal=null,methodsAmount;
 const methods=root.querySelector('[data-checkout-methods]');
 const courierHint=root.querySelector('input[name="azPcShipping"][value="Courier"]')?.closest('label')?.querySelector('small');
 const defaultCourierHint=courierHint?.textContent;
 const postcode=form.elements.postcode;
 const saveAddress=form.querySelector('[data-save-address]');
 if(postcode){
   const validatePostcode=()=>postcode.setCustomValidity(/^\d{5}$/.test(postcode.value)&&!/^(?:0[1-9]|[1-7]\d|8[0-6])\d{3}$/.test(postcode.value)
     ?'We ship within Peninsular Malaysia only. Check your postcode or choose pickup.':'');
   postcode.addEventListener('input',validatePostcode);
   validatePostcode();
 }
 void applyCheckoutProfile(root,form,order,modalAbort.signal).catch(()=>{});
 function updateMethods(total){
   const amount=total==null?null:Math.round(total*100);
   if(amount===methodsAmount)return;
   methodsAmount=amount;
   window.AZOBSSBusinessCheckout?.showChipMethods?.(methods,amount,requireLogin);
 }
 async function send(path,body){
   const headers={...await withTimeout(requireLogin(),12000,'Checkout session verification'),'Content-Type':'application/json'};
   if(root.dataset.pcCustomerOwner!==currentCustomerUid())throw Error('Your account has changed. Reopen your cart.');
   const response=await fetchWithTimeout(BACKEND+path,{method:'POST',headers,body:JSON.stringify(body)},45000,'Checkout');
   const result=await response.json();
   if(!response.ok||!result.ok)throw Object.assign(Error(orderErrorMessage(response,result)),{code:result.error,unavailableItems:result.unavailableItems});
   return result;
 }
 function showUnavailable(error){
   if(!direct||!Array.isArray(error.unavailableItems))return false;
   const blockers=new Map(error.unavailableItems.map(item=>[item.productId,item]));
   const rows=order.items.filter(item=>blockers.has(item.productId));
   if(!rows.length)return false;
   estimate=null;retry.hidden=true;
   const reasons={hidden:'Unavailable for purchase', 'no-price':'Price unavailable','not-found':'No longer in the catalogue'};
   unavailable.hidden=false;
   unavailable.innerHTML='<strong>Unavailable items</strong><ul>'+rows.map(item=>{
     const blocker=blockers.get(item.productId);
     const link=/^azp-[0-9a-f]{16}$/.test(blocker.alternativeModel||'')?
       '<br><a href="/PC-Build/?model='+blocker.alternativeModel+'">View matching product</a>':'';
     return '<li><b>'+esc(item.name)+'</b><br>'+esc(reasons[blocker.reason]||reasons.hidden)+link+'</li>';
   }).join('')+'</ul><button class="az-pc-shop-btn" type="button" data-remove-unavailable>Remove unavailable items</button>';
   unavailable.querySelector('[data-remove-unavailable]').onclick=()=>{
     if(root.dataset.pcCustomerOwner!==currentCustomerUid())return;
     order.items=order.items.filter(item=>!blockers.has(item.productId));
     saveCart(readCart().filter(item=>!blockers.has(item.productId)));
     const summary=root.querySelector('.az-pc-summary-items');
     const remainingCount=order.items.reduce((sum,item)=>sum+Number(item.qty||1),0);
     summary.querySelector('summary').textContent='Order Summary · '+remainingCount+(remainingCount===1?' item':' items');
     summary.querySelector('ul').innerHTML=order.items.map(checkoutLine).join('');
     if(order.items.length){
       summary.querySelector('summary').focus();
       loadEstimate();
     }else{
       const model=[...blockers.values()].map(item=>item.alternativeModel).find(id=>/^azp-[0-9a-f]{16}$/.test(id||''));
       const catalogLink=model?'<a class="az-pc-shop-btn" href="/PC-Build/?model='+model+'">View matching product</a>':'<a class="az-pc-shop-btn" href="/PC-Build/">View catalogue</a>';
       unavailable.innerHTML='<p>There are no items left to check out.</p><a class="az-pc-shop-btn" href="/cart/">View Cart</a> '+catalogLink;
       unavailable.querySelector('a').focus();
       message.textContent='Unavailable items removed from your cart.';
       sync();
     }
   };
   return true;
 }
 async function loadEstimate(){
   estimate=null;unavailable.hidden=true;retry.hidden=true;message.textContent='Calculating your total…';sync();
   try{
     estimate=await send('/api/pc-shop/orders',{action:'price-checkout',items:requested()});
     const lines=root.querySelectorAll('[data-checkout-line]');
     const prices=new Map(estimate.items.map(item=>[item.productId,item]));
     for(const line of lines){
       const item=prices.get(line.dataset.checkoutLine);
       if(!item)continue;
       line.querySelector('[data-checkout-unit]').textContent='Quantity: '+item.qty+' · '+money(item.confirmedUnitPrice)+' each';
       line.querySelector('[data-checkout-line-total]').textContent=money(item.confirmedUnitPrice*item.qty);
     }
     message.textContent='';
   }catch(error){message.textContent=error.message;retry.hidden=showUnavailable(error);}
   sync();
 }
 const shippingDetails=root.querySelector('[data-shipping-details]');
 const shippingSaving=root.querySelector('[data-shipping-saving]');
 const sync=()=>{
   syncCheckoutShipping(root,order.items||[]);
   const shippingSummary=root.querySelector('#azPcShippingSummary'),totalSummary=root.querySelector('#azPcCheckoutTotal');
   const radios=[...root.querySelectorAll('input[name="azPcShipping"]')];
   if(direct&&estimate&&shippingReady){
     for(const radio of radios)radio.disabled=radio.value==='Courier'?estimate.delivery.shippingCharge===null:estimate.delivery.pickup!==true;
     if(!radios.some(radio=>radio.checked&&!radio.disabled)){
       const available=radios.find(radio=>!radio.disabled);
       if(available){available.checked=true;syncCheckoutShipping(root,order.items);}
     }
   }
   const selected=radios.find(radio=>radio.checked&&!radio.disabled);
   const pickup=selected?.value==='Pickup at AZOBSS';
   const addressFields=form.querySelector('[data-checkout-address]');
   if(addressFields){
     addressFields.hidden=pickup;
     for(const field of addressFields.querySelectorAll('input,select')){field.disabled=pickup;field.required=!pickup;}
   }
   if(saveAddress){
     saveAddress.hidden=selected?.value!=='Courier';
     form.elements.saveShippingAddress.disabled=saveAddress.hidden;
   }
   if(pickupSlot){pickupSlot.required=pickup&&!order.newRequest&&!order.chipOnly;pickupSlot.disabled=!pickup;}
   if(direct){
     if(courierHint)courierHint.textContent=estimate?.delivery.shippingService==='parcel'?'Parcel delivery · Peninsular Malaysia':defaultCourierHint;
     const parcelLimit=estimate?.delivery.shippingReason==='parcel-limit';
     if(parcelLimit&&courierHint)courierHint.textContent=parcelLimitMessage(estimate.delivery);
     if(estimate?.delivery.shippingReason==='market-pickup'&&courierHint)courierHint.textContent='This Market item is available for pickup at AZOBSS.';
     const details=pickup?'':checkoutShippingDetails(estimate);
     if(shippingDetails.innerHTML!==details)shippingDetails.innerHTML=details;
     shippingDetails.hidden=!details;
     const fee=pickup?0:estimate?.delivery.shippingCharge;
     submitTotal=estimate&&selected&&fee!=null?Math.round((estimate.subtotal+fee)*100)/100:null;
     const subtotal=root.querySelector('.az-pc-checkout-summary .az-pc-cart-summary-row.total b');
     if(subtotal)subtotal.textContent=estimate?money(estimate.subtotal):'—';
     const discount=pickup?0:estimate?.delivery.shippingDiscount||0;
     shippingSaving.hidden=discount<=0;
     shippingSaving.textContent=discount>0?'Shipping discount −'+money(discount):'';
     if(shippingSummary)shippingSummary.textContent=discount>0&&fee===0?'Free':fee!=null?money(fee):'—';
     if(totalSummary)totalSummary.textContent=submitTotal!=null?money(submitTotal):'—';
     root.querySelector('#azCheckoutExtra').textContent=estimate?money(0):'—';
     updateMethods(submitTotal);
     button.disabled=busy||!shippingReady||submitTotal==null;
     button.textContent=submitTotal!=null?'Pay Now · '+money(submitTotal):'Pay Now';
     if(shippingReady&&estimate&&!selected)message.textContent=parcelLimit
       ?parcelLimitMessage(estimate.delivery)
       :'Shipping and pickup are unavailable for this cart.';
   }else if(order.newRequest){
     if(totalSummary)totalSummary.textContent='Awaiting confirmation';
     button.textContent='Submit for Confirmation';
     message.textContent='AZOBSS will confirm stock and the final total before you pay via CHIP.';
   }else if(pickup||order.fixedDeliveryOffer){
     const fee=pickup?0:Number(order.fixedDeliveryOffer.charge);
     const total=Math.round((Number(order.confirmedItemTotal)+fee)*100)/100;
     if(shippingSummary)shippingSummary.textContent=money(fee);
     if(totalSummary)totalSummary.textContent=money(total);
     button.textContent=(order.chipOnly?'Accept & Pay via CHIP · ':'Accept · ')+money(total);
     message.textContent=pickup?'Pickup is free. We’ll let you know when your order is ready.':order.chipOnly?'Shipping is included.':'Shipping is included. Your invoice will be available after the final stock check.';
   }else{
     button.textContent='Save & continue';
     message.textContent='AZOBSS will send you the final total, including shipping, for approval.';
   }
 };
 sync();
 const module=window.AZOBSSTechDelivery;
 if(module)module.attachCheckout(root,currentCustomerUid(),requireLogin,()=>{
   shippingReady=true;sync();
   if(!direct)button.disabled=!root.querySelector('input[name="azPcShipping"]:checked:not(:disabled)');
 });
 else message.textContent='Delivery options could not load. Reload the page and try again.';
 if(direct){retry.onclick=loadEstimate;loadEstimate();}
 root.querySelector('[data-back-to-quote]')?.addEventListener('click',()=>order.newRequest?location.assign('/cart/'):openOrders(order.orderId,'quote'));
 form.onsubmit=async event=>{
   event.preventDefault();
   if(busy||button.disabled||!form.isConnected||root.dataset.pcCustomerOwner!==currentCustomerUid())return;
   if(direct&&(!estimate||!shippingReady||submitTotal==null))return;
   busy=true;button.disabled=true;
   if(direct)message.textContent='';
   try{
     const shippingMethod=root.querySelector('input[name="azPcShipping"]:checked')?.value;
     const payload={action:'delivery-details',quoteVersion:order.quoteVersion,shippingMethod,customerPhone:root.querySelector('#azPcCustomerPhone').value.trim()};
     if(order.chipOnly&&(shippingMethod==='Pickup at AZOBSS'||order.fixedDeliveryOffer)){
       payload.payWithChip=true;
       payload.acceptedTotal=Math.round((Number(order.confirmedItemTotal)+(shippingMethod==='Courier'?Number(order.fixedDeliveryOffer.charge):0))*100)/100;
     }
     if(form.elements.firstName){
       payload.checkoutContact={firstName:form.elements.firstName.value,company:form.elements.company.value,email:form.elements.email.value};
     }
     if(shippingMethod==='Courier'){
       if(form.elements.city)Object.assign(payload.checkoutContact,{city:form.elements.city.value,state:form.elements.state.value,postcode:form.elements.postcode.value});
       if(order.fixedDeliveryOffer)payload.acceptedTotal=Math.round((Number(order.confirmedItemTotal)+Number(order.fixedDeliveryOffer.charge))*100)/100;
       payload.customerAddress=root.querySelector('#azPcCustomerAddress').value.trim();
       if(direct&&form.elements.saveShippingAddress?.checked)payload.saveShippingAddress=true;
       if(!direct)payload.deliveryPin=module.pin(root);
     }else if(pickupSlot)payload.pickupRequestedSlot=pickupSlot.value;
     const path=order.newRequest?'/api/pc-shop/orders':'/api/pc-shop/orders/'+encodeURIComponent(order.orderId)+'/decision';
     const body=order.newRequest?{...payload,intent:'quote',items:requested(),
       customerName:payload.checkoutContact.firstName.trim(),customerEmail:payload.checkoutContact.email,
       notes:form.elements.notes.value.trim()}:payload;
     if(direct)Object.assign(body,{action:'pay-now',checkoutKey,acceptedTotal:submitTotal});
     if(direct||payload.payWithChip){
       await window.AZOBSSRenderWake?.wait(root.querySelector('[data-payment-wake-status]')||message);
       if(!root.isConnected||root.dataset.pcCustomerOwner!==currentCustomerUid())return;
     }
     if(!form.isConnected||root.dataset.pcCustomerOwner!==currentCustomerUid())return;
     if(direct&&resumeExistingCheckout(window.AZOBSSCustomerHub1538,order.items))return;
     if(order.checkCart&&checkoutCartSignature(readCart())!==checkoutCartSignature(order.items))throw Error('Your cart has changed. Please review it again.');
     const result=await send(path,body);
     if(direct&&(!result.order?.directCheckout||!result.order.invoiceNo))throw Error('CHIP checkout is unavailable. Your cart is saved.');
     if(root.dataset.pcCustomerOwner!==currentCustomerUid())return;
     if(direct)window.AZOBSSCustomerHub1538?.trackTechCheckout?.(result.order);
     else if(order.newRequest)removeSubmittedItems(order.items);
     if(!root.isConnected)return;
     if(result.order.invoiceNo&&(direct||payload.payWithChip))return await continueToChip(result.order,root);
     await openOrders(result.order.orderId,'order');
   }catch(error){
     if(direct&&error.code==='checkout_total_changed')await loadEstimate();
     else showUnavailable(error);
     message.textContent=error.message||'Unable to save details.';
   }finally{busy=false;if(direct)sync();else button.disabled=false;}
 };
}
function syncCheckoutShipping(root,items){const ship=root.querySelector('input[name="azPcShipping"]:checked')?.value||'Courier',needs=items.some(x=>x.requiresConfirmation||!Number(x.unitPrice)),subtotal=cartTotals(items),s=root.querySelector('#azPcShippingSummary'),t=root.querySelector('#azPcCheckoutTotal'),addr=root.querySelector('#azPcCustomerAddress'),courier=ship==='Courier';const pickup=ship==='Pickup at AZOBSS';const field=root.querySelector('#azPcAddressField'),pickupBox=root.querySelector('#azTechPickup'),deliveryBox=root.querySelector('#azTechDelivery');if(field)field.hidden=pickup;if(pickupBox)pickupBox.hidden=!pickup;if(deliveryBox)deliveryBox.hidden=!courier;if(addr){addr.required=courier;addr.setAttribute('aria-required',courier?'true':'false')}if(s)s.textContent=ship==='Pickup at AZOBSS'?'FREE':(courier?'Calculated after you enter your address':'To be arranged with AZOBSS');if(t)t.textContent=needs?'Review required':money(subtotal)}
async function checkBackend(force=false,timeout=12000){
 const now=Date.now();
 if(!force&&backendState.ready&&now-backendState.checkedAt<60000)return backendState;
 try{
   const response=await fetchWithTimeout(HEALTH_API+'&t='+now,{cache:'no-store'},timeout,'Backend PC Shop');
   const data=await response.json().catch(()=>null);
   const caps=data?.capabilities&&typeof data.capabilities==='object'?data.capabilities:{};
   const ready=!!(response.ok&&data?.ok&&data.apiVersion==='pc-shop-v1'&&caps.catalog===true&&caps.orders===true&&caps.requestOnly===true&&caps.customerQuoteApproval===true&&caps.strictAvailability===true&&caps.staleCartReject===true);
   const retryable=response.status>=500||[408,425,429].includes(response.status)||(response.ok&&!data);
   const message=ready?'The store is ready.':data?.message||data?.error||`Incompatible store service (HTTP ${response.status}).`;
   backendState={checkedAt:Date.now(),ready,retryable,release:String(data?.release||data?.version||''),apiVersion:String(data?.apiVersion||''),capabilities:caps,message};
 }catch(error){
   backendState={checkedAt:Date.now(),ready:false,retryable:true,release:'',apiVersion:'',capabilities:{},message:error.message||'Unable to reach the store.'};
 }
 return backendState;
}
async function waitForCheckoutBackend(owner){
 const deadline=Date.now()+90000;
 const delays=[750,1500,3000,6000,10000,15000,20000];
 // Keep a slow, valid connection open instead of aborting every ten seconds.
 let state=await checkBackend(false,45000);
 for(const delay of delays){
   if(state.ready||!state.retryable||Date.now()+delay>=deadline||owner!==currentCustomerUid())break;
   await new Promise(resolve=>setTimeout(resolve,delay));
   if(owner!==currentCustomerUid()||Date.now()>=deadline)break;
   state=await checkBackend(true,Math.min(45000,deadline-Date.now()));
 }
 return state;
}
async function refreshCheckoutBackendStatus(root,force=false){const el=root?.querySelector('#azPcBackendStatus'),btn=root?.querySelector('[data-submit-order]');if(btn)btn.disabled=true;if(el){el.textContent='Checking server…';el.style.color=''}const st=await checkBackend(force);if(st.ready){if(el){el.textContent=`Server ready${st.release?' • v'+st.release:''}`;el.style.color='#86efac'}if(btn)btn.disabled=false;return st}if(el){el.innerHTML=`Server request: ${esc(st.message)} <button type="button" data-backend-retry style="margin-left:8px">Try Again</button>`;el.style.color='#fca5a5';el.querySelector('[data-backend-retry]')?.addEventListener('click',()=>refreshCheckoutBackendStatus(root,true),{once:true})}if(btn)btn.disabled=true;return st}
async function requireBackendReady(force=false){const st=await checkBackend(force);if(!st.ready)throw new Error(st.message||'The store is not ready yet.');return st}
function checkoutCartSignature(items){
 return JSON.stringify(items.map(row=>[row.productId,row.qty]).sort(([a],[b])=>String(a).localeCompare(String(b))));
}
function resumeExistingCheckout(hub,items){
 const pending=hub?.activeTechCheckout?.(items);
 if(!pending)return false;
 location.replace('/checkout/?order='+encodeURIComponent(pending.id)+'&document=invoice');
 return true;
}
// Only the unauthenticated health GET can be shared. Never retry an order here.
let checkoutProbe=null;
function checkoutReadiness(owner){
 if(checkoutProbe?.owner===owner)return checkoutProbe.promise;
 const promise=waitForCheckoutBackend(owner).catch(()=>({ready:false}));
 checkoutProbe={owner,promise};
 promise.then(()=>{if(checkoutProbe?.promise===promise)checkoutProbe=null;});
 return promise;
}
function warmCartServer(){
 if(typeof window!=='undefined'&&window.AZOBSSCustomerHub1538?.warmCartServer)return window.AZOBSSCustomerHub1538.warmCartServer();
 // Start a real read even when the separate sleep monitor is unavailable.
 // A cart-to-checkout navigation need not interrupt the server's startup.
 const key='azobss.cart.health-start';
 try{
   const last=Number(sessionStorage.getItem(key));
   if(last>0&&Date.now()>=last&&Date.now()-last<60000)return;
   sessionStorage.setItem(key,String(Date.now()));
 }catch(_){}
 fetch(HEALTH_API,{cache:'no-store',credentials:'omit',keepalive:true,signal:AbortSignal.timeout(45000)}).catch(()=>{});
}
function prepareCheckoutContact(stage,items,notes){
 const progress=stage.querySelector('.az-checkout-preflight');
 if(!progress)return null;
 const root=modal('Order Details',deliveryCheckoutHtml({
   newRequest:true,directCheckout:true,savedCheckoutAddress:true,items,notes,confirmedItemTotal:cartTotals(items)
 }));
 const form=root.querySelector('form');
 // No address lookup, shipping quote or submit handler until the server is ready.
 form.onsubmit=event=>event.preventDefault();
 const rail=root.querySelector('.az-checkout-rail');
 const contact=form.elements.firstName.closest('.az-pc-checkout-grid');
 const phone=form.querySelector('#azPcCustomerPhone').closest('label');
 const hidden=[rail,...Array.from(form.children).filter(el=>el!==contact&&el.tagName!=='H4'&&el!==phone.parentElement),
   ...Array.from(phone.parentElement.children).filter(el=>el!==phone)].filter(el=>el&&!el.hidden);
 hidden.forEach(el=>{el.hidden=true;});
 form.append(progress);
 return {root,form,finish(saved){
   progress.remove();
   hidden.forEach(el=>{el.hidden=false;});
   if(!saved)form.querySelector('[data-save-address]')?.remove();
 }};
}


async function openCheckout(intent='quote',itemsOverride=null,customSelection=null){
 const override=Array.isArray(itemsOverride)&&itemsOverride.length;
 if(customSelection===null&&!override&&!readCart().length)return;
 const hub=window.AZOBSSCustomerHub1538;
 const checkoutPage=document.getElementById('azCheckoutStage');
 let owner=currentCustomerUid();
 const readiness=checkoutPage?checkoutReadiness(owner):null;
 if(checkoutPage){
   const session=withTimeout(requireLogin(),12000,'Checkout session verification').catch(error=>{
     if(error.code==='AZOBSS_TIMEOUT')error.code='checkout_session_timeout';
     throw error;
   });
   await session;
 }else{
   try{await requireLogin()}catch(_){return}
   owner=currentCustomerUid();
 }
 if(owner!==currentCustomerUid())return;
 const pendingPhase=checkoutPage?.querySelector('[data-checkout-phase]');
 if(pendingPhase)pendingPhase.textContent='Checking previous orders and cart items.';
 const pendingCheck=hub?.refreshTechCheckouts?.();
 if(checkoutPage){
   // Do not advance to payment if checking older invoices times out.
   await withTimeout(pendingCheck,10000,'Previous order check');
 }else{
   await pendingCheck;
 }
 if(owner!==currentCustomerUid())return;
 const cart=readCart();
 const items=customSelection!==null?window.AZOBSSCustomPC1707.selectCheckoutItems(cart,customSelection):override?itemsOverride.filter(item=>cart.some(line=>line.productId===item.productId)):cart;
 if(!items.length)return;
 if(resumeExistingCheckout(hub,items))return true;
 const backendPhase=checkoutPage?.querySelector('[data-checkout-phase]');
 if(backendPhase)backendPhase.textContent='Connecting to the checkout server.';
 const status=checkoutPage?.querySelector('[data-checkout-wake-status]');
 const standard=checkoutPage&&window.AZOBSSTechDelivery&&customSelection===null&&!override&&
   items.every(item=>item.bundleType!=='custom-pc'&&!item.productId.startsWith('MARKET-'));
 const notes=[...new Set(items.map(item=>item.requestNote).filter(Boolean))].join('\n').slice(0,800);
 const prepared=standard?prepareCheckoutContact(checkoutPage,items,notes):null;
 if(prepared&&status){
   status.hidden=false;
   status.textContent='You can enter your contact details while we check prices.';
 }
 const state=checkoutPage?await readiness:await checkBackend(false);
 if(owner!==currentCustomerUid()||checkoutPage&&!state.ready)return;
 if(prepared){
   if(!prepared.form.isConnected)return;
   if(resumeExistingCheckout(hub,items))return true;
   if(checkoutCartSignature(readCart())!==checkoutCartSignature(items))throw Error('Your cart has changed. Please review it again.');
   if(!state.capabilities.chipOrderCheckout||!state.capabilities.directChipCheckout)throw Error('Checkout is unavailable.');
   prepared.finish(state.capabilities.savedCheckoutAddress===true);
 }
 if(items.some(item=>item.bundleType==='custom-pc')&&!state.capabilities?.customPcBundleCart)throw Error('Custom PC checkout is being updated. Please try again later.');
 if(items.some(item=>item.bundleType==='custom-pc'&&(item.productId.includes('~')||item.productId==='CUSTOM-PC-gaming-budget'))&&!state.capabilities?.customPcOptions1722)throw Error('Checkout is unavailable for this configuration. Please try again shortly.');
 if(items.some(item=>item.productId.startsWith('MARKET-'))&&!(state.capabilities?.marketCheckout1838&&state.capabilities.directChipCheckout))
   throw Error('Market checkout is temporarily unavailable. Please try again shortly.');
 if(state.ready&&state.capabilities.chipOrderCheckout&&window.AZOBSSTechDelivery){
   const directCheckout=state.capabilities.directChipCheckout===true;
   return openDeliveryCheckout({newRequest:true,directCheckout,savedCheckoutAddress:directCheckout&&state.capabilities.savedCheckoutAddress===true,items,notes,confirmedItemTotal:cartTotals(items),checkCart:!!prepared},prepared?.root);
 }
 const root=modal('Request Quote',checkoutHtml(items));
 root.dataset.pcCustomerOwner=currentCustomerUid();
 root.querySelector('[data-checkout-back]').onclick=()=>{if(root.id==='azCheckoutStage')location.href='/cart/';else closeModal();};
 root.querySelector('[data-submit-order]').onclick=()=>submitOrder(root,items);
 refreshCheckoutBackendStatus(root,false)
}
function removeSubmittedItems(items){
 const remaining=readCart().map(item=>{
   const sent=items.find(row=>row.productId===item.productId);
   return sent?{...item,qty:Math.max(0,Number(item.qty||1)-Number(sent.qty||1))}:item;
 }).filter(item=>item.qty>0);
 saveCart(remaining);
}
function orderErrorMessage(r,d){
 const messages=new Map([
  ['market_pickup_required','Market orders require pickup at AZOBSS.'],
  ['checkout_details_required','Reload checkout and try again.'],
  ['checkout_delivery_unavailable','These items exceed the courier’s weight or size limit.'],
  ['checkout_already_saved','Checkout already saved. View your invoice in My Requests & Orders.'],
  ['checkout_order_unavailable','This invoice is unavailable.'],
  ['checkout_total_changed','Your order has changed. Review the updated total before paying.'],
  ['address_limit','You have 20 saved addresses. Clear the save address checkbox or manage your addresses in Settings.'],
  ['unknown_product','Product not found. Please reload your cart.'],
  ['product_hidden','This product is no longer available.'],
  ['request_limit','The order exceeds the quantity limit. Please review your cart.'],
  ['checkout_items_unavailable','Review the unavailable items in your order summary.'],
  ['courier_address_required','Enter a delivery address for shipping.'],
  ['quote_expired','This quote has expired. Contact AZOBSS for an updated quote.'],
  ['quote_changed','This quote has changed. Review the latest version before continuing.']
 ]);
 if(r.status===401)return 'Your session has expired. Please sign in again.';
 if(messages.has(d?.error))return messages.get(d.error);
 if(r.status===404||r.status===405||r.status===503)return 'The requested service is unavailable. Please try again shortly.';
 if(typeof document==='undefined'||!document.getElementById('azCheckoutStage'))return d?.message||d?.error||'Unable to process this order.';
 return 'Unable to process this request. Check your details and try again (HTTP '+r.status+').';
}
async function submitOrder(root,items){
 const btn=root.querySelector('[data-submit-order]');btn.disabled=true;btn.textContent='Sending…';
 try{
  await window.AZOBSSRenderWake?.wait(null,{anchor:btn});
  await requireBackendReady(false);const headers=Object.assign({'Content-Type':'application/json'},await requireLogin());
  const owner=root.dataset.pcCustomerOwner;
  if(owner!==currentCustomerUid())throw Error('Your account changed. Open My Cart and try again.');
  const profile=profileDefaults();
  const payload={intent:'quote',deferDelivery:true,items:items.map(x=>({productId:x.productId,qty:x.qty})),
    customerName:profile.name,customerPhone:profile.phone,customerEmail:profile.email,notes:root.querySelector('#azPcNotes').value.trim()};
  const r=await fetchWithTimeout(BACKEND+'/api/pc-shop/orders',{method:'POST',headers,body:JSON.stringify(payload)},75000,'Request server');const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.ok)throw new Error(orderErrorMessage(r,d));
  if(d.order?.requestOnly!==true||d.order.invoiceIssued||d.order.deliveryDetailsPending!==true)throw new Error('Unable to process this request. Your selection is saved.');
  if(owner!==currentCustomerUid())return;
  removeSubmittedItems(items);
  if(!root.isConnected)return;
  const note=d.duplicate?'This request is already saved. We used your existing request to avoid a duplicate.':'We saved your selections and quantities. AZOBSS will check supplier stock, specifications and prices. No invoice was issued or payment taken.';
  modal('Request Saved',`<div class="az-pc-order-card" data-customer-order="${esc(d.order.orderId)}"><div class="az-pc-order-id">${esc(d.order.quoteNo||d.order.orderId)}</div><div class="az-pc-shop-note">${esc(note)} Open My Requests when your quote is ready.</div><div class="az-pc-cart-actions"><button class="az-pc-shop-btn primary" data-view-orders type="button">View My Requests & Orders</button></div></div>`).querySelector('[data-view-orders]').onclick=openOrders;
 }catch(e){toast(e.message||String(e));if(root?.isConnected){btn.disabled=false;btn.textContent='Send Quote Request';refreshCheckoutBackendStatus(root,true)}}
}
async function requestSingleQuote(raw){addCart(raw,true)}
const flow=['order-received','processing','packed','shipped','in-transit','delivered','completed'];
function statusLabel(s){return String(s||'').replace(/-/g,' ').replace(/\b\w/g,m=>m.toUpperCase())}
function legacyOrderCard(o){const idx=Math.max(0,flow.indexOf(o.fulfillmentStatus||'order-received')),doc=o.receiptNo||o.invoiceNo||o.quoteNo||'',docText=doc?esc(doc):'Order only • Invoice not yet issued';return `<div class="az-pc-order-card" data-customer-order="${esc(o.orderId)}"><div class="az-pc-order-top"><div><div class="az-pc-order-id">${esc(o.orderId)}</div><div class="az-pc-cart-meta">${docText} • ${new Date(o.createdAtMs||Date.now()).toLocaleString('en-MY')}</div></div><span class="az-pc-order-state">${esc(statusLabel(o.status))}</span></div><div class="az-pc-order-items">${(o.items||[]).map(x=>`${esc(x.name)} × ${x.qty}`).join('<br>')}</div><div class="az-pc-order-timeline">${flow.map((x,i)=>`<span class="az-pc-order-step ${i<=idx?'done':''}" title="${esc(statusLabel(x))}"></span>`).join('')}</div><div class="az-pc-order-foot"><span>Payment: ${esc(statusLabel(o.paymentStatus))}</span><span>${o.trackingNumber?`${esc(o.courier||'Courier')}: ${esc(o.trackingNumber)}`:'Tracking: -'}</span><span>${o.priceConfirmed?`Current total: ${money(o.confirmedTotal||o.referenceSubtotal)}`:`Current: ${money(o.referenceSubtotal)}`}</span></div></div>`}
function requestOrderCard(o){
 if(!o.requestOnly)return legacyOrderCard(o);
 const expired=Number(o.quoteExpiresAtMs)>0&&Number(o.quoteExpiresAtMs)<=Date.now(),offered=(o.status==='quote-ready'||o.chipOnly&&o.status==='quote-accepted')&&!expired;
 const notes={'quote-requested':'Request saved. AZOBSS is checking supplier stock and final prices.','quote-ready':'Review the total and delivery details before accepting. You won’t be charged when you accept.','quote-accepted':'Quote accepted. AZOBSS will check stock again before issuing your invoice.','quote-declined':'Quote declined. AZOBSS can review your selections or prices.','awaiting-payment':'Your invoice was issued after you accepted the quote. Follow the payment instructions from AZOBSS.'};
 const note=o.deliveryDetailsPending&&offered?'Prices are available. Continue to checkout to choose shipping or pickup.':expired&&!o.invoiceNo?'This quote has expired. Ask AZOBSS to check stock and prices again.':o.chipOnly&&offered?'Review the final total before paying via CHIP.':notes[o.status]||statusLabel(o.status);
 const buttons=!o.invoiceNo&&!['cancelled','refunded'].includes(o.status)?`<div class="az-pc-cart-actions">${offered?`<button type="button" class="az-pc-shop-btn primary" data-request-action="${o.deliveryDetailsPending?'delivery':o.chipOnly?'accept-pay':'accept'}" data-request-id="${esc(o.orderId)}" data-quote-version="${Number(o.quoteVersion)}" data-quote-total="${Number(o.confirmedTotal)}">${o.deliveryDetailsPending?'Continue to Checkout':o.chipOnly?'Accept &amp; Pay via CHIP':'Accept Quote'}</button>${o.status==='quote-ready'?`<button type="button" class="az-pc-shop-btn" data-request-action="decline" data-request-id="${esc(o.orderId)}" data-quote-version="${Number(o.quoteVersion)}">Decline</button>`:''}`:''}<button type="button" class="az-pc-shop-btn" data-request-action="cancel" data-request-id="${esc(o.orderId)}" data-quote-version="${Number(o.quoteVersion)}">Cancel Request</button></div>`:'';
 return `<div class="az-pc-order-card" data-customer-order="${esc(o.orderId)}"><div class="az-pc-order-top"><div><div class="az-pc-order-id">${esc(o.quoteNo||o.orderId)}</div><div class="az-pc-cart-meta">${esc(o.orderId)} · ${new Date(o.createdAtMs).toLocaleString('en-MY')}</div></div><span class="az-pc-order-state">${esc(statusLabel(o.status))}</span></div><div class="az-pc-order-items">${(o.items||[]).map(x=>`${esc(x.name)}${x.optionLabel?` · ${esc(x.optionLabel)}`:''} × ${Number(x.qty)}${agreedLinePrice(x)}${bundleDetails(x)}`).join('<br>')}</div><div class="az-pc-cart-summary"><div class="az-pc-cart-summary-row"><span>Reference subtotal</span><b>${money(o.referenceSubtotal)}</b></div>${o.priceConfirmed?`<div class="az-pc-cart-summary-row"><span>Quoted items</span><b>${money(o.confirmedItemTotal)}</b></div><div class="az-pc-cart-summary-row"><span>Delivery</span><b>${o.deliveryDetailsPending?(o.fixedDeliveryOffer?money(o.fixedDeliveryOffer.charge)+' / free pickup':'To be confirmed'):money(o.shippingCharge)}</b></div><div class="az-pc-cart-summary-row total"><span>${o.deliveryDetailsPending?'Items subtotal':'Final quote'}</span><b>${money(o.confirmedTotal)}</b></div>`:''}</div><div class="az-pc-shop-note">${esc(note)}${o.quoteExpiresAtMs&&!o.invoiceNo?`<br>Quote valid until: ${new Date(o.quoteExpiresAtMs).toLocaleString('en-MY')}. Stock has not been reserved.`:''}${o.invoiceNo?`<br>Invoice: ${esc(o.invoiceNo)} · ${esc(statusLabel(o.paymentStatus))}`:''}</div>${buttons}</div>`
}
async function requestDecision(button){
 const action=button.dataset.requestAction,id=button.dataset.requestId,quoteVersion=Number(button.dataset.quoteVersion);
 const pay=action==='accept-pay';
 const prompt=action==='accept'?`Accept the final total of ${money(button.dataset.quoteTotal)}? AZOBSS will confirm stock again before issuing an invoice.`:action==='decline'?'Decline this quote?':'Cancel this request?';
 if(!pay&&!confirm(prompt))return;
 button.disabled=true;
 try{
   const root=button.closest('[data-pc-customer-owner]');
   const headers={...await requireLogin(),'Content-Type':'application/json'};
   if(root?.dataset.pcCustomerOwner!==currentCustomerUid())throw Error('Your account has changed. Reopen your order.');
   const payload={action,quoteVersion,...(pay?{acceptedTotal:Number(button.dataset.quoteTotal)}:{})};
   const response=await fetchWithTimeout(BACKEND+'/api/pc-shop/orders/'+encodeURIComponent(id)+'/decision',{method:'POST',headers,body:JSON.stringify(payload)},25000,'Quote decision');
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok)throw Error(result.message||result.error||'Request failed');
   if(pay&&result.order.invoiceNo)return continueToChip(result.order,root);
   toast(action==='accept'?'Quote accepted. Please wait for final confirmation from AZOBSS.':'Your selection has been saved.');
   await openOrders(id,'quote');
 }catch(error){toast(error.message||error);button.disabled=false}
}
let customerViewGeneration=0;
const currentCustomerUid=()=>String(window.azobssGetCurrentFirebaseUid?.()||'');
function orderCard(o){return (o.requestOnly?requestOrderCard(o):legacyOrderCard(o))+(window.AZOBSSTechDelivery?.orderDelivery(o)||'')+(window.AZOBSSPcDocuments1541?.actions(o)||'');}
async function openOrders(selectedOrderId,selectedDocument=''){
 const entry=new URL(location.href),focused=typeof selectedOrderId==='string'?selectedOrderId:selectedOrderId===undefined?entry.searchParams.get('order')||'':'',kind=selectedDocument||(!selectedOrderId?entry.searchParams.get('document')||'':'');
 const generation=++customerViewGeneration,root=modal('My Requests & Orders','<div class="az-pc-shop-empty">Loading your requests and orders…</div>');let owner='';
 const live=()=>root.isConnected&&generation===customerViewGeneration&&owner===currentCustomerUid();
 try{
  const h=await requireLogin();owner=currentCustomerUid();root.dataset.pcCustomerOwner=owner;
  const r=await fetchWithTimeout(BACKEND+'/api/pc-shop/orders'+(focused?'/'+encodeURIComponent(focused):''),{headers:h,cache:'no-store'},22000,'Requests server'),d=await r.json().catch(()=>({}));if(!live())return;if(!r.ok||!d.ok)throw new Error(orderErrorMessage(r,d));
  const orders=focused?[d.order]:d.orders||[];
  for(const order of orders)window.AZOBSSCustomerHub1538?.settleTechCheckout?.(order);
  const body=root.querySelector('.az-pc-shop-modal-body');
  body.innerHTML='<div class="az-pc-cart-actions"><button type="button" class="az-pc-shop-btn" data-open-pc-list>← My Cart</button><button type="button" class="az-pc-shop-btn" data-all-requests>All Requests & Orders</button><button type="button" class="az-pc-shop-btn" data-refresh-requests>Refresh</button></div>'+(orders.length?'<div class="az-pc-orders-list">'+orders.map(o=>focused?'<div class="az-pc-order-card az-pc-request-focused1538" data-customer-order="'+esc(o.orderId)+'" tabindex="-1">'+(window.AZOBSSPcDocuments1541?.details(o,kind)||orderCard(o))+(kind==='quote'||!o.invoiceNo?requestOrderCard(o):'')+(window.AZOBSSTechDelivery?.orderDelivery(o)||'')+'</div>':orderCard(o)).join('')+'</div>':'<div class="az-pc-shop-empty">No orders yet. Add items to your cart to continue to checkout.</div>');
  body.querySelectorAll('[data-request-action]').forEach(b=>b.onclick=()=>{
   if(b.dataset.requestAction!=='delivery')return requestDecision(b);
   if(root.id==='azCheckoutStage')return openDeliveryCheckout(orders.find(o=>o.orderId===b.dataset.requestId));
   location.href='/checkout/?order='+encodeURIComponent(b.dataset.requestId)+'&document=quote';
  });
  body.querySelectorAll('[data-open-document]').forEach(b=>b.onclick=()=>{
   if(b.dataset.openDocument==='invoice'&&root.id!=='azCheckoutStage'){location.href='/checkout/?order='+encodeURIComponent(b.dataset.documentOrder)+'&document=invoice';return;}
   openOrders(b.dataset.documentOrder,b.dataset.openDocument);
  });
  body.querySelectorAll('[data-download-document]').forEach(b=>b.onclick=async()=>{const message=body.querySelector('[data-document-message]');b.disabled=true;try{const h=await requireLogin();if(!live())return;const r=await fetchWithTimeout(BACKEND+'/api/pc-shop/orders/'+encodeURIComponent(b.dataset.documentOrder)+'/documents/'+b.dataset.downloadDocument,{headers:h,cache:'no-store'},22000,'Document server'),d=await r.json();if(!live())return;if(!r.ok||!d.ok)throw Error(d.message||'Document unavailable. Refresh this order.');const pdf=await window.AZOBSSPcDocuments1541.pdf();if(live())pdf.download(d.document.pdf,d.document.kind==='quote'?'quotation':d.document.kind);}catch(e){if(live()&&message)message.textContent=e.message||'Download failed. Please retry.';}finally{b.disabled=false;}});
  window.AZOBSSBusinessCheckout?.mountInvoice(body.querySelector('[data-business-invoice-payment]'), d.order, requireLogin);
  body.querySelector('[data-payment-report]')?.addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,b=form.querySelector('button'),message=body.querySelector('[data-document-message]');b.disabled=true;try{const h=await requireLogin();if(!live())return;const r=await fetchWithTimeout(BACKEND+'/api/pc-shop/orders/'+encodeURIComponent(focused)+'/payment-report',{method:'POST',headers:{...h,'Content-Type':'application/json'},body:JSON.stringify({reference:form.elements.reference.value})},22000,'Payment reference'),d=await r.json();if(!live())return;if(!r.ok||!d.ok)throw Error(d.message||'Unable to submit reference.');await openOrders(focused,'invoice');}catch(e){if(live()&&message)message.textContent=e.message||'Unable to submit reference.';b.disabled=false;}});
  body.querySelector('[data-open-pc-list]').onclick=()=>openCart(false);
  body.querySelector('[data-all-requests]').onclick=()=>{const u=new URL(location.href);u.searchParams.delete('order');u.searchParams.delete('document');history.replaceState(null,'',u);openOrders('');};
  body.querySelector('[data-refresh-requests]').onclick=()=>openOrders(focused,kind);
  if(focused&&d.order?.canPay){const delay=Math.max(0,Number(d.order.invoiceExpiresAtMs)-Date.now());const timer=setTimeout(()=>{if(!live())return;body.querySelector('.az-pc-payment1541')?.remove();const badge=body.querySelector('[data-document-status]');if(badge&&body.querySelector('[data-document-kind="invoice"]')){badge.dataset.documentStatus='expired';badge.textContent='Expired';}const message=body.querySelector('[data-document-message]');if(message)message.textContent='This invoice has expired. Contact AZOBSS to recheck supplier stock before making payment.';},Math.min(delay,2147483647));modalAbort?.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});}
  if(focused)body.querySelector('[data-customer-order]')?.focus({preventScroll:true});
 }catch(e){if(!root.isConnected||generation!==customerViewGeneration)return;const body=root.querySelector('.az-pc-shop-modal-body');if(body)body.innerHTML='<div class="az-pc-shop-empty">'+esc(e.message||e)+'<div class="az-pc-cart-actions"><button class="az-pc-shop-btn primary" data-orders-retry type="button">Try again</button><a class="az-pc-shop-btn" href="/?next='+encodeURIComponent('/PC-Build/?requests=1')+'#login">Sign in</a></div></div>';body?.querySelector('[data-orders-retry]')?.addEventListener('click',()=>openOrders(focused,kind),{once:true});}
}
window.addEventListener('azobss:auth-state-ready',()=>{const root=document.querySelector('[data-pc-customer-owner]');if(root&&root.dataset.pcCustomerOwner!==currentCustomerUid()){customerViewGeneration++;if(root.id==='azCheckoutStage'){delete root.dataset.pcCustomerOwner;root.replaceChildren();window.dispatchEvent(new Event('azobss:checkout-account-change'));}else closeModal(false);}});
window.azobssPcRequestQuote=(customSelection=null,itemsOverride=null)=>openCheckout('quote',itemsOverride,customSelection);window.addEventListener('azobss-pc-list-updated',updateCartFab);window.azobssOpenPcCart=()=>openCart(false);window.azobssOpenPcRequests=openOrders;

function init(){if(document.getElementById('azCheckoutStage'))return;if(/^\/cart\/?$/i.test(location.pathname)){
 let checkoutWarmed=false;
 const warmCheckout=()=>{
   if(checkoutWarmed||!readCart().length)return;
   checkoutWarmed=true;
   warmCartServer();
 };
 warmCheckout();
 window.addEventListener('azobss:auth-state-ready',warmCheckout);
 window.addEventListener('azobss-pc-list-updated',warmCheckout);
 const entry=new URL(location.href);
 if(entry.searchParams.get('quote')==='1'){
  const url=new URL(location.href);url.searchParams.delete('quote');history.replaceState(null,'',url);openCheckout();
 }
 if(entry.searchParams.get('requests')==='1')openOrders();
 return;
 }ensureShell();document.addEventListener('click',e=>{const b=e.target.closest?.('[data-az-shop-cart-toggle],#cartBtn,[data-action="cart"],#cartBtnGlobal,#btnCartGlobal,button[aria-label="Cart"],a[aria-label="Cart"]');if(b){e.preventDefault();e.stopImmediatePropagation();openCart(false);}},{capture:true});const entry=new URL(location.href).searchParams;if(entry.get('requests')==='1')openOrders();else if(entry.get('quote')==='1'){
 let openingQuote=false;
 const consumeQuote=async()=>{
   if(openingQuote)return;
   openingQuote=true;
   try{await requireLogin();}catch{openingQuote=false;return;}
   if(!readCart().length){location.replace('/cart/');return;}
   openCheckout('quote').then(()=>{
     openingQuote=false;
     if(!document.querySelector('[data-submit-order]'))return;
     const url=new URL(location.href);url.searchParams.delete('quote');history.replaceState(null,'',url);
   });
 };
 consumeQuote();
 window.addEventListener('azobss:auth-state-ready',()=>{
   if(new URL(location.href).searchParams.get('quote')==='1'&&currentCustomerUid()&&!document.querySelector('[data-submit-order]'))consumeQuote();
 });
}else if(entry.get('list')==='1')openCart(false);window.addEventListener('azobss:auth-state-ready',onCatalogAuthReady);window.addEventListener('azobss:pc-admin-view-change',()=>{document.querySelectorAll('[data-pc-admin-source]').forEach(el=>el.remove());renderHardware();reloadAdminCatalogue()});try{cleanupPcShopModalState('init')}catch(e){console.warn('AZOBSS modal cleanup init:',e)}window.addEventListener('azobss:pc-visibility-change',setSyncStatus);renderHardware();loadCatalog();loadStorefrontSnapshot();watchPcCards();window.addEventListener('storage',e=>{if(e.key===CART_KEY){if(catalogMeta.mode==='live')syncCartPrices(true);updateCartFab()}});window.addEventListener('focus',()=>{try{cleanupPcShopModalState('focus')}catch(_){}});window.addEventListener('pageshow',()=>{try{cleanupPcShopModalState('pageshow')}catch(_){}});document.addEventListener('visibilitychange',()=>{if(!document.hidden)try{cleanupPcShopModalState('visible')}catch(_){}});document.addEventListener('azobss:session-resume',()=>{try{cleanupPcShopModalState('session-resume')}catch(_){}});setInterval(()=>{try{if(document.querySelector('.az-pc-shop-backdrop')||document.body.classList.contains('az-pc-shop-modal-open'))cleanupPcShopModalState('interval')}catch(_){}},2500);if(typeof window.azobssLongSessionInterval==='function')window.azobssLongSessionInterval(loadCatalog,10*60*1000);else setInterval(loadCatalog,10*60*1000)}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
