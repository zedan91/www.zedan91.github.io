const test=require('node:test'),assert=require('node:assert/strict');
const {orderModel,sourceId,recipientModel,parcelModel,senderModel,shippingRoute,createPdf}=require('../lib/azobss-shipping-labels.cjs');
const pdfkit=require('pdfkit');
const recipient={name:'Test Customer',phone:'0195551234',address:'10 Jalan Test, 68100 Batu Caves, Selangor, Malaysia'};
const pc={orderId:'PC-1',paymentStatus:'paid',status:'paid',shippingMethod:'Courier',customerName:recipient.name,customerPhone:recipient.phone,customerAddress:recipient.address,items:[{name:'Gaming PC',qty:1}]};
const manual={source:'admin-manual-sale',status:'paid',customerName:recipient.name,customerPhone:recipient.phone,customerAddress:recipient.address,items:[{name:'SSD 1TB',qty:1,category:'computer-it'},{name:'Installation service',qty:1,category:'computer-it'},{name:'Software licence',qty:1,category:'software'}]};
test('only paid physical shipments are eligible, including manual hardware and excluding pickup/digital',()=>{
 assert.equal(orderModel('pc','PC-1',pc).recipient.name,recipient.name);
 assert.equal(orderModel('pc','PC-1',{...pc,shippingMethod:'Pickup at AZOBSS'}),null);
 assert.equal(orderModel('pc','PC-1',{...pc,paymentStatus:'pending'}),null);
 assert.equal(orderModel('pc','PC-1',{...pc,adminTrashed:true}),null);
 assert.equal(orderModel('manual','R-1',manual).items.length,1);
 assert.equal(orderModel('manual','R-1',{...manual,items:[{name:'CAD licence',qty:1,category:'software'}]}),null);
 assert.equal(orderModel('manual','R-1',{...manual,status:'pending',paymentStatus:'paid'}),null);
 assert.notEqual(sourceId('manual','PC-1'),sourceId('pc','PC-1'));
 assert.throws(()=>sourceId('pc','../../secret'));
});
test('validated labels use normalized sender details and unique parcel tracking',()=>{
 const sender=senderModel();assert.equal(sender.name,'AZOBSS ENTERPRISE');assert.match(sender.phone,/^\+60/);assert.ok(!/^Tingkat 1,/i.test(sender.address));
 assert.throws(()=>recipientModel({...recipient,phone:'123'}));
 assert.throws(()=>recipientModel({...recipient,address:'x'}));
 assert.throws(()=>parcelModel([{trackingNumber:'T1'}]));
 assert.throws(()=>parcelModel([{courier:'J&T',trackingNumber:'T1'},{courier:'J&T',trackingNumber:'t1'}]));
 assert.deepEqual(parcelModel([{courier:'J&T',trackingNumber:'T1',fragile:true}]),[{number:1,courier:'J&T',trackingNumber:'T1',fragile:true,consignmentType:'Parcel',courierPaymentType:'Paid By Me'}]);
});
test('admin endpoint refuses customers and API-secret-only identities before accessing records',async()=>{
 for(const identity of [{uid:'customer',isAdmin:false},{uid:'api-secret',isAdmin:true,authMethod:'api-secret'},null]){
  const result=await shippingRoute({method:'GET'},{},{pathname:'/api/admin/shipping-labels',parsed:{},getDb:()=>{throw Error('access denied');},adminIdentity:async()=>identity,send:(_r,status,body,type,headers)=>({status,body:JSON.parse(body),headers})});
  assert.equal(result.status,403);assert.match(result.headers['Cache-Control'],/no-store/);
 }
});
test('batch PDF has correct number of pages for A4, A5 and A6',async()=>{
 const record={sender:senderModel(),recipient,reference:'AZR-20261223-000001',parcels:[{number:1,courier:'J&T',trackingNumber:'TEST1',fragile:true},{number:2,courier:'GDEX',trackingNumber:'TEST2'}]};
 const records=[record,{...record,reference:'AZR-20261223-000002'}];
 for(const [paper,pages] of [['A4',1],['A5',2],['A6',4]]){
  const bytes=await createPdf(records,paper,pdfkit);const str=bytes.toString('latin1');
  assert.match(str,/^%PDF/);assert.equal((str.match(/\/Type \/Page\b/g)||[]).length,pages);
 }
});


