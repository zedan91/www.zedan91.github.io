const form=document.getElementById('dropForm');
const canvas=document.getElementById('intakeSignature');
const pen=canvas.getContext('2d');
const status=document.getElementById('dropStatus');
const submit=document.getElementById('dropSubmit');
let token='',stroke=null,moved=false,submission=0;

function message(value,error=false){
  status.textContent=value;
  status.toggleAttribute('data-error',error);
}
function point(event){
  const bounds=canvas.getBoundingClientRect();
  return [(event.clientX-bounds.left)*canvas.width/bounds.width,(event.clientY-bounds.top)*canvas.height/bounds.height];
}
function start(event){
  if(stroke||event.button!==0)return;
  const [x,y]=point(event);
  stroke={id:event.pointerId,x,y};
  canvas.setPointerCapture(event.pointerId);
}
function trace(event){
  if(stroke?.id!==event.pointerId)return;
  const [x,y]=point(event);
  if(Math.hypot(x-stroke.x,y-stroke.y)<1)return;
  pen.beginPath();
  pen.moveTo(stroke.x,stroke.y);
  pen.lineTo(x,y);
  pen.stroke();
  stroke.x=x;stroke.y=y;
  moved=true;
}
function stop(event){if(stroke?.id===event.pointerId)stroke=null;}

pen.strokeStyle='#152238';
pen.lineWidth=4;
pen.lineCap='round';
canvas.addEventListener('pointerdown',start);
canvas.addEventListener('pointermove',trace);
canvas.addEventListener('pointerup',stop);
canvas.addEventListener('pointercancel',stop);
canvas.addEventListener('lostpointercapture',stop);
document.getElementById('intakeErase').onclick=()=>{
  pen.clearRect(0,0,canvas.width,canvas.height);
  moved=false;
  message('');
};
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  if(!moved){message('Lukis tandatangan sebelum menghantar.',true);return;}
  const operation=++submission;
  const fields=new FormData(form);
  const payload={token,name:fields.get('name'),phone:fields.get('phone'),consent:fields.get('consent')==='on',
    signature:canvas.toDataURL('image/png')};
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
    pen.clearRect(0,0,canvas.width,canvas.height);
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
  stroke=null;moved=false;submit.disabled=false;
  pen.clearRect(0,0,canvas.width,canvas.height);
  form.reset();
  document.getElementById('dropSuccess').hidden=true;
  document.getElementById('dropReference').textContent='';
  form.hidden=!/^[A-Za-z0-9_-]{43}$/.test(token);
  message(form.hidden?'Imbas QR yang diberikan oleh admin untuk membuka borang serahan.':'',form.hidden);
}
window.addEventListener('hashchange',showInvitation);
showInvitation();

