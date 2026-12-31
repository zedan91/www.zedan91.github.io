'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {auditOperations}=require('../lib/azobss-accounting-audit.cjs');
const {makeOperations,collectionName}=require('../lib/azobss-finance-operations.cjs');
const {codec}=require('../lib/azobss-finance-service.cjs');
const {makeErp}=require('../lib/azobss-erp-service.cjs');
const {buildReport}=require('../lib/azobss-document-business-reports.cjs');
const {reports,period}=require('../lib/azobss-finance-model.cjs');
const date='2026-12-15',month='2026-12';
const ui=fs.readFileSync(require('node:path').join(__dirname,'../assets/js/azobss-admin-sales-receipts.js'),'utf8');
const sales=vm.runInNewContext(ui.slice(ui.indexOf('function saleIdentities'),ui.indexOf('let heldSales'))+'\nauditSalesRows');
test('sales and analytics count a manual and two website payment aliases once',()=>{
 const a={source:'manual',status:'paid',gross:20,orderId:'A-12',id:'a'};
 const b={source:'website',status:'paid',gross:20,paymentOrderId:'a-12',billCode:'B-22',id:'b'};
 const c={...b,id:'c',paymentOrderId:''};
 const result=sales([c,b,a]);
 assert.equal(result.rows.length,1);assert.equal(result.rows[0],a);assert.equal(result.held.size,2);
 assert.doesNotMatch(ui,/repairDuplicateManualNumbers/);
 assert.match(ui,/auditSalesRows\(\[\.\.\.manualRows,\.\.\.websiteRows\]\)\.rows/);
 assert.match(ui,/visibleRows.filter\(r=>!heldSales.has/);
 assert.match(ui,/historyOnly \|\| isManualInvoicePaymentOrder\(x\)/);
});
test('same customer, number or payment description is not a unique payment ID',()=>{
 const a={id:'a',source:'manual',status:'paid',gross:20,customerName:'Demo',documentNo:'AZR-1',paymentReference:'cash',billCode:'N/A'};
 const result=sales([a,{...a,id:'b'}]);assert.equal(result.rows.length,2);assert.equal(result.numberWarnings,1);
});
test('conflicting payments held for review, deposits and pending are not settled sales',()=>{
 const a={id:'a',orderId:'AB',status:'paid',gross:20};
 const result=sales([a,{...a,id:'b',gross:25},{...a,id:'c',status:'pending'},{...a,id:'d',status:'deposit-paid'}]);
 assert.equal(result.conflicts,1);assert.equal(result.rows.filter(r=>r.status==='paid').length,1);
});
const sale={kind:'sale',status:'confirmed',date,saleKey:'order-1',receiptId:'receipt-1',totalSen:10000,costSen:4000,directSen:500};
const refund={kind:'refund',date,status:'confirmed',saleId:'sale-1',reference:'CR-1',totalSen:1000,restockCostSen:400};
const expense={kind:'expense',date,status:'approved',classification:'operating',requestId:'req-1',totalSen:800};
const rows=[sale,{...sale},{...sale,status:'pending'},refund,{...refund},{...refund,status:'voided'},expense,{...expense},{...expense,status:'pending'},
 {...expense,classification:'asset',requestId:'req-2'}, {...expense,classification:'transfer',requestId:'req-3'},
 {kind:'allocation',status:'confirmed',date,totalSen:10000,bankId:'bank-1',requestId:'req-4'},
 {kind:'purchase',status:'approved',date,totalSen:9000,party:'Example',reference:'P1',bankPaidSen:0,items:[]},
 {kind:'adjustment',date,status:'confirmed',type:'depreciation',assetId:'desk',totalSen:100},
 {kind:'adjustment',date,status:'confirmed',type:'tax',reference:'example',totalSen:200},
 {kind:'supplier-return',date,status:'confirmed',purchaseId:'purchase',reference:'CN1',originalCostSen:300,totalSen:200}];
test('profit review, ERP monthly and document profit export agree with no writes or remote calls',async()=>{
 const secret='only-a-local-test-fixture-secret',store=codec(secret);
 const docs=rows.map((r,i)=>{const id=String(i).padStart(3,'0'),data=store.pack(r,id);return {id,exists:true,data:()=>({kind:r.kind,data})}});
 const db={collection(name){return {where(){return this},limit(){return this},async get(){const list=name===collectionName?docs:[];return {size:list.length,docs:list}}}}};
 const result=await makeOperations(db,secret).report(month);
 const erp=await makeErp({db,secret}).analytics(month);
 const exported=await buildReport(db,secret,'profit',month);
 const sheet=Object.fromEntries(exported.sheets['Profit and loss']);
 assert.deepEqual(result.audit,{duplicates:3,conflicts:0,excluded:3});assert.deepEqual(erp.audit,result.audit);
 assert.equal(result.salesCount,1);assert.equal(result.revenueSen,9000);assert.equal(result.cogsSen,3600);
 assert.equal(result.netSen,3900);assert.equal(result.afterTaxSen,3700);assert.equal(result.pendingExpenseCount,1);
 assert.equal(erp.months[0].netSen,result.netSen);assert.equal(erp.months[0].afterTaxSen,result.afterTaxSen);
 assert.equal(sheet['Net operating profit'],'39.00');assert.equal(sheet['Profit after recorded tax adjustments'],'37.00');
 assert.deepEqual(await makeOperations(db,secret).report(month),result);
});
test('separate refunds and independent expenses preserved, void and pending excluded from profit',()=>{
 const result=auditOperations([refund,{...refund,reference:'CR-2'},{...refund,saleId:'sale-2'},expense,{...expense,requestId:'another'}, {...refund,status:'pending'}]);
 assert.equal(result.rows.length,5);assert.equal(result.summary.excluded,1);
});
test('asset month and supplier invoice identities, original rows unchanged',()=>{
 const data=[rows[12],{...rows[12]}, {...rows[12],party:'Another'},rows[13],{...rows[13]}, {...rows[13],date:'2026-11-03'},sale,{...sale,totalSen:20000}];
 const before=JSON.stringify(data);
 const result=auditOperations(data);assert.equal(result.rows.length,5);assert.equal(result.summary.conflicts,1);assert.equal(JSON.stringify(data),before);
});
const entry=(id,category,amountSen,sale)=>({id,original:{date,amountSen},review:{category,reconciled:true},sale});
test('two different credits for one paid sale keep both bank movements, duplicate posting in suspense',()=>{
 const a=entry('a','sales',10000,{key:'order-1',amountSen:10000}),b={...a,id:'b'};
 const r=reports([b,a,a],period(month),null,20000);
 assert.equal(r.profit.revenue,10000);assert.equal(r.reconciliation.differenceSen,0);assert.equal(r.reconciliation.duplicateEntries,1);
 assert.equal(r.balance.suspense,10000);assert.equal(r.balance.differenceSen,0);assert.equal(r.reconciliation.needsReview,1);assert.equal(b.review.reconciled,true);
});
test('partial receipts, fees, refunds, financing and transfers remain distinct',()=>{
 const s={key:'order-2',amountSen:10000};
 const r=reports([entry('1','sales',5000,s),entry('2','sales',5000,s),entry('3','refund',-500),entry('4','fees',-100),
  ...['capital','borrowing','transfer','clearing'].map(k=>entry(k,k,9000))],period(month));
 assert.equal(r.profit.revenue,9500);assert.equal(r.profit.net,9400);assert.equal(r.balance.differenceSen,0);
});
test('old paid flag cannot override cancellation, refund, partial or failed status',()=>{
 const status=vm.runInNewContext(ui.slice(ui.indexOf('function normalizeStatus('),ui.indexOf('function isQuotationStatus('))+'\nnormalizeStatus');
 for(const value of ['refunded','void','cancelled','failed','pending','deposit-paid'])assert.notEqual(status(value,true),'paid');
 assert.equal(status('',true),'paid');
 const {saleProjection}=require('../lib/azobss-finance-service.cjs');
 assert.equal(saleProjection({id:'x',data:()=>({status:'paid',amountSen:999,historyOnly:true})},'premiumOrders'),null);
});
test('transitive payment alias loaded last, stable across permutations, no input edits',()=>{
 const a={id:'1',status:'paid',orderId:'A',gross:50},b={id:'2',status:'paid',billCode:'B',gross:50},bridge={...a,id:'3',billCode:'B'};
 for(const input of [[a,b,bridge],[bridge,b,a],[b,a,bridge]]){
  const before=JSON.stringify(input);const out=sales(input);
  assert.equal(out.rows.length,1);assert.equal(out.rows[0],a);assert.equal(JSON.stringify(input),before);
 }
});
