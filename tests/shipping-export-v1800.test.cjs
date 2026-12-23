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
