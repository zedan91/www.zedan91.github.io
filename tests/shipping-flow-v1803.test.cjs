'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {publicTrackingParcels,trackingUrl,shareLink}=require('../lib/azobss-shipping-tracking.cjs');
const {parcelModel,orderModel}=require('../lib/azobss-shipping-labels.cjs');
const {filterParcels,rowsFor,exportFile}=require('../lib/azobss-shipping-export.cjs');
const carriers=['J&T Express','Pos Laju','Ninja Van','GDEX','EasyParcel','DHL eCommerce','GrabExpress','Lalamove','Other'];
test('customer tracking includes exact parcel references and safe courier pages only',()=>{
 const records=carriers.map((courier,index)=>({number:index+1,courier,trackingNumber:'REF-'+index,contents:'Private packing',value:100,weight:1,...(courier==='GrabExpress'?{trackingLink:'https://share.grab.com/test'}:courier==='Lalamove'?{trackingLink:'https://share.lalamove.com/test'}:{})}));
 const parcels=publicTrackingParcels({shippingLabelParcels:records});
 assert.deepEqual(parcels.map(p=>p.courier),carriers);
 assert.ok(parcels.slice(0,-1).every(p=>p.trackingUrl.startsWith('https://')));
 assert.equal(parcels.at(-1).trackingUrl,'');
 assert.ok(parcels.every(p=>!('contents'in p)&&!('value'in p)&&!('weight'in p)));
 assert.equal(publicTrackingParcels({courier:'GDEX',trackingNumber:'LEGACY'})[0].trackingUrl,trackingUrl({courier:'GDEX'}));
 assert.deepEqual(publicTrackingParcels({shippingLabelParcels:[],trackingNumber:'STALE'}),[]);
 assert.equal(shareLink('https://grab.com.example.test/path','GrabExpress'),'');
 assert.equal(shareLink('javascript:alert(1)','Lalamove'),'');
 assert.throws(()=>parcelModel([{courier:'GrabExpress',trackingNumber:'1',trackingLink:'https://evil.example/'}]),/official/);
 assert.equal(parcelModel([{courier:'Lalamove',trackingNumber:'1',trackingLink:'https://share.lalamove.com/test'}])[0].trackingLink,'https://share.lalamove.com/test');
});
test('parcel filter keeps parcel references and original piece count and skips already tracked items',async()=>{
 const sender={name:'Sender',phone:'01112345678',address:'1 Jalan Test, 68100 Batu Caves, Selangor, Malaysia'};
 const record={reference:'ORDER',sender,recipient:{...sender,name:'Receiver'},parcels:carriers.map((courier,index)=>({number:index+1,courier,trackingNumber:index===0?'EXISTING':'',contents:'Test product',quantity:1,value:25,weight:1}))};
 for(const courier of carriers.slice(1)){
  const filtered=filterParcels([record],'untracked:'+courier);
  assert.equal(filtered[0].parcels.length,1);
  const row=rowsFor(filtered)[0];assert.equal(row.courier,courier);assert.equal(row.parcelCount,9);assert.equal(row.parcelReference,'ORDER-'+(carriers.indexOf(courier)+1));
  const output=await exportFile([record],{profile:'manifest',format:'csv',parcelFilter:'untracked:'+courier});assert.ok(output.bytes.toString().includes(row.parcelReference));
 }
 assert.throws(()=>filterParcels([record],'untracked:J&T Express'),/No untracked/);
 assert.equal(filterParcels([record],'untracked')[0].parcels.length,8);
});
test('customer checkout delivery parcels become packing suggestions without inventing packed weights',()=>{
 const order=orderModel('pc','QA',{status:'payment-received',paymentStatus:'paid',shippingMethod:'Courier',customerName:'Customer',customerPhone:'01112345678',customerAddress:'1 Jalan Test, Batu Caves',delivery:{parcels:[{kg:2,itemCount:1,tier:'sensitive'},{kg:3,itemCount:2,tier:'standard'}]},items:[{name:'Test PC',qty:1,confirmedUnitPrice:100}]});
 assert.deepEqual(order.suggestedParcels,[{estimatedWeight:2,fragile:true,itemCount:1},{estimatedWeight:3,fragile:false,itemCount:2}]);
});
test('customer order document displays separate carrier links and escapes text',()=>{
 const window={};vm.runInNewContext(fs.readFileSync(require.resolve('../assets/js/azobss-pc-documents-v1541.js'),'utf8'),{window});
 const html=window.AZOBSSPcDocuments1541.details({orderId:'TEST',items:[],shippingMethod:'Courier',trackingParcels:[{number:1,trackingNumber:'<A>',courier:'GDEX',trackingUrl:'https://gdexpress.com/tracking/'},{number:2,trackingNumber:'B',courier:'Ninja Van',trackingUrl:'https://www.ninjavan.co/en-my/tracking'}]},'order');
 assert.match(html,/Parcel 1.*&lt;A&gt;.*gdexpress/);assert.match(html,/Parcel 2.*B.*ninjavan/);assert.doesNotMatch(html,/<A>/);
});

test('Lalamove official route CSV preserves guide row, one pickup and one contact per stop',async()=>{
 const ExcelJS=require('exceljs'),{Readable}=require('node:stream');
 const sender={name:'AZOBSS',phone:'+60112345678',address:'1 Jalan Test, 68100 Batu Caves, Selangor, Malaysia'};
 const recipient={name:'Customer',phone:'0123456789',address:'Batu Caves Temple, 68100 Batu Caves, Selangor, Malaysia'};
 const parcel={number:1,courier:'Lalamove',contents:'Test PC',quantity:1,value:100,weight:1,trackingNumber:''};
 const records=[{reference:'ROUTE-01',sender,recipient,parcels:[parcel,{...parcel,number:2}]}];
 const output=await exportFile(records,{profile:'lalamove',format:'csv'});
 const workbook=new ExcelJS.Workbook();await workbook.csv.read(Readable.from([output.bytes]),{map:String});
 const sheet=workbook.worksheets[0];
 assert.deepEqual(sheet.getRow(1).values.slice(1),['1. Address','2. Name','3. Phone','4. Block/floor']);
 assert.match(sheet.getCell('A2').value,/number and street name/);
 assert.equal(sheet.getCell('B3').value,'AZOBSS');assert.equal(sheet.getCell('B4').value,'Customer');assert.equal(sheet.getCell('C4').value,'0123456789');assert.equal(sheet.rowCount,4);
 await assert.rejects(exportFile(Array.from({length:20},(_,i)=>({...records[0],reference:'R'+i,recipient:{...recipient,name:'Customer '+i}})),{profile:'lalamove',format:'csv'}),/19 delivery stops/);
 await assert.rejects(exportFile([{...records[0],parcels:[{...parcel,trackingNumber:'SHIPPED'}]}],{profile:'lalamove',format:'csv'}),/tracking already exists/);
});
