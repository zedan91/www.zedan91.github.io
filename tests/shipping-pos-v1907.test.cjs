'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {exportFile}=require('../lib/azobss-shipping-export.cjs');
const JSZip=require('node:module').createRequire(require.resolve('exceljs'))('jszip');
const sender={name:'AZOBSS ENTERPRISE',phone:'+60112345678',address:'30-1B, Jalan Pinggiran 2/2, 68100 Batu Caves, Selangor, Malaysia'};
const recipient={name:'Test A & B',phone:'+601112345678',email:'qa@example.com',address:'12 Jalan Test, 68100 Batu Caves, Selangor, Malaysia'};
const parcel={number:1,courier:'Pos Laju',contents:'Acer Aspire Lite 15 AL15-32P-C6X3',quantity:1,value:1200,weight:2.3,length:31,width:24,height:8,fragile:true,dangerousGoods:'no',trackingNumber:''};
const record={reference:'AZR-QA',sender,recipient,parcels:[parcel]};
const pos=(records,extra={})=>exportFile(records,{profile:'poslaju',format:'xlsx',...extra});
test('Pos Laju retains the Domestic validations, contact numbers, model and original parcel reference',async()=>{
 const {bytes}=await pos([{...record,parcels:[{...parcel,courier:'Other'},{...parcel,number:2}]}],{parcelFilter:'untracked:Pos Laju'});
 const zip=await JSZip.loadAsync(bytes);
 const xml=await zip.file('xl/worksheets/sheet1.xml').async('string');
 for(const v of ['A1:S2','Test A &amp; B','01112345678','qa@example.com',parcel.contents,'AZR-QA-2','<c r="L2"><v>24','<c r="M2"><v>31','<dataValidations'])assert.ok(xml.includes(v),v);
 assert.doesNotMatch(xml,/<hyperlink|<row r="3"|r="S2"|AZR-QA-1/);
});
test('SendParcel rejects ineligible rows, duplicate parcel IDs and CSV',async()=>{
 for(const patch of [{courier:'GDEX'},{trackingNumber:'ABC123'},{dangerousGoods:'yes'},{courierPaymentType:'Paid By Receiver'},{weight:61},{length:0},{width:201},{consignmentType:'Document',weight:2},{contents:'a'.repeat(101)}])
  await assert.rejects(pos([{...record,parcels:[{...parcel,...patch}]}]));
 await assert.rejects(pos([record,record]),/duplicate/i);
 await assert.rejects(pos([record],{format:'csv'}),/xlsx/i);
 await assert.rejects(pos([{...record,recipient:{...recipient,email:'invalid'}}]),/email/i);
});
test('Pos receiver email can be empty, formula-looking text stays text',async()=>{
 const {bytes}=await pos([{...record,recipient:{...recipient,email:'',name:'=2+2'}}]);
 const xml=await (await JSZip.loadAsync(bytes)).file('xl/worksheets/sheet1.xml').async('string');
 assert.match(xml,/<t>=2\+2<\/t>/);
 assert.doesNotMatch(xml,/<f>|r="G2"/);
});
