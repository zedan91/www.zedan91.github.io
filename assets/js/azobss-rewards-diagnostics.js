// Explicit admin-only diagnostic requests. Backend validates Firebase token; no admin key fallback.
const API='https://azobss-lucky-draw-api.onrender.com';
const frontendRelease='1794';
const fmt=v=>v===true?'LULUS':v===false?'GAGAL':'Belum diuji';
function render(container,data){
 const rows=[
 ['Frontend (modul diagnostik)','v'+frontendRelease],
 ['Backend release',data.release?'v'+data.release:'Tidak diketahui'],
 ['Version synchronization',data.release===frontendRelease?'SEPADAN':'TIDAK SEPADAN'],
 ['Render commit',data.commit||'Tidak dilaporkan'],
 ['Firebase Admin Authentication',fmt(data.authVerified)],
 ['Firestore config read',fmt(data.configRead?.ok)],
 ['HMAC Secret',data.hmacConfigured?'Dikonfigurasi':'Belum dikonfigurasi'],
 ['Scheduler Secret',data.schedulerSecretConfigured?'Dikonfigurasi':'Belum dikonfigurasi'],
 ['Cloudflare Turnstile',data.turnstileConfigured?'Dikonfigurasi':'Belum dikonfigurasi'],
 ['Compliance Lock',data.complianceApproved?'Diluluskan / semak status kempen':'DIKUNCI'],
 ['Storage',data.storage||'Tidak diketahui'],
 ['Scheduler (sejak proses backend bermula)',data.lastScheduler?JSON.stringify(data.lastScheduler):'Belum direkodkan sejak server bermula'],
 ['Masa respons backend',Number.isFinite(data.elapsedMs)?data.elapsedMs+' ms':'—']
 ];
 if(data.probe)rows.push(['Firestore write',fmt(data.probe.write)],['Firestore read-back',fmt(data.probe.read)],['Firestore cleanup',fmt(data.probe.cleanup)]);
 if(data.simulation){
  const r=data.simulation;
  rows.push(['Rewards Test Mode (simulasi)',r.joined?'LULUS: '+r.steps.join(' → ')+' mata':'GAGAL'],['Duplicate / self-referral',fmt(r.duplicateBlocked&&r.selfReferralBlocked)],['Pelawat berbeza',fmt(r.distinctVisitorEnforced)],['Kuiz 5 soalan',r.quizPassed===true?'LULUS: '+r.quizScore+'/5':'GAGAL'],['Satu penyertaan simulasi',fmt(r.oneEntry)]);
 }
 const out=container.querySelector('[data-rd-results]');out.replaceChildren();
 const dl=document.createElement('dl');dl.className='az-rd-grid';
 for(const [label,value] of rows){
  const dt=document.createElement('dt'),dd=document.createElement('dd');
  dt.textContent=label;dd.textContent=String(value);dl.append(dt,dd);
 }out.append(dl);
}
for(const container of document.querySelectorAll('[data-az-rewards-diagnostics]')){
 const buttons=[...container.querySelectorAll('[data-rd-mode]')],status=container.querySelector('[data-rd-status]');
 for(const button of buttons)button.addEventListener('click',async()=>{
  buttons.forEach(b=>b.disabled=true);status.textContent='Menghubungi backend…';
  try{
   if(typeof window.azobssGetFirebaseAuthHeaders!=='function')throw Error('Sesi admin belum tersedia. Log masuk semula.');
   const headers=await window.azobssGetFirebaseAuthHeaders(true);
   if(!headers?.Authorization)throw Error('Sesi Firebase admin diperlukan.');
   const res=await fetch(API+'/api/admin/rewards/diagnostics',{method:'POST',headers:{Authorization:headers.Authorization,'Content-Type':'application/json'},body:JSON.stringify({mode:button.dataset.rdMode}),cache:'no-store',signal:AbortSignal.timeout(120000)});
   const data=await res.json();
   if(!res.ok||!data.ok)throw Error(res.status===403?'Akses admin Firebase diperlukan.':res.status===429?'Ujian masih berjalan atau terlalu kerap. Cuba selepas 30 saat.':'Diagnostik tidak tersedia (HTTP '+res.status+').');
   render(container,data);
   status.textContent='Semakan selesai pada '+new Date().toLocaleString('ms-MY',{timeZone:'Asia/Kuala_Lumpur'})+'. '+(data.simulation?'Simulasi sahaja; bukan penyertaan sebenar.':data.probe?'Semak keputusan write/read/cleanup di bawah.':'Status konfigurasi tidak membuktikan fungsi hujung ke hujung.');
  }catch(error){container.querySelector('[data-rd-results]').replaceChildren();status.textContent=error.message||'Semakan gagal.';}
  finally{buttons.forEach(b=>b.disabled=false);}
 });
}
