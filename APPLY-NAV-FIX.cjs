'use strict';
const fs=require('node:fs'),path=require('node:path');
const styleId='az-pc-device-nav-7-tabs';
const newLink='<a href="/PC-Build/?section=laptops" data-pc-hub-group="laptops">Laptops</a>';
const style=`<style id="${styleId}">
@media(min-width:651px){.az-pc-hub-nav:has([data-pc-hub-group="laptops"]){grid-template-columns:minmax(0,.55fr) max-content minmax(0,1.25fr) repeat(4,minmax(0,1fr))}.az-pc-hub-nav:has([data-pc-hub-group="laptops"]) a{padding-inline:8px}}
</style>`;
const navRE=/<nav\b[^>]*\bclass\s*=\s*["'][^"']*\baz-pc-hub-nav\b[^"']*["'][^>]*>[\s\S]*?<\/nav\s*>/gi;
const group=(name)=>new RegExp(`\\bdata-pc-hub-group\\s*=\\s*["']${name}["']`,'i');
function navOf(s){const m=[...s.matchAll(navRE)];if(m.length!==1)throw Error('Expected exactly one PC hub navigation; found '+m.length);return m[0][0];}
function validateNav(nav){for(const g of ['all','prebuilt','components','accessories'])if(!group(g).test(nav))throw Error('Missing navigation group '+g);if(!/data-pc-custom-link\b/i.test(nav)||!/data-pc-hub-build\b/i.test(nav))throw Error('Custom PC or Build PC link missing');}
function transform(s,main){const mainNav=navOf(main);validateNav(mainNav);if(!group('laptops').test(mainNav)||!mainNav.includes('/PC-Build/?section=laptops'))throw Error('Main PC-Build page does not have the separate Laptops tab. Apply the previous patch first.');const nav=navOf(s);validateNav(nav);let newNav=nav;
if(!group('laptops').test(nav)){
 const links=[...nav.matchAll(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi)].filter(m=>group('prebuilt').test(m[0]));
 if(links.length!==1||!/^<a\b[^>]*>\s*Prebuilt PCs\s*(?:&amp;|&)\s*Laptops\s*<\/a\s*>$/i.test(links[0][0])||!links[0][0].includes('/PC-Build/?section=prebuilt'))throw Error('Unknown Prebuilt navigation markup. No file changed.');
 const old=links[0][0];const eol=s.includes('\r\n')?'\r\n':'\n';newNav=nav.replace(old,old.replace(/>\s*Prebuilt PCs\s*(?:&amp;|&)\s*Laptops\s*</i,'>Prebuilt PCs<')+eol+newLink);
}else if(/Prebuilt PCs\s*(?:&amp;|&)\s*Laptops/i.test(nav)||!nav.includes('/PC-Build/?section=laptops'))throw Error('Conflicting existing tabs. No file changed.');
 let out=s.replace(nav,newNav);if(!out.includes('id="'+styleId+'"')){const heads=[...out.matchAll(/<\/head\s*>/gi)];if(heads.length!==1)throw Error('Expected exactly one closing head');const eol=s.includes('\r\n')?'\r\n':'\n';out=out.replace(/<\/head\s*>/i,m=>style.replace(/\n/g,eol)+eol+m);}
 const finalNav=navOf(out);const anchors=[...finalNav.matchAll(/<a\b[^>]*>/gi)];if(anchors.length!==7||!group('laptops').test(finalNav))throw Error('Navigation validation failed');return out;
}
module.exports={transform};
if(require.main===module){try{if(!process.argv[2])throw Error('Provide extracted website root folder.');const root=path.resolve(process.argv[2]),file=path.join(root,'PC-Build','Build-Sendiri','index.html'),main=path.join(root,'PC-Build','index.html');const old=fs.readFileSync(file,'utf8'),next=transform(old,fs.readFileSync(main,'utf8'));if(old===next){console.log('Already fixed. No changes.');}else{const backup=path.join(__dirname,'backup-'+new Date().toISOString().replace(/[:.]/g,'-'),'PC-Build','Build-Sendiri','index.html');fs.mkdirSync(path.dirname(backup),{recursive:true});fs.writeFileSync(backup,old);const tmp=file+'.az-nav-fix.tmp';try{fs.writeFileSync(tmp,next,{flag:'wx'});fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}console.log('SUCCESS: PC-Build/Build-Sendiri/index.html only.');console.log('Backup: '+backup);}}catch(e){console.error('STOP: '+e.message);process.exitCode=1;}}
