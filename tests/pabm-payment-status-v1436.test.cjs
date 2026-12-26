const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{spawnSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'assets/js/azobss-global-auth.js'),'utf8');
const runtime=source.slice(source.indexOf('// AZOBSS v1436:'),source.indexOf('// AZOBSS 1055: PA/BM payment recovery'));
const response=(data,ok=true)=>({ok,json:async()=>({ok:true,version:1753,orderId:'order-A',billCode:'bill-A',state:data.paid?'paid':'unknown',verified:data.paid===true,...data})});
const flush=()=>new Promise(setImmediate);
function fixture(options={}){
 let now=1000000,pending={orderId:'order-A',billCode:'bill-A'},reader=options.fetch||(()=>response({paid:true}));
 const timers=new Map(),events=[],calls=[],consumed=new Set();let timerId=0,clears=0,resets=0;const attrs=new Map(),docHandlers={};let cart=[{productType:'PA',itemCode:'123',negeri:'SELANGOR',amount:3}];
 const elements={};for(const id of ['paBmToyyibStatus','payPaBmToyyibButton','paBmPaidPurchasesLink','paBmVerifyAgainButton','paBmCloseBill1754'])elements[id]={dataset:{},hidden:id.includes('Link')||id.includes('Again'),textContent:'',handlers:{},setAttribute(k,v){attrs.set(k,v)},removeAttribute(k){attrs.delete(k)},addEventListener(type,fn){this.handlers[type]=fn;}};
 const window={confirm:()=>true,location:{pathname:'/PA-BM/',search:options.search||'',href:'https://example.org/PA-BM/'},listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},dispatchEvent(event){events.push(event);this.listeners[event.type]?.(event);}};
 window.azobssPaBmStoreCart={read(){return cart},clearPaymentBackup(){},render(){elements.payPaBmToyyibButton.disabled=!cart.length;window.azobssRenderPaBmPaidStatus1436?.();}};window.azobssPaBmCartCore={read:()=>cart,write:rows=>{cart=rows;}};
 const context=vm.createContext({window,document:{getElementById:id=>elements[id]||null,addEventListener(type,fn){docHandlers[type]=fn;}},location:window.location,URL,URLSearchParams,AbortController,Set,Promise,
  Date:class extends Date{static now(){return now;}},console:{warn(){}},CustomEvent:class{constructor(type,props){this.type=type;this.detail=props.detail;}},
  setTimeout(fn,ms){const id=++timerId;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);},setInterval(fn,ms){const id=++timerId;timers.set(id,{fn,ms,interval:true});return id;},clearInterval(id){timers.delete(id);},
  fetch:async(url,opts)=>{calls.push({url,opts});return reader(url,opts);},
  auth:{currentUser:{uid:'user-A',getIdToken:async()=> 'firebase-test-token'}},azobssSavePaBmPendingReturn:(o,b)=>{pending={orderId:o,billCode:b}},sessionStorage:{setItem(){}},azobssPaBmReturnKey:(o,b)=>o||b,
  azobssReadPaBmPendingReturn:()=>({...pending}),azobssClearPaBmPendingReturn(){pending={orderId:'',billCode:''};},
  azobssMarkPaBmReturnConsumed:key=>consumed.add(key),azobssPaBmReturnConsumed:key=>consumed.has(key),
  azobssCleanPaBmPaymentReturnUrl(){window.location.search='';},azobssGetBackendBaseUrl:()=>'https://backend.example.org',
  azobssHardClearPaBmCartAfterPaid1371(){clears++;return options.clear?options.clear():Promise.resolve();},
  azobssResetCurrentPurchaseTotalAfterPaid(){resets++;return options.reset?options.reset():Promise.resolve();},
  azobssSchedulePurchaseRecordsRefresh(){},startAzobssPurchaseRealtimeSync(){},azobssShowPaBmPaymentSuccessPopup(){},
  azobssSchedulePaBmReturnCheck(delay){timers.set('retry',{ms:delay});},azobssRecoverPaBmPaymentFromServer1055:async()=>null,
  MutationObserver:class{observe(){}}
 });
 vm.runInContext(runtime,context);
 return {context,window,elements,events,calls,timers,consumed,check:(force=false)=>context.azobssCheckPaBmToyyibReturn(force),attrs,docHandlers,setCart:rows=>cart=rows,complete:(o='order-A',b='bill-A')=>context.azobssPaBmCompletePaid1436(o,b,'test-verified'),setFetch:fn=>reader=fn,setPending:v=>pending=v,pending:()=>pending,advance:ms=>now+=ms,clears:()=>clears,resets:()=>resets};
}
test('verified paid UI completes immediately while cloud cleanup never settles',{timeout:1000},async()=>{
 const f=fixture({clear:()=>new Promise(()=>{}),reset:()=>new Promise(()=>{})});await f.check();
 assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'paid');assert.match(f.elements.paBmToyyibStatus.textContent,/Tidak perlu bayar semula/);
 assert.equal(f.elements.payPaBmToyyibButton.disabled,true);assert.equal(f.elements.paBmPaidPurchasesLink.hidden,false);assert.equal(f.elements.paBmVerifyAgainButton.hidden,true);
 assert.equal(f.window.__azobssPaBmReturnCheckActive,false);assert.equal(f.timers.has('retry'),false);assert.equal(f.clears(),1);assert.equal(f.resets(),1);
});
test('rejected cleanup and legacy idle reset cannot downgrade a confirmed payment',async()=>{
 const f=fixture({clear:()=>Promise.reject(Error('cloud offline')),reset:()=>Promise.reject(Error('record refresh'))});await f.check();await flush();
 f.context.azobssResetPaBmPaymentStatusIfIdle(true);
 assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'paid');assert.equal(f.timers.has('retry'),false);
 assert.equal(f.events.filter(e=>e.type==='azobss:pabm-payment-unpaid').length,0);
});
test('paid recovery wins over a late failed verification request',async()=>{
 let reject;const f=fixture({fetch:()=>new Promise((_,r)=>reject=r)});const request=f.check();await flush();
 f.complete();reject(Error('late network failure'));await request;
 assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'paid');assert.equal(f.timers.has('retry'),false);assert.equal(f.clears(),1);
});
test('late response for checkout A cannot clear or change checkout B',async()=>{
 let resolve;const f=fixture({fetch:()=>new Promise(r=>resolve=r)});const request=f.check();await flush();
 f.setPending({orderId:'order-B',billCode:'bill-B'});f.context.azobssPaBmBeginView1436('order-B','bill-B');f.context.azobssPaBmVerificationMessage1436('Checking B','checking');
 resolve(response({paid:true}));await request;assert.equal(f.clears(),0);assert.equal(f.elements.paBmToyyibStatus.textContent,'Checking B');assert.equal(f.pending().orderId,'order-B');
});
test('unknown status ends automatic checking and keeps references',async()=>{
 const f=fixture({fetch:()=>response({paid:false,status:'pending'})});await f.check();f.timers.delete('retry');f.advance(121000);await f.check();
 assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'delayed');assert.equal(f.elements.paBmVerifyAgainButton.hidden,false);assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
 assert.equal(f.elements.payPaBmToyyibButton.textContent,'Semak Status Bayaran');
 assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
 assert.equal(f.pending().orderId,'order-A');assert.equal(f.consumed.size,0);assert.equal(f.timers.has('retry'),false);assert.equal(f.events.length,0);
});
test('legacy cart renders preserve a clickable status-only action while delayed',async()=>{
 const f=fixture({fetch:()=>response({paid:false,status:'pending'})});await f.check();
 for(const advance of [0,121000]){
  f.advance(advance);if(advance)await f.check();
  f.elements.payPaBmToyyibButton.disabled=false;
  f.window.dispatchEvent({type:'azobss:pabm-cart-core-rendered',detail:{count:1}});
  assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
  assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
 }
});
test('unresponsive fetch is aborted after 30 seconds and remains an unknown payment',async()=>{
 const f=fixture({fetch:(_,opts)=>new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('aborted'))))});
 const request=f.check();await flush();const deadline=[...f.timers.values()].find(t=>t.ms===30000);assert.ok(deadline);
 f.advance(121000);deadline.fn();await request;
 assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'delayed');assert.equal(f.pending().orderId,'order-A');assert.equal(f.clears(),0);assert.equal(f.events.length,0);
});
test('HTTP failure or a success-looking callback URL alone cannot mark paid',async()=>{
 const f=fixture({search:'?status_id=1&payment=return',fetch:()=>response({paid:true},false)});await f.check();assert.equal(f.clears(),0);assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'delayed');
 const pending=fixture({search:'?status_id=1',fetch:()=>response({paid:false,status:'pending'})});await pending.check();assert.equal(pending.clears(),0);
});
test('verified closed bill restores checkout while trusted paid takes priority',async()=>{
 const f=fixture({fetch:()=>response({paid:false,state:'closed'})});await f.check();assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'failed');assert.equal(f.elements.payPaBmToyyibButton.disabled,false);assert.equal(f.clears(),0);
 assert.equal(f.events.filter(e=>e.type==='azobss:pabm-payment-unpaid').length,1);
 const paid=fixture({search:'?status_id=3',fetch:()=>response({paid:true})});await paid.check();assert.equal(paid.elements.paBmToyyibStatus.dataset.paymentState,'paid');
});
test('duplicate confirmation is idempotent and cannot erase a deliberate new cart',async()=>{
 const f=fixture();await f.check();f.complete();assert.equal(f.clears(),1);
 f.window.dispatchEvent({type:'azobss:pabm-cart-core-rendered',detail:{count:0}});f.window.dispatchEvent({type:'azobss:pabm-cart-updated',detail:{count:1}});
 assert.equal(f.elements.payPaBmToyyibButton.disabled,false);f.complete();assert.equal(f.clears(),1);assert.notEqual(f.elements.paBmToyyibStatus.dataset.paymentState,'paid');
});
test('manual retry only verifies the retained order and then displays success',async()=>{
 const f=fixture({fetch:()=>response({status:'pending'})});await f.check();f.advance(121000);await f.check();f.setFetch(()=>response({paid:true}));
 f.elements.paBmVerifyAgainButton.handlers.click();await flush();assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'paid');
 assert.ok(f.calls.every(c=>c.url.includes('/api/pa-bm/payment-status-v1753?')));assert.ok(f.calls.every(c=>(!c.opts.method||c.opts.method==='GET') && c.opts.headers.Authorization==='Bearer firebase-test-token'));
});
test('complete production modules parse, including the pre-existing mixed ?? / && regression',()=>{
 for(const file of ['azobss-global-auth.js','azobss-pabm-storefront.js']){
  const checked=spawnSync(process.execPath,['--check',path.join(root,'assets/js',file)],{encoding:'utf8'});assert.equal(checked.status,0,checked.stderr);
 }
});

