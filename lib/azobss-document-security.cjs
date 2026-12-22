'use strict';

const net=require('node:net');
function verifiedMfa(identity,required){
  if(!required)return Boolean(identity?.uid);
  return Boolean(identity?.uid&&identity.email_verified===true&&['phone','totp'].includes(identity.firebase?.sign_in_second_factor));
}
function createClamdScanner({host='',port=3310,required=false,timeoutMs=45000}={}){
  if(!host){
    if(required)return async()=>{throw Object.assign(Error('Required malware scanner is not configured.'),{httpStatus:503});};
    return null;
  }
  if(!/^[A-Za-z0-9.:-]{1,253}$/.test(host)||!Number.isInteger(port)||port<1||port>65535)
    return async()=>{throw Object.assign(Error('Invalid malware-scanner configuration.'),{httpStatus:503});};
  return async bytes=>{
    if(!Buffer.isBuffer(bytes)||!bytes.length)throw Error('Invalid data to scan.');
    const result=await new Promise((resolve,reject)=>{
      const socket=net.createConnection({host,port});
      const timer=setTimeout(()=>finish(Error('Malware scanner timed out.')),timeoutMs);
      let output='',settled=false;
      function finish(error,value){
        if(settled)return;settled=true;clearTimeout(timer);socket.destroy();error?reject(error):resolve(value);
      }
      socket.on('error',()=>finish(Error('Malware scanner connection failed.')));
      socket.on('data',chunk=>{
        output+=chunk.toString('utf8');
        if(output.length>4096)return finish(Error('Invalid malware scan result.'));
        if(output.includes('\0')||output.includes('\n'))finish(null,output.trim().replace(/\0/g,''));
      });
      socket.on('end',()=>{if(!settled)finish(null,output.trim().replace(/\0/g,''));});
      socket.on('connect',async()=>{
        const write=chunk=>new Promise((done,fail)=>socket.write(chunk,error=>error?fail(error):done()));
        try{
          await write(Buffer.from('zINSTREAM\0'));
          for(let offset=0;offset<bytes.length;offset+=65536){
            const chunk=bytes.subarray(offset,offset+65536),size=Buffer.alloc(4);size.writeUInt32BE(chunk.length);
            await write(size);await write(chunk);
          }
          await write(Buffer.alloc(4));
        }catch(error){finish(error);}
      });
    }).catch(()=>{throw Object.assign(Error('Required malware scanning is temporarily unavailable. Retry later.'),{httpStatus:503});});
    if(/\bFOUND$/i.test(result))throw Object.assign(Error('File rejected by malware scanning.'),{httpStatus:422});
    if(!/^stream:\s+OK$/i.test(result))throw Object.assign(Error('Malware scanner did not confirm a clean file.'),{httpStatus:503});
    return {status:'clean',engine:'ClamAV'};
  };
}
module.exports={verifiedMfa,createClamdScanner};
