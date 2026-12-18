(() => {
  'use strict';

  const el = id => document.getElementById('dm-' + id);
  const section = document.getElementById('documentmanager');
  if (!section) return;
  const base = 'https://azobss-backend.onrender.com/api/admin/document-manager';
  const allowed = /\.(pdf|jpe?g|png|webp|csv|txt)$/i;
  const readable = new Intl.DateTimeFormat('en-MY', {dateStyle:'medium', timeZone:'Asia/Kuala_Lumpur'});
  const ids = ['scan', 'upload', 'folder'];
  const queue = [];
  let folders = [], cursor = '', searchVersion = 0, sessionVersion = 0, loadVersion = 0;
  let maxBytes = 0, cameraVersion = 0, working = false, pendingUpload, stream, preview, pdfLibrary, receiptTools, closeReceipt;
  let insightsTools, closeInsights;
  let submitQuery = {};
  const number = new Intl.NumberFormat('en-MY');
  const bytes = value => value < 1024 ? value + ' B' :
    value < 1024 * 1024 ? (value / 1024).toFixed(1) + ' KB' : (value / (1024 * 1024)).toFixed(1) + ' MB';
  const say = (name, value) => { el(name).textContent = value; };

  async function token(force = false) {
    const headers = await window.azAdminAuthHeaders?.(force);
    if (!headers?.Authorization) throw Error('Administrator sign-in required.');
    return headers.Authorization;
  }

  async function request(path, options = {}, binary = false) {
    const call = async (force) => fetch(base + path, {
      ...options, cache:'no-store', credentials:'omit',
      headers:{...options.headers, Authorization:await token(force)},
      signal:AbortSignal.timeout(45_000)
    });
    let result;
    try {
      result = await call(false);
      if (result.status === 401 || result.status === 403) result = await call(true);
    } catch (error) {
      if (error.name === 'TimeoutError') throw Error('The server is taking longer than expected. Please retry.');
      if (error instanceof TypeError) throw Error('Could not reach the Document Manager. Please retry.');
      throw error;
    }
    if (result.ok && binary) {
      const blob = await result.blob();
      if (!blob.size) throw Error('The original file could not be loaded. Please retry.');
      return blob;
    }
    const data = await result.json().catch(() => ({}));
    if (!result.ok || !data.ok) {
      const hint = result.status === 404 ? 'The document or endpoint is unavailable.' : 'The request could not be completed.';
      throw Error(data.error || hint);
    }
    return data;
  }

  function post(path, data, method = 'POST') {
    return request(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  }

  function folderTrail(id) {
    const map = new Map(folders.map(row => [row.id,row]));
    const crumbs = [];
    for (let step = map.get(id); step && crumbs.length <= 7; step = map.get(step.parentId)) crumbs.unshift(step.name);
    return crumbs.join(' / ');
  }

  function renderFolders() {
    for (const id of ['filter', 'destination', 'parent', 'edit-folder']) {
      const select = el(id);
      const old = select.value;
      const ordered = folders.map(row => new Option(folderTrail(row.id),row.id));
      if (id === 'filter') ordered.unshift(new Option('All folders',''));
      if (id === 'parent') ordered.unshift(new Option('Top-level category',''));
      select.replaceChildren(...ordered);
      select.value = ordered.some(option => option.value === old) ? old : id === 'filter' ? '' : 'other';
    }
  }

  async function updateSummary(session) {
    try {
      const tally = await request('/summary');
      if (session !== sessionVersion) return;
      say('total',number.format(tally.total));
      say('month',number.format(tally.thisMonth));
      say('bytes',bytes(tally.bytes));
    } catch {
      if (session !== sessionVersion) return;
      for (const id of ['total','month','bytes']) say(id,'—');
    }
  }

  async function load() {
    const session = sessionVersion;
    const version = ++loadVersion;
    el('retry').hidden = true;
    say('notice','Checking the Document Manager…');
    try {
      const [status, tree] = await Promise.all([request('/status'),request('/folders')]);
      if (session !== sessionVersion || version !== loadVersion) return;
      maxBytes = status.maxBytes;
      folders = tree.folders;
      renderFolders();
      for (const id of ids) el(id).disabled = false;
      el('workspace').hidden = false;
      say('notice','');
      say('file-limits','PDF, JPG, PNG, WEBP, TXT and CSV. Up to ' + bytes(maxBytes) + ' per file.');
      await Promise.all([search(),updateSummary(session)]);
    } catch (error) {
      if (session !== sessionVersion || version !== loadVersion) return;
      el('workspace').hidden = true;
      for (const id of ids) el(id).disabled = true;
      say('notice',error.message);
      el('retry').hidden = false;
    }
  }

  function item(row) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dm-document';
    for (const [tag,value] of [
      ['strong',row.title],
      ['span',folderTrail(row.folderId)],
      ['small',readable.format(row.createdAtMs) + ' · ' + bytes(row.size)]
    ]) {
      const node = document.createElement(tag);
      node.textContent = value;
      button.append(node);
    }
    button.addEventListener('click',() => void view(row));
    li.append(button);
    return li;
  }

  async function search(append = false) {
    const version = ++searchVersion;
    const session = sessionVersion;
    const form = el('search');
    if (!append) {
      submitQuery = {q:form.elements.q.value.trim(), folder:el('filter').value};
      cursor = '';
      el('list').replaceChildren();
    }
    el('more').hidden = true;
    say('list-status','Loading documents…');
    try {
      const {rows,nextCursor} = await post('/search',{...submitQuery,cursor});
      if (version !== searchVersion || session !== sessionVersion) return;
      el('list').append(...rows.map(item));
      cursor = nextCursor;
      el('more').hidden = !cursor;
      say('list-status',el('list').children.length ? '' : 'No matching documents.');
    } catch (error) {
      if (version !== searchVersion || session !== sessionVersion) return;
      el('more').hidden = !append;
      say('list-status',error.message);
    }
  }

  function renderQueue() {
    el('queue').replaceChildren();
    for (const item of queue) {
      const li = document.createElement('li');
      const text = document.createElement('span');
      text.textContent = item.file.name + ' · ' + bytes(item.file.size);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn gray';
      remove.textContent = 'Remove';
      remove.disabled = working;
      remove.addEventListener('click',() => {
        queue.splice(queue.indexOf(item),1);
        renderQueue();
      });
      li.append(text,remove);
      if (item.duplicateDocuments?.length) {
        const choices = document.createElement('div');
        choices.className = 'dm-duplicate-actions';
        for (const row of item.duplicateDocuments) {
          const open = document.createElement('button');
          open.type = 'button';
          open.className = 'btn gray';
          open.textContent = 'Open existing: '+row.title;
          open.disabled = working;
          open.addEventListener('click',() => void view(row));
          choices.append(open);
        }
        const keep = document.createElement('button');
        keep.type = 'button';
        keep.className = 'btn gray';
        keep.textContent = 'Keep both and upload';
        keep.disabled = working;
        keep.addEventListener('click',() => {
          item.metadata.keepBoth = true;
          item.duplicateDocuments = null;
          void save();
        });
        choices.append(keep);
        li.append(choices);
      }
      el('queue').append(li);
    }
    el('save').disabled = !queue.length || working;
    el('destination').disabled = working || queue.some(item => item.metadata);
    el('cancel').hidden = !working;
  }

  function addFiles(files) {
    if (working) return;
    const skipped = [];
    for (const file of files) {
      if (queue.length >= 20) { skipped.push('Queue limit is 20 documents.'); break; }
      if (!allowed.test(file.name) || !file.size || file.size > maxBytes) {
        skipped.push(file.name);
        continue;
      }
      queue.push({file,id:crypto.randomUUID()});
    }
    say('upload-status',skipped.length ? 'Could not add: ' + skipped.join(', ') : '');
    renderQueue();
  }

  function stopCamera() {
    ++cameraVersion;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    el('video').srcObject = null;
    el('video').hidden = true;
    el('capture').hidden = true;
  }

  async function intake(camera) {
    el('camera').hidden = !camera;
    say('intake-title',camera ? 'Scan Document' : 'Upload Documents');
    if (!queue.some(item => item.metadata)) el('destination').value = el('filter').value || 'other';
    if (!el('intake').open) el('intake').showModal();
    renderQueue();
    if (!camera) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      say('upload-status','Use the phone camera button or choose an existing photo.');
      return;
    }
    const version = ++cameraVersion;
    try {
      const media = await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
      if (version !== cameraVersion || !el('intake').open || el('camera').hidden) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream = media;
      el('video').srcObject = stream;
      el('video').hidden = false;
      el('capture').hidden = false;
    } catch {
      if (version === cameraVersion && el('intake').open) say('upload-status','Camera unavailable. Use the phone camera button or choose a photo.');
    }
  }

  function capture() {
    const video = el('video');
    if (!video.videoWidth || working) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video,0,0);
    canvas.toBlob(blob => {
      if (!blob || !el('intake').open) return;
      const stamp = new Date().toISOString().replace(/[:.]/g,'-');
      addFiles([new File([blob],'Scan-' + stamp + '.jpg',{type:'image/jpeg'})]);
    },'image/jpeg',0.95);
  }

  async function transfer(item, session) {
    const auth = await token();
    if (session !== sessionVersion || !working) throw Error('Upload cancelled.');
    item.metadata ||= {name:item.file.name,folder:el('destination').value};
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      pendingUpload = xhr;
      xhr.open('PUT',base + '/' + item.id);
      xhr.responseType = 'json';
      xhr.timeout = 90_000;
      xhr.setRequestHeader('Authorization',auth);
      xhr.setRequestHeader('Content-Type',item.file.type || 'application/octet-stream');
      xhr.setRequestHeader('X-AZOBSS-Document-Metadata',encodeURIComponent(JSON.stringify(item.metadata)));
      xhr.upload.onprogress = event => {
        if (event.lengthComputable) {
          const percent = Math.round(100 * event.loaded / event.total);
          el('progress').value = percent;
          if (percent === 100) say('upload-status','Saving ' + item.file.name + '…');
        }
      };
      xhr.onload = () => {
        if (xhr.status === 201 && xhr.response?.ok) return resolve();
        if (xhr.status === 409 && Array.isArray(xhr.response?.duplicateDocuments)) {
          item.duplicateDocuments = xhr.response.duplicateDocuments;
        }
        reject(Error(xhr.response?.error || 'The server could not save this file.'));
      };
      xhr.onerror = () => reject(Error('Connection interrupted. Retry to continue the upload.'));
      xhr.ontimeout = () => reject(Error('The server is taking longer than expected. Retry to continue.'));
      xhr.onabort = () => reject(Error('Upload cancelled. Retry when ready.'));
      xhr.send(item.file);
    });
  }

  async function save() {
    if (working || !queue.length) return;
    working = true;
    const session = sessionVersion;
    renderQueue();
    stopCamera();
    let count = 0;
    try {
      while (queue.length && working && session === sessionVersion) {
        el('progress').hidden = false;
        el('progress').removeAttribute('value');
        const item = queue[0];
        say('upload-status','Uploading ' + item.file.name + '…');
        await transfer(item,session);
        if (session !== sessionVersion) return;
        queue.shift();
        count++;
        renderQueue();
      }
      if (working) say('upload-status',count === 1 ? 'Document saved.' : count + ' documents saved.');
    } catch (error) {
      if (session === sessionVersion) say('upload-status',error.message);
    } finally {
      if (session === sessionVersion) {
        pendingUpload = null;
        working = false;
        el('progress').hidden = true;
        renderQueue();
        if (count) await Promise.all([search(), updateSummary(session)]);
      }
    }
  }

  function hidePreview() {
    closeReceipt?.();
    closeReceipt = null;
    closeInsights?.();
    closeInsights = null;
    el('insights').open = false;
    el('receipt').open = false;
    el('receipt').hidden = true;
    if (preview?.url) URL.revokeObjectURL(preview.url);
    preview?.rendering?.cancel();
    if (preview?.task) void preview.task.destroy().catch(() => {});
    preview = null;
    el('preview').replaceChildren();
  }

  async function pdfPage(state) {
    state.rendering?.cancel();
    const pageNumber = state.page;
    const version = state.renderVersion = (state.renderVersion || 0) + 1;
    const page = await state.pdf.getPage(pageNumber);
    if (preview !== state || state.renderVersion !== version) return;
    const normal = page.getViewport({scale:1});
    const width = Math.min(1550,(el('preview').clientWidth - 12) * (state.zoom ? 1.65 : 1));
    const viewport = page.getViewport({scale:Math.min(2.5,width / normal.width,2200 / normal.height)});
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.ceil(viewport.width));
    canvas.height = Math.max(1,Math.ceil(viewport.height));
    el('preview').replaceChildren(canvas);
    const job = page.render({canvasContext:canvas.getContext('2d'),viewport});
    state.rendering = job;
    await job.promise;
    if (preview !== state || state.renderVersion !== version) return;
    say('page',state.page + ' / ' + state.pdf.numPages);
    el('prev-page').disabled = state.page <= 1;
    el('next-page').disabled = state.page >= state.pdf.numPages;
  }

  async function view(row) {
    hidePreview();
    preview = {row,page:1,zoom:false};
    const state = preview;
    say('file-title',row.title);
    say('file-info',row.originalName + ' · ' + bytes(row.size) + ' · ' + folderTrail(row.folderId));
    el('metadata').open = false;
    el('metadata-form').elements.title.value = row.title;
    el('metadata-form').elements.folder.value = row.folderId;
    say('edit-status','');
    say('view-status','Loading original…');
    say('page','');
    el('download').disabled = true;
    for (const id of ['prev-page','next-page','zoom']) el(id).hidden = true;
    say('zoom','Zoom in');
    if (!el('viewer').open) el('viewer').showModal();
    try {
      const previewable = row.contentType === 'application/pdf' || row.contentType.startsWith('image/');
      const endpoint = previewable ? '/preview' : '/original';
      state.blob = await request('/' + row.id + endpoint,{},true);
      if (preview !== state) return;
      el('download').disabled = false;
      if (row.contentType.startsWith('image/')) {
        state.url = URL.createObjectURL(state.blob);
        const img = document.createElement('img');
        img.alt = row.originalName;
        img.src = state.url;
        await img.decode();
        if (preview !== state) return;
        el('preview').replaceChildren(img);
        el('zoom').hidden = false;
      } else if (row.contentType === 'application/pdf') {
        pdfLibrary ||= import('/assets/vendor/document-pdfjs/pdf.min.mjs');
        const lib = await pdfLibrary;
        if (preview !== state) return;
        lib.GlobalWorkerOptions.workerSrc = '/assets/vendor/document-pdfjs/pdf.worker.min.mjs';
        const data = await state.blob.arrayBuffer();
        if (preview !== state) return;
        state.task = lib.getDocument({data,isEvalSupported:false,disableFontFace:false,
          useSystemFonts:true,stopAtErrors:true,disableAutoFetch:true});
        state.pdf = await state.task.promise;
        if (preview !== state) return;
        el('prev-page').hidden = state.pdf.numPages < 2;
        el('next-page').hidden = state.pdf.numPages < 2;
        el('zoom').hidden = false;
        await pdfPage(state);
      } else {
        say('view-status','Download the original to open this file type.');
        return;
      }
      if (preview === state) {
        el('receipt').hidden = false;
        say('view-status','');
      }
    } catch (error) {
      if (preview === state) say('view-status',state.blob ? 'Preview unavailable. You can download the original.' : error.message);
    }
  }

  function download() {
    if (!preview?.blob) return;
    const url = URL.createObjectURL(preview.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = preview.row.receiptName || preview.row.originalName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  function changePage(delta) {
    if (!preview?.pdf) return;
    preview.page = Math.max(1,Math.min(preview.pdf.numPages,preview.page + delta));
    pdfPage(preview).catch(error => {
      if (error.name !== 'RenderingCancelledException') say('view-status','This page could not be displayed.');
    });
  }

  el('retry').addEventListener('click',load);
  el('search').addEventListener('submit',event => {event.preventDefault();void search();});
  el('search').addEventListener('reset',() => setTimeout(() => void search(),0));
  el('filter').addEventListener('change',() => void search());
  el('layout').addEventListener('change',event => {el('list').dataset.view = event.target.value;});
  el('more').addEventListener('click',() => void search(true));
  el('scan').addEventListener('click',() => void intake(true));
  el('upload').addEventListener('click',() => void intake(false));
  el('capture').addEventListener('click',capture);
  el('save').addEventListener('click',save);
  el('cancel').addEventListener('click',() => {
    working = false;
    pendingUpload?.abort();
    say('upload-status','Upload cancelled. Retry when ready.');
  });
  for (const id of ['file','native-camera']) el(id).addEventListener('change',event => {
    addFiles(event.target.files);
    event.target.value = '';
  });
  el('drop').addEventListener('dragover',event => event.preventDefault());
  el('drop').addEventListener('drop',event => {event.preventDefault();addFiles(event.dataTransfer.files);});
  el('intake').addEventListener('cancel',event => {if (working) event.preventDefault();});
  el('intake').addEventListener('close',() => {if (!el('intake').open) stopCamera();});
  el('viewer').addEventListener('close',hidePreview);
  el('download').addEventListener('click',download);
  el('insights').addEventListener('toggle',async event => {
    const state = preview;
    const panel = event.currentTarget;
    if (!state || !panel.open || closeInsights) return;
    try {
      insightsTools ||= import('/assets/js/azobss-document-insights.mjs?v=1765');
      const {mountInsights} = await insightsTools;
      if (preview !== state || !panel.open || closeInsights) return;
      closeInsights = mountInsights({el,source:{get row() {return state.row;},folderName:folderTrail},request,
        openDocument:row => void view(row),onChange:row => {
          if (preview !== state) return;
          state.row = row;
          say('file-info',row.originalName + ' · ' + bytes(row.size) + ' · ' + folderTrail(row.folderId));
          el('metadata-form').elements.folder.value = row.folderId;
          void search();
        }});
    } catch (error) {
      if (preview === state) say('insights-status',error.message);
      insightsTools = null;
    }
  });
  el('receipt').addEventListener('toggle',async event => {
    const state = preview;
    if (!state || !event.currentTarget.open || closeReceipt) return;
    const panel = event.currentTarget;
    try {
      receiptTools ||= import('/assets/js/azobss-receipt-processing.mjs?v=1765');
      const {mountReceipt} = await receiptTools;
      if (preview !== state || !panel.open || closeReceipt) return;
      closeReceipt = mountReceipt({el,source:state,request,onSaved:row => {
        if (preview !== state) return;
        state.row = row;
        say('file-title',row.title);
        say('file-info',row.originalName + ' · ' + bytes(row.size) + ' · ' + folderTrail(row.folderId));
        el('metadata-form').elements.title.value = row.title;
        el('metadata-form').elements.folder.value = row.folderId;
        closeInsights?.();
        closeInsights = null;
        el('insights').open = false;
        void search();
      }});
    } catch (error) {
      if (preview === state) say('receipt-status',error.message);
      receiptTools = null;
    }
  });
  el('prev-page').addEventListener('click',() => changePage(-1));
  el('next-page').addEventListener('click',() => changePage(1));
  el('zoom').addEventListener('click',() => {
    if (!preview) return;
    preview.zoom = !preview.zoom;
    say('zoom',preview.zoom ? 'Zoom out' : 'Zoom in');
    if (preview.pdf) changePage(0);
    else el('preview').querySelector('img')?.classList.toggle('dm-zoomed',preview.zoom);
  });
  section.querySelectorAll('[data-dm-close]').forEach(button => button.addEventListener('click',() => {
    const dialog = button.closest('dialog');
    if (dialog === el('intake')) {
      if (working) return;
      stopCamera();
    }
    dialog.close();
  }));
  el('folder').addEventListener('click',() => {
    el('parent').value = el('filter').value;
    el('folder-form').elements.name.value = '';
    say('folder-status','');
    el('new-folder').showModal();
  });
  el('folder-form').addEventListener('submit',async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    const session = sessionVersion;
    try {
      const {folder} = await post('/folders',Object.fromEntries(new FormData(event.currentTarget)));
      if (session !== sessionVersion) return;
      folders.push(folder);
      renderFolders();
      el('filter').value = folder.id;
      el('new-folder').close();
      await search();
    } catch (error) {
      if (session === sessionVersion) say('folder-status',error.message);
    } finally {
      button.disabled = false;
    }
  });
  el('metadata-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!preview) return;
    const state = preview;
    const button = event.submitter;
    button.disabled = true;
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      const {document: row} = await post('/' + state.row.id,fields,'PATCH');
      if (preview !== state) return;
      state.row = row;
      say('file-title',row.title);
      say('file-info',row.originalName + ' · ' + bytes(row.size) + ' · ' + folderTrail(row.folderId));
      say('edit-status','Details saved.');
      await search();
    } catch (error) {
      if (preview === state) say('edit-status',error.message);
    } finally {
      button.disabled = false;
    }
  });
  function reset() {
    ++sessionVersion;
    working = false;
    pendingUpload?.abort();
    pendingUpload = null;
    el('progress').hidden = true;
    queue.length = 0;
    stopCamera();
    hidePreview();
    for (const id of ['intake','new-folder','viewer']) if (el(id).open) el(id).close();
    for (const id of ids) el(id).disabled = true;
    el('workspace').hidden = true;
    el('list').replaceChildren();
    el('queue').replaceChildren();
    el('search').elements.q.value = '';
    el('metadata-form').elements.title.value = '';
    el('folder-form').elements.name.value = '';
    for (const id of ['filter','destination','parent','edit-folder']) el(id).replaceChildren();
    for (const id of ['notice','list-status','upload-status','file-title','file-info','view-status','edit-status','folder-status','page']) say(id,'');
    for (const id of ['total','month','bytes']) say(id,'—');
    cursor = '';
    submitQuery = {};
    folders = [];
  }
  window.addEventListener('pagehide',reset);
  async function openById(id) {
    const session=sessionVersion;
    const {document:row}=await request('/'+encodeURIComponent(id));
    if (session!==sessionVersion) return;
    if (!section.classList.contains('active')) {
      document.querySelector('.sidebar .nav [data-tab="documentmanager"]')?.click();
    }
    if (!folders.length) {
      const tree=await request('/folders');
      if (session!==sessionVersion) return;
      folders=tree.folders;
      renderFolders();
    }
    await view(row);
  }

  el('copy-id')?.addEventListener('click',async ()=>{
    if (!preview?.row.id) return;
    try {
      await navigator.clipboard.writeText(preview.row.id);
      say('view-status','Document ID copied.');
    } catch (_) {
      say('view-status','Document ID '+preview.row.id);
    }
  });

  window.azDocumentManager = {load,reset,openById};
})();
