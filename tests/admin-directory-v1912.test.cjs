const test=require('node:test'),a=require('node:assert/strict');
const api=import('../assets/js/azobss-admin-directory-v1908.mjs');
test('auto auth uses a linked identity without forcing an account chooser',async()=>{
 const {googleParameters}=await api;
 const user={providerData:[{providerId:'google.com',email:'admin@example.com'}]};
 a.deepEqual(googleParameters(user,true),{login_hint:'admin@example.com',prompt:'none'});
 a.deepEqual(googleParameters(user,false),{login_hint:'admin@example.com'});
 a.equal(googleParameters({},true),null);
});
test('search beyond row 500 with phone fragments, postcode, and Personal exclusions',async()=>{
 const {searchDirectory}=await api;
 const rows=Array.from({length:510},(_,i)=>({role:'registered',name:'Row '+i}));
 rows.push({name:'Example',role:'customer',phone:'+6012-9999999',postcode:'60123'});
 const find=q=>searchDirectory(rows,q,'customer',r=>r.name!=='Row 502');
 a.equal(find('').length,510);
 for(const term of ['012 999','60123','Example 999','Row 509'])a.equal(find(term).length,1);
 a.equal(find('Row 502').length,0);
});
test('supplier search keeps Personal and conflicted contacts out',async()=>{
 const {googleRows,searchDirectory}=await api;
 const groups=['AZOBSS - Dealer IT','AZOBSS - Dealer Printer','AZOBSS - Supplier','AZOBSS - Customer','Personal'].map((name,i)=>({name,resourceName:'groups/'+i}));
 const rows=googleRows([[0],[1],[2],[3],[0,3],[2,4]].map((arr,i)=>({names:[{displayName:'Name'+i}],memberships:arr.map(j=>({contactGroupMembership:{contactGroupResourceName:'groups/'+j}}))})),groups);
 a.deepEqual(searchDirectory(rows,'','supplier').map(r=>r.name),['Name0','Name1','Name2']);
});
