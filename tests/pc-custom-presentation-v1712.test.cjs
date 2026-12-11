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
test('guidance follows use and only shows FPS for a matching GPU and VRAM',()=>{
 const byId=new Map(profiles.map(p=>[p.id,p]));
 const office=custom.guidance(byId.get('office-intel-core'));
 assert.deepEqual(office.software.map(app=>app.label),['Microsoft Office 2024','AutoCAD 2026','Microsoft Teams','Canva']);
 assert.deepEqual(office.fps,[]);
 const budget=custom.guidance(byId.get('gaming-budget'));
 assert.deepEqual(budget.recommendedGames.map(game=>game.label),['VALORANT','Counter-Strike 2','Dota 2','League of Legends','Roblox','Minecraft for Windows']);
 assert.ok(!office.recommendedGames.some(game=>game.label==='Cyberpunk 2077'));
 assert.ok(!office.software.some(app=>app.label==='Adobe Premiere'));
 const creator=custom.guidance(byId.get('creator-studio'));
 assert.ok(creator.software.some(app=>app.label==='Adobe Premiere'&&app.fit.includes('4K')));
 const gaming=byId.get('gaming-radeon-mid');
 assert.deepEqual(custom.guidance(gaming).fps.map(game=>[game.label,game.value]),[['GTA V Enhanced',191],['Counter-Strike 2',314]]);
 const wrongVram={...gaming,entries:gaming.entries.map(e=>e.cat==='gpu'?{...e,p:{...e.p,specs:e.p.specs.map(s=>s.replace('memory: 16GB','memory: 8GB'))}}:e)};
 assert.deepEqual(custom.guidance(wrongVram).fps,[]);
 const gamingGuide=custom.guidance(gaming);
 assert.ok(gamingGuide.software.some(app=>app.label==='Adobe Photoshop'));
 assert.ok(gamingGuide.recommendedGames.some(game=>game.label==='Forza Horizon 5'));
 assert.ok(gamingGuide.recommendedGames.some(game=>game.label==='Fortnite'));
 assert.ok(gamingGuide.recommendedGames.every(game=>!Object.hasOwn(game,'value')));
 assert.ok(gamingGuide.recommendedGames.every(game=>!gamingGuide.fps.some(benchmark=>benchmark.label===game.label)));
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
