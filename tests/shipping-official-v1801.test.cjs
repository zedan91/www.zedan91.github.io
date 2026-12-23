'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ExcelJS=require('exceljs');
const {exportFile}=require('../lib/azobss-shipping-export.cjs');
const {parcelModel}=require('../lib/azobss-shipping-labels.cjs');
const sender={name:'AZOBSS',phone:'+60112345678',address:'1 Jalan Ujian, 68100 Batu Caves, Selangor, Malaysia'};
const record=(reference,recipient,parcels)=>({reference,sender,recipient,parcels});
const first={name:'QA Customer One',phone:'01112345678',address:'12 Jalan Ujian, 01000 Kangar, Perlis, Malaysia',email:'one@example.test'};
const second={name:'QA Customer Two',phone:'+60123456789',address:'30 Jalan Contoh 2, 68100 Batu Caves, Selangor, Malaysia'};
const parcel={number:1,contents:'Cooling Fan',quantity:2,value:175,weight:.5,length:20,width:15,height:10,courier:'',trackingNumber:'',dangerousGoods:'no'};
const records=[record('QA-1',first,[parcel,{...parcel,number:2,contents:'Display',quantity:1,value:500,weight:5,length:55,width:30,height:10}]),record('QA-2',second,[{...parcel,contents:'Laptop',quantity:1,value:2300,weight:2}])];
async function workbook(profile){const output=await exportFile(records,{profile,format:'xlsx'});const w=new ExcelJS.Workbook();await w.xlsx.load(output.bytes);return w;}
function actual(sheet){const header=sheet.getRow(1).values.slice(1);return sheet.getRows(2,Math.max(1,sheet.rowCount-1)).filter(row=>row&&row.actualCellCount>0).map(row=>Object.fromEntries(header.map((key,i)=>[key,row.getCell(i+1).value??''])));}
test('official EasyParcel workbook retains vendor tabs and exports consolidated declared values without sample records',async()=>{
 const w=await workbook('easyparcel-official');assert.deepEqual(w.worksheets.map(s=>s.name),['order','country','country_code_list','tips','eu_country']);
 const r=actual(w.getWorksheet('order'));assert.equal(r.length,3);assert.deepEqual(r.map(x=>x['Receiver Name *']),[first.name,first.name,second.name]);
 assert.equal(r[0]['Receiver Postcode *'],'01000');assert.equal(r[0]['Receiver Address *'],'12 Jalan Ujian');assert.equal(r[0]['Receiver Phone Number *'],'1112345678');assert.equal(r[0]['Price Per Item *']*r[0]['Quantity *'],175);assert.equal(r[2]['Price Per Item *'],2300);assert.equal(r[0]['Length (cm) *'],20);assert.equal(r[2]['COD Amount'],'');assert.equal(r[1]['Reference / Remark'],'QA-1-2');
});
test('official Ninja Van CSV and XLSX use identical vendor columns and preserve references, postcode and no COD',async()=>{
 const w=await workbook('ninjavan'),s=w.worksheets[0],r=actual(s);assert.equal(r.length,3);assert.deepEqual(r.map(x=>x['SHIPPER ORDER NO']),['QA-1-1','QA-1-2','QA-2-1']);assert.deepEqual(r.map(x=>x.NAME),[first.name,first.name,second.name]);assert.deepEqual(r.map(x=>x.SIZE),['S','M','S']);assert.equal(r[0].POSTCODE,'01000');assert.equal(r[0].CONTACT,'1112345678');assert.equal(r[2]['GOODS VALUE'],2300);assert.equal(r[0]['CASH ON DELIVERY'],0);assert.equal(r[0]['IS DANGEROUS GOOD'],'False');assert.equal(r[0]['REQUESTED TRACKING NUMBER'],'');
 const out=await exportFile(records,{profile:'ninjavan',format:'csv'});const csv=new ExcelJS.Workbook();await csv.csv.read(require('node:stream').Readable.from([out.bytes.toString('utf8').replace(/^\uFEFF/,'')]),{map:v=>String(v)});assert.deepEqual(csv.worksheets[0].getRow(1).values,s.getRow(1).values);const cr=actual(csv.worksheets[0]);assert.deepEqual(cr.map(x=>x.NAME),r.map(x=>x.NAME));assert.equal(cr[0].POSTCODE,'01000');assert.equal(cr[1]['SHIPPER ORDER NO'],'QA-1-2');
});
test('official GDEX Excel exports one piece per parcel, full declared value, reference, no SMS or enhanced liability',async()=>{
 const w=await workbook('gdex'),r=actual(w.getWorksheet('Template'));assert.equal(r.length,3);assert.deepEqual(r.map(x=>x.Name),[first.name,first.name,second.name]);assert.equal(r[0]['Contact No'],'601112345678');assert.equal(r[0]['Postal Code'],'01000');assert.equal(r[0].Pieces,1);assert.equal(r[0]['Value Of Content(RM)'],175);assert.equal(r[0]['Tracking SMS'],'N');assert.equal(r[0]['Enhanced Liability'],'N');assert.equal(r[1]['Customer Note 1 (MAX 50 Chars)'],'QA-1-2');assert.equal(r[2]['Address (MAX 180 Chars)'],'30 Jalan Contoh 2');
});
test('official carrier export rejects incomplete or already-tracked parcels without restricting manifest',async()=>{
 const one=p=>[record('QA-1',first,[{...parcel,...p}])];
 for(const profile of ['easyparcel-official','gdex','ninjavan'])await assert.rejects(exportFile(one({trackingNumber:'EXISTING'}),{profile}),/tracking already exists/);
 await assert.doesNotReject(exportFile(one({trackingNumber:'EXISTING'}),{profile:'manifest'}));
 await assert.rejects(exportFile(one({weight:''}),{profile:'gdex'}),/Weight/);
 await assert.rejects(exportFile(one({length:''}),{profile:'easyparcel-official'}),/packed length/);
 await assert.rejects(exportFile(one({dangerousGoods:''}),{profile:'ninjavan'}),/dangerous goods/);
 await assert.rejects(exportFile(one({weight:31}),{profile:'ninjavan'}),/size or weight limit/);
 await assert.rejects(exportFile(records,{profile:'gdex',format:'csv'}),/requires XLSX/);
 assert.equal(parcelModel([{dangerousGoods:'no'}])[0].dangerousGoods,'no');assert.throws(()=>parcelModel([{dangerousGoods:'unknown'}]),/Yes or No/);
});
