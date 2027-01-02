'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {createPcShopRuntime}=require('../lib/azobss-pc-shop-runtime');
const {adminRequestPatch,customerDecisionPatch}=require('../lib/azobss-pc-requests-v1530');
function fixture(){
 const deliveryProvider=arguments[0], fixtureVisibility=arguments[1], extraProducts=arguments[2]||[];
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'azobss-requests-1530-')),saved=new Map(),fetches=[];let chain=Promise.resolve(),failLedger=false;
 const write=(n,v)=>{const p=path.join(dir,n);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,JSON.stringify(v));};
 write('PC-Build/pc-shop-products-v1487.json',{products:[{id:'fixture-hardware',type:'hardware',name:fixtureVisibility?'Trusted Fixture RAM 1530':'Trusted Fixture RAM',category:'RAM',brand:'Acer',snapshotPrice:100,snapshotPriceClear:true,snapshotCheckedAt:new Date().toISOString(),sourceVerified:true,specVerified:true,mediaVerified:true,specs:['DDR5 16GB'],sourceName:'Fixture Supplier'},...extraProducts,...(fixtureVisibility?[{id:'fixture-alt',type:'hardware',name:'Trusted Fixture RAM 1530',brand:'Acer',category:'RAM',snapshotPrice:100,snapshotPriceClear:true}]:[])]});
 write('PC-Build/pc-build-data.json',{builds:[]});write('PC-Build/catalog/v1496/sources.json',{sources:[]});
 write('Upgrade-Parts/catalog-v1518.json',{date:new Date().toISOString().slice(0,10),products:[]});
 write('Tempah-Servis-IT/laptop-parts.json',{products:[{id:'known-adapter',name:'Trusted fixture adapter',category:'Adapter',price:120}]});
 const clone=x=>x===undefined?undefined:structuredClone(x);
 const collection=name=>({filters:[],doc(id){return {key:name+'/'+id,async get(){const x=saved.get(this.key);return {exists:x!==undefined,data:()=>clone(x)};},async set(v,o={}){saved.set(this.key,o.merge?{...saved.get(this.key),...clone(v)}:clone(v));},async delete(){saved.delete(this.key);}};},where(k,_op,v){this.filters.push([k,v]);return this;},orderBy(){return this;},limit(){return this;},async get(){return {forEach:fn=>{for(const [key,value] of saved)if(key.startsWith(name+'/')&&this.filters.every(([k,v])=>value[k]===v))fn({id:key.split('/')[1],data:()=>clone(value)});}};}});
 const db={collection,runTransaction(fn){const work=chain.then(async()=>{const writes=[];const value=await fn({get:r=>r.get(),set:(r,v,o)=>{
   if(failLedger&&r.key.startsWith('purchaseLogs/'))throw Error('fixture ledger unavailable');
   writes.push([r,v,o]);
  },delete:r=>writes.push([r])});for(const [r,v,o] of writes){if(v===undefined)await r.delete();else await r.set(v,o);}return value;});chain=work.catch(()=>{});return work;}};
 const runtime=createPcShopRuntime({visibility:fixtureVisibility,rootDir:dir,deliveryProvider,getDb:()=>db,getUserIdentity:async req=>Object.hasOwn(req,'identity')?req.identity:{uid:'customer-1',username:'Fixture Customer',email:'fixture@example.invalid'},getAdminIdentity:async req=>req.admin?{isAdmin:true}:null,readBody:async req=>req.body,send:(res,status,body)=>Object.assign(res,{status,body:JSON.parse(body)}),pcBuildFetch:async url=>{fetches.push(url);throw Error('Supplier network not permitted in fixture');}});
 const call=async(method,pathname,body={},extra={})=>{const res={};await runtime.handle({method,body,...extra},res,{pathname});return res;};
 const createCurrent=(extra={})=>call('POST','/api/pc-shop/orders',{items:[{productId:'fixture-hardware',qty:2}],shippingMethod:'Pickup at AZOBSS',customerName:'Fixture Customer',customerPhone:'0100000000',...extra});
 const create=async(extra={})=>{
  const response=await createCurrent(extra);
  // The v1530 and v1541 regression cases exercise orders saved under the previous workflow.
  if(response.status===201)saved.get('pcShopOrders/'+response.body.order.orderId).workflowVersion=1530;
  return response;
 };
 const patch=(id,body)=>call('PATCH','/api/admin/pc-shop/orders/'+id,body,{admin:true});
 const decision=(id,body,extra={})=>call('POST','/api/pc-shop/orders/'+id+'/decision',body,extra);
 const row=id=>clone(saved.get('pcShopOrders/'+id));
 const publish=id=>patch(id,{publishQuote:true,stockConfirmed:true,shippingConfirmed:true,confirmedItemTotal:300,shippingCharge:0});
 return {saved,fetches,call,create,createCurrent,patch,decision,row,publish,failLedger:value=>{failLedger=value;},recordPayment:runtime.recordOnlineInvoicePayment,close(){assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));assert.ok(path.basename(dir).startsWith('azobss-requests-1530-'));fs.rmSync(dir,{recursive:true,force:true});}};
}
test('even a forged checkout is saved as an unpaid request with trusted models, quantities and no supplier network call',async()=>{
 const f=fixture();try{const r=await f.create({intent:'checkout',stockConfirmed:true,priceConfirmed:true,customerApproval:'accepted',paymentStatus:'paid',invoiceNo:'FAKE',items:[{productId:'fixture-hardware',qty:2,name:'FORGED',unitPrice:1,unitCost:1}]});assert.equal(r.status,201);const o=r.body.order;assert.equal(o.intent,'quote');assert.equal(o.requestOnly,true);assert.equal(o.status,'quote-requested');assert.equal(o.invoiceNo,'');assert.equal(o.paymentStatus,'not-ready');assert.equal(o.stockConfirmed,false);assert.equal(o.priceConfirmed,false);assert.equal(o.items[0].name,'Trusted Fixture RAM');assert.equal(o.items[0].qty,2);assert.ok(o.referenceSubtotal>2);assert.equal(o.items[0].unitCost,undefined);assert.deepEqual(o.items[0].specs,['DDR5 16GB']);assert.equal([...f.saved.keys()].filter(k=>k.startsWith('purchaseLogs/')).length,0);assert.deepEqual(f.fetches,[]);}finally{f.close();}
});
test('login, known model and item-count validation protect the saved request',async()=>{
 const f=fixture();try{assert.equal((await f.call('POST','/api/pc-shop/orders',{}, {identity:null})).status,401);assert.equal((await f.create({items:[{productId:'FORGED'}]})).status,400);assert.equal((await f.create({items:Array.from({length:25},()=>({productId:'fixture-hardware'}))})).status,400);assert.equal([...f.saved.keys()].filter(k=>k.startsWith('pcShopOrders/')).length,0);}finally{f.close();}
});
test('repeat submission reuses a saved request and never creates a purchase log',async()=>{
 const f=fixture();try{const first=await f.create(),second=await f.create();assert.equal(second.status,200);assert.equal(second.body.duplicate,true);assert.equal(first.body.order.orderId,second.body.order.orderId);assert.equal([...f.saved.keys()].filter(k=>k.startsWith('pcShopOrders/')).length,1);}finally{f.close();}
});
test('an already invoiced request does not swallow a deliberate new request for the same items',async()=>{
 const f=fixture();try{const id=(await f.create()).body.order.orderId,o=(await f.publish(id)).body.order;await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion});await f.patch(id,{issueInvoice:true,stockConfirmed:true});const next=await f.create();assert.equal(next.status,201);assert.notEqual(next.body.order.orderId,id);assert.equal(next.body.order.invoiceNo,'');assert.equal(next.body.order.status,'quote-requested');}finally{f.close();}
});
test('catalogue refresh retains selected models and quantities even if supplier data is missing or unavailable',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-pc-shop-v1487.js'),'utf8');let list=[{productId:'missing',name:'Saved model',qty:3,unitPrice:200},{productId:'out-of-stock',name:'Saved other model',qty:2,unitPrice:150}];
 const context={catalog:[{id:'out-of-stock',name:'Saved other model',price:0,availability:'unavailable'}],externalBuilds:new Map(),readCart:()=>list,saveCart:x=>{list=x;}};
 vm.runInNewContext(source.split('\n').filter(l=>/^function (syncCartPrices|normalizedItem)\(/.test(l)).join('\n'),context);assert.equal(context.syncCartPrices(true),0);assert.equal(list.length,2);assert.equal(list[0].qty,3);assert.equal(list[1].qty,2);assert.equal(list[0].requiresConfirmation,true);assert.equal(list[1].unitPrice,150);
});
test('verified manual delivery is priced server-side before quote and carried through receipt',async()=>{
 const f=fixture();try{
  const c=await f.create({shippingMethod:'Courier',customerAddress:'Fixture address',deliveryPin:{latitude:3,longitude:101},shippingCharge:1});
  const id=c.body.order.orderId;
  assert.equal(c.body.order.delivery.charge,null);
  assert.equal((await f.patch(id,{publishQuote:true,confirmedItemTotal:300})).body.error,'supplier_stock_required');
  assert.equal((await f.publish(id)).body.error,'shipping_quote_expired');
  const route='/api/admin/pc-shop/shipping-quotes/'+id;
  const input={source:'manual',vehicle:'car',confirmed:true,itemTotal:300,cost:30,roadKm:8,measured:{kg:2,length:25,width:20,height:10}};
  assert.equal((await f.call('POST',route,input)).status,403);
  const q=await f.call('POST',route,input,{admin:true});
  assert.equal(q.status,200);
  const rate=f.row(id).deliveryRate;
  f.saved.set('pcShopOrders/'+id,{...f.row(id),deliveryRate:{...rate,expiresAtMs:1}});
  assert.equal((await f.publish(id)).body.error,'shipping_quote_expired');
  f.saved.set('pcShopOrders/'+id,{...f.row(id),deliveryRate:rate});
  assert.equal((await f.patch(id,{publishQuote:true,stockConfirmed:true,confirmedItemTotal:301})).body.error,'shipping_quote_changed');
  const published=await f.publish(id);
  assert.equal(published.status,200);
  assert.equal(published.body.order.shippingCharge,30);
  assert.equal(published.body.order.delivery.cost,undefined);
  assert.equal(published.body.order.delivery.measured,undefined);
  await f.decision(id,{action:'accept',quoteVersion:published.body.order.quoteVersion});
  const invoice=await f.patch(id,{issueInvoice:true,stockConfirmed:true});
  assert.equal(invoice.body.order.confirmedTotal,330);
  assert.equal((await f.patch(id,{paymentStatus:'paid'})).status,200);
  const receipt=await f.call('GET','/api/pc-shop/orders/'+id+'/documents/receipt');
  assert.equal(receipt.body.document.pdf.customerAddress,'Fixture address');
  assert.equal(receipt.body.document.total,330);
 }finally{f.close();}
});
test('pickup stays free and requires paid ready status before completion',async()=>{
 const f=fixture();try{
  const [a,b]=await Promise.all([f.create({customerAddress:'discard me'}),f.create()]);
  const id=a.body.order.orderId;
  assert.equal(b.body.order.orderId,id);
  assert.equal(f.row(id).customerAddress,'');
  assert.equal(a.body.order.delivery.pickupLocation.latitude,3.2554988);
  assert.equal(a.body.order.delivery.pickupLocation.longitude,101.6941377);
  assert.equal(require('../lib/azobss-tech-delivery').DEFAULTS.location.latitude,3.255498);
  const q=await f.patch(id,{publishQuote:true,stockConfirmed:true,confirmedItemTotal:25,shippingCharge:70});
  assert.equal(q.body.order.confirmedTotal,25);
  await f.decision(id,{action:'accept',quoteVersion:q.body.order.quoteVersion});
  await f.patch(id,{issueInvoice:true,stockConfirmed:true});
  assert.equal((await f.patch(id,{fulfillmentStatus:'ready-for-pickup'})).body.error,'payment_required');
  await f.patch(id,{paymentStatus:'paid'});
  assert.equal((await f.patch(id,{fulfillmentStatus:'completed'})).body.error,'pickup_not_ready');
  assert.equal((await f.patch(id,{fulfillmentStatus:'ready-for-pickup'})).body.order.status,'ready-for-pickup');
  assert.equal((await f.patch(id,{fulfillmentStatus:'completed'})).body.order.status,'completed');
 }finally{f.close();}
});
test('delivery rejects incomplete addresses and invalid coordinates and protects admin configuration',async()=>{
 const f=fixture();try{
  assert.equal((await f.create({shippingMethod:'Courier',customerAddress:'abc'})).status,400);
  assert.equal((await f.create({shippingMethod:'Courier',customerAddress:'Fixture address',deliveryPin:{latitude:91,longitude:101}})).status,400);
  const url='/api/admin/pc-shop/shipping-settings';
  const settings={location:{address:'Tingkat 1, Fixture premises'},pickup:false};
  assert.equal((await f.call('PUT',url,{settings})).status,403);
  assert.equal((await f.call('PUT',url,{settings},{admin:true})).status,200);
  assert.equal((await f.call('GET',url,{}, {admin:true})).body.settings.pickup,false);
  assert.equal((await f.create()).status,409);
  const view=(await f.call('GET','/api/pc-shop/shipping-settings')).body;
  assert.equal(view.location.name,'AZOBSS');
  assert.equal(view.vehicles,undefined);
  assert.equal(view.marginShare,undefined);
 }finally{f.close();}
});
test('carrier booking is explicitly approved, requires payment and has a single dispatch',async()=>{
 let dispatches=0;
 const provider={booking:true,lalamove:'production',maps:false,roadKm:async()=>7,
  quotation:async()=>({id:'provider-quote',cost:30,expiresAtMs:Date.now()+60000,km:7,source:'lalamove',stopIds:['stop-a','stop-b']}),
  book:async()=>{dispatches++;return {id:'carrier-01',status:'ASSIGNING_DRIVER',link:''};}};
 const f=fixture(provider);try{
  await f.call('PUT','/api/admin/pc-shop/shipping-settings',{settings:{location:{address:'Tingkat 1, Fixture premises'}}},{admin:true});
  const id=(await f.create({shippingMethod:'Courier',customerAddress:'Fixture address',deliveryPin:{latitude:3,longitude:101}})).body.order.orderId;
  const url='/api/admin/pc-shop/shipping-bookings/'+id;
  assert.equal((await f.call('POST',url,{approved:true},{admin:true})).body.error,'carrier_payment_required');
  const q=await f.call('POST','/api/admin/pc-shop/shipping-quotes/'+id,{source:'lalamove',itemTotal:300,measured:{kg:2,length:10,width:10,height:10}},{admin:true});
  assert.equal(q.status,200);
  const o=(await f.publish(id)).body.order;
  await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion});
  await f.patch(id,{issueInvoice:true,stockConfirmed:true});
  await f.patch(id,{paymentStatus:'paid'});
  assert.equal((await f.call('POST',url,{},{admin:true})).body.error,'carrier_approval_required');
  await Promise.all([f.call('POST',url,{approved:true},{admin:true}),f.call('POST',url,{approved:true},{admin:true})]);
  assert.equal(dispatches,1);
  assert.equal((await f.call('POST',url,{approved:true},{admin:true})).body.booking.id,'carrier-01');
  assert.equal(dispatches,1);
 }finally{f.close();}
});
test('only the owning customer can approve the current quote and approval does not issue an invoice',async()=>{
 const f=fixture();try{const id=(await f.create()).body.order.orderId;assert.equal((await f.decision(id,{action:'accept',quoteVersion:0})).body.error,'quote_not_ready');const o=(await f.publish(id)).body.order;assert.equal((await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion},{identity:{uid:'other'}})).status,404);assert.equal((await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion-1})).body.error,'quote_changed');assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true,customerApproval:'accepted'})).body.error,'customer_approval_required');const accepted=await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion,confirmedTotal:1});assert.equal(accepted.status,200);assert.equal(accepted.body.order.status,'quote-accepted');assert.equal(accepted.body.order.confirmedTotal,300);assert.equal(accepted.body.order.invoiceNo,'');assert.equal(accepted.body.order.paymentStatus,'not-ready');assert.equal((await f.call('GET','/api/pc-shop/orders',{}, {identity:{uid:'other'}})).body.orders.length,0);}finally{f.close();}
});
test('invoice requires customer approval and a fresh explicit admin stock check; payment and receipt follow the invoice',async()=>{
 const f=fixture();try{const id=(await f.create()).body.order.orderId,o=(await f.publish(id)).body.order;assert.equal((await f.patch(id,{paymentStatus:'paid'})).body.error,'invoice_not_ready');await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion});assert.equal((await f.patch(id,{issueInvoice:true})).body.error,'supplier_stock_required');const invoice=await f.patch(id,{issueInvoice:true,stockConfirmed:true});assert.equal(invoice.status,200);assert.match(invoice.body.order.invoiceNo,/^AZI-/);assert.equal(invoice.body.order.paymentStatus,'pending');assert.equal(invoice.body.order.confirmedTotal,300);assert.ok(f.saved.has('purchaseLogs/pcshop-'+id));const paid=await f.patch(id,{paymentStatus:'paid'});assert.equal(paid.status,200);assert.equal(paid.body.order.status,'payment-received');assert.match(paid.body.order.receiptNo,/^AZR-/);assert.equal((await f.decision(id,{action:'cancel'})).body.error,'request_closed');assert.equal((await f.patch(id,{confirmedItemTotal:1})).body.error,'invoice_locked');}finally{f.close();}
});
test('changing the quote total invalidates approval and stale decisions cannot approve the new amount',async()=>{
 const f=fixture();try{const id=(await f.create()).body.order.orderId,o=(await f.publish(id)).body.order;await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion});const changed=await f.patch(id,{confirmedItemTotal:350});assert.equal(changed.body.order.customerApproval,'pending');assert.equal(changed.body.order.priceConfirmed,false);assert.equal(changed.body.order.status,'quote-requested');assert.equal((await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion})).body.error,'quote_changed');assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true})).body.error,'customer_approval_required');}finally{f.close();}
});
test('expired or cancelled quotes cannot become payable and invalid amounts cannot alter the stored request',async()=>{
 const f=fixture();try{const id=(await f.create()).body.order.orderId,o=(await f.publish(id)).body.order;await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion});const row=f.row(id),later=row.quoteExpiresAtMs+1;assert.throws(()=>adminRequestPatch(row,{issueInvoice:true,stockConfirmed:true},later),e=>e.code==='quote_expired');assert.throws(()=>customerDecisionPatch({...row,status:'quote-ready'},row.uid,{action:'accept',quoteVersion:row.quoteVersion},later),e=>e.code==='quote_expired');assert.equal((await f.patch(id,{confirmedItemTotal:-1})).body.error,'invalid_amount');assert.equal(f.row(id).confirmedTotal,300);await f.decision(id,{action:'cancel'});assert.equal((await f.publish(id)).body.error,'request_closed');}finally{f.close();}
});
test('concurrent customer approval and admin price change cannot leave approval attached to the wrong quote',async()=>{
 const f=fixture();try{const id=(await f.create()).body.order.orderId,o=(await f.publish(id)).body.order;await Promise.all([f.decision(id,{action:'accept',quoteVersion:o.quoteVersion}),f.patch(id,{confirmedItemTotal:400})]);const row=f.row(id);assert.equal(row.customerApproval,'pending');assert.ok(row.quoteVersion>o.quoteVersion);assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true})).body.error,'customer_approval_required');}finally{f.close();}
});
test('decline is saved without an invoice and admin cannot fulfil an unpaid request',async()=>{
 const f=fixture();try{const id=(await f.create()).body.order.orderId,o=(await f.publish(id)).body.order;const declined=await f.decision(id,{action:'decline',quoteVersion:o.quoteVersion});assert.equal(declined.body.order.status,'quote-declined');assert.equal(declined.body.order.invoiceNo,'');assert.equal((await f.patch(id,{fulfillmentStatus:'shipped'})).body.error,'payment_required');assert.equal((await f.call('PATCH','/api/admin/pc-shop/orders/'+id,{publishQuote:true})).status,403);}finally{f.close();}
});
test('an admin-cancelled approved request cannot be converted into a payable invoice',async()=>{
 const f=fixture();try{const id=(await f.create()).body.order.orderId,o=(await f.publish(id)).body.order;await f.decision(id,{action:'accept',quoteVersion:o.quoteVersion});assert.equal((await f.patch(id,{paymentStatus:'cancelled'})).status,200);assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true})).body.error,'request_closed');assert.equal(f.row(id).invoiceNo,'');}finally{f.close();}
});
test('historical paid orders keep their original invoice, receipt, total and workflow',async()=>{
 const f=fixture();try{const id='AZO-2025-000001';f.saved.set('pcShopOrders/'+id,{orderId:id,uid:'customer-1',intent:'checkout',status:'payment-received',paymentStatus:'paid',fulfillmentStatus:'order-received',priceConfirmed:true,shippingConfirmationRequired:false,shippingMethod:'Pickup at AZOBSS',confirmedItemTotal:120,confirmedTotal:120,referenceSubtotal:120,invoiceNo:'AZI-2025-000001',receiptNo:'AZR-2025-000001',items:[],createdAtMs:1});const r=await f.patch(id,{fulfillmentStatus:'packed'});assert.equal(r.status,200);assert.equal(r.body.order.requestOnly,false);assert.equal(r.body.order.invoiceNo,'AZI-2025-000001');assert.equal(r.body.order.receiptNo,'AZR-2025-000001');assert.equal(r.body.order.confirmedTotal,120);assert.equal(r.body.order.status,'packed');}finally{f.close();}
});
test('cart requests defer address and payment until an item quote, then require approval of the delivery total',async()=>{
 const f=fixture();try{
  const created=await f.create({deferDelivery:true,customerAddress:'must not be stored',customerPhone:''});
  const id=created.body.order.orderId;
  assert.equal(created.body.order.deliveryDetailsPending,true);
  assert.equal(f.row(id).customerAddress,'');
  assert.equal((await f.decision(id,{action:'delivery-details',quoteVersion:0,shippingMethod:'Courier'})).status,409);
  const quote=(await f.patch(id,{publishQuote:true,stockConfirmed:true,confirmedItemTotal:300,shippingCharge:90})).body.order;
  assert.equal(quote.confirmedTotal,300);
  assert.equal(quote.canPay,false);
  assert.equal((await f.decision(id,{action:'accept',quoteVersion:quote.quoteVersion})).body.error,'delivery_details_required');
  assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true})).body.error,'delivery_details_required');
  const delivery={action:'delivery-details',quoteVersion:quote.quoteVersion,shippingMethod:'Courier',customerPhone:'0123456789',customerAddress:'12 Jalan Fixture, Batu Caves',deliveryPin:{latitude:3,longitude:101}};
  assert.equal((await f.decision(id,{...delivery,customerAddress:'short'})).status,400);
  assert.equal((await f.decision(id,delivery)).status,200);
  assert.equal((await f.decision(id,delivery)).status,200);
  assert.equal(f.row(id).priceConfirmed,false);
  assert.equal(f.row(id).shippingConfirmationRequired,true);
  assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true})).status,409);
  assert.equal((await f.call('POST','/api/admin/pc-shop/shipping-quotes/'+id,{source:'manual',vehicle:'car',confirmed:true,itemTotal:300,cost:30,roadKm:8,measured:{kg:2,length:25,width:20,height:10}},{admin:true})).status,200);
  const final=(await f.publish(id)).body.order;
  assert.equal(final.confirmedTotal,330);
  assert.equal((await f.decision(id,{action:'accept',quoteVersion:quote.quoteVersion})).status,409);
  assert.equal((await f.decision(id,{action:'accept',quoteVersion:final.quoteVersion})).status,200);
  assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true})).body.order.canPay,true);
 }finally{f.close();}
});
test('a customer can proceed from an item quote with free self pickup',async()=>{
 const f=fixture();try{
  const id=(await f.create({deferDelivery:true})).body.order.orderId;
  const quote=(await f.publish(id)).body.order;
  const details={action:'delivery-details',quoteVersion:quote.quoteVersion,shippingMethod:'Pickup at AZOBSS',customerPhone:'0123456789',pickupRequestedSlot:'2026-12-12T14:30'};
  assert.equal((await f.decision(id,{...details,pickupRequestedSlot:''})).status,400);
  const accepted=(await f.decision(id,details)).body.order;
  assert.equal(accepted.status,'quote-accepted');
  assert.equal(accepted.delivery.charge,0);
  assert.equal(accepted.delivery.pickupRequestedSlot,details.pickupRequestedSlot);
  assert.equal(accepted.canPay,false);
  assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true})).body.order.canPay,true);
 }finally{f.close();}
});
test('fixed car rate lets a customer see the quote, accept once and receive an invoice after the final stock check',async()=>{
 const f=fixture();
 try{
  const id=(await f.create({deferDelivery:true})).body.order.orderId;
  const first=await f.patch(id,{publishQuote:true,stockConfirmed:true,confirmedItemTotal:300,deliveryVehicle:'car',shippingCharge:1,expectedQuoteVersion:0});
  assert.equal(first.status,200,JSON.stringify(first.body));
  const quote=first.body.order;
  assert.deepEqual(quote.fixedDeliveryOffer,{vehicle:'car',charge:25});
  assert.equal(quote.canPay,false);
  const doc=await f.call('GET','/api/pc-shop/orders/'+id+'/documents/quote');
  assert.equal(doc.status,200);
  assert.match(doc.body.document.pdf.notes,/RM25\.00/);
  assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true})).body.error,'delivery_details_required');
  const details={action:'delivery-details',quoteVersion:quote.quoteVersion,shippingMethod:'Courier',customerPhone:'0123456789',customerAddress:'12 Jalan Fixture, Batu Caves'};
  assert.equal((await f.decision(id,{...details,acceptedTotal:301})).body.error,'delivery_total_changed');
  const accepted=(await f.decision(id,{...details,acceptedTotal:325})).body.order;
  assert.equal(accepted.status,'quote-accepted');
  assert.equal(accepted.confirmedTotal,325);
  assert.equal(accepted.shippingCharge,25);
  assert.equal(accepted.canPay,false);
  assert.equal((await f.decision(id,{...details,acceptedTotal:325})).status,200);
  assert.equal((await f.patch(id,{issueInvoice:true,stockConfirmed:true,expectedQuoteVersion:quote.quoteVersion-1})).body.error,'quote_changed');
  const invoice=await f.patch(id,{issueInvoice:true,stockConfirmed:true,shippingCharge:5,expectedQuoteVersion:quote.quoteVersion});
  assert.equal(invoice.status,200,JSON.stringify(invoice.body));
  assert.equal(invoice.body.order.confirmedTotal,325);
  assert.equal(invoice.body.order.canPay,true);
 }finally{f.close();}
});
test('fixed rates use server settings and block a motor when a known parcel needs a larger vehicle',async()=>{
 const f=fixture();
 try{
  const id=(await f.create({deferDelivery:true})).body.order.orderId;
  const sku=f.row(id).items[0].productId;
  f.saved.set('pcShopPackages/'+sku,{kg:5,length:45,width:30,height:10});
  assert.equal((await f.patch(id,{publishQuote:true,stockConfirmed:true,confirmedItemTotal:300,deliveryVehicle:'motorcycle'})).body.error,'packing_required');
  f.saved.set('settings/pcShopDelivery',{fixedDelivery:{motorcycle:999,car:32,van:72}});
  const van=(await f.patch(id,{publishQuote:true,stockConfirmed:true,confirmedItemTotal:300,deliveryVehicle:'van'})).body.order;
  assert.deepEqual(van.fixedDeliveryOffer,{vehicle:'van',charge:72});
  f.saved.delete('pcShopPackages/'+sku);
  const motor=(await f.patch(id,{publishQuote:true,stockConfirmed:true,confirmedItemTotal:300,deliveryVehicle:'motorcycle'})).body.order;
  assert.deepEqual(motor.fixedDeliveryOffer,{vehicle:'motorcycle',charge:10});
  const pickup=(await f.decision(id,{action:'delivery-details',quoteVersion:motor.quoteVersion,shippingMethod:'Pickup at AZOBSS',customerPhone:'0123456789',pickupRequestedSlot:'2026-12-12T14:30'})).body.order;
  assert.equal(pickup.confirmedTotal,300);
  assert.equal(pickup.delivery.charge,0);
 }finally{f.close();}
});
test('CHIP checkout issues one invoice after one stock review and sends pickup notice only when ready',async()=>{
 const f=fixture();
 try{
  const creation=await f.createCurrent({checkoutContact:{firstName:'Nur',email:'buyer@example.invalid'}});
  assert.equal(creation.status,201,JSON.stringify(creation.body));
  const id=creation.body.order.orderId;
  assert.equal(creation.body.order.chipOnly,true);
  assert.equal(creation.body.order.canPay,false);
  const published=(await f.publish(id)).body.order;
  const pay={action:'accept-pay',quoteVersion:published.quoteVersion,acceptedTotal:300};
  assert.equal((await f.decision(id,pay,{identity:{uid:'other'}})).status,404);
  assert.equal((await f.decision(id,{...pay,acceptedTotal:1})).body.error,'checkout_total_changed');
  assert.equal(f.row(id).invoiceNo,'');
  const [first,retry]=await Promise.all([f.decision(id,pay),f.decision(id,pay)]);
  assert.equal(first.status,200,JSON.stringify(first.body));
  const invoice=first.body.order;
  assert.equal(retry.body.order.invoiceNo,invoice.invoiceNo);
  assert.equal(invoice.invoiceExpiresAtMs,published.quoteExpiresAtMs);
  assert.equal(invoice.stockCheckedAtMs,published.stockCheckedAtMs);
  assert.equal(invoice.paymentMethod,'chip');
  assert.equal(invoice.canPay,true);
  assert.equal((await f.patch(id,{paymentStatus:'paid'})).body.error,'chip_verification_required');
  assert.equal((await f.call('POST','/api/pc-shop/orders/'+id+'/payment-report',{reference:'FAKE'})).body.error,'chip_only');
  assert.equal((await f.patch(id,{fulfillmentStatus:'ready-for-pickup'})).body.error,'payment_required');
  const payment={pcOrderId:id,pcInvoiceNo:invoice.invoiceNo,pcInvoiceVersion:invoice.invoiceVersion,
    user:{uid:'customer-1'},amountSen:30000,orderId:'fixture-payment'};
  assert.ok((await f.recordPayment({...payment,amountSen:1},'chip','CHIP-REF')).issue);
  assert.equal(f.row(id).receiptNo,'');
  const paid=await f.recordPayment(payment,'chip','CHIP-REF');
  const repeated=await f.recordPayment(payment,'chip','CHIP-REF');
  assert.equal(repeated.row.receiptNo,paid.row.receiptNo);
  assert.match((await f.call('GET','/api/pc-shop/notifications')).body.items[0].body,/Kami akan maklumkan/);
  await f.patch(id,{fulfillmentStatus:'ready-for-pickup'});
  const notice=(await f.call('GET','/api/pc-shop/notifications')).body.items[0];
  assert.equal(notice.kind,'tracking');
  assert.equal(notice.title,'Pesanan sedia diambil');
  assert.match(notice.body,/telah tiba dan kini sedia diambil di kedai AZOBSS/);
 }finally{f.close();}
});

