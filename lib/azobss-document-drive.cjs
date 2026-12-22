'use strict';

const {createHash}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const driveId=/^[A-Za-z0-9_-]{1,180}$/;
const fields='id,name,mimeType,size,sha256Checksum,parents,trashed,appProperties';
const api='https://www.googleapis.com/drive/v3';
const uploadApi='https://www.googleapis.com/upload/drive/v3';

function makeDriveToken(env=process.env) {
  const id=env.AZOBSS_DRIVE_CLIENT_ID;
  const secret=env.AZOBSS_DRIVE_CLIENT_SECRET;
  const refresh=env.AZOBSS_DRIVE_REFRESH_TOKEN;
  if (!id || !secret || !refresh) return null;
  let token,expiry=0,pending;
  return async ()=>{
    if (token && expiry>Date.now()+60000) return token;
    if (!pending) pending=(async ()=>{
      const response=await fetch('https://oauth2.googleapis.com/token',{
        method:'POST',body:new URLSearchParams({client_id:id,client_secret:secret,refresh_token:refresh,grant_type:'refresh_token'}),
        signal:AbortSignal.timeout(20000)
      });
      const value=await response.json();
      if (!response.ok || typeof value.access_token!=='string') throw fail(503,'Google Drive authorization must be renewed.');
      token=value.access_token;
      expiry=Date.now()+Number(value.expires_in || 3600)*1000;
      return token;
    })().finally(()=>{pending=null;});
    return pending;
  };
}

