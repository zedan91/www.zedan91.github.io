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
function format(p){return p.replace(/^\+60(1\d)(\d{3,4})(\d{4})$/,'0$1-$2 $3')}
const all=(s,f)=>document.querySelectorAll(s).forEach(f);
function show(){
 const l=current,phone=format(l.phone),addr=l.address;
 all('[data-store-address]',el=>el.textContent=el.lang==='en'?addr.replace(/^Tingkat 1,/,'Level 1,'):addr);
 all('[data-store-hours]',el=>el.textContent=l.hours);
 all('[data-store-appointment]',el=>el.hidden=!l.appointment);
 all('[data-store-phone]',el=>el.textContent=phone);
 all('[data-store-map],.az-map-pin,.az-shop-map',el=>{el.href=url(l);el.title=l.name+' · '+addr});
 all('#openShopDirections',el=>el.href='https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(l.latitude+','+l.longitude)+'&travelmode=driving&dir_action=navigate');
 all('[data-store-tel]',el=>{el.href='tel:'+l.phone;el.setAttribute('aria-label','Call '+l.name+' '+phone)});
 all('[data-store-wa]',el=>{const a=el.tagName==='FORM'?'action':'href';el[a]=el[a].replace(/^https:\/\/wa\.me\/\d+/, 'https://wa.me/'+l.phone.slice(1))});
}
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
window.AZStore={get current(){return current},get digits(){return current.phone.slice(1)},format,url,apply,load};
show();window.AZStore.ready=load();
addEventListener('pageshow',e=>{if(e.persisted)load()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-time>30000)load()});
if('BroadcastChannel' in window){
 const channel=new BroadcastChannel('azobss-store');
 channel.onmessage=()=>load();
 window.AZStore.notify=()=>channel.postMessage('refresh');
}
})();