test('parts use trusted variant pricing and the courier estimate stays separate from dispatch time',async()=>{
 const f=fixture();
 try{
  const create=await f.createCurrent({shippingMethod:'Courier',customerAddress:'16 Jalan Fixtur',
    checkoutContact:{firstName:'Nur',email:'buyer@example.invalid',city:'Gombak',state:'Selangor',postcode:'68100'},
    items:[{productId:'ITPART-known-adapter',qty:2,name:'forged name',unitPrice:1}]});
  assert.equal(create.status,201,JSON.stringify(create.body));
  const id=create.body.order.orderId;
  assert.equal(create.body.order.items[0].name,'Trusted fixture adapter');
  assert.equal(create.body.order.referenceSubtotal,240);
  const input={publishQuote:true,stockConfirmed:true,confirmedItemTotal:240,deliveryVehicle:'car',
    dispatchBusinessDays:'2-4',courierBusinessDays:'1–3'};
  assert.equal((await f.patch(id,{...input,courierBusinessDays:'9–2'})).body.error,'invalid_delivery_estimate');
  const quote=(await f.patch(id,input)).body.order;
  assert.equal(quote.confirmedTotal,265);
  const pay={action:'accept-pay',quoteVersion:quote.quoteVersion,acceptedTotal:265};
  assert.equal((await f.decision(id,{...pay,quoteVersion:quote.quoteVersion-1})).body.error,'quote_changed');
  const invoice=(await f.decision(id,pay)).body.order;
  assert.ok(invoice.invoiceNo);
  await f.recordPayment({pcOrderId:id,pcInvoiceNo:invoice.invoiceNo,pcInvoiceVersion:invoice.invoiceVersion,
    user:{uid:'customer-1'},amountSen:26500,orderId:'courier-payment'},'chip','CHIP-REF');
  const paid=(await f.call('GET','/api/pc-shop/orders/'+id)).body.order;
  assert.match(paid.fulfillmentMessage,/2–4 hari bekerja selepas bayaran disahkan/);
  assert.match(paid.fulfillmentMessage,/1–3 hari bekerja selepas diserahkan kepada kurier/);
  await f.patch(id,{fulfillmentStatus:'shipped',courier:'Fixture Courier',trackingNumber:'TRACK-123'});
  const shipment=(await f.call('GET','/api/pc-shop/notifications')).body.items[0];
  assert.match(shipment.body,/diserahkan kepada Fixture Courier/);
  assert.match(shipment.body,/1–3 hari bekerja/);
 }finally{f.close();}
});

