
import './azobss-service-device-catalog.js?v=1638';
import './azobss-service-intake-accessories.js?v=1638';

const {brands,models,normalizeSearch,rankedOptions}=globalThis.AZOBSSServiceDeviceCatalog;
const {accessories,accessoryKeys,accessoryText}=globalThis.AZOBSSServiceIntakeAccessories;

const deviceTypes=['Laptop','Desktop PC','All-in-One PC','Monitor','Printer','Tablet','Telefon',
  'Konsol permainan','Peralatan rangkaian','Lain-lain'].map(value=>({value}));
const modelOptions=models.map(item=>({
  value:item.model,label:item.model,brand:item.brand,deviceType:item.deviceType,
  meta:[item.brand,item.deviceType,item.screenSize].filter(Boolean).join(' · ')
}));
const accessoryIcons={
  adapter:['Adapter','<path d="M9 3v4m6-4v4M7 7h10v4a5 5 0 0 1-10 0V7Zm5 9v5h5"/>'],
  bag:['Beg','<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18m-11 0v2h4v-2"/>'],
  mouse:['Tetikus','<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 3v6"/>'],
  keyboard:['Papan kekunci','<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h1m4 0h1m4 0h1M6 12h1m4 0h1m4 0h1M8 15h8"/>'],
  pendrive:['Pendrive','<path d="M9 8V3h6v5m-4-3h2"/><rect x="7" y="8" width="10" height="13" rx="2"/><path d="M11 17h2"/>'],
  cable:['Kabel','<path d="M3 6h4v4H3zm14 8h4v4h-4zM7 8h3a3 3 0 0 1 0 6H9a2 2 0 0 0 0 4h8"/>'],
  storage:['Storan luaran','<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 15h16m-5 2h1m2 0h1"/>']
};
const legacyAccessoryNames={
  adapter:['adapter','charger','pengecas','power adapter','adapter laptop','pengecas laptop'],
  bag:['beg','bag','laptop bag'],
  mouse:['mouse','tetikus wireless','wireless mouse'],
  keyboard:['keyboard','external keyboard'],
  pendrive:['pendrive','pen drive','thumbdrive','flash drive','pemacu usb'],
  cable:['cable','power cable','kabel kuasa'],
  storage:['external drive','external hdd','external ssd','hard disk luaran','ssd luaran']
};
const legacyAccessories=new Map(Object.entries(accessories).flatMap(([key,label])=>
  [label,...legacyAccessoryNames[key]].map(alias=>[normalizeSearch(alias),key])
));

function setupPicker(input,menu,optionsFor,picked){
  const count=document.createElement('div');
  count.className='intake-picker-count';
  const list=document.createElement('div');
  list.id=menu.id+'List';
  list.setAttribute('role','listbox');
  list.setAttribute('aria-labelledby',input.labels[0].id=input.id+'Label');
  menu.append(count,list);
  input.setAttribute('role','combobox');
  input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls',list.id);
  input.setAttribute('aria-expanded','false');

  let matches=[],active=-1;
  function close(){
    menu.hidden=true;
    active=-1;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function show(){
    const options=optionsFor();
    const all=rankedOptions(options,input.value,options.length);
    matches=all.slice(0,80);
    if(!matches.length){close();return;}
    active=-1;
    input.removeAttribute('aria-activedescendant');
    count.textContent=(all.length>matches.length?matches.length+' daripada '+all.length:matches.length)+
      (input.value.trim()?' padanan':' pilihan');
    const nodes=matches.map((item,index)=>{
      const option=document.createElement('div');
      option.className='intake-picker-option';
      option.id=list.id+'-'+index;
      option.dataset.index=String(index);
      option.setAttribute('role','option');
      option.setAttribute('aria-selected','false');
      const label=document.createElement('strong');
      label.textContent=item.label||item.value;
      option.append(label);
      if(item.meta){
        const detail=document.createElement('small');
        detail.textContent=item.meta;
        option.append(detail);
      }
      return option;
    });
    list.replaceChildren(...nodes);
    menu.scrollTop=0;
    menu.hidden=false;
    input.setAttribute('aria-expanded','true');
  }
  function select(index){
    const item=matches[index];
    if(!item)return;
    input.value=item.value;
    picked?.(item);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    close();
  }
  input.addEventListener('focus',show);
  input.addEventListener('click',()=>{if(menu.hidden)show();});
  input.addEventListener('input',show);
  input.addEventListener('blur',close);
  input.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    const key=event.key;
    if(key==='Escape'&&!menu.hidden){
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if(key==='Enter'&&!menu.hidden&&active>=0){
      event.preventDefault();
      select(active);
      return;
    }
    if(key!=='ArrowDown'&&key!=='ArrowUp')return;
    if(menu.hidden)show();
    if(menu.hidden)return;
    event.preventDefault();
    list.children[active]?.setAttribute('aria-selected','false');
    const next=active<0?(key==='ArrowDown'?0:matches.length-1):active+(key==='ArrowDown'?1:-1);
    active=Math.max(0,Math.min(next,matches.length-1));
    const option=list.children[active];
    option.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',option.id);
    option.scrollIntoView({block:'nearest'});
  });
  menu.addEventListener('mousedown',event=>{if(event.target.closest('[role=option]'))event.preventDefault();});
  menu.addEventListener('click',event=>{
    const choice=event.target.closest('[data-index]');
    if(choice&&!menu.hidden)select(Number(choice.dataset.index));
  });
  return close;
}

