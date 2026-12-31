/* Courier WhatsApp draft and local QR decoding. */
function phoneNumber(value){
 const raw=String(value||'').trim().replace(/^tel:/i,'');
 if(!/^\+?[\d\s().-]+$/.test(raw))return '';
 let digits=raw.replace(/\D/g,'');
 if(digits.startsWith('00'))digits=digits.slice(2);
 else if(!raw.startsWith('+')&&digits.startsWith('0'))digits='60'+digits.slice(1);
 return /^[1-9]\d{7,14}$/.test(digits)?digits:'';
}
export function parseCourierQr(value){
 const raw=String(value||'').trim();
 const direct=phoneNumber(raw);
 if(direct)return {phone:direct};
 if(/^BEGIN:VCARD\b/i.test(raw)||/^MECARD:/i.test(raw)){
  const values=[...raw.matchAll(/(?:^|[\r\n;])TEL(?:;[^:\r\n]*)?:([^\r\n;]+)/gi)].map(match=>phoneNumber(match[1])).filter(Boolean);
  if(new Set(values).size===1)return {phone:values[0]};
  return null;
 }
 let url;
 try{url=new URL(/^wa\.me\//i.test(raw)?'https://'+raw:raw);}catch(_){return null;}
 if(url.username||url.password||url.port)return null;
 if(url.protocol==='whatsapp:'&&url.hostname==='send'){
  const phone=phoneNumber(url.searchParams.get('phone'));return phone?{phone}:null;
 }
 if(url.protocol!=='https:')return null;
 if(url.hostname==='wa.me'){
  const phone=/^\/\d+\/?$/.test(url.pathname)?phoneNumber(url.pathname.replace(/\//g,'')):'';
  if(phone)return {phone};
  if(/^\/(?:message|qr)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname))return {link:'https://wa.me'+url.pathname};
 }
 if(['api.whatsapp.com','web.whatsapp.com','www.whatsapp.com'].includes(url.hostname)&&/^\/send\/?$/.test(url.pathname)){
  const phone=phoneNumber(url.searchParams.get('phone'));return phone?{phone}:null;
 }
 return null;
}
function address(person){
 const clean=value=>String(value||'').trim();
 const original=clean(person.address);
 const parts=[person.postcode,person.city,person.state,person.country].map(clean).filter(Boolean);
 const locality=parts.filter((part,index)=>parts.findIndex(value=>value.toLowerCase()===part.toLowerCase())===index);
 const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const hasPart=part=>new RegExp('(?:^|[\\s,])'+escape(part)+'(?:$|[\\s,])','i').test(original);
 const present=locality.filter(hasPart);
 const missing=locality.filter(part=>!hasPart(part));
 // Split a recognised trailing postcode/city/state from the street without discarding any other address text.
 const suffix=present.length&&person.postcode&&present[0]===clean(person.postcode)
  ? original.match(new RegExp('[\\s,]+('+present.map(escape).join('[\\s,]+')+')$','i')):null;
 const lines=suffix?[original.slice(0,suffix.index),locality.join(', ')]:[original,missing.join(', ')];
 const phone=phoneNumber(person.phone);
 return [clean(person.name),phone?'+'+phone:clean(person.phone),...lines].filter(Boolean).join('\n');
}
function parcelContents(record, parcel, index){
 const text=String(parcel.contents||'').trim();
 if(!text)return 'Parcel '+(index+1);
 const sold=record.items?.map(item=>item.qty+' × '+item.name);
 const generated=record.parcels.length===1&&sold?.length>1&&text===sold.join('; ').slice(0,500).trim();
 const items=generated?sold:text.split(/\r?\n|;\s*(?=\s*\d+\s*[×x]\s+)/i).map(item=>item.trim()).filter(Boolean);
 return items.length>1?['Items:',...items.map(item=>'• '+item)].join('\n'):text;
}
export function shippingMessage(records,sender,includeReference=false){
 if(!sender?.name||!sender.phone||!sender.address)throw new Error('Sender details are not ready.');
 if(!records.length)return '*SENDER / PENGIRIM*\n'+address(sender);
 for(const {recipient,reference} of records){
  if(!recipient?.name?.trim()||!recipient?.phone?.trim()||!recipient?.address?.trim())throw new Error('Complete recipient details for '+reference+' before sharing.');
 }
 const blocks=records.map(record=>{
  const parcels=record.parcels||[];
  const reference=String(record.reference||'').trim();
  const parcelLines=parcels.map((p,i)=>[
   parcels.length>1?'Parcel '+(i+1)+' / '+parcels.length:'',
   parcelContents(record,p,i),
   'Consignment type: '+(p.consignmentType||'Parcel'),
   p.quantity?'Quantity: '+p.quantity:'',
   p.value!==undefined&&p.value!==null&&p.value!==''&&Number.isFinite(Number(p.value))?'Declared value: RM '+Number(p.value).toFixed(2):'',
   'Courier payment type: '+(p.courierPaymentType||'Paid By Me'),
   p.weight?'Weight: '+p.weight+' kg':'',
   p.length&&p.width&&p.height?'Dimensions: '+[p.length,p.width,p.height].join(' × ')+' cm':'',
   p.fragile?'Fragile - handle with care':''
  ].filter(Boolean).join('\n'));
  return ['*SENDER / PENGIRIM*\n'+address(record.sender||sender),
   '*RECIPIENT / PENERIMA*\n'+address(record.recipient)+'\nAddress type: '+(record.recipient.addressType||'Home'),
   '*PARCEL / BUNGKUSAN*\n'+parcelLines.join('\n\n'),
   includeReference&&reference?(/^AZR-/i.test(reference)?'Receipt: ':'Order reference: ')+reference:''
  ].filter(Boolean).join('\n\n');
 });
 return blocks.join('\n\n----------------\n\n');
}
export function whatsappTarget(target,message){
 const base=target.phone?'https://wa.me/'+target.phone:target.link;
 if(!base||!message.trim())return null;
 const full=base+'?text='+encodeURIComponent(message);
 // Browser URL length limits vary. Long batches and opaque QR links can use the copied draft.
 return target.phone&&full.length<=7000?{url:full,copyFirst:false}:{url:base,copyFirst:true};
}

let decoderPromise;
function decoder(){
 if(!decoderPromise)decoderPromise=import('./vendor/jsqr-1.4.0.js?v=1806').then(({default:readQr})=>{
  if(typeof readQr!=='function')throw new Error('QR reader could not start.');
  return readQr;
 }).catch(()=>{decoderPromise=null;throw new Error('QR reader could not load. Try again.');});
 return decoderPromise;
}
async function readQrImage(file){
 if(typeof createImageBitmap==='function'){
  try{return await createImageBitmap(file);}catch(_){/* Try the browser image decoder. */}
 }
 const data=await new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(new Error('Unable to read the selected file.'));
  reader.readAsDataURL(file);
 });
 const img=new Image();
 img.src=data;
 await img.decode();
 return img;
}
export function courierFileFormats(profile,mappedFormat=''){
 if(['easyparcel-official','gdex','grabexpress','poslaju'].includes(profile))return ['xlsx'];
 if(profile==='lalamove')return ['csv'];
 if(['counter-csv','manifest'].includes(profile))return ['xlsx','csv'];
 if(profile==='template')return ['csv','xlsx'].includes(mappedFormat)?[mappedFormat]:[];
 if(profile==='ninjavan')return ['csv','xlsx'];
 return [];
}
export function createShippingWhatsApp(parent,copy,fileOptions){
 const get=id=>parent.querySelector('#azShippingWhatsApp'+id+'1805');
 const modal=get(''),number=get('Number'),message=get('Message'),status=get('Status'),hint=get('Hint');
 const camera=get('Camera'),video=get('Video'),imageInput=get('Image'),openLink=get('Open');
 const includeReference=get('IncludeReference'),includeFile=get('IncludeFile'),filePanel=get('FilePanel'),profile=get('Profile'),format=get('Format');
 const prepareButton=get('PrepareFile'),downloadButton=get('DownloadFile'),shareButton=get('NativeShare'),fileNote=get('FileNote'),fileStatus=get('FileStatus');
 const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
 let stream=null,timer=null,operation=0,trigger=null;
 let file=null,fileDownloaded=false,fileWorking=false,fileOperation=0,selectedKeys=[],deviceShareFailed=false;
 let draftRecords=[],draftSender=null;
 const showStatus=(text,error=false)=>{status.textContent=text;status.classList.toggle('error',error);};
 const showFileStatus=(text,error=false)=>{fileStatus.textContent=text;fileStatus.classList.toggle('error',error);};
 const nativeShareAvailable=()=>{try{return !deviceShareFailed&&!!file&&typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare({files:[file]});}catch(_){return false;}};
 function renderFile(){
  filePanel.hidden=!includeFile.checked;
  includeFile.disabled=!selectedKeys.length||fileWorking;
  profile.disabled=fileWorking;
  const formats=courierFileFormats(profile.value,fileOptions.mappedFormat());
  for(const option of format.options)option.disabled=!formats.includes(option.value);
  if(!formats.includes(format.value))format.value=formats[0]||'';
  format.disabled=fileWorking||formats.length<=1;
  prepareButton.disabled=fileWorking||!formats.length;
  downloadButton.disabled=fileWorking||!file;
  shareButton.hidden=!nativeShareAvailable();
  shareButton.disabled=fileWorking||!file;
  const generic=profile.value==='manifest',mapped=profile.value==='template';
  fileNote.textContent=profile.value==='counter-csv'?'One row per untracked domestic parcel. Excel preserves phone numbers and postcodes as text. Use CSV if the counter can import this column layout.':generic?'Manifest for review. Choose Excel to preserve phone numbers and postcodes as text, or the official format for automatic import.':mapped?(formats.length?'Uses the template and reviewed mapping in Bulk courier export.':'Configure the courier template and read its columns in Bulk courier export first.'):'Official courier format. Confirm actual parcel details before preparing the file.';
 }
 function resetFile(){
  fileOperation++;file=null;fileDownloaded=false;fileWorking=false;deviceShareFailed=false;
  showFileStatus('');renderFile();update();
 }
 function downloadFile(){
  if(!file)return;
  const url=URL.createObjectURL(file),link=document.createElement('a');
  link.href=url;link.download=file.name;link.hidden=true;modal.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  fileDownloaded=true;showFileStatus('Downloaded '+file.name+'. Attach it as a document in the courier chat.');
  update();
 }
 async function prepareFile(){
  if(fileWorking||!includeFile.checked||!selectedKeys.length)return;
  resetFile();const token=fileOperation;
  fileWorking=true;renderFile();update();showFileStatus('Preparing courier import file…');
  try{
   const selectedProfile=profile.value,selectedFormat=format.value;
   const result=await fileOptions.prepare(selectedProfile,selectedFormat,selectedKeys.slice());
   if(token!==fileOperation||!modal.open)return;
   if(!result.blob?.size)throw new Error('The export returned an empty file.');
   file=new File([result.blob],result.filename,{type:result.blob.type});
   const parcels=result.records.reduce((count,record)=>count+record.parcels.length,0);
   showFileStatus(file.name+' · '+result.records.length+' order(s) · '+parcels+' parcel(s). Ready to share.');
  }catch(error){if(token===fileOperation&&modal.open)showFileStatus(error.message||'Could not prepare the file.',true);}
  finally{if(token===fileOperation&&modal.open){fileWorking=false;renderFile();update();}}
 }
 async function shareFile(){
  if(!nativeShareAvailable())return;
  try{await navigator.share({files:[file],text:message.value});showFileStatus('File passed to the device sharing menu. Select the courier chat and confirm the attachment.');}
  catch(error){if(error.name==='AbortError')return;deviceShareFailed=true;renderFile();update();showFileStatus('Device sharing is unavailable on this browser. Open the courier chat in WhatsApp and attach the downloaded file.',true);}
 }
 function update(){
  const target=parseCourierQr(number.value),destination=target&&whatsappTarget(target,message.value);
  const needsFile=includeFile.checked;
  if(destination&&(!needsFile||file&&!fileWorking)){openLink.href=destination.url;openLink.setAttribute('aria-disabled','false');}
  else{openLink.removeAttribute('href');openLink.setAttribute('aria-disabled','true');}
  openLink.textContent=needsFile&&file&&!fileDownloaded?'Download & Open WhatsApp ↗':'Open WhatsApp ↗';
  const messageHint=destination?.copyFirst?'Copy the message first, then open the QR chat and paste it.':'Check the courier counter number and message before sending in WhatsApp.';
  const downloadHint=fileDownloaded?'The file is downloaded. Open WhatsApp and attach it as a document.':'Open WhatsApp to download the file and open the selected courier chat, then attach it as a document.';
  const deviceHint=nativeShareAvailable()?' Device sharing opens the system share menu, where you must select the courier chat.':'';
  hint.textContent=needsFile?(file?downloadHint+deviceHint+' '+messageHint:'Prepare the courier import file first. '+messageHint):messageHint;
 }
 function stopCamera(){
  operation++;clearTimeout(timer);timer=null;
  stream?.getTracks().forEach(track=>track.stop());stream=null;
  video.pause();video.srcObject=null;camera.hidden=true;
 }
 function acceptQr(value){
  const target=parseCourierQr(value);
  if(!target){number.value='';update();showStatus('This QR does not contain a single phone number or supported WhatsApp chat link. Try another QR.',true);return;}
  number.value=target.phone?'+'+target.phone:target.link;
  update();showStatus(target.phone?'Courier number detected. Check it before opening WhatsApp.':'WhatsApp chat QR detected. Copy the message and open the chat.');
  number.focus();
 }
 function decodePixels(source,width,height,readQr){
  if(!width||!height)return null;
  const scale=Math.min(1,1280/Math.max(width,height));
  canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  context.drawImage(source,0,0,canvas.width,canvas.height);
  const pixels=context.getImageData(0,0,canvas.width,canvas.height);
  return readQr(pixels.data,pixels.width,pixels.height)?.data||null;
 }
 async function startCamera(){
  stopCamera();const token=operation;
  showStatus('Opening camera…');
  try{
   if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera access is unavailable. Upload a QR image instead.');
   const readQr=await decoder();
   if(token!==operation||!modal.open)return;
   const acquired=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
   if(token!==operation||!modal.open){acquired.getTracks().forEach(track=>track.stop());return;}
   stream=acquired;video.srcObject=stream;camera.hidden=false;
   await video.play();
   if(token!==operation||!modal.open)return;
   showStatus('Point the camera at the courier counter QR.');
   function scan(){
    if(token!==operation||!modal.open)return;
    try{
     const value=video.readyState>=2&&decodePixels(video,video.videoWidth,video.videoHeight,readQr);
     if(value){stopCamera();acceptQr(value);return;}
     timer=setTimeout(scan,180);
    }catch(_){stopCamera();showStatus('Unable to read camera. Upload a QR image instead.',true);}
   }
   scan();
  }catch(error){
   if(token!==operation||!modal.open)return;
   stopCamera();showStatus(error.name==='NotAllowedError'?'Camera permission denied. Allow camera access or upload a QR image.':error.message||'Camera unavailable. Upload a QR image instead.',true);
  }
 }
 async function scanFile(file){
  stopCamera();const token=operation;
  if(!file)return;
  if(!file.type.startsWith('image/')||file.size>20*1024*1024){showStatus('Choose a QR image up to 20 MB.',true);return;}
  let img;
  try{
   showStatus('Reading QR image…');
   const readQr=await decoder();
   img=await readQrImage(file);
   if(token!==operation||!modal.open)return;
   const value=decodePixels(img,img.naturalWidth||img.width,img.naturalHeight||img.height,readQr);
   if(value)acceptQr(value);else showStatus('No QR code found. Try a sharp, well-lit image.',true);
  }catch(error){if(token===operation&&modal.open)showStatus(error.message||'Unable to read this image. Try another QR image.',true);}
  finally{img?.close?.();imageInput.value='';}
 }
 function clear(){
  stopCamera();number.value='';message.value='';imageInput.value='';includeReference.checked=false;includeReference.disabled=true;draftRecords=[];draftSender=null;includeFile.checked=false;selectedKeys=[];showStatus('');resetFile();
 }
 number.addEventListener('input',()=>{showStatus('');update();});
 message.addEventListener('input',update);
 includeReference.addEventListener('change',()=>{
  message.value=shippingMessage(draftRecords,draftSender,includeReference.checked);
  update();
 });
 get('Scan').addEventListener('click',startCamera);
 get('Stop').addEventListener('click',()=>{stopCamera();showStatus('Camera stopped.');});
 imageInput.addEventListener('change',()=>scanFile(imageInput.files[0]));
 includeFile.addEventListener('change',resetFile);
 profile.addEventListener('change',()=>{if(['manifest','counter-csv'].includes(profile.value))format.value='xlsx';resetFile();});
 format.addEventListener('change',resetFile);
 prepareButton.addEventListener('click',prepareFile);
 downloadButton.addEventListener('click',downloadFile);
 shareButton.addEventListener('click',shareFile);
 get('Copy').addEventListener('click',async()=>{try{await copy(message.value);showStatus('Message copied.');}catch(error){showStatus(error.message,true);}});
 openLink.addEventListener('click',event=>{
  if(openLink.getAttribute('aria-disabled')==='true'){event.preventDefault();return;}
  if(includeFile.checked&&file&&!fileDownloaded)downloadFile();
 });
 get('Close').addEventListener('click',()=>modal.close());
 modal.addEventListener('close',()=>{clear();if(parent.open)trigger?.focus();});
 parent.addEventListener('close',()=>{if(modal.open)modal.close();clear();});
 return {async open(records,sender,scan){
  if(modal.open)return;
  const draft=shippingMessage(records,sender);
  trigger=document.activeElement;clear();
  draftRecords=records;draftSender=sender;includeReference.disabled=!records.length;
  selectedKeys=records.map(record=>record.key);
  profile.value=fileOptions.preferredProfile(records)||'manifest';
  format.value=['manifest','counter-csv'].includes(profile.value)?'xlsx':'csv';renderFile();
  message.value=draft;get('Count').textContent=records.length?records.length+' selected order(s)':'Sender only';
  update();modal.showModal();number.focus();
  if(scan)await startCamera();
 }};
}