function createDrive({folderId,getToken,request=fetch}) {
  if (!driveId.test(folderId || '') || !getToken) return null;
  const endpoint=(path,params={})=>api+path+'?'+new URLSearchParams({supportsAllDrives:'true',...params});
  let checked;
  async function call(url,options={},statuses=[200]) {
    for (let attempt=0;attempt<=3;attempt++) {
      const token=await getToken();
      let response;
      let error;
      try {
        response=await request(url,{...options,redirect:'error',
          headers:{Authorization:'Bearer '+token,...options.headers},signal:AbortSignal.timeout(120000)});
      } catch (_) {
        error=Object.assign(fail(503,'Google Drive connection interrupted.'),{retryable:true,retryAfterMs:0});
      }
      if (response) {
        if (statuses.includes(response.status)) return response;
        const detail=await response.json().catch(()=>({}));
        const reason=String(detail.error?.errors?.[0]?.reason || detail.error?.status || '');
        const code=/^[A-Za-z0-9_]+$/.test(reason)?', '+reason:'';
        const action=options.method || 'GET';
        const retryable=response.status===429 || response.status>=500 ||
          response.status===403 && /^(rateLimitExceeded|userRateLimitExceeded|quotaExceeded)$/i.test(reason);
        const retryHeader=response.headers.get('retry-after');
        const retryAfterMs=retryHeader && !Number.isNaN(Number(retryHeader))
          ? Number(retryHeader)*1000 : Math.max(0,Date.parse(retryHeader || '')-Date.now()) || 0;
        error=Object.assign(fail(response.status===404?404:503,
          'Google Drive '+action+' failed (HTTP '+response.status+code+').'),
          {retryable,retryAfterMs});
      }
      // Return control to the durable backup job when a long retry is needed.
      // Other operations can surface the temporary failure to their caller.
      if (!error.retryable || attempt===3 || error.retryAfterMs>15000) throw error;
      await delay(Math.max(error.retryAfterMs,1000*2**attempt+Math.random()*1000));
    }
  }

  async function checkFolder() {
    const response=await call(endpoint('/files/'+folderId,{fields:'id,mimeType,trashed,capabilities(canAddChildren),driveId'}));
    const data=await response.json();
    if (data.trashed || data.mimeType!=='application/vnd.google-apps.folder' || !data.capabilities?.canAddChildren) {
      throw fail(503,'The configured Google Drive backup folder is unavailable or read-only.');
    }
    // Shared drives may inherit permissions from their membership. For either
    // type, refuse any public or domain-wide file/folder access.
    let pageToken='';
    do {
      const response=await call(endpoint('/files/'+folderId+'/permissions',{
        fields:'nextPageToken,permissions(type,role)',pageSize:'100',...(pageToken?{pageToken}:{})
      }));
      const permissions=await response.json();
      if (permissions.permissions?.some(row=>['anyone','domain'].includes(row.type))) {
        throw fail(503,'Use a private Google Drive backup folder.');
      }
      pageToken=permissions.nextPageToken || '';
    } while (pageToken);
    return data;
  }
  function folder() {
    if (checked?.until>Date.now()) return checked.promise;
    const check={until:Date.now()+60000};
    check.promise=checkFolder().catch(error=>{if (checked===check) checked=null; throw error;});
    checked=check;
    return check.promise;
  }

  function valid(row,expected) {
    return row && !row.trashed && row.parents?.includes(folderId) && row.sha256Checksum===expected;
  }

  async function metadata(id) {
    if (!driveId.test(id || '')) throw fail(400,'Invalid backup file ID.');
    const row=await (await call(endpoint('/files/'+id,{fields}))).json();
    if (row.trashed || !row.parents?.includes(folderId)) throw fail(409,'Backup file is outside its configured folder.');
    return row;
  }

  async function find(key,expected,runKey='') {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(key) || runKey && !/^[a-f0-9]{64}$/.test(runKey)) throw fail(400,'Invalid backup key.');
    const query="'"+folderId+"' in parents and trashed = false and appProperties has { key='azobssKey' and value='"+key+"' }"+
      (runKey?" and appProperties has { key='azobssRunKey' and value='"+runKey+"' }":"");
    let pageToken='';
    do {
      const rows=await (await call(endpoint('/files',{q:query,fields:'nextPageToken,files('+fields+')',
        pageSize:'100',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})}))).json();
      const match=rows.files?.find(row=>valid(row,expected));
      if (match) return match;
      pageToken=rows.nextPageToken || '';
    } while (pageToken);
    return null;
  }

  async function download(id,expected,maxBytes=30*1024*1024,knownRow=null) {
    const row=knownRow || await metadata(id);
    const size=Number(row.size);
    if (!valid(row,expected) || !Number.isSafeInteger(size) || size<0 || size>maxBytes) {
      throw fail(409,'Backup file checksum or size does not match.');
    }
    const response=await call(endpoint('/files/'+id,{alt:'media'}));
    const chunks=[];
    let read=0;
    for await (const chunk of response.body) {
      read+=chunk.length;
      if (read>maxBytes || read>size) throw fail(409,'Backup file exceeds its recorded size.');
      chunks.push(Buffer.from(chunk));
    }
    const bytes=Buffer.concat(chunks,read);
    if (read!==size || hash(bytes)!==expected) throw fail(409,'Downloaded Google Drive checksum mismatch.');
    return bytes;
  }

  async function put(key,name,bytes,{reuse=true,runKey=''}={}) {
    const expected=hash(bytes);
    const existing=reuse?await find(key,expected,runKey):null;
    if (existing) {
      await download(existing.id,expected,bytes.length,existing);
      return {id:existing.id,sha256:expected,size:bytes.length,reused:true};
    }
    const meta={name,parents:[folderId],mimeType:'application/octet-stream',
      appProperties:{azobssKey:key,...(runKey?{azobssRunKey:runKey}:{})}};
    // Resumable uploads also work for smaller metadata objects and avoid
    // holding a second multipart copy of a large original in memory.
    const start=await call(uploadApi+'/files?'+new URLSearchParams({uploadType:'resumable',supportsAllDrives:'true',fields}),{
      method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/octet-stream',
        'X-Upload-Content-Length':String(bytes.length)},body:JSON.stringify(meta)
    });
    const location=start.headers.get('location');
    const url=location?new URL(location):null;
    if (!url || url.protocol!=='https:' || !['www.googleapis.com','upload.googleapis.com'].includes(url.hostname) ||
        url.username || url.password) throw fail(503,'Google Drive upload session is invalid.');
    const completed=await call(url.href,{method:'PUT',headers:{'Content-Type':'application/octet-stream',
      'Content-Length':String(bytes.length)},body:bytes},[200,201]);
    const row=await completed.json();
    if (!valid(row,expected)) throw fail(409,'Google Drive did not confirm the uploaded checksum.');
    await download(row.id,expected,bytes.length,row);
    return {id:row.id,sha256:expected,size:bytes.length,reused:false};
  }

  async function manifests() {
    const query="'"+folderId+"' in parents and trashed = false and name contains 'AZOBSS-backup-manifest-'";
    const response=await call(endpoint('/files',{q:query,fields:'nextPageToken,files('+fields+')',orderBy:'createdTime desc',
      pageSize:'100',includeItemsFromAllDrives:'true'}));
    return (await response.json()).files || [];
  }

  async function importFiles(pageToken=''){
    await folder();
    if(typeof pageToken!=='string'||pageToken.length>4096)throw fail(400,'Invalid Drive page token.');
    const query="'"+folderId+"' in parents and trashed = false";
    const response=await call(endpoint('/files',{q:query,fields:'nextPageToken,files('+fields+',capabilities(canDownload))',
      pageSize:'50',orderBy:'name',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})}));
    const result=await response.json();
    return {files:result.files||[],nextPageToken:result.nextPageToken||''};
  }
  async function importFile(id,maxBytes){
    if(!driveId.test(id||''))throw fail(400,'Invalid Drive file ID.');
    await folder();
    const row=await (await call(endpoint('/files/'+id,{fields:fields+',capabilities(canDownload)'}))).json();
    if(!valid(row,row.sha256Checksum)||!/^[a-f0-9]{64}$/i.test(row.sha256Checksum||'')||!row.capabilities?.canDownload)
      throw fail(409,'Choose a downloadable file within the private import folder.');
    return {id,name:row.name,mimeType:row.mimeType,sha256:row.sha256Checksum,bytes:await download(id,row.sha256Checksum,maxBytes,row)};
  }

  return {folder,put,download,metadata,manifests,importFiles,importFile};
}

module.exports={createDrive,makeDriveToken,hash,fail};
