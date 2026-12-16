'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const manifest=require('./patch-manifest.json');
const root=process.argv[2]?path.resolve(process.argv[2]):null;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const fail=m=>{throw new Error(m)};
try{
 if(!root||!fs.existsSync(path.join(root,'PC-Build','index.html'))||!fs.existsSync(path.join(root,'assets','js')))fail('Pilih folder root website yang sudah diextract (bukan fail ZIP).');
 const pending=[];
 for(const [file,hash] of Object.entries(manifest)){
  const source=path.join(__dirname,file),dest=path.join(root,file);if(!fs.existsSync(dest))fail('Fail baseline tiada: '+file);
  const old=fs.readFileSync(dest),next=fs.readFileSync(source);if(sha(next)!==hash.after)fail('Fail patch rosak: '+file);
  if(sha(old)===hash.after)continue;
  if(sha(old)!==hash.before){
   // Do not replace different PC storefront code; no writes are attempted before every file passes.
   fail('Baseline berbeza: '+file+'\nTiada fail diubah. Gunakan baseline yang sepadan atau hantar ZIP baseline terkini untuk merge.');
  }
  if(file.endsWith('.js'))new vm.Script(next.toString('utf8'),{filename:file});
  pending.push({file,dest,old,next});
 }
 if(!pending.length){console.log('Patch sudah terpasang. Tiada perubahan.');process.exit(0);}
 const backup=path.join(__dirname,'backup-'+new Date().toISOString().replace(/[:.]/g,'-'));
 for(const p of pending){const b=path.join(backup,p.file);fs.mkdirSync(path.dirname(b),{recursive:true});fs.writeFileSync(b,p.old);}
 const written=[];
 try{for(const p of pending){const tmp=p.dest+'.azobss-device-tmp';try{fs.writeFileSync(tmp,p.next);fs.renameSync(tmp,p.dest);written.push(p);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}}
 for(const p of pending)if(sha(fs.readFileSync(p.dest))!==manifest[p.file].after)fail('Semakan gagal: '+p.file);
 }catch(e){for(const p of written.reverse())fs.writeFileSync(p.dest,p.old);throw e;}
 console.log('BERJAYA: '+pending.length+' fail website dikemas kini.');console.log('Backup: '+backup);console.log('Harga, gambar, data, backend dan versi global tidak diubah.');
}catch(e){console.error('PATCH DIHENTIKAN: '+e.message);process.exitCode=1;}
