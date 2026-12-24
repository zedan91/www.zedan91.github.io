'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-shipping-whatsapp-v1805.js'),'utf8');
const modulePromise=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));

test('courier QR parser safely accepts numbers, WhatsApp contact links and single-number contact cards',async()=>{
 const {parseCourierQr}=await modulePromise;
 for(const value of ['011-3560 0723','+601135600723','00601135600723','tel:+601135600723','https://wa.me/601135600723?text=untrusted','https://api.whatsapp.com/send?phone=601135600723','whatsapp://send?phone=601135600723','BEGIN:VCARD\nVERSION:3.0\nTEL;TYPE=CELL:+601135600723\nEND:VCARD','MECARD:N:Counter;TEL:01135600723;;']){
  assert.deepEqual(parseCourierQr(value),{phone:'601135600723'},value);
 }
 assert.deepEqual(parseCourierQr('https://wa.me/message/ABCDEF?text=ignored'),{link:'https://wa.me/message/ABCDEF'});
 assert.deepEqual(parseCourierQr('https://wa.me/qr/ABCDEF'),{link:'https://wa.me/qr/ABCDEF'});
 for(const value of ['https://wa.me.evil.test/601135600723','https://example.com/?phone=601135600723','https://wa.me@evil.test/601135600723','https://chat.whatsapp.com/ABCDEF','javascript:alert(1)','BEGIN:VCARD\nTEL:+601135600723\nTEL:+60123456789\nEND:VCARD','https://wa.me/','1234']){
  assert.equal(parseCourierQr(value),null,value);
 }
});
test('WhatsApp draft separates selected orders, retains addresses and uses only validated courier destination',async()=>{
 const {shippingMessage,whatsappTarget,parseCourierQr}=await modulePromise;
 const sender={name:'AZOBSS',phone:'01135600723',address:'Tingkat 1, 30-1B, Batu Caves'};
 const records=[{reference:'AZR-A-1',recipient:{name:'Alpha',phone:'0123456789',address:'12 Jalan A 18300 Gua Musang Kelantan',postcode:'18300',city:'Gua Musang',state:'Kelantan',country:'Malaysia'},parcels:[{contents:'Laptop',weight:3,fragile:true}]},{reference:'A-2',recipient:{name:'Beta',phone:'0134567890',address:'34 Jalan B'},parcels:[{contents:'Fan'}]}];
 const draft=shippingMessage(records,sender);
 assert.equal(draft.includes('AZR-A-1'),false);
 assert.equal(draft.includes('A-2'),false);
 const sections=draft.split('\n\n----------------\n\n');
 assert.equal(sections.length,2);
 assert.match(sections[0],/\*SENDER \/ PENGIRIM\*\nAZOBSS\n\+601135600723/);
 assert.match(sections[0],/\*RECIPIENT \/ PENERIMA\*\nAlpha\n\+60123456789\n12 Jalan A\n18300, Gua Musang, Kelantan, Malaysia/);
 assert.match(sections[0],/\*PARCEL \/ BUNGKUSAN\*\nLaptop\nConsignment type: Parcel\nCourier payment type: Paid By Me\nWeight: 3 kg\nFragile - handle with care/);
 assert.equal(sections[0].includes('Beta'),false);
 assert.match(sections[1],/Beta\n\+60134567890\n34 Jalan B/);
 const withReferences=shippingMessage(records,sender,true).split('\n\n----------------\n\n');
 assert.ok(withReferences[0].endsWith('Receipt: AZR-A-1'));
 assert.ok(withReferences[1].endsWith('Order reference: A-2'));
 assert.equal(shippingMessage([records[0]],sender,true),withReferences[0]);
 assert.match(draft,/Tingkat 1, 30-1B/);assert.match(draft,/Laptop/);
 const target=whatsappTarget(parseCourierQr('01135600723'),draft);
 assert.equal(new URL(target.url).pathname,'/601135600723');
 assert.equal(new URL(target.url).searchParams.get('text'),draft);assert.equal(target.copyFirst,false);
 assert.deepEqual(whatsappTarget(parseCourierQr('https://wa.me/message/ABCDEF'),draft),{url:'https://wa.me/message/ABCDEF',copyFirst:true});
 assert.deepEqual(whatsappTarget(parseCourierQr('01135600723'),'A'.repeat(8000)),{url:'https://wa.me/601135600723',copyFirst:true});
 assert.equal(shippingMessage([],sender,true),'*SENDER / PENGIRIM*\nAZOBSS\n+601135600723\nTingkat 1, 30-1B, Batu Caves');
 assert.throws(()=>shippingMessage([{...records[0],recipient:{name:'Missing'}}],sender),/Complete recipient details/);
});
test('WhatsApp attachment uses only file types supported by each courier format',async()=>{
 const {courierFileFormats}=await modulePromise;
 for(const profile of ['easyparcel-official','gdex','grabexpress'])assert.deepEqual(courierFileFormats(profile),['xlsx']);
 assert.deepEqual(courierFileFormats('lalamove'),['csv']);
 assert.deepEqual(courierFileFormats('counter-csv'),['xlsx','csv']);
 assert.deepEqual(courierFileFormats('ninjavan'),['csv','xlsx']);
 assert.deepEqual(courierFileFormats('manifest'),['xlsx','csv']);
 assert.deepEqual(courierFileFormats('template','xlsx'),['xlsx']);
 assert.deepEqual(courierFileFormats('template','csv'),['csv']);
 assert.deepEqual(courierFileFormats('template'),[]);
 assert.deepEqual(courierFileFormats('unknown'),[]);
});

