'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const custom=require('../assets/js/azobss-custom-pc-v1707'),builder=require('../assets/js/azobss-pc-builder-v1546'),compat=require('../assets/js/azobss-pc-compatibility');
const {pub}=require('./fixtures/custom-pc-catalog.cjs');
const html=fs.readFileSync(path.join(__dirname,'../PC-Build/Build-Sendiri/index.html'),'utf8');
const templates=JSON.parse(html.match(/const BUILDER_TEMPLATES=(\[.*?\]);/)[1]);
const profiles=custom.resolve(builder.catalog(pub.products,templates),pub.latestSourceDate,compat);
const ready=profiles.filter(p=>p.ready);

test('each available preset is a single cart line with the exact component BOM and total',()=>{
 const expected=custom.profiles.filter(profile=>custom.bundleParts(profile).every(part=>{
  const row=pub.products.find(p=>p.id===part.productId);
  return row?.sourceStatus==='verified'&&row.price>0&&row.priceCheckedAt.slice(0,10)===pub.latestSourceDate&&row.availability!=='unavailable';
 }));
 assert.ok(ready.length>0);
 assert.deepEqual(ready.map(p=>p.id).sort(),expected.map(p=>p.id).sort());
 for(const p of profiles.filter(p=>!p.ready)){
  assert.ok(p.missing.length||p.check.errors.length,p.id);
  assert.throws(()=>custom.prepareCart(p,[]),/Review the PC configuration/);
 }
 for(const p of ready){
  const {items,selection}=custom.prepareCart(p,[]);
  assert.equal(items.length,1);const row=items[0];
  assert.equal(row.qty,1);assert.equal(row.unitPrice,p.total);assert.equal(row.bundleType,'custom-pc');
  assert.equal(row.bundleComponents.length,p.entries.length);
  assert.deepEqual(row.bundleComponents.map(c=>[c.productId,c.qty]),p.entries.map(e=>[e.p.id,e.qty]));
  assert.deepEqual(custom.selectCheckoutItems(items,selection),items);
  assert.ok(!JSON.stringify(row).includes('sourcePrice'));
 }
});
test('new and older Custom PC cart titles show CPU before GPU and keep a distinct set label',()=>{
 const names={
  'gaming-x3d':'AZOBSS Custom PC · AMD RYZEN 7 9800X3D / MSI RTX5070TI VENTUS 3X OC 16GB D7 · Gaming X3D',
  'gaming-intel-plus':'AZOBSS Custom PC · Intel i5 14400F / ZOTAC RTX5060TI AMP 16GB D7 · Gaming Intel'
 };
 for(const [id,expected] of Object.entries(names)){
  const profile=ready.find(p=>p.id===id);
  const [row]=custom.prepareCart(profile,[]).items;
  assert.equal(row.name,expected);
  const specs=[row.specs[1],row.specs[2],row.specs[0],...row.specs.slice(3)];
  const legacy={...row,name:'RTX model before CPU',specs,bundleComponents:[]};
  assert.equal(custom.cartTitle(legacy),expected);
  assert.equal(custom.cartTitle({...row,name:legacy.name,specs:[]}),expected);
  assert.deepEqual(custom.cartSpecs(legacy),row.specs);
  assert.equal(specs[0].startsWith('GPU:'),true);
 }
 const [office]=custom.prepareCart(ready.find(p=>p.id==='office-basic'),[]).items;
 assert.match(custom.cartTitle(office),/^AZOBSS Custom PC · AMD RYZEN 5 5500GT · Office Essential$/);
 assert.equal(custom.cartTitle({id:'graphics-card'}),null);
});
test('standalone items remain separate; same preset merges by set; Buy Now selects only one set',()=>{
 const p=ready[0],id=p.entries[0].p.id;
 const original=[{productId:'unrelated',qty:3},{productId:id,qty:4,techPayments:{pending:1}}];
 const copy=JSON.stringify(original);
 const first=custom.prepareCart(p,original);
 const second=custom.prepareCart(p,first.items);
 assert.equal(JSON.stringify(original),copy);
 assert.deepEqual(second.items.slice(0,2),original);
 assert.equal(second.items.length,3);
 assert.equal(second.items[2].qty,2);
 assert.equal(custom.selectCheckoutItems(second.items,second.selection)[0].qty,1);
 assert.equal(custom.selectCheckoutItems(second.items,second.selection).length,1);
});
test('Buy Now uses the existing configuration quantity and selects only the requested units',()=>{
 const profile=ready.find(p=>p.id==='gaming-radeon-mid');
 const upgrade=profile.optionGroups.find(group=>group.id==='ssd').options[0];
 const configured=custom.configure(profile,[upgrade.code],compat);
 const original=custom.prepareCart(configured,custom.prepareCart(profile,[],2).items).items;
 const buy={buyNow:true};
 for(const selected of [profile,configured]){
  const result=custom.prepareCart(selected,original,1,buy);
  assert.deepEqual(result.items,original);
  const [checkout]=custom.selectCheckoutItems(result.items,result.selection);
  assert.equal(checkout.qty,1);
  assert.equal(checkout.productId,selected.configurationId||custom.bundleId(selected.id));
  assert.equal(checkout.unitPrice,selected.total);
 }
 assert.deepEqual(custom.prepareCart(configured,original,1).items.map(row=>row.qty),[2,2]);
 assert.deepEqual(custom.prepareCart(configured,[],1,buy).items.map(row=>row.qty),[1]);
 assert.throws(()=>custom.prepareCart(configured,original,2,buy),/add more units first/);
 const max=custom.maxBundleQty(profile);
 const full=custom.prepareCart(profile,[],max).items;
 assert.equal(custom.prepareCart(profile,full,1,buy).items[0].qty,max);
});
test('Custom PC catalogue detail quantities add and select whole sets',()=>{
 const profile=ready.find(p=>p.id==='gaming-radeon-mid');
 const cart=custom.prepareCart(profile,[],2);
 assert.equal(cart.items.length,1);
 assert.equal(cart.items[0].qty,2);
 assert.equal(custom.selectCheckoutItems(cart.items,cart.selection)[0].qty,2);
 assert.deepEqual(cart.selection,[[custom.bundleId(profile.id),2]]);
 for(const value of [0,1.5,11])assert.throws(()=>custom.prepareCart(profile,[],value));
});
test('invalid, missing or incomplete selection fails closed',()=>{
 const {items,selection}=custom.prepareCart(ready[0],[]);
 for(const invalid of [[],{},null,[[selection[0][0],0]],[[selection[0][0],21]],[[selection[0][0],1.1]],[selection[0],selection[0]],[['unrelated',1]]])assert.throws(()=>custom.selectCheckoutItems(items,invalid));
 assert.throws(()=>custom.selectCheckoutItems([],selection));
 assert.throws(()=>custom.selectCheckoutItems([{...items[0],qty:0}],selection));
});
test('limits reject entire addition without changing existing items',()=>{
 const p=ready[0],existing=[{productId:custom.bundleId(p.id),qty:custom.maxBundleQty(p)}],copy=JSON.stringify(existing);
 assert.throws(()=>custom.prepareCart(p,existing));assert.equal(JSON.stringify(existing),copy);
 assert.throws(()=>custom.prepareCart(p,Array.from({length:24},(_,i)=>({productId:'existing-'+i,qty:1}))));
 assert.throws(()=>custom.prepareCart({...p,ready:false},[]));
});
test('selection is carried across the existing checkout route and revalidated after auth and pending-order refresh',()=>{
 const shop=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-pc-shop-v1487.js'),'utf8');
 const checkout=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-checkout.js'),'utf8');
 assert.match(html,/data-custom-cart.*Add to Cart.*data-custom-buy.*Buy Now.*data-custom-profile.*Customize PC/);
 assert.match(html,/custom\.prepareCart\(chosen,hub\.readTech\(\),qty,\{buyNow:buy\}\)/);
 assert.match(shop,/custom\.prepareCart\(chosen,readCart\(\),raw\.qty\?\?1,\{buyNow\}\)/);
 assert.match(html,/hub\.saveTech\(result\.items\)/);
 assert.match(html,/url\.searchParams\.set\('custom',JSON\.stringify\(result\.selection\)\)/);
 assert.match(checkout,/validateSelection\(JSON\.parse\(params\.get\('custom'\)\)\)/);
 assert.match(checkout,/azobssPcRequestQuote\(selection\)/);
 const flow=shop.slice(shop.indexOf('async function openCheckout('),shop.indexOf('function removeSubmittedItems'));
 assert.ok(flow.indexOf('refreshTechCheckouts')<flow.indexOf('selectCheckoutItems'));
 assert.match(flow,/customSelection!==null\?window\.AZOBSSCustomPC1707\.selectCheckoutItems\(cart,customSelection\)/);
 assert.match(flow,/openDeliveryCheckout\(\{newRequest:true,directCheckout/);
});
