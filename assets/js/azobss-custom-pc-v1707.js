(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AZOBSSCustomPC1707=api;})(typeof window!=='undefined'?window:globalThis,function(){
 'use strict';
 // Explicit compatible starting configurations. Only stable, priced AZOBSS catalogue IDs are used.
 // Prices are always resolved against the active catalogue; never hardcoded in profiles.
 const profiles=[
 {id:'office-basic',use:'office',level:'Entry',title:'Office Essential',desc:'Dokumen, akaun, web dan pembelajaran. Grafik terbina dalam.',parts:[['amd-cpu','4512115b5dc0',0],['amd-mobo','5ccc9a6c4a87',0],['ram','c28b40d0cf37',0,2],['ssd','3225f288844c',1],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'office-plus',use:'office',level:'Mid',title:'Office Productivity',desc:'Multitasking, pejabat dan kerja AutoCAD 2D asas. Grafik terbina dalam.',parts:[['intel-cpu','ca9647a4cfea',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',1,2],['ssd','e97780995418',1],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'gaming-entry',use:'gaming',level:'Entry',title:'Gaming 1080p',desc:'PC gaming permulaan dengan GPU dedicated; prestasi sebenar bergantung pada game dan tetapan.',parts:[['intel-cpu','861eb6fd0955',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',0,2],['ssd','e97780995418',1],['gpu','2d039add953d',0],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',1],['case','4a73c933453d',0]]},
 {id:'gaming-mid',use:'gaming',level:'Mid',title:'Gaming 1440p',desc:'Kelas gaming pertengahan dengan AM5 dan RTX 5070.',parts:[['amd-cpu','251469bb6ae1',0],['amd-mobo','bda59ecc619f',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',1],['gpu','ad7efab2e9a7',0],['cooler','1e2046384577',0],['psu','23abf7dd7ba2',0],['case','9e78d2da84da',0]]},
 {id:'gaming-high',use:'gaming',level:'High',title:'Gaming Enthusiast / 4K',desc:'GPU kelas tinggi dan CPU X3D; semak prestasi mengikut permainan.',parts:[['amd-cpu','5ba28b1118e4',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',2],['gpu','c31f5c9fd529',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'creator-pro',use:'creator',level:'High',title:'Creator / 3D Performance',desc:'Rendering, suntingan video, CAD 3D dan kerja berat; semak keperluan perisian.',parts:[['amd-cpu','f50489a073dd',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],['gpu','c31f5c9fd529',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'workstation-pro',use:'workstation',level:'Flagship',title:'Professional Workstation / AI',desc:'GPU workstation 24GB untuk aplikasi profesional; sahkan RAM/VRAM dan pensijilan yang diperlukan.',parts:[['amd-cpu','f50489a073dd',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],['gpu','3d2320a371a9',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]}
 ];
 // Only catalogue casing photos already shipped with the website. Series images
 // are explicitly distinguished from model photographs; no assembled PC is implied.
 const casePhotos=Object.freeze({
  'VNP-e181218c6fbc--0':{image:'/PC-Build/images/shop/9515d2dd3eddcc5cdf1c196b.webp',kind:'model',name:'Cooler Master Elite 500'},
  'VNP-4a73c933453d--0':{image:'/PC-Build/images/shop/d10b2a591ac3f9f4fdc0a411.webp',kind:'model',name:'Cooler Master MasterBox Lite 600'},
  'VNP-9e78d2da84da--0':{image:'/PC-Build/images/shop/d00d83fee488ff506a3a67f0.webp',kind:'series',name:'Corsair FRAME 4000D'},
  'VNP-06492202ca19--0':{image:'/PC-Build/images/shop/69e29c122b36697597d06cfa.webp',kind:'series',name:'Cooler Master MasterFrame 600'}
 });
 const useLabels=Object.freeze({office:'Office Use',gaming:'Gaming Use',creator:'Creator / 3D',workstation:'Workstation / AI'});
 const levelLabels=Object.freeze({Entry:'Entry Level',Mid:'Mid Range',High:'High Performance',Flagship:'Flagship'});
 const componentLabels=Object.freeze({'intel-cpu':'CPU','amd-cpu':'CPU','intel-mobo':'Motherboard','amd-mobo':'Motherboard',gpu:'GPU',ram:'RAM',ssd:'SSD',hdd:'HDD',cooler:'Cooler',psu:'PSU',case:'Casing'});
 function displayTitle(profile,components){
  const cpu=components.find(p=>p.cat.endsWith('-cpu'))?.name;
  const gpu=components.find(p=>p.cat==='gpu')?.name;
  return 'AZOBSS Custom PC'+(profile?.title?' · '+profile.title:'')+(cpu?' · '+cpu:'')+(gpu?' / '+gpu:'');
 }
 function componentSpecs(components){
  return components.map(p=>({label:componentLabels[p.cat]||p.cat,value:p.name+(p.qty>1?' × '+p.qty:'')}));
 }
 function presentation(profile){
  const entries=Array.isArray(profile?.entries)?profile.entries:[];
  const part=(...cats)=>entries.filter(e=>cats.includes(e.cat)).map(e=>e.p.label+(e.qty>1?' × '+e.qty:'')).join(' + ');
  const casing=entries.find(e=>e.cat==='case');
  const photo=casing&&Object.hasOwn(casePhotos,casing.p.id)?casePhotos[casing.p.id]:null;
  return {
   use:useLabels[profile?.use]||'Custom PC',
   level:levelLabels[profile?.level]||'Perlu semakan',
   caseName:photo?.name||casing?.p.label||'Casing belum disahkan',
   photo:photo?{...photo}:null,
   title:displayTitle(profile,entries.map(e=>({cat:e.cat,name:e.p.label}))),
   details:componentSpecs(entries.filter(e=>!e.cat.endsWith('-cpu')&&!['gpu','ram','ssd','hdd'].includes(e.cat)).map(e=>({cat:e.cat,name:e.p.label,qty:e.qty}))),
   specs:[
    {label:'CPU',value:part('intel-cpu','amd-cpu')||'Belum disahkan'},
    {label:'GPU',value:part('gpu')||(profile?.use==='office'&&profile?.ready?'Grafik terbina dalam':'Belum disahkan')},
    {label:'RAM',value:part('ram')||'Belum disahkan'},
    {label:'Storage',value:part('ssd','hdd')||'Belum disahkan'}
   ]
  };
 }
 function resolve(catalog,latestDate,compat){
  const by=new Map((catalog.categories||[]).flatMap(c=>(c.options||[]).map(p=>[p.id,{cat:c.id,p}])));
  return profiles.map(profile=>{
   const missing=[],entries=[];for(const [cat,key,index,qty=1] of profile.parts){const id='VNP-'+key+'--'+index,row=by.get(id);
    if(!row||row.cat!==cat||!(row.p.price>0)||String(row.p.priceCheckedAt||'').slice(0,10)!==latestDate||row.p.sourceStatus==='previous'||row.p.sourceStatus==='not_quoted'){missing.push(id);continue;}
    entries.push({...row,qty,lineIndex:0});
   }
   const check=compat.inspect(entries),ready=missing.length===0&&check.errors.length===0, total=ready?entries.reduce((sum,row)=>sum+row.p.price*row.qty,0):null;
   return {...profile,entries,missing,check,ready,total};
  }).sort((a,b)=>(a.total??Infinity)-(b.total??Infinity));
 }
 // Reference net after one payment fee, excluding labour/delivery/other unrecorded costs.
 function profit(profile,adminRows,date){
  if(!profile?.ready||!date||!Array.isArray(adminRows))return null;
  const by=new Map(adminRows.map(p=>[p.id,p]));let cost=0;
  for(const e of profile.entries){const row=by.get(e.p.id);
   if(!row||row.sourceProvider!=='viewnet-pdf'||row.sourceStatus!=='verified'||String(row.sourceCheckedAt||'').slice(0,10)!==date||String(e.p.priceCheckedAt||'').slice(0,10)!==date||Number(row.price)!==Number(e.p.price)||!(Number(row.sourcePrice)>0)||!Number.isFinite(Number(row.sourcePrice)))return null;
   cost+=Math.round(Number(row.sourcePrice)*100)*e.qty;
  }
  const sale=Math.round(profile.total*100),fee=Math.max(200,Math.ceil(sale*2/100)),net=sale-cost-fee;
  return {cost:cost/100,fee:fee/100,net:net/100,margin:sale?net/sale*100:0};
 }

 // The preset ID is a single sellable set. The server derives its BOM from
 // the same canonical profile, never from browser prices or component payloads.
 const bundlePrefix='CUSTOM-PC-';
 function bundleId(profileId){return bundlePrefix+profileId;}
 function bundleProfile(id){return profiles.find(p=>bundleId(p.id)===id)||null;}
 function bundleParts(profile){return profile.parts.map(([cat,key,index,qty=1])=>({cat,productId:'VNP-'+key+'--'+index,qty}));}
 function isBundleId(id){return typeof id==='string'&&id.startsWith(bundlePrefix);}
 function validateSelection(selection){
  if(!Array.isArray(selection)||selection.length!==1)throw Error('Pilihan Custom PC tidak sah.');
  const pair=selection[0];
  if(!Array.isArray(pair)||pair.length!==2||!bundleProfile(pair[0])||!Number.isInteger(pair[1])||pair[1]<1||pair[1]>20)throw Error('Pilihan Custom PC tidak sah.');
  return [pair];
 }
 function maxBundleQty(profile){return Math.min(20,...bundleParts(profile).map(p=>Math.floor(20/p.qty)));}
 function prepareCart(profile,cart){
  const preset=profile&&bundleProfile(bundleId(profile.id));
  if(!preset||!profile.ready||!Array.isArray(profile.entries)||!Array.isArray(cart))throw Error('Konfigurasi perlu disemak dahulu.');
  const parts=bundleParts(preset);
  const entries=parts.map(part=>{
   const e=profile.entries.find(row=>row.p.id===part.productId&&row.cat===part.cat&&row.qty===part.qty);
   if(!e||!Number.isFinite(e.p.price)||e.p.price<=0)throw Error('Harga komponen belum disahkan.');
   return e;
  });
  if(entries.length!==profile.entries.length)throw Error('Konfigurasi tidak sepadan.');
  const id=bundleId(preset.id),old=cart.find(p=>String(p.productId||p.id)===id),qty=Number(old?.qty??0)+1;
  if(!Number.isInteger(qty)||qty<1||qty>maxBundleQty(preset))throw Error('Had kuantiti set PC telah dicapai.');
  if(!old&&cart.length>=24)throw Error('Maksimum 24 item bagi satu permintaan. Semak troli anda.');
  const unitPrice=entries.reduce((sum,e)=>sum+Math.round(e.p.price*100)*e.qty,0)/100;
  const photo=presentation(profile).photo;
  const bundleComponents=entries.map(e=>({productId:e.p.id,name:e.p.label,qty:e.qty,unitPrice:e.p.price,category:e.cat}));
  const specParts=bundleComponents.map(e=>({...e,cat:e.category}));
  const row={...old,productId:id,name:displayTitle(preset,specParts),category:'Custom PC',qty,unitPrice,image:photo?.image||'',specs:componentSpecs(specParts).map(e=>e.label+': '+e.value),itemType:'pc-build',bundleType:'custom-pc',maxQty:maxBundleQty(preset),bundleComponents,priceMode:'azobss-selling',priceStatus:'snapshot',priceCheckedAt:entries[0].p.priceCheckedAt,requiresConfirmation:true};
  return {items:old?cart.map(p=>String(p.productId||p.id)===id?row:p):[...cart,row],selection:[[id,1]]};
 }
 function selectCheckoutItems(cart,selection){
  const [[id,qty]]=validateSelection(selection);
  const row=cart.find(p=>String(p.productId||p.id)===id);
  if(!row||row.bundleType!=='custom-pc'||!Number.isInteger(Number(row.qty))||Number(row.qty)<qty||qty>maxBundleQty(bundleProfile(id)))throw Error('Set Custom PC tidak lengkap dalam troli. Kembali dan semak konfigurasi.');
  return [{...row,productId:id,qty}];
 }
 // Backend reconstruction: product prices, labels and costs are resolved on the
 // server. Missing/hidden/unverified parts invalidate the entire set.
 function resolveBundle(raw,resolvePart){
  const id=String(raw?.productId||raw?.id||''),profile=bundleProfile(id),qty=Number(raw?.qty??1);
  if(!profile||!Number.isInteger(qty)||qty<1||qty>maxBundleQty(profile))return null;
  const components=[];
  for(const part of bundleParts(profile)){
   const item=resolvePart(part);
   if(!item||!Number.isFinite(item.unitPrice)||item.unitPrice<=0)return null;
   components.push({productId:part.productId,cat:part.cat,name:item.name,category:item.category,qty:part.qty,unitPrice:item.unitPrice,unitCost:item.unitCost,priceCheckedAt:item.priceCheckedAt});
  }
  const costsKnown=components.every(c=>Number.isFinite(c.unitCost)&&c.unitCost>0);
  const sum=field=>components.reduce((n,c)=>n+Math.round(c[field]*100)*c.qty,0)/100;
  return {productId:id,name:displayTitle(profile,components),category:'Custom PC',itemType:'pc-build',bundleType:'custom-pc',qty,unitPrice:sum('unitPrice'),unitCost:costsKnown?sum('unitCost'):0,unitCostVerified:costsKnown,bundleComponents:components.map(c=>({productId:c.productId,name:c.name,category:c.category,qty:c.qty,unitPrice:c.unitPrice,priceCheckedAt:c.priceCheckedAt||''})),specs:componentSpecs(components).map(e=>e.label+': '+e.value),priceMode:'azobss-selling',priceStatus:'snapshot',priceCheckedAt:components[0].priceCheckedAt||'',referencePriceOnly:true,requiresConfirmation:true,sourceName:'Viewnet pricelist'};
 }
 // Expand only for quantity validation, not for cart, invoices or checkout lines.
 function withinComponentLimits(items){
  const totals=new Map();
  for(const item of items){
   const parts=item.bundleType==='custom-pc'?item.bundleComponents:[{productId:item.productId,qty:1}];
   for(const part of parts){const n=(totals.get(part.productId)||0)+part.qty*item.qty;if(n>20)return false;totals.set(part.productId,n);}
  }
  return true;
 }
 return {profiles,resolve,profit,prepareCart,validateSelection,selectCheckoutItems,presentation,bundleId,bundleProfile,bundleParts,isBundleId,maxBundleQty,resolveBundle,withinComponentLimits};
});
