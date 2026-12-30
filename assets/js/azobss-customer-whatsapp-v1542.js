(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AZOBSSCustomerWhatsApp1542=api;})(typeof window!=='undefined'?window:globalThis,function(){
'use strict';
function phone(value){
 const raw=String(value??'').trim();if(!raw||!/^[+\d\s().-]+$/.test(raw)||/\+/.test(raw.slice(1)))return '';
 let digits=raw.replace(/\D/g,'');const international=(raw.startsWith('+')&&!/^0[1-9]\d{7,9}$/.test(digits))||digits.startsWith('00');
 if(digits.startsWith('00'))digits=digits.slice(2);
 if(!international&&digits.startsWith('0'))digits='60'+digits.slice(1);
 else if(!international&&/^1\d{8,9}$/.test(digits))digits='60'+digits;
 if(digits.startsWith('600'))digits='60'+digits.slice(3);
 if(!/^[1-9]\d{7,14}$/.test(digits)||digits.startsWith('60')&&!/^60[1-9]\d{7,9}$/.test(digits))return '';
 return digits;
}
const url=value=>{const digits=phone(value);return digits?'https://web.whatsapp.com/send?phone='+digits:'';};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const svg='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4.1A8 8 0 1 1 20 11.5Z"/><path d="M9 8.5c.5 2.4 2.1 4 4.5 4.9l1.2-1.2 1.8.9c-.5 1.6-1.6 2.4-3.2 2-3.7-.9-6-3.2-6.8-6.8-.4-1.6.4-2.7 2-3.2l.9 1.8L9 8.5Z"/></svg>';
function action(value,{className='',iconOnly=false}={}){
 const href=url(value),title=href?'WhatsApp Customer · +'+phone(value):'Customer phone unavailable or invalid';
 const content=svg+'<span'+(iconOnly?' class="az-sr-visually-hidden"':'')+'>WhatsApp Customer</span>';
 const attrs='class="'+esc(className)+'" data-customer-whatsapp title="'+esc(title)+'" aria-label="'+esc(title)+'"';
 return href?'<a '+attrs+' href="'+href+'" target="_blank" rel="noopener noreferrer">'+content+'</a>':'<button '+attrs+' type="button" disabled aria-disabled="true">'+content+'</button>';
}
const browserWindow=typeof window!=='undefined'?window:null,pending=new Map(),inflight=new Map();
function notice(message,{guide=false,number=""}={}){
 if(!browserWindow?.document?.body)return;
 let el=document.getElementById('azWhatsappReuseStatus1545');
 if(!el){el=document.createElement('aside');el.id='azWhatsappReuseStatus1545';el.setAttribute('role','status');el.style.cssText='position:fixed;bottom:18px;right:18px;z-index:2147483647;width:min(410px,calc(100vw - 36px));box-sizing:border-box;padding:15px;border:1px solid #3c6578;border-radius:12px;background:#10283a;color:#effaff;font:13px/1.5 Arial,sans-serif;box-shadow:0 12px 40px #0008';document.body.append(el);}
 el.innerHTML='<button type="button" data-wa-notice-close style="float:right;border:0;background:transparent;color:inherit;font-size:20px;cursor:pointer" aria-label="Close WhatsApp status">×</button><p style="margin:0 22px 10px 0">'+esc(message)+'</p>'+(number?'<label>Customer number <input readonly aria-label="Customer WhatsApp number" value="+'+esc(number)+'" style="display:block;width:100%;box-sizing:border-box;padding:8px;margin-top:5px;color:inherit;background:#091a26;border:1px solid #3c6578;border-radius:6px"></label>':'')+(guide?'<a href="/azobss-firefox-whatsapp-pdf-bridge/INSTALL.html?v=1595" target="_blank" rel="noopener noreferrer" style="color:#83edc8">Optional Firefox Bridge ↗</a>':'');
 el.querySelector('[data-wa-notice-close]').onclick=()=>el.remove();
}
function target(value){
 try{const u=new URL(value);if(u.origin!=='https://web.whatsapp.com'||u.hash||u.username||u.password)return null;
  if(u.pathname==='/'&&!u.search)return {phone:'',home:true};
  const digits=u.searchParams.get('phone');if(u.pathname!=='/send'||u.searchParams.size!==1||!digits||phone(digits)!==digits)return null;
  return {phone:digits,home:false};
 }catch{return null;}
}
function bridgeReady(){
 if(!browserWindow)return false;
 const version=String(document.documentElement.getAttribute('data-azobss-firefox-whatsapp-extension-version')||'').match(/^(\d+)\.(\d+)\.(\d+)$/);
 return Number(document.documentElement.getAttribute('data-azobss-firefox-whatsapp-tab-reuse'))>=1552&&!!version&&(Number(version[1])>1||Number(version[1])===1&&(Number(version[2])>3||Number(version[2])===3&&Number(version[3])>=2));
}
async function manualContact(destination){
 let copied=false;
 if(destination.phone){try{await navigator.clipboard.writeText('+'+destination.phone);copied=true;}catch{}}
 const message=destination.home?'Switch to your existing WhatsApp tab. No new tab was opened.':(copied?'Customer number copied. ':'')+'Switch to your existing WhatsApp tab and select New chat to find this number. No new tab was opened.';
 notice(message,{number:destination.phone,guide:/Firefox\/\d+/i.test(navigator.userAgent||'')});
 return false; // Prepared for manual use; never claim the customer chat was opened.
}
async function requestOpen(value,navigateOnly){
 if(!browserWindow||!target(value))return false;
 const destination=target(value);
 if(!bridgeReady())return manualContact(destination);
 notice(navigateOnly?'Sedang membuka chat pelanggan di WhatsApp…':'Sedang membuka dan mengesahkan nombor pelanggan di WhatsApp…');
 const requestId='wa1545-'+(browserWindow.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2));
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{
   pending.delete(requestId);
   if(navigateOnly)notice('Semak chat pelanggan di tab WhatsApp.',{number:destination.phone});
   else notice('Chat pelanggan belum dapat disahkan. Semak status dan log masuk WhatsApp.');
   resolve(false);
  },120000);
  pending.set(requestId,{resolve,timer,...destination,navigateOnly});browserWindow.postMessage({type:'AZOBSS_FIREFOX_WA_OPEN_CHAT_REQUEST',requestId,...destination,...(navigateOnly?{navigateOnly}: {})},location.origin);
 });
}
function openURL(value,{navigateOnly=false}={}){
 const key=navigateOnly?'contact:'+value:value;
 if(inflight.has(key))return inflight.get(key);
 const task=requestOpen(value,navigateOnly).finally(()=>inflight.delete(key));inflight.set(key,task);return task;
}
function bridgeDraftReady(){return bridgeReady()&&Number(document.documentElement.getAttribute('data-azobss-firefox-whatsapp-text-draft'))>=1593;}
function bridgeDeliveryReady(){return bridgeDraftReady()&&Number(document.documentElement.getAttribute('data-azobss-firefox-whatsapp-delivery'))>=1594;}
async function requestDraft(number,text,delivery){
 try{await navigator.clipboard.writeText(text);}catch{}
 if(!bridgeDraftReady()){
  if(bridgeReady())await openURL(url(number));
  try{await navigator.clipboard.writeText(text);}catch{}
  notice('Semak nombor dealer pada tab WhatsApp sedia ada, kemudian tampal nota dengan Ctrl+V. Autoisi teks memerlukan Firefox Bridge 1.3.5.',{guide:true,number});
  return false;
 }
 notice('Sedang memilih tab WhatsApp sedia ada dan menyediakan draf dealer…');
 const requestId='draft1593-'+(browserWindow.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2));
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{pending.delete(requestId);notice('Draf belum dapat disahkan. Semak tab WhatsApp sedia ada dan gunakan nota yang disalin.');resolve(false);},120000);
  pending.set(requestId,{resolve,timer,phone:number,home:false,draft:true});
  browserWindow.postMessage({type:'AZOBSS_FIREFOX_WA_TEXT_REQUEST',requestId,phone:number,text,...(bridgeDeliveryReady()&&delivery?{delivery}:{})},location.origin);
 });
}
function openDraft(value,text,{delivery=null}={}){
 const number=phone(value),note=typeof text==='string'?text.trim():'';
 if(!browserWindow||!number||!note||note.length>12000)return Promise.resolve(false);
 const key=JSON.stringify([number,note,delivery]);
 if(inflight.has(key))return inflight.get(key);
 const task=requestDraft(number,note,delivery).finally(()=>inflight.delete(key));inflight.set(key,task);return task;
}
if(browserWindow?.document){
 browserWindow.addEventListener('message',event=>{
  if(event.source!==browserWindow||event.origin!==location.origin||!['AZOBSS_FIREFOX_WA_OPEN_CHAT_STATUS','AZOBSS_FIREFOX_WA_TEXT_STATUS'].includes(event.data?.type))return;
  const item=pending.get(event.data.requestId);if(!item)return;pending.delete(event.data.requestId);clearTimeout(item.timer);
  const opened=event.data.phoneVerified===true||
    (item.navigateOnly&&event.data.navigationRequested===true&&event.data.reused===true);
  const confirmed=event.data.ok===true&&(item.home||opened&&event.data.phone===item.phone)&&
    (!item.draft||event.data.draftVerified===true&&event.data.reused===true);
  if(confirmed)document.getElementById('azWhatsappReuseStatus1545')?.remove();
  else if(item.navigateOnly){
   const error=event.data.error||'';
   // Older bridges still try recipient verification after navigating to the chat.
   if(!error||error.startsWith('Nombor pelanggan belum ditemui di WhatsApp.')){
    notice('Semak chat pelanggan di tab WhatsApp.',{number:item.phone});
   }else notice(error);
  }else notice(event.data.error||'Tab WhatsApp terbuka tetapi nombor penerima belum disahkan. PDF dan nota tidak dihantar.');
  item.resolve(confirmed);
 });
 const click=event=>{const a=event.target?.closest?.('a[data-customer-whatsapp]');if(!a)return;event.preventDefault();event.stopImmediatePropagation();openURL(a.href,{navigateOnly:true});};
 browserWindow.addEventListener('click',click,{capture:true});browserWindow.addEventListener('auxclick',click,{capture:true});
}
return Object.freeze({phone,url,action,openURL,openDraft,bridgeReady,bridgeDraftReady,bridgeDeliveryReady});
});
