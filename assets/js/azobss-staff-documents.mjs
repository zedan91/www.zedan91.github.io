let currentMount;
export async function mountStaffDocuments(user, isCurrent=()=>true) {
  const panel=document.getElementById('staff-documents');if(!panel)return ()=>{};
  currentMount?.();
  const get=id=>document.getElementById('staff-doc-'+id),search=get('search'),upload=get('upload'),list=get('list'),more=get('more');
  const endpoint='https://azobss-backend.onrender.com/api/admin/document-manager/delegated';
  let active=true,rights=[],cursor='',maxBytes=0,version=0;
  const previewUrls=new Set();
  function clearPreviews(){for(const url of previewUrls)URL.revokeObjectURL(url);previewUrls.clear();}
  const say=value=>{if(active)get('status').textContent=value;};
  const button=(title,handler)=>{const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=title;b.onclick=async()=>{b.disabled=true;try{await handler();}catch(error){say(error.message);}finally{b.disabled=false;}};return b;};
  const request=async(route,options={})=>{
    const token=await user.getIdToken();if(!active||!isCurrent())throw Error('Session changed.');
    const res=await fetch(endpoint+route,{...options,headers:{Authorization:'Bearer '+token,...options.headers},cache:'no-store',credentials:'omit'});
    if(!active||!isCurrent())throw Error('Session changed.');
    if(!res.ok){const error=await res.json().catch(()=>({}));if(res.status===401||res.status===403){list.replaceChildren();upload.hidden=true;}throw Error(error.error||'Document request failed.');}
    return res;
  };
  const json=(route,data,method='POST')=>request(route,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}).then(r=>r.json());
  async function download(response,name){
    const blob=await response.blob();if(!active)return;
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function reviewForm(node,row,saved){
    const form=document.createElement('form');form.className='card';const inputs={};
    const fields=[['supplier','Supplier','text'],['reference','Invoice / receipt No.','text'],['date','Date','date'],['amount','Total RM','text'],['currency','Currency','text'],['text','Extracted / reviewed text','textarea']];
    for(const [key,label,type] of fields){
      const wrapper=document.createElement('label');wrapper.textContent=label;
      const input=document.createElement(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;
      input.value=saved?.[key]||'';inputs[key]=input;wrapper.append(input);form.append(wrapper);
    }
    const submit=document.createElement('button');submit.className='btn';submit.textContent='Save reviewed receipt';form.append(submit);
    form.onsubmit=async event=>{
      event.preventDefault();submit.disabled=true;
      try{const value=Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value.trim()]));
        await json('/'+row.id+'/receipt',{...value,page:saved?.page||1,crop:saved?.crop||{left:0,top:0,width:10000,height:10000},
          source:'manual',confidence:null,rename:false,autoCategory:false},'PATCH');
        form.remove();say('Receipt review saved.');}
      catch(error){say(error.message);}finally{submit.disabled=false;}
    };
    node.querySelector('form')?.remove();node.append(form);
  }
  function rowCard(row){const node=document.createElement('div');node.className='card';const title=document.createElement('strong');title.textContent=row.title;node.append(title);
    const subtitle=document.createElement('p');subtitle.textContent=row.originalName+' · '+Math.ceil(row.size/1024)+' KB';node.append(subtitle);
    if(row.contentType.startsWith('image/')||row.contentType==='application/pdf')node.append(button('Preview',async()=>{
      const previous=node.querySelector('[data-staff-preview]');if(previous){if(previous.dataset.url){URL.revokeObjectURL(previous.dataset.url);previewUrls.delete(previous.dataset.url);}previous.remove();return;}
      const response=await request('/'+row.id+'/preview'),blob=await response.blob();if(!active)return;
      const url=URL.createObjectURL(blob);previewUrls.add(url);
      const preview=document.createElement(row.contentType==='application/pdf'?'iframe':'img');preview.dataset.staffPreview='1';preview.dataset.url=url;
      if(preview.tagName==='IFRAME'){preview.title=row.title;preview.setAttribute('sandbox','');preview.style.height='420px';}
      else preview.alt=row.title;
      preview.src=url;preview.style.maxWidth='100%';preview.style.width='100%';node.append(preview);
    }));
    if(rights.includes('download'))node.append(button('Download',async()=>download(await request('/'+row.id+'/original'),row.originalName)));
    if(rights.includes('export'))node.append(button('Export ZIP',async()=>download(await request('/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:[row.id]})}),'AZOBSS-assigned-document.zip')));
    if(rights.includes('review')&&(row.contentType.startsWith('image/')||row.contentType==='application/pdf'))node.append(button('Review receipt',async()=>{
      const result=await request('/'+row.id+'/receipt').then(r=>r.json());reviewForm(node,row,result.receipt);
    }));
    if(rights.includes('trash'))node.append(button('Move to Recycle Bin',async()=>{const reason=window.prompt('Reason for recycling '+row.title);if(!reason?.trim())return;await json('/'+row.id+'/trash',{reason});await load();}));
    if(rights.includes('edit'))node.append(button('Rename',async()=>{const value=window.prompt('Document title',row.title);if(!value?.trim())return;await json('/'+row.id,{title:value},'PATCH');await load();}));return node;}
  async function load(append=false){const current=++version;if(!append){clearPreviews();list.replaceChildren();cursor='';}more.hidden=true;const result=await json('/search',{folder:search.elements.folder.value,q:search.elements.q.value.trim(),cursor});if(!active||current!==version)return;list.append(...result.rows.map(rowCard));cursor=result.nextCursor;more.hidden=!cursor;say(list.children.length?'':'No matching documents.');}
  function stop(){active=false;++version;clearPreviews();if(currentMount!==stop)return;currentMount=null;panel.hidden=true;panel.open=false;list.replaceChildren();search.reset();search.elements.folder.replaceChildren();upload.reset();upload.hidden=true;more.hidden=true;get('status').textContent='';search.onsubmit=null;upload.onsubmit=null;more.onclick=null;panel.ontoggle=null;}
  currentMount=stop;
  try {const status=await request('/status').then(r=>r.json());if(!active)return stop;rights=status.rights;maxBytes=status.maxBytes;search.elements.folder.replaceChildren(...status.folders.map(folder=>new Option(folder.name,folder.id)));panel.hidden=false;upload.hidden=!rights.includes('upload');
    search.onsubmit=event=>{event.preventDefault();load().catch(error=>say(error.message));};
    more.onclick=()=>load(true).catch(error=>say(error.message));panel.ontoggle=()=>{if(panel.open)load().catch(error=>say(error.message));};
    upload.onsubmit=async event=>{event.preventDefault();const control=event.submitter;control.disabled=true;try{const files=[...upload.elements.files.files];if(files.length>20||files.some(file=>file.size>maxBytes))throw Error('Choose up to 20 files within the upload limit.');for(const file of files){if(!active)return;const id=crypto.randomUUID();await request('/'+id,{method:'PUT',headers:{'Content-Type':file.type||'application/octet-stream','X-AZOBSS-Document-Metadata':encodeURIComponent(JSON.stringify({name:file.name,folder:search.elements.folder.value}))},body:file});}upload.reset();await load();say('Documents uploaded.');}catch(error){say(error.message);}finally{control.disabled=false;}};
  }catch {stop();}return stop;
}
