'use strict';

const {createHmac,randomUUID,timingSafeEqual}=require('node:crypto');

const PICKUP='Pickup at AZOBSS';
const COURIER='Courier';
const VEHICLES={
  motorcycle:{kg:10,cm:[40,40,40],min:500,cap:15},
  car:{kg:40,cm:[50,50,50],min:500,cap:25},
  van:{kg:500,cm:[170,100,120],min:2000,cap:50}
};
const FIXED_DELIVERY={motorcycle:10,car:25,van:60};
const DEFAULTS={
  fixedDelivery:FIXED_DELIVERY,
  location:{name:'AZOBSS',address:'Tingkat 1, 30-1B, Jalan Pinggiran 2/2, Pinggiran Batu Caves, 68100 Batu Caves, Selangor, Malaysia',mapsListingUrl:'',latitude:3.255498,longitude:101.694146,phone:'+601135600723',website:'https://www.azobss.com',
    hours:'Berdasarkan Tempahan / Sila Hubungi Terlebih Dahulu',instructions:'Urusan pembelian, pengambilan dan perkhidmatan adalah berdasarkan tempahan. Sila hubungi AZOBSS sebelum hadir.'},
  pickup:true,delivery:true,manual:true,subsidyEnabled:false,maxKm:10,marginReserve:0,marginShare:0,
  minCharge:0,maxCharge:0,categories:[],vehicles:Object.fromEntries(Object.entries(VEHICLES).map(([k,v])=>[k,{min:v.min,cap:v.cap}]))
};
const clean=(v,max)=>String(v??'').trim().slice(0,max);
function fail(code,message,status=400){throw Object.assign(new Error(message),{code,status});}
function number(value,max,min=0){
  const n=Number(value);
  if(value===''||value==null||typeof value==='boolean'||!Number.isFinite(n)||n<min||n>max)fail('invalid_shipping_value','Masukkan nilai penghantaran yang sah.');
  return n;
}
const rm=value=>Math.round(number(value,1e7)*100)/100;
function pin(raw){
  if(raw==null)return null;
  return {latitude:number(raw.latitude,90,-90),longitude:number(raw.longitude,180,-180)};
}
function pickupSlot(value){
  const slot=clean(value,32);
  if(!slot)return '';
  const localTime=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  const time=new Date(slot+'Z');
  if(!localTime.test(slot)||!Number.isFinite(time.getTime())||time.toISOString().slice(0,16)!==slot)
    fail('pickup_slot','Pilih tarikh dan masa pengambilan yang sah (waktu Malaysia).');
  return slot;
}
function listingUrl(value){
  const text=clean(value,2048);
  if(!text)return '';
  let url;
  try{url=new URL(text);}catch{}
  if(url?.protocol==='https:'&&!url.username&&!url.password&&!url.port&&(
    (url.hostname==='maps.app.goo.gl'&&/^\/[a-zA-Z0-9_-]{5,100}\/?$/.test(url.pathname))||
    (['www.google.com','maps.google.com','www.google.com.my'].includes(url.hostname)&&/^\/maps\/place\/[^/]+/.test(url.pathname))
  ))return url.href;
  fail('pickup_listing','Gunakan pautan Kongsi daripada profil perniagaan Google Maps yang sudah disahkan.');
}
function normalizeSettings(raw={}){
  const location={...DEFAULTS.location,...raw.location};
  const address=clean(location.address,400)||DEFAULTS.location.address,phone=clean(location.phone,20);
  if(address&&(!/\bTingkat\s+1\b/i.test(address)||address.length<18))fail('pickup_address','Alamat penuh mesti menyertakan Tingkat 1.');
  if(!/^\+60\d{8,10}$/.test(phone))fail('pickup_phone','Gunakan nombor telefon format +60.');
  let website;
  try {website=new URL(location.website);} catch {fail('pickup_website','Masukkan URL HTTPS yang sah.');}
  if(website.protocol!=='https:'||website.username||website.password)fail('pickup_website','Masukkan URL HTTPS yang sah.');
  const result={
    location:{...pin(location),name:clean(location.name,60)||'AZOBSS',address,phone,mapsListingUrl:listingUrl(location.mapsListingUrl),website:website.href,hours:clean(location.hours,150),instructions:clean(location.instructions,400)},
    pickup:raw.pickup!==false,delivery:raw.delivery!==false,manual:raw.manual!==false,subsidyEnabled:raw.subsidyEnabled===true,
    maxKm:number(raw.maxKm??10,100),marginReserve:rm(raw.marginReserve??0),marginShare:number(raw.marginShare??0,100),
    fixedDelivery:{motorcycle:FIXED_DELIVERY.motorcycle,car:Math.round(number(raw.fixedDelivery?.car??FIXED_DELIVERY.car,10000,1)*100)/100,van:Math.round(number(raw.fixedDelivery?.van??FIXED_DELIVERY.van,10000,1)*100)/100},
    minCharge:rm(raw.minCharge??0),maxCharge:rm(raw.maxCharge??0),
    categories:[...new Set((Array.isArray(raw.categories)?raw.categories:[]).slice(0,150).map(x=>clean(x,80).toLowerCase()).filter(Boolean))],
    vehicles:Object.fromEntries(Object.entries(DEFAULTS.vehicles).map(([k,v])=>[k,{min:rm(raw.vehicles?.[k]?.min??v.min),cap:rm(raw.vehicles?.[k]?.cap??v.cap)}]))
  };
  if(result.maxCharge&&result.minCharge>result.maxCharge)fail('shipping_range','Caj minimum melebihi caj maksimum.');
  return result;
}
function packageDetails(raw){
  if(!raw||typeof raw!=='object')fail('package_required','Masukkan berat dan dimensi bungkusan sebenar.');
  return {kg:number(raw.kg,1000,0.001),length:number(raw.length,500,0.1),width:number(raw.width,500,0.1),height:number(raw.height,500,0.1),
    type:clean(raw.type,80),fragile:raw.fragile===true,handling:clean(raw.handling,200),eligible:raw.eligible===true};
}
function vehicleFits(key,box){
  const v=VEHICLES[key];
  const sorted=values=>values.slice().sort((a,b)=>a-b);
  return !!v&&box.kg<=v.kg&&sorted([box.length,box.width,box.height]).every((n,i)=>n<=sorted(v.cm)[i])&&(key!=='motorcycle'||!box.fragile&&!box.handling);
}
function packing(items,packages,measured){
  const units=items.flatMap(item=>Array.from({length:item.qty},()=>packages[item.productId]||null));
  if(!units.length)return null;
  if(measured){
    const box=packageDetails(measured);
    if(units.every(Boolean)&&box.kg+0.001<units.reduce((sum,x)=>sum+x.kg,0))fail('package_weight','Berat gabungan kurang daripada jumlah berat item.');
    const measuredDimensions=[box.length,box.width,box.height].sort((a,b)=>a-b);
    if(units.some(x=>x&&[x.length,x.width,x.height].sort((a,b)=>a-b).some((n,i)=>n>measuredDimensions[i])))fail('package_size','Ukuran gabungan lebih kecil daripada bungkusan produk.');
    return {...box,fragile:box.fragile||units.some(x=>x?.fragile),handling:box.handling||units.find(x=>x?.handling)?.handling||''};
  }
  if(units.some(x=>!x))return null;
  // Each prepacked carton rests flat on the same stack. Only height adds up.
  const dimensions=units.map(x=>[x.length,x.width,x.height].sort((a,b)=>b-a));
  return {kg:units.reduce((sum,x)=>sum+x.kg,0),length:Math.max(...dimensions.map(x=>x[0])),width:Math.max(...dimensions.map(x=>x[1])),
    height:dimensions.reduce((sum,x)=>sum+x[2],0),fragile:units.some(x=>x.fragile),handling:units.find(x=>x.handling)?.handling||''};
}
const PARCEL_CHARGE=9;
const SENSITIVE_PARCEL_CHARGE=85;
const CHECKOUT_SHIPPING_DISCOUNT={minimumSubtotal:5000,maximumDiscount:85};
const CHECKOUT_MINIMUM_MARGIN_PER_UNIT=20;
const PARCEL_DIVISOR=5000;
const EXTRA_KG_CHARGE=5;
const SMALL_ACCESSORIES=new Set(['usb flash drives','usb otg drives','memory cards']);
const BULKY_CATEGORIES=/\b(?:pc builds?|office pcs?|gaming pcs?|desktop pcs?|desktop computers?|desktops?|workstations?|all[ -]in[ -]one|monitors?|interactive displays?|cases?|chassis|printers?|ups|soundbars?|projectors?)\b/i;
const BULKY_EXCEPTIONS=/\b(?:mini pcs?|desktop memory|desktop external drives|workstation graphics|workstation laptops?|mobile workstations?|case fans)\b/i;

