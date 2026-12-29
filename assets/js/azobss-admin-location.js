window.AZStoreAdmin={init(api,headers){
 const form=document.getElementById('az-store-form');
 if(!form)return;
 const status=form.querySelector('[role=status]'),fields=form.querySelector('fieldset'),f=form.elements,
 load=form.querySelector('[data-fetch]'),preview=form.querySelector('[data-preview]'),summary=form.querySelector('summary');
 let revision=null,busy=false;
 const keys=['name','phone','address','latitude','longitude','cid','hours','instructions'];
 function values(){
  const data=Object.fromEntries(keys.map(k=>[k,f.namedItem(k).value.trim()]));
  for(const k of ['latitude','longitude'])data[k]=f.namedItem(k).valueAsNumber;
  data.appointment=f.namedItem('appointment').checked;
  return data;
 }
 function update(){
  const loc=values(),href=window.AZStore.url(loc);
  preview.textContent=loc.name+' · '+loc.address+' · '+loc.phone+' · '+loc.hours;
  for(const el of form.querySelectorAll('[data-pin]')){
   const link=el.dataset.pin==='profile'?href:window.AZStore.url({...loc,cid:''});
   if(link)el.href=link;else el.removeAttribute('href');
  }
 }
 async function run(save){
  if(busy)return;
  const body=save?JSON.stringify({location:values(),revision}):undefined;
  busy=load.disabled=fields.disabled=true;
  status.textContent=save?'Menyimpan…':'Memuatkan lokasi…';
  try{
   const r=await fetch(api+'/api/admin/pc-shop/store-location',{method:save?'PUT':'GET',cache:'no-store',headers:await headers(),body,signal:AbortSignal.timeout(20000)});
   const result=await r.json();
   if(!r.ok||!result.ok)throw Error(result.message||(r.status===403?'Log masuk sebagai admin.':'Lokasi tidak dapat dimuatkan.'));
   const loc=result.location;
   revision=loc.revision;
   keys.forEach(k=>f.namedItem(k).value=loc[k]);
   f.namedItem('appointment').checked=loc.appointment;
   update();window.AZStore.apply(loc);
   if(save)window.AZStore.notify?.();
   status.textContent=save?'Disimpan. Halaman pelanggan akan menggunakan lokasi ini apabila dimuat semula.':'Lokasi semasa dimuatkan.';
  }catch(e){status.textContent=e.message||'Sila cuba lagi.'}
  finally{busy=load.disabled=false;fields.disabled=revision===null}
 }
 load.onclick=()=>run(false);
 form.oninput=()=>{update();status.textContent='Perubahan belum disimpan.'};
 form.onsubmit=e=>{e.preventDefault();if(revision!==null&&form.reportValidity())run(true)};
 form.closest('details').addEventListener('toggle',e=>{if(e.target.open&&revision===null)run(false)});
}};
