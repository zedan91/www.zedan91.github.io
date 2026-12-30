import {setupServiceSignature} from './azobss-service-signature.js?v=1631';

const form=document.getElementById('dropForm');
const signature=setupServiceSignature(document.getElementById('intakeSignature'),document.getElementById('intakeErase'),()=>message(''));
const status=document.getElementById('dropStatus');
const submit=document.getElementById('dropSubmit');
let token='',submission=0;

function message(value,error=false){
  status.textContent=value;
  status.toggleAttribute('data-error',error);
}
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  const signed=signature.value();
  if(!signed){message('Lukis tandatangan sebelum menghantar.',true);return;}
  const operation=++submission;
  const fields=new FormData(form);
  const payload={token,name:fields.get('name'),phone:window.AZPhone.read(form.elements.namedItem('phone')),consent:fields.get('consent')==='on',
    signature:signed};
  submit.disabled=true;
  message('Menghantar bukti serahan…');
  try{
    const response=await fetch('https://azobss-backend.onrender.com/api/service-intake',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(45000)
    });
    const result=await response.json();
    if(operation!==submission)return;
    if(!response.ok||!result.ok)throw new Error(result.error||'Bukti serahan belum dapat disimpan.');
    form.reset();
    signature.clear();
    form.hidden=true;
    document.getElementById('dropReference').textContent=result.reference;
    document.getElementById('dropSuccess').hidden=false;
    history.replaceState(null,'',location.pathname);
    message('');
  }catch(error){
    if(operation!==submission)return;
    message(error.name==='TimeoutError'||error instanceof TypeError?'Sambungan terganggu. Tekan hantar sekali lagi.':error.message,true);
  }finally{if(operation===submission)submit.disabled=false;}
});
function showInvitation(){
  token=location.hash.slice(1);
  submission++;
  submit.disabled=false;
  signature.clear();
  form.reset();
  document.getElementById('dropSuccess').hidden=true;
  document.getElementById('dropReference').textContent='';
  form.hidden=!/^[A-Za-z0-9_-]{43}$/.test(token);
  message(form.hidden?'Imbas QR yang diberikan oleh admin untuk membuka borang serahan.':'',form.hidden);
}
window.addEventListener('hashchange',showInvitation);
showInvitation();