function sensitiveParcel(item,category,measured){
  if(measured?.fragile)return true;
  const details=[item.name,...(item.specs||[])].join(' ');
  if(/\binteractive displays?\b/.test(category))return true;
  if(/\bmonitors?\b/.test(category)){
    const inches=details.match(/(?:screen size|display size)\s*:\s*(\d+(?:\.\d+)?)/i)||
      details.match(/\b(\d{2}(?:\.\d+)?)\s*(?:["″”]|-?\s*(?:inch(?:es)?|inci)\b)/i);
    return Number(inches?.[1])>=31.5||(measured&&Math.max(measured.length,measured.width,measured.height)>=80);
  }
  const gamingPc=/\bgaming (?:pcs?|desktops?)\b/i;
  if(gamingPc.test(category))return true;
  const desktop=['desktop','pc-build','prebuilt'].includes(item.itemType)||
    /\b(?:pc builds?|office pcs?|desktop pcs?|desktop computers?|desktops?|workstations?)\b/.test(category);
  if(!desktop||BULKY_EXCEPTIONS.test(category))return false;
  const dedicatedGpu=/\b(?:RTX\s*A?|GTX|RX|Arc\s+[AB])[\s-]*\d{3,4}(?:\s*(?:TI|XT|XTX|SUPER))?\b/i.test(details);
  return gamingPc.test(details)||dedicatedGpu||(item.itemType==='pc-build'&&!/\boffice\b/i.test(details));
}

function parcelProfile(item,measured){
  const category=String(item.category||'').toLowerCase().trim();
  const small=SMALL_ACCESSORIES.has(category);
  const sensitive=Boolean(sensitiveParcel(item,category,measured));
  const mini=/\b(?:mini[\s-]+pcs?|nucs?)\b/.test(category)||(!/\blaptops?\b/.test(category)&&/\bASUS\s+NUC\b/i.test(item.name||''));
  const display=/\b(?:monitors?|interactive displays?)\b/.test(category);
  const bulky=!mini&&!BULKY_EXCEPTIONS.test(category)&&
    (['desktop','pc-build','prebuilt'].includes(item.itemType)||BULKY_CATEGORIES.test(category));
  // The fallback dimensions represent a packed item, including protective packaging.
  const fallback=display?(sensitive?[10,85,55,20]:[7,70,48,20]):
    mini?[2.5,33,26,15]:
    /printer/.test(category)?[10,56,46,34]:
    bulky?[9,52,44,30]:
    small?[0.15,16,12,2]:
    /keyboard/.test(category)?[1,48,18,5]:
    /^(?:mice|mouse)$/.test(category)?[0.3,16,11,4]:
    /laptop|notebook/.test(category)&&!/memory/.test(category)?[3.5,48,34,13]:
    item.itemType==='service-part'?[0.9,24,17,8]:[1.3,33,23,12];
  const [kg,length,width,height]=fallback;
  const spec=measured||{kg,length,width,height};
  const sides=[spec.length,spec.width,spec.height].sort((a,b)=>b-a);
  return {kg:spec.kg,length:sides[0],width:sides[1],height:sides[2],small,
    bulky:bulky||sensitive||!!spec.handling,sensitive,separate:display&&sensitive,estimated:!measured,count:1};
}

function combineParcels(box,unit){
  // Place the prepacked item flat on the stack, preserving its outer dimensions.
  return {kg:box.kg+unit.kg,length:Math.max(box.length,unit.length),width:Math.max(box.width,unit.width),
    height:box.height+unit.height,small:box.small&&unit.small,bulky:box.bulky||unit.bulky,
    sensitive:box.sensitive||unit.sensitive,estimated:box.estimated||unit.estimated,count:box.count+1};
}

const PARCEL_MAX_KG=30;
function priceParcel(box,rates,onLimit){
  const {kg,length,width,height}=box;
  const longest=Math.max(length,width,height);
  const cm=length+width+height;
  const volumetric=length*width*height/PARCEL_DIVISOR;
  const billableKg=Math.ceil(Math.round(Math.max(kg,volumetric)*1e6)/1e6);
  if(longest>100||cm>200||billableKg>PARCEL_MAX_KG){
    // Only an individual parcel can block checkout. A stack that does not fit can be split.
    if(onLimit){
      const weight=kg>PARCEL_MAX_KG;
      const kind=weight?'weight':longest>100||cm>200?'size':'volumetric';
      onLimit({kind,kg:weight?kg:kind==='volumetric'?billableKg:undefined,maxKg:PARCEL_MAX_KG,estimated:box.estimated});
    }
    return null;
  }
  const small=box.small&&!box.bulky&&Math.max(kg,volumetric)<=0.5&&length<=25&&width<=18&&height<=6;
  const large=box.bulky||longest>60||cm>120||billableKg>10;
  const tier=box.sensitive?'sensitive':small?'small':large?'large':'standard';
  const includedKg=small?0.5:large?20:5;
  const largeBase=Math.max(rates.van,rates.car);
  const baseCharge=box.sensitive?Math.max(SENSITIVE_PARCEL_CHARGE,largeBase):small?PARCEL_CHARGE:large?largeBase:rates.car;
  const extraCharge=small?0:Math.max(0,billableKg-includedKg)*EXTRA_KG_CHARGE;
  return {tier,includedKg,baseCharge,extraCharge,charge:rm(baseCharge+extraCharge),
    itemCount:box.count,kg:Math.round(kg*100)/100,volumetricKg:Math.round(volumetric*100)/100,
    billableKg:small?Math.round(Math.max(kg,volumetric)*100)/100:billableKg,estimated:box.estimated};
}

function canStack(box,unit){
  return !box.separate&&!unit.separate&&!(box.bulky&&unit.bulky);
}

function parcelQuote(parcels){
  return {service:'parcel',charge:rm(parcels.reduce((sum,p)=>sum+p.charge,0)),parcels};
}

// Keep the previous packing as a valid upper bound even for very large baskets.
function greedyParcels(units,rates){
  const parcels=[];
  for(const unit of units){
    const alone=priceParcel(unit,rates);
    let best=-1,lowestIncrease=alone.charge,combined,price;
    for(let index=0;index<parcels.length;index++){
      const parcel=parcels[index];
      if(!canStack(parcel.box,unit))continue;
      // Repeated units of one line share a profile. A changed parcel is
      // replaced below, so only unchanged stacks reuse the last trial.
      if(parcel.lastUnit!==unit){
        parcel.lastUnit=unit;
        parcel.trial=combineParcels(parcel.box,unit);
        parcel.trialPrice=priceParcel(parcel.trial,rates);
      }
      const box=parcel.trial,candidate=parcel.trialPrice;
      if(!candidate)continue;
      const increase=candidate.charge-parcel.price.charge;
      if(increase<=lowestIncrease){
        best=index;lowestIncrease=increase;combined=box;price=candidate;
      }
    }
    if(best<0)parcels.push({box:unit,price:alone});
    else parcels[best]={box:combined,price};
  }
  return parcelQuote(parcels.map(p=>p.price));
}

function packagingSen(p){
  return p.tier==='large'||p.tier==='sensitive'?1000:500;
}

function cheapestParcels(units,rates,discount){
  if(units.every(u=>u.bulky||u.separate))return parcelQuote(units.map(u=>priceParcel(u,rates)));
  let best=greedyParcels(units,rates);
  if(units.length===1)return best;
  // A single parcel at the minimum possible base rate cannot be improved.
  const floor=units.some(u=>u.small)?Math.min(rates.car,PARCEL_CHARGE):rates.car;
  if(best.parcels.length===1&&best.charge<=floor)return best;
  const eligible=discount&&discount.subtotal>=CHECKOUT_SHIPPING_DISCOUNT.minimumSubtotal;
  const net=q=>eligible?discountCheckoutShipping(q,discount.items,discount.subtotal,discount.marginReserve).charge:q.charge;
  let bestNet=net(best);
  function consider(q){
    const cost=net(q);
    if(cost<bestNet||(cost===bestNet&&(q.charge<best.charge||
      (q.charge===best.charge&&q.parcels.length<best.parcels.length)))){
      best=q;bestNet=cost;
    }
  }

  function compareOtherOrders(){
    consider(greedyParcels(units.slice().reverse(),rates));
    consider(greedyParcels(units.slice().sort((a,b)=>a.kg-b.kg),rates));
    return best;
  }
  if(units.length>128)return compareOtherOrders();

  // Count equivalent units once. Every partition has one parcel containing
  // the first remaining unit. Enumerate those parcels, then reuse the best
  // solutions for the remaining counts, regardless of earlier grouping.
  const groups=new Map(),fixed=[];
  for(const unit of units){
    if(unit.separate){fixed.push(priceParcel(unit,rates));continue}
    const key=JSON.stringify(unit);
    if(!groups.has(key))groups.set(key,{unit,qty:0});
    groups.get(key).qty++;
  }
  const types=Array.from(groups.values(),g=>g.unit);
  const left=Array.from(groups.values(),g=>g.qty);
  // Encode the remaining quantities in mixed radix. Removing one unit now
  // subtracts its stride instead of serializing the entire cart on every visit.
  // For huge state spaces encode the largest safe suffix. While any prefix
  // remains, use the original string key so no two states can round together.
  const stride=left.map(()=>0);
  let states=1,suffix=left.length;
  while(suffix>0){
    const next=states*(left[suffix-1]+1);
    if(!Number.isSafeInteger(next))break;
    stride[--suffix]=states;
    states=next;
  }
  const memo=new Map(),empty=[{sen:0,packing:0,count:0}];
  // The same visit order and fixed budget must be used for quotes and orders.
  let budget=180000;
  function solve(first,code){
    while(first<left.length&&!left[first])first++;
    if(first===left.length)return empty;
    const key=first>=suffix?code:left.join(',');
    const cached=memo.get(key);
    if(cached)return cached;
    const plans=[];
    function visit(box,from,remaining){
      const price=priceParcel(box,rates);
      if(!price)return;
      const fee=Math.round(price.charge*100),packing=eligible?packagingSen(price):0;
      const tails=solve(first,remaining);
      for(let t=0;t<tails.length;t++){
        const tail=tails[t],sen=fee+tail.sen,pack=packing+tail.packing,count=tail.count+1;
        // Keep trade-offs between gross courier price and the packaging
        // allowance used for shipping subsidies. Prefer fewer parcels on ties.
        let dominated=false;
        for(let i=0;i<plans.length;i++){
          const p=plans[i];
          if(p.sen<=sen&&p.packing<=pack&&(p.sen<sen||p.packing<pack||p.count<=count)){
            dominated=true;break;
          }
        }
        if(dominated)continue;
        for(let i=plans.length-1;i>=0;i--){
          if(sen<=plans[i].sen&&pack<=plans[i].packing)plans.splice(i,1);
        }
        plans.push({sen,packing:pack,count,price,tail});
      }
      for(let j=from;j<types.length&&budget>0;j++){
        if(!left[j]||!canStack(box,types[j]))continue;
        budget--;
        left[j]--;
        visit(combineParcels(box,types[j]),j,remaining-stride[j]);
        left[j]++;
      }
    }
    left[first]--;
    visit(types[first],first,code-stride[first]);
    left[first]++;
    memo.set(key,plans);
    return plans;
  }
  for(let p of solve(0,states-1)){
    const prices=fixed.slice();
    while(p.price){prices.push(p.price);p=p.tail}
    consider(parcelQuote(prices));
  }
  return budget>0?best:compareOtherOrders();
}

function checkoutParcelRate(items,packages,rates,onLimit,discount){
  if(!items.length)return null;
  if(items.length===1&&items[0].qty===1&&items[0].itemType==='service-part'){
    const box=packages[items[0].productId];
    if(!box||vehicleFits('motorcycle',box))return {vehicle:'motorcycle',charge:rates.motorcycle};
  }
  const units=items.flatMap(item=>Array(item.qty).fill(parcelProfile(item,packages[item.productId])));
  units.sort((a,b)=>b.length*b.width*b.height-a.length*a.width*a.height||b.kg-a.kg);
  for(const unit of units)if(!priceParcel(unit,rates,onLimit))return null;
  return cheapestParcels(units,rates,discount);
}

function discountCheckoutShipping(courier,items,subtotal,marginReserve){
  if(!courier?.parcels?.length||subtotal<CHECKOUT_SHIPPING_DISCOUNT.minimumSubtotal)return courier;
  if(!items.every(item=>item.itemType!=='service-part'&&Number.isFinite(item.unitCost)&&item.unitCost>0))return courier;

  const toSen=amount=>Math.round(amount*100);
  const cost=items.reduce((sum,item)=>sum+toSen(item.unitCost)*item.qty,0);
  const units=items.reduce((sum,item)=>sum+item.qty,0);
  const reserve=toSen(Math.max(marginReserve||0,units*CHECKOUT_MINIMUM_MARGIN_PER_UNIT));
  // Budget conservatively for payment on the full total before the discount.
  const fee=Math.max(200,Math.ceil((toSen(subtotal)+toSen(courier.charge))*0.02));
  const packaging=courier.parcels.reduce((sum,parcel)=>sum+packagingSen(parcel),0);
  const budget=Math.max(0,toSen(subtotal)-cost-fee-packaging-reserve);
  const subsidy=Math.min(toSen(courier.charge),toSen(CHECKOUT_SHIPPING_DISCOUNT.maximumDiscount),budget);
  return subsidy?{...courier,charge:(toSen(courier.charge)-subsidy)/100,subsidy:subsidy/100}:courier;
}

function calculate(settings,items,packages,{itemTotal,cost,km,vehicle}){
  const subtotal=rm(itemTotal),actual=rm(cost),rule=settings.vehicles[vehicle];
  const knownCosts=items.length>0&&items.every(x=>Number.isFinite(x.unitCost)&&x.unitCost>0&&Number.isInteger(x.qty)&&x.qty>0);
  const margin=knownCosts?subtotal-items.reduce((sum,x)=>sum+x.unitCost*x.qty,0):0;
  const eligible=settings.subsidyEnabled&&rule&&subtotal>=rule.min&&Number.isFinite(km)&&km>=0&&km<=settings.maxKm&&knownCosts&&
    items.every(x=>packages[x.productId]?.eligible&&settings.categories.includes(String(x.category||'').toLowerCase()));
  const budget=Math.max(0,Math.min(margin-settings.marginReserve,margin*settings.marginShare/100));
  const subsidy=eligible?Math.floor(Math.min(actual,rule.cap,budget)*100+1e-7)/100:0;
  const charge=rm(actual-subsidy);
  if((charge>0&&charge<settings.minCharge)||(settings.maxCharge&&charge>settings.maxCharge))fail('shipping_outside_limits','Caj penghantaran di luar had. Semak tetapan atau quotation.');
  return {cost:actual,subsidy,charge,km:Number.isFinite(km)?km:null,vehicle};
}
async function providerJson(fetcher,url,options){
  const response=await fetcher(url,{...options,signal:AbortSignal.timeout(7000)});
  if(!response.ok)throw new Error('Provider unavailable');
  return response.json();
}
function integration(env=process.env,fetcher=fetch){
  const maps=env.PC_SHIPPING_GOOGLE_MAPS_KEY;
  const mode=env.PC_SHIPPING_LALAMOVE_MODE;
  const live=mode==='production'&&!!env.PC_SHIPPING_LALAMOVE_KEY&&!!env.PC_SHIPPING_LALAMOVE_SECRET;
  const sandbox=mode==='sandbox'&&!!env.PC_SHIPPING_LALAMOVE_KEY&&!!env.PC_SHIPPING_LALAMOVE_SECRET;
  const serviceTypes={motorcycle:env.PC_SHIPPING_LALAMOVE_MOTORCYCLE,car:env.PC_SHIPPING_LALAMOVE_CAR,van:env.PC_SHIPPING_LALAMOVE_VAN};
  async function carrier(method,path,data,requestId=randomUUID()){
    const ts=String(Date.now()),body=data?JSON.stringify({data}):'';
    const signature=createHmac('sha256',env.PC_SHIPPING_LALAMOVE_SECRET).update(ts+'\r\n'+method+'\r\n'+path+'\r\n\r\n'+body).digest('hex');
    return providerJson(fetcher,(live?'https://rest.lalamove.com':'https://rest.sandbox.lalamove.com')+path,{method,
      headers:{'Content-Type':'application/json',Authorization:'hmac '+env.PC_SHIPPING_LALAMOVE_KEY+':'+ts+':'+signature,Market:'MY','Request-ID':requestId},
      ...(body?{body}:{})});
  }
  return {
    maps:!!maps,lalamove:live?'production':sandbox?'sandbox':'off',booking:live&&env.PC_SHIPPING_LALAMOVE_BOOKING==='1',
    webhook(path,event,now=Date.now()){
      if(!live||event?.apiKey!==env.PC_SHIPPING_LALAMOVE_KEY||!event.data||!/^[0-9a-f]{64}$/i.test(event.signature||''))return false;
      const stamp=Number(event.timestamp);
      const at=stamp<1e12?stamp*1000:stamp;
      if(!Number.isFinite(at)||at>now+300000||at<now-86400000)return false;
      const signed=[String(event.timestamp),'POST',path,'',JSON.stringify(event.data)].join('\n');
      const expected=createHmac('sha256',env.PC_SHIPPING_LALAMOVE_SECRET).update(signed).digest();
      return timingSafeEqual(expected,Buffer.from(event.signature,'hex'));
    },
    async addresses(query,location){
      if(!maps) return [];
      const result=await providerJson(fetcher,'https://places.googleapis.com/v1/places:searchText',{method:'POST',
        headers:{'Content-Type':'application/json','X-Goog-Api-Key':maps,'X-Goog-FieldMask':'places.formattedAddress,places.location'},
        body:JSON.stringify({textQuery:query,regionCode:'MY',pageSize:5,locationBias:{circle:{center:{latitude:location.latitude,longitude:location.longitude},radius:25000}}})});
      return (result.places||[]).slice(0,5).flatMap(p=>p.location&&p.formattedAddress?[{address:clean(p.formattedAddress,500),pin:pin(p.location)}]:[]);
    },
    async roadKm(from,to){
      if(!maps||!to)return null;
      const waypoint=({latitude,longitude})=>({location:{latLng:{latitude,longitude}}});
      const result=await providerJson(fetcher,'https://routes.googleapis.com/directions/v2:computeRoutes',{method:'POST',
        headers:{'Content-Type':'application/json','X-Goog-Api-Key':maps,'X-Goog-FieldMask':'routes.distanceMeters'},
        body:JSON.stringify({origin:waypoint(from),destination:waypoint(to),travelMode:'DRIVE'})});
      const distance=result.routes?.[0]?.distanceMeters;
      return Number.isFinite(distance)&&distance>=0?distance/1000:null;
    },
    async quotation(from,to,vehicle,box){
      if(!(live||sandbox)||!serviceTypes[vehicle]||!to)return null;
      const stop=({latitude,longitude,address})=>({coordinates:{lat:String(latitude),lng:String(longitude)},...(address?{address}:{})});
      const result=await carrier('POST','/v3/quotations',{serviceType:serviceTypes[vehicle],stops:[stop(from),stop(to)],language:'en_MY',
        ...(box.fragile?{item:{quantity:'1',handlingInstructions:['FRAGILE']}}:{})});
      const data=result.data,expiresAtMs=Date.parse(data?.expiresAt);
      if(!data?.quotationId||data.priceBreakdown?.currency!=='MYR'||!(expiresAtMs>Date.now()))return null;
      const meters=data.distance?.unit==='m'?Number(data.distance.value):NaN;
      return {id:clean(data.quotationId,100),expiresAtMs,cost:rm(data.priceBreakdown.total),source:live?'lalamove':'sandbox',
        stopIds:(data.stops||[]).map(x=>clean(x.stopId,100)),km:Number.isFinite(meters)&&meters>=0?meters/1000:null};
    },
    async book(quote,from,row,requestId){
      if(!this.booking||quote.stopIds.length!==2||quote.stopIds.some(id=>!id))throw Error('Booking unavailable');
      const phone=String(row.customerPhone||'').replace(/[^+\d]/g,'').replace(/^0/,'+60').replace(/^60/,'+60');
      const result=await carrier('POST','/v3/orders',{quotationId:quote.id,
        sender:{stopId:quote.stopIds[0],name:from.name,phone:from.phone},
        recipients:[{stopId:quote.stopIds[1],name:row.customerName,phone}],metadata:{azobssOrderId:row.orderId}},requestId);
      return carrierOrder(result);
    },
    async track(id){return carrierOrder(await carrier('GET','/v3/orders/'+encodeURIComponent(id)));}
  };
}
function carrierOrder(result){
  const data=result?.data;
  if(!/^\d{1,100}$/.test(String(data?.orderId||'')))throw Error('Carrier order unavailable');
  let link='';
  try{
    const url=new URL(data.shareLink);
    if(url.protocol==='https:'&&url.hostname==='share.lalamove.com')link=url.href;
  }catch{}
  return {id:clean(data.orderId,100),status:clean(data.status,60),link};
}
function customerDelivery(row){
  if(!row.delivery)return undefined;
  const {state,charge,subsidy,km,vehicle,service,expiresAtMs}=row.delivery;
  return {state,charge,subsidy,km:km??null,vehicle:vehicle||'',expiresAtMs:expiresAtMs||0,...(service?{service}:{}),
    address:row.shippingMethod===COURIER?row.customerAddress||'':'',pickupLocation:row.pickupLocation||null,pickupRequestedSlot:row.pickupRequestedSlot||'',pickupConfirmedSlot:row.pickupConfirmedSlot||'',
    trackingUrl:row.carrierBooking?.link||'',carrierStatus:row.carrierBooking?.id?row.carrierBooking.status:''};
}
function customerFulfillmentMessage(row) {
  if(row.paymentStatus!=='paid'||['cancelled','refunded','completed','delivered'].includes(row.status))return '';
  if(row.shippingMethod===PICKUP){
    return row.fulfillmentStatus==='ready-for-pickup'
      ?'Pesanan anda telah tiba dan kini sedia diambil di kedai AZOBSS. Sila tunjukkan nombor pesanan semasa kutipan.'
      :'Bayaran anda telah disahkan. Kami akan maklumkan apabila pesanan anda sedia diambil di kedai AZOBSS.';
  }
  if(row.shippingMethod!==COURIER)return '';
  const courier=row.courier?row.courier:'pihak kurier';
  const transit=row.courierBusinessDays?' Anggaran tiba dalam '+row.courierBusinessDays+' hari bekerja selepas diserahkan kepada kurier.':'';
  if(['shipped','in-transit'].includes(row.fulfillmentStatus)){
    return 'Pesanan anda telah diserahkan kepada '+courier+'.'+transit;
  }
  const dispatch=row.dispatchBusinessDays
    ?' Pesanan anda dijangka diserahkan kepada kurier dalam '+row.dispatchBusinessDays+' hari bekerja selepas bayaran disahkan.'
    :' Kami sedang menyediakan pesanan anda dan akan memaklumkan anggaran penghantaran sebaik sahaja disahkan.';
  return 'Bayaran anda telah disahkan.'+dispatch+transit;
}
module.exports={FIXED_DELIVERY,PICKUP,COURIER,VEHICLES,DEFAULTS,normalizeSettings,pickupSlot,pin,packageDetails,vehicleFits,packing,checkoutParcelRate,discountCheckoutShipping,PARCEL_CHARGE,SENSITIVE_PARCEL_CHARGE,CHECKOUT_SHIPPING_DISCOUNT,calculate,integration,customerDelivery,customerFulfillmentMessage,carrierOrder,fail,rm,clean};
