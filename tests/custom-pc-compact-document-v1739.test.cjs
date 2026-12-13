const test=require('node:test');
const assert=require('node:assert/strict');
require('../assets/js/azobss-admin-sales-receipt-pdf.js');
const pdf=globalThis.AZOBSSAdminSalesReceiptPDF;
const specs=['CPU: Intel i3 14100','GPU: Intel UHD Graphics 730','Motherboard: MSI PRO B760M-A WIFI DDR4','RAM: ADATA VALUE 3200 DDR4 PC3200 (SINGLE) - 8GB x 2','SSD: ADATA LEGEND 710 3 - 500GB','Cooler: HYPER 212 SPECTRUM V3','PSU: CM MWE V3 NM ATX 3.1 GOLD - 650W','Casing: ELITE 500'];
const item={name:'AZOBSS Custom PC Intel i3 14100\nOffice Intel Core\n'+specs.join('\n'),category:'computer-it',qty:1,unitPrice:3064};
function doc(items,type='invoice'){
 const total=items.reduce((s,i)=>s+i.qty*i.unitPrice,0);
 return Buffer.from(pdf.buildBytes({source:'pc-shop',invoiceNo:'AZI-DEMO',receiptNo:'AZR-DEMO',status:type==='receipt'?'paid':'pending',customerName:'Demo',paymentMethod:'CHIP',subtotal:total,gross:total+60,shippingCharge:60,items},type)).toString('latin1');
}
const count=(str,re)=>(str.match(re)||[]).length;
test('invoice and receipt use regular 8pt values, bold 8pt component labels and 10pt title',()=>{
 for(const type of ['invoice','receipt']){
  const data=doc([item],type);
  assert.match(data,/\/F2 10(?:\.0+)? Tf[^]*?\(AZOBSS Custom PC/);
  assert.match(data,/\/F2 8(?:\.0+)? Tf[^]*?\(CPU:\)/);
  assert.match(data,/\/F1 8(?:\.0+)? Tf[^]*?\(Intel i3 14100\)/);
  for(const name of ['GPU','Motherboard','RAM','SSD','Cooler','PSU','Casing'])assert.ok(data.includes('('+name+':)'));
  assert.ok(data.includes('(RM3,124.00)'));
 }
});
test('six distinct bundles paginate in two pages, with repeated table header and no lost specs',()=>{
 const items=Array.from({length:6},(_,i)=>({...item,name:item.name.replace('Office Intel Core','Office Intel Core '+(i+1))}));
 for(const type of ['invoice','receipt']){
  const data=doc(items,type);
  assert.equal(count(data,/\/Type \/Page\b/g),2);
  assert.equal(count(data,/\(DESCRIPTION\)/g),2);
  assert.equal(count(data,/\(CPU:\)/g),6);
  assert.equal(count(data,/\(Casing:\)/g),6);
  assert.ok(data.includes('(Page 1 / 2)')&&data.includes('(Page 2 / 2)'));
  assert.ok(data.includes('(RM18,444.00)'));
 }
});
test('identical bundles combine quantity and preserve total',()=>{
 const data=doc([item,{...item,qty:2}]);
 assert.equal(count(data,/\(CPU:\)/g),1);
 assert.ok(data.includes('(RM9,192.00)')&&data.includes('(RM9,252.00)'));
});
test('different prices, configurations and serial numbers remain distinct',()=>{
 const data=doc([item,{...item,unitPrice:3100},{...item,serialNumber:'SERIAL-ONE'},{...item,name:item.name.replace('500GB','1TB')}]);
 assert.equal(count(data,/\(CPU:\)/g),4);
 assert.ok(data.includes('(SERIAL-ONE)'));
});
test('structured spec arrays are shown when no multiline legacy specs exist',()=>{
 const data=doc([{...item,name:'AZOBSS Custom PC Office Intel Core',bundleType:'custom-pc',specs}]);
 assert.equal(count(data,/\(CPU:\)/g),1);
 assert.ok(data.includes('(Casing:)'));
});
test('non-custom descriptions and quotations keep the legacy rendering',()=>{
 const data=doc([{...item,name:'Service\nCPU: Test'}]);
 assert.ok(data.includes('(CPU: Test)'));
 assert.ok(!data.includes('(CPU:)'));
 const quote=doc([item],'quotation');
 assert.ok(quote.includes('(CPU: Intel i3 14100)'));
 assert.ok(!quote.includes('(CPU:)'));
});