function serverSnapshot(row,metadata={fromCache:false,hasPendingWrites:false},itemMetadata={hasPendingWrites:false}){
 return {metadata,forEach(fn){fn({data:()=>row,metadata:itemMetadata});}};
}
const paidRow=()=>({uid:'user-A',orderId:'order-A',billCode:'bill-A',status:'paid',paidAtMs:900000});
test('server paid snapshot clears the cart immediately while HTTP verification is stalled',async()=>{
 const f=fixture({fetch:(_,opts)=>new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('aborted'))))});
 const request=f.check();await flush();
 assert.equal(f.context.azobssPaBmAcceptServerSnapshot1437(serverSnapshot(paidRow())),true);
 assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'paid');assert.equal(f.clears(),1);
 await request;assert.equal(f.window.__azobssPaBmReturnCheckActive,false);assert.equal(f.timers.has('retry'),false);
});
test('cached, local-write, pending, mismatched and other-customer snapshots cannot confirm payment',async()=>{
 const cases=[
  serverSnapshot(paidRow(),{fromCache:true,hasPendingWrites:false}),
  serverSnapshot(paidRow(),{fromCache:false,hasPendingWrites:true}),
  serverSnapshot(paidRow(),undefined,{hasPendingWrites:true}),
  serverSnapshot({...paidRow(),status:'pending'}),serverSnapshot({...paidRow(),paidAtMs:0}),
  serverSnapshot({...paidRow(),orderId:'other-order'}),serverSnapshot({...paidRow(),billCode:'other-bill'}),
  serverSnapshot({...paidRow(),uid:'other-user'}),serverSnapshot(paidRow(),{})
 ];
 for(const snapshot of cases){const f=fixture({fetch:()=>response({status:'pending'})});await f.check();
  assert.equal(f.context.azobssPaBmAcceptServerSnapshot1437(snapshot),false);assert.equal(f.clears(),0);}
});
test('a server snapshot received before return verification avoids a redundant HTTP wait',async()=>{
 const f=fixture({fetch:()=>{throw Error('should not request');}});
 f.context.azobssPaBmAcceptServerSnapshot1437(serverSnapshot(paidRow()));await f.check();
 assert.equal(f.clears(),1);assert.equal(f.calls.length,0);
});
test('a snapshot retained from a previous signed-in user cannot clear the new user cart',async()=>{
 const f=fixture({fetch:()=>response({status:'pending'})});
 f.context.azobssPaBmAcceptServerSnapshot1437(serverSnapshot(paidRow()));f.context.auth.currentUser.uid='user-B';
 await f.check();assert.equal(f.clears(),0);assert.equal(f.calls.length,1);
});
test('an already-consumed return cannot clear a new cart after page reload',async()=>{
 const f=fixture();f.consumed.add('order-A');
 f.context.azobssPaBmAcceptServerSnapshot1437(serverSnapshot(paidRow()));await f.check();
 assert.equal(f.clears(),0);assert.equal(f.calls.length,0);
});
test('purchase link stays on PA/BM despite the root base URL and focuses the list',()=>{
 const html=fs.readFileSync(path.join(root,'PA-BM/index.html'),'utf8');
 const base=html.match(/<base href="([^"]+)"/)[1],href=html.match(/id="paBmPaidPurchasesLink" href="([^"]+)"/)[1];
 const resolved=new URL(href,new URL(base,'https://www.azobss.com/PA-BM/'));
 assert.equal(resolved.pathname,'/PA-BM/');assert.equal(resolved.hash,'#userPaPurchasePanel');
 const f=fixture();let prevented=false,scrolled=false,focused=false;
 f.elements.userPaPurchasePanel={scrollIntoView(){scrolled=true;},setAttribute(){},focus(){focused=true;}};
 f.elements.paBmPaidPurchasesLink.handlers.click({preventDefault(){prevented=true;}});
 assert.ok(prevented&&scrolled&&focused);
});

