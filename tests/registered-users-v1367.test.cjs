const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'admin','index.html'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));

test('v1367 package version and one-email-card layout are present',()=>{
  assert.ok(Number(String(pkg.version||'').split('.').pop()) >= 1367);
  assert.match(html,/az1367-users-column-head/);
  assert.match(html,/az1367-email-card/);
  assert.match(html,/TERKINI \/ TINDAKAN/);
  assert.match(html,/username dalam email sama/);
});

test('v1367 merges non-default settings at email-group level',()=>{
  assert.match(html,/function azRegGroupChangedStatusHtml\(g\)/);
  assert.match(html,/ids\.some\(azRegPaAllowed\)/);
  assert.match(html,/ids\.some\(azRegFoodOrdersAllowed\)/);
  assert.match(html,/azRegGroupPricePillsHtml\(ids\)/);
  assert.match(html,/Semua setting kekal default/);
});

test('v1367 action menu targets exact usernames for edit and delete',()=>{
  assert.match(html,/data-reg-menu-toggle/);
  assert.match(html,/Edit username/);
  assert.match(html,/Delete username/);
  assert.match(html,/data-reg-edit=/);
  assert.match(html,/data-reg-delete=/);
  assert.match(html,/Hanya username \$\{username\} akan dipadam/);
});

test('v1367 renderer emits one card per group instead of grouped child rows',()=>{
  const start=html.indexOf('function renderRegisteredUsersAdmin(){');
  const end=html.indexOf('\nasync function azRegRenderMembershipAdmin',start);
  const renderer=html.slice(start,end);
  assert.match(renderer,/page\.map\(g=>/);
  assert.match(renderer,/az1367-email-card/);
  assert.doesNotMatch(renderer,/az1363-email-group/);
  assert.doesNotMatch(renderer,/g\.identities\.map\(x=>azRegIdentityRowHtml/);
});

test('Terbaru follows the Malaysia signup day and ignores edits to old accounts',()=>{
  const now=Date.parse('2026-12-26T16:01:00Z');
  const previousDay=Date.parse('2026-12-26T15:59:00Z');
  const today=Date.parse('2026-12-26T16:00:00Z');
  const group=(label,row)=>({label,identities:[{__records:[row]}],__dateNewest:row.createdAtMs||row.updatedAtMs});
  const groups=[group('new-account',{createdAtMs:today}),group('yesterday',{createdAtMs:previousDay,updatedAtMs:today}),group('legacy',{updatedAtMs:today})];
  const box={innerHTML:''},removed=[];
  const context=vm.createContext({
    Date:class extends Date{static now(){return now;}},
    document:{addEventListener(){},querySelectorAll:()=>[{dataset:{signupDay:'26/12/2026'},remove:()=>removed.push(true)}]},
    setInterval(){},$:(selector)=>selector==='#registeredUsersAdminList'?box:null,
    azRegBuildEmailGroups:()=>groups,azRegSortGroups:x=>x,adminRegisteredUsersCache:[],adminRegisteredUsersPage:1,ADMIN_REGISTERED_PAGE_SIZE:10,
    azRegGroupRankIdentity:()=>({}),azRegRankBadgeHtml:()=>'',azRegGroupIdentityHtml:g=>g.label,azRegGroupChangedStatusHtml:()=>'',azRegGroupActionMenuHtml:()=>'',esc:String
  });
  const dates=html.slice(html.indexOf('function azRegMs('),html.indexOf('function azRegTime('));
  const badges=html.slice(html.indexOf('const azRegDayInMalaysia='),html.indexOf('function azRegRoleRank('));
  const renderer=html.slice(html.indexOf('function renderRegisteredUsersAdmin(){'),html.indexOf('\nasync function azRegRenderMembershipAdmin'));
  vm.runInContext(dates+badges+renderer+'\nrenderRegisteredUsersAdmin();azRegExpireSignupLabels();',context);
  const cards=box.innerHTML.split('az1367-email-card');
  assert.match(cards.find(card=>card.includes('new-account')),/data-signup-day="27\/12\/2026">Terbaru/);
  assert.doesNotMatch(cards.find(card=>card.includes('yesterday')),/Terbaru/);
  assert.doesNotMatch(cards.find(card=>card.includes('legacy')),/Terbaru/);
  assert.equal(removed.length,1);
});