test('direct CHIP checkout invoices snapshot items at the server total and handles concurrent retries and verified receipts',async()=>{
 const f=fixture();try{
  const items=[{productId:'fixture-hardware',qty:1,unitPrice:1},{productId:'ITPART-known-adapter',qty:1,unitPrice:1}];
  const estimate=await f.createCurrent({action:'price-checkout',items});
  assert.equal(estimate.status,200);
  assert.ok(estimate.body.subtotal>120);
  assert.equal(estimate.body.delivery.shippingCharge,25);
  assert.equal(estimate.body.items[1].confirmedUnitPrice,120);
  assert.equal([...f.saved.keys()].filter(k=>k.startsWith('pcShopOrders/')).length,0);
  const checkout={action:'pay-now',items,shippingMethod:'Courier',checkoutKey:'cc3c7d30-2b37-4d60-b170-4cf985a1a1a3',
    customerAddress:'1 Fixture Street',checkoutContact:{firstName:'Fixture',email:'fixture@example.invalid',city:'Batu Caves',state:'Selangor',postcode:'68100'}};
  assert.equal((await f.createCurrent({...checkout,acceptedTotal:1})).body.error,'checkout_total_changed');
  const total=estimate.body.subtotal+25;
  const [first,retry]=await Promise.all([f.createCurrent({...checkout,acceptedTotal:total}),f.createCurrent({...checkout,acceptedTotal:total})]);
  assert.deepEqual([first.status,retry.status],[201,200]);
  const order=first.body.order,id=order.orderId;
  assert.equal(retry.body.order.orderId,id);
  assert.equal(order.directCheckout,true);
  assert.equal(order.stockConfirmed,false);
  assert.equal(order.invoiceIssued,true);
  assert.equal(order.quoteNo,'');
  assert.equal(order.canPay,true);
  assert.equal(order.chipOnly,true);
  assert.equal(order.confirmedTotal,total);
  assert.equal(order.receiptAvailable,false);
  assert.equal(f.saved.get('purchaseLogs/pcshop-'+id).status,'pending');
  assert.equal((await f.createCurrent({...checkout,acceptedTotal:total,customerAddress:'2 Fixture Street'})).body.error,'checkout_already_saved');
  assert.equal((await f.patch(id,{paymentStatus:'paid'})).body.error,'chip_verification_required');
  const payment={pcOrderId:id,pcInvoiceNo:order.invoiceNo,pcInvoiceVersion:1,amountSen:Math.round(total*100),user:{uid:'customer-1'},orderId:'mock-chip'};
  assert.ok((await f.recordPayment(payment,'stripe','ref')).issue);
  assert.ok((await f.recordPayment({...payment,amountSen:10},'chip','ref')).issue);
  const ledgerKey='purchaseLogs/pcshop-'+id;
  f.failLedger(true);
  await assert.rejects(f.recordPayment(payment,'chip','ref'),/fixture ledger unavailable/);
  assert.equal(f.row(id).paymentStatus,'pending');
  assert.equal(f.saved.get(ledgerKey).status,'pending');
  f.failLedger(false);
  const [paid,replayed]=await Promise.all([
    f.recordPayment({...payment,paymentFeeSen:163},'chip','ref'),
    f.recordPayment(payment,'chip','ref')
  ]);
  assert.equal(paid.row.paymentStatus,'paid');
  assert.equal(replayed.row.receiptNo,paid.row.receiptNo);
  assert.equal(replayed.row.paidAtMs,paid.row.paidAtMs);
  assert.ok((await f.recordPayment({...payment,orderId:'other-payment'},'chip','other-ref')).issue);
  assert.equal((await f.call('GET','/api/pc-shop/orders/'+id+'/documents/receipt')).body.document.total,total);
  const ledger=f.saved.get(ledgerKey);
  assert.equal(ledger.status,'paid');
  assert.equal(ledger.shippingMethod,'Courier');
  assert.equal(ledger.paymentFee,1.63);
  assert.equal(ledger.receiptNo,paid.row.receiptNo);
  assert.deepEqual([...f.saved.keys()].filter(key=>key.startsWith('purchaseLogs/')),[ledgerKey]);
  assert.deepEqual(f.fetches,[]);
 }finally{f.close();}
});

