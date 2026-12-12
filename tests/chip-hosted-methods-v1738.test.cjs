'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync}=require('node:crypto');
const {createBusinessPayments}=require('../lib/azobss-business-payments.cjs');
const {createChipAdapter}=require('../lib/azobss-chip-collect.cjs');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const env={CHIP_CHECKOUT_ENABLED:'1',CHIP_API_KEY:'synthetic',CHIP_BRAND_ID:'11111111-1111-1111-1111-111111111111'};
const pem=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'pem'});
function fixture(){
  let settings={};
  let offered=['fpx','dnqr','razer_tng','razer_grabpay','shopee_pay','razer_atome','future_wallet'];
  let rejectProvider=false;
  const requests=[];
  const fetchImpl=async(url,opt)=>{
    const u=new URL(url);
    if(u.pathname.endsWith('/public_key/'))return Response.json(pem);
    if(u.pathname.endsWith('/payment_methods/')){
      if(rejectProvider)return Response.json({}, {status:503});
      return Response.json({available_payment_methods:offered,logos:{
        razer_tng:'/static/images/icon-tng.svg',
        razer_grabpay:'https://evil.test/logo.svg',
        shopee_pay:['data:image/svg+xml,wrong','/static/images/icon-spaylater.png'],
        razer_atome:'https://gate.chip-in.asia/static/images/icon-atome.svg',
        future_wallet:'/static/images/icon-future.svg'
      }});
    }
    if(u.pathname.endsWith('/purchases/')){
      const body=JSON.parse(opt.body); requests.push(body);
      return Response.json({id:'22222222-2222-2222-2222-222222222222',brand_id:env.CHIP_BRAND_ID,
        reference:body.reference,is_test:false,purchase:{currency:'MYR',total:body.purchase.products[0].price},
        checkout_url:'https://gate.chip-in.asia/p/test/'});
    }
    throw Error('Unexpected '+url);
  };
  const getDb=()=>({collection:()=>({doc:()=>({
    get:async()=>({data:()=>settings}),
    set:async(value)=>{settings={...settings,...value};}
  })})});
  const payments=createBusinessPayments({root,getDb,env,fetchImpl});
  const create=()=>payments.chipAdapter().create({orderId:'demo',amountSen:312400,productName:'PC',section:'Tech Products',
    email:'customer@example.test',successUrl:'https://example.test/success',cancelUrl:'https://example.test/cancel',
    callbackUrl:'https://example.test/callback'});
  return {payments,requests,create,offer:value=>{offered=value;},fail:()=>{rejectProvider=true;},settings:()=>settings};
}
test('provider-managed hosted checkout does not add a default whitelist, including future methods',async()=>{
  const f=fixture();
  await f.create();
  assert.equal(Object.hasOwn(f.requests[0],'payment_method_whitelist'),false);
  assert.equal(f.requests[0].purchase.products[0].price,312400);
});
test('actual amount preview shows newly approved wallets only, with trusted logos and no invented methods',async()=>{
  const f=fixture();
  const result=await f.payments.chipMethodsDisplay(312400);
  assert.deepEqual(result.chipMethods,['fpx','dnqr','razer_tng','razer_grabpay','shopee_pay','razer_atome']);
  assert.equal(result.chipLogos.razer_tng,'https://gate.chip-in.asia/static/images/icon-tng.svg');
  assert.equal(result.chipLogos.razer_grabpay,undefined);
  assert.equal(result.chipLogos.shopee_pay,'https://gate.chip-in.asia/static/images/icon-spaylater.png');
  assert.equal(result.chipLogos.future_wallet,undefined);
  assert.equal(result.chipMethods.includes('visa'),false);
});
test('admin restriction controls preview and new purchases, without activating unavailable methods',async()=>{
  const f=fixture();
  await f.payments.chipMethodsDisplay(312400);
  await f.payments.saveBackups({toyyibpay:false,stripe:false,digitalBank:false,chipBlockedMethods:['razer_tng','razer_atome']});
  assert.deepEqual((await f.payments.chipMethodsDisplay(312400)).chipMethods,['fpx','dnqr','razer_grabpay','shopee_pay']);
  await f.create();
  assert.deepEqual(f.requests[0].payment_method_whitelist,['fpx','dnqr','razer_grabpay','shopee_pay','future_wallet']);
  assert.deepEqual((await f.payments.chipAdminMethods(312400)).blocked,['razer_tng','razer_atome']);
  await f.payments.saveBackups({toyyibpay:true,stripe:false});
  assert.deepEqual(f.settings().chipBlockedMethods,['razer_tng','razer_atome']);
  await f.payments.saveBackups({toyyibpay:true,stripe:false,chipBlockedMethods:[]});
  await f.create();
  assert.equal(Object.hasOwn(f.requests[1],'payment_method_whitelist'),false);
});
test('reject unknown restrictions and all currently available methods; no invalid settings write',async()=>{
  const f=fixture();
  await assert.rejects(f.payments.saveBackups({toyyibpay:false,stripe:false,chipBlockedMethods:['not_real']}),{statusCode:400});
  f.offer(['fpx','dnqr']);
  await assert.rejects(f.payments.saveBackups({toyyibpay:false,stripe:false,chipBlockedMethods:['fpx','dnqr']}),{statusCode:400});
  assert.deepEqual(f.settings(),{});
});
test('when amount-specific methods are all blocked, do not create purchase or override admin policy',async()=>{
  const f=fixture();
  await f.payments.saveBackups({toyyibpay:false,stripe:false,chipBlockedMethods:['razer_tng']});
  f.offer(['razer_tng']);
  await assert.rejects(f.create(),{statusCode:503});
  assert.equal(f.requests.length,0);
});
test('provider unavailable hides badges and reports unknown availability, never assumes approval',async()=>{
  const f=fixture();
  f.fail();
  assert.deepEqual(await f.payments.chipMethodsDisplay(312400),{chipMethods:[],chipLogos:{}});
  assert.equal((await f.payments.chipAdminMethods(312400)).available,null);
});
test('new policy is admin authenticated and checkout remains hosted with current payment verification',()=>{
  const server=readFileSync(path.join(root,'deploy-server.js'),'utf8');
  const route=server.slice(server.indexOf("pathname === '/api/admin/site/checkout-options'"),server.indexOf("pathname === '/api/admin/site/chip-test-payment'"));
  assert.match(route,/!admin\?\.isAdmin/);
  assert.match(route,/saveBackups/);
  assert.match(route,/chipAdminMethods/);
  const front=readFileSync(path.join(root,'assets/js/azobss-business-checkout.js'),'utf8');
  assert.match(front,/redirect\(response\.paymentUrl, method\)/);
  assert.match(front,/methodPreviews\.get\(container\) !== preview/);
  assert.match(front,/razer_tng/);
  assert.match(front,/razer_grabpay/);
  const admin=readFileSync(path.join(root,'assets/js/azobss-admin-business-checkout.js'),'utf8');
  assert.match(admin,/payload\.chipBlockedMethods/);
});