const unpaidRows=[{productType:'PA',itemCode:'123',negeri:'SELANGOR',amount:3}];
test('verified unpaid open bill permits resuming the original exact bill, not creating a new one',async()=>{
 const f=fixture({fetch:url=>response({state:'resume',paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows,billPageChecked:url.includes('checkBill=1')})});
 await f.check();assert.equal(f.elements.payPaBmToyyibButton.textContent,'Sambung Pembayaran');assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
 assert.equal(f.pending().orderId,'order-A');assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
 let stopped=0;f.docHandlers.click({target:{closest:()=>true},preventDefault(){},stopImmediatePropagation(){stopped++;}});
 await flush();assert.equal(stopped,1);assert.equal(f.window.location.href,'https://toyyibpay.com/bill-A');
});
test('unsafe URL or different cart does not allow resuming old bill',async()=>{
 const bad=fixture({fetch:()=>response({state:'resume',paymentUrl:'https://toyyibpay.com.evil.org/bill-A',items:unpaidRows})});
 await bad.check();assert.equal(bad.elements.payPaBmToyyibButton.disabled,false);assert.equal(bad.elements.paBmVerifyAgainButton.hidden,false);
 const different=fixture({fetch:()=>response({state:'resume',paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows})});
 different.setCart([{productType:'PA',itemCode:'321',negeri:'SELANGOR',amount:3}]);await different.check();
 assert.equal(different.elements.payPaBmToyyibButton.disabled,false);assert.equal(different.window.azobssPaBmCheckoutGate1753(),false);
});
test('countdown belongs to current button, counts down 10s, and spinner persists until result',async()=>{
 let resolve;const f=fixture({fetch:()=>new Promise(r=>resolve=r)});const request=f.check();await flush();
 assert.equal(f.attrs.get('data-az-pay-count1752'),'(10s)');
 f.advance(3000);f.context.azobssPaBmRefreshStatus1436();assert.equal(f.attrs.get('data-az-pay-count1752'),'(7s)');
 f.advance(7000);f.context.azobssPaBmRefreshStatus1436();assert.equal(f.attrs.get('data-az-pay-count1752'),'');assert.equal(f.attrs.get('data-az-pay-wait1752'),'1');
 resolve(response({state:'unknown'}));await request;assert.equal(f.attrs.has('data-az-pay-wait1752'),false);assert.equal(f.elements.paBmVerifyAgainButton.hidden,false);
});
test('focus-like repeated checks do not restart after unknown; explicit retry does',async()=>{
 const f=fixture({fetch:()=>response({state:'unknown'})});await f.check();await f.check();await f.check();assert.equal(f.calls.length,1);
 await f.check(true);assert.equal(f.calls.length,2);assert.equal(f.pending().billCode,'bill-A');
});
test('untrusted cancellation in return URL cannot release pending checkout',async()=>{
 const f=fixture({search:'?status_id=3',fetch:()=>response({state:'unknown'})});await f.check();
 assert.equal(f.elements.payPaBmToyyibButton.disabled,false);assert.equal(f.pending().billCode,'bill-A');assert.equal(f.consumed.size,0);
});
test('fresh checkout waits without clearing current cart on countdown completion',()=>{
 const f=fixture();f.window.azobssPaBmCheckoutWait1753(true);assert.equal(f.attrs.get('data-az-pay-count1752'),'(10s)');
 f.advance(11000);f.context.azobssPaBmRefreshStatus1436();assert.equal(f.attrs.get('data-az-pay-wait1752'),'1');
 f.window.azobssPaBmCheckoutWait1753(false);assert.equal(f.attrs.has('data-az-pay-wait1752'),false);
});

