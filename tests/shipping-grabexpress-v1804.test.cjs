'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ExcelJS=require('exceljs');
const {exportFile}=require('../lib/azobss-shipping-export.cjs');

const sender={name:'AZOBSS ENTERPRISE',phone:'+60112345678',address:'Tingkat 1, 30-1B, Jalan Pinggiran 2/2, 68100 Batu Caves, Selangor, Malaysia'};
const recipient={name:'Customer A',phone:'0123456789',address:'Unit B-2-3, Jalan Test, 68100 Batu Caves, Selangor, Malaysia'};
const parcel={number:1,courier:'GrabExpress',contents:'Acer Aspire Lite 15 Laptop',quantity:1,value:1200,weight:2.3,length:31,width:24,height:8,fragile:true,dangerousGoods:'no',trackingNumber:''};
const record={reference:'ORDER-A',sender,recipient,parcels:[parcel]};
const exportGrab=(records,extra={})=>exportFile(records,{profile:'grabexpress',format:'xlsx',...extra});

test('GrabExpress exports official rows with exact contacts, original location details, size and references',async()=>{
 const second={...record,reference:'ORDER-B',recipient:{...recipient,name:'Customer B',phone:'+601198765432',address:'KLCC Suria, Jalan Ampang, 50088 Kuala Lumpur, Malaysia'},parcels:[{...parcel,contents:'Cooling fan',weight:.4,length:20,width:15,height:8}]};
 const workbook=new ExcelJS.Workbook();
 const file=await exportGrab([record,second]);
 await workbook.xlsx.load(file.bytes);
 assert.deepEqual(workbook.worksheets.map(s=>s.name),['Template','Data','Readme']);
 const sheet=workbook.getWorksheet('Template');
 assert.equal(sheet.getCell('B3').value,'SENDER_NAME');
 assert.equal(sheet.getCell('Q3').value,'REFERENCE_CODE');
 assert.deepEqual(sheet.getRows(4,2).map(r=>[r.getCell('A').value,r.getCell('G').value,r.getCell('H').value,r.getCell('L').value,r.getCell('M').value,r.getCell('Q').value]),[[1,'Customer A','0123456789',3,'M','ORDER-A-1'],[2,'Customer B','01198765432',1,'S','ORDER-B-1']]);
 assert.equal(sheet.getCell('C4').value,'0112345678');
 assert.match(sheet.getCell('F4').value,/Tingkat 1, 30-1B/);
 assert.match(sheet.getCell('K4').value,/Unit B-2-3/);
 assert.equal(sheet.getCell('N4').value,'Barang elektronik');
 assert.match(sheet.getCell('P4').value,/Fragile/);
 assert.equal(sheet.getCell('O4').value,null);
 assert.equal(sheet.getCell('R4').value,null);
 assert.equal(sheet.getCell('S4').value,null);
 assert.equal(sheet.getCell('A6').value,null);
 assert.equal(workbook.getWorksheet('Readme').getCell('B3').value,'Nama Penghantar');
});

test('GrabExpress selects correct larger sizes and protects tracked, mixed and invalid parcels',async()=>{
 const large={...parcel,weight:15,length:80,width:40,height:40};
 const xl={...parcel,number:2,weight:70,length:95,width:60,height:65};
 const file=await exportGrab([{...record,parcels:[large,xl]}]);
 const book=new ExcelJS.Workbook();await book.xlsx.load(file.bytes);
 assert.equal(book.getWorksheet('Template').getCell('M4').value,'L');
 assert.equal(book.getWorksheet('Template').getCell('M5').value,'XL');
 await assert.rejects(exportGrab([{...record,parcels:[{...parcel,trackingNumber:'ALREADY'}]}]),/tracking already exists/);
 await assert.rejects(exportGrab([{...record,parcels:[{...parcel,courier:'GDEX'}]}]),/assign GrabExpress/);
 await assert.rejects(exportGrab([{...record,parcels:[{...parcel,weight:101}]}]),/exceeds/);
 await assert.rejects(exportGrab([{...record,parcels:[{...parcel,width:undefined}]}]),/actual packed/);
 await assert.rejects(exportGrab([{...record,recipient:{...recipient,phone:'034567890'}}]),/mobile contact/);
 await assert.rejects(exportGrab([{...record,parcels:[{...parcel,dangerousGoods:'yes'}]}]),/dangerous goods/);
 await assert.rejects(exportGrab([record],{format:'csv'}),/requires XLSX/);
 await assert.rejects(exportGrab(Array.from({length:151},(_,i)=>({...record,reference:'R-'+i}))),/150 parcels/);
 const selected=await exportGrab([{...record,parcels:[parcel,{...parcel,number:2,courier:'GDEX'}]}],{parcelFilter:'untracked:GrabExpress'});
 const filtered=new ExcelJS.Workbook();await filtered.xlsx.load(selected.bytes);
 assert.equal(filtered.getWorksheet('Template').getCell('Q4').value,'ORDER-A-1');
 assert.equal(filtered.getWorksheet('Template').getCell('Q5').value,null);
});
