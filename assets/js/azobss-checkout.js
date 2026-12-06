(function(){
'use strict';
const stage=document.getElementById('azCheckoutStage');
if(!stage)return;
const policyDialog=document.getElementById('azCheckoutPolicies');
const policySelect=policyDialog.querySelector('select');
const policyContent=policyDialog.querySelector('.az-checkout-policy-content');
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
const documentKind=['invoice','receipt','order'].includes(params.get('document'))?params.get('document'):'quote';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'}).format(value);
const price=value=>Number(String(value??'').replace(/[^0-9.]/g,''))||0;
const owner=()=>String(window.azobssGetCurrentFirebaseUid?.()||'');
let currentOrderOwner=null,authReady=false;
let checkedOnlineReturn=false;
let openingTech=null,checkoutErrorOwner=null;
function drawTechSummary(items){
 const total=items.reduce((sum,item)=>sum+price(item.unitPrice)*(Number(item.qty)||1),0);
 const lines=items.map(item=>{
  const qty=Number(item.qty)||1;
  const amount=price(item.unitPrice);
  return '<li><span>'+esc(item.name||item.productName||item.productId)+'</span><span>× '+qty+'</span><strong>'+
   (amount?money(amount*qty):'—')+'</strong></li>';
 }).join('');
 const subtotal=items.every(item=>price(item.unitPrice)>0)
  ?'<div class="az-pc-cart-summary-row total"><span>Subtotal rujukan</span><b>'+money(total)+'</b></div>':'';
 stage.innerHTML='<section class="az-pc-checkout-summary"><h2>Ringkasan pesanan</h2><ul class="az-checkout-items">'+lines+
  '</ul>'+subtotal+'<p role="status"></p><button type="button" class="az-pc-shop-btn primary" data-checkout-reopen hidden>Cuba lagi</button></section>';
}
async function openTechCheckout(uid,items){
 if(openingTech?.uid===uid)return;
 const run={uid};
 openingTech=run;
 checkoutErrorOwner=null;
 drawTechSummary(items);
 let redirecting=false;
 let failure;
 try{
  if(typeof window.azobssPcRequestQuote!=='function')throw Error('Checkout tidak dapat dibuka.');
  redirecting=(await window.azobssPcRequestQuote())===true;
 }catch(error){
  failure=error;
  console.warn('Checkout could not open:',error);
 }
 if(openingTech!==run)return;
 openingTech=null;
 const currentItems=hub.readTech();
 if(uid!==owner()||!currentItems.length){drawCart();return;}
 if(redirecting||(!failure&&stage.hasAttribute('data-pc-customer-owner')))return;
 checkoutErrorOwner=uid;
 delete stage.dataset.pcCustomerOwner;
 drawTechSummary(currentItems);
 const sessionError=['login_required','session_unavailable','checkout_session_timeout'].includes(failure?.code);
 stage.querySelector('[role="status"]').textContent=(sessionError
  ?'Sesi log masuk belum dapat disahkan.':'Checkout belum dapat dibuka.')+' Barang anda masih dalam troli.';
 const retry=stage.querySelector('[data-checkout-reopen]');
 retry.hidden=false;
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
 if(techRequested||(tech.length&&!digital.length)){
  if(!uid){
   stage.innerHTML='<p>Log masuk untuk meneruskan checkout.</p><button type="button" class="az-pc-shop-btn primary" data-auth-open="login">Log masuk</button>';
  }else if(tech.length){
   if(checkoutErrorOwner!==uid)openTechCheckout(uid,tech);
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