test('small parcels use one RM9 courier charge and new deliveries are limited to Peninsular Malaysia',async()=>{
 const thumbDrive={id:'fixture-usb',type:'hardware',name:'Fixture USB',category:'USB Flash Drives',brand:'Apacer',snapshotPrice:50,snapshotPriceClear:true};
 const f=fixture(undefined,undefined,[thumbDrive]);try{
  const items=[{productId:thumbDrive.id,qty:1}],price=items=>f.createCurrent({action:'price-checkout',items});
  const first=await price(items);
  assert.equal(first.status,200);
  assert.equal(first.body.delivery.pickup,true);
  assert.equal(first.body.delivery.shippingService,'parcel');
  assert.equal(first.body.delivery.shippingCharge,9);
  assert.equal(first.body.delivery.shippingParcels[0].tier,'small');
  assert.equal((await price([{...items[0],qty:3}])).body.delivery.shippingCharge,9);
  const larger=await price([{...items[0],qty:4}]);
  assert.equal(larger.body.delivery.shippingCharge,18);
  assert.equal(larger.body.delivery.shippingParcels.length,2);
  assert.equal((await price([...items,{productId:'fixture-hardware'}])).body.delivery.shippingCharge,25);
  f.saved.set('pcShopPackages/fixture-usb',{kg:0.6,length:14,width:9,height:3});
  assert.notEqual((await price(items)).body.delivery.shippingCharge,9);
  f.saved.set('pcShopPackages/fixture-usb',{kg:0.45,length:25,width:18,height:6});
  const oversizedSmall=(await price(items)).body.delivery;
  assert.equal(oversizedSmall.shippingCharge,25);
  assert.equal(oversizedSmall.shippingParcels[0].tier,'standard');
  f.saved.delete('pcShopPackages/fixture-usb');
  const cfg=(await f.call('GET','/api/pc-shop/shipping-settings')).body;
  assert.equal(cfg.shippingRegion,'peninsular-malaysia');
  assert.equal(cfg.parcelShippingCharge,9);
  const checkoutContact={firstName:'Fixture',email:'fixture@example.invalid',city:'Batu Caves',state:'Selangor',postcode:'68100'};
  const checkout={action:'pay-now',items,shippingMethod:'Courier',checkoutKey:'cc3c7d30-2b37-4d60-b170-4cf985a1a1a3',
    acceptedTotal:first.body.subtotal+9,customerAddress:'1 Fixture Street',checkoutContact};
  for(const [state,postcode] of [['Sabah','88450'],['Sarawak','93000'],['Labuan','87000'],['Selangor','88450'],['Selangor','93000'],['Selangor','87000']]){
   const declined=await f.createCurrent({...checkout,checkoutContact:{...checkoutContact,state,postcode}});
   assert.equal(declined.body.error,'checkout_delivery_region');
  }
  assert.equal([...f.saved.keys()].filter(key=>key.startsWith('pcShopOrders/')).length,0);
  assert.equal((await f.createCurrent({...checkout,acceptedTotal:first.body.subtotal+25})).body.error,'checkout_total_changed');
  const issued=await f.createCurrent(checkout);
  assert.equal(issued.status,201);
  const order=issued.body.order;
  assert.equal(order.confirmedTotal,checkout.acceptedTotal);
  assert.equal(order.shippingCharge,9);
  assert.equal(order.delivery.service,'parcel');
  assert.equal(order.delivery.vehicle,'');
  const payment={pcOrderId:order.orderId,pcInvoiceNo:order.invoiceNo,pcInvoiceVersion:1,amountSen:Math.round(checkout.acceptedTotal*100),user:{uid:'customer-1'},orderId:'mock-chip-parcel'};
  assert.equal((await f.recordPayment(payment,'chip','fixture')).row.paymentStatus,'paid');
  assert.equal((await f.call('GET','/api/pc-shop/orders/'+order.orderId+'/documents/receipt')).body.document.total,checkout.acceptedTotal);
 }finally{f.close();}
});

