const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
const slice = (a,b) => src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+a.length));
const authCode = slice('async function azobssRefreshMapAuth1747(', 'function azobssDmsToDecimal(');
const queueCode = slice('const azLotTileCache1747 =', 'function azobssNormalizeLotPolygon(');
function authContext() {
 let page=0, tokens=0, rejectToken=false;
 const c=vm.createContext({
  Date,URLSearchParams,AbortSignal,
  azobssJupemMapAuthCache:{token:'old',cookie:'old-cookie',expiresAt:Date.now()+60000},
  azobssJupemMapAuthPending:null,
  azJupemFetchOptions:x=>x,azobssJupemBaseHeaders:x=>x,
  azobssExtractCookieHeader:x=>x.cookie,decodeHtmlEntities:x=>x,
  fetch:async (url)=>{
    if(String(url).includes('GetArcGISToken')){
      tokens++;
      if(rejectToken)return {ok:false,status:503};
      return {ok:true,json:async()=>({success:true,token:'new-'+tokens,expiresIn:30})};
    }
    page++;
    await new Promise(r=>setImmediate(r));
    return {ok:true,headers:{cookie:'cookie-'+page},text:async()=>'<input name="__RequestVerificationToken" value="csrf">'};
  }
 });
 vm.runInContext(authCode,c);
 return {c,counts:()=>[page,tokens],fail:()=>{rejectToken=true;}};
}
test('simultaneous expiry and forced auth share exactly one handshake',async()=>{
 const {c,counts}=authContext(), old=c.azobssJupemMapAuthCache;
 const [a,b,d]=await Promise.all([c.azobssRefreshMapAuth1747(old),c.azobssRefreshMapAuth1747(old),c.azobssGetJupemMapAuth(true)]);
 assert.equal(a.token,'new-1');assert.equal(a,b);assert.equal(a,d);assert.deepEqual(counts(),[1,1]);
 assert.equal(c.azobssJupemMapAuthPending,null);
 assert.ok(a.expiresAt>Date.now() && a.expiresAt<=Date.now()+30000);
});
test('late rejection of old token reuses newer session, not another refresh',async()=>{
 const {c,counts}=authContext(), old=c.azobssJupemMapAuthCache;
 const a=await c.azobssRefreshMapAuth1747(old);
 assert.equal(await c.azobssRefreshMapAuth1747(old),a);
 assert.deepEqual(counts(),[1,1]);
});
test('failed refresh leaves prior cache intact and pending cleared',async()=>{
 const {c,counts,fail}=authContext(),old=c.azobssJupemMapAuthCache;
 fail();
 await assert.rejects(c.azobssRefreshMapAuth1747(old), e=>e.httpStatus===503);
 assert.equal(c.azobssJupemMapAuthCache,old);
 assert.equal(c.azobssJupemMapAuthPending,null);
 assert.deepEqual(counts(),[1,1]);
});
function queueContext(sharp=null){
 const c=vm.createContext({Date,Buffer,sharp});
 vm.runInContext(queueCode,c);
 return c;
}
const visible=()=>({buffer:Buffer.from([1]),empty:false});
test('same tile single-flight and successful visible tile is cached',async()=>{
 const c=queueContext();let n=0;
 const work=async()=>{n++;return visible();};
 const [a,b]=await Promise.all([c.azLotTileRead1747('same',work),c.azLotTileRead1747('same',work)]);
 assert.equal(a,b);assert.equal(await c.azLotTileRead1747('same',work),a);assert.equal(n,1);
});
test('six active tile jobs maximum, no loss for ordinary burst',async()=>{
 const c=queueContext();let active=0,peak=0;
 await Promise.all(Array.from({length:24},(_,i)=>c.azLotTileRead1747('t'+i,async()=>{
   peak=Math.max(peak,++active);
   await new Promise(r=>setImmediate(r));active--;return visible();
 })));
 assert.equal(peak,6);
});
test('transparent and unknown tiles are not cached; failure is not cached',async()=>{
 const c=queueContext();let n=0;
 for(const empty of [true,null]){
  const work=async()=>{n++;return {buffer:Buffer.from([1]),empty};};
  await c.azLotTileRead1747('k'+empty,work);await c.azLotTileRead1747('k'+empty,work);
 }
 assert.equal(n,4);
 await assert.rejects(c.azLotTileRead1747('bad',async()=>{throw Error('oops');}));
 assert.equal((await c.azLotTileRead1747('bad',async()=>visible())).empty,false);
});
test('tile cache has bounded entry count and bytes',async()=>{
 const c=queueContext();
 for(let i=0;i<300;i++)await c.azLotTileRead1747('k'+i,async()=>({buffer:Buffer.alloc(65536),empty:false}));
 assert.ok(vm.runInContext('azLotTileCache1747.size',c)<=256);
 assert.ok(vm.runInContext('azLotTileCacheBytes1747',c)<=12*1024*1024);
});
test('alpha detection distinguishes fully transparent and visible images, unknown decoder',async()=>{
 const fake = bytes => ()=>({ensureAlpha(){return this;},raw(){return this;},async toBuffer(){return {data:Buffer.from(bytes),info:{channels:4}};}});
 assert.equal(await queueContext(fake([1,2,3,0,1,2,3,0])).azLotTileEmpty1747(Buffer.alloc(1)),true);
 assert.equal(await queueContext(fake([1,2,3,0,1,2,3,255])).azLotTileEmpty1747(Buffer.alloc(1)),false);
 assert.equal(await queueContext().azLotTileEmpty1747(Buffer.alloc(1)),null);
});
test('GP poll failure no longer invalidates shared auth; explicit read retry uses existing job ID',()=>{
 const polling=slice('async function azobssWaitForLotGpJobReady(', 'const AZOBSS_LOT');
 assert.ok(polling.length>0);
 assert.doesNotMatch(polling.slice(0,3000),/azobssJupemMapAuthCache\s*=/);
 const status=slice('async function azobssGetLotGpJobStatus(', 'async function azobssWaitForLotGpJobReady(');
 assert.match(status,/azobssMapReadWithSession1747/);
 assert.match(status,/jobs\/\$\{encodeURIComponent/);
});