function accessoryFields(form,options){
  const notes=form.elements.namedItem('accessories');
  const buttons=new Map();
  for(const [key,[label,shape]] of Object.entries(accessoryIcons)){
    const button=document.createElement('button');
    button.type='button';
    button.className='intake-accessory-chip';
    button.dataset.accessory=key;
    button.setAttribute('aria-label',accessories[key]);
    button.setAttribute('aria-pressed','false');
    button.title=accessories[key];
    button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+shape+'</svg><span>'+label+'</span>';
    button.addEventListener('click',()=>{
      button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
      notes.dispatchEvent(new Event('input',{bubbles:true}));
    });
    buttons.set(key,button);
    options.append(button);
  }
  function restore(details){
    let selected=accessoryKeys(details.accessorySelections);
    let manual=details.accessoryNotes||'';
    if(!Object.hasOwn(details,'accessorySelections')&&!Object.hasOwn(details,'accessoryNotes')){
      const original=details.accessories||'';
      const leftover=[];
      for(const part of original.split(/[,;\n]+/).map(value=>value.trim()).filter(Boolean)){
        const key=legacyAccessories.get(normalizeSearch(part));
        if(key)selected.push(key);
        else leftover.push(part);
      }
      manual=selected.length?leftover.join(', '):original;
    }
    notes.value=manual;
    for(const [key,button] of buttons)button.setAttribute('aria-pressed',String(selected.includes(key)));
  }
  function values(){
    const selections=[...buttons].filter(([,button])=>button.getAttribute('aria-pressed')==='true').map(([key])=>key);
    const note=notes.value.trim();
    return {accessorySelections:selections,accessoryNotes:note,accessories:accessoryText(selections,note)};
  }
  return {restore,values};
}

export function setupIntakeEquipment(form){
  const type=form.elements.namedItem('deviceType');
  const brand=form.elements.namedItem('brand');
  const model=form.elements.namedItem('model');
  const menuFor=input=>form.querySelector('#'+input.id+'Options');
  const typeKey=()=>{
    const key=normalizeSearch(type.value);
    if(['laptop','notebook','komputer riba'].includes(key))return 'Laptop';
    if(['desktop','desktop pc','pc','all in one','all in one pc','aio'].includes(key))return 'Desktop PC';
    return !key||key==='lain lain'?'':null;
  };
  const matchingBrand=()=>{
    const key=normalizeSearch(brand.value);
    return brands.find(item=>[item.value,item.label].some(label=>normalizeSearch(label)===key));
  };
  const closeType=setupPicker(type,menuFor(type),()=>deviceTypes);
  const closeBrand=setupPicker(brand,menuFor(brand),()=>{
    const kind=typeKey();
    return kind===null?[]:brands.filter(item=>!kind||item.types.includes(kind));
  });
  const closeModel=setupPicker(model,menuFor(model),()=>{
    const kind=typeKey();
    if(kind===null)return [];
    const current=matchingBrand();
    return modelOptions.filter(item=>(!kind||item.deviceType===kind)&&(!current||item.brand===current.value));
  },item=>{if(!brand.value.trim())brand.value=item.brand;});
  const items=accessoryFields(form,form.querySelector('#intakeAccessoryOptions'));
  function close(){closeType();closeBrand();closeModel();}
  return {
    close,
    restore(details){close();items.restore(details);},
    accessoryValues:items.values
  };
}

