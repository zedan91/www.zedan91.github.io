(() => {
  'use strict';
  const panel=document.getElementById('dm-backup-panel');
  if (!panel) return;
  const $=selector=>panel.querySelector(selector);
  const runs=$('[data-backup-runs]');
  const message=$('[data-backup-message]');
  const state=$('[data-backup-status]');
  const storage=$('[data-backup-storage]');
  const exportForm=$('[data-backup-export]');
  const report=$('[data-backup-report]');
  const continueButton=$('[data-backup-continue]');
  const base='https://azobss-backend.onrender.com/api/admin/document-manager';
  const date=new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'});
  const number=new Intl.NumberFormat('en-MY');
  let session=0,active=null,busy=false;
  const currentMonth=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kuala_Lumpur'}).format(new Date()).slice(0,7);
  report.elements.period.value=currentMonth();

  const node=(tag,text)=>{
    const element=document.createElement(tag);
    if (text!==undefined) element.textContent=text;
    return element;
  };
  const formData=form=>Object.fromEntries(new FormData(form));
  const options=input=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  const call=(path,input)=>window.azAdminFetchJson(base+'/backup/'+path,input?options(input):{});
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  function say(text,error=false) {
    message.textContent=text;
    message.dataset.error=String(error);
  }

  async function work(control,action) {
    if (busy) return;
    const generation=session;
    busy=true;
    control.disabled=true;
    say('');
    try { await action(generation); }
    catch (error) { if (generation===session) say(error.message,true); }
    finally {
      if (generation===session) busy=false;
      control.disabled=false;
    }
  }

  function button(label,action) {
    const result=node('button',label);
    result.type='button';
    result.className='btn gray';
    result.addEventListener('click',()=>work(result,action));
    return result;
  }

  async function download(path,input,filename,generation) {
    // File System Access is preferred for large archives. Other browsers use
    // their standard authenticated Blob download path.
    let file;
    if (typeof window.showSaveFilePicker==='function' && filename.endsWith('.zip')) {
      try { file=await window.showSaveFilePicker({suggestedName:filename}); }
      catch (error) { if (error.name==='AbortError') return; }
    }
    const token=await window.azAdminAuthHeaders?.();
    if (!token?.Authorization) throw Error('Administrator sign-in required.');
    say('Preparing download…');
    const response=await fetch(base+'/backup/'+path,{...options(input),headers:{...options(input).headers,...token},
      credentials:'omit',cache:'no-store'});
    if (!response.ok) throw Error((await response.json().catch(()=>({}))).error || 'Download failed.');
    if (generation!==session) { await response.body.cancel(); return; }
    if (file) {
      const writer=await file.createWritable();
      let bytes=0;
      try {
        for await (const chunk of response.body) {
          if (generation!==session) throw Error('Administrator session changed.');
          await writer.write(chunk);
          bytes+=chunk.length;
          say(number.format(Math.round(bytes/1024))+' KB downloaded…');
        }
        await writer.close();
      } catch (error) { await writer.abort(); throw error; }
    } else {
      const blob=await response.blob();
      if (generation!==session) return;
      const url=URL.createObjectURL(blob);
      const link=node('a');
      link.href=url;
      link.download=filename;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    if (generation===session) say('Download complete.');
  }

  async function verify(ref,generation,restore) {
    const {manifest}=await call('manifest',ref);
    const counts={verified:0,restored:0,existing:0,conflicts:0};
    for (const action of restore?['verify','restore']:['verify']) {
      for (let index=0;index<manifest.parts.length;index++) {
        if (generation!==session) return;
        say((action==='verify'?'Verifying':'Restoring')+' part '+(index+1)+' of '+manifest.parts.length+'…');
        const result=await call(action,{...ref,index});
        if (action==='verify') counts.verified+=result.verified;
        else for (const key of ['restored','existing','conflicts']) counts[key]+=result[key];
      }
    }
    if (generation===session) say(restore ?
      'Restore complete. '+counts.restored+' restored, '+counts.existing+' already present, '+counts.conflicts+' conflicts preserved.' :
      'Verification passed for '+counts.verified+' records.');
  }

  function backupCard(label,detail,ref) {
    const card=node('article');
    card.append(node('h4',label),node('p',detail));
    if (ref) {
      const actions=node('div');
      actions.className='dm-actions';
      actions.append(button('Verify',generation=>verify(ref,generation,false)),
        button('Download backup ZIP',generation=>download('download',ref,'AZOBSS-business-backup.zip',generation)),
        button('Restore missing records',generation=>{
          if (!window.confirm('Restore missing documents and records from this backup? Existing records are preserved.')) return;
          return verify(ref,generation,true);
        }));
      card.append(actions);
    }
    return card;
  }

  async function refresh(generation) {
    const [result,folders]=await Promise.all([call('status'),window.azAdminFetchJson(base+'/folders')]);
    if (generation!==session) return;
    state.textContent=result.configured?
      'Google Drive configured · Last successful backup '+(result.lastSuccessful?date.format(result.lastSuccessful):'—'):
      'Google Drive Not Configured. Contact the administrator to set up backup access.';
    storage.textContent=number.format(result.storage.count || 0)+' documents · '+number.format((result.storage.bytes || 0)/1048576)+' MB';
    const select=exportForm.elements.folder;
    const selected=select.value;
    select.replaceChildren(new Option('All folders',''));
    for (const folder of folders.folders) select.add(new Option(folder.name,folder.id));
    select.value=selected;
    active=result.runs.find(row=>row.id===result.activeId && row.status==='running') || null;
    continueButton.hidden=!active;
    for (const control of panel.querySelectorAll('[data-backup-start],[data-backup-discover]')) control.disabled=!result.configured;
    runs.replaceChildren(...result.runs.map(row=>backupCard(
      row.mode+' · '+row.status+' · '+date.format(row.createdAt),
      row.error ? row.error+(row.failedRecord?' · Record '+row.failedRecord.id:'') :
        row.processed+' records · '+row.uploaded+' uploaded · '+row.reused+' reused · '+number.format(Math.round(row.bytes/1048576*100)/100)+' MB',
      row.manifest?{manifestId:row.manifest.id,sha256:row.manifest.sha256}:null
    )));
  }

  async function progress(run,generation) {
    while (run.status==='running' && generation===session) {
      say('Backup running · '+run.processed+' records · '+run.sourceIndex+' collections completed.');
      active=run;
      while (run.retryAt>Date.now() && generation===session) {
        const remaining=run.retryAt-Date.now();
        say('Google Drive is temporarily unavailable. Resuming in '+Math.ceil(remaining/1000)+' seconds · '+run.processed+' records saved.');
        await sleep(Math.min(remaining,1000));
      }
      if (run.leaseUntil>Date.now()) await sleep(1500);
      if (generation!==session) return;
      run= (await call('step',{id:run.id})).run;
    }
    if (generation!==session) return;
    await refresh(generation);
    say(run.status==='complete'?'Backup verified and completed.':run.error || 'Backup did not complete.',run.status!=='complete');
  }

  panel.addEventListener('toggle',()=>{
    if (panel.open && !busy) work($('[data-backup-refresh]'),refresh);
  });
  $('[data-backup-refresh]').addEventListener('click',event=>work(event.currentTarget,refresh));
  for (const control of panel.querySelectorAll('[data-backup-start]')) {
    control.addEventListener('click',()=>work(control,async generation=>{
      const {run}=await call('start',{mode:control.dataset.backupStart,requestId:crypto.randomUUID()});
      await progress(run,generation);
    }));
  }
  continueButton.addEventListener('click',()=>work(continueButton,generation=>active && progress(active,generation)));
  $('[data-backup-discover]').addEventListener('click',event=>work(event.currentTarget,async generation=>{
    const {manifests}=await call('discover');
    if (generation!==session) return;
    runs.replaceChildren(...manifests.map(row=>backupCard('Drive backup · '+date.format(row.snapshotAt),
      row.processed+' records · '+row.partCount+' parts',{manifestId:row.id,sha256:row.sha256})));
    if (!manifests.length) say('No compatible Drive backup found.');
  }));
  exportForm.addEventListener('submit',event=>{
    event.preventDefault();
    work(event.submitter,generation=>{
      const data=formData(exportForm);
      data.selected=data.selected.split(/[\s,]+/).filter(Boolean);
      return download('export',data,'AZOBSS-business-documents.zip',generation);
    });
  });
  report.addEventListener('submit',event=>{
    event.preventDefault();
    work(event.submitter,generation=>{
      const input=formData(report);
      return download('report',input,'AZOBSS-business-report-'+input.period+'.'+input.format,generation);
    });
  });
  window.azDocumentBackup={reset(){
    ++session;
    active=null;
    busy=false;
    panel.open=false;
    runs.replaceChildren();
    state.textContent='Check backup status.';
    message.textContent='';
    storage.textContent='';
    exportForm.reset();
    exportForm.elements.folder.replaceChildren(new Option('All folders',''));
    report.reset();
    report.elements.period.value=currentMonth();
  }};
})();
