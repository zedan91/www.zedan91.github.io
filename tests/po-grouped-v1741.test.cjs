
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const h=import('../assets/js/azobss-po-v1741.mjs');
const sample={name:'AZOBSS Custom PC Office\nCPU: Intel Core i3-14100\nGPU: Intel UHD Graphics 730\nRAM: DDR4 8GB x 2',qty:2,unitPrice:3064,category:'computer-it'};
test('group retains set quantity, per-set RAM and excludes integrated GPU and retail price',async()=>{
 const m=await h;const {items}=m.purchaseGroupedItems({items:[sample]});
 assert.equal(items.length,1);assert.equal(items[0].qty,2);assert.equal(items[0].unit,'set');assert.equal(items[0].fulfilment,'assembled');
 assert.equal(items[0].unitPrice,0);assert.deepEqual(items[0].components.map(c=>[c.name,c.qty]),[['CPU: Intel Core i3-14100',1],['RAM: DDR4 8GB',2]]);
});
test('same build merged, different BOM stays separate, laptop individual',async()=>{
 const m=await h;const {items}=m.purchaseGroupedItems({items:[sample,{...sample,qty:1},{...sample,name:sample.name.replace('DDR4 8GB','DDR4 16GB')},{name:'Laptop',category:'computer-it',qty:1,unitCost:1000,unitPrice:3000}]});
 assert.equal(items.length,3);assert.equal(items[0].qty,3);assert.equal(items[1].qty,2);assert.equal(items[2].unitPrice,1000);
});
test('package cost uses only supplier costs and is not double-counted',async()=>{
 const m=await h;const {items}=m.purchaseGroupedItems({items:[{name:'Custom PC Gaming',qty:2,unitPrice:9000,bundleType:'custom-pc',bundleComponents:[{name:'CPU',qty:1,unitCost:500},{name:'RAM',qty:2,unitCost:80}]}]});
 assert.equal(items[0].unitPrice,660);assert.equal(m.poTotals(items).total,1320);
});
test('incomplete BOM and unpaid receipts',async()=>{
 const m=await h;assert.equal(m.canCreatePO({status:'paid',items:[{name:'Custom PC Office',qty:1}]}),true);assert.equal(m.canCreatePO({status:'pending',items:[sample]}),false);
 assert.equal(m.purchaseGroupedItems({items:[{name:'Custom PC',qty:1,bundleType:'custom-pc',bundleComponents:[{name:'CPU',qty:1,unitCost:500},{name:'RAM',qty:2}]}]}).items[0].unitPrice,0);
});
test('PO PDF shows assembly mode, components only, optional costs, no internal receipt/customer identity',()=>{
 require('../assets/js/azobss-admin-sales-receipt-pdf.js');const render=global.AZOBSSAdminSalesReceiptPDF;
 const row={documentType:'purchase-order',businessDocNo:'AZPO-2026-000001',status:'draft',supplierName:'Supplier',customerName:'SECRET_CUSTOMER',sourceReceiptNo:'SECRET_RECEIPT',shipToMode:'external',shipTo:'Sample Address',items:[{name:'PC A',qty:2,unitPrice:600,fulfilment:'assembled',components:[{name:'RAM',qty:2,unitPrice:80}],showComponentCosts:true},{name:'PC B',qty:1,unitPrice:800,fulfilment:'components',components:[{name:'GPU',qty:1,unitPrice:777}],showComponentCosts:false}],subtotal:2000,gross:2000};
 const s=Buffer.from(render.buildBytes(row,'purchase-order')).toString('latin1');
 for(const str of ['FULLY ASSEMBLED & TESTED PC','COMPONENTS ONLY','Components per set','RAM x 2 pcs','BLIND SHIPPING - SPECIAL INSTRUCTIONS','SHIP TO / DELIVER TO','RM80.00/unit','RM2,000.00'])assert.ok(s.includes(str),str);
 assert.doesNotMatch(s,/SECRET_CUSTOMER|SECRET_RECEIPT|RM777\.00/);
});
test('PO editor persists nested group fields and validates issued quantities',()=>{
 const s=fs.readFileSync(require('path').join(__dirname,'../assets/js/azobss-admin-business-ops-v1461.js'),'utf8');
 assert.match(s,/purchaseGroupedItems\(row\)/);assert.match(s,/poItemFields\(i\)/);assert.match(s,/item\.components=parseComponentEditor/);assert.match(s,/Number\.isInteger\(item\.qty\)/);assert.match(s,/item\.components\.length/);assert.match(s,/shippingMethod:clean/);
});
