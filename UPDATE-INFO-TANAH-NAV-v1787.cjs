// Run from website root: node UPDATE-INFO-TANAH-NAV-v1787.cjs
const fs=require('node:fs'), path=require('node:path');
const root=process.cwd();
if(!fs.existsSync(path.join(root,'Perkhidmatan-Ukur-Tanah','index.html'))||
   !fs.existsSync(path.join(root,'assets','js','azobss-global-auth.js'))) {
  console.error('Run from AZOBSS website root after applying v1787 patch.');process.exit(1);
}
const skip=new Set(['.git','node_modules','vendor','dist','build','coverage','backups','tests']);
let count=0;
function transform(s) {
  return s.replace(/(<a\b(?=[^>]*\bnav-public-pa-link\b)[^>]*>)(\s*)Ukur Tanah(\s*<\/a>)/gi,
    (_,tag,ws,end)=>tag.replace('Pelan Akui &amp; Perkhidmatan Ukur Tanah','Pelan Akui &amp; Maklumat Tanah')+ws+'Info Tanah'+end)
    .replace(/(\/assets\/js\/azobss-global-auth\.js\?v=)(\d+)/g,
    (full,prefix,version)=>Number(version)<1787?prefix+'1787':full);
}
function walk(dir) {
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    if(e.isSymbolicLink()||e.name.startsWith('.')||skip.has(e.name.toLowerCase()))continue;
    const f=path.join(dir,e.name);
    if(e.isDirectory())walk(f);
    else if(e.isFile()&&/\.html?$/i.test(e.name)){
      const before=fs.readFileSync(f,'utf8'),after=transform(before);
      if(after!==before){fs.writeFileSync(f,after,'utf8');count++;console.log(path.relative(root,f));}
    }
  }
}
walk(root);console.log(`Updated ${count} HTML files.`);