test('shipping consignment defaults and explicit selections are validated server-side',()=>{
 assert.equal(recipientModel(recipient).addressType,'Home');
 assert.equal(recipientModel({...recipient,addressType:'Office'}).addressType,'Office');
 assert.equal(recipientModel({...recipient,addressType:'School'}).addressType,'School');
 assert.throws(()=>recipientModel({...recipient,addressType:'Warehouse'}),/address type/);
 assert.equal(parcelModel([{consignmentType:'Document',courierPaymentType:'Paid By Receiver'}])[0].consignmentType,'Document');
 assert.equal(parcelModel([{consignmentType:'Document',courierPaymentType:'Paid By Receiver'}])[0].courierPaymentType,'Paid By Receiver');
 assert.throws(()=>parcelModel([{consignmentType:'Unknown'}]),/consignment type/);
 assert.throws(()=>parcelModel([{courierPaymentType:'Unknown'}]),/courier payment type/);
});

test('legacy single parcel recovers missing sale contents, quantity and value without overwriting shipping information',()=>{
 const {completeItemsFromOrder}=require('../lib/azobss-shipping-labels.cjs');
 const order=orderModel('manual','legacy',{...manual,items:[{name:'Laptop A',qty:1,category:'computer-it',unitPrice:1300},{name:'Laptop B',qty:2,category:'physical',unitPrice:800},{name:'Installation service',qty:1,category:'computer-it',unitPrice:50}]});
 const parcel={number:1,trackingNumber:'',courier:'GDEX',weight:2.4,length:20,fragile:true,courierPaymentType:'Paid By Receiver'};
 const expected={...parcel,contents:'1 × Laptop A; 2 × Laptop B',quantity:3,value:2900};
 assert.deepEqual(completeItemsFromOrder([parcel],order),[expected]);
 assert.deepEqual(completeItemsFromOrder([{...parcel,quantity:3,value:2900}],order),[expected]);
 assert.ok(!Object.hasOwn(parcel,'contents'));
 const partial={...parcel,contents:'Laptop A',quantity:1};
 assert.deepEqual(completeItemsFromOrder([partial],order),[partial]);
 assert.deepEqual(completeItemsFromOrder([{...parcel,value:0}],order),[{...parcel,value:0}]);
 const split=[parcel,{...parcel,number:2}];assert.equal(completeItemsFromOrder(split,order),split);
 const shipped=[{...parcel,trackingNumber:'T1'}];assert.equal(completeItemsFromOrder(shipped,order),shipped);
 const unpriced={items:[{name:'Laptop A',qty:1,unitPrice:0}]};
 assert.deepEqual(completeItemsFromOrder([parcel],unpriced),[{...parcel,contents:'1 × Laptop A',quantity:1}]);
});

test('shipment handover status distinguishes saved labels, tracking, manual dispatch and fulfilment',()=>{
 const {shipmentStatus}=require('../lib/azobss-shipping-labels.cjs');
 const tracked={parcels:[{trackingNumber:'ASSIGNED-001'}]};
 assert.deepEqual(shipmentStatus(tracked),{state:'not-shipped',dispatchedAtMs:0,carrierStatus:''});
 assert.deepEqual(shipmentStatus({...tracked,dispatchedAtMs:123}),{state:'shipped',dispatchedAtMs:123,carrierStatus:''});
 assert.equal(shipmentStatus(tracked,'in-transit').state,'shipped');
 assert.equal(shipmentStatus(tracked,'delivered').state,'delivered');
 assert.equal(shipmentStatus(tracked,'packed').state,'not-shipped');
});