const backend=fs.readFileSync(path.join(root,'deploy-server.js'),'utf8');
const classifier=backend.slice(backend.indexOf('function azToyyibIsPaymentStatusField'),backend.indexOf('async function azVerifyToyyibPaidTransaction'));
const backendContext=vm.createContext({String,Array});
vm.runInContext(classifier,backendContext);
const classify=(rows)=>backendContext.azPaBmClassifyToyyib1753(rows,'bill-A').state;
test('gateway classifier refuses ambiguous or pending data, preserves failed attempts as same-bill unpaid',()=>{
 assert.equal(classify([]),'unpaid');assert.equal(classify([{billpaymentStatus:'3'}]),'unpaid');
 assert.equal(classify([{billpaymentStatus:'2'}]),'unknown');assert.equal(classify([{status:'3'}]),'unknown');
 assert.equal(classify([{billpaymentStatus:'3'},{billpaymentStatus:'2'}]),'unknown');
 assert.equal(classify([{billpaymentStatus:'1',billCode:'wrong'}]),'unknown');assert.equal(classify({error:'timeout'}),'unknown');
 assert.equal(classify([{billpaymentStatus:'3'},{billpaymentStatus:'1'}]),'paid');
});
test('exact recovery endpoint requires authenticated owner and exact supplied order references',()=>{
 assert.match(backend,/pathname === "\/api\/pa-bm\/payment-status-v1753"/);
 assert.match(backend,/azPaBmFindStatusOrder1845\(orderId,billCode,String\(identity\.uid\)\)/);
 assert.match(backend,/priorBill1753/);
});

