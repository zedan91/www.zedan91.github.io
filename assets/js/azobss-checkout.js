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
if(!hub)return;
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
let openingTech=false,checkoutErrorOwner=null;
async function openTechCheckout(){
 if(openingTech)return;
 const uid=owner();
 openingTech=true;
 checkoutErrorOwner=null;
 stage.innerHTML='<p role="status"></p>';
 let redirecting=false;
 try{
  redirecting=(await window.azobssPcRequestQuote?.())===true;
 }catch(error){
  console.warn('Checkout could not open:',error);
 }finally{
  openingTech=false;
 }
 if(uid!==owner()||!hub.readTech().length){drawCart();return;}
 if(redirecting||stage.hasAttribute('data-pc-customer-owner'))return;
 checkoutErrorOwner=uid;
 stage.innerHTML='<p role="status">Pelayan checkout belum sedia. Cuba lagi sebentar. Barang anda masih dalam troli.</p><button type="button" class="az-pc-shop-btn primary" data-checkout-reopen>Cuba lagi</button>';
 stage.querySelector('[data-checkout-reopen]').addEventListener('click',openTechCheckout);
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
 if(openingTech||stage.hasAttribute('data-pc-customer-owner'))return;
 const uid=owner();
 if(!authReady&&!uid)return;
 const tech=hub.readTech(),digital=hub.readDigital();
 if(techRequested||(tech.length&&!digital.length)){
  if(!uid){
   stage.innerHTML='<p>Log masuk untuk meneruskan checkout.</p><button type="button" class="az-pc-shop-btn primary" data-auth-open="login">Log masuk</button>';
  }else if(tech.length){
   if(checkoutErrorOwner!==uid)openTechCheckout();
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
