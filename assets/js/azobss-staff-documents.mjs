let currentMount;
export async function mountStaffDocuments(user, isCurrent=()=>true) {
  const panel=document.getElementById('staff-documents');if(!panel)return ()=>{};
  currentMount?.();
  const get=id=>document.getElementById('staff-doc-'+id),search=get('search'),upload=get('upload'),list=get('list'),more=get('more');
  const endpoint='https://azobss-backend.onrender.com/api/admin/document-manager/delegated';
  let active=true,rights=[],cursor='',maxBytes=0,version=0;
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
  function rowCard(row){const node=document.createElement('div');node.className='card';const title=document.createElement('strong');title.textContent=row.title;node.append(title);
    const subtitle=document.createElement('p');subtitle.textContent=row.originalName+' · '+Math.ceil(row.size/1024)+' KB';node.append(subtitle);
    node.append(button('Download',async()=>{const response=await request('/'+row.id+'/original');const blob=await response.blob();if(!active)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=row.originalName;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}));
    if(rights.includes('edit'))node.append(button('Rename',async()=>{const value=window.prompt('Document title',row.title);if(!value?.trim())return;await json('/'+row.id,{title:value},'PATCH');await load();}));return node;}
  async function load(append=false){const current=++version;if(!append){list.replaceChildren();cursor='';}more.hidden=true;const result=await json('/search',{folder:search.elements.folder.value,q:search.elements.q.value.trim(),cursor});if(!active||current!==version)return;list.append(...result.rows.map(rowCard));cursor=result.nextCursor;more.hidden=!cursor;say(list.children.length?'':'No matching documents.');}
  function stop(){active=false;++version;if(currentMount!==stop)return;currentMount=null;panel.hidden=true;panel.open=false;list.replaceChildren();search.reset();search.elements.folder.replaceChildren();upload.reset();upload.hidden=true;more.hidden=true;get('status').textContent='';search.onsubmit=null;upload.onsubmit=null;more.onclick=null;panel.ontoggle=null;}
  currentMount=stop;
  try {const status=await request('/status').then(r=>r.json());if(!active)return stop;rights=status.rights;maxBytes=status.maxBytes;search.elements.folder.replaceChildren(...status.folders.map(folder=>new Option(folder.name,folder.id)));panel.hidden=false;upload.hidden=!rights.includes('upload');
    search.onsubmit=event=>{event.preventDefault();load().catch(error=>say(error.message));};
    more.onclick=()=>load(true).catch(error=>say(error.message));panel.ontoggle=()=>{if(panel.open)load().catch(error=>say(error.message));};
    upload.onsubmit=async event=>{event.preventDefault();const control=event.submitter;control.disabled=true;try{const files=[...upload.elements.files.files];if(files.length>20||files.some(file=>file.size>maxBytes))throw Error('Choose up to 20 files within the upload limit.');for(const file of files){if(!active)return;const id=crypto.randomUUID();await request('/'+id,{method:'PUT',headers:{'Content-Type':file.type||'application/octet-stream','X-AZOBSS-Document-Metadata':encodeURIComponent(JSON.stringify({name:file.name,folder:search.elements.folder.value}))},body:file});}upload.reset();await load();say('Documents uploaded.');}catch(error){say(error.message);}finally{control.disabled=false;}};
  }catch {stop();}return stop;
}