test('changed cart offers explicit cancellation and only a confirmed closed response releases checkout',async()=>{
 const f=fixture({fetch:()=>response({state:'resume',revision:1754,canClose:true,paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows})});
 f.setCart([{productType:'BM',itemCode:'B 0210',negeri:'SELANGOR',amount:3}]);
 await f.check();assert.equal(f.elements.payPaBmToyyibButton.disabled,false);assert.equal(f.elements.paBmCloseBill1754.hidden,false);
 f.setFetch((url,opts)=>{assert.equal(opts.method,'POST');return response({state:'closed',revision:1754});});
 f.elements.paBmCloseBill1754.handlers.click();await flush();assert.equal(f.elements.payPaBmToyyibButton.textContent,'Teruskan Pembayaran');assert.equal(f.elements.payPaBmToyyibButton.disabled,false);assert.equal(f.clears(),0);assert.equal(f.pending().orderId,'');
});
test('failed cancellation keeps original reference and refuses new payment',async()=>{
 const f=fixture({fetch:()=>response({state:'resume',canClose:true,paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows})});await f.check();
 f.setFetch(()=>response({state:'unknown',revision:1754,reason:'gateway_not_closed'}));
 f.elements.paBmCloseBill1754.handlers.click();await flush();
 assert.equal(f.elements.payPaBmToyyibButton.disabled,false);assert.equal(f.pending().orderId,'order-A');assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
});
test('404 is diagnosed without clearing an unresolved payment',async()=>{
 const f=fixture({fetch:()=>({ok:false,status:404,json:async()=>({reason:'reference_not_found'})})});await f.check();
 assert.match(f.elements.paBmToyyibStatus.textContent,/REF-404/);assert.equal(f.pending().orderId,'order-A');assert.equal(f.clears(),0);
});
test('an old unmatched callback falls back to the retained order without creating a bill',async()=>{
 const f=fixture({search:'?payment=return&orderId=old-order',fetch:(url,opts)=>{
  assert.equal(opts.method,'GET');
  return new URL(url).searchParams.get('orderId')==='old-order'
   ?{ok:false,status:404,json:async()=>({reason:'reference_not_found'})}
   :response({state:'resume',revision:1755,canClose:true,paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows});
 }});
 f.setCart(unpaidRows);await f.check();
 assert.equal(f.calls.length,2);assert.equal(f.window.location.search,'');
 assert.equal(f.pending().orderId,'order-A');assert.equal(f.elements.payPaBmToyyibButton.textContent,'Sambung Pembayaran');
 assert.equal(f.clears(),0);
});
test('a return for the same order retains the matching stored bill code',async()=>{
 const f=fixture({search:'?payment=return&orderId=order-A',fetch:(url)=>{
  assert.equal(new URL(url).searchParams.get('billCode'),'bill-A');
  return response({state:'unknown'});
 }});
 await f.check();assert.equal(f.calls.length,1);assert.equal(f.pending().billCode,'bill-A');
});
test('a confirmed inactive and unpaid missing reference releases checkout with the cart intact',async()=>{
 const f=fixture({fetch:()=>response({state:'closed',reason:'inactive_unpaid_reference',revision:1755})});
 f.setCart([{...unpaidRows[0],resumeBillCode:'bill-A',resumePaymentUrl:'https://toyyibpay.com/bill-A'}]);
 await f.check();
 assert.equal(f.window.azobssPaBmCheckoutGate1753(),true);
 assert.equal(f.elements.payPaBmToyyibButton.textContent,'Teruskan Pembayaran');
 assert.equal(f.window.azobssPaBmCartCore.read().length,1);
 assert.equal(f.window.azobssPaBmCartCore.read()[0].resumeBillCode,undefined);
 assert.equal(f.clears(),0);
});
const routeStart=backend.indexOf('    if (pathname === "/api/pa-bm/payment-status-v1753"');
const routeEnd=backend.indexOf('    if (pathname === "/api/verify-payment"',routeStart);
const routeSource=backend.slice(routeStart,routeEnd);
const referenceRecoverySource=backend.slice(backend.indexOf('async function azPaBmFindStatusOrder1845('),backend.indexOf('async function azVerifyToyyibPaidTransaction('));
function referenceRecoveryFixture({local=[],byOrder=null,byBill=null,availability='inactive',transaction='no-record',draft={orderId:'order-A',billCode:'bill-A'}}={}){
 const calls=[];
 const context=vm.createContext({
  readPremiumOrders:()=>local,getAzobssBackendDb:()=>({}),isPaBmPremiumOrder:()=>true,isPublicPaPremiumOrder:()=>false,
  azFindPremiumOrderPersistent:async ref=>ref.orderId?byOrder:byBill,
  azLoadPaBmCartDraft:async()=>draft,
  azPaBmCheckBillPage1797:async code=>{calls.push(['bill',code]);return availability;},
  azPaBmQueryTransactions1754:async code=>{calls.push(['transactions',code]);return {state:transaction};}
 });
 vm.runInContext(referenceRecoverySource,context);
 return {calls,lookup:context.azPaBmFindStatusOrder1845,recover:context.azPaBmClosedMissingReference1845};
}
test('status lookup verifies both references and the authenticated owner against durable records',async()=>{
 const order={orderId:'order-A',billCode:'bill-A',uid:'user-A'};
 const f=referenceRecoveryFixture({local:[{...order,billCode:'old-bill'}],byOrder:order});
 assert.equal((await f.lookup('order-A','bill-A','user-A')).order,order);
 for(const [id,bill,uid] of [['order-A','missing','user-A'],['order-A','bill-A','user-B']]){
  const result=await f.lookup(id,bill,uid);assert.equal(result.order,null);assert.equal(result.missing,false);
 }
});
test('a missing order can only release its exact owned draft after the provider confirms closure and no payment',async()=>{
 const f=referenceRecoveryFixture();
 assert.equal((await f.lookup('order-A','bill-A','user-A')).missing,true);
 assert.equal((await f.recover({uid:'user-A'},'order-A','')).billCode,'bill-A');
 assert.deepEqual(f.calls,[['bill','bill-A'],['transactions','bill-A']]);
 for(const options of [{availability:'active'},{transaction:'paid'},{transaction:'unknown'},{draft:null},{draft:{orderId:'order-B',billCode:'bill-B'}}]){
  const negative=referenceRecoveryFixture(options);
  assert.equal(await negative.recover({uid:'user-A'},'order-A','bill-A'),null);
 }
});
async function gatewayFixture({method='GET',queries=[{state:'no-record'}],inactive={status:'success',result:'Bill status changed to inactive'},persist=true,owner='user-A',age=0,checkBill=false,availability='active',autoClose=false,paidAtLock=false}={}){
 let order={orderId:'order-A',billCode:'bill-A',user:{uid:'user-A'},status:'pending',paymentMethod:'toyyibpay',createdAtMs:Date.now()-age,paBmItems:unpaidRows};
 let deactivations=0, persisted=0;
 const ctx=vm.createContext({console:{warn(){}},Date,AbortSignal,JSON,String,Number,Array,encodeURIComponent,
  pathname:'/api/pa-bm/payment-status-v1753',req:{method},res:{},parsed:{query:{orderId:'order-A',billCode:'bill-A',checkBill:checkBill?'1':'',autoClose:autoClose?'1':''}},
  send:(res,code,body)=>({code,...JSON.parse(body)}),azRateLimitOrSend:()=>false,azCommissionIdentityFromRequest:async()=>({uid:owner}),cleanPremiumText:x=>String(x),azPaBmFindStatusOrder1845:async()=>({order:owner===order.user.uid?order:null,missing:false}),
  azReloadPremiumOrder:async()=>order,azPaBmQueryTransactions1754:async()=>queries.shift()||{state:'unknown'},TOYYIB_SECRET_KEY:'mock',TOYYIB_BASE_URL:'https://toyyibpay.com',
  AZOBSS_PA_BM_RESUME_WINDOW_MS:30*60*1000,azPaBmCheckBillPage1797:async()=>availability,
  postToyyib:async(ep)=>{assert.equal(ep,'inactiveBill');deactivations++;return inactive;},azPersistPremiumOrder:async(o)=>{persisted++;return {ok:persist};},upsertPremiumOrder:o=>{order=o;return o;},azAutomaticCheckoutCreatedMs:o=>o.createdAtMs,
  azWithOrderFinalizeLock:async(o,fn)=>{if(paidAtLock)order={...order,status:'paid',toyyibVerifiedAt:'now'};return fn();},
  azToyyibTxReference:()=>'',azFinalizePaidOrderOnce:async(o)=>{order={...o,status:'paid',toyyibVerifiedAt:'now'};return order;}
 });
 const data=await vm.runInContext('(async()=>{'+routeSource+'})()',ctx);
 return {data,deactivations,persisted,order};
}
test('no-record text from public query can resume same bill but cannot create a replacement',async()=>{
 const out=await gatewayFixture();assert.equal(out.data.state,'resume');assert.equal(out.data.canClose,true);assert.equal(out.deactivations,0);assert.equal(out.persisted,0);
 assert.equal(backendContext.azPaBmNoTransactionsText1754('  No data found!  '),true);assert.equal(backendContext.azPaBmNoTransactionsText1754('[KEY-DID-NOT-EXIST]'),false);
});
test('explicit inactive response and recheck plus durable persistence release checkout',async()=>{
 const out=await gatewayFixture({method:'POST',queries:[{state:'no-record'},{state:'no-record'}]});
 assert.equal(out.data.state,'closed');assert.equal(out.deactivations,1);assert.equal(out.persisted,1);assert.equal(out.order.paBmGatewayClosed1754,true);
 const failed=await gatewayFixture({method:'POST',queries:[{state:'unpaid'},{state:'unpaid'}],persist:false});assert.equal(failed.data.state,'unknown');
});
test('pending refuses closure at gateway; wrong owner cannot deactivate; paid wins',async()=>{
 const pending=await gatewayFixture({method:'POST',queries:[{state:'unknown',reason:'gateway_pending'}],inactive:{status:'failed',result:'Bill has pending transaction process'}});assert.equal(pending.data.state,'unknown');assert.equal(pending.data.canClose,true);assert.equal(pending.deactivations,1);assert.equal(pending.persisted,0);
 const other=await gatewayFixture({method:'POST',owner:'other'});assert.equal(other.data.code,404);assert.equal(other.deactivations,0);
 const refused=await gatewayFixture({method:'POST',inactive:{status:'failed',result:'Bill has pending transaction process'}});assert.equal(refused.data.state,'unknown');assert.equal(refused.persisted,0);
 const paid=await gatewayFixture({method:'POST',queries:[{state:'unpaid'},{state:'paid',tx:{}}]});assert.equal(paid.data.state,'paid');assert.equal(paid.persisted,0);
});

