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
 const records=[{reference:'A-1',recipient:{name:'Alpha',phone:'0123456789',address:'12 Jalan A'},parcels:[{contents:'Laptop',weight:3,fragile:true}]},{reference:'A-2',recipient:{name:'Beta',phone:'0134567890',address:'34 Jalan B'},parcels:[{contents:'Fan'}]}];
 const draft=shippingMessage(records,sender);
 assert.match(draft,/Order: A-1[\s\S]*Alpha[\s\S]*Order: A-2[\s\S]*Beta/);
 assert.match(draft,/Tingkat 1, 30-1B/);assert.match(draft,/Laptop/);
 const target=whatsappTarget(parseCourierQr('01135600723'),draft);
 assert.equal(new URL(target.url).pathname,'/601135600723');
 assert.equal(new URL(target.url).searchParams.get('text'),draft);assert.equal(target.copyFirst,false);
 assert.deepEqual(whatsappTarget(parseCourierQr('https://wa.me/message/ABCDEF'),draft),{url:'https://wa.me/message/ABCDEF',copyFirst:true});
 assert.deepEqual(whatsappTarget(parseCourierQr('01135600723'),'A'.repeat(8000)),{url:'https://wa.me/601135600723',copyFirst:true});
 assert.match(shippingMessage([],sender),/SENDER/);
 assert.throws(()=>shippingMessage([{...records[0],recipient:{name:'Missing'}}],sender),/Complete recipient details/);
});
test('WhatsApp attachment uses only file types supported by each courier format',async()=>{
 const {courierFileFormats}=await modulePromise;
 for(const profile of ['easyparcel-official','gdex','grabexpress'])assert.deepEqual(courierFileFormats(profile),['xlsx']);
 assert.deepEqual(courierFileFormats('lalamove'),['csv']);
 assert.deepEqual(courierFileFormats('ninjavan'),['csv','xlsx']);
 assert.deepEqual(courierFileFormats('manifest'),['csv','xlsx']);
 assert.deepEqual(courierFileFormats('template','xlsx'),['xlsx']);
 assert.deepEqual(courierFileFormats('template','csv'),['csv']);
 assert.deepEqual(courierFileFormats('template'),[]);
 assert.deepEqual(courierFileFormats('unknown'),[]);
});
