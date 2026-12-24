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

test('GDEX compacts long product descriptions while retaining exact model, recipient and stored contents',async()=>{
 const models=[
  '1 × Acer Aspire Lite 15 Productivity Laptop [AL15-32P-C6X3]',
  'Laptop GPU Cooling Fan',
  'ASUS ROG Strix GeForce RTX 5070 Ti OC Edition Graphics Card',
  'Kingston FURY Beast RGB DDR5 6000MT/s 32GB Memory (KF560C36BBEA-32)',
  'Extra long model description SKU-12345678901234567890123456789012345678',
  'Cooler Master HYPER 212 SPECTRUM V3; ASUS PRIME B650M-A WIFI II',
 ];
 const shipments=models.map((contents,index)=>record('QA-GDEX-'+index,index%2?second:first,[{...parcel,quantity:index===5?2:1,contents,fragile:index===0}]));
 const before=JSON.stringify(shipments);
 const output=await exportFile(shipments,{profile:'gdex',format:'xlsx'});
 const w=new ExcelJS.Workbook();await w.xlsx.load(output.bytes);
 const r=actual(w.getWorksheet('Template'));
 assert.equal(r.length,models.length);
 assert.equal(r[0].Content,'Acer Aspire Lite 15 AL15-32P-C6X3 Laptop');
 assert.equal(r[1].Content,models[1]);
 assert.match(r[0]['Customer Note 2 (MAX 50 Chars)'],/Productivity/);
 assert.match(r[2].Content,/5070 Ti/);
 assert.match(r[3].Content,/KF560C36BBEA-32/);
 assert.ok(r[4].Content.includes('SKU-12345678901234567890123456789012345678')||r[4]['Customer Note 2 (MAX 50 Chars)'].includes('SKU-12345678901234567890123456789012345678'));
 assert.match(r[5]['Customer Note 2 (MAX 50 Chars)'],/2 items/);
 for(const [i,row] of r.entries()){
  assert.ok(row.Content.length>0&&row.Content.length<=40);
  assert.ok(row['Customer Note 2 (MAX 50 Chars)'].length<=50);
  assert.equal(row.Name,i%2?second.name:first.name);
  assert.equal(row['Customer Note 1 (MAX 50 Chars)'],'QA-GDEX-'+i+'-1');
  assert.equal(row['Value Of Content(RM)'],175);
 }
 assert.equal(JSON.stringify(shipments),before);
 for(const [profile,sheet,column] of [['easyparcel-official','order','Item Name *'],['ninjavan','Sheet 1','PARCEL DESCRIPTION']]){
  const original=await exportFile(shipments.slice(0,1),{profile,format:'xlsx'});
  const book=new ExcelJS.Workbook();await book.xlsx.load(original.bytes);
  assert.equal(actual(book.getWorksheet(sheet))[0][column],models[0]);
 }
});

test('verified GDEX Document choice is retained while unsupported receiver-paid carrier formats fail clearly',async()=>{
 const doc=record('DOC',first,[{...parcel,contents:'Document',consignmentType:'Document',courierPaymentType:'Paid By Me'}]);
 const output=await exportFile([doc],{profile:'gdex',format:'xlsx'});const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(output.bytes);
 assert.equal(actual(workbook.getWorksheet('Template'))[0]['Parcel Type'],'Document');
 await assert.rejects(exportFile([doc],{profile:'ninjavan',format:'xlsx'}),/Document/);
 const receiverPaid={...doc,parcels:[{...doc.parcels[0],courierPaymentType:'Paid By Receiver'}]};
 for(const profile of ['easyparcel-official','gdex','ninjavan','lalamove','grabexpress'])await assert.rejects(exportFile([receiverPaid],{profile,format:profile==='lalamove'?'csv':'xlsx'}),/receiver-paid courier charge field/);
});
