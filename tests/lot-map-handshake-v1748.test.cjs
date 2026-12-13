const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
const front = fs.readFileSync(path.join(__dirname,'../assets/js/azobss-lot-selection-map.js'),'utf8');
const slice = (a,b) => src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+a.length));
function fixture(pageFailures=0, tokenFailures=0, http=0) {
 let page=0,tokens=0, now=Date.now(), warnings=[];
 const c=vm.createContext({
   Date:{now:()=>now}, URLSearchParams,AbortSignal,
   setTimeout: fn=>{fn();}, console:{warn:(...a)=>warnings.push(a)},
   azobssJupemMapAuthCache:{token:'',cookie:'',expiresAt:0},
   azobssJupemMapAuthPending:null,
   azJupemFetchOptions:(opts,purpose)=>{assert.equal(purpose,'map-handshake');return opts;},
   azobssJupemBaseHeaders:x=>x,azobssExtractCookieHeader:x=>x.cookie,decodeHtmlEntities:x=>x,
   fetch:async (url)=>{
     if (String(url).includes('GetArcGISToken')){
       ++tokens;
       if(tokens<=tokenFailures)throw Object.assign(Error('transport'),{cause:{code:'ETIMEDOUT'}});
       if(http)return {ok:false,status:http};
       return {ok:true,json:async()=>({success:true,token:'new',expiresIn:600})};
     }
     ++page;
     if(page<=pageFailures)throw Object.assign(Error('transport'),{cause:{code:'ETIMEDOUT'}});
     return {ok:true,headers:{cookie:'c'},text:async()=>'<input name="__RequestVerificationToken" value="csrf">'};
   }
 });
 vm.runInContext(slice('async function azobssRefreshMapAuth1747(', 'function azobssDmsToDecimal('),c);
 return {c,counts:()=>[page,tokens],advance:ms=>now+=ms,warnings};
}
test('page ETIMEDOUT recovers with one shared retry',async()=>{
 const {c,counts,warnings}=fixture(1);
 const [a,b]=await Promise.all([c.azobssGetJupemMapAuth(),c.azobssGetJupemMapAuth()]);
 assert.equal(a,b);assert.equal(a.token,'new');assert.deepEqual(counts(),[2,1]);
 assert.equal(JSON.parse(warnings[0][1]).step,'page');assert.equal(JSON.parse(warnings[0][1]).failureCode,'ETIMEDOUT');
});
test('token transport failure restarts normal handshake once',async()=>{
 const {c,counts,warnings}=fixture(0,1);
 assert.equal((await c.azobssGetJupemMapAuth()).token,'new');
 assert.deepEqual(counts(),[2,2]);assert.equal(JSON.parse(warnings[0][1]).step,'token');
});
test('failure cooldown prevents a stampede, then permits new normal handshake',async()=>{
 const {c,counts,advance}=fixture(2);
 await assert.rejects(c.azobssGetJupemMapAuth(),e=>e.mapSessionStep==='page');
 await assert.rejects(c.azobssGetJupemMapAuth(),e=>e.mapSessionStep==='page');
 assert.deepEqual(counts(),[2,0]);advance(20100);
 assert.equal((await c.azobssGetJupemMapAuth()).token,'new');assert.deepEqual(counts(),[3,1]);
});
test('HTTP access denial is not retried or bypassed',async()=>{
 const {c,counts}=fixture(0,0,403);
 await assert.rejects(c.azobssGetJupemMapAuth(),e=>e.httpStatus===403&&e.mapSessionStep==='token');
 assert.deepEqual(counts(),[1,1]);assert.equal(c.azobssJupemMapAuthCache.token,'');
});
test('tile version updated and handshake phase included in diagnostic',()=>{
 assert.match(front,/&v=1750/);
 assert.match(src,/sessionStep = \["page", "token"\]/);
 assert.match(src,/job\.queuedAt > 60000/);
 assert.match(src,/purpose === "map-handshake"/);
});
test('closed queued tile is skipped, shared tile with active waiter is retained',async()=>{
 const c=vm.createContext({Date,Buffer,sharp:null});
 vm.runInContext(slice('const azLotTileCache1747 =','function azobssNormalizeLotPolygon('),c);
 let release, called=0;
 const blocker = new Promise(r=>{release=r;});
 const tasks=Array.from({length:6},(_,i)=>c.azLotTileRead1747('block'+i,()=>blocker));
 const closed=c.azLotTileRead1747('closed',async()=>{called++;return {buffer:Buffer.from([1]),empty:false}},()=>false);
 const result=assert.rejects(closed,e=>e.code==='AZ_LOT_TILE_BUSY');
 const shared=c.azLotTileRead1747('shared',async()=>{called++;return {buffer:Buffer.from([1]),empty:false}},()=>false);
 const active=c.azLotTileRead1747('shared',async()=>{throw Error('duplicate')},()=>true);
 release({buffer:Buffer.from([1]),empty:false});
 await Promise.all(tasks);await result;assert.equal(await shared,await active);assert.equal(called,1);
});
