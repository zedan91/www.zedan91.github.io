'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ExcelJS=require('exceljs');
const {addressParts,rowsFor,inspectTemplate,exportFile}=require('../lib/azobss-shipping-export.cjs');
const {orderModel,parcelModel}=require('../lib/azobss-shipping-labels.cjs');
const sender={name:'AZOBSS',phone:'+60112345678',address:'1 Jalan Ujian, 68100 Batu Caves, Selangor, Malaysia'};
const records=['A','B'].map((name,i)=>({reference:'Order-'+name,sender,recipient:{name:'Customer '+name,phone:'0112345678'+i,address:(i+1)+' Jalan Ujian, 01000 Kangar, Perlis, Malaysia'},parcels:[{number:1,contents:'PC '+name,quantity:1,value:2000+i,weight:3.25,courier:'J&T Express',trackingNumber:'TEST-'+name}]}));
test('bulk rows preserve recipient, parcel order and tracking, validate required measurements',()=>{
 const rows=rowsFor(records,{strict:true});
 assert.deepEqual(rows.map(r=>[r.receiverName,r.receiverPostcode,r.tracking,r.contents]),[['Customer A','01000','TEST-A','PC A'],['Customer B','01000','TEST-B','PC B']]);
 assert.throws(()=>rowsFor([{...records[0],parcels:[{...records[0].parcels[0],weight:''}]}],{strict:true}),/Weight/);
 assert.throws(()=>rowsFor([records[0],{...records[1],parcels:[{...records[1].parcels[0],trackingNumber:'TEST-A'}]}]),/Duplicate tracking/);
 assert.equal(addressParts('12 JALAN, 68100 BATU CAVES SELANGOR MALAYSIA').city,'BATU CAVES');
 assert.throws(()=>parcelModel([{weight:0}]),/Invalid weight/);
});
test('Excel and CSV export keep distinct recipients, text postcodes, numeric weights and safe text',async()=>{
 const file=await exportFile(records,{profile:'easyparcel',format:'xlsx'});
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(file.bytes);
 const sheet=workbook.worksheets[0],headers=sheet.getRow(1).values;
 assert.equal(sheet.rowCount,3);
 assert.equal(sheet.getRow(2).getCell(headers.indexOf('Receiver Postcode')).value,'01000');
 assert.equal(sheet.getRow(3).getCell(headers.indexOf('Receiver Name')).value,'Customer B');
 assert.equal(sheet.getRow(2).getCell(headers.indexOf('Weight (kg)')).value,3.25);
 const csv=await exportFile([{...records[0],recipient:{...records[0].recipient,name:'=1+1'}}],{format:'csv'});
 assert.match(csv.bytes.toString(),/"'=1\+1"/);
 const manifest=await exportFile(records,{profile:'manifest',format:'csv'});
 assert.match(manifest.bytes.toString(),/"\+60 11 234 5678"/);
 const manifestExcel=await exportFile(records,{profile:'manifest',format:'xlsx'});
 const manifestBook=new ExcelJS.Workbook();
 await manifestBook.xlsx.load(manifestExcel.bytes);
 const data=manifestBook.worksheets[0],cols=data.getRow(1).values;
 for(const [header,expected] of [['Sender Phone Number',sender.phone],['Receiver Phone Number',records[0].recipient.phone],['Receiver Postcode','01000']]){
  const cell=data.getRow(2).getCell(cols.indexOf(header));
  assert.equal(cell.value,expected);
  assert.equal(cell.type,ExcelJS.ValueType.String);
  assert.equal(cell.numFmt,'@');
 }
});
test('uploaded official-format template preserves header, other worksheet and custom mapping',async()=>{
 const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Bulk Upload');
 sheet.addRow(['Instructions']);sheet.addRow(['Recipient name','Phone number','Address 1','Postcode','Weight','Tracking number','Unused']);sheet.addRow(['Sample']);
 workbook.addWorksheet('Readme').addRow(['Keep this sheet']);
 const template={format:'xlsx',data:Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64'),sheet:0,headerRow:2};
 const inspected=await inspectTemplate(template);
 assert.deepEqual(inspected.columns.map(c=>c.field),['receiverName','receiverPhone','receiverAddress','receiverPostcode','weight','tracking','']);
 const output=await exportFile(records,{profile:'template',format:'xlsx',template,mapping:inspected.columns.map(c=>c.field)});
 const result=new ExcelJS.Workbook();await result.xlsx.load(output.bytes);
 assert.equal(result.getWorksheet('Readme').getCell('A1').value,'Keep this sheet');
 assert.deepEqual(result.worksheets[0].getRow(2).values,sheet.getRow(2).values);
 assert.equal(result.worksheets[0].getCell('A3').value,'Customer A');assert.equal(result.worksheets[0].getCell('F4').value,'TEST-B');
 assert.equal(result.worksheets[0].getCell('D4').value,'01000');
});
test('paid PC orders carry structured destination and suggested checkout parcel metadata',()=>{
 const order=orderModel('pc','p',{status:'paid',paymentStatus:'paid',shippingMethod:'Courier',customerName:'Customer A',customerPhone:'0112345678',customerAddress:'1 Jalan Ujian, 01000 Kangar, Perlis, Malaysia',shippingAddressParts:{postcode:'01000',city:'Kangar',state:'Perlis',country:'Malaysia'},shippingParcels:[{kg:3.25,tier:'sensitive'}],items:[{name:'PC',qty:1,confirmedUnitPrice:3000}]});
 assert.equal(order.recipient.postcode,'01000');assert.deepEqual(order.suggestedParcels,[{estimatedWeight:3.25,fragile:true}]);assert.equal(order.items[0].unitPrice,3000);
});

test('generic and mapped manifests include accurate address type, consignment and courier charge payer',async()=>{
 const one={...records[0],recipient:{...records[0].recipient,addressType:'School'},parcels:[{...records[0].parcels[0],consignmentType:'Document',courierPaymentType:'Paid By Receiver'}]};
 const [row]=rowsFor([one]);
 assert.equal(row.receiverAddressType,'School');
 assert.equal(row.consignmentType,'Document');
 assert.equal(row.courierPaymentType,'Paid By Receiver');
 assert.equal(row.payment,'Paid By Receiver');
 const csv=await exportFile([one],{profile:'manifest',format:'csv'});assert.match(csv.bytes.toString(),/"Receiver Address Type","Consignment Type","Courier Payment Type"/);assert.match(csv.bytes.toString(),/"School","Document","Paid By Receiver"/);
 const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('Counter');sheet.addRow(['Recipient Name','Phone Number','Address','Address Type','Parcel Type','Courier Payment Type']);
 const template={format:'xlsx',data:Buffer.from(await wb.xlsx.writeBuffer()).toString('base64'),sheet:0,headerRow:1};
 const info=await inspectTemplate(template);
 const mapping=info.columns.map(x=>x.field);assert.deepEqual(mapping,['receiverName','receiverPhone','receiverAddress','receiverAddressType','consignmentType','courierPaymentType']);
 const result=await exportFile([one],{profile:'template',format:'xlsx',template,mapping});const output=new ExcelJS.Workbook();await output.xlsx.load(result.bytes);
 assert.equal(output.worksheets[0].getCell('D2').value,'School');assert.equal(output.worksheets[0].getCell('E2').value,'Document');assert.equal(output.worksheets[0].getCell('F2').value,'Paid By Receiver');
 await assert.rejects(exportFile([one],{profile:'template',format:'xlsx',template,mapping:[...mapping.slice(0,5),'']}),/Map Courier Payment Type/);
});

test('domestic counter CSV contains only necessary fields and preserves separate parcels, local phone and postcode text',async()=>{
 const a={...records[0],sender:{...sender,phone:'+60 11-2345 6789'},recipient:{...records[0].recipient,phone:'0060 11-2345 6780',addressType:'Office'},parcels:[{...records[0].parcels[0],trackingNumber:'',weight:'',value:0,dangerousGoods:'no'},{...records[0].parcels[0],number:2,trackingNumber:'',weight:1.25,value:75,quantity:2,contents:'Cooling Fan',courierPaymentType:'Paid By Receiver',fragile:true,dangerousGoods:'yes'}]};
 const b={...records[1],parcels:[{...records[1].parcels[0],trackingNumber:''}]};
 const before=JSON.stringify([a,b]);
 const csv=await exportFile([a,b],{profile:'counter-csv',format:'csv'});
 const workbook=new ExcelJS.Workbook();await workbook.csv.read(require('node:stream').Readable.from([csv.bytes]),{map:String});
 const sheet=workbook.worksheets[0],head=sheet.getRow(1).values.slice(1),data=sheet.getRows(2,3).map(row=>Object.fromEntries(head.map((key,i)=>[key,row.getCell(i+1).text])));
 assert.equal(head.length,25);assert.equal(data.length,3);
 assert.deepEqual(data.map(r=>r['Parcel Reference']),['Order-A-1','Order-A-2','Order-B-1']);
 assert.deepEqual(data.map(r=>r['Receiver Name']),['Customer A','Customer A','Customer B']);
 assert.equal(data[0]['Sender Phone Number'],'01123456789');assert.equal(data[0]['Receiver Phone Number'],'01123456780');assert.equal(data[0]['Receiver Postcode'],'01000');
 assert.equal(data[0]['Sender Address'],'1 Jalan Ujian');assert.equal(data[0]['Receiver Address'],'1 Jalan Ujian');assert.equal(data[0]['Receiver City'],'Kangar');assert.equal(data[0]['Receiver State'],'Perlis');
 assert.equal(data[0]['Receiver Address Type'],'Office');assert.equal(data[0]['Item Value (RM)'],'0');assert.equal(data[0]['Weight (kg)'],'');
 assert.equal(data[1]['Item Name'],'Cooling Fan');assert.equal(data[1].Quantity,'2');assert.equal(data[1]['Weight (kg)'],'1.25');assert.equal(data[1]['Courier Payment Type'],'Paid By Receiver');assert.equal(data[1].Fragile,'Yes');assert.equal(data[1]['Dangerous Goods'],'Yes');
 for(const excluded of ['Sender Address 1','Receiver Address 2','Order Reference','Parcel Count','Receiver Email','Receiver Company','Tracking Number','Tracking URL','Currency','HS Code','Country of Origin','Payment Type'])assert.ok(!head.includes(excluded));
 assert.equal(JSON.stringify([a,b]),before);
 const filtered=await exportFile([a,b],{profile:'counter-csv',format:'csv',parcelFilter:'untracked:J&T Express'});assert.ok(filtered.bytes.toString().includes('Order-A-2'));
});
test('compact counter export rejects ineligible shipments and keeps phone digits as text in Excel',async()=>{
 const base={...records[0],parcels:[{...records[0].parcels[0],trackingNumber:''}]};
 const run=rows=>exportFile(rows,{profile:'counter-csv',format:'csv'});
 await assert.rejects(run([records[0]]),/tracking already exists/);
 await assert.rejects(run([{...base,recipient:{...base.recipient,country:'Singapore'}}]),/domestic Malaysia/);
 await assert.rejects(run([{...base,recipient:{...base.recipient,phone:'1234'}}]),/phone numbers/);
 await assert.rejects(run([{...base,recipient:{...base.recipient,postcode:'123'}}]),/postcodes/);
 await assert.rejects(run([{...base,parcels:[{...base.parcels[0],value:''}]}]),/Item Value/);
 await assert.rejects(run([base,base]),/unique parcel references/);
 const file=await exportFile([base],{profile:'counter-csv',format:'xlsx'});
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.load(file.bytes);
 const sheet=workbook.worksheets[0],headers=sheet.getRow(1).values;
 const senderPhone=sheet.getRow(2).getCell(headers.indexOf('Sender Phone Number'));
 const receiverPhone=sheet.getRow(2).getCell(headers.indexOf('Receiver Phone Number'));
 assert.equal(senderPhone.value,'0112345678');
 assert.equal(receiverPhone.value,base.recipient.phone);
 for(const cell of [senderPhone,receiverPhone]){
  assert.equal(cell.type,ExcelJS.ValueType.String);
  assert.equal(cell.numFmt,'@');
 }
});
