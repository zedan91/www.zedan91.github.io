const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'assets/js/azobss-checkout.js'),'utf8');
const pc=fs.readFileSync(path.join(root,'assets/js/azobss-pc-shop-v1487.js'),'utf8');
const css=fs.readFileSync(path.join(root,'assets/css/azobss-checkout.css'),'utf8');
const page=fs.readFileSync(path.join(root,'checkout/index.html'),'utf8');
function fixture(){
 let now=100000,interval=null,cleared=0;
 const clock={textContent:'',hidden:false},label={textContent:''};
 const panel={isConnected:true,attrs:{},querySelector(s){return s.includes('-label')?label:clock},setAttribute(k,v){this.attrs[k]=v}};
 const stage={firstElementChild:panel,innerHTML:''};
 const ctx=vm.createContext({Date:{now:()=>now},setInterval(fn){interval=fn;return 1},clearInterval(){interval=null;cleared++}});
 vm.runInContext(source.slice(source.indexOf('function startCheckoutProcessing('),source.indexOf('async function openTechCheckout(')),ctx);
 const stop=ctx.startCheckoutProcessing(stage);
 return {clock,label,panel,stage,stop,advance(ms){now+=ms;interval?.()},active:()=>!!interval,cleared:()=>cleared};
}
test('spinner, processing text and deadline-based countdown appear immediately',()=>{
 const f=fixture();
 assert.match(f.stage.innerHTML,/az-checkout-spinner/);
 assert.match(f.stage.innerHTML,/Processing checkout/);
 assert.match(f.stage.innerHTML,/>00:15<\/time>/);
 assert.match(f.stage.innerHTML,/Next status update in/);
 assert.equal(f.clock.textContent,'00:15');
 f.advance(1000);assert.equal(f.clock.textContent,'00:14');
 f.advance(13999);assert.equal(f.clock.textContent,'00:01');assert.equal(f.clock.hidden,false);
 assert.match(css,/animation:azCheckoutSpin/);
 assert.match(css,/prefers-reduced-motion/);
});
test('countdown never goes negative and explicitly identifies delayed processing',()=>{
 const f=fixture();f.advance(15000);
 assert.equal(f.clock.textContent,'00:00');assert.equal(f.clock.hidden,true);
 assert.match(f.label.textContent,/Still processing/);assert.notEqual(f.panel.attrs['aria-busy'],'false');assert.equal(f.active(),false);
});
test('a delayed timer tick skips straight to the status message',()=>{
 const f=fixture();f.advance(180000);assert.equal(f.clock.hidden,true);assert.equal(f.active(),false);
 assert.match(f.label.textContent,/automatically/);assert.doesNotMatch(f.stage.innerHTML,/03:00|maximum remaining/);
});
test('timer stops on settlement and on panel removal',()=>{
 const a=fixture();a.stop();assert.equal(a.active(),false);assert.equal(a.panel.attrs['aria-busy'],'false');
 const b=fixture();b.panel.isConnected=false;b.advance(1000);assert.equal(b.active(),false);
});
test('existing wake status is separate from main status and phase updates preserve timer',()=>{
 assert.match(pc,/querySelector\('\[data-checkout-wake-status\]'\)/);
 assert.match(pc,/pendingPhase\.textContent=/);
 assert.match(pc,/backendPhase\.textContent=/);
 assert.match(source,/finally\s*\{\s*stopProcessing\(\)/);
 assert.match(source,/data-checkout-reopen/);
 assert.match(source,/Your items are still in your cart/);
 for(const name of ['azobss-checkout.js','azobss-checkout.css','azobss-pc-shop-v1487.js']){
  const version=page.split(name+'?v=')[1]?.match(/^\d+/)?.[0];
  assert.ok(Number(version)>=1751,name);
 }
});

function shippingFixture({mobile=true,top=455,anchor=false,missing=false}={}){
 const style={getPropertyValue:k=>style[k],setProperty:(k,v)=>style[k]=v};
 const items={open:true,parentElement:{style,get offsetHeight(){return items.open?327:50}}};
 const shipping={contains:target=>target===radio,getBoundingClientRect:()=>{
   const y=top-(items.open||anchor?0:230)-scroll;
   return {top:y,bottom:y+160};
 }};
 let scroll=0;
 const radio={closest:()=>shipping};
 const stage={querySelector:s=>s.includes('details.az-pc-summary-items')?items:missing?null:radio,addEventListener(){}};
 const window={matchMedia:q=>({matches:mobile&&q==='(max-width:700px)'}),addEventListener(){},scrollBy:o=>{scroll+=o.top}};
 const nav={offsetHeight:92,style:{getPropertyValue:k=>nav.style[k]||'',setProperty:(k,v)=>nav.style[k]=v}};
 const ctx=vm.createContext({window,stage,document:{querySelector:()=>nav},getComputedStyle:()=>({top:'102px'})});
 vm.runInContext(source.slice(source.indexOf('function compactShippingSummary('),source.indexOf('function showPolicy(')),ctx);
 return {items,shipping,radio,nav,move:y=>top=y,run:(type='scroll',target=null)=>ctx.compactShippingSummary({type,target}),offset:()=>scroll};
}
test('mobile shipping approach collapses once and keeps the choices in place',()=>{
 for(const anchor of [true,false]){
  const f=shippingFixture({anchor});
  f.run();f.run();
  assert.equal(f.items.open,false);
  assert.equal(f.shipping.getBoundingClientRect().top,455);
  assert.equal(f.offset(),anchor?0:-230);
 }
});
test('keep desktop, other checkouts and the upper part of the form unchanged',()=>{
 for(const config of [{mobile:false},{top:700},{missing:true}]){
  const f=shippingFixture(config);f.run();assert(f.items.open);assert.equal(f.offset(),0);
 }
});
test('keyboard focus on shipping compacts the panel and clears an obscured option',()=>{
 const f=shippingFixture({top:160});
 f.run('focusin',{});assert(f.items.open);
 f.run('focusin',f.radio);assert(!f.items.open);assert.equal(f.shipping.getBoundingClientRect().top,164);
});

test('collapsed mobile summary yields to shipping and returns on reverse scroll',()=>{
 const f=shippingFixture({anchor:true});f.run();
 for(const top of [270,164,141,135,110,92,30,-100,85,120,170,430]){
  f.move(top);f.run();
  const shift=parseFloat(f.items.parentElement.style['--az-summary-shift']);
  assert.equal(shift,Math.max(-152,Math.min(0,top-164)));
  assert(152+shift<=Math.max(0,top-12));
  assert.equal(f.offset(),0);
 }
});

test('mobile checkout navigation clears delivery heading, tracks height and returns on scroll up',()=>{
 const f=shippingFixture({anchor:true});
 for(const height of [92,70,105]){
  f.nav.offsetHeight=height;
  for(const y of [455,180,163,122,81,36,0,-130,63,90,139,165,260]){
   f.move(y);f.run();
   const val=f.nav.style['--az-shipping-nav-offset'];
   const dy=val?parseFloat(val.split(' ')[1]):0;
   assert.equal(dy,Math.max(-height,Math.min(0,y-164)));
   assert(height+dy<=Math.max(0,y-10));
  }
 }
 for(const cfg of [{mobile:false},{missing:true}]){
  const other=shippingFixture({...cfg,top:36});other.run();
  assert.equal(other.nav.style['--az-shipping-nav-offset'],undefined);
 }
});

function readinessFixture(){
 let calls=0,unlock;
 const session={uid:'buyer'},result=new Promise(ok=>unlock=ok),redirects=[];
 const ctx=vm.createContext({window:{},currentCustomerUid:()=>session.uid,checkBackend:()=>{calls++;return result;},location:{replace:url=>redirects.push(url)}});
 vm.runInContext(pc.slice(pc.indexOf('async function waitForCheckoutBackend('),pc.indexOf('async function openCheckout(')),ctx);
 return {ctx,unlock,redirects,calls:()=>calls};
}
test('checkout coalesces concurrent health reads and does not reuse another account readiness',async()=>{
 const f=readinessFixture(),a=f.ctx.checkoutReadiness('buyer'),b=f.ctx.checkoutReadiness('buyer');
 assert.equal(a,b);assert.equal(f.calls(),1);
 const c=f.ctx.checkoutReadiness('another');
 assert.notEqual(c,a);assert.equal(f.calls(),2);
 f.unlock({ready:true});assert((await a).ready);await c;
 await f.ctx.checkoutReadiness('buyer');assert.equal(f.calls(),3);
});
test('pending invoice resumes without submitting and cart identity includes quantities',()=>{
 const f=readinessFixture(),items=[{productId:'z',qty:2},{productId:'a',qty:1}];
 assert.equal(f.ctx.resumeExistingCheckout({activeTechCheckout:()=>null},items),false);
 assert.equal(f.ctx.resumeExistingCheckout({activeTechCheckout:()=>({id:'one invoice'})},items),true);
 assert.deepEqual(f.redirects,['/checkout/?order=one%20invoice&document=invoice']);
 assert.equal(f.ctx.checkoutCartSignature(items),f.ctx.checkoutCartSignature([...items].reverse()));
 assert.notEqual(f.ctx.checkoutCartSignature(items),f.ctx.checkoutCartSignature([items[0],{productId:'a',qty:2}]));
});
test('cart warmup sends just one public health GET per minute, without user data',async()=>{
 let sent=[],keyValue;
 const c=vm.createContext({HEALTH_API:'health',AbortSignal,fetch:async(...args)=>sent.push(args),sessionStorage:{getItem:()=>keyValue,setItem:(_,v)=>keyValue=v}});
 vm.runInContext(pc.slice(pc.indexOf('function warmCartServer('),pc.indexOf('function prepareCheckoutContact(')),c);
 c.warmCartServer();c.warmCartServer();assert.equal(sent.length,1);
 const [path,options]=sent[0];assert.equal(path,'health');assert.equal(options.credentials,'omit');
 assert.equal(options.method??'GET','GET');assert.equal(options.body,undefined);
});
test('early form waits for session and pending checks, fails closed on unavailable backend',async()=>{
 let finish,opened=0,contact=0,owner='buyer';
 const blocked=new Promise(ok=>finish=ok),cart=[{productId:'sku',qty:2}];
 const hub={refreshTechCheckouts:async()=>{},activeTechCheckout:()=>null};
 const ctx=vm.createContext({window:{AZOBSSCustomerHub1538:hub,AZOBSSTechDelivery:{}},document:{getElementById:()=>({querySelector:()=>null})},currentCustomerUid:()=>owner,readCart:()=>cart,checkoutReadiness:()=>blocked,withTimeout:p=>p,requireLogin:async()=>({}),resumeExistingCheckout:()=>false,prepareCheckoutContact:()=>{contact++;return {form:{isConnected:true}}},openDeliveryCheckout:()=>opened++});
 vm.runInContext(pc.slice(pc.indexOf('async function openCheckout('),pc.indexOf('function removeSubmittedItems(')),ctx);
 const waiting=ctx.openCheckout();await new Promise(ok=>setImmediate(ok));
 assert.equal(contact,1);assert.equal(opened,0);
 finish({ready:false});await waiting;assert.equal(opened,0);
 hub.refreshTechCheckouts=async()=>{throw Error('timeout')};
 await assert.rejects(ctx.openCheckout(),/timeout/);assert.equal(contact,1);
});

test('mobile checkout requests a small no-store health response with identical capability checks',async()=>{
 const {createPcShopRuntime,CAPABILITIES,API_VERSION}=require('../lib/azobss-pc-shop-runtime');
 const unexpected=()=>assert.fail('unexpected database, identity or payload access');
 let payload;
 const runtime=createPcShopRuntime({rootDir:root,getDb:unexpected,getUserIdentity:unexpected,getAdminIdentity:unexpected,readBody:unexpected,
   send:(_,status,body,type,headers)=>{assert.equal(status,200);assert.equal(headers['Cache-Control'],'no-store');payload=JSON.parse(body);return true}});
 await runtime.handle({method:'GET',headers:{}},{},{pathname:'/api/pc-shop/health',query:{view:'checkout'}});
 assert(payload.ok&&payload.view==='checkout'&&!payload.catalog&&!payload.sourcePriceAudit);
 assert.deepEqual(payload.capabilities,CAPABILITIES);assert.equal(payload.apiVersion,API_VERSION);
 assert(pc.includes('/api/pc-shop/health?view=checkout')&&pc.includes("HEALTH_API+'&t='"));
});
test('full health remains available to older clients',async()=>{
 const {createPcShopRuntime}=require('../lib/azobss-pc-shop-runtime');
 let full;
 const noop=()=>null;
 const runtime=createPcShopRuntime({rootDir:root,getDb:noop,getUserIdentity:noop,getAdminIdentity:noop,readBody:noop,send:(_,code,s)=>{full=JSON.parse(s);return true}});
 await runtime.handle({method:'GET',headers:{}},{},{pathname:'/api/pc-shop/health',query:{}});
 assert(full.ok&&full.builds&&full.catalog&&full.sourcePriceAudit);
});
test('480-unit estimate matches ordinary parcel reads even with reversed snapshot order',async()=>{
 const D=require('../lib/azobss-tech-delivery');
 const service=require('../lib/azobss-tech-delivery-routes').createTechDelivery({provider:{}});
 const items=Array.from({length:24},(_,i)=>({productId:'demo-'+i,qty:20,unitPrice:44,category:'Mice'}));
 let batches=0,reads=0;
 const snapshot=id=>({id,exists:true,data:()=>({kg:0.2+Number(id.slice(5))*.01,length:18,width:9,height:6,type:'box',eligible:true})});
 const db={collection:()=>({doc:id=>({id,get:async()=>{reads++;return snapshot(id)}})}),getAll:async(...refs)=>{batches++;assert.equal(refs.length,24);return refs.reverse().map(r=>snapshot(r.id))}};
 const quote=flag=>service.directCheckoutDelivery(db,items,D.DEFAULTS,480*44,undefined,flag);
 const current=await quote(true);assert.equal(batches,1);assert.equal(reads,0);assert(current?.charge>0);
 assert.deepEqual(current,await quote(false));assert.equal(reads,24);assert.equal(batches,1);
 db.getAll=async()=>[];await assert.rejects(quote(true),/Incomplete parcel lookup/);
});


function firstCartFixture({blocked=false,failWrite=false,fetch}={}){
 const hub=fs.readFileSync(path.join(root,'assets/js/azobss-customer-hub-v1538.js'),'utf8');
 const sent=[],storage=new Map(),clock={now:1000000};let cart=[];
 const c=vm.createContext({API:'https://azobss-backend.onrender.com',AbortSignal,Date:{now:()=>clock.now},
 sessionStorage:blocked?undefined:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
 fetch:(...a)=>{sent.push(a);return fetch?fetch(...a):Promise.resolve({ok:true})},
 syncIdentity(){},techUpdated(){},techKey:()=>'test',read:()=>cart,write:(_,items)=>{if(failWrite)throw Error('storage full');cart=items}});
 vm.runInContext(hub.slice(hub.indexOf('function withBuilderDisplay('),hub.indexOf('function mergeTech('))+
 hub.slice(hub.indexOf('let lastCartWake='),hub.indexOf('function techUpdated('))+
 hub.slice(hub.indexOf('const quantity=p=>'),hub.indexOf('function safeImage(')),c);
 const page=vm.createContext({window:{AZOBSSCustomerHub1538:c}});
 vm.runInContext(pc.slice(pc.indexOf('function warmCartServer('),pc.indexOf('function prepareCheckoutContact(')),page);
 return {save:c.saveTech,visit:page.warmCartServer,sent,clock,cart:()=>cart};
}
test('first physical item wakes checkout anonymously, once for 480 units and cart visit',()=>{
 const f=firstCartFixture(),items=Array.from({length:24},(_,i)=>({productId:'model'+i,qty:1}));
 f.save([]);assert.equal(f.sent.length,0);
 for(let n=1;n<=24;n++)f.save(items.slice(0,n));
 f.save(items.map(i=>({...i,qty:20})));f.visit();
 assert.equal(f.cart().reduce((sum,i)=>sum+i.qty,0),480);assert.equal(f.sent.length,1);
 const [url,o]=f.sent[0];assert.equal(url,'https://azobss-backend.onrender.com/api/pc-shop/health?view=checkout');
 assert.equal(o.method,'GET');assert.equal(o.credentials,'omit');assert.equal(o.referrerPolicy,'no-referrer');
 assert(o.keepalive&&!o.body&&!o.headers);
});
test('no wake during catalogue refresh, removal or quantity changes, older saved cart can wake on addition',()=>{
 const f=firstCartFixture(),a={productId:'a'},b={productId:'b'};
 f.save([a,b]);f.clock.now+=960000;f.save([{...a,qty:2},b]);f.save([{...a,unitPrice:6}]);assert.equal(f.sent.length,1);
 f.save([a,b]);assert.equal(f.sent.length,2);f.save([]);f.save([a]);assert.equal(f.sent.length,2);
 f.clock.now+=61000;f.visit();assert.equal(f.sent.length,3);
});
test('a failed cart write never wakes, unavailable storage or network does not block adding',async()=>{
 const x=firstCartFixture({failWrite:true}),a={productId:'a'};
 assert.throws(()=>x.save([a]),/storage full/);assert.equal(x.sent.length,0);
 const f=firstCartFixture({blocked:true,fetch:async()=>{throw Error('offline')}});
 f.save([a]);f.visit();assert.equal(f.sent.length,1);await new Promise(done=>setImmediate(done));
 f.visit();assert.equal(f.sent.length,2);assert.equal(f.cart()[0].productId,'a');
});
test('a pending initial wake never blocks adding a build or invalidates a newer wake',async()=>{
 let resolve;const f=firstCartFixture({fetch:()=>new Promise(done=>{resolve=done})});
 f.save([{productId:'build'}],[{productId:'build',qty:1}]);assert.equal(f.cart()[0].builderSelection.length,1);
 const previous=resolve;f.clock.now+=62000;f.visit();previous({ok:false});await new Promise(done=>setImmediate(done));
 f.visit();assert.equal(f.sent.length,2);
});

test('checkout Settings saves and removes an address once without the optional presence scheduler',async()=>{
 const authSource=fs.readFileSync(path.join(root,'assets/js/azobss-global-auth.js'),'utf8');
 const section=(from,to)=>authSource.slice(authSource.indexOf(from),authSource.indexOf(to,authSource.indexOf(from)));
 const user={uid:'qa',usernameKey:'qa',email:'qa@example.org',phone:'0123456789'};
 let saved=[],timers=new Set(),writes=0,notifications=0,closed=0;
 const fields={profileSettingsSaveButton:{},profileSettingsError:{},profileEditEmail:{value:user.email}};
 const context={
  $:key=>fields[key],auth:{currentUser:user},getSavedUser:()=>user,simpleEmail:v=>v,getPhoneWithDial:()=>user.phone,mergePhonePreserve:(_,v)=>v,
  azobssPresenceHeartbeatTimer:null,upsertOnlineUser(){},saveUser(){},syncHeader(){},Event,
  customerProfileRequest:async(_,body)=>{saved=body.addresses;return {revision:++writes}},
  closeProfileSettings(){closed++;context.customerEditor=null},
  clearInterval:id=>timers.delete(id),
  window:{dispatchEvent:e=>{if(e.type==='azobss:profile-updated')notifications++},setInterval:(fn,ms)=>{assert.equal(ms,60000);timers.add(fn);return fn}}
 };
 vm.runInNewContext(section('function startAzobssPresenceHeartbeat(','async function recordLoginHistory(')+section('async function saveCustomerEditor(','function openProfileSettings(){'),context);
 for(const addresses of [[{label:'Test'}],[]]){
  fields.profileSettingsSaveButton.disabled=false;
  context.customerEditor={uid:user.uid,read:()=>({addresses})};
  await Promise.all([context.saveCustomerEditor(),context.saveCustomerEditor()]);
  assert.equal(saved,addresses);
  assert.equal(fields.profileSettingsError.textContent,'');
  assert.equal(timers.size,1);
 }
 assert.deepEqual([writes,closed,notifications],[2,2,2]);
});
