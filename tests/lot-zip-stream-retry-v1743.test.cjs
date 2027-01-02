const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
const helper = src.slice(src.indexOf('async function azobssOpenLotZipStream('),src.indexOf('function azobssPaBmDownloadError('));
const signature = src.slice(src.indexOf('function azobssBufferIsZip('),src.indexOf('function azobssLotCacheKey('));
function response(parts, status=200, type='application/zip', url='https://ebiz.jupem.gov.my/test') {
  let cancelled=false;
  return { status, url, headers: { get: k => k==='content-type'?type:null },
    body: { getReader: () => ({ read: async () => parts.length ? {done:false,value:Buffer.from(parts.shift())} : {done:true},
       cancel: async () => {cancelled=true;} }), cancel: async () => {cancelled=true;} },
    get cancelled(){return cancelled;} };
}
function setup(steps) {
  const logs=[], calls=[];
  const ctx = vm.createContext({Buffer, AbortController, AbortSignal,
    setTimeout:(fn,ms)=>ms<3000?setTimeout(fn,0):setTimeout(fn,ms),
    clearTimeout, lotEbizOptions1916:(url,x,dispatcher)=>({...x,dispatcher}),lotReads1914:{archiveDispatcher:()=>123},azobssLotCadConverter:{parseZipDirectory:b=>b.length>=6?[{}]:[]},azobssJupemBaseHeaders:x=>x,
    console:{warn:(...v)=>logs.push(v)},
    fetch:async (url,opts)=>{calls.push(opts); const x=steps.shift();if(x instanceof Error)throw x;return x;}
  });
  vm.runInContext(signature+helper,ctx);
  return {open:()=>ctx.azobssOpenLotZipStream('https://ebiz.jupem.gov.my/test'),calls,logs};
}
const zip=()=>[0x50,0x4b,0x03,0x04,0x11,0x22];
test('network error retries full GET and returns validated archive',async()=>{
 const err=new TypeError('fetch failed');err.cause={code:'ECONNRESET'};
 const m=setup([err,response([zip()])]);const r=await m.open();
 assert.equal(m.calls.length,2);assert.deepEqual([...r],zip());
 assert.equal(m.logs[0][1].code,'ECONNRESET');
 assert.equal(m.calls[0].dispatcher,123);assert.equal(m.calls[0].redirect,"manual");assert.equal(m.calls[0].headers['Accept-Encoding'],'identity');
});
test('split ZIP signature is reassembled without losing initial bytes',async()=>{
 const m=setup([response([[0x50],[0x4b,0x03],[0x04,0x11,0x22],[0x33]])]);
 const r=await m.open();assert.deepEqual([...r],[...zip(),0x33]);
});
test('503 and HTML are discarded before a successful retry',async()=>{
 const a=response([],503), b=response([[60,104,116,109]],200,'text/html');
 const m=setup([a,b,response([zip()])]);await m.open();
 assert.equal(a.cancelled,true);assert.equal(b.cancelled,true);assert.equal(m.calls.length,3);
});
test('bad signature, 206 and login page never accepted',async()=>{
 const a=response([[1,2,3,4]]),b=response([zip()],206),c=response([zip()],200,'application/zip','https://ebiz.jupem.gov.my/Home/LogMasuk');
 const m=setup([a,b,c]);await assert.rejects(m.open());assert.equal(m.calls.length,3);
 assert.ok(a.cancelled&&b.cancelled&&c.cancelled);
});
test('exhausted retry does not reach quota increment; stale readiness cleared',()=>{
 const a=src.indexOf('zip = await azobssEnsureLotCachedZip(record, type);');
 const b=src.indexOf('await azobssIncrementPurchaseDownload(ref, record, nowMs, downloadAttemptId)',a);
 assert.ok(a>0&&b>a);
 const block=src.slice(a,b);
 assert.match(block,/azobssLotDirectReadyCache\.delete\(readyKey\)/);
 assert.match(block,/return azobssPaBmDownloadError\(res, 502/);
 assert.match(block,/Kuota download tidak digunakan/);
});
test('actual archive length only, after complete transfer',()=>{
 const a=src.indexOf('zip = await azobssEnsureLotCachedZip(record, type);');
 const block=src.slice(a,src.indexOf('if (type !== "BM"',a));
 assert.match(block,/String\(zip\.length\)/);
 assert.match(block,/res\.end\(zip\)/);
 assert.match(helper,/await reader\.read\(\)/);
 assert.match(block,/application\/zip/);
});
test('truncated data retries before quota',async()=>{
 const m=setup([response([zip().slice(0,4)]),response([zip()])]);
 assert.deepEqual([...(await m.open())],zip());assert.equal(m.calls.length,2);
});
test('real ZIP directory required even after a successful probe',()=>{
 const c=vm.createContext({Buffer,azobssLotCadConverter:require('../lib/azobss-lot-cad-converter')});
 vm.runInContext(signature,c);
 assert.equal(c.azobssCompleteLotZip1917(Buffer.from(zip())),false);
});
