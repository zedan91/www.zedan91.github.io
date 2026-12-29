'use strict';
// Display and pickup only. Never a courier origin or service pricing centre.
const {fail}=require('./azobss-tech-delivery');
const defaults={
 name:'AZOBSS',address:'Tingkat 1, 30-1B, Jalan Pinggiran 2/2, Taman Pinggiran, 68100 Batu Caves, Selangor',
 phone:'+601135600723',latitude:3.2554988,longitude:101.6941377,cid:'4345884322807141097',
 hours:'Mon–Fri 10 am – 5 pm · Sat 10 am – noon',
 appointment:true,instructions:'Sila hubungi AZOBSS untuk membuat janji temu sebelum hadir.'
};
const ref=db=>db.collection('settings').doc('azobssPublicLocation');
const cache=new WeakMap();
function normalize(raw){
 const invalid=()=>fail('invalid_store_location','Semak nama, alamat, telefon, waktu dan pin Google Maps.',400);
 if(!raw||typeof raw!=='object'||typeof raw.appointment!=='boolean')invalid();
 const text=(k,n,min=1)=>{
   const s=raw[k];
   if(typeof s!=='string'||s.trim().length<min||s.length>n||/[<>\x00-\x1f]/.test(s))invalid();
   return s.trim();
 };
 const phone=text('phone',24).replace(/[ ()-]/g,'').replace(/^0/,'+60').replace(/^60/,'+60');
 if(!/^\+60[1-9]\d{7,9}$/.test(phone))invalid();
 const {latitude,longitude,appointment}=raw;
 if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180||(!latitude&&!longitude))invalid();
 const cid=text('cid',20,0);
 if(cid&&!/^[1-9]\d{4,19}$/.test(cid))invalid();
 if(cid===defaults.cid&&(latitude!==defaults.latitude||longitude!==defaults.longitude))
   fail('pin_mismatch','Pin baharu memerlukan CID profil baharu atau kosongkan CID.',400);
 return {name:text('name',60),address:text('address',260,8),phone,latitude,longitude,cid,appointment,hours:text('hours',150),instructions:text('instructions',240,0)};
}
function view(raw){
 const loc=normalize(raw||defaults);
 return {...loc,revision:raw?.revision||0,website:'https://www.azobss.com/',
   mapsListingUrl:loc.cid?'https://www.google.com/maps?cid='+loc.cid:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(loc.latitude+','+loc.longitude)};
}
async function read(db,{tx,fresh=false}={}){
 if(!db)return view();
 const item=cache.get(db);
 if(!fresh&&!tx&&item?.until>Date.now())return item.value;
 const doc=ref(db);
 const value=(tx?tx.get(doc):doc.get()).then(s=>view(s.exists?s.data():null));
 if(!tx&&!fresh)cache.set(db,{until:Date.now()+30000,value});
 try{return await value}catch(error){if(cache.get(db)?.value===value)cache.delete(db);throw error}
}
async function save(db,body,admin){
 const data=normalize(body?.location);
 const result=await db.runTransaction(async tx=>{
   const before=await read(db,{tx});
   if(body.revision!==before.revision)fail('store_conflict','Tetapan telah berubah. Muat semula sebelum menyimpan.',409);
   const next={...data,revision:before.revision+1};
   tx.set(ref(db),next);
   tx.set(db.collection('pcShopDeliveryAudit').doc(require('node:crypto').randomUUID()),{action:'public-location',by:admin.uid||admin.username||'admin',atMs:Date.now(),revision:next.revision,fields:Object.keys(data).filter(k=>data[k]!==before[k])});
   return view(next);
 });
 cache.delete(db);
 return result;
}
function directions(loc,origin='',navigate=false){
 const known=loc.cid==='4345884322807141097'&&loc.latitude===3.2554988&&loc.longitude===101.6941377;
 const destination=known?'AZOBSS ENTERPRISE, '+loc.address:loc.latitude+','+loc.longitude;
 return 'https://www.google.com/maps/dir/?api=1'+(origin?'&origin='+encodeURIComponent(origin):'')+
   '&destination='+encodeURIComponent(destination)+(known?'&destination_place_id=ChIJPff93_5HzDER6dLbH8SuTzw':'')+
   (navigate?'&travelmode=driving&dir_action=navigate':'');
}
module.exports={read,save,view,directions};