test('direct checkout saves only an opted-in courier address to the authenticated account',async()=>{
 const f=fixture();try{
  const savedAddressUrl='/api/pc-shop/saved-address';
  const items=[{productId:'ITPART-known-adapter',qty:1}];
  const {body:estimate}=await f.createCurrent({action:'price-checkout',items});
  const base={action:'pay-now',items,shippingMethod:'Courier',acceptedTotal:estimate.subtotal+estimate.delivery.shippingCharge,
    checkoutContact:{firstName:'Fixture',email:'fixture@example.invalid',city:'Batu Caves',state:'Selangor',postcode:'68100'}};
  const shipping={...base,customerAddress:'1 Fixture Street',checkoutKey:'188bcca1-2621-458b-a85a-1a71d4a0cb5c',saveShippingAddress:true};
  const get=(identity={uid:'customer-1'})=>f.call('GET',savedAddressUrl,{}, {identity});
  assert.equal((await get(null)).status,401);
  assert.equal((await get()).body.address,null);
  assert.equal((await f.createCurrent({...shipping,acceptedTotal:1})).status,409);
  assert.equal((await get()).body.address,null);
  assert.equal((await f.createCurrent({...shipping,checkoutContact:{...base.checkoutContact,postcode:'88000'}})).status,400);
  assert.equal((await get()).body.address,null);
  assert.equal((await f.createCurrent({...shipping,uid:'another-customer'})).status,201);
  const first={street:'1 Fixture Street',city:'Batu Caves',state:'Selangor',postcode:'68100'};
  assert.deepEqual((await get()).body.address,first);
  assert.equal((await get({uid:'another-customer'})).body.address,null);
  const second={...shipping,customerAddress:'2 Fixture Street',checkoutKey:'126621f2-d5c9-4cc7-82bc-06694f432efe'};
  assert.equal((await f.createCurrent({...second,saveShippingAddress:false})).status,201);
  assert.equal((await f.createCurrent({...second,shippingMethod:'Pickup at AZOBSS',acceptedTotal:estimate.subtotal,checkoutKey:'f8c1a651-67b8-40bc-a3d3-c638152719c5'})).status,201);
  assert.deepEqual((await get()).body.address,first);
  assert.equal((await f.createCurrent({...second,checkoutKey:'376aa538-0901-4abe-93ff-9cf7994c7249'})).status,201);
  assert.equal((await f.createCurrent(shipping)).status,200);
  assert.deepEqual((await get()).body.address,{...first,street:'2 Fixture Street'});
 }finally{f.close();}
});

