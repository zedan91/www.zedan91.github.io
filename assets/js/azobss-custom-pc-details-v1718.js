(function(){
 'use strict';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const price=new Intl.NumberFormat('ms-MY',{style:'currency',currency:'MYR',maximumFractionDigits:0});
 function specsMarkup(specs){
  return '<dl class="az-custom-specs">'+specs.map(({label,value})=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')+'</dl>';
 }
 function guidanceMarkup(profile){
  const {software,fps}=window.AZOBSSCustomPC1707.guidance(profile);
  const link=entry=>`<a href="${esc(entry.url)}" target="_blank" rel="noopener noreferrer">${esc(entry.label)}</a>`;
  const apps=`<section><h4>Perisian · Windows 11</h4><ul>${software.map(app=>`<li>${link(app)} <span>${esc(app.fit)}</span></li>`).join('')}</ul></section>`;
  const gaming=fps.length?`<section class="az-custom-games"><h4>Anggaran FPS GPU · 1440p</h4><ul>${fps.map(game=>`<li>${link(game)} <strong>≈ ${game.value} FPS</strong></li>`).join('')}</ul><details><summary>Tetapan dan sistem rujukan</summary><p>Sistem rujukan menggunakan Ryzen 7 9800X3D dan DDR5-6000 pada tetapan Ultra High. GTA V menggunakan resolusi natif dengan ray tracing dimatikan. FPS berubah mengikut CPU, RAM dan tetapan permainan.</p></details></section>`:'';
  return `<div class="az-custom-guidance">${apps}${gaming}</div>`;
 }
 function open(profile,{purchase,customize,trigger}){
  if(!profile?.ready)return;
  document.querySelector('.az-custom-product-dialog')?.close();
  const custom=window.AZOBSSCustomPC1707,view=custom.presentation(profile),limit=custom.maxBundleQty(profile);
  const dialog=document.createElement('dialog');
  dialog.className='az-custom-product-dialog';
  dialog.setAttribute('aria-labelledby','azCustomProductTitle');
  dialog.innerHTML=`<button type="button" class="az-custom-dialog-close" aria-label="Tutup butiran Custom PC" autofocus>×</button>
   <div class="az-custom-dialog-body">
    <div class="az-custom-dialog-photo">${view.photo?`<img src="${esc(view.photo.preview||view.photo.image)}" alt="${esc(view.caseName)}" width="960" height="960">`:'<span>Gambar casing belum tersedia</span>'}</div>
    <div class="az-custom-dialog-copy">
     <p class="az-custom-level">${esc(view.use)} <span class="az-custom-tier">${esc(view.level)}</span></p>
     <h2 id="azCustomProductTitle">${esc(profile.title)}</h2>
     <div class="az-custom-total">${esc(price.format(profile.total))}</div>
     <div class="az-custom-dialog-actions">
      <label>Kuantiti set <input type="number" min="1" max="${limit}" value="1" data-custom-dialog-qty></label>
      <button type="button" data-custom-dialog-add>Add to Cart</button>
      <button type="button" data-custom-dialog-buy>Buy Now</button>
     </div>
     <p class="az-custom-dialog-status" role="status"></p>
     ${customize?'<button class="az-custom-dialog-customize" type="button">Customize PC</button>':''}
     <h3>Spesifikasi PC</h3>${specsMarkup(view.fullSpecs)}
     <details class="az-custom-dialog-guidance"><summary>Perisian dan prestasi permainan</summary>${guidanceMarkup(profile)}</details>
    </div>
   </div>`;
  document.body.append(dialog);
  const status=dialog.querySelector('[role="status"]');
  const photo=dialog.querySelector('.az-custom-dialog-photo img');
  photo?.addEventListener('error',()=>{
   if(photo.getAttribute('src')!==view.photo.image){photo.src=view.photo.image;return;}
   const unavailable=document.createElement('span');unavailable.textContent='Gambar casing belum tersedia';photo.replaceWith(unavailable);
  });
  dialog.querySelector('.az-custom-dialog-close').onclick=()=>dialog.close();
  dialog.querySelector('.az-custom-dialog-customize')?.addEventListener('click',()=>{dialog.close();customize();});
  dialog.querySelectorAll('[data-custom-dialog-add],[data-custom-dialog-buy]').forEach(button=>button.addEventListener('click',()=>{
   const qty=dialog.querySelector('[data-custom-dialog-qty]');
   if(!qty.reportValidity())return;
   try{
    if(purchase(Number(qty.value),button.hasAttribute('data-custom-dialog-buy'))!==false)status.textContent='Added to cart ✓';
   }catch(error){status.textContent=error.message||'Troli tidak dapat dikemas kini.';}
  }));
  dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
  dialog.addEventListener('close',()=>{dialog.remove();if(trigger?.isConnected)trigger.focus({preventScroll:true});},{once:true});
  dialog.showModal();
 }
 window.AZOBSSCustomPCDetails={open,specsMarkup};
})();
