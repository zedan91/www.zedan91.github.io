(function(){
'use strict';
const stage=document.getElementById('azCheckoutStage');
const hub=window.AZOBSSCustomerHub1538;
if(!stage||!hub)return;
const params=new URL(location.href).searchParams;
const order=params.get('order')||'';
const documentKind=['invoice','receipt','order'].includes(params.get('document'))?params.get('document'):'quote';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'}).format(value);
const price=value=>Number(String(value??'').replace(/[^0-9.]/g,''))||0;
const owner=()=>String(window.azobssGetCurrentFirebaseUid?.()||'');
let currentOrderOwner=null,authReady=false;
let checkedOnlineReturn=false;
let openingTech=false;
async function openTechCheckout(){
 if(openingTech||!window.azobssPcRequestQuote)return;
 openingTech=true;
 try{await window.azobssPcRequestQuote();}finally{openingTech=false;}
}
async function verifyOnlineReturn(id,uid){
 const status=document.createElement('p');
 status.setAttribute('role','status');
 status.textContent='Sedang mengesahkan bayaran dengan CHIP…';
 stage.replaceChildren(status);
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
 if(stage.querySelector('[data-submit-order],[data-customer-order]'))return;
 const tech=hub.readTech(),digital=hub.readDigital();
 const list=(items,isTech)=>'<ul class="az-checkout-items">'+items.map(item=>{
  const link=hub.productLink(item,isTech),qty=isTech?Math.max(1,Number(item.qty)||1):1;
  const title=esc(item.name||item.productName||'Product');
  return '<li><span>'+(link?'<a href="'+esc(link)+'">'+title+'</a>':title)+' × '+qty+'</span><strong>'+money(price(item.unitPrice??item.price)*qty)+'</strong></li>';
 }).join('')+'</ul>';
 stage.innerHTML=(tech.length?'<section class="az-checkout-section"><h2>Barang dalam troli</h2>'+list(tech,true)+
  '<p>Pilih penghantaran atau ambil sendiri. AZOBSS akan sahkan stok dan jumlah akhir sebelum anda bayar melalui CHIP.</p><button type="button" class="az-pc-shop-btn primary" data-checkout-quote>Teruskan ke Checkout</button> <button type="button" class="az-pc-shop-btn" data-checkout-orders>My Requests &amp; Orders</button></section>':'')+
  (digital.length?'<section class="az-checkout-section"><h2>Software &amp; CAD Tools</h2>'+list(digital,false)+'<div class="az-checkout-digital">'+digital.map((item,index)=>'<button type="button" class="az-pc-shop-btn" data-checkout-digital="'+index+'">Checkout '+esc(item.name||item.productName||'item')+'</button>').join('')+'</div></section>':'')+
  (!tech.length&&!digital.length?'<div><p>Your cart is empty. Open My Requests &amp; Orders for a quote or invoice.</p><button type="button" class="az-pc-shop-btn" data-checkout-orders>My Requests &amp; Orders</button></div>':'');
 stage.querySelector('[data-checkout-quote]')?.addEventListener('click',openTechCheckout);
 stage.querySelector('[data-checkout-orders]')?.addEventListener('click',()=>window.azobssOpenPcRequests(''));
 stage.querySelectorAll('[data-checkout-digital]').forEach(button=>button.onclick=()=>hub.checkoutDigital(digital[Number(button.dataset.checkoutDigital)]));
 if(tech.length&&owner()&&(params.get('tech')==='1'||!digital.length)){
  params.delete('tech');
  history.replaceState(null,'',location.pathname+(params.size?'?'+params:''));
  openTechCheckout();
 }
}
window.addEventListener('azobss:auth-state-ready',()=>{authReady=true;drawCart();});
for(const name of ['azobss-pc-list-updated','azobss-shop-cart-updated','azobss:checkout-account-change','storage'])window.addEventListener(name,drawCart);
if(order&&!owner())setTimeout(()=>{if(currentOrderOwner===null){authReady=true;drawCart();}},2500);
drawCart();
})();
