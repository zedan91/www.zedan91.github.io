(function(){
'use strict';
const stage=document.getElementById('azCheckoutStage');
if(!stage)return;
const policyDialog=document.getElementById('azCheckoutPolicies');
const policySelect=policyDialog.querySelector('select');
const policyContent=policyDialog.querySelector('.az-checkout-policy-content');
function compactShippingSummary(event){
 if(!window.matchMedia('(max-width:700px)').matches)return;
 const items=stage.querySelector('.az-checkout-breakdown > details.az-pc-summary-items');
 if(!items)return;
 const shipping=stage.querySelector('input[name="azPcShipping"]')?.closest('.az-pc-choice-section');
 if(!shipping)return;
 const panel=items.parentElement;
 const focus=event.type==='focusin';
 if(focus&&!shipping.contains(event.target))return;
 const before=shipping.getBoundingClientRect();
 // Keep measuring the normal sticky inset even when the panel has moved up.
 const inset=parseFloat(getComputedStyle(panel).top)||0;
 if(items.open&&(focus||before.top<=inset+panel.offsetHeight+80)){
  items.open=false;
  const after=shipping.getBoundingClientRect().top;
  const target=focus?Math.max(before.top,inset+panel.offsetHeight+12):before.top;
  if(Math.abs(after-target)>1)window.scrollBy({top:after-target,behavior:'instant'});
 }
 // Push the bar above the delivery heading, including on reverse scroll.
 const shift=Math.min(0,Math.floor(shipping.getBoundingClientRect().top-inset-panel.offsetHeight-12));
 const offset=Math.max(-panel.offsetHeight-inset,shift)+'px';
 // Move both fixed layers together so the heading and both delivery labels stay clear.
 const nav=document.querySelector('body.az-checkout-page > header.market-sticky-bar');
 if(nav){
  const shiftY=Math.max(-nav.offsetHeight,shift);
  const value=shiftY?'0 '+shiftY+'px':'';
  if(nav.style.getPropertyValue('--az-shipping-nav-offset')!==value)nav.style.setProperty('--az-shipping-nav-offset',value);
 }
 if(panel.style.getPropertyValue('--az-summary-shift')!==offset)panel.style.setProperty('--az-summary-shift',offset);
}
window.addEventListener('scroll',compactShippingSummary,{passive:true});
window.addEventListener('resize',compactShippingSummary);
stage.addEventListener('focusin',compactShippingSummary);
if(window.ResizeObserver)new ResizeObserver(()=>{
 if(stage.querySelector('.az-pc-summary-items:not([open])'))compactShippingSummary({type:'layout'});
}).observe(stage);
function showPolicy(){
 for(const section of policyContent.querySelectorAll('[data-checkout-policy]')){
  section.hidden=section.dataset.checkoutPolicy!==policySelect.value;
 }
 policyContent.scrollTop=0;
}
policySelect.addEventListener('change',showPolicy);
document.querySelector('.az-checkout-main').addEventListener('click',event=>{
 const trigger=event.target.closest('[data-checkout-policy-open]');
 if(!trigger||policyDialog.open)return;
 policySelect.value='terms';
 showPolicy();
 policyDialog.showModal();
});
const hub=window.AZOBSSCustomerHub1538;
if(!hub){
 stage.innerHTML='<p role="status">Checkout tidak dapat dibuka. <a href="/checkout/">Muat semula</a> atau <a href="/cart/">lihat troli</a>.</p>';
 return;
}
const params=new URL(location.href).searchParams;
const order=params.get('order')||'';
const techRequested=params.get('tech')==='1';
const customRequested=params.has('custom');
const marketRequested=params.has('market');
const documentKind=['invoice','receipt','order'].includes(params.get('document'))?params.get('document'):'quote';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'}).format(value);
const price=value=>Number(String(value??'').replace(/[^0-9.]/g,''))||0;
const owner=()=>String(window.azobssGetCurrentFirebaseUid?.()||'');
let currentOrderOwner=null,authReady=false;
let checkedOnlineReturn=false;
let openingTech=null,checkoutErrorOwner=null;
// The clock only times the next status message. Keep the original checkout request running.
function startCheckoutProcessing(stage){
 const noticeSeconds=15;
 stage.innerHTML='<div class="az-checkout-preflight" aria-busy="true">'+
  '<span class="az-checkout-spinner" aria-hidden="true"></span>'+
  '<div class="az-checkout-preflight-copy"><strong role="status">Processing checkout...</strong>'+
  '<p data-checkout-phase>Checking your session and preparing the server.</p>'+
  '<p class="az-checkout-countdown" aria-live="off"><span data-checkout-countdown-label role="status">Next status update in:</span> <time data-checkout-countdown>00:'+noticeSeconds+'</time></p>'+
  '<p data-checkout-wake-status role="status" hidden></p></div></div>';
 const panel=stage.firstElementChild;
 const clock=panel.querySelector('[data-checkout-countdown]');
 const label=panel.querySelector('[data-checkout-countdown-label]');
 const deadline=Date.now()+noticeSeconds*1000;
 let timer;
 const stop=()=>{clearInterval(timer);panel.setAttribute('aria-busy','false');};
 const tick=()=>{
  if(!panel.isConnected){stop();return;}
  const seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));
  clock.textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
  if(!seconds){
   label.textContent='Still processing. Checkout will open automatically. Please keep this page open.';
   clock.hidden=true;
   clearInterval(timer);
  }
 };
 tick();
 timer=setInterval(tick,1000);
 return stop;
}
async function openTechCheckout(uid){
 if(openingTech?.uid===uid)return;
 const run={uid};
 openingTech=run;
 checkoutErrorOwner=null;
 const stopProcessing=startCheckoutProcessing(stage);
 let redirecting=false;
 let failure;
 try{
  if(typeof window.azobssPcRequestQuote!=='function')throw Error('Checkout tidak dapat dibuka.');
  const selection=customRequested?window.AZOBSSCustomPC1707.validateSelection(JSON.parse(params.get('custom'))):null;
  if(customRequested)window.AZOBSSCustomPC1707.selectCheckoutItems(hub.readTech(),selection);
  let marketItem=null;
  if(marketRequested){
   const id=params.get('market');
   if(!/^MARKET-[a-zA-Z0-9_-]{1,100}$/.test(id||''))throw Error('Item Market tidak sah.');
   marketItem=hub.readTech().find(item=>item.productId===id);
   if(!marketItem)throw Error('Item Market tidak berada dalam troli.');
  }
  const result=marketItem?await window.azobssPcRequestQuote(null,[marketItem]):await window.azobssPcRequestQuote(selection);
  redirecting=result===true;
 }catch(error){
  failure=error;
  console.warn('Checkout could not open:',error);
 }finally{
  stopProcessing();
 }
 if(openingTech!==run)return;
 openingTech=null;
 const currentItems=hub.readTech();
 if(uid!==owner()||!currentItems.length){drawCart();return;}
 if(redirecting||(!failure&&stage.hasAttribute('data-pc-customer-owner')))return;
 checkoutErrorOwner=uid;
 delete stage.dataset.pcCustomerOwner;
 stage.innerHTML='<p role="status"></p><button type="button" class="az-pc-shop-btn primary" data-checkout-reopen>Cuba lagi</button>';
 const sessionError=['login_required','session_unavailable','checkout_session_timeout'].includes(failure?.code);
 stage.querySelector('[role="status"]').textContent=(sessionError
  ?'Sesi log masuk belum dapat disahkan.':customRequested?'Checkout Custom PC belum dapat dibuka. Pastikan semua komponen dan kuantiti masih dalam troli.':'Checkout belum dapat dibuka.')+' Barang anda masih dalam troli.';
 const retry=stage.querySelector('[data-checkout-reopen]');
 retry.onclick=()=>{checkoutErrorOwner=null;drawCart();};
}
async function verifyOnlineReturn(id,uid){
 const status=document.createElement('p');
 status.setAttribute('role','status');
 stage.replaceChildren(status);
 try{
  await window.AZOBSSRenderWake?.wait(status);
 }catch(error){
  if(uid===owner())window.azobssOpenPcRequests(order,documentKind);
  return;
 }
 if(uid!==owner())return;
 for(let attempt=0;attempt<4&&uid===owner();attempt++){
  try{
   const result=await window.AZOBSSBusinessCheckout.request('/api/verify-payment?orderId='+encodeURIComponent(id));
   if(uid!==owner())return;
   if(result.paid){
    window.azobssOpenPcRequests(order,'receipt');
    return;
   }
   if(['cancelled','failed','refunded','expired'].includes(result.status))break;
  }catch(_){}
  if(attempt<3)await new Promise(resolve=>setTimeout(resolve,2000));
 }
 if(uid===owner())window.azobssOpenPcRequests(order,documentKind);
}
function showOrders(){
 if(!owner()){
  currentOrderOwner='';
  stage.innerHTML='<p>Sign in to view your quote or invoice.</p><button type="button" class="az-pc-shop-btn primary" data-auth-open="login">Log in</button> <button type="button" class="az-pc-shop-btn" data-auth-open="register">Register</button>';
  return;
 }
 currentOrderOwner=owner();
 const onlineReturnId=params.get('orderId');
 if (!checkedOnlineReturn && params.get('payment') === 'return' && onlineReturnId && window.AZOBSSBusinessCheckout) {
  checkedOnlineReturn=true;
  verifyOnlineReturn(onlineReturnId,currentOrderOwner);
  return;
 }
 window.azobssOpenPcRequests(order,documentKind);
}
function drawCart(){
 if(order){
  if(!authReady&&!owner())return;
  if(currentOrderOwner!==owner())showOrders();
  return;
 }
 const uid=owner();
 if(openingTech?.uid===uid||stage.dataset.pcCustomerOwner===uid)return;
 openingTech=null;
 if(!authReady&&!uid)return;
 const tech=hub.readTech(),digital=hub.readDigital();
 if(marketRequested||customRequested||techRequested||(tech.length&&!digital.length)){
  if(!uid){
   stage.innerHTML='<p>Log masuk untuk meneruskan checkout.</p><button type="button" class="az-pc-shop-btn primary" data-auth-open="login">Log masuk</button>';
  }else if(tech.length){
   if(checkoutErrorOwner!==uid)openTechCheckout(uid);
  }else{
   stage.innerHTML='<p>Tiada produk fizikal untuk dibayar dalam troli.</p><a href="/cart/">Lihat troli</a>';
  }
  return;
 }
 const digitalItems=digital.map(item=>{
  const link=hub.productLink(item,false);
  const title=esc(item.name||item.productName||'Product');
  return '<li><span>'+(link?'<a href="'+esc(link)+'">'+title+'</a>':title)+' × 1</span><strong>'+money(price(item.unitPrice??item.price))+'</strong></li>';
 }).join('');
 stage.innerHTML=(tech.length?'<p><a class="az-pc-shop-btn primary" href="/checkout/?tech=1">Checkout Tech Products</a></p>':'')+
  (digital.length?'<section class="az-checkout-section"><h2>Software &amp; CAD Tools</h2><ul class="az-checkout-items">'+digitalItems+'</ul><div class="az-checkout-digital">'+digital.map((item,index)=>'<button type="button" class="az-pc-shop-btn" data-checkout-digital="'+index+'">Checkout '+esc(item.name||item.productName||'item')+'</button>').join('')+'</div></section>':
  '<div><p>Your cart is empty. Open My Requests &amp; Orders for a quote or invoice.</p><button type="button" class="az-pc-shop-btn" data-checkout-orders>My Requests &amp; Orders</button></div>');
 stage.querySelector('[data-checkout-orders]')?.addEventListener('click',()=>window.azobssOpenPcRequests(''));
 stage.querySelectorAll('[data-checkout-digital]').forEach(button=>button.onclick=()=>hub.checkoutDigital(digital[Number(button.dataset.checkoutDigital)]));
}
window.addEventListener('azobss:auth-state-ready',()=>{authReady=true;drawCart();});
for(const name of ['azobss-pc-list-updated','azobss-shop-cart-updated','azobss:checkout-account-change','storage'])window.addEventListener(name,drawCart);
if(!owner())setTimeout(()=>{if(!authReady){authReady=true;drawCart();}},2500);
drawCart();
})();
