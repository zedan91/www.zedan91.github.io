const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/azobss-pabm-storefront.js'),'utf8');
const fn=source.slice(source.indexOf('async function proceedToPayment()'),source.indexOf('async function proceedAdminTestPayment()'));
function fixture({gate=true,resume=null,prior=null}={}){
 let release;const auth=new Promise(r=>release=r);const events=[],button={disabled:false},status={textContent:''};
 const window={azobssPaBmCheckoutGate1753:()=>gate,azobssPaBmCheckoutWait1753:v=>events.push('wait:'+v),azobssRememberPaBmPending1753:()=>events.push('remember'),azobssVerifyPaBmPending1753:()=>events.push('verify'),AZOBSSRenderWake:{wait:async()=>events.push('wake')},location:{href:''}};
 const ctx=vm.createContext({window,document:{getElementById:()=>status},paymentButton:button,requireLogin:()=>true,readCart:()=>[{amount:3}],getFreshCheckoutAuthToken:()=>auth,resumablePendingCheckout:()=>resume,savePaymentCartBackup:()=>{},ensureCheckoutBackend:async()=>events.push('capability'),postPaBmCheckoutWithAuthRetry:async()=>{events.push('post');return prior?{ok:false,status:409,json:async()=>prior}:{ok:true,json:async()=>({ok:true,orderId:'A',billCode:'B',paymentUrl:'https://toyyibpay.com/B'})}},checkoutPayload:x=>x,assertCheckoutResponse:()=>{},sessionStorage:{setItem(){}},localStorage:{setItem(){}},renderCart:()=>{events.push('render');button.disabled=false},alert:()=>events.push('alert')});
 vm.runInContext(fn,ctx);return {run:()=>ctx.proceedToPayment(),release,events,button,window,status};
}
test('fresh payment starts countdown synchronously before waiting for auth/backend and blocks double click',async()=>{
 const f=fixture(),p=f.run();assert.deepEqual(f.events,['wait:true']);assert.equal(f.button.disabled,true);
 await f.run();assert.deepEqual(f.events,['wait:true']);f.release('token');await p;
 assert.deepEqual(f.events,['wait:true','wake','capability','post','remember','wait:false','render']);
 assert.equal(f.window.location.href,'https://toyyibpay.com/B');
});
test('checkout gate refuses unresolved reference without starting checkout',async()=>{
 const f=fixture({gate:false});await f.run();assert.deepEqual(f.events,[]);
});
test('existing bill transfers timer ownership to verification without clearing it again',async()=>{
 const f=fixture({resume:{orderId:'A',billCode:'B'}}),p=f.run();f.release('token');await p;
 assert.deepEqual(f.events,['wait:true','remember','wait:false','verify','render']);
});
test('auth failure releases loading without posting checkout',async()=>{
 const f=fixture(),p=f.run();f.release('');await p;
 assert.deepEqual(f.events,['wait:true','alert','wait:false','render']);
});

test('v1779 checkout conflict immediately transfers to exact prior bill verification',async()=>{
 const f=fixture({prior:{ok:false,pendingRecoveryRequired:true,orderId:'A',billCode:'B'}});
 const p=f.run();f.release('token');await p;
 assert.deepEqual(f.events,['wait:true','wake','capability','post','remember','wait:false','verify','render']);
 assert.equal(f.window.location.href,'');
});
