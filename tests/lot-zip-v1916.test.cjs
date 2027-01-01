const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../deploy-server.js'),'utf8');
function named(s){const i=source.indexOf('function '+s+'(');return source.slice(i,source.indexOf('\n}',i)+2)}
const host='https://ebiz.jupem.gov.my';
function context(stubs={}){
 const c=vm.createContext({URL,AbortSignal,Buffer,lotReads1914:{zipDispatcher:()=>123},setTimeout(fn,ms){if(ms<60000)fn();return {unref(){}}},console,cleanLotProduct:String,cleanLotStateCode:String,AZOBSS_JUPEM_LOT_STATE_NAMES:{10:'SELANGOR'},azobssJupemBaseHeaders:o=>o,azobssWithJupemCartMutationLock:fn=>fn(),azobssIsTransientJupemError:()=>true,...stubs});
 vm.runInContext(named('lotEbizOptions1916')+named('azobssBufferIsZip')+source.slice(source.indexOf('function azobssLotDownloadUrl('),source.indexOf('function azobssLotTerminalJobStatus(')),c);
 return c;
}
test('only HTTPS eBiz, including redirect targets, can use the fixed ZIP transport',()=>{
 const c=context();
 for(const url of ['http://ebiz.jupem.gov.my','https://another.invalid','https://ebiz.jupem.gov.my:444','https://foo@ebiz.jupem.gov.my'])assert.throws(()=>c.lotEbizOptions1916(url,{}));
 assert.equal(c.lotEbizOptions1916(host+'/Home/LogMasuk',{}).dispatcher,123);
});
test('ZIP probe requires a PK signature and rejects HTML, redirects and HTTP errors',async()=>{
 for(const [status,type,body,ready] of [[200,'text/html','PK\x03\x04',false],[200,'application/zip','not a zip',false],[302,'application/zip','PK\x03\x04',false],[500,'application/zip','PK\x03\x04',false],[206,'application/zip','PK\x03\x04',true]]){
   const c=context({fetch:async(u,o)=>{assert.equal(o.dispatcher,123);assert.equal(o.redirect,'manual');assert.equal(o.headers.Range,'bytes=0-31');return new Response(body,{status,headers:{'Content-Type':type}})}});
   assert.equal((await c.azobssProbeJupemLotDirectZip(host+'/example')).ready,ready);
 }
});
test('resume after unavailable login and delayed ZIP: one accepted registration even without visible row',async()=>{
 let attempts=0,probes=0;
 const c=context({azobssRegisterJupemLotUnlocked:async()=>{if(++attempts===1)throw Error('fetch failed');return {registered:true,added:null}},fetch:async()=>new Response(++probes>3?'PK\x03\x04':'waiting')});
 const check=()=>c.azobssEnsureJupemLotDirectReady('1','10','fixture',{knownJobStatus:'esriJobSucceeded'});
 await assert.rejects(check(),e=>e.zipStep==='registration');
 await assert.rejects(check(),e=>e.zipStep==='zip_publish');
 const all=await Promise.all([check(),check(),check()]);
 assert(all.every(r=>r.ready&&r.probe.isZip));assert.equal(attempts,2);assert.equal(probes,4);
});