test('v1755 pending read exposes cancellation without authorizing checkout',async()=>{
 const out=await gatewayFixture({queries:[{state:'unknown',reason:'gateway_pending'}]});
 assert.equal(out.data.revision,1755);assert.equal(out.data.canClose,true);assert.equal(out.data.state,'unknown');assert.equal(out.persisted,0);
 const f=fixture({fetch:()=>response({state:'unknown',revision:1755,reason:'gateway_pending',canClose:true})});
 await f.check();assert.equal(f.elements.paBmCloseBill1754.hidden,false);assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
 assert.match(f.elements.paBmToyyibStatus.textContent,/TP-PENDING/);assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
 f.setFetch(()=>response({state:'unknown',revision:1755,reason:'gateway_pending',canClose:true}));
 f.elements.paBmCloseBill1754.handlers.click();await flush();
 assert.equal(f.elements.paBmCloseBill1754.hidden,false);assert.equal(f.pending().billCode,'bill-A');
});
test('v1755 ambiguous initial query can only release after provider closes AND clean recheck',async()=>{
 const safe=await gatewayFixture({method:'POST',queries:[{state:'unknown'},{state:'no-record'}]});
 assert.equal(safe.data.state,'closed');assert.equal(safe.persisted,1);
 const unsafe=await gatewayFixture({method:'POST',queries:[{state:'unknown'},{state:'unknown',reason:'gateway_pending'}]});
 assert.equal(unsafe.data.state,'unknown');assert.equal(unsafe.data.canClose,true);assert.equal(unsafe.persisted,0);
});
test('v1755 classifier explicitly recognizes both pending status codes',()=>{
 for(const status of ['2','4'])assert.equal(backendContext.azPaBmClassifyToyyib1753([{billpaymentStatus:status}],'bill-A').reason,'gateway_pending');
 assert.equal(backendContext.azPaBmClassifyToyyib1753([{billpaymentStatus:'1',transactionStatus:'4'}],'bill-A').state,'unknown');
});
test('v1755 mismatched backend revision is visible',async()=>{
 const f=fixture({fetch:()=>response({state:'unknown',revision:1754,reason:'gateway_pending_or_unknown'})});await f.check();
 assert.match(f.elements.paBmToyyibStatus.textContent,/BACKEND-VERSION/);assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
});

test('v1756 cancellation pending gives explicit feedback and retains the original reference',async()=>{
 const f=fixture({fetch:()=>response({state:'unknown',revision:1755,reason:'gateway_pending',canClose:true})});
 await f.check();f.elements.paBmCloseBill1754.handlers.click();await flush();
 assert.match(f.elements.paBmToyyibStatus.textContent,/Pembatalan belum disahkan/);
 assert.match(f.elements.paBmToyyibStatus.textContent,/Tiada tempoh tunggu wajib/);
 assert.equal(f.pending().billCode,'bill-A');assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
});

test('v1779 primary pending action immediately rechecks existing bill and never creates a bill',async()=>{
 const f=fixture({fetch:()=>response({state:'unknown',revision:1755,reason:'gateway_pending',canClose:true})});
 await f.check();
 assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
 assert.equal(f.elements.payPaBmToyyibButton.textContent,'Semak Status Bayaran');
 assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
 f.setFetch(()=>response({state:'resume',revision:1755,canClose:true,paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows}));
 let stopped=0;f.docHandlers.click({target:{closest:()=>true},preventDefault(){},stopImmediatePropagation(){stopped++;}});
 await flush();assert.equal(stopped,1);assert.equal(f.calls.length,2);
 assert.equal(f.elements.payPaBmToyyibButton.textContent,'Sambung Pembayaran');
 assert.equal(f.calls.every(c=>c.opts.method==='GET'),true);
});
test('v1779 bounded automatic GET checks recover pending without auto-cancel',async()=>{
 const f=fixture({fetch:()=>response({state:'unknown',revision:1755,reason:'gateway_pending',canClose:true})});
 await f.check();
 for(const ms of [15000,30000,45000,60000]){
  const entry=[...f.timers.entries()].find(([id,t])=>t.ms===ms);assert.ok(entry);
  f.timers.delete(entry[0]);f.advance(ms);entry[1].fn();await flush();
 }
 assert.equal(f.calls.length,5);
 assert.equal(f.calls.every(c=>c.opts.method==='GET'),true);
 assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
 assert.equal(f.pending().billCode,'bill-A');assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
 assert.equal([...f.timers.values()].some(t=>[15000,30000,45000,60000].includes(t.ms)),false);
});
test('v1779 hanging Firebase token releases busy state at deadline',async()=>{
 const f=fixture();f.context.auth.currentUser.getIdToken=()=>new Promise(()=>{});
 const pending=f.check();await flush();
 const deadline=[...f.timers.values()].find(t=>t.ms===30000);assert.ok(deadline);
 deadline.fn();await pending;
 assert.equal(f.window.__azobssPaBmReturnCheckActive,false);
 assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
 assert.equal(f.pending().billCode,'bill-A');assert.equal(f.calls.length,0);
 assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
});
test('v1779 pending automatically resolves paid with retained references',async()=>{
 const f=fixture({fetch:()=>response({state:'unknown',revision:1755,reason:'gateway_pending',canClose:true})});
 await f.check();const entry=[...f.timers.entries()].find(([id,t])=>t.ms===15000);assert.ok(entry);
 f.setFetch(()=>response({paid:true}));f.timers.delete(entry[0]);entry[1].fn();await flush();
 assert.equal(f.elements.paBmToyyibStatus.dataset.paymentState,'paid');assert.equal(f.clears(),1);
 assert.equal(f.pending().billCode,'');assert.equal(f.calls.length,2);
});
test('v1779 cancellation refusal stays pending; manual retry needs no artificial cooldown',async()=>{
 const f=fixture({fetch:()=>response({state:'unknown',revision:1755,reason:'gateway_pending',canClose:true})});
 await f.check();f.elements.paBmCloseBill1754.handlers.click();await flush();
 assert.equal(f.elements.payPaBmToyyibButton.disabled,false);
 assert.equal(f.elements.paBmCloseBill1754.disabled,false);
 f.setFetch(()=>response({state:'closed',revision:1755}));
 f.elements.paBmCloseBill1754.handlers.click();await flush();
 assert.equal(f.elements.payPaBmToyyibButton.textContent,'Teruskan Pembayaran');
 assert.equal(f.pending().billCode,'');assert.equal(f.window.azobssPaBmCheckoutGate1753(),true);
 assert.deepEqual(f.calls.map(c=>c.opts.method),['GET','POST','POST']);
});

