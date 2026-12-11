'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const custom=require('../assets/js/azobss-custom-pc-v1707'),builder=require('../assets/js/azobss-pc-builder-v1546'),compat=require('../assets/js/azobss-pc-compatibility');
const pub=require('../PC-Build/viewnet-storefront-v1526.json');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'PC-Build/Build-Sendiri/index.html'),'utf8');
const templates=JSON.parse(html.match(/const BUILDER_TEMPLATES=(\[.*?\]);/)[1]);
const profiles=custom.resolve(builder.catalog(pub.products,templates),pub.latestSourceDate,compat);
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
test('all presets expose casing photos with correct catalogue IDs and explicit photo kind',()=>{
 assert.equal(profiles.length,17);
 const products=new Map(pub.products.map(p=>[p.id,p]));
 for(const p of profiles){
  assert.ok(p.ready,p.title);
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
 const creator=custom.guidance(byId.get('creator-studio'));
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
test('unknown or missing casing does not substitute a generic or arbitrary image',()=>{
 const p=profiles[0];assert.equal(custom.presentation({...p,entries:p.entries.filter(e=>e.cat!=='case')}).photo,null);
 assert.equal(custom.presentation({...p,entries:[{cat:'case',p:{id:'fake',label:'Unknown',image:'https://example.com/fake.jpg'},qty:1}]}).photo,null);
});
test('case image does not alter cart prices or expose private costs',()=>{
 for(const p of profiles){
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
 for(const profile of profiles)assert.deepEqual(custom.presentation(profile).fullSpecs.map(s=>s.label),['CPU','GPU','Motherboard','RAM','SSD','Cooler','PSU','Casing']);
 const css=fs.readFileSync(path.join(root,'assets/css/azobss-custom-pc-v1707.css'),'utf8');assert.match(css,/object-fit:\s*contain/);
});