test('direct CHIP checkout keeps pickup free and rejects an invalid delivery address',async()=>{
 const f=fixture();try{
  const items=[{productId:'ITPART-known-adapter'}],checkoutContact={firstName:'Fixture',email:'fixture@example.invalid'};
  const input={action:'pay-now',items,checkoutContact,acceptedTotal:120,checkoutKey:'17169eac-0abe-4bd4-abbd-afa22dbac7f7'};
  assert.equal((await f.createCurrent({...input,shippingMethod:'Courier'})).body.error,'checkout_address');
  const result=await f.createCurrent(input);
  assert.equal(result.status,201);
  assert.equal(result.body.order.shippingCharge,0);
  assert.equal(result.body.order.confirmedTotal,120);
  assert.ok(result.body.order.delivery.pickupLocation);
 }finally{f.close();}
});

test('checkout identifies all excluded lines and never issues an invoice for a hidden item',async()=>{
 const {publicProductId}=require('../assets/js/azobss-pc-model-v1537');
 const hidden=new Set(['fixture-hardware','ITPART-known-adapter']);
 const visibility={read:async()=>hidden,hidden:(item,state)=>state.has(item.productId||item.id)};
 const f=fixture(undefined,visibility);try{
  const items=[{productId:'fixture-hardware'},{productId:'ITPART-known-adapter'},{productId:'old-invalid-id'},{productId:'fixture-alt'}];
  const expected=[
   {productId:'fixture-hardware',reason:'hidden',alternativeModel:publicProductId('fixture-alt')},
   {productId:'ITPART-known-adapter',reason:'hidden',alternativeModel:''},
   {productId:'old-invalid-id',reason:'not-found',alternativeModel:''}
  ];
  for(const action of ['price-checkout','pay-now']){
   const request=await f.createCurrent({action,items});
   assert.equal(request.status,409);
   assert.equal(request.body.error,'checkout_items_unavailable');
   assert.deepEqual(request.body.unavailableItems,expected);
  }
  assert.equal([...f.saved.keys()].filter(k=>k.startsWith('pcShopOrders/')).length,0);
  const estimate=await f.createCurrent({action:'price-checkout',items:[items[3]]});
  assert.equal(estimate.status,200);
  assert.ok(estimate.body.subtotal>0);
 }finally{f.close();}
});


test('direct courier rates consolidate accessories, enforce the bulky minimum and use higher actual or volumetric weight',async()=>{
 const products=[['pc','Office PCs'],['usb','USB Flash Drives'],['kb','Keyboards'],['mouse','Mice']]
   .map(([id,category])=>({id:'parcel-'+id,type:'hardware',name:'Fixture '+category,category,brand:'Fixture',snapshotPrice:80,snapshotPriceClear:true}));
 const f=fixture(undefined,undefined,products);
 try{
  const items=products.map(({id})=>({productId:id,qty:1}));
  const [pc]=items;
  const price=async items=>{
   const result=await f.createCurrent({action:'price-checkout',items});
   assert.equal(result.status,200);
   return result.body;
  };
  const measure=(kg,length,width,height)=>f.saved.set('pcShopPackages/'+pc.productId,{kg,length,width,height});
  measure(2,25,20,20);
  const compact=(await price([pc])).delivery;
  assert.equal(compact.shippingCharge,60);
  assert.equal(compact.shippingParcels[0].tier,'large');
  f.saved.delete('pcShopPackages/'+pc.productId);
  const combined=(await price(items)).delivery;
  assert.equal(combined.shippingCharge,60);
  assert.equal(combined.shippingParcels.length,1);
  assert.equal(combined.shippingParcels[0].itemCount,4);
  assert.equal(combined.shippingParcels[0].billableKg,19);
  assert.equal(combined.shippingParcels[0].estimated,true);

  measure(21.2,52,44,30);
  const heavy=await price(items);
  assert.equal(heavy.delivery.shippingCharge,75);
  assert.equal(heavy.delivery.shippingParcels[0].extraCharge,15);
  assert.equal(heavy.delivery.shippingParcels[0].billableKg,23);
  measure(9,55,48,38);
  const bulky=await price(items);
  assert.equal(bulky.delivery.shippingCharge,90);
  assert.equal(bulky.delivery.shippingParcels[0].billableKg,26);

  const input={action:'pay-now',items,shippingMethod:'Courier',checkoutKey:'9ac9c6e6-ecda-4c2f-bcb0-f47aac16782c',
    customerAddress:'12 Jalan Contoh',checkoutContact:{firstName:'Fixture',email:'test@example.invalid',city:'Batu Caves',state:'Selangor',postcode:'68100'}};
  assert.equal((await f.createCurrent({...input,acceptedTotal:bulky.subtotal+60})).body.error,'checkout_total_changed');
  const paidAmount=bulky.subtotal+bulky.delivery.shippingCharge;
  const result=await f.createCurrent({...input,acceptedTotal:paidAmount});
  assert.equal(result.status,201);
  assert.equal(result.body.order.confirmedTotal,paidAmount);
  assert.deepEqual(f.row(result.body.order.orderId).delivery.parcels,bulky.delivery.shippingParcels);

  f.saved.delete('pcShopPackages/'+pc.productId);
  const split=(await price([{...pc,qty:2},...items.slice(1)])).delivery;
  assert.equal(split.shippingCharge,120);
  assert.deepEqual(split.shippingParcels.map(parcel=>parcel.tier),['large','large']);
  for(const sizes of [[31,52,44,30],[10,101,30,30]]){
   measure(...sizes);
   const {delivery}=await price([pc]);
   assert.equal(delivery.shippingCharge,null);
   assert.equal(delivery.shippingReason,'parcel-limit');
   assert.equal(delivery.parcelLimit.kind,sizes[0]===31?'weight':'size');
   assert.equal(delivery.parcelLimit.kg,sizes[0]===31?31:undefined);
   assert.equal(delivery.parcelLimit.maxKg,30);
   assert.equal(delivery.pickup,true);
  }
 }finally{f.close();}
});



