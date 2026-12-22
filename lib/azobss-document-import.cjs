'use strict';
const {createHash}=require('node:crypto');
const yauzl=require('yauzl');
const allowed=/\.(pdf|jpe?g|png|webp|heic|heif|csv|txt|docx|xlsx)$/i;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function idFor(key){
  const value=Buffer.from(sha(key).slice(0,32),'hex');
  value[6]=(value[6]&15)|64;value[8]=(value[8]&63)|128;
  const s=value.toString('hex');return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-');
}
async function readZip(bytes,maxBytes){
  const limit=Math.min(30*1024*1024,maxBytes*2);
  return new Promise((resolve,reject)=>{
    const rows=[],names=new Set();let total=0,settled=false,archive;
    const fail=message=>{
      if(settled)return;settled=true;archive?.close();reject(Object.assign(Error(message),{httpStatus:400}));
    };
    yauzl.fromBuffer(bytes,{lazyEntries:true,decodeStrings:true,validateEntrySizes:true,strictFileNames:true},(error,zip)=>{
      if(error)return fail('Invalid ZIP archive.');
      archive=zip;
      if(zip.entryCount>100)return fail('ZIP contains too many entries.');
      zip.on('error',()=>fail('Invalid or unsafe ZIP archive.'));
      zip.on('end',()=>{if(!settled){settled=true;if(!rows.length)reject(Object.assign(Error('No supported documents in this ZIP.'),{httpStatus:400}));else resolve(rows);}});
      zip.on('entry',entry=>{
        const raw=entry.fileName;
        if(raw.startsWith('/')||raw.includes('\\')||raw.includes(':')||raw.split('/').some(part=>part==='..')||/[\p{Cc}\p{Cf}]/u.test(raw))return fail('Unsafe ZIP entry path.');
        if((entry.externalFileAttributes>>>16&0xf000)===0xa000)return fail('ZIP symbolic links are unsupported.');
        if(raw.endsWith('/'))return zip.readEntry();
        const name=raw.split('/').at(-1);
        if(!allowed.test(name)||name.length>180||!name)return fail('ZIP contains an unsupported document format.');
        if(names.has(name.toLowerCase()))return fail('ZIP contains duplicate document names. Rename them before importing.');
        names.add(name.toLowerCase());
        if(rows.length>=20||(entry.generalPurposeBitFlag&1)||entry.uncompressedSize<=0||entry.uncompressedSize>maxBytes||
          total+entry.uncompressedSize>limit||entry.uncompressedSize>Math.max(4096,entry.compressedSize*100))return fail('ZIP exceeds safe extraction limits.');
        zip.openReadStream(entry,(problem,stream)=>{
          if(problem)return fail('ZIP entry could not be read.');
          const chunks=[];let length=0;
          stream.on('data',chunk=>{
            length+=chunk.length;
            if(length>entry.uncompressedSize||length>maxBytes){stream.destroy();fail('ZIP entry exceeded its declared size.');return;}
            chunks.push(chunk);
          });
          stream.on('error',()=>fail('Invalid ZIP entry.'));
          stream.on('end',()=>{
            if(settled)return;
            if(length!==entry.uncompressedSize)return fail('Incomplete ZIP entry.');
            total+=length;rows.push({name,path:raw,bytes:Buffer.concat(chunks,length)});zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}
module.exports={readZip,idFor,sha,allowed};
