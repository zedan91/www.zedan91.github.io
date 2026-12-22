import './azobss-receipt-fields.js?v=1776';
import './azobss-receipt-details.js?v=1793';
import './azobss-receipt-image.js?v=1793';

const {fullCrop,extract,suggestedName,validCrop,findPaperCrop} = globalThis.azReceiptFields;
const maxImageSize = 2200;
const receiptDetails=globalThis.azReceiptDetails,receiptImage=globalThis.azReceiptImage;

function canvas(width,height) {
  const surface = document.createElement('canvas');
  surface.width = Math.max(1,Math.round(width));
  surface.height = Math.max(1,Math.round(height));
  const context = surface.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0,0,surface.width,surface.height);
  return {surface,context};
}

async function pageImage(source,pageNumber) {
  if (source.pdf) {
    const page = await source.pdf.getPage(pageNumber);
    const unit = page.getViewport({scale:1});
    const viewport = page.getViewport({scale:Math.min(4,maxImageSize / Math.max(unit.width,unit.height))});
    const {surface,context} = canvas(viewport.width,viewport.height);
    await page.render({canvasContext:context,viewport}).promise;
    return surface;
  }
  const image = await createImageBitmap(source.blob);
  try {
    const scale = Math.min(1,maxImageSize / Math.max(image.width,image.height));
    const {surface,context} = canvas(image.width*scale,image.height*scale);
    context.drawImage(image,0,0,surface.width,surface.height);
    return surface;
  } finally {
    image.close();
  }
}

async function textLayer(pdf,pageNumber) {
  if (!pdf) return '';
  const page = await pdf.getPage(pageNumber);
  const {items} = await page.getTextContent();
  let result = '';
  let previousY;
  for (const item of items) {
    if (!item.str) continue;
    const y = item.transform[5];
    if (previousY !== undefined && Math.abs(y-previousY)>2 && !result.endsWith('\n')) result += '\n';
    result += item.str + (item.hasEOL ? '\n' : ' ');
    previousY = y;
  }
  return result.trim();
}

function automaticCrop(input) {
  const scale = Math.min(1,320/Math.max(input.width,input.height));
  const {surface,context} = canvas(input.width*scale,input.height*scale);
  context.drawImage(input,0,0,surface.width,surface.height);
  const rgba = context.getImageData(0,0,surface.width,surface.height).data;
  const luma = new Uint8Array(rgba.length/4);
  for (let i=0;i<luma.length;i++) luma[i] = Math.round((rgba[i*4]*30+rgba[i*4+1]*59+rgba[i*4+2]*11)/100);
  return findPaperCrop(luma,surface.width,surface.height);
}
function automaticPerspective(input,crop){
  const scale=Math.min(1,320/Math.max(input.width,input.height));
  const {surface,context}=canvas(input.width*scale,input.height*scale);
  context.drawImage(input,0,0,surface.width,surface.height);
  const rgba=context.getImageData(0,0,surface.width,surface.height).data;
  const luma=new Uint8Array(rgba.length/4);
  for(let i=0;i<luma.length;i++)luma[i]=Math.round((rgba[i*4]*30+rgba[i*4+1]*59+rgba[i*4+2]*11)/100);
  return receiptImage.detect(luma,surface.width,surface.height,crop);
}
function processedImage(source,crop,settings){
  let input=croppedImage(source,crop);
  if(settings.quad){
    const pixels=source.getContext('2d').getImageData(0,0,source.width,source.height);
    const result=receiptImage.rectify(pixels.data,source.width,source.height,settings.quad);
    const {surface,context}=canvas(result.width,result.height);
    context.putImageData(new ImageData(result.data,result.width,result.height),0,0);
    input=surface;
  }
  if(settings.mode!=='original'){
    const ctx=input.getContext('2d'),pixels=ctx.getImageData(0,0,input.width,input.height);
    const enhanced=receiptImage.enhance(pixels.data,input.width,input.height,settings.mode);
    ctx.putImageData(new ImageData(enhanced,input.width,input.height),0,0);
  }
  if(settings.rotation){
    const side=settings.rotation===90||settings.rotation===270;
    const {surface,context}=canvas(side?input.height:input.width,side?input.width:input.height);
    context.translate(surface.width/2,surface.height/2);
    context.rotate(settings.rotation*Math.PI/180);context.drawImage(input,-input.width/2,-input.height/2);
    return surface;
  }
  return input;
}

