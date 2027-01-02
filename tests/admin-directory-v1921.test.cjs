const test=require('node:test'),a=require('node:assert/strict');
const api=import('../assets/js/azobss-admin-directory-v1908.mjs');
const groups=['AZOBSS','AZOBSS - Dealer IT','AZOBSS - Customer','AZOBSS - Merchant','Personal','PERSONAL - Family','AZOBSS - Supplier','AZOBSS - Courier'].map((name,i)=>({name,resourceName:'g/'+i}));
function person(id,tags,numbers=[],name='Test '+id){
 return {resourceName:'people/'+id,names:[{displayName:name}],phoneNumbers:numbers.map(value=>({value})),memberships:tags.map(i=>({contactGroupMembership:{contactGroupResourceName:'g/'+i}}))};
}
const personal=person('private',[4,5],['+60123456789','01111110000'],'Family Alias');
personal.emailAddresses=[{value:'one@example.org'},{value:'other@example.org'}];
const dealer=person('dealer',[0,1],['0129977999','+60129977999','0128897888'],'Dealer Sample');
test('584 unique cards across pages, phone choices and non-role AZOBSS contacts',async()=>{
 const {directorySnapshot,directoryMatches}=await api;
 const people=[personal,dealer,person('merchant',[0,3]),...Array.from({length:581},(_,i)=>person(i,i<126?[0,2]:[4]))];
 const s=directorySnapshot([...people,personal],groups);
 a.deepEqual(s.totals,{everyone:584,personal:456,business:128});
 for(const [mode,n] of Object.entries(s.totals))a.equal(new Set(directoryMatches(s,mode,'').map(x=>x.card)).size,n);
 a.equal(directoryMatches(s,'business','merchant').length,1);
 a.equal(directoryMatches(s,'supplier','0128897888').length,1);
 a.equal(directoryMatches(s,'business','Dealer Sample').length,2);
});
test('private secondary keys, cross-labelled cards and registered aliases fail closed',async()=>{
 const {directorySnapshot,directoryMatches}=await api;
 const s=directorySnapshot([personal,person('mixed',[0,1,4],['0187777666']),person('alias',[0,2],['0123456789'])],groups);
 const records=[{name:'site',role:'customer',phone:'601111110000'},{name:'site',role:'registered',email:'OTHER@example.org'}];
 for(const mode of ['business','customer','supplier','registeredSuppliers','courier','unknown',''])a.deepEqual(directoryMatches(s,mode,'',records),[]);
 a.deepEqual(directoryMatches(null,'everyone',''),[]);
 a.equal(directoryMatches(s,'personal','Family 0111111').length,1);
 a.equal(directoryMatches(s,'everyone','other@example.org').length,2);
});
test('manual book keeps two same-name cards without phones, and unlabelled cards',async()=>{
 const {directorySnapshot,directoryMatches}=await api;
 const s=directorySnapshot([personal,person(1,[4],[],'Common'),person(2,[4],[],'Common'),person(3,[],['0173300300'])],groups);
 a.equal(directoryMatches(s,'personal','Common').length,2);
 a.equal(directoryMatches(s,'everyone','0173300300').length,1);
 a.equal(directoryMatches(s,'business','0173300300').length,0);
});
test('Google scopes do not include website or vCard records, default categories stay separate',async()=>{
 const {directorySnapshot,directoryMatches}=await api;
 const s=directorySnapshot([personal,dealer,person('buyer',[0,2],['0132222333']),person('carrier',[0,7],['0144444222'])],groups);
 const site=[{name:'site',role:'registered',phone:'0127770000'}];
 for(const mode of ['personal','everyone','business'])a.equal(directoryMatches(s,mode,'site',site,site).length,0);
 for(const [mode,n] of [['customer',1],['supplier',2],['courier',1]])a.equal(directoryMatches(s,mode,'').length,n);
});
