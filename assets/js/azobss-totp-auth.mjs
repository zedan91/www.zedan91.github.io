import { EmailAuthProvider, GoogleAuthProvider, getMultiFactorResolver, multiFactor,
  reauthenticateWithCredential, reauthenticateWithPopup, TotpMultiFactorGenerator } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';

let activeDialog;
function ask({title,message,secret='',password=false,hints=[]}) {
  if(activeDialog)throw Error('Another verification is in progress.');
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    activeDialog=dialog;
    dialog.setAttribute('aria-labelledby','az-totp-heading');
    Object.assign(dialog.style,{width:'min(420px, calc(100vw - 32px))',maxHeight:'90vh',padding:'20px',border:'1px solid #476382',borderRadius:'12px',background:'#102131',color:'#eef7ff',boxSizing:'border-box',zIndex:'2147483647'});
    const form=document.createElement('form');
    form.method='dialog';
    const heading=document.createElement('h2');
    heading.id='az-totp-heading';heading.textContent=title;
    const description=document.createElement('p');description.textContent=message;
    form.append(heading,description);
    if(secret){
      const label=document.createElement('label');label.textContent='Authenticator setup key';
      const output=document.createElement('input');output.value=secret;output.readOnly=true;output.autocomplete='off';
      output.style.cssText='display:block;width:100%;box-sizing:border-box;margin:8px 0 14px;font-family:monospace';
      label.append(output);form.append(label);
    }
    let select;
    if(hints.length>1){
      const label=document.createElement('label');label.textContent='Authenticator';
      select=document.createElement('select');
      for(const hint of hints)select.append(new Option(hint.displayName||'Authenticator',hint.uid));
      select.style.cssText='display:block;width:100%;box-sizing:border-box;margin:8px 0 14px';
      label.append(select);form.append(label);
    }
    const label=document.createElement('label');label.textContent=password?'Password':'6-digit verification code';
    const input=document.createElement('input');input.type=password?'password':'text';
    input.autocomplete=password?'current-password':'one-time-code';
    input.required=true;
    if(!password){input.inputMode='numeric';input.pattern='[0-9]{6}';input.maxLength=6;}
    input.style.cssText='display:block;width:100%;box-sizing:border-box;padding:10px;margin:8px 0 14px;border:1px solid #49677e;border-radius:6px';
    label.append(input);form.append(label);
    const actions=document.createElement('div');actions.style.cssText='display:flex;gap:8px;justify-content:flex-end';
    const cancel=document.createElement('button');cancel.type='button';cancel.className='btn gray';cancel.textContent='Cancel';
    const submit=document.createElement('button');submit.type='submit';submit.className='btn';submit.textContent='Continue';
    actions.append(cancel,submit);form.append(actions);dialog.append(form);
    function finish(value){
      if(activeDialog!==dialog)return;
      activeDialog=null;input.value='';dialog.close();dialog.remove();resolve(value);
    }
    cancel.addEventListener('click',()=>finish(null));
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
    form.addEventListener('submit',event=>{event.preventDefault();finish({value:input.value,factorId:select?.value||hints[0]?.uid});});
    document.body.append(dialog);dialog.showModal();input.focus();
  });
}

export async function resolveTotpChallenge(auth,error){
  if(error?.code!=='auth/multi-factor-auth-required')throw error;
  const resolver=getMultiFactorResolver(auth,error);
  const hints=resolver.hints.filter(hint=>hint.factorId===TotpMultiFactorGenerator.FACTOR_ID);
  if(!hints.length)throw error;
  let message='Enter the current code from your authenticator app.';
  while(true){
    const entry=await ask({title:'Two-step verification',message,hints});
    if(!entry)throw Object.assign(Error('Two-step verification was cancelled.'),{code:'auth/mfa-cancelled'});
    try{
      return await resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(entry.factorId,entry.value));
    }catch(problem){
      if(problem?.code!=='auth/invalid-verification-code')throw problem;
      message='The code was not accepted. Enter the current code from your authenticator app.';
    }
  }
}

export async function enrollTotp(auth){
  const user=auth.currentUser;
  if(!user||!user.emailVerified)throw Error('Sign in with a verified email address before setting up an authenticator.');
  if(multiFactor(user).enrolledFactors.some(factor=>factor.factorId===TotpMultiFactorGenerator.FACTOR_ID))return 'An authenticator is already registered. Sign out and sign in again to use two-step verification.';
  const token=await user.getIdTokenResult();
  const google=user.providerData.some(provider=>provider.providerId==='google.com');
  const password=user.providerData.some(provider=>provider.providerId==='password');
  if(google&&(token.signInProvider==='google.com'||!password)){
    await reauthenticateWithPopup(user,new GoogleAuthProvider());
  }else if(password){
    const entry=await ask({title:'Confirm your account',message:'Enter your AZOBSS password to set up two-step verification.',password:true});
    if(!entry)return 'Authenticator setup cancelled.';
    await reauthenticateWithCredential(user,EmailAuthProvider.credential(user.email,entry.value));
  }else throw Error('Your current sign-in method does not support authenticator enrollment.');
  const session=await multiFactor(user).getSession();
  const secret=await TotpMultiFactorGenerator.generateSecret(session);
  const entry=await ask({title:'Set up your authenticator',message:'Add a time-based account to your authenticator app using this setup key, then enter its current code.',secret:secret.secretKey});
  if(!entry)return 'Authenticator setup cancelled.';
  await multiFactor(user).enroll(TotpMultiFactorGenerator.assertionForEnrollment(secret,entry.value),'AZOBSS authenticator');
  return 'Authenticator registered. Sign out and sign in again to complete two-step verification.';
}
