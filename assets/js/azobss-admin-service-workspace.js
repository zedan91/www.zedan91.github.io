
const byId=id=>document.getElementById(id);
const servicePage='/admin/kaunter/service-note/';
const host=byId('salesServiceIntakeHost');
const feedback=byId('salesServiceIntakeLoad');
const retry=byId('salesServiceIntakeRetry');
let workspace;

async function mountServiceIntake(){
  if(!byId('intakeApp')){
    const result=await fetch(servicePage,{cache:'no-cache',signal:AbortSignal.timeout(15000)});
    if(!result.ok)throw new Error('Service Note belum dapat dimuatkan.');
    const template=new DOMParser().parseFromString(await result.text(),'text/html');
    const elements=['intakeAccess','intakeAccessRetry','intakeApp','intakeAdminStatus','intakePdfDialog']
      .map(id=>template.getElementById(id));
    if(elements.some(element=>!element))throw new Error('Borang Service Note belum tersedia.');
    const [access,accessRetry,app,status,pdf]=elements;
    const layout=app.querySelector('.intake-layout');
    const records=app.querySelector('.intake-recent');
    const note=app.querySelector('#intakeNote');
    if(!layout||!records||!note)throw new Error('Borang Service Note belum tersedia.');
    const create=byId('salesServiceIntakeCreatePane');
    for(const card of [...layout.children]){
      if(card!==records)create.append(card);
    }
    app.replaceChildren(records);
    byId('salesServiceIntakeDialogBody').append(note,status);
    host.append(access,accessRetry,app,pdf);
  }
  return import('./azobss-service-intake-admin.js?v=1646');
}

function loadServiceIntake(){
  if(workspace)return workspace;
  feedback.textContent='Memuatkan Service Note…';
  retry.hidden=true;
  workspace=mountServiceIntake().then(module=>{
    feedback.textContent='';
    return module;
  }).catch(error=>{
    workspace=null;
    feedback.textContent=error.message;
    retry.hidden=false;
    return null;
  });
  return workspace;
}

if(host){
  document.addEventListener('azobss:sales-receipts-view',event=>{
    if(event.detail.view==='service-notes')void loadServiceIntake();
  });
  retry.addEventListener('click',loadServiceIntake);
  byId('salesReceiptNewServiceNote').addEventListener('click',async event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    const button=event.currentTarget;
    if(button.getAttribute('aria-busy')==='true')return;
    button.setAttribute('aria-busy','true');
    byId('salesReceiptDocViews').querySelector('[data-sr-doc-view="service-notes"]').click();
    try{
      const module=await loadServiceIntake();
      if(module&&!byId('salesReceiptServiceNotesPanel').hidden)await module.openDashboardServiceNote();
    }finally{
      button.removeAttribute('aria-busy');
    }
  });
}

