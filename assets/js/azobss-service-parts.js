(()=>{'use strict';
const root=document.getElementById('laptopParts');if(!root)return;
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=n=>'RM'+Number(n).toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2});
let rows=[],page=1,list=[];const size=12,storage='azobss-service-parts-list-v1';
const key=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,''),priced=p=>Number.isFinite(p.price)&&p.price>0;
const brands=p=>['ACER','ASUS','DELL','HP','LENOVO','MSI','APPLE','HUAWEI','SAMSUNG','TOSHIBA','SONY','MICROSOFT','FUJITSU','AVITA','LG','RAZER','HONOR','MEDION','SCHENKER','TONGFANG','PACKARD BELL','GATEWAY','DYNABOOK'].filter(b=>new RegExp('\\b'+b+'\\b','i').test(p.name+' '+p.laptopModels.join(' ')+' '+(/Alienware/i.test(p.laptopModels.join(' '))?'DELL':'')));
function detail(p){
 const heading=p.deviceScope==='accessory'?'Peranti rujukan':'Model laptop rujukan';
 const empty=p.deviceScope==='accessory'?'Ini aksesori peranti, bukan padanan laptop tertentu.':'Model khusus belum dapat disahkan. Hantar gambar label laptop serta nombor panel / part number asal kepada AZOBSS untuk semakan.';
 const fit=p.category==='Skrin'?'Sahkan nombor panel, pin/connector, kedudukan kabel, resolusi, refresh rate, touch dan mounting.':p.category==='Bateri'?'Sahkan kod bateri, voltan, bentuk dan connector.':p.category==='Adapter'?'Sahkan voltan, watt, connector dan polariti.':'Sahkan model penuh, part number, layout, mounting dan connector.';
 return '<div class="part-spec-content">'+(p.specs.length?'<dl>'+p.specs.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>':'')+'<h4>'+heading+'</h4>'+(p.laptopModels.length?'<ul>'+p.laptopModels.map(m=>'<li>'+esc(m)+'</li>').join('')+'</ul>':'<p>'+empty+'</p>')+'<p class="parts-note">'+fit+(p.category==='Skrin'?' Model di atas ialah rujukan katalog pembekal bagi panel atau alternatif yang sepadan. Model laptop yang sama boleh mempunyai beberapa pilihan skrin; connector, Hz dan pemasangan mesti disahkan.':'')+(p.specReview?' '+esc(p.specReview):'')+'</p></div>';
}
function draw(){
 const q=key($('partsSearch').value),cat=$('partsCategory').value,brand=$('partsBrand').value,scoped=rows.filter(p=>!cat||p.category===cat),available=[...new Set(scoped.flatMap(brands))].sort();if(scoped.some(p=>!brands(p).length))available.push('Perlu semak model');
 $('partsBrand').innerHTML='<option value="">Semua jenama laptop</option>'+available.map(b=>'<option>'+b+'</option>').join('');$('partsBrand').value=available.includes(brand)?brand:'';
 const matches=scoped.filter(p=>(!q||key(p.name+' '+p.laptopModels.join(' ')+' '+(/Alienware/i.test(p.laptopModels.join(' '))?'DELL':'')+' '+p.specs.flat().join(' ')).includes(q))&&(!$('partsBrand').value||($('partsBrand').value==='Perlu semak model'?!brands(p).length:brands(p).includes($('partsBrand').value))));const pages=Math.max(1,Math.ceil(matches.length/size));page=Math.min(page,pages);
 $('partsCount').textContent=matches.length+' pilihan · '+rows.length+' varian katalog';
 $('partsGrid').innerHTML=matches.slice((page-1)*size,page*size).map(p=>`<article class="part-card"><div class="part-photo"><img loading="lazy" src="${esc(p.image)}" alt="${esc(p.name)}"></div><div class="part-copy"><small>${esc(p.category)}</small><h3>${esc(p.name.replace(/^REPLACEMENT\s*(?:LAPTOP\/?NOTEBOOK)?\s*/i,''))}</h3><strong class="part-price">${priced(p)?money(p.price):'Harga perlu disahkan'}</strong><small>Alat ganti sahaja · pemasangan berasingan</small><button class="btn secondary" type="button" data-spec-part="${esc(p.id)}">Spesifikasi & laptop yang sesuai</button><button class="btn primary" type="button" data-add-part="${esc(p.id)}">＋ Add to Cart</button></div></article>`).join('')||'<div class="parts-empty"><h3>Belum ada padanan</h3><p>Berikan model laptop atau gambar part number supaya kami boleh semak.</p><a class="btn secondary" target="_blank" rel="noopener noreferrer" href="https://wa.me/601135600723?text='+encodeURIComponent('Salam AZOBSS, saya ingin semak '+(cat||'alat ganti laptop')+'. Saya akan berikan model laptop dan gambar part number.')+'">Tanya '+esc(cat||'alat ganti laptop')+' ↗</a></div>';
 const start=Math.floor((page-1)/10)*10+1,end=Math.min(start+9,pages);
 $('partsPage').innerHTML=Array.from({length:end-start+1},(_,i)=>{const n=start+i;return '<button type="button" class="btn secondary" data-parts-page="'+n+'" aria-label="Halaman '+n+'"'+(n===page?' aria-current="page"':'')+'>'+n+'</button>';}).join('');
 $('partsFirst').disabled=$('partsPrev').disabled=page===1;$('partsLast').disabled=$('partsNext').disabled=page===pages;$('partsLast').dataset.partsPage=pages;
 $('partsPageStatus').textContent='Halaman '+page+' daripada '+pages;
}
 function save(updateRows=true){try{localStorage.setItem(storage,JSON.stringify(list));}catch{}renderList(updateRows);}
function renderList(updateRows=true){
 const chosen=list.map(l=>({p:rows.find(p=>p.id===l.id),qty:l.qty})).filter(l=>l.p);let total=0,unknown=false;$('partsList').dataset.hasItems=String(chosen.length>0);
 $('partsListCount').textContent=chosen.reduce((n,l)=>n+l.qty,0);const markup=chosen.map(({p,qty})=>{if(priced(p))total+=p.price*qty;else unknown=true;return `<div class="part-list-row"><img src="${esc(p.image)}" alt=""><div><strong>${esc(p.name)}</strong><small>${priced(p)?money(p.price)+' / unit':'Harga belum disahkan'}</small></div><label>Kuantiti<input type="number" min="1" max="99" value="${qty}" data-part-qty="${esc(p.id)}" aria-label="Kuantiti ${esc(p.name)}"></label><b data-line-total="${esc(p.id)}">${priced(p)?money(p.price*qty):'Semak harga'}</b><button type="button" class="btn secondary" data-remove-part="${esc(p.id)}" aria-label="Buang ${esc(p.name)}">×</button></div>`;}).join('')||'<p>Belum ada barang dipilih. Tekan Add to Cart pada barang yang anda mahu.</p>';
 if(updateRows)$('partsListRows').innerHTML=markup;else document.querySelectorAll('[data-line-total]').forEach(el=>{const l=chosen.find(l=>l.p.id===el.dataset.lineTotal);if(l)el.textContent=priced(l.p)?money(l.p.price*l.qty):'Semak harga';});
 $('partsListTotal').textContent=money(total)+(unknown?' + item belum berharga':'');$('partsListContact').hidden=!chosen.length;
 $('partsListCheckout').hidden=!chosen.length;
 const text=['Salam AZOBSS, saya ingin semak senarai alat ganti ini:',...chosen.map(({p,qty})=>`${p.name} × ${qty} — ${priced(p)?money(p.price*qty):'semak harga'}`),'Jumlah alat ganti: '+money(total)+(unknown?' + item belum berharga':''),'Model laptop / part number: '+($('partsLaptop').value.trim()||'Saya akan berikan gambar label'),'Keperluan: '+$('partsNeed').value,'Mohon sahkan stok, keserasian dan kos pemasangan/penghantaran sebelum bayaran.'].join('\n');$('partsListContact').href='https://wa.me/601135600723?text='+encodeURIComponent(text);
}
 $('partsListCheckout').onclick=()=>{
  const hub=window.AZOBSSCustomerHub1538;
  const chosen=list.flatMap(line=>{const part=rows.find(row=>row.id===line.id);return part?[{part,qty:line.qty}]:[];});
  const status=$('partsListStatus');
  if(!hub||!chosen.length)return;
  if(chosen.some(({qty})=>qty>20)){status.textContent='Kuantiti maksimum ialah 20 unit bagi setiap model.';return;}
  const cart=new Map(hub.readTech().map(item=>[String(item.productId),item]));
  const requestNote='Alat ganti · '+$('partsNeed').value+($('partsLaptop').value.trim()?' · Model / part number: '+$('partsLaptop').value.trim():'');
  for(const {part,qty} of chosen){
   const productId='ITPART-'+part.id;
   cart.set(productId,{productId,name:part.name,qty,unitPrice:priced(part)?part.price:0,image:part.image,
    category:part.category,itemType:'service-part',priceStatus:'snapshot',requiresConfirmation:true,requestNote});
  }
  if(cart.size>24){status.textContent='Maksimum 24 model setiap permintaan. Semak troli anda dahulu.';return;}
  hub.saveTech([...cart.values()]);
  location.assign('/checkout/?tech=1');
 };
root.addEventListener('click',e=>{const spec=e.target.closest('[data-spec-part]');if(spec){const p=rows.find(p=>p.id===spec.dataset.specPart);if(p){$('partsSpecTitle').textContent=p.name;$('partsSpecBody').innerHTML='<img class="part-spec-image" src="'+esc(p.image)+'" alt="'+esc(p.name)+'"><strong class="part-price">'+(priced(p)?money(p.price):'Harga perlu disahkan')+'</strong>'+detail(p)+'<button type="button" class="btn primary" id="partsSpecAdd">＋ Add to Cart</button>';$('partsSpecAdd').onclick=()=>{const b=root.querySelector('[data-add-part="'+CSS.escape(p.id)+'"]');b?.click();$('partsSpecDialog').close();};$('partsSpecDialog').showModal();}return;}const b=e.target.closest('[data-add-part]');if(!b)return;const p=rows.find(p=>p.id===b.dataset.addPart);if(!p)return;const existing=list.find(l=>l.id===p.id);if(existing)existing.qty=Math.min(99,existing.qty+1);else if(list.length<100)list.push({id:p.id,qty:1});save();$('partsListStatus').textContent='Ditambah: '+p.name;b.textContent='✓ Ditambah · tambah lagi';});
 $('partsList').addEventListener('click',e=>{const b=e.target.closest('[data-remove-part]');if(b){list=list.filter(l=>l.id!==b.dataset.removePart);save();}});
 $('partsList').addEventListener('input',e=>{if(e.target.dataset.partQty){const l=list.find(l=>l.id===e.target.dataset.partQty);if(l){l.qty=Math.max(1,Math.min(99,Math.floor(Number(e.target.value)||1)));save(false);}}});
 for(const id of ['partsSearch','partsCategory','partsBrand'])$(id).addEventListener(id==='partsSearch'?'input':'change',()=>{page=1;draw();});
 root.querySelector('[data-parts-clear]').onclick=()=>{$('partsSearch').value='';page=1;draw();$('partsSearch').focus();};
 root.querySelector('.parts-pager').addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;const next=b.id==='partsPrev'?page-1:b.id==='partsNext'?page+1:Number(b.dataset.partsPage);if(!Number.isInteger(next)||next<1)return;page=next;draw();root.scrollIntoView({block:'start'});});
 document.querySelector('[href="#partsList"]').addEventListener('click',e=>{
  if (list.length) return;
  e.preventDefault();
  $('partsListStatus').textContent='Belum ada barang dipilih. Tekan Add to Cart dahulu.';
 });
 $('partsSpecClose').onclick=()=>$('partsSpecDialog').close();$('partsSpecDialog').addEventListener('click',e=>{if(e.target===$('partsSpecDialog'))$('partsSpecDialog').close();});
 for(const id of ['partsLaptop','partsNeed'])$(id).addEventListener('input',renderList);
 document.querySelectorAll('[data-open-service]').forEach(b=>b.addEventListener('click',()=>{$('serviceBooking').open=true;$('serviceBooking').scrollIntoView({block:'start',behavior:'smooth'});}));
 async function load(){try{const r=await fetch('/Tempah-Servis-IT/laptop-parts.json?v=1606');if(!r.ok)throw Error();const d=await r.json();rows=(d.products||[]).map(p=>({...p,specs:p.specs||[],laptopModels:p.laptopModels||[]}));try{const stored=JSON.parse(localStorage.getItem(storage)||'[]');if(Array.isArray(stored))list=stored.filter(l=>rows.some(p=>p.id===l.id)&&Number.isInteger(l.qty)&&l.qty>0&&l.qty<=99).slice(0,100);}catch{}$('partsCategory').innerHTML='<option value="">Semua alat ganti</option>'+d.categories.map(c=>'<option>'+esc(c)+'</option>').join('');draw();renderList();}catch{ $('partsCount').textContent='Katalog belum dapat dimuatkan';$('partsGrid').innerHTML='<button class="btn secondary" id="partsRetry">Cuba lagi</button>';$('partsRetry').onclick=load;}}
 load();
})();
