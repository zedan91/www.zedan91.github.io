(()=>{
'use strict';
if(window.AZStore)return;
const api='https://azobss-backend.onrender.com/api/pc-shop/store-location';
let current={name:'AZOBSS',address:'Tingkat 1, 30-1B, Jalan Pinggiran 2/2, Taman Pinggiran, 68100 Batu Caves, Selangor',phone:'+601135600723',latitude:3.2554988,longitude:101.6941377,cid:'4345884322807141097',hours:'Mon–Fri 10 am – 5 pm · Sat 10 am – noon',appointment:true,instructions:'Sila hubungi AZOBSS untuk membuat janji temu sebelum hadir.',website:'https://www.azobss.com/'};
function url(loc){
 if(/^[1-9]\d{4,19}$/.test(loc.cid))return 'https://www.google.com/maps?cid='+loc.cid;
 if(Number.isFinite(loc.latitude)&&Number.isFinite(loc.longitude))return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(loc.latitude+','+loc.longitude);
 return '';
}
function directions(loc,origin='',navigate=false){
 const known=loc.cid==='4345884322807141097'&&loc.latitude===3.2554988&&loc.longitude===101.6941377;
 const destination=known?'AZOBSS ENTERPRISE, '+loc.address:loc.latitude+','+loc.longitude;
 return 'https://www.google.com/maps/dir/?api=1'+(origin?'&origin='+encodeURIComponent(origin):'')+
   '&destination='+encodeURIComponent(destination)+(known?'&destination_place_id=ChIJPff93_5HzDER6dLbH8SuTzw':'')+
   (navigate?'&travelmode=driving&dir_action=navigate':'');
}
function whatsapp(){return 'https://wa.me/'+current.phone.slice(1)+'?text=Elo%2FSalam%20AZOBSS'}
function format(p){return p.replace(/^\+60(1\d)(\d{3,4})(\d{4})$/,'0$1-$2 $3')}
const all=(s,f)=>document.querySelectorAll(s).forEach(f);
function show(){
 const l=current,phone=format(l.phone),addr=l.address;
 all('[data-store-address]',el=>el.textContent=el.lang==='en'?addr.replace(/^Tingkat 1,/,'Level 1,'):addr);
 all('[data-store-hours]',el=>el.textContent=l.hours);
 all('[data-store-appointment]',el=>el.hidden=!l.appointment);
 all('[data-store-phone]',el=>el.textContent=phone);
 all('[data-store-map],.az-map-pin,.az-shop-map',el=>{el.href=url(l);el.title=l.name+' · '+addr});
 all('#openShopDirections',el=>el.href=directions(l,'',true));
 all('[data-store-tel]',el=>{el.href='tel:'+l.phone;el.setAttribute('aria-label','Call '+l.name+' '+phone)});
 all('[data-store-wa]',syncWhatsApp);
}
function syncWhatsApp(el){
 const attr=el.tagName==='FORM'?'action':'href';
 const next=el[attr].replace(/^https:\/\/wa\.me\/\d+/, 'https://wa.me/'+current.phone.slice(1));
 if(next!==el[attr])el[attr]=next;
}
// Links created after the shop catalogue loads can outlive an admin update.
function refreshTarget(event){
 const el=event.target.closest?.('[data-store-wa]');
 if(el)syncWhatsApp(el);
}
for(const event of ['click','auxclick','contextmenu','submit'])document.addEventListener(event,refreshTarget,true);
let time=0,seq=0;
function apply(loc){
 if(!loc||!/^\+60\d{8,10}$/.test(loc.phone)||!Number.isFinite(loc.latitude)||!Number.isFinite(loc.longitude)||!loc.address)return;
 current=Object.freeze({...loc,mapsListingUrl:url(loc)});time=Date.now();seq++;show();
 window.dispatchEvent(new CustomEvent('az-store-updated',{detail:current}));
}
async function load(){
 const id=++seq;
 try{
  const r=await fetch(api,{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!r.ok)return;
  const data=await r.json();
  if(data.ok&&id===seq)apply(data.location);
 }catch{}
}
current.mapsListingUrl=url(current);
window.AZStore={get current(){return current},get digits(){return current.phone.slice(1)},directions,whatsapp,format,url,apply,load};
show();window.AZStore.ready=load();
addEventListener('pageshow',e=>{if(e.persisted)load()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-time>30000)load()});
if('BroadcastChannel' in window){
 const channel=new BroadcastChannel('azobss-store');
 channel.onmessage=()=>load();
 window.AZStore.notify=()=>channel.postMessage('refresh');
}
})();
