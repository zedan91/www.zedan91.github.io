'use strict';

const {setTimeout:delay}=require('node:timers/promises');

async function run() {
  const target=new URL(process.env.AZOBSS_BACKUP_SCHEDULER_URL || '');
  const key=process.env.AZOBSS_BACKUP_SCHEDULER_KEY;
  if (target.protocol!=='https:' || target.username || target.password || target.search || target.hash ||
      target.pathname!=='/api/admin/document-manager/backup/scheduled' || !key || key.length<32) {
    throw Error('Configure a valid HTTPS backup endpoint and dedicated scheduler key.');
  }
  const deadline=Date.now()+50*60*1000;
  let failures=0;
  while (Date.now()<deadline) {
    let response;
    try {
      response=await fetch(target,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(5*60*1000),headers:{
          'Content-Type':'application/json','X-AZOBSS-Backup-Key':key
        },body:'{}'
      });
    } catch (error) {
      if (++failures>4) throw error;
      await delay(15000*failures);
      continue;
    }
    if (!response.ok) {
      if ([429,502,503,504].includes(response.status) && ++failures<=4) {
        await response.body?.cancel();
        await delay(15000*failures);
        continue;
      }
      throw Error('Scheduled backup HTTP '+response.status);
    }
    failures=0;
    const {run}=await response.json();
    console.log('Backup',run.status,'records',run.processed,'collections',run.sourceIndex);
    if (run.status==='complete') return;
    if (run.status!=='running') throw Error(run.error || 'Scheduled backup failed.');
    await delay(Math.min(deadline-Date.now(),Math.max(250,(run.retryAt || 0)-Date.now(),run.leaseUntil>Date.now()?5000:250)));
  }
  throw Error('Scheduled backup timed out; resume or retry from the backup dashboard.');
}

run().catch(error=>{console.error(error.message);process.exitCode=1;});