test('v1796 status 4 with an explicitly empty channel resumes only the original bill',async()=>{
 const abandoned={billpaymentStatus:'4',billpaymentChannel:'',billStatus:'0',billpaymentInvoiceNo:'test-invoice'};
 assert.equal(classify([abandoned]),'awaiting-channel');
 assert.equal(classify([abandoned,{billpaymentStatus:'2'}]),'unknown');
 assert.equal(classify([{...abandoned,billpaymentChannel:'FPX B2C'}]),'unknown');
 assert.equal(classify([{...abandoned,billpaymentStatus:'2'}]),'unknown');
 assert.equal(classify([abandoned,{billpaymentStatus:'1'}]),'paid');
 const result=await gatewayFixture({queries:[{state:'awaiting-channel'}]});
 assert.equal(result.data.state,'resume');assert.equal(result.data.awaitingChannel,true);
 assert.equal(result.data.paymentUrl,'https://toyyibpay.com/bill-A');
 assert.equal(result.deactivations,0);assert.equal(result.persisted,0);
 const f=fixture({fetch:url=>response({...result.data,billPageChecked:url.includes('checkBill=1')})});
 await f.check();assert.equal(f.elements.payPaBmToyyibButton.textContent,'Sambung Pembayaran');
 assert.equal(f.elements.paBmPaidPurchasesLink.hidden,true);assert.equal(f.elements.paBmCloseBill1754.hidden,false);
 assert.equal(f.elements.paBmVerifyAgainButton.hidden,true);
 assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);assert.equal(f.calls.length,1);
 f.advance(31000);
 f.docHandlers.click({target:{closest:()=>true},preventDefault(){},stopImmediatePropagation(){}});
 await flush();assert.equal(f.window.location.href,'https://toyyibpay.com/bill-A');
 assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.opts.method==='GET'));
});

test('v1796 an abandoned bill can be replaced only after the gateway confirms deactivation',async()=>{
 const success=await gatewayFixture({method:'POST',queries:[{state:'awaiting-channel'},{state:'awaiting-channel'}]});
 assert.equal(success.data.state,'closed');assert.equal(success.persisted,1);
 const refused=await gatewayFixture({method:'POST',queries:[{state:'awaiting-channel'}],inactive:{status:'failed',result:'Bill has pending transaction process'}});
 assert.equal(refused.data.state,'unknown');assert.equal(refused.persisted,0);
 const raced=await gatewayFixture({method:'POST',queries:[{state:'awaiting-channel'},{state:'unknown',reason:'gateway_pending'}]});
 assert.equal(raced.data.state,'unknown');assert.equal(raced.persisted,0);
});

test('v1797 old unpaid bills and inactive recent bills require confirmed cancellation',async()=>{
 const old=await gatewayFixture({age:31*60*1000,queries:[{state:'awaiting-channel'}]});
 assert.equal(old.data.state,'cancel');assert.equal(old.data.reason,'bill_resume_expired');assert.equal(old.deactivations,0);
 const inactive=await gatewayFixture({checkBill:true,availability:'inactive',queries:[{state:'awaiting-channel'}]});
 assert.equal(inactive.data.state,'cancel');assert.equal(inactive.data.reason,'bill_inactive');assert.equal(inactive.persisted,0);
 const active=await gatewayFixture({checkBill:true,availability:'active'});
 assert.equal(active.data.state,'resume');assert.equal(active.data.billPageChecked,true);
 const unavailable=await gatewayFixture({checkBill:true,availability:'unknown'});
 assert.equal(unavailable.data.state,'unknown');assert.equal(unavailable.data.reason,'gateway_bill_unavailable');
 const pending=await gatewayFixture({age:31*60*1000,queries:[{state:'unknown',reason:'gateway_pending'}]});
 assert.equal(pending.data.state,'unknown');assert.equal(pending.persisted,0);
});

test('v1797 active bill becomes inactive on click, then primary cancellation restores checkout',async()=>{
 const f=fixture({fetch:()=>response({state:'resume',paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows,canClose:true})});
 await f.check();assert.equal(f.elements.paBmVerifyAgainButton.hidden,true);
 f.setFetch(url=>{assert.match(url,/checkBill=1/);return response({state:'cancel',reason:'bill_inactive',canClose:true});});
 const click=()=>f.docHandlers.click({target:{closest:()=>true},preventDefault(){},stopImmediatePropagation(){}});
 click();await flush();assert.equal(f.window.location.href,'https://example.org/PA-BM/');
 assert.equal(f.elements.payPaBmToyyibButton.textContent,'Batalkan Bil Asal');
 assert.equal(f.elements.paBmCloseBill1754.hidden,true);assert.equal(f.elements.paBmVerifyAgainButton.hidden,true);
 assert.equal(f.window.azobssPaBmCheckoutGate1753(),false);
 f.setFetch((url,opts)=>{assert.equal(opts.method,'POST');return response({state:'closed'});});
 click();await flush();assert.equal(f.elements.payPaBmToyyibButton.textContent,'Teruskan Pembayaran');
 assert.equal(f.window.azobssPaBmCheckoutGate1753(),true);assert.equal(f.clears(),0);
});

