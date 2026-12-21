// Run from the AZOBSS website root: node UPDATE-LAND-NAV-v1789.cjs
const fs=require('node:fs'),path=require('node:path');
const root=process.cwd(), authFile=path.join(root,'assets/js/azobss-global-auth.js');
if(!fs.existsSync(authFile)||!fs.existsSync(path.join(root,'Perkhidmatan-Ukur-Tanah/index.html'))) {
  console.error('Run from AZOBSS website root.');process.exit(1);
}
const label="<span data-az-land-nav-label=\"1789\" style=\"display:inline-flex;flex-direction:column;align-items:center;justify-content:center;max-width:100%;font-size:10px;line-height:1.1;white-space:nowrap;text-align:center\"><span>Carian Lokasi</span><span>&amp; Data Lot</span></span>";
const title='Carian Lokasi &amp; Data Lot';
function transform(s){
  return s.replace(/(<a\b(?=[^>]*\bnav-public-pa-link\b)[^>]*>)(\s*)(?:Info\s+Tanah|Info\s+Lot|Ukur\s+Tanah|Pelan\s*&amp;\s*Tanah)(\s*<\/a>)/gi,
    (_,tag,ws,end)=>tag.replace(/\s(?:title|aria-label)="[^"]*"/g,'').slice(0,-1)+` title="${title}" aria-label="${title}">`+label+end)
    .replace(/(\/assets\/js\/azobss-global-auth\.js\?v=)(\d+)/g,(all,p,v)=>Number(v)<1789?p+'1789':all);
}
function transformAuth(s){
  const replacement="if(link.querySelector('[data-az-land-nav-label=\"1789\"]')===null) link.innerHTML = "+JSON.stringify(label)+";\n    link.title = 'Carian Lokasi & Data Lot';\n    link.setAttribute('aria-label','Carian Lokasi & Data Lot');";
  return s.replace(/link\.textContent\s*=\s*['"](?:Info Tanah|Info Lot|Ukur Tanah)['"]\s*;\s*link\.title\s*=\s*['"][^'"]*['"]\s*;/g,()=>replacement);
}
let count=0;
function save(f,fn){const s=fs.readFileSync(f,'utf8'),t=fn(s);if(t!==s){fs.writeFileSync(f,t,'utf8');count++;console.log(path.relative(root,f));}}
const skip=new Set(['.git','node_modules','vendor','dist','build','coverage','backups','tests']);
function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(e.isSymbolicLink()||e.name.startsWith('.')||skip.has(e.name.toLowerCase()))continue;const f=path.join(dir,e.name);if(e.isDirectory())walk(f);else if(e.isFile()&&/\.html?$/i.test(e.name))save(f,transform);}}
save(authFile,transformAuth);
if(!fs.readFileSync(authFile,'utf8').includes('data-az-land-nav-label')){console.error('Shared navbar pattern not found; inspect before deploying.');process.exit(2);}
walk(root);console.log(`Updated ${count} files.`);
