(function () {
  'use strict';
  const api='https://azobss-backend.onrender.com/api';
  const esc=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const fallback={name:'AZOBSS',address:'Tingkat 1, 30-1B, Jalan Pinggiran 2/2, Taman Pinggiran, 68100 Batu Caves, Selangor',cid:'4345884322807141097',latitude:3.2554988,longitude:101.6941377,phone:'+601135600723',website:'https://www.azobss.com',
    hours:'By appointment. Please call ahead.',instructions:'Purchases, pickups and services are by appointment. Please contact AZOBSS before visiting.'};
  const money=n=>new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'}).format(n);
  let config;
  async function getConfig(){
    if(!config)config=fetch(api+'/pc-shop/shipping-settings',{signal:AbortSignal.timeout(8000),cache:'no-store'})
      .then(async response=>{if(!response.ok)throw Error('Unable to load the store location.');return response.json();})
      .catch(()=>{config=null;return {location:fallback,pickup:true,delivery:true,places:false};});
    return config;
  }
  function englishStoreText(value){
    switch(value){
      case 'Sila hubungi AZOBSS untuk membuat janji temu sebelum hadir.':return 'Please contact AZOBSS to arrange an appointment before visiting.';
      case 'Berdasarkan Tempahan / Sila Hubungi Terlebih Dahulu':return 'By appointment. Please call ahead.';
      case 'Urusan pembelian, pengambilan dan perkhidmatan adalah berdasarkan tempahan. Sila hubungi AZOBSS sebelum hadir.':return fallback.instructions;
      default:return value;
    }
  }
  function locationCard(location=fallback,embed=false){
    if(location===fallback)location=window.AZStore?.current||fallback;
    const point=encodeURIComponent(location.latitude+','+location.longitude),phone=String(location.phone).replace(/[^+\d]/g,'');
    const link=(url,label)=>'<a class="az-pc-shop-btn" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+label+'</a>';
    return '<section class="az-tech-location"><strong>'+esc(location.name)+'</strong><p>'+esc(location.address||fallback.address)+
      '<br>'+esc(phone==='+601135600723'?'011-3560 0723':phone)+'<br>'+esc((location.appointment?'By appointment · ':'')+englishStoreText(location.hours))+'</p>'+
      '<p>'+esc(englishStoreText(location.instructions))+'</p><div class="az-tech-actions">'+link(location.mapsListingUrl||'https://www.google.com/maps/search/?api=1&query='+point,'Open Google Maps')+
      link(window.AZStore?.directions(location)||location.mapsListingUrl||mapsSearch(point),'Get Directions')+link('tel:'+phone,'Call AZOBSS')+
      link('https://wa.me/'+phone.replace(/^\+/,''),'WhatsApp')+link(location.website,'Website')+
      '<button type="button" class="az-pc-shop-btn" data-az-tech-copy="'+esc(location.address||fallback.address)+'">Copy Address</button>'+
      '<button type="button" class="az-pc-shop-btn" data-az-tech-copy="'+esc(location.latitude+', '+location.longitude)+'">Copy Coordinates</button></div><small role="status" data-az-tech-copy-status></small>'+
      (embed?'<iframe title="AZOBSS on Google Maps" loading="lazy" referrerpolicy="no-referrer" src="https://maps.google.com/maps?q='+point+'&amp;z=17&amp;output=embed"></iframe>':'')+'</section>';
  }
  const mapsSearch=query=>query?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query):'https://www.google.com/maps/';
  const mapLink=p=>mapsSearch(p.latitude+','+p.longitude);
  function validPin(p){
    return p&&p.latitude!==''&&p.longitude!==''&&p.latitude!=null&&p.longitude!=null&&
      Math.abs(Number(p.latitude))<=90&&Math.abs(Number(p.longitude))<=180
      ?{latitude:Number(p.latitude),longitude:Number(p.longitude)}:null;
  }
  const pickupLocation='<div id="azTechPickup" class="span-2" hidden><div data-az-pickup-location>'+locationCard()+'</div>';
  const pickupCheckout=pickupLocation+'<small>We’ll let you know when your order is ready for pickup.</small></div>';
  const checkout=pickupLocation+
    '<label class="az-tech-pickup-slot">Preferred pickup time (Malaysia time)<input id="azTechPickupSlot" type="datetime-local"></label>'+
    '<small>AZOBSS will confirm your pickup time after reviewing your order.</small></div>'+
    '<div id="azTechDelivery" class="span-2 az-tech-location" hidden>'+
    '<p>We check shipping charges before issuing your invoice.</p>'+
    '<div class="az-tech-pin-heading"><strong>Delivery Location</strong><small>Optional</small></div>'+
    '<p class="az-tech-pin-help">Your full address is enough. If you are at the delivery address, you can add your current location.</p>'+
    '<button class="az-pc-shop-btn az-tech-use-location" id="azTechUseLocation" type="button">Use Current Location</button>'+
    '<p id="azTechLocationNotice" role="status"></p>'+
    '<div class="az-tech-actions" id="azTechSavedPin" hidden><strong>Location added</strong>'+
    '<a id="azTechViewPin" target="_blank" rel="noopener noreferrer">View on map ↗</a>'+
    '<button class="az-pc-shop-btn" id="azTechClearPin" type="button">Remove</button></div>'+
    '<details id="azTechPinPicker"><summary>Add from Google Maps</summary>'+
    '<label for="azTechMapQuery">Search for a place or address</label><div class="az-tech-pin-row">'+
    '<input id="azTechMapQuery" type="search" maxlength="160" placeholder="Place, street or postcode" autocomplete="off">'+
    '<button class="az-pc-shop-btn" id="azTechAddressSearch" type="button" hidden>Search here</button>'+
    '<a class="az-pc-shop-btn" id="azTechMapsOpen" href="https://www.google.com/maps/" target="_blank" rel="noopener noreferrer">Search Google Maps ↗</a></div>'+
    '<div id="azTechAddressResults"></div>'+
    '<p>Select a location in Google Maps, choose <strong>Share → Copy link</strong> and paste it below.</p>'+
    '<label for="azTechMapLink">Google Maps link</label><div class="az-tech-pin-row">'+
    '<input id="azTechMapLink" type="text" inputmode="url" maxlength="2048" placeholder="Paste a Google Maps link" autocomplete="off">'+
    '<button class="az-pc-shop-btn" id="azTechImportPin" type="button">Save Pin</button></div>'+
    '<p id="azTechShippingNotice" role="status"></p></details></div>';
  const savedPins=new WeakMap();
  function draftKey(uid){return uid?'azobss-tech-receiving:'+uid:'';}
  function attachCheckout(root,uid,headers,update){
    const get=id=>root.querySelector('#'+id),pickup=get('azTechPickup'),delivery=get('azTechDelivery');
    const pickupSlot=get('azTechPickupSlot');
    const address=get('azPcCustomerAddress'),query=get('azTechMapQuery'),open=get('azTechMapsOpen');
    const search=get('azTechAddressSearch'),results=get('azTechAddressResults'),notice=get('azTechShippingNotice');
    const link=get('azTechMapLink'),importPin=get('azTechImportPin');
    const useLocation=get('azTechUseLocation'),locationNotice=get('azTechLocationNotice');
    const radios=[...root.querySelectorAll('input[name="azPcShipping"]')],key=draftKey(uid);
    const read=()=>{try{return key?JSON.parse(localStorage.getItem(key)||'null'):null;}catch{return null;}};
    const draft=read();
    if(draft){
      const match=radios.find(r=>r.value===draft.method);
      if(match)match.checked=true;
      if(typeof draft.address==='string')address.value=draft.address;
      if(pickupSlot&&typeof draft.pickupSlot==='string')pickupSlot.value=draft.pickupSlot;
      if(delivery)savedPins.set(root,validPin(draft));
    }
    const save=()=>{if(!key)return;try{localStorage.setItem(key,JSON.stringify({method:radios.find(r=>r.checked)?.value,address:address.value,pickupSlot:pickupSlot?.value??read()?.pickupSlot,...savedPins.get(root)}));}catch{}};
    function loadOptions(){
      config=null;
      getConfig().then(value=>{
        if(!root.isConnected)return;
        const cfg=value;pickup.querySelector('[data-az-pickup-location]').innerHTML=locationCard(cfg.location,true);
        for(const [kind,enabled] of [['Pickup at AZOBSS',cfg.pickup],['Courier',cfg.delivery]]){
          const radio=radios.find(r=>r.value===kind);
          if(radio&&!enabled){radio.disabled=true;radio.closest('label').hidden=true;}
        }
        if(radios.some(r=>r.checked&&r.disabled)){const enabled=radios.find(r=>!r.disabled);if(enabled)enabled.checked=true;}
        if(search)search.hidden=!cfg.places;
        if(delivery&&cfg.subsidyEnabled)delivery.querySelector('p').textContent='Free shipping is available for selected areas and orders. Your quote will confirm eligibility and final charges.';
        update();
      });
    }
    if(!delivery){
      address.addEventListener('input',save);
      radios.forEach(radio=>radio.addEventListener('change',()=>{update();save();}));
      loadOptions();
      return;
    }
    const showPin=()=>{
      const value=pin(root),view=get('azTechViewPin');
      get('azTechSavedPin').hidden=!value;
      useLocation.hidden=!!value;
      if(value)view.href=mapLink(value);else view.removeAttribute('href');
    };
    const setPin=(value,message)=>{
      value=validPin(value);
      savedPins.set(root,value);showPin();save();notice.textContent=message;
    };
    const refreshSearch=()=>{open.href=mapsSearch((query.value.trim()||address.value.trim()).slice(0,160));};
    const post=async(path,body,timeout)=>{
      const response=await fetch(api+'/pc-shop/'+path,{method:'POST',headers:{...await headers(),'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});
      const data=await response.json();
      if(!response.ok||data.ok===false)throw Error((response.status===401?'Your session has expired. Sign in again to save the pin.':'The location service is unavailable.'));
      return data;
    };
    let addressVersion=0,action=0;
    let pinAddress=address.value.trim();
    let locating=false;
    function stopLocating(){
      if(!locating)return;
      locating=false;useLocation.disabled=false;locationNotice.textContent='';
    }
    useLocation.onclick=()=>{
      const id=++action;
      notice.textContent='';
      if(!navigator.geolocation){
        locationNotice.textContent='Your current location is unavailable. You can continue with just your address.';
        return;
      }
      locating=true;useLocation.disabled=true;
      locationNotice.textContent='Finding your location… Allow location access if prompted.';
      const finish=()=>{
        if(id!==action||!root.isConnected)return false;
        stopLocating();return true;
      };
      const unavailable=error=>{
        if(!finish())return;
        locationNotice.textContent=error?.code===1
          ?'Location access was denied. You can continue with just your address.'
          :'Unable to find your location. Try again or continue with just your address.';
      };
      try{
        navigator.geolocation.getCurrentPosition(position=>{
          if(!finish())return;
          const coords=position.coords;
          const point=validPin({latitude:coords.latitude,longitude:coords.longitude});
          if(!point||!Number.isFinite(coords.accuracy)||coords.accuracy>150){
            locationNotice.textContent='The location is too imprecise. Try again or continue with just your address.';
            return;
          }
          results.replaceChildren();link.value='';
          pinAddress=address.value.trim();
          setPin(point,'');
        },unavailable,{enableHighAccuracy:true,maximumAge:0,timeout:10000});
      }catch{unavailable();}
    };
    showPin();refreshSearch();
    address.addEventListener('input',()=>{
      addressVersion++;action++;stopLocating();results.replaceChildren();link.value='';
      locationNotice.textContent='';
      if(pin(root)&&pinAddress&&pinAddress!==address.value.trim()){
        setPin(null,'');
        locationNotice.textContent='Address changed. Add a new location if needed.';
      }else save();
      refreshSearch();
    });
    address.addEventListener('change',()=>{if(pin(root)&&!pinAddress)pinAddress=address.value.trim();});
    query.addEventListener('input',()=>{action++;stopLocating();results.replaceChildren();notice.textContent='';refreshSearch();});
    query.addEventListener('keydown',event=>{
      if(event.key!=='Enter')return;
      event.preventDefault();
      if(!search.hidden){if(!search.disabled)search.click();}else open.click();
    });
    link.addEventListener('input',()=>{action++;stopLocating();notice.textContent='';});
    link.addEventListener('keydown',event=>{
      if(event.key==='Enter'){event.preventDefault();if(!importPin.disabled)importPin.click();}
    });
    get('azTechClearPin').onclick=()=>{
      action++;stopLocating();results.replaceChildren();link.value='';setPin(null,'');
      locationNotice.textContent='Location removed.';useLocation.focus();
    };
    pickupSlot?.addEventListener('input',save);
    radios.forEach(r=>r.addEventListener('change',()=>{action++;stopLocating();update();save();}));
    loadOptions();
    search.onclick=async()=>{
      const term=(query.value.trim()||address.value.trim()).slice(0,160),id=++action,version=addressVersion;
      stopLocating();
      results.replaceChildren();
      if(term.length<5){notice.textContent='Enter at least five characters to search.';return;}
      search.disabled=true;notice.textContent='Searching for locations…';
      try{
        const data=await post('shipping-addresses',{query:term},12000);
        if(id!==action||!root.isConnected)return;
        const places=Array.isArray(data.places)?data.places.filter(place=>validPin(place.pin)):[];
        notice.textContent=places.length?'Select a result.':'No matches. Try Google Maps.';
        for(const place of places){
          const button=document.createElement('button');button.type='button';button.className='az-pc-shop-btn';button.textContent=place.address;
          button.onclick=()=>{
            if(addressVersion!==version)return;
            action++;results.replaceChildren();link.value='';
            if(!address.value.trim())address.value=place.address;
            stopLocating();locationNotice.textContent='';pinAddress=address.value.trim();
            setPin(place.pin,'');refreshSearch();
          };
          results.append(button);
        }
      }catch{if(id===action)notice.textContent='Search is unavailable here. Try Google Maps.';}
      finally{search.disabled=false;}
    };
    importPin.onclick=async()=>{
      const url=link.value.trim(),id=++action;
      stopLocating();
      if(!url){notice.textContent='Paste the link you copied from Google Maps.';return;}
      importPin.disabled=true;notice.textContent='Checking the map link…';
      try{
        const data=await post('shipping-map-pin',{url},11000);
        if(id!==action||!root.isConnected)return;
        if(!validPin(data.pin))throw Error('Unable to verify the pin. Copy a new link from Google Maps.');
        results.replaceChildren();link.value='';
        locationNotice.textContent='';pinAddress=address.value.trim();
        setPin(data.pin,'');
      }catch(error){if(id===action)notice.textContent=error instanceof TypeError||error.name==='TimeoutError'?'Unable to check the pin. Please try again.':error.message;}
      finally{importPin.disabled=false;}
    };
  }
  function pin(root){return savedPins.get(root)||null;}
  function orderDelivery(order){
    const d=order.delivery;
    if(!d)return '';
    if(d.pickupLocation){
      const state=order.status==='completed'?'Completed':['cancelled','refunded'].includes(order.status)?'Cancelled':order.fulfillmentStatus==='ready-for-pickup'?'Ready for pickup':order.paymentStatus==='paid'?'Preparing your order':'Awaiting confirmation';
      return '<div class="az-pc-shop-note"><strong>Pickup · FREE</strong><p>'+esc(order.fulfillmentMessage||state)+'</p>'+
        (d.pickupConfirmedSlot?'<p>Confirmed time: '+esc(d.pickupConfirmedSlot.replace('T',' '))+' (MYT)</p>':d.pickupRequestedSlot?'<p>Preferred time: '+esc(d.pickupRequestedSlot.replace('T',' '))+' (MYT) · Awaiting confirmation</p>':'')+locationCard(d.pickupLocation)+'</div>';
    }
    return '<div class="az-pc-shop-note"><strong>Delivery Address</strong><p>'+esc(d.address)+'</p>'+
      (d.state==='confirmed'?'<p>Shipping charge '+(d.charge===0?'FREE':money(d.charge))+
        (d.subsidy>0?' · Savings '+money(d.subsidy):'')+(d.km!=null?' · '+esc(Math.round(d.km*10)/10)+' km by road':'')+'</p>':'<p>We are checking the shipping charge.</p>')+
      (order.fulfillmentMessage?'<p>'+esc(order.fulfillmentMessage)+'</p>':'')+
      (d.carrierStatus?'<p>Lalamove status '+esc(d.carrierStatus)+'</p>':'')+
      (d.trackingUrl?'<a class="az-pc-shop-btn" href="'+esc(d.trackingUrl)+'" target="_blank" rel="noopener noreferrer">Track Delivery</a>':'')+'</div>';
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest?.('[data-az-tech-copy]');
    if(!button)return;
    const status=button.closest('.az-tech-location').querySelector('[data-az-tech-copy-status]');
    try{await navigator.clipboard.writeText(button.dataset.azTechCopy);status.textContent='Copied.';}
    catch{status.textContent='Copy this information: '+button.dataset.azTechCopy;}
  });
  window.addEventListener('az-store-updated',e=>{
    document.querySelectorAll('[data-tech-location],[data-az-pickup-location]').forEach(el=>{el.innerHTML=locationCard(e.detail,true);});
  });
  window.AZOBSSTechDelivery={checkout,pickupCheckout,attachCheckout,pin,orderDelivery};
  document.querySelectorAll('[data-tech-location]').forEach(el=>getConfig().then(cfg=>{el.innerHTML=locationCard(cfg.location,true);}));
}());
