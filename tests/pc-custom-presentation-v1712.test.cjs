'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const custom=require('../assets/js/azobss-custom-pc-v1707'),builder=require('../assets/js/azobss-pc-builder-v1546'),compat=require('../assets/js/azobss-pc-compatibility');
const {pub}=require('./fixtures/custom-pc-catalog.cjs');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'PC-Build/Build-Sendiri/index.html'),'utf8');
const templates=JSON.parse(html.match(/const BUILDER_TEMPLATES=(\[.*?\]);/)[1]);
const profiles=custom.resolve(builder.catalog(pub.products,templates),pub.latestSourceDate,compat);
test('existing cart rows fill the integrated GPU for Ryzen 7 9700X and Core Ultra 7 265',()=>{
 const custom=require('../assets/js/azobss-custom-pc-v1824');
 for(const [id,cpu,gpu] of [
  ['office-ryzen7-9700x','AMD RYZEN 7 9700X','AMD Radeon Graphics'],
  ['office-ultra7-265','Intel ULTRA 7 265','Intel Graphics']
 ]){
  const row={productId:custom.bundleId(id),specs:['CPU: '+cpu,'RAM: 32GB']};
  assert.deepEqual(custom.cartSpecs(row),['CPU: '+cpu,'GPU: '+gpu,'RAM: 32GB']);
 }
 const model=require('../assets/js/azobss-pc-model-v1537');
 assert.equal(model.integratedGraphics('Intel ULTRA 7 265F'),'');
 assert.equal(model.integratedGraphics('Intel ULTRA 7 265KF'),'');
});
test('all office builds identify the integrated GPU in cards, saved cart rows and new bundles',()=>{
 const names={'office-basic':'AMD Radeon Vega 7','office-multitask':'AMD Radeon Vega 7','office-intel-core':'Intel UHD Graphics 730','office-plus':'Intel UHD Graphics 730'};
 for(const [id,name] of Object.entries(names)){
  const profile=profiles.find(item=>item.id===id);
  assert.equal(custom.presentation(profile).fullSpecs[1].value,name);
  const [row]=custom.prepareCart(profile,[]).items;
  assert.equal(row.specs[1],'GPU: '+name);
  assert.equal(custom.cartSpecs({...row,specs:row.specs.filter(s=>!s.startsWith('GPU:'))})[1],'GPU: '+name);
  assert.equal(row.bundleComponents.some(part=>part.category==='gpu'),false);
 }
 const model=require('../assets/js/azobss-pc-model-v1537');
 assert.equal(model.integratedGraphics('Intel Core i5-12400F'),'');
 assert.equal(model.integratedGraphics('Intel Core i3-14100F'),'');
 assert.deepEqual(model.productGraphicsSpecs({name:'Ryzen 5 5500GT',category:'AMD CPUs',specs:['Integrated graphics: Radeon™ Graphics']}),['Graphics: AMD Radeon Vega 7']);
 assert.deepEqual(model.productGraphicsSpecs({name:'Ryzen 5 5500GT / 5500',optionLabel:'5500',category:'AMD CPUs',specs:['Integrated graphics: Discrete Graphics Card Required']}),['Integrated graphics: Discrete Graphics Card Required']);
});
test('D35G RGB names agree across add-ons, gallery, specs, existing carts and server checkout',()=>{
 const {runInNewContext}=require('node:vm');
 const window={AZOBSSCustomPC1707:custom};
 const details=fs.readFileSync(path.join(root,'assets/js/azobss-custom-pc-details-v1825.js'),'utf8');
 runInNewContext(details,{window});
 const catalog=builder.catalog(pub.products,templates);
 const preset=custom.resolve(catalog,pub.latestSourceDate,compat,{performanceRam:true}).find(row=>row.id==='gaming-entry');
 assert.ok(preset.ready);
 const byId=new Map(pub.products.map(p=>[p.id,p]));
 for(const [code,index] of [['r5',0],['r6',1]]){
  const productId='VNP-00e805235c88--'+index,source=byId.get(productId);
  assert.match(source.name,/\bRGB RGB\b/);
  const option=preset.optionGroups.find(g=>g.id==='ram').options.find(option=>option.code===code);
  const shown=source.name.replace('RGB RGB','RGB')+' × 2';
  assert.equal(option.name,shown);
  const configured=custom.configure(preset,[code,'c1'],compat);
  const cart=custom.prepareCart(configured,[]).items[0];
  const legacy={...cart,specs:cart.specs.map(s=>s.startsWith('RAM: ')?s.replace('RGB','RGB RGB'):s)};
  const checkout=custom.resolveBundle({productId:cart.productId,qty:1},part=>{
   const p=byId.get(part.productId);
   return p&&{name:p.name,category:p.category,specs:p.specs,unitPrice:p.price};
  });
  const preview=window.AZOBSSCustomPCDetails.previewMarkup(configured,false);
  assert.ok(preview.includes('alt="'+shown+'"'));
  assert.doesNotMatch(preview,/RGB RGB/);
  assert.equal(custom.presentation(configured).fullSpecs.find(s=>s.label==='RAM').value,shown);
  assert.ok(cart.specs.includes('RAM: '+shown));
  assert.ok(custom.cartSpecs(legacy).includes('RAM: '+shown));
  for(const item of [cart,checkout]){
   const component=item.bundleComponents.find(p=>p.productId===productId);
   assert.equal(component.name,source.name.replace('RGB RGB','RGB'));
   assert.equal(component.qty,2);
   assert.equal(component.unitPrice,source.price);
   assert.equal(item.unitPrice,configured.total);
  }
  assert.ok(checkout.specs.includes('RAM: '+shown));
  assert.match(legacy.specs.find(s=>s.startsWith('RAM: ')),/RGB RGB/);
 }
});
test('all presets expose casing photos with correct catalogue IDs and explicit photo kind',()=>{
 assert.equal(profiles.length,42);
 const products=new Map(pub.products.map(p=>[p.id,p]));
 for(const p of profiles){
  if(!p.ready){
   assert.ok(p.missing.length||p.check.errors.length,p.title);
   assert.throws(()=>custom.prepareCart(p,[]),/Review the PC configuration/);
   assert.deepEqual(custom.guidance(p),{software:[],recommendedGames:[],resolutions:[]});
   continue;
  }
  const casing=p.entries.find(e=>e.cat==='case'),v=custom.presentation(p),source=products.get(casing.p.id);
  assert.ok(v.photo,p.title);assert.equal(v.photo.image,source.image);
  assert.equal(v.photo.kind,source.imageKind);
  assert.ok(fs.existsSync(path.join(root,v.photo.image.slice(1))));
  assert.ok(fs.existsSync(path.join(root,v.photo.preview.slice(1))));
  assert.ok(v.use&&v.level);
  assert.equal(v.specs.length,4);
  assert.ok(v.specs.find(x=>x.label==='CPU').value.includes(p.entries.find(x=>/cpu$/.test(x.cat)).p.label));
  assert.equal(v.specs.find(x=>x.label==='RAM').value,p.entries.filter(x=>x.cat==='ram').map(x=>x.p.label+(x.qty>1?' × '+x.qty:'')).join(' + '));
 }
});
test('guidance only publishes FPS for matching graphics hardware and tested resolutions',()=>{
 const byId=new Map(profiles.map(profile=>[profile.id,profile]));
 const findGame=(guide,name)=>guide.recommendedGames.find(game=>game.label===name);
 const office=custom.guidance(byId.get('office-intel-core'));
 assert.deepEqual(office.software.map(app=>app.label),['Microsoft Office 2024','AutoCAD 2026','Microsoft Teams','Canva']);
 assert.deepEqual(office.resolutions,[]);
 assert.ok(!office.software.some(app=>app.label==='Adobe Premiere'));
 assert.ok(!findGame(office,'Cyberpunk 2077'));
 const budget=custom.guidance(byId.get('gaming-budget'));
 assert.deepEqual(budget.resolutions,['1080p']);
 assert.equal(findGame(budget,'Dota 2').benchmarks['1080p'].value,99);
 assert.equal(findGame(budget,'Forza Horizon 5').benchmarks['1080p'].value,46);
 assert.ok(!Object.hasOwn(findGame(budget,'Counter-Strike 2').benchmarks,'1440p'));
 const budgetOneStick={...byId.get('gaming-budget'),entries:byId.get('gaming-budget').entries.map(entry=>entry.cat==='ram'?
  {...entry,qty:1,p:{...entry.p,specs:entry.p.specs.map(spec=>spec.replace('Capacity: 8GB','Capacity: 16GB'))}}:entry)};
 assert.deepEqual(custom.guidance(budgetOneStick).resolutions,[]);
 const creatorProfile=byId.get('creator-studio-9700x');
 const creator=custom.guidance(creatorProfile.ready?creatorProfile:byId.get('gaming-intel-plus'));
 assert.ok(creator.software.some(app=>app.label==='Adobe Premiere'&&app.fit.includes('4K')));
 assert.ok(findGame(creator,'Fortnite').benchmarks['4K'].value>0);
 const gaming=byId.get('gaming-radeon-mid'), guide=custom.guidance(gaming);
 assert.deepEqual(guide.resolutions,['1080p','1440p','4K']);
 assert.deepEqual(Object.values(findGame(guide,'Fortnite').benchmarks).map(result=>result.value),[158,120,68]);
 assert.equal(findGame(guide,'Apex Legends').benchmarks['4K'].preset,'Very High');
 assert.equal(findGame(guide,'Cyberpunk 2077').benchmarks['4K'].source.name,"Tom's Hardware");
 assert.ok(!Object.hasOwn(findGame(guide,'Dota 2').benchmarks,'4K'));
 assert.deepEqual(findGame(guide,'Roblox').benchmarks,{});
 const radeonEntry=custom.guidance(byId.get('gaming-radeon-entry'));
 assert.equal(findGame(radeonEntry,'Forza Horizon 5').benchmarks['1440p'].value,131);
 assert.equal(findGame(radeonEntry,'Forza Horizon 5').benchmarks['1440p'].source.name,'TechSpot');
 assert.equal(findGame(radeonEntry,'Forza Horizon 5').benchmarks['4K'],undefined);
 const wrongVram={...gaming,entries:gaming.entries.map(entry=>entry.cat==='gpu'?
  {...entry,p:{...entry.p,specs:entry.p.specs.map(spec=>spec.replace('memory: 16GB','memory: 8GB'))}}:entry)};
 assert.deepEqual(custom.guidance(wrongVram).resolutions,[]);
 const workstation=custom.guidance(byId.get('workstation-pro'));
 assert.deepEqual(workstation.resolutions,[]);
 assert.ok(findGame(workstation,'Cyberpunk 2077'));
});
test('new results use the verified GPU variant, resolution and Minecraft edition',()=>{
 const getGame=(id,label)=>custom.guidance(profiles.find(profile=>profile.id===id))
  .recommendedGames.find(game=>game.label===label);
 const studio=profiles.find(p=>p.id==='creator-studio-9700x');
 const matchingGpu=studio.ready?studio.id:'gaming-intel-plus';
 const valorant=getGame(matchingGpu,'VALORANT').benchmarks;
 assert.deepEqual(Object.values(valorant).map(row=>row.value),[624,484,252]);
 assert.match(valorant['1440p'].source.rig,/9800X3D/);
 assert.match(valorant['1440p'].preset,/4× MSAA/);
 assert.equal(getGame('gaming-high','VALORANT').benchmarks['1080p'].value,580);
 assert.equal(getGame('gaming-high','League of Legends').benchmarks['1080p'].value,620);
 assert.equal(getGame('creator-pro','VALORANT').benchmarks['1080p'].value,613);
 const league=getGame(matchingGpu,'League of Legends').benchmarks;
 assert.deepEqual(Object.keys(league),['1440p']);
 assert.equal(league['1440p'].value,489);
 assert.equal(getGame('gaming-radeon-entry','League of Legends').benchmarks['1440p'].value,477);
 const rocket=getGame('gaming-x3d','Rocket League').benchmarks;
 assert.deepEqual(Object.values(rocket).map(row=>row.value),[857,528]);
 assert.deepEqual(Object.keys(rocket),['1440p','4K']);
 assert.equal(rocket['4K'].preset,'Very High');
 const java=getGame('office-multitask','Minecraft: Java Edition').benchmarks;
 assert.deepEqual(Object.keys(java),['1080p']);
 assert.equal(java['1080p'].value,600);
 assert.equal(java['1080p'].preset,'Fast · Vulkan');
 assert.match(java['1080p'].source.rig,/16 GB dual-channel/);
 assert.deepEqual(getGame('office-multitask','Minecraft for Windows').benchmarks,{});
 assert.equal(getGame('office-intel-core','Minecraft: Java Edition'),undefined);
 assert.deepEqual(getGame('workstation-pro','VALORANT').benchmarks,{});
});
test('unknown or missing casing does not substitute a generic or arbitrary image',()=>{
 const p=profiles[0];assert.equal(custom.presentation({...p,entries:p.entries.filter(e=>e.cat!=='case')}).photo,null);
 assert.equal(custom.presentation({...p,entries:[{cat:'case',p:{id:'fake',label:'Unknown',image:'https://example.com/fake.jpg'},qty:1}]}).photo,null);
});
test('case image does not alter cart prices or expose private costs',()=>{
 for(const p of profiles){
  if(!p.ready){assert.throws(()=>custom.prepareCart(p,[]),/Review the PC configuration/);continue;}
  const before=JSON.stringify(custom.prepareCart(p,[]));const v=custom.presentation(p);
  assert.equal(JSON.stringify(custom.prepareCart(p,[])),before);
  assert.ok(!JSON.stringify(v).includes('sourcePrice'));
 }
});
test('cards show only component specs while details provide software, gaming guidance and purchase actions',()=>{
 const details=fs.readFileSync(path.join(root,'assets/js/azobss-custom-pc-details-v1718.js'),'utf8');
 assert.doesNotMatch(html,/Gambar rujukan siri casing|<figcaption>|customGuidanceMarkup/);
 assert.match(html,/data-custom-details/);
 assert.match(html,/details.watchPhotos\(grid\)/);assert.match(details,/loading="\$\{loading\}" decoding="async"/);assert.match(details,/addEventListener\('error',fallback/);
 assert.match(html,/presentation\(x\).fullSpecs/);assert.match(html,/customProfitMarkup\(x\)/);
 assert.match(html,/data-custom-cart.*Add to Cart.*data-custom-buy.*Buy Now.*data-custom-profile.*Customize PC/);
 assert.match(details,/showModal\(\)/);assert.match(details,/Software and gaming performance/);
 assert.doesNotMatch(details,/emarque/i);
 for(const profile of profiles){
  const labels=custom.presentation(profile).fullSpecs.map(s=>s.label);
  if(profile.ready)assert.deepEqual(labels,['CPU','GPU','Motherboard','RAM','SSD','Cooler','PSU','Casing']);
  else{
   const view=custom.presentation(profile);
   const cpu=profile.entries.find(entry=>entry.cat.endsWith('-cpu'));
   const pendingCpu=profile.pendingEntries.find(entry=>entry.cat.endsWith('-cpu'));
   assert.equal(view.specs.find(spec=>spec.label==='CPU').value,cpu?.p.label||(pendingCpu?pendingCpu.p.label+' · Price pending':'Pending confirmation'));
  }
 }
 const css=fs.readFileSync(path.join(root,'assets/css/azobss-custom-pc-v1707.css'),'utf8');assert.match(css,/object-fit:\s*contain/);
});
