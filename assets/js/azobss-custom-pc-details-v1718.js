(function(){
 'use strict';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const price=new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR',maximumFractionDigits:0});
 const primarySpecLabels=new Set(['CPU','GPU','RAM','SSD']);
 function specsMarkup(specs,markPrimary=false){
  return '<dl class="az-custom-specs">'+specs.map(({label,value})=>{
   const primary=markPrimary&&primarySpecLabels.has(label)?' data-primary-spec':'';
   return `<div${primary}><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
  }).join('')+'</dl>';
 }
 function primarySpecsMarkup(specs){
  return specsMarkup(specs.filter(({label})=>primarySpecLabels.has(label)));
 }
 const imagePath=value=>/^\/PC-Build\/images\/[^<>"]+\.(?:webp|png)$/i.test(value||'')?value:'';
 const galleryPhotoReplacements=Object.freeze({
  '/PC-Build/images/shop/3f86db48df2e908c29897613.webp':'/PC-Build/images/custom-pc/leadtek-rtx-pro-4000-blackwell-v1728.webp',
  '/PC-Build/images/shop/f7b4b653f4a16b20c931a60a.webp':'/PC-Build/images/custom-pc/msi-rtx-5060-ventus-2x-oc-v1728.webp',
  '/PC-Build/images/shop/876f081e2d5ab64e3aeb8ee8.webp':'/PC-Build/images/custom-pc/zotac-rtx-5060-ti-16gb-amp-v1728.webp',
  '/PC-Build/images/shop/8e7a42fda5be135a4afb1c34.webp':'/PC-Build/images/custom-pc/kingston-kc3000-v1735.png'
 });
 const componentReferencePhotos=Object.freeze({
  'VNP-23abf7dd7ba2--0':'/PC-Build/images/custom-pc/gigabyte-ud750gm-pg5-v2-v1733.webp',
  'VNP-23abf7dd7ba2--1':'/PC-Build/images/custom-pc/gigabyte-ud1000gm-pg5-v2-v1733.webp'
 });
 const photoLabel=value=>String(value??'').replace(/\bRGB(?:\s+RGB)+\b/gi,'RGB');
 function galleryPhoto({p,qty}){
  const original=imagePath(p.image),replacement=galleryPhotoReplacements[original];
  const reference=original?'':componentReferencePhotos[p.id];
  const label=photoLabel(p.label)+(qty>1?' × '+qty:'');
  return {
   image:replacement||original||reference,
   fallback:replacement?original:'',
   label:reference?label+' (reference photo)':label
  };
 }
 function galleryFrames(profile){
  const view=window.AZOBSSCustomPC1707.presentation(profile);
  const entries=[...profile.entries,...(profile.pendingEntries||[])];
  const casing=entries.find(entry=>entry.cat==='case')?.p;
  const primary=imagePath(view.photo?.preview||casing?.image);
  const cover=primary?{image:primary,fallback:imagePath(view.photo?.image||casing?.image),label:photoLabel(view.photo?.name||casing.label)}:null;
  const pieces=entries.filter(entry=>entry.cat!=='case')
   .sort((a,b)=>Number(b.cat==='gpu')-Number(a.cat==='gpu')).map(galleryPhoto);
  const photos=[...pieces,...(casing?[cover||galleryPhoto({p:casing,qty:1})]:[])];
  return cover?[{cover,pieces,label:'Parts overview'},...photos]:photos;
 }
 function productPicture(photo,loading){
  if(!photo.image)return `<span class="az-custom-photo-empty" role="img" aria-label="${esc(photo.label)}: photo pending" title="${esc(photo.label)}">Photo pending</span>`;
  return `<img class="az-custom-part-photo" src="${esc(photo.image)}" alt="${esc(photo.label)}" ${photo.fallback?`data-gallery-fallback="${esc(photo.fallback)}"`:''} width="640" height="640" loading="${loading}" decoding="async">`;
 }
 function frameMarkup(frame,loading='eager'){
  if(!frame)return '<span class="az-custom-photo-empty">Component photos unavailable</span>';
  if(!frame.cover)return productPicture(frame,loading);
  if(!frame.pieces.length)return productPicture(frame.cover,loading);
  return `<div class="az-custom-photo-composite"><div class="az-custom-composite-case">${productPicture(frame.cover,loading)}</div>
   <div class="az-custom-composite-parts">${frame.pieces.map(photo=>productPicture(photo,loading)).join('')}</div></div>`;
 }
 function setPhoto(container,frame){
  container.innerHTML=frameMarkup(frame);
  watchPhotos(container);
 }
 function watchPhotos(container){
  container.querySelectorAll('img').forEach(img=>{
   const fallback=()=>{
    if(img.dataset.galleryFallback&&img.getAttribute('src')!==img.dataset.galleryFallback){
     img.src=img.dataset.galleryFallback;
    }else img.hidden=true;
   };
   img.addEventListener('error',fallback);
   if(img.complete&&img.naturalWidth===0&&img.currentSrc)fallback();
  });
 }
 function openGallery(frames,trigger){
  if(!frames.length)return;
  const viewer=document.createElement('dialog');
  viewer.className='az-custom-gallery';
  viewer.setAttribute('aria-label','Custom PC component photos');
  viewer.innerHTML=`<div class="az-custom-gallery-shell">
   <button type="button" class="az-custom-gallery-close" aria-label="Close photo gallery" autofocus>×</button>
   <button type="button" data-gallery-prev aria-label="Previous photo">‹</button>
   <figure><div class="az-custom-gallery-frame"></div><figcaption aria-live="polite"></figcaption></figure>
   <button type="button" data-gallery-next aria-label="Next photo">›</button>
   </div>`;
  const frame=viewer.querySelector('.az-custom-gallery-frame'),caption=viewer.querySelector('figcaption');
  const prev=viewer.querySelector('[data-gallery-prev]'),next=viewer.querySelector('[data-gallery-next]');
  prev.hidden=next.hidden=frames.length<2;
  let index=0;
  function show(step){
   index=(index+step+frames.length)%frames.length;
   setPhoto(frame,frames[index]);
   caption.textContent=`${frames[index].label} · ${index+1} / ${frames.length}`;
  }
  viewer.querySelector('.az-custom-gallery-close').onclick=()=>viewer.close();
  prev.onclick=()=>show(-1);
  next.onclick=()=>show(1);
  viewer.addEventListener('keydown',event=>{
   if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
    event.preventDefault();
    show(event.key==='ArrowLeft'?-1:1);
   }
  });
  viewer.addEventListener('click',event=>{if(event.target===viewer)viewer.close();});
  viewer.addEventListener('close',()=>{viewer.remove();trigger.focus({preventScroll:true});},{once:true});
  document.body.append(viewer);
  show(0);
  viewer.showModal();
 }
 function guidanceMarkup(profile,pages){
  const {software,recommendedGames,resolutions}=window.AZOBSSCustomPC1707.guidance(profile);
  const resolution=pages.resolution=resolutions.includes(pages.resolution)?pages.resolution:resolutions[0];
  const picker=resolution?`<label class="az-custom-fps-resolution">
   <span>Reference FPS</span>
   ${resolutions.length>1?`<select aria-label="Benchmark resolution" data-guide-resolution>
    ${resolutions.map(value=>`<option${value===resolution?' selected':''}>${esc(value)}</option>`).join('')}
   </select>`:`<strong>${esc(resolution)}</strong>`}
  </label>`:'<p class="az-custom-fps-unavailable">No matching FPS benchmark</p>';
  const panel=(kind,title,entries)=>{
   const isGames=kind==='games',pageSize=2;
   const count=Math.ceil(entries.length/pageSize);
   const current=pages[kind]=Math.min(pages[kind]||0,Math.max(count-1,0));
   const lists=Array.from({length:count},(_,index)=>{
    const items=entries.slice(index*pageSize,(index+1)*pageSize).map(entry=>{
     const benchmark=isGames&&entry.benchmarks[resolution];
     const modelInfo=benchmark?[benchmark.source.name,benchmark.source.rig].filter(Boolean).join(' · '):'';
     const detail=benchmark?.preset||entry.fit;
     return `<li>
      <div><a href="${esc(entry.url)}" target="_blank" rel="noopener noreferrer">${esc(entry.label)}</a>${detail?`<span>${esc(detail)}</span>`:''}</div>
      ${benchmark?`<a class="az-custom-fps" href="${esc(benchmark.source.url)}" target="_blank" rel="noopener noreferrer"
       title="${esc(modelInfo)} · Actual FPS varies with CPU, RAM and settings"
       aria-label="${esc(entry.label)}, about ${benchmark.value} FPS at ${esc(resolution)}. Source ${esc(modelInfo)}">≈ ${benchmark.value} FPS</a>`
       :resolution&&isGames?'<span class="az-custom-fps-missing" title="No matching benchmark at this resolution" aria-label="No matching benchmark at this resolution">—</span>':''}
     </li>`;
    }).join('');
    return `<ul data-guide-page${index===current?'':' hidden'}>${items}</ul>`;
   }).join('');
   return `<section class="az-custom-guidance-panel${isGames?' az-custom-games':''}" data-guide-panel="${kind}" aria-labelledby="azCustomGuide-${kind}-title">
    <div class="az-custom-guide-heading"><h4 id="azCustomGuide-${kind}-title">${esc(title)}</h4>${isGames?picker:''}</div>
    <div id="azCustomGuide-${kind}-pages" class="az-custom-guide-pages">
     <div aria-live="polite">${lists}</div>
    </div>
    ${count>1?`<div class="az-custom-guidance-nav" role="group" aria-label="Browse ${kind}">
     <button type="button" data-guide-step="-1" aria-controls="azCustomGuide-${kind}-pages" aria-label="Previous ${kind} page">‹</button>
     <span data-guide-position aria-label="Page ${current+1} of ${count}">${current+1} / ${count}</span>
     <button type="button" data-guide-step="1" aria-controls="azCustomGuide-${kind}-pages" aria-label="Next ${kind} page">›</button>
    </div>`:''}
   </section>`;
  };
  const gamesTitle=profile.entries.some(entry=>entry.cat==='gpu')?'Games':'Light gaming';
  return `<div class="az-custom-guidance">${panel('software','Software · Windows 11',software)}${recommendedGames.length?panel('games',gamesTitle,recommendedGames):''}</div>`;
 }
 function optionsMarkup(groups){
  const delta=amount=>amount===0?'':`${amount>0?'+':'−'}${price.format(Math.abs(amount))}`;
  const tileImage=(path,hardware)=>imagePath(path)?`<img ${hardware?'class="az-custom-part-photo" ':''}src="${esc(path)}" width="64" height="48" alt="" loading="lazy">`:'';
  const extra=(group,hardware=false)=>`<fieldset class="az-custom-option-tiles" data-option-group="${group.id}"><legend>${esc(group.label)}</legend><div>
   <label><input type="radio" name="${group.id}" value="" checked><span>${hardware?tileImage(group.defaultPhoto,true):''}<span>${esc(group.defaultLabel)}${hardware?'<small>Included</small>':''}</span></span></label>
   ${group.options.map(option=>`<label><input type="radio" name="${group.id}" value="${option.code}"><span>${tileImage(option.p.image,hardware)}<span>${esc(option.name)}<strong>${esc(delta(option.delta))}</strong></span></span></label>`).join('')}</div></fieldset>`;
  const hardware=groups.filter(group=>['cooler','case'].includes(group.id)&&group.options.length);
  const other=groups.filter(group=>!['cooler','case'].includes(group.id));
  return other.map(group=>!group.options.length
   ?(group.id==='connectivity'?`<p class="az-custom-option-select"><strong>${esc(group.label)}</strong><span class="az-custom-option-fixed">${esc(group.defaultLabel)}</span></p>`:'')
   :['monitor','keyboard','mouse'].includes(group.id)?extra(group)
   :`<label class="az-custom-option-select">${esc(group.label)}<select name="${group.id}"><option value="">${esc(group.defaultLabel)}</option>
    ${group.options.map(option=>`<option value="${option.code}">${esc((option.recommendation?option.recommendation+' · ':'')+option.name+(option.delta===0?'':' · '+delta(option.delta)))}</option>`).join('')}</select>
    ${group.options.some(option=>option.recommendation)?'<small>RAM fit depends on the cooler and case. Rated speeds depend on CPU and BIOS settings.</small>':''}</label>`).join('')+
   (hardware.length?`<details class="az-custom-hardware-options" open><summary>Cooler and chassis upgrades</summary>
    <p>Available choices depend on the cooler and case selected.</p>
    <div class="az-custom-hardware-groups">${hardware.map(group=>extra(group,true)).join('')}</div></details>`:'');
 }
 function open(profile,{purchase,trigger}){
  if(!profile?.ready)return;
  document.querySelector('.az-custom-product-dialog')?.close();
  const custom=window.AZOBSSCustomPC1707,view=custom.presentation(profile),limit=custom.maxBundleQty(profile);
  const dialog=document.createElement('dialog');
  dialog.className='az-custom-product-dialog';
  dialog.setAttribute('aria-labelledby','azCustomProductTitle');
  dialog.dataset.view='overview';
  dialog.dataset.profileId=profile.id;
  const guidePages={software:0,games:0};
  dialog.innerHTML=`<header class="az-custom-dialog-header">
    <div>
     <p class="az-custom-level"><span>${esc(view.use)}</span><span class="az-custom-tier">${esc(view.level)}</span></p>
     <h2 id="azCustomProductTitle">${esc(profile.title)}</h2>
    </div>
    <button type="button" class="az-custom-dialog-close" aria-label="Close Custom PC details" autofocus>×</button>
   </header>
   <div class="az-custom-dialog-views" role="group" aria-label="Configuration view">
    <button type="button" data-custom-dialog-view="overview" aria-pressed="true" aria-controls="azCustomOverview azCustomOptions azCustomGuidance">Overview</button>
    <button type="button" data-custom-dialog-view="options" aria-pressed="false" aria-controls="azCustomOptions">Add-ons</button>
   </div>
   <div class="az-custom-dialog-body">
    <section class="az-custom-dialog-overview" id="azCustomOverview" aria-labelledby="azCustomSpecsTitle">
     <div class="az-custom-dialog-summary">
      <button type="button" class="az-custom-dialog-photo" aria-label="Enlarge PC component photos"></button>
      <div class="az-custom-dialog-primary-specs" data-custom-primary-specs>${primarySpecsMarkup(view.fullSpecs)}</div>
     </div>
     <div class="az-custom-dialog-specifications">
      <h3 id="azCustomSpecsTitle">PC specifications</h3>
      <div data-custom-dialog-specs>${specsMarkup(view.fullSpecs,true)}</div>
     </div>
    </section>
    <div class="az-custom-dialog-config">
     <form class="az-custom-dialog-options" id="azCustomOptions" aria-labelledby="azCustomOptionsTitle">
      <h3 id="azCustomOptionsTitle">Add-ons</h3>
      <div class="az-custom-options-grid">${optionsMarkup(profile.optionGroups||[])}</div>
     </form>
     <section class="az-custom-dialog-guidance" id="azCustomGuidance" aria-labelledby="azCustomGuidanceTitle">
      <h3 id="azCustomGuidanceTitle">Software and gaming performance</h3>
      <div data-custom-dialog-guidance>${guidanceMarkup(profile,guidePages)}</div>
     </section>
    </div>
   </div>
   <footer class="az-custom-dialog-footer">
    <p class="az-custom-dialog-status" role="status"></p>
    <div class="az-custom-dialog-actions">
     <div class="az-custom-purchase-total"><span>Total</span><strong class="az-custom-total" data-custom-dialog-total aria-live="polite">${esc(price.format(profile.total))}</strong></div>
     <label>Quantity <input type="number" min="1" max="${limit}" value="1" required data-custom-dialog-qty></label>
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
  const guidancePanel=dialog.querySelector('[data-custom-dialog-guidance]');
  let shownGuideProfile=profile;
  guidancePanel.addEventListener('change',event=>{
   if(!event.target.matches('[data-guide-resolution]'))return;
   guidePages.resolution=event.target.value;
   guidancePanel.innerHTML=guidanceMarkup(shownGuideProfile,guidePages);
   guidancePanel.querySelector('[data-guide-resolution]')?.focus({preventScroll:true});
  });
  guidancePanel.addEventListener('click',event=>{
   const button=event.target.closest('[data-guide-step]');
   if(!button)return;
   const panel=button.closest('[data-guide-panel]'),kind=panel.dataset.guidePanel;
   const lists=panel.querySelectorAll('[data-guide-page]');
   const current=guidePages[kind]=(guidePages[kind]+Number(button.dataset.guideStep)+lists.length)%lists.length;
   lists.forEach((list,index)=>{list.hidden=index!==current;});
   const position=panel.querySelector('[data-guide-position]');
   position.textContent=(current+1)+' / '+lists.length;
   position.setAttribute('aria-label','Page '+(current+1)+' of '+lists.length);
  });
  const status=dialog.querySelector('[role="status"]');
  const form=dialog.querySelector('form'),qty=dialog.querySelector('[data-custom-dialog-qty]');
  const selection=()=>[...new FormData(form).values()].filter(Boolean);
  const configured=()=>custom.configure(profile,selection(),window.AZOBSSPcCompatibility);
  const photo=dialog.querySelector('.az-custom-dialog-photo');
  let hardwareGroups=[];
  const hardwareFields=()=>[...form.querySelectorAll('[data-option-group="cooler"],[data-option-group="case"]')];
  const refreshChoices=()=>{
   const fits=(name,value)=>{
    const fields=new FormData(form);
    fields.set(name,value);
    return custom.fitsSelection(profile,[...fields.values()].filter(Boolean));
   };
   const ram=form.elements.namedItem('ram');
   if(ram)for(const option of ram.options)option.disabled=!fits('ram',option.value);
   for(const group of hardwareGroups){
    const controls=[...group.querySelectorAll('input')];
    const groupName=controls[0].name;
    for(const input of controls){
     input.disabled=!fits(groupName,input.value);
    }
   }
  };
  let frames;
  const refreshPhotos=item=>{
   frames=galleryFrames(item);
   setPhoto(photo,frames[0]);
   photo.disabled=!frames.length;
  };
  refreshPhotos(profile);
  hardwareGroups=hardwareFields();
  photo.onclick=()=>openGallery(frames,photo);
  refreshChoices();
  form.addEventListener('submit',event=>event.preventDefault());
  const updateConfiguration=checkHardware=>{
   try{
    const item=configured();
    const {fullSpecs}=custom.presentation(item);
    dialog.querySelector('[data-custom-dialog-specs]').innerHTML=specsMarkup(fullSpecs,true);
    dialog.querySelector('[data-custom-primary-specs]').innerHTML=primarySpecsMarkup(fullSpecs);
    refreshPhotos(item);
    if(checkHardware)refreshChoices();
    shownGuideProfile=item;
    guidancePanel.innerHTML=guidanceMarkup(item,guidePages);
    qty.max=custom.maxBundleQty(custom.bundleProfile(item.configurationId||custom.bundleId(item.id)));
    dialog.querySelector('[data-custom-dialog-total]').textContent=price.format(item.total*(qty.validity.valid?Number(qty.value):1));
    status.textContent='';
   }catch(error){status.textContent=error.message;}
  };
  form.addEventListener('change',event=>updateConfiguration(event.target.name==='ram'||hardwareGroups.some(group=>group.contains(event.target))));
  dialog.addEventListener('azobss:custom-profile-ready',event=>{
   const nextProfile=event.detail;
   if(hardwareGroups.length||!nextProfile.optionGroups?.some(group=>['cooler','case'].includes(group.id)&&group.options.length))return;
   const selected=new FormData(form),focused=document.activeElement;
   profile=nextProfile;
   form.querySelector('.az-custom-options-grid').innerHTML=optionsMarkup(profile.optionGroups);
   let selectionLost=false;
   for(const [name,value] of selected){
    const controls=[...form.querySelectorAll('select,input')].filter(control=>control.name===name);
    const match=controls.find(control=>control.type==='radio'?control.value===value:[...control.options].some(option=>option.value===value));
    if(match?.type==='radio')match.checked=true;
    else if(match)match.value=value;
    else if(value)selectionLost=true;
    if(focused.name===name)match?.focus({preventScroll:true});
   }
   hardwareGroups=hardwareFields();
   updateConfiguration(true);
   if(selectionLost)status.textContent='Some add-ons changed availability. Review your selection.';
  });
  qty.addEventListener('input',()=>{try{
   dialog.querySelector('[data-custom-dialog-total]').textContent=price.format(configured().total*(qty.validity.valid&&Number(qty.value)>0?Number(qty.value):1));
  }catch(error){status.textContent=error.message;}});
  dialog.querySelector('.az-custom-dialog-close').onclick=()=>dialog.close();
  dialog.querySelectorAll('[data-custom-dialog-add],[data-custom-dialog-buy]').forEach(button=>button.addEventListener('click',()=>{
   if(!qty.reportValidity())return;
   try{
    if(purchase(Number(qty.value),button.hasAttribute('data-custom-dialog-buy'),selection())!==false)status.textContent='Added to cart ✓';
   }catch(error){status.textContent=error.message||'Could not update your cart.';}
  }));
  dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
  dialog.addEventListener('close',()=>{
   dialog.remove();
   const id=CSS.escape(profile.id);
   const storeControl=trigger?.hasAttribute('data-store-image')?'data-store-image':'data-store-details';
   const target=trigger?.isConnected?trigger:document.querySelector(
    '[data-custom-card="'+id+'"] [data-custom-details],['+storeControl+'="CUSTOM-PC-'+id+'"]'
   );
   target?.focus({preventScroll:true});
  },{once:true});
  dialog.showModal();
 }
 function refresh(profile){
  const dialog=document.querySelector('.az-custom-product-dialog[open]');
  if(!dialog)return;
  if(!profile?.ready||dialog.dataset.profileId!==profile.id){dialog.close();return;}
  dialog.dispatchEvent(new CustomEvent('azobss:custom-profile-ready',{detail:profile}));
 }
 window.AZOBSSCustomPCDetails={open,refresh,specsMarkup,previewMarkup:(profile,eager)=>frameMarkup(galleryFrames(profile)[0],eager?'eager':'lazy'),watchPhotos};
})();