function croppedImage(source,crop) {
  const left = Math.floor(source.width*crop.left/10000);
  const top = Math.floor(source.height*crop.top/10000);
  const width = Math.min(source.width-left,Math.round(source.width*crop.width/10000));
  const height = Math.min(source.height-top,Math.round(source.height*crop.height/10000));
  const {surface,context} = canvas(width,height);
  context.drawImage(source,left,top,width,height,0,0,surface.width,surface.height);
  return surface;
}

export function mountReceipt({el,source,request,onSaved}) {
  const panel = el('receipt');
  const form = el('receipt-form');
  const fields = form.elements;
  const names = ['supplier','reference','date','amount','currency','text'];
  const margins = ['cropLeft','cropTop','cropRight','cropBottom'];
  const preview = el('receipt-preview');
  const status = el('receipt-status');
  const controller = new AbortController();
  let alive = true, initialized = false, busy = false, image, cropped;
  let crop = fullCrop, page = source.page, mode = 'manual', confidence = null, cancelOcr;
  let ocrPages=[];
  let imageSettings={mode:'original',rotation:0,quad:null},cornerSelection=null;
  let processedUpload=null;
  const detailBox=el('receipt-extended-fields'),itemBox=el('receipt-items');
  const detailFields=new Map();
  const labels={documentType:'Document type',customer:'Customer',company:'Company',transactionReference:'Transaction reference',purchaseOrder:'Purchase order',
    paymentDate:'Payment date',dueDate:'Due date',subtotal:'Subtotal',discount:'Discount',tax:'Tax',sst:'SST',shipping:'Shipping',paymentMethod:'Payment method',
    paymentStatus:'Payment status',bank:'Bank',notes:'Notes',name:'Product name',description:'Description',brand:'Brand',model:'Model',sku:'SKU',serial:'Serial no.',
    quantity:'Quantity',unitPrice:'Unit cost',warranty:'Warranty period',warrantyExpiry:'Warranty expiry'};
  function detailInput(key,value=''){
    const label=document.createElement('label'),input=document.createElement('input');
    label.textContent=labels[key]||key;input.maxLength=160;
    if(receiptDetails.dateKeys.includes(key)||key==='warrantyExpiry')input.type='date';
    if(receiptDetails.moneyKeys.includes(key)||key==='unitPrice'||key==='quantity')input.inputMode='decimal';
    input.value=value;label.append(input);return {label,input};
  }
  function addItem(values={}){
    if(!itemBox||itemBox.children.length>=40)return;
    const row=document.createElement('fieldset');row.className='dm-receipt-fields';
    const legend=document.createElement('legend');legend.textContent='Receipt item';row.append(legend);
    for(const key of receiptDetails.itemKeys){const field=detailInput(key,values[key]||'');field.input.dataset.itemKey=key;row.append(field.label);}
    const button=document.createElement('button');button.type='button';button.className='btn gray';button.textContent='Remove item';button.addEventListener('click',()=>row.remove());row.append(button);
    itemBox.append(row);
  }
  if(detailBox){
    detailBox.replaceChildren();
    for(const key of receiptDetails.names){const field=detailInput(key);detailFields.set(key,field.input);detailBox.append(field.label);}
    itemBox.replaceChildren();
    el('receipt-add-item')?.addEventListener('click',()=>addItem(),{signal:controller.signal});
  }
  function detailsValue(){
    if(!detailBox)return undefined;
    const details=Object.fromEntries([...detailFields].map(([key,input])=>[key,input.value.trim()]));
    details.items=[...itemBox.children].map(row=>Object.fromEntries([...row.querySelectorAll('[data-item-key]')].map(input=>[input.dataset.itemKey,input.value.trim()])));
    return receiptDetails.validate(details);
  }
  function setDetails(value={}){
    if(!detailBox)return;
    for(const [key,input] of detailFields)input.value=value[key]||'';
    itemBox.replaceChildren();for(const item of value.items||[])addItem(item);
  }
  const listen = (node,event,callback) => node.addEventListener(event,callback,{signal:controller.signal});
  const speak = value => {if (alive) status.textContent = value;};

  function lock(value) {
    busy = value;
    for (const name of ['receipt-run','receipt-crop','receipt-save']) el(name).disabled = value;
    if(el('receipt-run-all'))el('receipt-run-all').disabled=value;
    fields.page.disabled = value;
    for (const name of margins) fields[name].disabled = value;
    if(fields.imageMode)fields.imageMode.disabled=value;
    for(const id of ['receipt-rotate','receipt-perspective','receipt-corners','receipt-reset-image','receipt-add-item'])if(el(id))el(id).disabled=value;
    el('receipt-export').disabled = value || !cropped;
    if(el('receipt-store-copy'))el('receipt-store-copy').disabled=value||!cropped;
  }

  function formValues() {
    return Object.fromEntries(names.map(name=>[name,fields[name].value.trim()]));
  }

  function showName() {
    const data = formValues();
    data.currency = data.currency.toUpperCase();
    el('receipt-name').textContent = suggestedName(data,source.row.originalName) || 'Enter receipt details to suggest a file name.';
  }

  function setFields(values) {
    for (const name of names) fields[name].value = values[name] || '';
    showName();
  }

  function updateImage() {
    const values = [crop.left,crop.top,10000-crop.left-crop.width,10000-crop.top-crop.height];
    margins.forEach((name,i)=>{ fields[name].value = values[i]/100; });
    if (!image) return;
    cornerSelection=null;
    cropped = processedImage(image,crop,imageSettings);
    cropped.setAttribute('aria-label','Cropped receipt preview');
    preview.replaceChildren(cropped);
    el('receipt-export').disabled = busy;
    if(el('receipt-store-copy'))el('receipt-store-copy').disabled=busy;
  }

  async function preparePage() {
    const target = Number(fields.page.value);
    if (image && page === target) return;
    const rendered = await pageImage(source,target);
    if (!alive) return;
    page = target;
    image = rendered;
    crop = fullCrop;
    imageSettings={mode:'original',rotation:0,quad:null};
    if(fields.imageMode)fields.imageMode.value='original';
    updateImage();
  }

  async function initialize() {
    if (initialized || !alive || !panel.open) return;
    initialized = true;
    lock(true);
    try {
      const data = await request('/'+source.row.id+'/receipt');
      if (!alive) return;
      const saved = data.receipt;
      fields.page.value = saved?.page <= (source.pdf?.numPages || 1) ? saved.page : source.page;
      setFields(saved || {});
      setDetails(saved?.details);
      await preparePage();
      if (!alive) return;
      if (saved && saved.page === page) {
        crop = validCrop(saved.crop) ? saved.crop : fullCrop;
        mode = saved.source;
        confidence = saved.confidence;
        ocrPages=saved.ocrPages||[saved.page];
        if(saved.imageSettings){imageSettings=receiptImage.settings(saved.imageSettings);if(fields.imageMode)fields.imageMode.value=imageSettings.mode;}
        updateImage();
        speak('Saved receipt review loaded.');
      } else {
        crop = automaticCrop(image);
        updateImage();
        speak('Review the crop, then run OCR or enter the receipt details.');
      }
    } catch (error) {
      speak(error.message);
    } finally {
      if (alive) lock(false);
    }
  }

  async function recognize(surface,label='') {
    const blob = await new Promise(resolve=>surface.toBlob(resolve,'image/png'));
    if (!blob) throw Error('The receipt image could not be prepared for OCR.');
    const bytes = await blob.arrayBuffer();
    if (!alive) return null;
    const worker = new Worker(new URL('./azobss-receipt-worker.js?v=1764',import.meta.url));
    return new Promise((resolve,reject) => {
      function finish(result,error) {
        clearTimeout(timer);
        worker.terminate();
        cancelOcr = null;
        if (error) reject(Error(error));
        else resolve(result);
      }
      const timer = setTimeout(() => finish(null,'OCR took too long. Retry or enter the receipt details manually.'),75000);
      cancelOcr = () => finish(null);
      worker.onmessage = ({data}) => {
        if (data.error || data.result) finish(data.result,data.error);
        else if (Number.isFinite(data.progress)) speak(label+'Reading receipt… '+Math.floor(data.progress/5)*5+'%');
      };
      worker.onerror = () => finish(null,'OCR could not start. Check the connection and try again.');
      worker.postMessage(bytes,[bytes]);
    });
  }

  async function process(runOcr) {
    if (busy || !fields.page.reportValidity()) return;
    lock(true);
    try {
      speak('Preparing receipt image…');
      await preparePage();
      if (!alive) return;
      if (!runOcr) {crop = automaticCrop(image);imageSettings.quad=null;}
      updateImage();
      if (!runOcr) {
        speak(crop === fullCrop ? 'No clear paper edge found. The full frame is ready to review.' : 'Crop applied. Adjust the margins if needed.');
        return;
      }
      speak('Starting OCR…');
      const layer = await textLayer(source.pdf,page);
      if (!alive) return;
      let result = layer;
      if (layer.replace(/\s/g,'').length >= 25) {
        mode = 'pdf-text';
        confidence = null;
      } else {
        const recognized = await recognize(cropped);
        if (!alive || !recognized) return;
        result = recognized.text;
        mode = 'ocr';
        confidence = Math.round(recognized.confidence);
      }
      const text = result.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').trim().slice(0,40000);
      if (!text) throw Error('No readable text found. Adjust the crop, try again, or enter details manually.');
      setFields({...extract(text),text});
      setDetails(receiptDetails.extract(text));
      ocrPages=[page];
      speak(mode === 'pdf-text' ? 'Text extracted from the PDF. Review the receipt details.' :
        'OCR complete. Text confidence '+confidence+'%. Review the receipt details.');
    } catch (error) {
      speak(error.message || 'OCR failed. Enter details manually or try again.');
    } finally {
      if (alive) lock(false);
    }
  }

  listen(panel,'toggle',() => void initialize());
  listen(el('receipt-run'),'click',() => void process(true));
  if(el('receipt-run-all'))listen(el('receipt-run-all'),'click',async()=>{
    if(busy||!source.pdf)return;
    if(source.pdf.numPages>20){speak('Choose individual pages for PDFs over 20 pages.');return;}
    lock(true);
    try{
      const collected=[],scores=[],pages=[];
      for(let index=1;index<=source.pdf.numPages;index++){
        const prefix='Page '+index+' of '+source.pdf.numPages+' · ';
        speak(prefix+'Reading text…');
        let text=await textLayer(source.pdf,index);
        if(!alive)return;
        if(text.replace(/\s/g,'').length<25){
          const surface=await pageImage(source,index);
          const result=await recognize(croppedImage(surface,automaticCrop(surface)),prefix);
          if(!alive||!result)return;
          text=result.text;scores.push(Math.round(result.confidence));
        }
        collected.push(String(text||'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').trim());pages.push(index);
      }
      const combined=collected.join('\n\n').trim();
      if(!combined)throw Error('No readable text found.');
      const result=combined.slice(0,40000);
      setFields({...extract(result),text:result});setDetails(receiptDetails.extract(result));
      mode=scores.length?'ocr':'pdf-text';confidence=scores.length?Math.min(...scores):null;ocrPages=pages;
      speak('Read '+pages.length+' pages. Review extracted details.'+(combined.length>result.length?' Text exceeds the review limit; split the document to retain additional text.':''));
    }catch(error){speak(error.message||'Multi-page OCR failed. Retry or select individual pages.');}
    finally{if(alive)lock(false);}
  });
  listen(el('receipt-crop'),'click',() => void process(false));
  if(fields.imageMode){
    listen(fields.imageMode,'change',()=>{imageSettings.mode=fields.imageMode.value;updateImage();});
    listen(el('receipt-rotate'),'click',()=>{imageSettings.rotation=(imageSettings.rotation+90)%360;updateImage();});
    listen(el('receipt-perspective'),'click',()=>{
      if(!image)return;
      const quad=automaticPerspective(image,automaticCrop(image));
      if(quad){imageSettings.quad=quad;updateImage();speak('Perspective corrected. Review the document edges.');}
      else speak('Paper corners could not be verified. Select the four corners manually.');
    });
    listen(el('receipt-corners'),'click',()=>{
      if(!image)return;
      const {surface,context}=canvas(image.width,image.height);context.drawImage(image,0,0);
      cornerSelection=[];preview.replaceChildren(surface);speak('Select the top-left, top-right, bottom-right, then bottom-left corners.');
      surface.addEventListener('click',event=>{
        if(!cornerSelection)return;
        const bounds=surface.getBoundingClientRect();
        const point=[Math.round(10000*(event.clientX-bounds.left)/bounds.width),Math.round(10000*(event.clientY-bounds.top)/bounds.height)];
        cornerSelection.push(point);context.fillStyle='#00dce3';context.beginPath();context.arc(point[0]*surface.width/10000,point[1]*surface.height/10000,Math.max(5,surface.width/100),0,Math.PI*2);context.fill();
        if(cornerSelection.length===4){
          if(receiptImage.validQuad(cornerSelection)){imageSettings.quad=cornerSelection;updateImage();speak('Manual perspective correction applied.');}
          else{updateImage();speak('Those corners are invalid. Try selecting them clockwise.');}
        }
      },{signal:controller.signal});
    });
    listen(el('receipt-reset-image'),'click',()=>{crop=fullCrop;imageSettings={mode:'original',rotation:0,quad:null};fields.imageMode.value='original';updateImage();});
  }
  for (const name of names) listen(fields[name],'input',showName);
  listen(fields.page,'change',async () => {
    if (busy || !fields.page.reportValidity()) return;
    lock(true);
    try {
      await preparePage();
      if (!alive) return;
      setFields({});
      setDetails({});
      mode = 'manual';
      confidence = null;
      ocrPages=[];
      speak('Page selected. Run OCR to read it, or enter the details manually.');
    } catch (error) { speak(error.message); }
    finally { if (alive) lock(false); }
  });
  for (const name of margins) listen(fields[name],'change',() => {
    const [left,top,right,bottom] = margins.map(key=>Math.round(100*Number(fields[key].value)));
    const proposed = {left,top,width:10000-left-right,height:10000-top-bottom};
    if (validCrop(proposed)) {
      crop = proposed;
      imageSettings.quad=null;
      speak('Manual crop applied.');
    } else speak('The margins leave too little of the receipt. Previous crop restored.');
    updateImage();
  });
  listen(el('receipt-export'),'click',() => {
    if (!cropped) return;
    cropped.toBlob(blob => {
      if (!blob || !alive) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = (suggestedName(formValues(),source.row.originalName) || source.row.originalName)
        .replace(/\.[^.]+$/,'') + '-cropped.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
    },'image/png');
  });
  if(el('receipt-store-copy'))listen(el('receipt-store-copy'),'click',async()=>{
    if(!cropped||busy||cornerSelection)return;
    lock(true);
    try{
      const signature=JSON.stringify([page,crop,imageSettings]);
      if(processedUpload?.signature!==signature)processedUpload={signature,id:crypto.randomUUID()};
      const blob=await new Promise(resolve=>cropped.toBlob(resolve,'image/png'));
      if(!blob)throw Error('The processed image could not be prepared.');
      await request('/'+source.row.id+'/processed',{method:'POST',headers:{'Content-Type':'image/png',
        'X-AZOBSS-Document-Metadata':encodeURIComponent(JSON.stringify({id:processedUpload.id}))},body:blob});
      speak('Processed copy saved and linked. The original file has been retained.');
      onSaved(source.row);
    }catch(error){speak(error.message||'Could not save processed copy. Retry.');}
    finally{if(alive)lock(false);}
  });
  listen(form,'submit',async event => {
    event.preventDefault();
    if (busy) return;
    lock(true);
    try {
      await preparePage();
      if (!alive) return;
      const data = {...formValues(),page,crop,source:mode,confidence,rename:fields.rename.checked,
        autoCategory:fields.autoCategory.checked,...(detailBox?{details:detailsValue()}:{}),imageSettings,
        ...(ocrPages.length&&{ocrPages})};
      const saved = await request('/'+source.row.id+'/receipt',{
        method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
      });
      if (!alive) return;
      onSaved(saved.document);
      speak(saved.categoryApplied ? 'Receipt review saved and filed in the suggested category.' : 'Receipt review saved.');
    } catch (error) { speak(error.message); }
    finally { if (alive) lock(false); }
  });

  fields.page.max = source.pdf?.numPages || 1;
  fields.page.value = source.page;
  el('receipt-page-label').hidden = !source.pdf || source.pdf.numPages <= 1;
  if(el('receipt-run-all'))el('receipt-run-all').hidden=!source.pdf||source.pdf.numPages<=1;
  fields.rename.checked = true;
  fields.autoCategory.checked = true;
  setFields({});
  setDetails({});
  void initialize();
  return () => {
    alive = false;
    controller.abort();
    cancelOcr?.();
    preview.replaceChildren();
  };
}

