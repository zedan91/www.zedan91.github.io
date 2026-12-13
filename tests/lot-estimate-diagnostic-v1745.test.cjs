const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
const front=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-lot-selection-map.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../PA-BM/index.html'),'utf8');
const helper=src.slice(src.indexOf('const AZOBSS_JUPEM_LOT_READ_RETRY_MS ='),src.indexOf('async function azobssQueryLotObjectIds('));
function context(replies){
 const c=vm.createContext({Date,console:{warn(){}},setTimeout,clearTimeout,azobssJupemMapAuthPending:null,calls:[],refresh:0,replies:[...replies],azobssJupemMapAuthCache:{token:'old',cookie:'old',expiresAt:1},azobssIsTransientJupemError:e=>e.code==='AZOBSS_JUPEM_LOT_INVALID_JSON'});
 vm.runInContext(`async function azobssGetJupemMapAuth(){return azobssJupemMapAuthCache;} async function azobssRefreshMapAuth1747(){refresh++;azobssJupemMapAuthCache={token:'new',cookie:'new',expiresAt:1};return azobssJupemMapAuthCache;}
 async function azobssJupemArcGisJson(url,params,auth){calls.push(auth.token); const x=replies.shift(); if(x instanceof Error || x.error) throw Object.assign(new Error('failure'),x.error); return x;}
 `+helper,c);return c;
}
const query=c=>c.azobssQueryLotData('layer',{}, {token:'old'}, 'lot IDs',30000);
test('expired session refreshes once for read without directly clearing shared auth',async()=>{
 const c=context([{error:{arcgisCode:498}},{objectIds:[1]}]);
 assert.deepEqual((await query(c)).objectIds,[1]);
 assert.equal(c.refresh,1);assert.deepEqual([...c.calls],['old','new']);
});
test('403 denial not retried or refreshed',async()=>{
 const c=context([{error:{httpStatus:403}}]);await assert.rejects(query(c),e=>e.httpStatus===403&&e.lotReadStep==='lot IDs');assert.equal(c.refresh,0);assert.equal(c.calls.length,1);
});
test('repeated explicit session rejection stops after one read replay',async()=>{
 const c=context([{error:{httpStatus:499}},{error:{arcgisCode:498}}]);
 await assert.rejects(query(c),e=>e.arcgisCode===498&&e.lotReadStep==='lot IDs');
 assert.equal(c.refresh,1);assert.deepEqual([...c.calls],['old','new']);
});
test('502 read retry bounded and diagnostic preserves phase',async()=>{
 const c=context(Array.from({length:3},()=>({error:{httpStatus:502}})));await assert.rejects(query(c),e=>e.httpStatus===502&&e.lotReadStep==='lot IDs');assert.equal(c.refresh,0);assert.equal(c.calls.length,3);
});
test('diagnostics allow only known step and clean code; no raw message',()=>{
 const c=context([]);const d=c.azLotFailureDetails1745({lotReadStep:'lot geometry',httpStatus:502,cause:{code:'ECONNRESET'},message:'secret'});
 assert.equal(d.readStep,'lot geometry');assert.equal(d.failureCode,'ECONNRESET');assert.equal(d.upstreamHttp,502);assert.equal(JSON.stringify(d).includes('secret'),false);
 const bad=c.azLotFailureDetails1745({lotReadStep:'token=secret',code:'https://secret'});assert.equal(bad.readStep,'');assert.equal(bad.failureCode,'Error');
});
test('release and UI distinguish pre-submit from confirmed job',()=>{
 assert.match(src,/version: 7,\s*release: 1747/);
 assert.match(front,/Number\(lotCapabilities.release \|\| 0\) < 1747/);
 assert.match(front,/let processingJobStatus = prepared\?\.jobStatus \|\| ''/);
 assert.match(front,/Belum menerima pengesahan kerja daripada server/);
 assert.match(html,/azobss-lot-selection-map\.js\?v=1747/);
 assert.match(src,/diagnosticId, \.\.\.diagnostic/);
});