test('WhatsApp draft includes missing address locality and handles multiple parcels without repeating an existing locality',async()=>{
 const {shippingMessage}=await modulePromise;
 const sender={name:'AZOBSS',phone:'01135600723',address:'Batu Caves'};
 const record={reference:'AZR-123',recipient:{name:'Alpha',phone:'+60 12-345 6789',address:'12 Jalan A',postcode:'50088',city:'Kuala Lumpur',state:'Kuala Lumpur',country:'Malaysia'},parcels:[{contents:'1 × Laptop',weight:2,length:35,width:25,height:10},{contents:'1 × Monitor'}]};
 const draft=shippingMessage([record],sender);
 assert.match(draft,/12 Jalan A\n50088, Kuala Lumpur, Malaysia/);
 assert.match(draft,/Parcel 1 \/ 2\n1 × Laptop\nConsignment type: Parcel\nCourier payment type: Paid By Me\nWeight: 2 kg\nDimensions: 35 × 25 × 10 cm\n\nParcel 2 \/ 2\n1 × Monitor/);
 const full=shippingMessage([{...record,recipient:{...record.recipient,address:'12 Jalan A, 50088 Kuala Lumpur, Malaysia'}}],sender);
 assert.match(full,/12 Jalan A\n50088, Kuala Lumpur, Malaysia/);
 assert.equal((full.match(/50088/g)||[]).length,1);
});

test('WhatsApp shows selected address and consignment metadata without filling missing numeric measurements',async()=>{
 const {shippingMessage}=await modulePromise;
 const sender={name:'AZOBSS',phone:'01135600723',address:'Batu Caves'};
 const records=[{reference:'AZR-X',recipient:{name:'Office',phone:'0123456789',address:'1 Jalan Ujian',addressType:'Office'},parcels:[{contents:'Documents',consignmentType:'Document',courierPaymentType:'Paid By Receiver',quantity:2,value:0}]}];
 const message=shippingMessage(records,sender);
 assert.match(message,/Address type: Office/);
 assert.match(message,/Consignment type: Document/);
 assert.match(message,/Quantity: 2/);
 assert.match(message,/Declared value: RM 0[.]00/);
 assert.match(message,/Courier payment type: Paid By Receiver/);
 assert.doesNotMatch(message,/Weight:|Dimensions:|Receipt:/);
});

test('J&T Smart Input uses consecutive local phone digits so the portal cannot mistake formatting for address text',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-admin-shipping-labels-v1799.js'),'utf8');
 const vm=require('node:vm');const ctx={document:{getElementById:()=>null}};
 vm.runInNewContext(source.replace(/^export (?=(?:async )?function |const )/gm,''),ctx);
 const input={name:'QA Customer',address:'PT 12 TEST ROAD 18300 GUA MUSANG KELANTAN',postcode:'18300',city:'Gua Musang',state:'Kelantan',country:'Malaysia'};
 for(const phone of ['+6011-1234 5678','0060 11 1234 5678','011-1234 5678','601112345678']){
  assert.equal(ctx.jtSmartInput({...input,phone}),'QA Customer 01112345678 PT 12 TEST ROAD 18300 GUA MUSANG KELANTAN Malaysia');
 }
 assert.throws(()=>ctx.jtSmartInput({...input,phone:'1234'}),/local phone number/);
});

test('WhatsApp lists each item without breaking notes or assigning sale items to the wrong parcel',async()=>{
 const {shippingMessage}=await modulePromise;
 const sender={name:'QA Sender',phone:'01123456789',address:'1 Jalan SAMPLE'};
 const recipient={name:'QA Recipient',phone:'0123456789',address:'2 Jalan SAMPLE'};
 const draft=shippingMessage([{recipient,parcels:[{contents:'1 × Laptop [AA]; 2 x Adapter; spare cable; 1 × Monitor [BB]',quantity:4}]}],sender);
 assert.match(draft,/Items:\n• 1 × Laptop \[AA\]\n• 2 x Adapter; spare cable\n• 1 × Monitor \[BB\]/);
 const items=[{qty:1,name:'Laptop '+'.'.repeat(480)},{qty:2,name:'Adapter [FULL-MODEL]'}];
 const generated=items.map(item=>item.qty+' × '+item.name).join('; ').slice(0,500);
 const single=shippingMessage([{recipient,items,parcels:[{contents:generated}]}],sender);
 assert.match(single,/• 2 × Adapter \[FULL-MODEL\]/);
 const allocated=shippingMessage([{recipient,items,parcels:[{contents:'1 × Bag'},{contents:'1 × Sleeve'}]}],sender);
 assert.doesNotMatch(allocated,/FULL-MODEL/);
 assert.match(allocated,/Parcel 1 \/ 2\n1 × Bag[\s\S]*Parcel 2 \/ 2\n1 × Sleeve/);
});
