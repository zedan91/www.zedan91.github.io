'use strict';

const PREFIX='MARKET-';
const HOLD_MS=30*60*1000;
const isMarketId=id=>typeof id==='string'&&id.startsWith(PREFIX);
const listingId=id=>isMarketId(id)&&/^[a-zA-Z0-9_-]{1,100}$/.test(id.slice(PREFIX.length))?id.slice(PREFIX.length):'';
const stockRef=(db,id)=>db.collection('marketCheckoutStock').doc(id);
const listingRef=(db,id)=>db.collection('marketListings').doc(id);
const orderRef=(db,id)=>db.collection('pcShopOrders').doc(id);
function fail(code,message,status=409){throw Object.assign(new Error(message),{code,status});}

function listingItem(id,listing){
  const cents=Math.round(listing?.price*100);
  const name=typeof listing?.title==='string'?listing.title.trim().slice(0,180):'';
  if(listing?.onlineCheckout!==true||listing.status!=='active'||!name||typeof listing.price!=='number'||!Number.isSafeInteger(cents)||cents<1)return null;
  return {productId:PREFIX+id,name,category:'AZOBSS Market',itemType:'market',qty:1,
    unitPrice:cents/100,priceMode:'azobss-selling',priceStatus:'live',requiresConfirmation:false};
}

function stockStatus(stock,now=Date.now()){
  if(!stock)return 'available';
  if(stock.state==='reserved'&&!stock.attemptId&&Number.isFinite(stock.expiresAtMs)&&stock.expiresAtMs<=now)return 'available';
  return stock.state==='sold'?'sold':'reserved';
}

// A manual sale changes listing visibility only. Do not create an order or release a buyer's hold.
async function setListingStatus(db,body){
  const id=listingId(body?.productId),status=body?.status;
  if(!id||!['sold','active'].includes(status))fail('invalid_listing_status','Invalid listing or status.',400);
  return db.runTransaction(async tx=>{
    const ref=listingRef(db,id);
    const [listing,stock]=await Promise.all([tx.get(ref),tx.get(stockRef(db,id))]);
    const row=listing.data();
    if(!['active','sold'].includes(row?.status))fail('market_not_found','Listing not found.',404);
    const state=stockStatus(stock.data());
    if(state==='reserved')fail('market_reserved','This listing is reserved for checkout.');
    if(state==='sold'&&status==='active')fail('market_paid','An online sale cannot be reopened.');
    if(row.status!==status)tx.update(ref,{status,updatedAt:new Date()});
    return {id,status,canReopen:state!=='sold'};
  });
}

async function readOffer(db,productId){
  const id=listingId(productId);
  if(!id)return {status:'unavailable'};
  const [listing,stock]=await Promise.all([listingRef(db,id).get(),stockRef(db,id).get()]);
  const item=listingItem(id,listing.data()),record=stock.data();
  if(listing.data()?.status==='sold')return {status:'sold'};
  if(!item)return {status:'unavailable'};
  return {item,status:stockStatus(record), ...(
    record?.state==='reserved'&&record.attemptId&&record.expiresAtMs<=Date.now()?{expiredAttemptId:record.attemptId}:{}
  )};
}

// The caller commits these writes in the same transaction as the invoice and idempotency key.
async function prepareHolds(db,tx,items,now){
  return Promise.all(items.map(async item=>{
    const id=listingId(item.productId),ref=stockRef(db,id);
    const [listing,stock]=await Promise.all([tx.get(listingRef(db,id)),tx.get(ref)]);
    const current=listingItem(id,listing.data());
    if(!current||stockStatus(stock.data(),now)!=='available')fail('market_unavailable','Item Market sudah ditempah atau tidak tersedia.');
    if(current.unitPrice!==item.unitPrice||current.name!==item.name)fail('checkout_total_changed','Harga atau butiran item Market telah berubah. Semak semula checkout.');
    return ref;
  }));
}

async function ownedHolds(db,tx,order,attemptId){
  const refs=order.marketListingIds.map(id=>stockRef(db,id));
  const stocks=await Promise.all(refs.map(ref=>tx.get(ref)));
  if(!stocks.every(snap=>{
    const stock=snap.data();
    return stock?.state==='reserved'&&stock.orderId===order.orderId&&(stock.attemptId||undefined)===attemptId;
  }))return null;
  return refs;
}

async function claimPayment(db,orderId,uid,attemptId,now=Date.now()){
  return db.runTransaction(async tx=>{
    const ref=orderRef(db,orderId),row=(await tx.get(ref)).data();
    if(!row?.marketListingIds?.length||row.uid!==uid||row.paymentStatus!=='pending'||row.status!=='awaiting-payment'||
        row.adminTrashed||row.invoiceExpiresAtMs<=now||row.marketPaymentAttemptId)
      fail('market_payment_pending','Tempahan Market tidak aktif atau pautan bayaran sedang disediakan. Semak invois anda.');
    const holds=await ownedHolds(db,tx,row,undefined);
    if(!holds)fail('market_unavailable','Tempahan stok Market ini tidak lagi tersedia.');
    tx.set(ref,{marketPaymentAttemptId:attemptId},{merge:true});
    for(const hold of holds)tx.set(hold,{attemptId},{merge:true});
  });
}

async function soldHolds(db,tx,row,attemptId){
  if(!row.marketListingIds?.length)return [];
  if(row.marketPaymentAttemptId!==attemptId)return null;
  return ownedHolds(db,tx,row,attemptId);
}

async function clearUnsentClaim(db,orderId,attemptId){
  return db.runTransaction(async tx=>{
    const ref=orderRef(db,orderId),row=(await tx.get(ref)).data();
    if(row?.marketPaymentAttemptId!==attemptId||row.paymentStatus!=='pending')return false;
    const holds=await ownedHolds(db,tx,row,attemptId);
    if(!holds)return false;
    tx.set(ref,{marketPaymentAttemptId:null},{merge:true});
    for(const hold of holds)tx.set(hold,{attemptId:null},{merge:true});
    return true;
  });
}

async function releaseClosed(db,tx,row,attemptId,status){
  if(!['cancelled','expired'].includes(status)||row?.paymentStatus!=='pending'||!row.marketListingIds?.length||row.marketPaymentAttemptId!==attemptId)return null;
  const holds=await ownedHolds(db,tx,row,attemptId);
  if(!holds)return null;
  for(const ref of holds)tx.delete(ref);
  return {paymentStatus:'cancelled',fulfillmentStatus:'cancelled',status:'cancelled',updatedAtMs:Date.now()};
}

module.exports={setListingStatus,HOLD_MS,isMarketId,listingId,readOffer,prepareHolds,claimPayment,clearUnsentClaim,soldHolds,releaseClosed};
