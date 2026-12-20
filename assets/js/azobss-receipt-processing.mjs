import './azobss-receipt-fields.js?v=1775';

const {fullCrop,extract,suggestedName,validCrop,findPaperCrop} = globalThis.azReceiptFields;
const maxImageSize = 2200;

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
  const listen = (node,event,callback) => node.addEventListener(event,callback,{signal:controller.signal});
  const speak = value => {if (alive) status.textContent = value;};

  function lock(value) {
    busy = value;
    for (const name of ['receipt-run','receipt-crop','receipt-save']) el(name).disabled = value;
    fields.page.disabled = value;
    for (const name of margins) fields[name].disabled = value;
    el('receipt-export').disabled = value || !cropped;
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
    cropped = croppedImage(image,crop);
    cropped.setAttribute('aria-label','Cropped receipt preview');
    preview.replaceChildren(cropped);
    el('receipt-export').disabled = busy;
  }

  async function preparePage() {
    const target = Number(fields.page.value);
    if (image && page === target) return;
    const rendered = await pageImage(source,target);
    if (!alive) return;
    page = target;
    image = rendered;
    crop = fullCrop;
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
      await preparePage();
      if (!alive) return;
      if (saved && saved.page === page) {
        crop = validCrop(saved.crop) ? saved.crop : fullCrop;
        mode = saved.source;
        confidence = saved.confidence;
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

  async function recognize(surface) {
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
        else if (Number.isFinite(data.progress)) speak('Reading receiptâ€¦ '+Math.floor(data.progress/5)*5+'%');
      };
      worker.onerror = () => finish(null,'OCR could not start. Check the connection and try again.');
      worker.postMessage(bytes,[bytes]);
    });
  }

  async function process(runOcr) {
    if (busy || !fields.page.reportValidity()) return;
    lock(true);
    try {
      speak('Preparing receipt imageâ€¦');
      await preparePage();
      if (!alive) return;
      if (!runOcr) crop = automaticCrop(image);
      updateImage();
      if (!runOcr) {
        speak(crop === fullCrop ? 'No clear paper edge found. The full frame is ready to review.' : 'Crop applied. Adjust the margins if needed.');
        return;
      }
      speak('Starting OCRâ€¦');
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
      const text = result.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').trim().slice(0,12000);
      if (!text) throw Error('No readable text found. Adjust the crop, try again, or enter details manually.');
      setFields({...extract(text),text});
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
  listen(el('receipt-crop'),'click',() => void process(false));
  for (const name of names) listen(fields[name],'input',showName);
  listen(fields.page,'change',async () => {
    if (busy || !fields.page.reportValidity()) return;
    lock(true);
    try {
      await preparePage();
      if (!alive) return;
      setFields({});
      mode = 'manual';
      confidence = null;
      speak('Page selected. Run OCR to read it, or enter the details manually.');
    } catch (error) { speak(error.message); }
    finally { if (alive) lock(false); }
  });
  for (const name of margins) listen(fields[name],'change',() => {
    const [left,top,right,bottom] = margins.map(key=>Math.round(100*Number(fields[key].value)));
    const proposed = {left,top,width:10000-left-right,height:10000-top-bottom};
    if (validCrop(proposed)) {
      crop = proposed;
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
  listen(form,'submit',async event => {
    event.preventDefault();
    if (busy) return;
    lock(true);
    try {
      await preparePage();
      if (!alive) return;
      const data = {...formValues(),page,crop,source:mode,confidence,rename:fields.rename.checked,
        autoCategory:fields.autoCategory.checked};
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
  fields.rename.checked = true;
  fields.autoCategory.checked = true;
  setFields({});
  void initialize();
  return () => {
    alive = false;
    controller.abort();
    cancelOcr?.();
    preview.replaceChildren();
  };
}

