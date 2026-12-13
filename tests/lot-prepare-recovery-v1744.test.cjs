const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
const front = fs.readFileSync(path.join(__dirname,'../assets/js/azobss-lot-selection-map.js'),'utf8');
const helpers = src.slice(src.indexOf('const azLotEstimateCache1744'),src.indexOf('const AZOBSS_LOT_GP_EXPORT_MODE ='));
function context(extra={}) {
 const c=vm.createContext({crypto,Date,azobssNormalizeLotPolygon:g=>g,azobssLotReferenceSelectionMode:m=>m||'manual',...extra});
 vm.runInContext(helpers,c);return c;
}
test('cache keys distinguish product, state, geometry, mode',()=>{
 const c=context(), k=(...a)=>c.azLotSelectionKey1744(...a);
 const a=k('1','10',{rings:[1]},'manual');
 for(const args of [['2','10',{rings:[1]},'manual'],['1','14',{rings:[1]},'manual'],['1','10',{rings:[2]},'manual'],['1','10',{rings:[1]},'reference']]) assert.notEqual(a,k(...args));
});
test('reuse estimate, refresh auth, do not persist auth',async()=>{
 const c=context(); let calls=0;
 const compute=async()=>({auth:'old',amount:5,featureSet:{features:[1]},calls:++calls});
 await c.azLotEstimateCached1744('x',compute,async()=> 'fresh');
 const got=await c.azLotEstimateCached1744('x',compute,async()=> 'fresh');
 assert.equal(got.auth,'fresh');assert.equal(got.amount,5);assert.equal(calls,1);
 assert.equal(vm.runInContext('azLotEstimateCache1744.get("x").value.auth',c),undefined);
});
test('oversized estimates are not cached',async()=>{
 const c=context(); let calls=0;
 const compute=async()=>({auth:'old',big:'x'.repeat(1000001),calls:++calls});
 await c.azLotEstimateCached1744('x',compute,async()=> 'fresh');
 await c.azLotEstimateCached1744('x',compute,async()=> 'fresh');
 assert.equal(calls,2);
});
test('simultaneous and repeated requests reuse same job response',async()=>{
 const c=context();let n=0;
 const work=async()=>({jobId:++n});
 const [a,b]=await Promise.all([c.azLotPrepareOnce1744('a',work),c.azLotPrepareOnce1744('a',work)]);
 assert.equal(a.jobId,b.jobId);assert.equal((await c.azLotPrepareOnce1744('a',work)).jobId,1);
 assert.equal((await c.azLotPrepareOnce1744('b',work)).jobId,2);
});
test('ambiguous rejection retained; definite pre-submit failure can retry',async()=>{
 const c=context();let n=0;
 const uncertain=async()=>{n++;throw Object.assign(new Error('timeout'),{lotSubmitUncertain:true});};
 await assert.rejects(c.azLotPrepareOnce1744('a',uncertain));
 await assert.rejects(c.azLotPrepareOnce1744('a',uncertain));assert.equal(n,1);
 await assert.rejects(c.azLotPrepareOnce1744('b',async()=>{throw new Error('read failed')}));
 assert.equal(await c.azLotPrepareOnce1744('b',async()=>42),42);
});
const submit=src.slice(src.indexOf('async function azobssSubmitLotGpJob('),src.indexOf('function azobssIsTransientJupemError('));
function submitContext(fetch) {
 let token='t';
 const c=vm.createContext({fetch,URLSearchParams,AbortSignal,console:{warn(){}},setTimeout:f=>f(),azobssGetJupemMapAuth:async()=>({token,cookie:'c'}),azobssRefreshMapAuth1747:async()=>({token:(token='fresh'),cookie:'fresh'}),azobssResolveLotGpNaturalInput:async()=>({value:{},dataType:'GP',layerUrl:'url'}),azobssLotGpNaturalAreaOfInterest:()=>({}),azobssLotGpFeatureSetValueForType:()=>({}),azJupemFetchOptions:v=>v,azobssJupemBaseHeaders:v=>v,AZOBSS_LOT_GP_EXPORT_MODE:'exact'});
 vm.runInContext(submit,c);return c;
}
const estimate={config:{gp:'test'},auth:{token:'t',cookie:'c'},featureSet:{features:[1]}};
test('ambiguous provider network failure never submits second candidate',async()=>{
 let n=0;const c=submitContext(async()=>{n++;throw new Error('network');});
 await assert.rejects(c.azobssSubmitLotGpJob(estimate,true),e=>e.lotSubmitUncertain===true);assert.equal(n,1);
});
test('explicit 400 rejection permits existing candidate fallback',async()=>{
 let n=0;const c=submitContext(async()=>++n===1?{ok:false,status:400}:{ok:true,json:async()=>({jobId:'job-1'})});
 const job=await c.azobssSubmitLotGpJob(estimate,true);assert.equal(job.jobId,'job-1');assert.equal(n,2);
});
test('frontend keeps selected geometry, same request ID, existing resume token',()=>{
 assert.match(front,/retryEstimateButton\.hidden = false/);
 assert.match(front,/estimateGeometry\(selectedGeometry, selectionSource/);
 assert.match(front,/requestId: prepareRequestId/);
 assert.match(front,/selectionToken: previousPrepared.selectionToken/);
 assert.match(front,/if \(error\.submissionUncertain\)/);
 assert.match(front,/error.stage !== 'estimate'/);
 assert.match(src,/JSON\.stringify\(\[prepareOwner, requestId, key\]\)/);
});

test('explicit GP token expiry refreshes once, then submits with new token',async()=>{
 const tokens=[];
 const c=submitContext(async(_url,options)=>{
  tokens.push(new URLSearchParams(options.body).get('token'));
  return tokens.length===1?{ok:false,status:498}:{ok:true,json:async()=>({jobId:'job-2'})};
 });
 const job=await c.azobssSubmitLotGpJob(estimate,true);
 assert.equal(job.jobId,'job-2');assert.deepEqual(tokens,['t','fresh']);
});