test('v1797 bill-page check accepts only a recognized active or inactive HTML response',async()=>{
 backendContext.TOYYIB_BASE_URL='https://toyyibpay.com';backendContext.AbortSignal=AbortSignal;
 const check=async(html,ok=true)=>{backendContext.fetch=async (url,opts)=>{assert.equal(url,'https://toyyibpay.com/bill-A');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');return {ok,headers:{get:()=> 'text/html'},text:async()=>html};};return backendContext.azPaBmCheckBillPage1797('bill-A');};
 assert.equal(await check('<b> This bill is inactive </b>'),'inactive');
 assert.equal(await check('<h2>Select payment method</h2><button>Online Banking</button>'),'active');
 assert.equal(await check('<h2>Maintenance</h2>'),'unknown');
 assert.equal(await check('<b> This bill is inactive </b>',false),'unknown');
});

test('v1798 automatic closure requires independently checked expiry and unambiguous unpaid status',async()=>{
 const expired=await gatewayFixture({age:31*60*1000,queries:[{state:'awaiting-channel'}]});
 assert.equal(expired.data.autoCloseAllowed,true);assert.equal(expired.deactivations,0);
 const fresh=await gatewayFixture({method:'POST',autoClose:true,queries:[{state:'awaiting-channel'}]});
 assert.equal(fresh.data.reason,'auto_close_not_eligible');assert.equal(fresh.deactivations,0);
 const active=await gatewayFixture({method:'POST',autoClose:true,checkBill:true,availability:'active'});
 assert.equal(active.data.reason,'auto_close_not_eligible');assert.equal(active.deactivations,0);
 const pending=await gatewayFixture({method:'POST',autoClose:true,age:31*60*1000,queries:[{state:'unknown',reason:'gateway_pending'}]});
 assert.equal(pending.data.reason,'gateway_pending');assert.equal(pending.deactivations,0);
 const old=await gatewayFixture({method:'POST',autoClose:true,age:31*60*1000,queries:[{state:'awaiting-channel'},{state:'awaiting-channel'}]});
 assert.equal(old.data.state,'closed');assert.equal(old.deactivations,1);assert.equal(old.persisted,1);
 const inactive=await gatewayFixture({method:'POST',autoClose:true,checkBill:true,availability:'inactive',queries:[{state:'no-record'},{state:'no-record'}]});
 assert.equal(inactive.data.state,'closed');assert.equal(inactive.persisted,1);
 const refused=await gatewayFixture({method:'POST',autoClose:true,age:31*60*1000,inactive:{status:'failed',result:'Bill has pending transaction process'}});
 assert.equal(refused.data.reason,'gateway_pending');assert.equal(refused.persisted,0);
 const paidRace=await gatewayFixture({method:'POST',autoClose:true,age:31*60*1000,queries:[{state:'no-record'},{state:'no-record'}],paidAtLock:true});
 assert.equal(paidRace.data.state,'paid');assert.equal(paidRace.persisted,0);
});

test('v1798 expired bill closes automatically and checkout is enabled only after confirmation',async()=>{
 const f=fixture({fetch:(url,opts)=>opts.method==='POST'?response({state:'closed'}):response({state:'cancel',reason:'bill_resume_expired',canClose:true,autoCloseAllowed:true})});
 await f.check();assert.deepEqual(f.calls.map(c=>c.opts.method),['GET','POST']);assert.match(f.calls[1].url,/autoClose=1/);
 assert.equal(f.elements.payPaBmToyyibButton.textContent,'Teruskan Pembayaran');assert.equal(f.window.azobssPaBmCheckoutGate1753(),true);assert.equal(f.clears(),0);
 const refused=fixture({fetch:(url,opts)=>opts.method==='POST'?response({state:'unknown',revision:1755,reason:'gateway_pending',canClose:true}):response({state:'cancel',reason:'bill_resume_expired',canClose:true,autoCloseAllowed:true})});
 await refused.check();assert.equal(refused.window.azobssPaBmCheckoutGate1753(),false);assert.equal(refused.pending().billCode,'bill-A');
 await refused.check(true);assert.equal(refused.calls.filter(c=>c.opts.method==='POST').length,1);assert.equal(refused.elements.payPaBmToyyibButton.textContent,'Batalkan Bil Asal');
});

test('v1798 open checkout rechecks once when the server resume window expires',async()=>{
 const f=fixture({fetch:()=>response({state:'resume',revision:1755,canClose:true,paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows,resumeRemainingMs:1000})});
 await f.check();const timer=[...f.timers.entries()].find(([id,t])=>t.ms===1100);assert.ok(timer);
 f.setFetch((url,opts)=>opts.method==='POST'?response({state:'closed'}):response({state:'cancel',reason:'bill_resume_expired',canClose:true,autoCloseAllowed:true}));
 f.advance(1100);f.timers.delete(timer[0]);timer[1].fn();await flush();
 assert.deepEqual(f.calls.map(c=>c.opts.method),['GET','GET','POST']);assert.equal(f.elements.payPaBmToyyibButton.textContent,'Teruskan Pembayaran');
 assert.equal(f.timers.size,0);
});

test('v1798 early inactivation discovered on resume closes automatically without opening inactive page',async()=>{
 const f=fixture({fetch:(url,opts)=>opts.method==='POST'?response({state:'closed'}):url.includes('checkBill=1')?response({state:'cancel',reason:'bill_inactive',canClose:true,autoCloseAllowed:true}):response({state:'resume',paymentUrl:'https://toyyibpay.com/bill-A',items:unpaidRows,canClose:true})});
 await f.check();f.docHandlers.click({target:{closest:()=>true},preventDefault(){},stopImmediatePropagation(){}});await flush();
 assert.deepEqual(f.calls.map(c=>c.opts.method),['GET','GET','POST']);assert.match(f.calls[2].url,/autoClose=1&checkBill=1/);
 assert.equal(f.window.location.href,'https://example.org/PA-BM/');assert.equal(f.elements.payPaBmToyyibButton.textContent,'Teruskan Pembayaran');
});
