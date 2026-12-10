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
 return {profiles,resolve};
});
