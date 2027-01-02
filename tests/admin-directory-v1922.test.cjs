const test=require('node:test'),a=require('node:assert/strict');
const api=import('../assets/js/azobss-admin-directory-v1908.mjs');
test('Combined admin scope retains Google and site identities and distinct checkout addresses',async()=>{
 const {checkoutRow,directoryMatches}=await api;
 const snapshot={book:[{role:'google',card:1,name:'Owner',section:'personal',phone:'0122222222'}],allowed:()=>false};
 const order=checkoutRow({source:'website',customerName:'Owner',customerPhone:'0122222222',customerAddress:'Billing',shippingAddress:{street:'12 Road',city:'Subang',postcode:'47000',state:'Selangor'}});
 const records=[{role:'registered',name:'Profile'},order,order,{...order,address:'78 Street'}];
 const found=q=>directoryMatches(snapshot,'all',q,records);
 a.equal(found('').length,4);a.equal(found('Profile').length,1);
 a.equal(found('47000 Road')[0].address,'12 Road, 47000 Subang, Selangor');
 a.ok(found('78 Street')[0].review);
 a.equal(found('0122222222').length,3);
 a.deepEqual(directoryMatches({...snapshot,rows:[]},'customer','',records),[]);
 a.deepEqual(directoryMatches(null,'all','',records),[]);
});
test('Online purchase fields and postcode are searchable in one box',async()=>{
 const {checkoutRow,directoryMatches}=await api;
 const order=checkoutRow({source:'website',customerName:'Demo',customerAddress:'Main Street, 12345 City',shippingAddressParts:{postcode:'12345',country:'Malaysia',state:'Selangor',city:'City'},customerCompany:'Example',customerEmail:'sample@example.org'});
 const [match]=directoryMatches({book:[],allowed:()=>true},'all','sample@example.org Selangor 12345',[order]);
 a.equal(match.source,'Pembelian online');a.equal(match.city,'City');a.equal(match.company,'Example');
});