test('sensitive gaming PCs and large monitors receive fixed checkout rates and can be paid without a quote',async()=>{
 const products=[
  {id:'sensitive-pc',name:'Fixture Gaming Desktop RTX 5070',category:'Desktops',snapshotPrice:3000},
  {id:'sensitive-monitor',name:'Fixture panel Monitor X32Q',category:'Monitor',specs:['Screen size: 31.5'],snapshotPrice:1000},
  {id:'regular-monitor',name:'Fixture 27-inch Monitor',category:'Monitor',snapshotPrice:600},
  {id:'sensitive-usb',name:'Fixture Pendrive',category:'USB Flash Drives',snapshotPrice:50},
  {id:'sensitive-keyboard',name:'Fixture Keyboard',category:'Keyboards',snapshotPrice:80},
 ].map(item=>({...item,type:'hardware',brand:'Fixture',snapshotPriceClear:true}));
 const f=fixture(undefined,undefined,products);
 try{
  const [pc,monitor,regular,usb,keyboard]=products.map(p=>({productId:p.id,qty:1}));
  const price=async items=>{
   const res=await f.createCurrent({action:'price-checkout',items});
   assert.equal(res.status,200);
   return res.body;
  };
  for(const item of [pc,monitor]){
   const {delivery}=await price([item]);
   assert.equal(delivery.shippingCharge,85);
   assert.equal(delivery.shippingParcels[0].tier,'sensitive');
  }
  assert.equal((await price([regular])).delivery.shippingCharge,60);
  assert.equal((await price([usb])).delivery.shippingCharge,9);
  const items=[pc,usb,keyboard];
  const combined=await price(items);
  assert.equal(combined.delivery.shippingCharge,85);
  assert.equal(combined.delivery.shippingParcels.length,1);
  assert.equal(combined.delivery.shippingParcels[0].itemCount,3);
  assert.equal((await price([pc,monitor])).delivery.shippingCharge,170);

  f.saved.set('pcShopPackages/'+pc.productId,{kg:21.2,length:52,width:44,height:30});
  const heavy=await price(items);
  const parcel=heavy.delivery.shippingParcels[0];
  assert.equal(parcel.billableKg,23);
  assert.equal(parcel.extraCharge,15);
  assert.equal(heavy.delivery.shippingCharge,100);
  const checkout={action:'pay-now',items,shippingMethod:'Courier',checkoutKey:'ebb6857d-aa61-43ad-9be2-e0a58443bbb2',
    customerAddress:'12 Jalan Contoh',checkoutContact:{firstName:'Fixture',email:'test@example.invalid',city:'Batu Caves',state:'Selangor',postcode:'68100'}};
  assert.equal((await f.createCurrent({...checkout,acceptedTotal:heavy.subtotal+85})).body.error,'checkout_total_changed');
  const result=await f.createCurrent({...checkout,acceptedTotal:heavy.subtotal+100});
  assert.equal(result.status,201);
  assert.equal(result.body.order.confirmedTotal,heavy.subtotal+100);
  assert.equal(result.body.order.shippingCharge,100);
  assert.equal(result.body.order.quoteNo,'');
  assert.equal(result.body.order.canPay,true);

  f.saved.set('pcShopPackages/'+pc.productId,{kg:31,length:52,width:44,height:30});
  const oversize=await price([pc]);
  assert.equal(oversize.delivery.shippingCharge,null);
  assert.equal(oversize.delivery.pickup,true);
 }finally{f.close();}
});



test('Mini PCs tagged desktop use compact parcels, with a sensitive monitor in its own carton',()=>{
 const {checkoutParcelRate,FIXED_DELIVERY}=require('../lib/azobss-tech-delivery');
 const monitor={productId:'monitor',category:'Monitor',specs:['Screen size: 32'],qty:1};
 const mini={productId:'mini',category:'Mini PCs',itemType:'desktop',name:'ASUS NUC 13 PRO',qty:1};
 const usb={productId:'usb',category:'USB OTG Drives',qty:2};
 for(const packages of [{},{monitor:{kg:14.2,length:82.8,width:50.9,height:14.2}}]){
  const quote=checkoutParcelRate([monitor,mini,usb],packages,FIXED_DELIVERY);
  assert.equal(quote.charge,110);
  assert.deepEqual(quote.parcels.map(({tier,itemCount,charge})=>[tier,itemCount,charge]),
   [['sensitive',1,85],['standard',3,25]]);
  assert.equal(quote.parcels[1].kg,2.8);
 }
});

test('checkout automatically discounts eligible Peninsular shipping up to RM85 within its verified margin budget',async()=>{
 const products=[
  {id:'discount-monitor',name:'Fixture monitor 32-inch',category:'Monitor',snapshotPrice:2950,snapshotSellingPrice:3348},
  {id:'discount-mini',name:'Fixture ASUS NUC Mini PC',category:'Mini PCs',type:'desktop',snapshotPrice:2500,snapshotSellingPrice:2872},
  {id:'discount-usb',name:'Fixture pendrive',category:'USB OTG Drives',snapshotPrice:55,snapshotSellingPrice:84},
  {id:'discount-full',name:'Fixture 32-inch Monitor',category:'Monitor',snapshotPrice:4400,snapshotSellingPrice:5000},
  {id:'discount-partial',name:'Fixture 32-inch Monitor',category:'Monitor',snapshotPrice:4825,snapshotSellingPrice:5000},
  {id:'discount-no-margin',name:'Fixture 32-inch Monitor',category:'Monitor',snapshotPrice:4880,snapshotSellingPrice:5000},
  {id:'discount-no-cost',name:'Fixture 32-inch Monitor',category:'Monitor',snapshotPrice:0,snapshotSellingPrice:5000},
  {id:'discount-below',name:'Fixture 32-inch Monitor',category:'Monitor',snapshotPrice:4400,snapshotSellingPrice:4999.99},
 ].map(p=>({type:'hardware',brand:'Fixture',sourceProvider:'viewnet-pdf',snapshotPriceClear:true,...p}));
 const f=fixture(undefined,undefined,products);
 try{
  const line=(productId,qty=1)=>({productId,qty});
  const price=async items=>{
   const result=await f.createCurrent({action:'price-checkout',items});
   assert.equal(result.status,200);
   return result.body;
  };
  const items=[line('discount-monitor'),line('discount-mini'),line('discount-usb',2)];
  const estimate=await price(items);
  assert.equal(estimate.subtotal,6388);
  assert.equal(estimate.delivery.shippingCharge,25);
  assert.equal(estimate.delivery.shippingDiscount,85);
  assert.equal(estimate.delivery.shippingParcels.reduce((sum,p)=>sum+p.charge,0),110);
  assert.equal(estimate.items[0].unitCost,undefined);

  for(const [id,charge,discount] of [['full',0,85],['partial',41.7,43.3],['no-margin',85,undefined],['no-cost',85,undefined],['below',85,undefined]]){
   const quote=await price([line('discount-'+id)]);
   assert.equal(quote.delivery.shippingCharge,charge,id);
   assert.equal(quote.delivery.shippingDiscount,discount,id);
  }
  const checkout={action:'pay-now',items,shippingMethod:'Courier',checkoutKey:'6fb80158-c92a-4e89-9fa9-7365f3f70749',
    customerAddress:'12 Jalan Contoh',checkoutContact:{firstName:'Fixture',email:'test@example.invalid',city:'Batu Caves',state:'Selangor',postcode:'68100'}};
  assert.equal((await f.createCurrent({...checkout,shippingDiscount:110,acceptedTotal:6388})).body.error,'checkout_total_changed');
  const [placed,retry]=await Promise.all([f.createCurrent({...checkout,acceptedTotal:6413}),f.createCurrent({...checkout,acceptedTotal:6413})]);
  assert.deepEqual([placed.status,retry.status],[201,200]);
  const order=placed.body.order;
  assert.equal(order.orderId,retry.body.order.orderId);
  assert.equal(order.shippingCharge,25);
  assert.equal(order.delivery.subsidy,85);
  assert.equal(order.confirmedTotal,6413);
  const invoice=await f.call('GET','/api/pc-shop/orders/'+order.orderId+'/documents/invoice');
  assert.equal(invoice.body.document.shippingCharge,25);
  assert.equal(invoice.body.document.total,6413);
  const payment={pcOrderId:order.orderId,pcInvoiceNo:order.invoiceNo,pcInvoiceVersion:1,amountSen:641300,user:{uid:'customer-1'},orderId:'mock-chip-discount'};
  assert.equal((await f.recordPayment(payment,'chip','fixture')).row.paymentStatus,'paid');
  assert.equal((await f.call('GET','/api/pc-shop/orders/'+order.orderId+'/documents/receipt')).body.document.total,6413);
  const pickup=await f.createCurrent({...checkout,shippingMethod:'Pickup at AZOBSS',checkoutKey:'62f42b21-b0db-45b7-99c1-88791fe5b627',acceptedTotal:6388});
  assert.equal(pickup.status,201);
  assert.equal(pickup.body.order.shippingCharge,0);
  assert.equal(pickup.body.order.delivery.subsidy,0);
 }finally{f.close();}
});


