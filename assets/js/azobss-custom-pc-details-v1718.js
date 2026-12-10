(function(){
 'use strict';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const price=new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR',maximumFractionDigits:0});
 function specsMarkup(specs){
  return '<dl class="az-custom-specs">'+specs.map(({label,value})=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')+'</dl>';
 }
 function guidanceMarkup(profile){
  const {software,fps,lightGames}=window.AZOBSSCustomPC1707.guidance(profile);
  const link=entry=>`<a href="${esc(entry.url)}" target="_blank" rel="noopener noreferrer">${esc(entry.label)}</a>`;
  const apps=`<section><h4>Software · Windows 11</h4><ul>${software.map(app=>`<li>${link(app)} <span>${esc(app.fit)}</span></li>`).join('')}</ul></section>`;
  const gaming=fps.length?`<section class="az-custom-games"><h4>Estimated FPS · 1440p</h4><ul>${fps.map(game=>`<li>${link(game)} <strong>≈ ${game.value} FPS</strong></li>`).join('')}</ul><details><summary>Benchmark settings</summary><p>Benchmarks use a Ryzen 7 9800X3D and DDR5-6000 at Ultra High settings. GTA V uses native resolution with ray tracing off. FPS varies with your CPU, RAM and game settings.</p></details></section>`:'';
  const light=lightGames.length?`<section class="az-custom-games"><h4>Light gaming · 1080p, low settings</h4><ul>${lightGames.map(game=>`<li>${link(game)}</li>`).join('')}</ul></section>`:'';
  return `<div class="az-custom-guidance">${apps}${gaming}${light}</div>`;
 }
 function optionsMarkup(groups){
  const delta=amount=>amount===0?'':`${amount>0?'+':'−'}${price.format(Math.abs(amount))}`;
  const extra=group=>`<fieldset class="az-custom-option-tiles" data-option-group="${group.id}"><legend>${esc(group.label)}</legend><div>
   <label><input type="radio" name="${group.id}" value="" checked><span>${esc(group.defaultLabel)}</span></label>
   ${group.options.map(option=>`<label><input type="radio" name="${group.id}" value="${option.code}"><span>${option.p.image&&!option.p.image.endsWith('unavailable.svg')?`<img src="${esc(option.p.image)}" width="64" height="48" alt="" loading="lazy">`:''}<span>${esc(option.name)}<strong>${esc(delta(option.delta))}</strong></span></span></label>`).join('')}</div></fieldset>`;
  return groups.map(group=>!group.options.length
   ?(group.id==='connectivity'?`<p class="az-custom-option-select"><strong>${esc(group.label)}</strong><span class="az-custom-option-fixed">${esc(group.defaultLabel)}</span></p>`:'')
   :['monitor','keyboard','mouse'].includes(group.id)?extra(group)
   :`<label class="az-custom-option-select">${esc(group.label)}<select name="${group.id}"><option value="">${esc(group.defaultLabel)}</option>
    ${group.options.map(option=>`<option value="${option.code}">${esc(option.name+(option.delta===0?'':' · '+delta(option.delta)))}</option>`).join('')}</select></label>`).join('');
 }
 function open(profile,{purchase,customize,trigger}){
  if(!profile?.ready)return;
  document.querySelector('.az-custom-product-dialog')?.close();
  const custom=window.AZOBSSCustomPC1707,view=custom.presentation(profile),limit=custom.maxBundleQty(profile);
  const dialog=document.createElement('dialog');
  dialog.className='az-custom-product-dialog';
  dialog.setAttribute('aria-labelledby','azCustomProductTitle');
  dialog.dataset.view='overview';
  dialog.innerHTML=`<header class="az-custom-dialog-header">
    <div>
     <p class="az-custom-level"><span>${esc(view.use)}</span><span class="az-custom-tier">${esc(view.level)}</span></p>
     <h2 id="azCustomProductTitle">${esc(profile.title)}</h2>
    </div>
    <div class="az-custom-total" data-custom-dialog-total aria-live="polite">${esc(price.format(profile.total))}</div>
    <button type="button" class="az-custom-dialog-close" aria-label="Close Custom PC details" autofocus>×</button>
   </header>
   <div class="az-custom-dialog-views" role="group" aria-label="Configuration view">
    <button type="button" data-custom-dialog-view="overview" aria-pressed="true" aria-controls="azCustomOverview azCustomGuidance">Overview</button>
    <button type="button" data-custom-dialog-view="options" aria-pressed="false" aria-controls="azCustomOptions">Add-ons</button>
   </div>
   <div class="az-custom-dialog-body">
    <section class="az-custom-dialog-overview" id="azCustomOverview" aria-labelledby="azCustomSpecsTitle">
     <div class="az-custom-dialog-photo">${view.photo?`<img src="${esc(view.photo.preview||view.photo.image)}" alt="${esc(view.caseName)}" width="960" height="960">`:'<span>Case photo unavailable</span>'}</div>
     <div class="az-custom-dialog-specifications">
      <h3 id="azCustomSpecsTitle">PC specifications</h3>
      <div data-custom-dialog-specs>${specsMarkup(view.fullSpecs)}</div>
     </div>
    </section>
    <div class="az-custom-dialog-config">
     <form class="az-custom-dialog-options" id="azCustomOptions" aria-labelledby="azCustomOptionsTitle">
      <h3 id="azCustomOptionsTitle">Add-ons</h3>
      <div class="az-custom-options-grid">${optionsMarkup(profile.optionGroups||[])}</div>
     </form>
     <section class="az-custom-dialog-guidance" id="azCustomGuidance" aria-labelledby="azCustomGuidanceTitle">
      <h3 id="azCustomGuidanceTitle">Software and gaming performance</h3>
      <div data-custom-dialog-guidance>${guidanceMarkup(profile)}</div>
     </section>
    </div>
   </div>
   <footer class="az-custom-dialog-footer">
    <p class="az-custom-dialog-status" role="status"></p>
    <div class="az-custom-dialog-actions">
     <label>Quantity <input type="number" min="1" max="${limit}" value="1" required data-custom-dialog-qty></label>
     ${customize?'<button class="az-custom-dialog-customize" type="button">Customize PC</button>':''}
     <button type="button" data-custom-dialog-add>Add to Cart</button>
     <button type="button" data-custom-dialog-buy>Buy Now</button>
    </div>
   </footer>`;
  document.body.append(dialog);
  const body=dialog.querySelector('.az-custom-dialog-body');
  const viewButtons=dialog.querySelectorAll('[data-custom-dialog-view]');
  for(const button of viewButtons)button.addEventListener('click',()=>{
   dialog.dataset.view=button.dataset.customDialogView;
   for(const choice of viewButtons)choice.setAttribute('aria-pressed',String(choice===button));
   body.scrollTop=0;
  });
  const status=dialog.querySelector('[role="status"]');
  const form=dialog.querySelector('form'),qty=dialog.querySelector('[data-custom-dialog-qty]');
  const selection=()=>[...new FormData(form).values()].filter(Boolean);
  const configured=()=>custom.configure(profile,selection(),window.AZOBSSPcCompatibility);
  form.addEventListener('submit',event=>event.preventDefault());
  form.addEventListener('change',()=>{
   try{
    const item=configured();
    dialog.querySelector('[data-custom-dialog-specs]').innerHTML=specsMarkup(custom.presentation(item).fullSpecs);
    dialog.querySelector('[data-custom-dialog-guidance]').innerHTML=guidanceMarkup(item);
    qty.max=custom.maxBundleQty(custom.bundleProfile(item.configurationId||custom.bundleId(item.id)));
    dialog.querySelector('[data-custom-dialog-total]').textContent=price.format(item.total*(qty.validity.valid?Number(qty.value):1));
    status.textContent='';
   }catch(error){status.textContent=error.message;}
  });
  qty.addEventListener('input',()=>{try{
   dialog.querySelector('[data-custom-dialog-total]').textContent=price.format(configured().total*(qty.validity.valid&&Number(qty.value)>0?Number(qty.value):1));
  }catch(error){status.textContent=error.message;}});
  const photo=dialog.querySelector('.az-custom-dialog-photo img');
  photo?.addEventListener('error',()=>{
   if(photo.getAttribute('src')!==view.photo.image){photo.src=view.photo.image;return;}
   const unavailable=document.createElement('span');unavailable.textContent='Case photo unavailable';photo.replaceWith(unavailable);
  });
  dialog.querySelector('.az-custom-dialog-close').onclick=()=>dialog.close();
  dialog.querySelector('.az-custom-dialog-customize')?.addEventListener('click',()=>{try{const item=configured();dialog.close();customize(item);}catch(error){status.textContent=error.message;}});
  dialog.querySelectorAll('[data-custom-dialog-add],[data-custom-dialog-buy]').forEach(button=>button.addEventListener('click',()=>{
   if(!qty.reportValidity())return;
   try{
    if(purchase(Number(qty.value),button.hasAttribute('data-custom-dialog-buy'),selection())!==false)status.textContent='Added to cart ✓';
   }catch(error){status.textContent=error.message||'Could not update your cart.';}
  }));
  dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
  dialog.addEventListener('close',()=>{dialog.remove();if(trigger?.isConnected)trigger.focus({preventScroll:true});},{once:true});
  dialog.showModal();
 }
 window.AZOBSSCustomPCDetails={open,specsMarkup};
})();
