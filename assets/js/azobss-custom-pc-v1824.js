(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./azobss-pc-model-v1537'));else root.AZOBSSCustomPC1707=factory(root.AZOBSSPcModel);})(typeof window!=='undefined'?window:globalThis,function(model){
 'use strict';
 // Explicit compatible starting configurations. Only stable, priced AZOBSS catalogue IDs are used.
 // Prices are always resolved against the active catalogue; never hardcoded in profiles.
 const originalProfiles=[
 {id:'gaming-budget',use:'gaming',level:'Entry',title:'Light Gaming / Esports',desc:'Ryzen 5 with Radeon Vega 7 for esports at low settings.',parts:[['amd-cpu','4512115b5dc0',0],['amd-mobo','5ccc9a6c4a87',0],['ram','c28b40d0cf37',0,2],['ssd','3225f288844c',0],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'office-basic',use:'office',level:'Entry',title:'Office Essential',desc:'Documents, accounting, web browsing and study.',parts:[['amd-cpu','4512115b5dc0',0],['amd-mobo','5ccc9a6c4a87',0],['ram','c28b40d0cf37',0,2],['ssd','3225f288844c',1],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'office-plus',use:'office',level:'Mid',title:'Office Productivity',desc:'Multitasking, office work and basic 2D AutoCAD.',parts:[['intel-cpu','ca9647a4cfea',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',1,2],['ssd','e97780995418',1],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'gaming-entry',use:'gaming',level:'Entry',title:'Gaming 1080p',desc:'Entry-level gaming with a dedicated GPU. Performance varies by game and settings.',parts:[['intel-cpu','861eb6fd0955',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',0,2],['ssd','e97780995418',1],['gpu','2d039add953d',0],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',1],['case','4a73c933453d',0]]},
 {id:'gaming-mid',use:'gaming',level:'Mid',title:'Gaming 1440p',desc:'Mid-range gaming with AM5 and an RTX 5070.',parts:[['amd-cpu','251469bb6ae1',0],['amd-mobo','bda59ecc619f',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',1],['gpu','ad7efab2e9a7',0],['cooler','1e2046384577',0],['psu','23abf7dd7ba2',0],['case','9e78d2da84da',0]]},
 {id:'gaming-high',use:'gaming',level:'High',title:'Gaming Enthusiast / 4K',desc:'High-end graphics with an X3D processor. Performance varies by game.',parts:[['amd-cpu','5ba28b1118e4',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',2],['gpu','c31f5c9fd529',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'creator-pro',use:'creator',level:'High',title:'Creator / 3D Performance',desc:'Rendering, video editing, 3D CAD and demanding workloads. Check your software requirements.',parts:[['amd-cpu','f50489a073dd',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],['gpu','c31f5c9fd529',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'workstation-pro',use:'workstation',level:'Flagship',title:'Professional Workstation / AI',desc:'A 24 GB workstation GPU for professional applications. Check memory and certification requirements.',parts:[['amd-cpu','f50489a073dd',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],['gpu','3d2320a371a9',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'office-intel-core',use:'office',level:'Entry',title:'Office Intel Core',parts:[['intel-cpu','d13ebeac2671',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',0,2],['ssd','3225f288844c',1],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'office-multitask',use:'office',level:'Mid',title:'Office Multitask 32GB',parts:[['amd-cpu','b662db36add5',0],['amd-mobo','5ccc9a6c4a87',0],['ram','c28b40d0cf37',1,2],['ssd','e97780995418',1],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'gaming-radeon-entry',use:'gaming',level:'Entry',title:'Radeon Gaming 1080p',parts:[['amd-cpu','e7c08f89af76',0],['amd-mobo','5ccc9a6c4a87',0],['ram','c28b40d0cf37',0,2],['ssd','e97780995418',1],['gpu','bf8687975531',0],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',1],['case','4a73c933453d',0]]},
 {id:'gaming-intel-plus',use:'gaming',level:'Mid',title:'Gaming Intel RTX 5060 Ti',cartLabel:'Gaming Intel',parts:[['intel-cpu','ee13bb45120f',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',1,2],['ssd','e97780995418',1],['gpu','dc91fcd031ee',0],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',1],['case','4a73c933453d',0]]},
 {id:'gaming-radeon-mid',use:'gaming',level:'Mid',title:'Radeon Gaming 1440p',parts:[['amd-cpu','251469bb6ae1',0],['amd-mobo','bda59ecc619f',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',1],['gpu','3fd1478c1bcc',0],['cooler','1e2046384577',0],['psu','23abf7dd7ba2',1],['case','9e78d2da84da',0]]},
 {id:'gaming-x3d',use:'gaming',level:'High',title:'Gaming X3D / RTX 5070 Ti',cartLabel:'Gaming X3D',parts:[['amd-cpu','dbfa34e81ea2',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',2],['gpu','12538618932f',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'creator-studio-9700x',use:'creator',level:'Mid',title:'Creator Studio 32GB',parts:[['amd-cpu','b31f65a284e4',0],['amd-mobo','bda59ecc619f',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',1],['gpu','dc91fcd031ee',0],['cooler','1e2046384577',0],['psu','58a7c683bd9a',1],['case','9e78d2da84da',0]]},
 {id:'creator-pro-64',use:'creator',level:'High',title:'Creator Pro 64GB',parts:[['amd-cpu','a0f2a3dd1a1a',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],['gpu','12538618932f',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'workstation-render',use:'workstation',level:'High',title:'Workstation Render 24GB',parts:[['amd-cpu','0dec0e287fa0',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],['gpu','3d2320a371a9',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]}
 ];
 const baseProfiles=[...originalProfiles,
 {id:'office-intel-14400',use:'office',level:'Mid',title:'Office Core i5 / 1TB',
  desc:'A 10-core Intel Core i5 for spreadsheets, browser-based tools and office work.',
  parts:[['intel-cpu','ee91d7b51a0c',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',0,2],['ssd','e97780995418',1],
   ['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'office-ryzen7',use:'office',level:'Mid',title:'Office Ryzen 7 / 32GB',
  desc:'Eight CPU cores, 32 GB of RAM and a 1 TB SSD for larger spreadsheets and multitasking.',
  parts:[['amd-cpu','aa87d79669e3',0],['amd-mobo','5ccc9a6c4a87',0],['ram','c28b40d0cf37',1,2],['ssd','e97780995418',1],
   ['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'office-core-ultra',use:'office',level:'High',title:'Office Core Ultra / DDR5',
  desc:'A Core Ultra 5 desktop with 32 GB of DDR5 and built-in Wi-Fi for everyday business work.',
  parts:[['intel-cpu','3b9628ccc600',0],['intel-mobo','5dbefd3ce0c9',0],['ram','f523aa8b8c3c',1,2],['ssd','e97780995418',1],
   ['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','e181218c6fbc',0]]},
 {id:'gaming-rtx3050-value',use:'gaming',level:'Entry',title:'Gaming Value RTX 3050',
  desc:'An affordable dedicated graphics option for esports and lighter games at 1080p.',
  parts:[['amd-cpu','b2de5f073c7f',0],['amd-mobo','5ccc9a6c4a87',0],['ram','c28b40d0cf37',0,2],['ssd','e97780995418',1],
   ['gpu','8a477f9973d6',0],['cooler','965e301c3f58',0],['psu','58a7c683bd9a',0],['case','4a73c933453d',0]]},
 {id:'gaming-am5-5060ti',use:'gaming',level:'Mid',title:'Gaming AM5 / RTX 5060 Ti 16GB',
  desc:'Ryzen 5 on AM5, 32 GB DDR5 and a 16 GB GPU for a wider choice of game settings.',
  parts:[['amd-cpu','99cd79c3fba1',0],['amd-mobo','ba962e3693f0',0],['ram','f523aa8b8c3c',1,2],['ssd','e97780995418',1],
   ['gpu','dc91fcd031ee',0],['cooler','1e2046384577',0],['psu','23abf7dd7ba2',0],['case','9e78d2da84da',0]]},
 {id:'gaming-x3d-radeon',use:'gaming',level:'High',title:'Gaming X3D / Radeon RX 9070 XT',
  desc:'Ryzen 7 9800X3D and 16 GB Radeon graphics for high-refresh gaming.',
  parts:[['amd-cpu','dbfa34e81ea2',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',2],
   ['gpu','3fd1478c1bcc',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'creator-editing-entry',use:'creator',level:'Entry',title:'Creator Editing / RTX 5060',
  desc:'An entry editing PC with Intel Quick Sync, dedicated NVIDIA graphics and 32 GB of RAM.',
  parts:[['intel-cpu','ee91d7b51a0c',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',1,2],['ssd','e97780995418',1],
   ['gpu','2d039add953d',0],['cooler','1e2046384577',0],['psu','58a7c683bd9a',1],['case','4a73c933453d',0]]},
 {id:'creator-ultra-64',use:'creator',level:'High',title:'Creator Core Ultra / 64GB',
  desc:'Core Ultra 7, 64 GB DDR5 and an RTX 5070 for video, 3D and multitasking.',
  parts:[['intel-cpu','bc70b30485b7',0],['intel-mobo','5dbefd3ce0c9',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],
   ['gpu','ad7efab2e9a7',0],['cooler','1e2046384577',0],['psu','23abf7dd7ba2',1],['case','9e78d2da84da',0]]},
 {id:'creator-render-4tb',use:'creator',level:'High',title:'Creator Render / 4TB',
  desc:'Ryzen 9 9900X, 64 GB DDR5 and a 4 TB NVMe drive for larger video and rendering projects.',
  parts:[['amd-cpu','0dec0e287fa0',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',3],
   ['gpu','12538618932f',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'workstation-local-ai-16',use:'workstation',level:'Mid',title:'Local AI Starter / RTX 5060 Ti 16GB',
  desc:'A 16 GB GPU and 64 GB system RAM for exploring local inference. Maximum model size depends on available VRAM and quantization.',
  parts:[['amd-cpu','99cd79c3fba1',0],['amd-mobo','ba962e3693f0',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],
   ['gpu','dc91fcd031ee',0],['cooler','1e2046384577',0],['psu','23abf7dd7ba2',0],['case','9e78d2da84da',0]]},
 {id:'workstation-rtx-pro2000',use:'workstation',level:'High',title:'Workstation RTX PRO 2000 / 16GB',
  desc:'Ryzen 9 and a 16 GB RTX PRO Blackwell GPU for professional design and local inference.',
  parts:[['amd-cpu','0dec0e287fa0',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],
   ['gpu','d5e43596f254',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',0],['case','06492202ca19',0]]},
 {id:'workstation-ai-rtx5080',use:'workstation',level:'Flagship',title:'AI Compute / RTX 5080 16GB',
  desc:'Ryzen 9 9950X, RTX 5080, 64 GB RAM and 4 TB NVMe for AI and creative workloads within 16 GB of VRAM.',
  parts:[['amd-cpu','f50489a073dd',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',3],
   ['gpu','c31f5c9fd529',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]}
 ];
 const cpuProfiles=[
 {id:'office-i7-12700',use:'office',level:'Mid',title:'Office Core i7-12700 / 32GB',
  desc:'Core i7, integrated graphics and 32 GB of RAM for multitasking and business applications.',
  parts:[['intel-cpu','6fc916d7e3b4',0],['intel-mobo','b5d2c4d6de2a',0],['ram','c28b40d0cf37',1,2],['ssd','e97780995418',1],
   ['cooler','1e2046384577',0],['psu','58a7c683bd9a',0],['case','9e78d2da84da',0]]},
 {id:'office-ultra7-265',use:'office',level:'High',title:'Office Core Ultra 7 265 / 32GB',
  desc:'Core Ultra 7 with integrated graphics, DDR5 and Wi-Fi for a high-multitasking office PC.',
  parts:[['intel-cpu','bc70b30485b7',0],['intel-mobo','5dbefd3ce0c9',0],['ram','f523aa8b8c3c',1,2],['ssd','e97780995418',1],
   ['cooler','1e2046384577',0],['psu','58a7c683bd9a',0],['case','9e78d2da84da',0]]},
 {id:'office-ryzen7-9700x',use:'office',level:'High',title:'Office Ryzen 7 9700X / 32GB',
  desc:'An eight-core AM5 desktop with integrated Radeon graphics, 32 GB DDR5 and a 1 TB NVMe SSD.',
  parts:[['amd-cpu','b31f65a284e4',0],['amd-mobo','ba962e3693f0',0],['ram','f523aa8b8c3c',1,2],['ssd','e97780995418',1],
   ['cooler','1e2046384577',0],['psu','58a7c683bd9a',0],['case','9e78d2da84da',0]]},
 {id:'gaming-i7-14700f',use:'gaming',level:'Mid',title:'Gaming Core i7-14700F / RTX 5060 Ti',
  desc:'A 20-core Core i7 with an RTX 5060 Ti 16GB and 32 GB DDR5 for gaming and streaming.',
  parts:[['intel-cpu','1ef7c18b3f44',0],['intel-mobo','a99092f32e7d',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',1],
   ['gpu','dc91fcd031ee',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',0],['case','06492202ca19',0]]},
 {id:'gaming-ultra5-225f',use:'gaming',level:'Mid',title:'Gaming Core Ultra 5 225F / RTX 5060',
  desc:'Core Ultra 5, 32 GB DDR5 and dedicated RTX graphics for 1080p gaming.',
  parts:[['intel-cpu','3e59cd039655',0],['intel-mobo','5dbefd3ce0c9',0],['ram','f523aa8b8c3c',1,2],['ssd','e97780995418',1],
   ['gpu','2d039add953d',0],['cooler','1e2046384577',0],['psu','23abf7dd7ba2',0],['case','9e78d2da84da',0]]},
 {id:'gaming-ultra7-265kf',use:'gaming',level:'High',title:'Gaming Core Ultra 7 265KF / RX 9070 XT',
  desc:'Core Ultra 7 on Z890 with Radeon RX 9070 XT 16GB and a 2 TB NVMe SSD.',
  parts:[['intel-cpu','5d707da1b178',0],['intel-mobo','78c21eeeac02',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',2],
   ['gpu','3fd1478c1bcc',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'gaming-ryzen5-7500x3d',use:'gaming',level:'Mid',title:'Gaming Ryzen 5 7500X3D / RX 9060 XT',
  desc:'Ryzen X3D on AM5 with a 16 GB Radeon GPU, 32 GB DDR5 and 1 TB storage.',
  parts:[['amd-cpu','5e9e8eab8b66',0],['amd-mobo','ba962e3693f0',0],['ram','f523aa8b8c3c',1,2],['ssd','e97780995418',1],
   ['gpu','bf8687975531',0],['cooler','1e2046384577',0],['psu','23abf7dd7ba2',0],['case','9e78d2da84da',0]]},
 {id:'gaming-ryzen7-9850x3d',use:'gaming',level:'Flagship',title:'Gaming Ryzen 7 9850X3D / RTX 5080',
  desc:'An X3D gaming PC with an RTX 5080, 32 GB DDR5 and a 2 TB NVMe SSD.',
  parts:[['amd-cpu','fb000bd09388',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',1,2],['ssd','e46398678464',2],
   ['gpu','c31f5c9fd529',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'creator-i7-14700',use:'creator',level:'High',title:'Creator Core i7-14700 / RTX 5070',
  desc:'A 20-core Core i7 with Quick Sync, RTX graphics, 64 GB DDR5 and a 2 TB NVMe SSD.',
  parts:[['intel-cpu','e7c2cc257c61',0],['intel-mobo','a99092f32e7d',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],
   ['gpu','ad7efab2e9a7',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'creator-ultra7-270k-plus',use:'creator',level:'High',title:'Creator Core Ultra 7 270K Plus / RTX 5070 Ti',
  desc:'A 24-core Core Ultra 7 with 64 GB DDR5 and 16 GB RTX graphics for demanding editing and rendering.',
  parts:[['intel-cpu','8e2263d85a44',0],['intel-mobo','78c21eeeac02',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',2],
   ['gpu','12538618932f',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'creator-ryzen9-9900x3d',use:'creator',level:'High',title:'Creator Ryzen 9 9900X3D / RTX 5070 Ti',
  desc:'A 12-core Ryzen 9 with 64 GB DDR5 and 4 TB NVMe storage for large creative projects.',
  parts:[['amd-cpu','a138a41d48ec',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',3],
   ['gpu','12538618932f',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'workstation-ultra9-285k',use:'workstation',level:'Flagship',title:'Workstation Core Ultra 9 285K / RTX PRO 4000',
  desc:'Core Ultra 9, 64 GB DDR5 and a 24 GB workstation GPU for professional 3D and local AI.',
  parts:[['intel-cpu','c1aeb4ce6df8',0],['intel-mobo','78c21eeeac02',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',3],
   ['gpu','3d2320a371a9',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]},
 {id:'workstation-ryzen9-9950x3d',use:'workstation',level:'Flagship',title:'Workstation Ryzen 9 9950X3D / RTX PRO 4000',
  desc:'A 16-core Ryzen 9, 64 GB DDR5 and a 24 GB workstation GPU for 3D and local AI.',
  parts:[['amd-cpu','e62f88ddbb23',0],['amd-mobo','7d071baaae5e',0],['ram','f523aa8b8c3c',2,2],['ssd','e46398678464',3],
   ['gpu','3d2320a371a9',0],['cooler','09f1e8ddeb40',0],['psu','23abf7dd7ba2',1],['case','06492202ca19',0]]}
 ].map(profile=>({...profile,currentOnly:true}));
 const profiles=[...baseProfiles,...cpuProfiles];
 // Keep the catalogue photo for cart and fallback. The card uses a cutout of its casing reference.
 const casePhotos=Object.freeze({
  'VNP-e181218c6fbc--0':{image:'/PC-Build/images/shop/9515d2dd3eddcc5cdf1c196b.webp',preview:'/PC-Build/images/custom-pc/elite-500-v1716.webp',kind:'model',name:'Cooler Master Elite 500'},
  'VNP-4a73c933453d--0':{image:'/PC-Build/images/shop/d10b2a591ac3f9f4fdc0a411.webp',preview:'/PC-Build/images/custom-pc/masterbox-600-lite-angle-v1718.webp',kind:'model',name:'Cooler Master MasterBox 600 Lite'},
  'VNP-9e78d2da84da--0':{image:'/PC-Build/images/shop/d00d83fee488ff506a3a67f0.webp',preview:'/PC-Build/images/custom-pc/frame-4000d-v1716.webp',kind:'series',name:'Corsair FRAME 4000D'},
  'VNP-06492202ca19--0':{image:'/PC-Build/images/shop/69e29c122b36697597d06cfa.webp',preview:'/PC-Build/images/custom-pc/masterframe-600-v1716.webp',kind:'series',name:'Cooler Master MasterFrame 600'}
 });
 const useLabels=Object.freeze({office:'Office Use',gaming:'Gaming Use',creator:'Creator / 3D',workstation:'Workstation / AI'});
 const levelLabels=Object.freeze({Entry:'Entry Level',Mid:'Mid Range',High:'High Performance',Flagship:'Flagship'});
 const componentLabels=Object.freeze({'intel-cpu':'CPU','amd-cpu':'CPU','intel-mobo':'Motherboard','amd-mobo':'Motherboard',gpu:'GPU',ram:'RAM',ssd:'SSD',hdd:'HDD',cooler:'Cooler',psu:'PSU',case:'Casing',monitor:'Monitor',keyboard:'Keyboard',mouse:'Mouse'});
 const componentName=value=>String(value??'').replace(/\bRGB(?:\s+RGB)+\b/gi,'RGB');
 const componentOrder=['CPU','GPU','Motherboard','RAM','SSD','HDD','Cooler','PSU','Casing','Monitor','Keyboard','Mouse'];
 const accessoryChoices={
  monitor:[['m1','e6cf88a1825c',0],['m2','cb923c09aa1b',0],['m3','ed91e2748cd0',0]],
  keyboard:[['k1','423c9e5f53df',0]],
  mouse:[['p1','8cdc8bf6bd74',0],['p2','f3bcfc640a21',0]]
 };
 // Each row lists the cooler choices reviewed for this exact chassis. The Elite
 // 500 top mount has limited motherboard clearance. The PA602 top mount accepts
 // a 27 mm Kraken radiator but excludes the 38 mm Arctic radiator.
 const coolingByCase={
  e181218c6fbc:['965e301c3f58','1e2046384577'],
  '4a73c933453d':['965e301c3f58','1e2046384577','069521532b9c'],
  '9e78d2da84da':['1e2046384577','069521532b9c','591a8fde8ff1'],
  '965ec680ad89':['965e301c3f58','1e2046384577','069521532b9c','591a8fde8ff1'],
  '06492202ca19':['965e301c3f58','1e2046384577','069521532b9c','591a8fde8ff1','09f1e8ddeb40','448d72be76b8','21d0c6b58a92'],
  '16e3f3a31894':['21d0c6b58a92']
 };
 const coolingUpgrades={
  '965e301c3f58':[['c1','1e2046384577'],['c2','069521532b9c']],
  '1e2046384577':[['c2','069521532b9c'],['c3','591a8fde8ff1']],
  '09f1e8ddeb40':[['c4','21d0c6b58a92'],['c5','448d72be76b8']]
 };
 const chassisUpgrades={
  e181218c6fbc:[['h1','965ec680ad89']],
  '4a73c933453d':[['h1','965ec680ad89'],['h2','06492202ca19']],
  '9e78d2da84da':[['h1','965ec680ad89'],['h2','06492202ca19']],
  '06492202ca19':[['h3','16e3f3a31894']]
 };
 // Supplier rows identify desktop UDIMM kits or single modules. A kit is sold once.
 const performanceMemory={
  c28b40d0cf37:{capacities:[16,32],families:[
   {key:'03a896d3b18b',height:34.1,tag:'Performance · Non-RGB',options:[['r3',0,2,16],['r4',1,2,32]]},
   {key:'00e805235c88',height:36,tag:'RGB',options:[['r5',0,2,16],['r6',1,2,32]]}]},
  f523aa8b8c3c:{capacities:[16,32,64],families:[
   {key:'2a6a058e7ed7',height:45,tag:'Recommended RGB kit',options:[['r7',0,1,32]]},
   {key:'dc863194c8b0',height:34.9,tag:'Performance · Non-RGB',options:[['r8',0,2,32],['r9',1,2,64]]},
   {key:'478f8fb3fb4d',height:42.23,tag:'RGB',options:[['r10',0,2,32],['r11',1,2,64]]}]}
 };
 const memoryFamily=new Map(Object.values(performanceMemory).flatMap(row=>row.families.map(family=>[family.key,family])));
 function memoryUpgrades(profile,ram){
  const plan=performanceMemory[ram[1]];
  if(!plan||!['gaming','creator','workstation'].includes(profile.use))return [];
  return plan.families.flatMap(family=>family.options.filter(option=>option[3]>=plan.capacities[ram[2]])
   .map(([code,index,qty])=>[code,['ram',family.key,index,qty]]));
 }
 const configurationGroups=['ram','ssd','connectivity','monitor','keyboard','mouse','cooler','case'];
 const firstGroupLabels={ram:'RAM upgrade',ssd:'SSD upgrade',connectivity:'Network connection',monitor:'Monitor',keyboard:'Keyboard',mouse:'Mouse',cooler:'CPU cooler',case:'PC case / chassis'};
 const componentId=([,key,index])=>'VNP-'+key+'--'+index;
 function isCurrent(p,date){return p?.price>0&&String(p.priceCheckedAt||'').slice(0,10)===date&&p.sourceStatus==='verified'&&p.availability!=='unavailable';}
 function choices(profile){
  const ram=profile.parts.find(([cat])=>cat==='ram'),ssd=profile.parts.find(([cat])=>cat==='ssd');
  const board=profile.parts.find(([cat])=>cat.endsWith('-mobo'));
  const cooler=profile.parts.find(([cat])=>cat==='cooler')[1];
  const chassis=profile.parts.find(([cat])=>cat==='case')[1];
  const replacements=(group,options)=>(options||[]).map(([code,key])=>[code,[group,key,0]]);
  const upgrade=(part,count,prefix)=>Array.from({length:count},(_,index)=>[prefix+index,[part[0],part[1],index,part[3]||1]]).slice(part[2]+1);
  return {
   ram:[...upgrade(ram,ram[1]==='f523aa8b8c3c'?3:2,'r'),...memoryUpgrades(profile,ram)],
   ssd:upgrade(ssd,ssd[1]==='3225f288844c'?3:4,'s'),
   connectivity:board[1]==='5ccc9a6c4a87'?[['w1',['amd-mobo','7c6361b129c6',0]]]:[],
   cooler:replacements('cooler',coolingUpgrades[cooler]),
   case:replacements('case',chassisUpgrades[chassis]),
   ...Object.fromEntries(Object.entries(accessoryChoices).map(([category,options])=>[category,options.map(([code,key,index])=>[code,[category,key,index]])]))
  };
 }
 function optionGroups(profile,byId,date,hardwareUpgrades,performanceRam){
  const upgrades=choices(profile);
  return configurationGroups.filter(id=>hardwareUpgrades||!['cooler','case'].includes(id)).map(id=>{
   const current=profile.entries.find(entry=>id==='connectivity'?entry.cat.endsWith('-mobo'):entry.cat===id);
   const defaultLabel=id==='connectivity'?(current.p.id==='VNP-5ccc9a6c4a87--0'?'Ethernet':'Ethernet + Wi-Fi'):(current?componentName(current.p.label)+(current.qty>1?' × '+current.qty:''):'None');
   const options=upgrades[id].flatMap(([code,part])=>{
    const memory=id==='ram'?memoryFamily.get(part[1]):null;
    if(memory&&!performanceRam)return [];
    const candidate=byId.get(componentId(part)),qty=part[3]||1;
    if(candidate?.cat!==part[0]||!isCurrent(candidate.p,date))return [];
    const name=componentName(candidate.p.label)+(qty>1?' × '+qty:'');
    return [{code,part,p:candidate.p,qty,recommendation:memory?.tag,name:id==='connectivity'?'Wi-Fi + Bluetooth · '+name:name,delta:candidate.p.price*qty-(current?current.p.price*current.qty:0)}];
   });
   return {id,label:firstGroupLabels[id],defaultLabel,defaultPhoto:current?.p.image||'',options};
  }).map(group=>{
   if(!['cooler','case'].includes(group.id))return group;
   const other=group.id==='cooler'?'case':'cooler';
   // Avoid listing an upgrade that cannot be selected with any currently priced alternative.
   const compatible=group.options.filter(option=>
    [[],...upgrades[other].filter(([,part])=>isCurrent(byId.get(componentId(part))?.p,date)).map(([code])=>[code])]
     .some(codes=>fitsSelection(profile,group.id==='cooler'?[option.code,...codes]:[...codes,option.code])));
   return {...group,options:compatible};
  });
 }
 function fitsSelection(profile,selection){
  return selection.length===0||Boolean(bundleProfile(bundleId(profile.id)+'~'+selection.join('.')));
 }
 function configure(profile,selection,compat){
  if(!profile?.ready||!Array.isArray(selection)||!selection.length)return profile;
  const preset=bundleProfile(bundleId(profile.id)+'~'+selection.join('.'));
  if(!preset)throw Error('Invalid add-on selection.');
  const available=new Map([...profile.entries,...(profile.optionGroups||[]).flatMap(group=>group.options.map(option=>({cat:option.part[0],p:option.p,qty:option.qty,lineIndex:0})))].map(entry=>[entry.p.id,entry]));
  const entries=bundleParts(preset).map(part=>available.get(part.productId));
  if(entries.some(entry=>!entry)||compat.inspect(entries).errors.length)throw Error('One or more add-ons are unavailable for this build.');
  return {...profile,entries,configurationId:preset.configurationId,total:entries.reduce((total,entry)=>total+entry.p.price*entry.qty,0)};
 }
 const reading=Object.freeze({
  office:'https://support.microsoft.com/en-us/office/system-requirements/office-suites-for-individuals-and-families',
  autocad:'https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/System-requirements-for-AutoCAD-2026-including-Specialized-Toolsets.html',
  teams:'https://learn.microsoft.com/en-us/microsoftteams/teams-client-system-requirements',
  canva:'https://www.canva.com/help/technical-requirements/',
  photoshop:'https://helpx.adobe.com/photoshop/desktop/get-started/technical-requirements-installation/adobe-photoshop-on-desktop-technical-requirements.html',
  lightroom:'https://helpx.adobe.com/lightroom-classic/desktop/introduction-to-lightroom-classic/system-requirements.html',
  blender:'https://www.blender.org/download/requirements/',
  premiere:'https://helpx.adobe.com/premiere/desktop/get-started/technical-requirements/adobe-premiere-pro-technical-requirements.html'
 });
 const games=Object.freeze({
  gta:{label:'GTA V Enhanced',url:'https://support.rockstargames.com/articles/lMQXeP2Z1mN3g9oZiBZFR/grand-theft-auto-v-pc-system-requirements'},
  cs2:{label:'Counter-Strike 2',url:'https://store.steampowered.com/app/730/CounterStrike_2/'},
  valorant:{label:'VALORANT',fit:'Windows 11 requires TPM 2.0 and Secure Boot',url:'https://support.riotgames.com/en-us/valorant/support-tools/minimum-recommended-pc-specs'},
  league:{label:'League of Legends',url:'https://support-leagueoflegends.riotgames.com/hc/en-us/articles/201752654-Minimum-and-Recommended-System-Requirements'},
  roblox:{label:'Roblox',url:'https://en.help.roblox.com/hc/en-us/articles/203312800-Computer-Hardware-Operating-System-Requirements'},
  minecraft:{label:'Minecraft for Windows',fit:'Bedrock Edition · ray tracing off',url:'https://www.minecraft.net/en-us/store/minecraft-java-bedrock-edition-pc'},
  minecraftJava:{label:'Minecraft: Java Edition',fit:'Java Edition',url:'https://www.minecraft.net/en-us/store/minecraft-java-bedrock-edition-pc'},
  dota:{label:'Dota 2',url:'https://store.steampowered.com/app/570/Dota_2/'},
  fortnite:{label:'Fortnite',url:'https://www.epicgames.com/help/c-34254770/c-38015632/a16548002'},
  rocket:{label:'Rocket League',url:'https://www.epicgames.com/help/c-TechnicalSupport_Performance/a10011593?lang=en-US'},
  apex:{label:'Apex Legends',url:'https://store.steampowered.com/app/1172470/Apex_Legends/'},
  forza:{label:'Forza Horizon 5',url:'https://store.steampowered.com/app/1551360/Forza_Horizon_5/'},
  cyberpunk:{label:'Cyberpunk 2077',fit:'Ray tracing off',url:'https://store.steampowered.com/app/1091500/Cyberpunk_2077/'}
 });
 // Average FPS from published tests in 1080p, 1440p and 4K order.
 // Missing cells stay empty. Source links and test settings travel with each result.
 const resolutions=['1080p','1440p','4K'];
 const gpuTest={name:"Tom's Hardware",url:'https://www.tomshardware.com/pc-components/gpus/amd-radeon-rx-9070-gre-review/4',rig:'Ryzen 7 9800X3D · 32 GB DDR5-6000'};
 const sources={
  valorant:{name:'Chimolog',url:'https://chimolog.co/bto-valorant-specs/',rig:'Ryzen 7 9800X3D · 32 GB DDR5-5600'},
  esports7800:{rig:'Ryzen 7 7800X3D · RTX 5080 · 32 GB DDR5'},
  league:{name:'Astromeda',url:'https://shop.mining-base.co.jp/collections/league-of-legends',rig:'Ryzen 7 9800X3D · 32 GB DDR5'},
  league9060:{name:'XFastest',url:'https://news.xfastest.com/review/review-05/152466/amd-radeon-rx-9060-xt-16gb/',rig:'Ryzen 7 9800X3D · 32 GB DDR5-6000'},
  league5060ti:{name:'XFastest',url:'https://news.xfastest.com/review/review-05/150248/nvidia-geforce-rtx-5060-ti-16gb/',rig:'Ryzen 7 9800X3D · 32 GB DDR5-6000'},
  rocket:{name:'TechSpot',url:'https://www.techspot.com/review/2991-amd-radeon-9070-xt-vs-nvidia-rtx-5070/',rig:'Ryzen 7 9800X3D · DDR5-6000'},
  minecraftJava:{name:'PC Gamer Barato',url:'https://www.pcgamerbarato.com.br/blog/guias-pecas/ryzen-5-5600gt-teste-12-jogos-2026',rig:'Ryzen 5 5600GT · Radeon Vega 7 · 16 GB dual-channel'},
  gta:{name:'EMARQUE reference',url:'https://emarque.co/pages/games/gta-v',rig:'Ryzen 7 9800X3D · DDR5-6000'},
  dota:{name:'Hardwareluxx',url:'https://www.hardwareluxx.de/index.php/artikel/hardware/grafikkarten/66296-mit-16-gb-16-pcie-lanes-und-gutem-preis-die-amd-radeon-rx-9060-xt-im-test.html?start=9',rig:'Ryzen 7 9800X3D · DDR5-6000'},
  dota5080:{name:'Notebookcheck',url:'https://www.notebookcheck.net/Asus-TUF-Gaming-GeForce-RTX-5080-OC-review-Performance-cooling-and-efficiency-of-the-Blackwell-desktop-GPU.954456.0.html',rig:'Ryzen 7 9800X3D'},
  dota5060:{name:'Notebookcheck',url:'https://www.notebookcheck.net/Asus-Prime-GeForce-RTX-5060-OC-review-Strong-price-performance-GPU-for-1080p-gaming.1039116.0.html',rig:'Ryzen 7 9800X3D'},
  forza5060:{name:'Wccftech',url:'https://wccftech.com/review/msi-geforce-rtx-5060-gaming-oc-8-gb-gpu-review-mainstream-gamers-deserve-better/8/',rig:'Core i9-13900K'},
  forza:{name:"Tom's Guide",url:'https://www.tomsguide.com/computing/gpus/amd-radeon-rx-9070-xt-review'},
  forzaTechSpot:{name:'TechSpot',url:'https://www.techspot.com/review/2997-amd-radeon-9060-xt-8gb/',rig:'Ryzen 7 9800X3D · DDR5-6000'},
  vega:{name:'GRYOnline',url:'https://www.gry-online.pl/newsroom/amd-ryzen-5-5500gt-opinie-procesor-ze-zintegrowana-grafika-amd-ra/z62c629',rig:'Ryzen 5 5500GT · Radeon Vega 7'},
  vega5600:{name:'PC Gamer Barato',url:'https://www.pcgamerbarato.com.br/blog/guias-pecas/ryzen-5-5600gt-teste-12-jogos-2026',rig:'Ryzen 5 5600GT · Radeon Vega 7 · dual-channel RAM'}
 };
 const gpuBenchmarks={
  valorant:[
   {source:{name:'Astromeda',url:'https://shop.mining-base.co.jp/collections/valorant',...sources.esports7800},
    cpuId:'VNP-5ba28b1118e4--0',preset:'Max settings',rows:{'RTX5080/16':[580]}},
   {source:sources.valorant,preset:'Max settings · 4× MSAA · The Range',rows:{
    'RTX3050/6':[370.2,236.3,114.3], 'RTX5060/8':[595.1,429.3,224.1], 'RTX5060TI/8':[624.7,490.4,255.2],
    'RTX5060TI/16':[624.4,484.1,252.4], 'RX9060XT/8':[578.7,414.8,200.7], 'RX9060XT/16':[608.1,410.8,201],
    'RTX5070/12':[564.7,571.8,351.2], 'RX9070XT/16':[581.4,573.9,394.6], 'RTX5070TI/16':[555.7,549.3,453.2], 'RTX5080/16':[613.3,607.8,537.7]
   }}
  ],
  league:[
   {source:{...sources.league,...sources.esports7800},
    cpuId:'VNP-5ba28b1118e4--0',preset:'Max settings',rows:{'RTX5080/16':[620]}},
   {source:sources.league,preset:'Max settings',rows:{
    'RTX5060/8':[645,530,320], 'RTX5070/12':[680,635,460], 'RX9070XT/16':[680,640,480],
    'RTX5070TI/16':[680,645,495], 'RTX5080/16':[680,650,520]
   }},
   {source:sources.league9060,preset:'Max settings',rows:{'RX9060XT/16':[null,477]}},
   {source:sources.league5060ti,preset:'Max settings',rows:{'RTX5060TI/16':[null,489]}}
  ],
  rocket:{source:sources.rocket,preset:'Very High',rows:{
   'RTX5070/12':[null,672,407], 'RX9070XT/16':[null,765,534], 'RTX5070TI/16':[null,857,528]
  }},
  gta:{source:sources.gta,preset:'Ultra High · RT off',rows:{
   'RTX5060/8':[151,121,80], 'RTX5060TI/16':[168,134,89], 'RX9060XT/16':[171,137,91],
   'RTX5070/12':[224,179,119], 'RX9070XT/16':[233,191,127], 'RTX5070TI/16':[248,199,132], 'RTX5080/16':[292,234,155]
  }},
  cs2:{source:gpuTest,preset:'High (custom)',rows:{
   'RTX5060/8':[339.5,226.6,118.9], 'RTX5060TI/16':[376.4,254.9,136.7], 'RX9060XT/16':[374.2,238.9,114.1],
   'RTX5070/12':[491.2,356.4,192.8], 'RX9070XT/16':[619.9,434.4,226.8], 'RTX5070TI/16':[570.9,429.1,246], 'RTX5080/16':[610.7,469.8,275.2]
  }},
  fortnite:{source:gpuTest,preset:'High · Lumen + Nanite',rows:{
   'RTX5060/8':[91.4,65.5,36.5], 'RTX5060TI/16':[103.5,75.8,43.7], 'RX9060XT/16':[107.5,72.3,37.6],
   'RTX5070/12':[120.7,94.1,57.8], 'RX9070XT/16':[157.8,120.4,68], 'RTX5070TI/16':[136,108.3,72], 'RTX5080/16':[141.8,115.7,78.2]
  }},
  apex:{source:gpuTest,preset:['Max settings','Max settings','Very High'],rows:{
   'RTX5060/8':[255.5,193.6,119.9], 'RTX5060TI/16':[291.9,236.1,151.9], 'RX9060XT/16':[259.9,202.3,121.6],
   'RTX5070/12':[299.7,285.3,196.4], 'RX9070XT/16':[299.7,299.5,225.1], 'RTX5070TI/16':[299.9,299.6,223], 'RTX5080/16':[299.7,299.6,242.3]
  }},
  cyberpunk:{source:gpuTest,preset:'Ultra · RT off',rows:{
   'RTX5060/8':[70.7,42.1,14.6], 'RTX5060TI/16':[86.5,51.1,22.5], 'RX9060XT/16':[79.2,47.2,20],
   'RTX5070/12':[119.3,69.3,31], 'RX9070GRE/12':[null,60], 'RX9070XT/16':[128.2,81.8,37.2], 'RTX5070TI/16':[126.2,80.9,35], 'RTX5080/16':[143.4,93.5,42.6]
  }},
  dota:[
   {source:sources.dota,preset:'Ultra',rows:{
    'RTX5060/8':[239.9,218.9], 'RTX5060TI/16':[256.2,243.2], 'RX9060XT/16':[229.1,192.6],
    'RTX5070/12':[266.4,258.5], 'RX9070XT/16':[258.7,252.1], 'RTX5070TI/16':[259,253.9]
   }},
   {source:sources.dota5080,preset:'Ultra',rows:{'RTX5080/16':[290.4,null,261.1]}},
   {source:sources.dota5060,preset:'Ultra',rows:{'RTX5060/8':[null,null,156.9]}}
  ],
  forza:[
   {source:sources.forza,preset:'Max settings',rows:{
    'RTX5070/12':[null,158,95], 'RX9070XT/16':[null,190.8,105.4], 'RTX5070TI/16':[null,196,113]
   }},
   {source:sources.forza5060,preset:'Max settings',rows:{'RTX5060/8':[188,131,82]}},
   {source:sources.forzaTechSpot,preset:'Extreme · Native',rows:{'RX9060XT/16':[null,131]}}
  ]
 };
 const integratedBenchmarks={
  'VNP-4512115b5dc0--0':{
   valorant:[192,'High · Native',sources.vega], cs2:[77,'Low · Native',sources.vega],
   dota:[99,'Medium · Native',sources.vega], forza:[46,'Medium–Low · Native',sources.vega]
  },
  'VNP-b662db36add5--0':{
   fortnite:[140,'Performance Mode',sources.vega5600],
   minecraftJava:[600,'Fast · Vulkan',sources.minecraftJava]
  }
 };
 function gameBenchmarks(game,gpuKey,cpuId,integratedTests){
  const tests=gpuBenchmarks[game];
  if(tests&&gpuKey){
   const matches=[tests].flat();
   const results=resolutions.flatMap((resolution,index)=>{
    const test=matches.find(test=>(!test.cpuId||test.cpuId===cpuId)&&test.rows[gpuKey]?.[index]>0);
    if(!test)return [];
    const preset=Array.isArray(test.preset)?test.preset[index]:test.preset;
    return [[resolution,{value:Math.round(test.rows[gpuKey][index]),preset,source:test.source}]];
   });
   if(results.length)return Object.fromEntries(results);
  }
  const result=integratedTests[game];
  if(!result)return {};
  const [value,preset,source]=result;
  return {'1080p':{value,preset,source}};
 }
 function guidance(profile){
  if(!profile?.ready)return {software:[],recommendedGames:[],resolutions:[]};
  const entries=profile.entries;
  const spec=(product,key)=>product?.specs?.find(value=>value.startsWith(key+': '))?.slice(key.length+2);
  const gigabytes=value=>Number(value?.match(/\b(\d+)\s*GB\b/i)?.[1])||0;
  const ram=entries.filter(entry=>entry.cat==='ram').reduce((sum,entry)=>{
   const capacity=spec(entry.p,'Capacity')||entry.p.label.match(/\b\d+\s*GB$/i)?.[0];
   return sum+gigabytes(capacity)*entry.qty;
  },0);
  const gpu=entries.find(entry=>entry.cat==='gpu')?.p;
  const vram=gigabytes(spec(gpu,'Graphics memory'));
  const app=(key,label,fit)=>({label,fit,url:reading[key]});
  const software=[
   app('office','Microsoft Office 2024','Word, Excel, PowerPoint'),
   app('autocad','AutoCAD 2026',ram>=32&&vram>=8?'2D drafting and 3D modelling':'Basic 2D drafting'),
   app('teams','Microsoft Teams','Meetings and collaboration'),
   app('canva','Canva','Browser-based design')
  ];
  if(ram>=16&&vram>=8)software.push(
   app('photoshop','Adobe Photoshop','Photo editing and compositing'),
   app('lightroom','Lightroom Classic','RAW editing and photo libraries'),
   app('blender','Blender','3D modelling and rendering'),
   app('premiere','Adobe Premiere',ram>=32?'HD and 4K video editing':'HD editing · proxies for heavier footage')
  );
  const ramModules=entries.filter(entry=>entry.cat==='ram').reduce((sum,entry)=>{
   return sum+entry.qty*(spec(entry.p,'Module configuration')==='two-module kit'?2:1);
  },0);
  return {software,...benchmarkGuidance(entries,ram,ramModules)};
 }
 function benchmarkGuidance(entries,ram,ramModules,includeReferences=false){
  const gpu=entries.find(entry=>entry.cat==='gpu')?.p;
  const gpuChip=gpu?.specs?.find(value=>/^Graphics processor: /i.test(value))?.split(': ')[1]?.replace(/\s/g,'').toUpperCase();
  const vram=Number(gpu?.specs?.find(value=>/^Graphics memory: /i.test(value))?.match(/\b(\d+)\s*GB\b/i)?.[1])||0;
  const processor=entries.find(entry=>entry.cat.endsWith('-cpu'))?.p;
  const integrated=processor&&model.integratedGraphics(processor.label,processor.specs);
  const canGame=ram>=16;
  const integratedTests=!gpu&&canGame&&ramModules>=2?integratedBenchmarks[processor?.id]||{}:{};
  const esports=['valorant','league','roblox','minecraft'];
  let gameKeys=[];
  if(canGame&&vram>=8){
   gameKeys=['gta','cs2','fortnite','apex','forza','cyberpunk','rocket','dota',...esports];
  }else if(!gpu&&canGame&&integrated){
   gameKeys=/Vega 7/i.test(integrated)?['valorant','cs2','dota','league','roblox','minecraft']:esports;
   for(const key of Object.keys(integratedTests))if(!gameKeys.includes(key))gameKeys.push(key);
  }
  if(includeReferences)gameKeys=[...new Set([...gameKeys,...Object.keys(games)])];
  const gpuKey=gpuChip+'/'+vram;
  const recommendedGames=gameKeys.map(key=>({...games[key],benchmarks:canGame?gameBenchmarks(key,gpuKey,processor?.id,integratedTests):{}}));
  const availableResolutions=resolutions.filter(resolution=>recommendedGames.some(game=>game.benchmarks[resolution]));
  return {recommendedGames,resolutions:availableResolutions};
 }
 function displayTitle(profile,components){
  const cpu=components.find(p=>p.cat.endsWith('-cpu'))?.name;
  const gpu=components.find(p=>p.cat==='gpu')?.name;
  const hardware=[cpu,gpu].filter(Boolean).join(' / ');
  return model.intelModelCase(['AZOBSS Custom PC',hardware,profile?.cartLabel||profile?.title].filter(Boolean).join(' · '));
 }
 function componentSpecs(components,expectsDedicatedGpu=false){
  const specs=components.map(p=>({label:componentLabels[p.cat]||p.cat,value:model.intelModelCase(componentName(p.name))+(p.qty>1?' × '+p.qty:'')}));
  const cpu=components.find(p=>p.cat.endsWith('-cpu'));
  const igpu=!expectsDedicatedGpu&&!components.some(p=>p.cat==='gpu')&&cpu&&model.integratedGraphics(cpu.name,cpu.specs);
  if(igpu)specs.push({label:'GPU',value:igpu});
  return specs.sort((a,b)=>componentOrder.indexOf(a.label)-componentOrder.indexOf(b.label));
 }
 function presentation(profile){
  const entries=Array.isArray(profile?.entries)?profile.entries:[];
  const pending=Array.isArray(profile?.pendingEntries)?profile.pendingEntries:[];
  const displayed=[...entries,...pending];
  const casing=displayed.find(e=>e.cat==='case');
  const photo=casing&&Object.hasOwn(casePhotos,casing.p.id)?casePhotos[casing.p.id]:null;
  const dedicated=profile?.parts?.some(([cat])=>cat==='gpu')||false;
  const fullSpecs=componentSpecs(displayed.map(e=>({cat:e.cat,name:e.p.label,qty:e.qty,specs:e.p.specs})),dedicated);
  // A known model remains useful for comparison, but missing or historical prices
  // must be clearly shown as pending. Never infer a dedicated GPU from an iGPU.
  if(!profile?.ready){
   for(const part of profile?.parts||[]){
    const label=componentLabels[part[0]]||part[0];
    if(!profile.missing?.includes(componentId(part)))continue;
    const spec=fullSpecs.find(s=>s.label===label);
    if(spec)spec.value+=' · Price pending';
    else fullSpecs.push({label,value:'Pending confirmation'});
   }
  }
  if(!fullSpecs.some(spec=>spec.label==='GPU'))fullSpecs.push({label:'GPU',value:profile?.ready?'GPU model pending confirmation':'Pending confirmation'});
  fullSpecs.sort((a,b)=>componentOrder.indexOf(a.label)-componentOrder.indexOf(b.label));
  const value=label=>fullSpecs.find(spec=>spec.label===label)?.value||'Pending confirmation';
  return {
   use:useLabels[profile?.use]||'Custom PC',
   level:levelLabels[profile?.level]||'Pending confirmation',
   caseName:photo?.name||casing?.p.label||'Case model pending confirmation',
   photo:photo?{...photo}:null,
   fullSpecs,
   title:displayTitle(profile,displayed.map(e=>({cat:e.cat,name:e.p.label}))),
   details:fullSpecs.filter(spec=>!['CPU','GPU','RAM','SSD','HDD'].includes(spec.label)),
   specs:[
    {label:'CPU',value:value('CPU')},
    {label:'GPU',value:value('GPU')},
    {label:'RAM',value:value('RAM')},
    {label:'Storage',value:fullSpecs.filter(spec=>['SSD','HDD'].includes(spec.label)).map(spec=>spec.value).join(' + ')||'Pending confirmation'}
   ]
  };
 }
 function resolve(catalog,latestDate,compat,{hardwareUpgrades=true,performanceRam=false,expandedProfiles=true,expandedCpuProfiles=true}={}){
  const by=new Map((catalog.categories||[]).flatMap(c=>(c.options||[]).map(p=>[p.id,{cat:c.id,p}])));
  const selectedProfiles=!expandedProfiles?originalProfiles:expandedCpuProfiles?profiles:baseProfiles;
  return selectedProfiles.map(profile=>{
   const missing=[],entries=[],pendingEntries=[];for(const [cat,key,index,qty=1] of profile.parts){const id='VNP-'+key+'--'+index,row=by.get(id);
    if(!row||row.cat!==cat||!isCurrent(row.p,latestDate)){
     missing.push(id);
     if(row?.cat===cat&&row.p.availability!=='unavailable')pendingEntries.push({...row,qty,lineIndex:0});
     continue;
    }
    entries.push({...row,qty,lineIndex:0});
   }
   const check=compat.inspect(entries),ready=missing.length===0&&check.errors.length===0, total=ready?entries.reduce((sum,row)=>sum+row.p.price*row.qty,0):null;
   const resolved={...profile,entries,pendingEntries,missing,check,ready,total};
   return {...resolved,optionGroups:ready?optionGroups(resolved,by,latestDate,hardwareUpgrades,performanceRam):[]};
  }).sort((a,b)=>(a.total??Infinity)-(b.total??Infinity));
 }
 function profileVisible(profile,policy){
  if(profile.currentOnly&&!profile.ready)return false;
  if(!policy?.ok||!Array.isArray(policy.hiddenProductIds)||!Array.isArray(policy.hiddenStoreIds))return false;
  const hiddenIds=new Set(policy.hiddenProductIds.map(value=>String(value).toLowerCase()));
  const hiddenStores=new Set(policy.hiddenStoreIds.map(value=>String(value).toLowerCase()));
  if(hiddenStores.has('viewnet')||hiddenStores.has('viewnet-pricelist')||hiddenIds.has(bundleId(profile.id).toLowerCase()))return false;
  return !profile.parts.some(part=>hiddenIds.has(componentId(part).toLowerCase())||hiddenIds.has(('VNP-'+part[1]).toLowerCase()));
 }
 function storefrontRows(snapshot,live,policy,builder,compat){
  const date=snapshot?.latestSourceDate||snapshot?.date;
  if(!date||!policy?.ok)return [];
  const withdrawn=new Set(snapshot.withdrawnIds||[]);
  const rows=live.filter(p=>/^VNP-/.test(String(p.id))&&(!withdrawn.has(p.id)||String(p.sourceLatestDate||'')>date));
  const latestDate=rows.reduce((latest,p)=>String(p.sourceLatestDate||'')>latest?String(p.sourceLatestDate):latest,date);
  const categories=[...new Set([...profiles.flatMap(profile=>profile.parts.map(([id])=>id)),...Object.keys(accessoryChoices)])].map(id=>({id}));
  const catalog=builder.catalog(builder.mergeProducts(snapshot.products,rows,policy).map(p=>({...p,...(snapshot.media?.[p.id]||{})})),categories);
  return resolve(catalog,latestDate,compat,{hardwareUpgrades:snapshot.hardwareUpgrades===true,performanceRam:snapshot.performanceRam===true,expandedProfiles:snapshot.expandedProfiles!==false,expandedCpuProfiles:snapshot.expandedCpuProfiles!==false}).filter(profile=>profile.ready&&profileVisible(profile,policy)).map(profile=>{
   const view=presentation(profile),photo=view.photo;
   return {
    id:bundleId(profile.id),type:'custom-pc',catalogGroup:'custom',category:'Custom PC',brand:'AZOBSS',storeId:'azobss',storeName:'AZOBSS',
    name:view.title,displayName:profile.title,description:profile.desc||'',price:profile.total,priceCheckedAt:latestDate,
    specs:view.fullSpecs.map(spec=>spec.label+': '+spec.value),
    image:photo?.preview||photo?.image||'/assets/images/pc-product-unavailable.svg',photoUnavailable:!photo,
    imageAlt:view.caseName,customProfile:profile
   };
  });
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
 function bundleProfile(id){
  if(typeof id!=='string')return null;
  const [base,encoded,...surplus]=id.split('~'),profile=profiles.find(p=>bundleId(p.id)===base);
  if(!profile||surplus.length)return null;
  if(encoded===undefined)return profile;
  const selected=encoded.split('.'),replacements=new Map(),extras=[],sequence=[];
  if(selected.length>configurationGroups.length||new Set(selected).size!==selected.length)return null;
  const options=choices(profile);
  for(const group of configurationGroups){
   const found=options[group].filter(([code])=>selected.includes(code));
   if(found.length>1)return null;
   if(!found.length)continue;
   const [code,part]=found[0];
   sequence.push(code);
   if(Object.hasOwn(accessoryChoices,group))extras.push(part);
   else replacements.set(part[0],part);
  }
  if(sequence.join('.')!==encoded)return null;
  const parts=[...profile.parts.map(part=>replacements.get(part[0])||part),...extras];
  const cooler=parts.find(([group])=>group==='cooler')[1];
  const chassis=parts.find(([group])=>group==='case')[1];
  if((replacements.has('cooler')||replacements.has('case'))&&!coolingByCase[chassis]?.includes(cooler))return null;
  const memory=memoryFamily.get(replacements.get('ram')?.[1]);
  if(memory){
   // The Spectrum V3 has 35 mm clearance. Keep tall modules out of the PA602
   // top-radiator configuration; the other reviewed AIO pairs allow off-DIMM mounting.
   const clearance=cooler==='965e301c3f58'||chassis==='16e3f3a31894'?35:45;
   if(memory.height>clearance)return null;
  }
  return {...profile,configurationId:id,parts};
 }
 function bundleParts(profile){return profile.parts.map(([cat,key,index,qty=1])=>({cat,productId:'VNP-'+key+'--'+index,qty}));}
 function isBundleId(id){return typeof id==='string'&&id.startsWith(bundlePrefix);}
 const processorSpec=/^(?:CPU|Processor|Pemproses)\s*:\s*(.+)$/i;
 const graphicsSpec=/^(?:GPU|Graphics Card|Kad Grafik)\s*:\s*(.+)$/i;
 function cartTitle(item){
  const profile=bundleProfile(item?.productId||item?.id);
  if(!profile)return null;
  const parts=bundleParts(profile).filter(p=>p.cat.endsWith('-cpu')||p.cat==='gpu');
  const bom=Array.isArray(item.bundleComponents)?item.bundleComponents:[];
  const specs=Array.isArray(item.specs)?item.specs:[];
  const components=parts.map(({cat,productId})=>{
   const spec=cat==='gpu'?graphicsSpec:processorSpec;
   const name=bom.find(part=>part?.productId===productId)?.name||
    specs.map(text=>typeof text==='string'?text.trim().match(spec)?.[1]:'').find(Boolean);
   return {cat,name};
  });
  return components.every(part=>part.name)?displayTitle(profile,components):null;
 }
 function cartSpecs(item){
  const specs=Array.isArray(item?.specs)?item.specs.filter(value=>typeof value==='string'&&value.trim()).map(componentName):[];
  const profile=bundleProfile(item?.productId||item?.id);
  if(profile&&!profile.parts.some(([cat])=>cat==='gpu')){
   const cpu=specs.map(value=>value.trim().match(processorSpec)?.[1]).find(Boolean);
   const igpu=model.integratedGraphics(cpu);
   const index=specs.findIndex(value=>graphicsSpec.test(value.trim()));
   if(igpu&&index<0)specs.push('GPU: '+igpu);
   else if(igpu&&/^(?:grafik terbina dalam|integrated graphics|model GPU belum disahkan)$/i.test(specs[index]?.trim().match(graphicsSpec)?.[1]||''))specs[index]='GPU: '+igpu;
  }
  const rank=value=>processorSpec.test(value.trim())?0:graphicsSpec.test(value.trim())?1:2;
  return specs.sort((a,b)=>rank(a)-rank(b));
 }
 function validateSelection(selection){
  if(!Array.isArray(selection)||selection.length!==1)throw Error('Invalid Custom PC selection.');
  const pair=selection[0];
  if(!Array.isArray(pair)||pair.length!==2||!bundleProfile(pair[0])||!Number.isInteger(pair[1])||pair[1]<1||pair[1]>20)throw Error('Invalid Custom PC selection.');
  return [pair];
 }
 function maxBundleQty(profile){return Math.min(20,...bundleParts(profile).map(p=>Math.floor(20/p.qty)));}
 function prepareCart(profile,cart,quantity=1,{buyNow=false}={}){
  const preset=profile&&bundleProfile(profile.configurationId||bundleId(profile.id));
  if(!preset||!profile.ready||!Array.isArray(profile.entries)||!Array.isArray(cart))throw Error('Review the PC configuration before continuing.');
  const parts=bundleParts(preset);
  const entries=parts.map(part=>{
   const e=profile.entries.find(row=>row.p.id===part.productId&&row.cat===part.cat&&row.qty===part.qty);
   if(!e||!Number.isFinite(e.p.price)||e.p.price<=0)throw Error('A component price is pending confirmation.');
   return e;
  });
  if(entries.length!==profile.entries.length)throw Error('The configuration does not match.');
  if(!Number.isInteger(quantity)||quantity<1)throw Error('Enter a valid quantity.');
  const id=preset.configurationId||bundleId(preset.id);
  const old=cart.find(p=>String(p.productId||p.id)===id);
  const previousQuantity=Number(old?.qty??0);
  const qty=buyNow&&old?previousQuantity:previousQuantity+quantity;
  if(buyNow&&old&&quantity>qty)throw Error('Choose a quantity already in your cart, or add more units first.');
  if(!Number.isInteger(qty)||qty<1||qty>maxBundleQty(preset))throw Error('This quantity exceeds the limit for this build.');
  if(!old&&cart.length>=24)throw Error('Your cart can contain up to 24 items.');
  const unitPrice=entries.reduce((sum,e)=>sum+Math.round(e.p.price*100)*e.qty,0)/100;
  const photo=presentation(profile).photo;
  const bundleComponents=entries.map(e=>({productId:e.p.id,name:componentName(e.p.label),qty:e.qty,unitPrice:e.p.price,category:e.cat}));
  const specParts=bundleComponents.map(e=>({...e,cat:e.category}));
  const row={...old,productId:id,name:displayTitle(preset,specParts),category:'Custom PC',qty,unitPrice,image:photo?.preview||photo?.image||'',specs:componentSpecs(specParts).map(e=>e.label+': '+e.value),itemType:'pc-build',bundleType:'custom-pc',maxQty:maxBundleQty(preset),bundleComponents,priceMode:'azobss-selling',priceStatus:'snapshot',priceCheckedAt:entries[0].p.priceCheckedAt,requiresConfirmation:true};
  return {items:old?cart.map(p=>String(p.productId||p.id)===id?row:p):[...cart,row],selection:[[id,quantity]]};
 }
 function selectCheckoutItems(cart,selection){
  const [[id,qty]]=validateSelection(selection);
  const row=cart.find(p=>String(p.productId||p.id)===id);
  if(!row||row.bundleType!=='custom-pc'||!Number.isInteger(Number(row.qty))||Number(row.qty)<qty||qty>maxBundleQty(bundleProfile(id)))throw Error('Review the Custom PC configuration in your cart.');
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
   components.push({productId:part.productId,cat:part.cat,name:componentName(item.name),category:item.category,specs:item.specs,qty:part.qty,unitPrice:item.unitPrice,unitCost:item.unitCost,priceCheckedAt:item.priceCheckedAt});
  }
  const costsKnown=components.every(c=>Number.isFinite(c.unitCost)&&c.unitCost>0);
  const sum=field=>components.reduce((n,c)=>n+Math.round(c[field]*100)*c.qty,0)/100;
  return {productId:id,name:displayTitle(profile,components),category:'Custom PC',itemType:'pc-build',bundleType:'custom-pc',qty,unitPrice:sum('unitPrice'),unitCost:costsKnown?sum('unitCost'):0,unitCostVerified:costsKnown,bundleComponents:components.map(c=>({productId:c.productId,name:c.name,category:c.category,qty:c.qty,unitPrice:c.unitPrice,priceCheckedAt:c.priceCheckedAt||''})),shippingExtras:components.filter(c=>Object.hasOwn(accessoryChoices,c.cat)).map(c=>({productId:c.productId,name:c.name,category:c.category,specs:c.specs,qty:c.qty})),specs:componentSpecs(components).map(e=>e.label+': '+e.value),priceMode:'azobss-selling',priceStatus:'snapshot',priceCheckedAt:components[0].priceCheckedAt||'',referencePriceOnly:true,requiresConfirmation:true,sourceName:'Viewnet pricelist'};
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
 return {profiles,resolve,profileVisible,storefrontRows,profit,prepareCart,cartTitle,cartSpecs,validateSelection,selectCheckoutItems,presentation,guidance,benchmarkGuidance,configure,fitsSelection,bundleId,bundleProfile,bundleParts,isBundleId,maxBundleQty,resolveBundle,withinComponentLimits};
});