test('parcel limit reports the rejected item, not a failed combination or the total cart',()=>{
 const {checkoutParcelRate,FIXED_DELIVERY}=require('../lib/azobss-tech-delivery');
 const limits=[];
 function price(kg,qty=1,dimensions=[40,35,30]){
   const [length,width,height]=dimensions;
   return checkoutParcelRate([{category:'Printer',productId:'x',qty}],{x:{kg,length,width,height}},FIXED_DELIVERY,d=>limits.push(d));
 }
 assert.equal(price(30).charge,110);
 assert.equal(price(19,2).parcels.length,2);
 assert.deepEqual(limits,[]);
 assert.equal(price(30.01),null);
 assert.deepEqual(limits.pop(),{kind:'weight',kg:30.01,maxKg:30,estimated:false});
 assert.equal(price(12,1,[80,50,40]),null);
 assert.deepEqual(limits.pop(),{kind:'volumetric',kg:32,maxKg:30,estimated:false});
});
test('parcel message distinguishes actual weight, volume, size and older servers',()=>{
 const src=require('node:fs').readFileSync(require.resolve('../assets/js/azobss-pc-shop-v1487.js'),'utf8');
 const message=require('node:vm').runInNewContext('('+src.slice(src.indexOf('function parcelLimitMessage('),src.indexOf('function openDeliveryCheckout('))+')');
 const info=(kind,kg,pickup=true)=>message({pickup,parcelLimit:{kind,kg,maxKg:30}});
 assert.equal(info('weight',31),'Parcel weight of 31 kg exceeds the courier limit of 30 kg. Choose Pickup at AZOBSS.');
 assert.match(info('weight',30.01),/30[.]01 kg/);
 assert.doesNotMatch(info('weight',31,false),/Pickup/);
 assert.match(info('volumetric',32),/Volumetric weight of 32 kg/);
 assert.doesNotMatch(info('size'),/kg/);
 assert.match(message({pickup:true}),/weight or size/);
});

function parcelExample(specs,rates){
 const D=require('../lib/azobss-tech-delivery'),boxes={};
 const items=specs.map(([kg,qty=1,category='Equipment',length=35,width=25,height=10],i)=>{
   boxes[i]={kg,length,width,height};
   return {productId:String(i),category,qty};
 });
 return D.checkoutParcelRate(items,boxes,rates||D.FIXED_DELIVERY);
}

test('38 kg uses 18 and 20 kg instead of the first stack that fits',()=>{
 for(const weights of [[18,12,8],[8,18,12],[12,8,18]]){
   const q=parcelExample(weights.map(w=>[w]));
   assert.equal(q.charge,120);
   assert.deepEqual(q.parcels.map(p=>[p.kg,p.itemCount,p.charge]),[[18,1,60],[20,2,60]]);
 }
});
test('split baskets keep quantities and round each parcel independently',()=>{
 for(const [specs,total,kg] of [[[[16],[15]],120,[16,15]],[[[14,3],[2]],160,[28,16]],[[[21.2,2],[18.4]],200,[22,22,19]]]){
   const q=parcelExample(specs);
   assert.equal(q.charge,total);
   assert.deepEqual(q.parcels.map(p=>p.billableKg),kg);
   assert.equal(q.parcels.reduce((n,p)=>n+p.itemCount,0),specs.reduce((n,[,qty=1])=>n+qty,0));
 }
});
test('optimizer respects sensitive displays, bulky pairs and volumetric limits',()=>{
 const q=parcelExample([[4,1,'Monitors',80,40,10],[2,1],[3,2,'Printers']]);
 assert.equal(q.parcels.length,3);
 assert.equal(q.parcels.find(p=>p.tier==='sensitive').itemCount,1);
 const oversized=parcelExample([[2,2,'Equipment',60,50,30]]);
 assert.deepEqual(oversized.parcels.map(p=>p.billableKg),[18,18]);
 assert.equal(parcelExample([[1],[31]]),null);
});
test('cheaper groups reflect configured rates and dimensions rather than mass alone',()=>{
 assert.equal(parcelExample([[18],[12],[8]],{van:65,car:25}).charge,130);
 const q=parcelExample([[18],[12],[8,1,'Equipment',60,50,30]]);
 assert.equal(q.parcels.every(p=>p.billableKg<=30),true);
 assert.equal(q.charge,140);
});
test('repeated small units and large orders keep stable costs and counts',()=>{
 for(const n of [25,132]){
   const a=parcelExample([[0.25,n,'USB flash drives',10,8,2]]);
   assert.deepEqual(a,parcelExample([[0.25,n,'USB flash drives',10,8,2]]));
   assert.equal(a.parcels.reduce((sum,p)=>sum+p.itemCount,0),n);
   assert(a.parcels.every(p=>p.billableKg<=30));
 }
});

test('splitting accessories can cost less than a single standard parcel',()=>{
 const q=parcelExample([[0.2,3,'USB flash drives',12,10,2]]);
 assert.equal(q.charge,18);
 assert.deepEqual(q.parcels.map(p=>p.charge),[9,9]);
});

test('large mixed cart retains all quantities when counts exceed safe numeric key space',()=>{
 const specs=Array.from({length:24},(_,i)=>[.07+i/100,i<8?6:5,['Mice','SSD','Memory cards','USB flash drives','RAM','Cables'][i%6],12+i%6,8+i%3,1+i%4]);
 assert(specs.reduce((p,s)=>p*(s[1]+1),1)>Number.MAX_SAFE_INTEGER);
 const q=parcelExample(specs);
 assert.equal(q.charge,171);
 assert.equal(q.parcels.length,9);
 assert.equal(q.parcels.reduce((n,p)=>n+p.itemCount,0),128);
});
test('full cart of individually packed bulky items retains sensitive rates and limits',()=>{
 const specs=Array.from({length:24},(_,i)=>[6+i/2,20,['Printers','Chassis','UPS','Interactive displays'][i%4],48,36,18]);
 const q=parcelExample(specs);
 assert.equal(q.parcels.length,480);
 assert.equal(q.charge,31800);
 assert.equal(q.parcels.filter(p=>p.tier==='sensitive').length,120);
 assert.equal(parcelExample([...specs,[31,1,'Printers']]),null);
});
