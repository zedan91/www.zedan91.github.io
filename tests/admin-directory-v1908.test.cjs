const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ui=fs.readFileSync('assets/js/azobss-admin-sales-receipts.js','utf8');
const audit=vm.runInNewContext(ui.slice(ui.indexOf('function saleIdentities'),ui.indexOf('let heldSales'))+'\nauditSalesRows');
function sale(){
 const p={id:'order',source:'website',sourceName:'premiumOrders',orderId:'order',receiptNo:'AZR-demo',status:'paid',category:'pabm',items:[{qty:4}],gross:20,totalCost:1,paymentFee:1,customerEmail:'qa@example.com'};
 return [p,...Array.from({length:4},(_,i)=>({...p,id:'line'+i,sourceName:'purchaseLogs',items:[{qty:1}],gross:5}))];
}
test('4 PA lines give one RM20 receipt with one fee, regardless of load order',()=>{
 const data=sale().reverse(),before=JSON.stringify(data),r=audit(data);
 a.equal(r.rows.length,1);a.equal(r.rows[0].gross,20);a.equal(r.rows[0].totalCost,1);a.equal(r.conflicts,0);a.equal(r.details.get(data[4]).length,4);a.equal(JSON.stringify(data),before);
});
test('partial, repeated and contradictory data still flagged',()=>{
 for(const patch of [{gross:4},{paymentFee:2},{id:'line1'},{customerEmail:'other@example.com'},{receiptNo:'different'},{category:'computer-it'},{productCost:4},{sourceName:'premiumOrders'},{items:[{qty:2}]}]){
 const data=sale();Object.assign(data[1],patch);a.ok(audit(data).conflicts>0);
 }
 a.ok(audit(sale().slice(0,-1)).conflicts>0);
});
test('business contacts only, keep multiple numbers and exclude ambiguous, private or unclassified names',async()=>{
 const {googleRows,searchDirectory}=await import('../assets/js/azobss-admin-directory-v1908.mjs');
 const groups=['AZOBSS - Courier','Personal','AZOBSS - Customer','AZOBSS - Dealer IT','Perlu Semakan'].map((name,i)=>({name,resourceName:'groups/'+i}));
 const person=(...keys)=>({names:[{displayName:'Alpha'}],phoneNumbers:[{value:'+601100000000'},{value:'0123456789'}],memberships:keys.map(i=>({contactGroupMembership:{contactGroupResourceName:'groups/'+i}}))});
 const rows=googleRows([person(0),person(0,1),person(0,4),person(0,2),person(3,2),person()],groups);
 a.equal(rows.length,2);a.equal(searchDirectory(rows,'alpha','courier').length,2);a.equal(searchDirectory(rows,'011000','courier').length,1);a.equal(searchDirectory(rows,'alpha','customer').length,0);
});
test('WhatsApp vCards support G7 names and Google label, keep supplier separate',async()=>{
 const {cards,searchDirectory}=await import('../assets/js/azobss-admin-directory-v1908.mjs');
 const rows=cards(['A - Customer','B - Dealer IT','C - Courier','Friend'].map(name=>'BEGIN:VCARD\nFN:'+name+'\nTEL;TYPE=CELL:0123456789\nEND:VCARD').join('\n'));
 a.equal(rows.length,3);a.equal(searchDirectory(rows,'dealer it','supplier').length,1);a.equal(searchDirectory(rows,'dealer','customer').length,0);a.equal(searchDirectory(rows,'','courier').length,1);
});

test('one legacy PA package, four unique logs and matching sum, not one unit',()=>{
 const data=sale();
 data[0].items=[{name:'PA (4 unit)',qty:1}];
 data.slice(1).forEach((r,i)=>{r.items[0].compactName='PA'+(200+i)+' (PLS)'});
 a.equal(audit(data).rows.length,1);a.equal(audit(data).parts.size,4);
 data[1].items[0].compactName='PA202 (PLS)';a.equal(audit(data).parts.size,0);
 data[1].items[0].compactName='BM D 100';a.equal(audit(data).parts.size,0);
 data[1].items[0].compactName='PA200 (PLS)';data[0].items[0].name='PA (5 unit)';a.equal(audit(data).parts.size,0);
});
test('partial BM settlement remains held while raw two-unit description matches complete logs',()=>{
 const data=sale().slice(0,3);Object.assign(data[0],{items:[{name:'BM (1 unit)',qty:1}],productName:'BM (2 unit)',gross:6});
 data.slice(1).forEach((r,i)=>{r.gross=3;r.items[0].compactName='BM D '+i+' (KTN)'});
 a.equal(audit(data).parts.size,2);a.equal(audit(data.slice(0,2)).parts.size,0);a.equal(audit(data.slice(0,2)).conflicts,1);
});
