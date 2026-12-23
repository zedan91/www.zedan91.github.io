'use strict';
const normalize=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const carrierPages={
 jtexpress:'https://www.jtexpress.my/tracking/tracking',jt:'https://www.jtexpress.my/tracking/tracking',
 poslaju:'https://tracking.pos.com.my/tracking',posmalaysia:'https://tracking.pos.com.my/tracking',
 ninjavan:'https://www.ninjavan.co/en-my/tracking',
 gdex:'https://gdexpress.com/our-business/delivery/tools-references/tracking/',
 dhlecommerce:'https://www.dhl.com/my-en/home/tracking/tracking-ecommerce.html',
 easyparcel:'https://easyparcel.com/my/easytrack/',
 grabexpress:'https://express.grab.com/en'
};
const shareDomains={grabexpress:['grab.com','grab.link'],lalamove:['lalamove.com']};
function shareLink(value,courier){
 const raw=String(value||'').trim();
 if(!raw)return '';
 if(raw.length>1024)return '';
 try{
  const url=new URL(raw),domains=shareDomains[normalize(courier)];
  if(url.protocol!=='https:'||url.username||url.password||url.port||!domains?.some(domain=>url.hostname===domain||url.hostname.endsWith('.'+domain)))return '';
  return url.href;
 }catch(_){return '';}
}
function trackingUrl(parcel){
 return shareLink(parcel.trackingLink,parcel.courier)||carrierPages[normalize(parcel.courier)]||'';
}
function publicTrackingParcels(order){
 const raw=Array.isArray(order.shippingLabelParcels)?order.shippingLabelParcels:
  order.trackingNumber?[{number:1,courier:order.courier,trackingNumber:order.trackingNumber}]:[];
 return raw.filter(p=>p.trackingNumber).slice(0,10).map(p=>({
  number:Number(p.number)||1,courier:String(p.courier||''),trackingNumber:String(p.trackingNumber||''),
  trackingUrl:trackingUrl(p)
 }));
}
module.exports={trackingUrl,shareLink,publicTrackingParcels};
