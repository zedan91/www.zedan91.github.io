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

 // A Custom PC is a basket of real catalogue variants, never an invented SKU.
 function validateSelection(selection){
  if(!Array.isArray(selection)||!selection.length||selection.length>24)throw Error('Senarai Custom PC tidak sah.');
  const ids=new Set();
  return selection.map(pair=>{
   if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||!/^VNP-[A-Za-z0-9-]+--[0-9]+$/.test(pair[0])||!Number.isInteger(pair[1])||pair[1]<1||pair[1]>20||ids.has(pair[0]))throw Error('Senarai Custom PC tidak sah.');
   ids.add(pair[0]);return pair;
  });
 }
 function prepareCart(profile,cart){
  if(!profile?.ready||!Array.isArray(profile.entries)||!profile.entries.length||!Array.isArray(cart))throw Error('Konfigurasi perlu disemak dahulu.');
  const selection=validateSelection(profile.entries.map(e=>[e.p.id,e.qty]));
  const items=new Map(cart.map(p=>[String(p.productId||p.id),p]));
  for(const e of profile.entries){
   const p=e.p,old=items.get(p.id),qty=Number(old?.qty??0)+e.qty;
   if(!Number.isInteger(qty)||qty>20||qty<1)throw Error('Maksimum 20 unit bagi setiap model. Semak troli anda.');
   if(!Number.isFinite(p.price)||p.price<=0)throw Error('Harga komponen belum disahkan.');
   items.set(p.id,{...old,productId:p.id,name:p.label,category:p.section,qty,unitPrice:p.price,image:p.image,specs:p.specs,itemType:'hardware',priceMode:'azobss-selling',priceStatus:'snapshot',priceCheckedAt:p.priceCheckedAt,requiresConfirmation:true});
  }
  if(items.size>24)throw Error('Maksimum 24 model bagi satu permintaan. Semak troli anda.');
  return {items:[...items.values()],selection};
 }
 function selectCheckoutItems(cart,selection){
  const pairs=validateSelection(selection);
  return pairs.map(([id,qty])=>{
   const row=cart.find(p=>String(p.productId||p.id)===id);
   if(!row||!Number.isFinite(Number(row.qty))||Number(row.qty)<qty)throw Error('Komponen Custom PC tidak lengkap dalam troli. Kembali dan semak konfigurasi.');
   return {...row,productId:id,qty};
  });
 }
 return {profiles,resolve,profit,prepareCart,validateSelection,selectCheckoutItems};
});
