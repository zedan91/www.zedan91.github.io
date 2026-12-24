(function(){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('ms-MY',{style:'currency',currency:'MYR'}).format(Number(n)||0);
const wholeRinggit=new Intl.NumberFormat('ms-MY',{style:'currency',currency:'MYR',minimumFractionDigits:0,maximumFractionDigits:0});
const productPrice=p=>(p.type==='custom-pc'||/^VNP-/.test(String(p.id)))&&Number.isInteger(Number(p.price))?wholeRinggit.format(Number(p.price)):money(p.price);
const useGroups={office:'Office',drone:'Drones',nas:'NAS & Servers',workstation:'Workstation','gaming-entry':'Gaming · Entry level','gaming-mid':'Gaming · Mid range','gaming-high':'Gaming · High end','gaming-other':'Gaming · Accessories / other'};
const storeName=p=>window.AZOBSSPcModel?.stores?.[p.storeId]||p.storeName||p.storeId||'Other';
let sharedFocused='';
const PAGE_SIZE=24;let page=1,lastFilter='',rows=[],actions={},bound=false;
const HUB_GROUPS=new Set(['all','prebuilt','laptops','components','accessories']);
function hubGroupFromUrl(href){
 const section=new URL(href).searchParams.get('section');
 return HUB_GROUPS.has(section)?section:'all';
}
let hubGroup=hubGroupFromUrl(window.location?.href||'https://www.azobss.com/PC-Build/');
const COMPONENT_CATEGORIES=new Set(['CPU','Motherboard','RAM','SSD','Hard Drive','Power Supply','Cooling','Casing','Case','GPU','Intel CPUs','AMD CPUs','Desktop Memory','Laptop Memory','Sound Cards','Optical Drives','CPU Coolers','Liquid Cooling','Cases','Case Fans','SATA SSDs','NVMe SSDs','External SSDs','Hard Drives','Portable Hard Drives','Desktop External Drives','Power Supplies','Intel Motherboards','AMD Motherboards','Graphics Cards','Workstation Graphics','NAS & Servers','NAS Enclosures']);
function productGroup(p){if(p.type==='custom-pc')return 'custom';if(isLaptop(p))return 'laptops';if(window.AZOBSSPcModel?.category(p)==='NAS & Servers')return 'components';if(['prebuilt','components','accessories'].includes(p.catalogGroup))return p.catalogGroup;if(p.type==='laptop'||p.type==='desktop'||/WORKSTATION PC PACKAGE/i.test(p.name||''))return 'prebuilt';return COMPONENT_CATEGORIES.has(p.category)?'components':'accessories';}

function isLaptop(p={}){return String(p.type||'').toLowerCase()==='laptop'||/^(?:laptops?|notebooks?|2-in-1 \/ Convertible)$/i.test(String(p.category||''));}
function isNbLaptop(p={}){return isLaptop(p)&&(/^nb-plaza-p\d+$/i.test(String(p.id||''))||window.AZOBSSPcModel?.storeKey?.(p)==='nb-plaza'||p.storeId==='nb-plaza');}
const deviceFilterState=Object.fromEntries(['cpu','gpu','ram','storage','screen','office','price','capacity','memoryType','speed','socket','vram','interface','generation','wattage','efficiency','panel','refresh','resolution','connection','form','radiator','fanSize','bays','wifi'].map(k=>[k,'all']));
const deviceFacetLabels={office:{included:'Office Included','not-included':'Without Office',trial:'Office Trial',unknown:'Not stated'},cpu:{intel:'Intel',amd:'AMD',apple:'Apple',qualcomm:'Qualcomm'},gpu:{integrated:'Integrated',nvidia:'NVIDIA',amd:'AMD',intel:'Intel Arc (dedicated)',apple:'Apple',qualcomm:'Qualcomm'}};
const deviceFields=(p,pattern)=>(p.specs||[]).filter(s=>typeof s==='string'&&pattern.test(s)).map(s=>s.split(/:\s*/).slice(1).join(': ')).filter(Boolean).join(' | ');
function deviceCpu(p){
 const specific=deviceFields(p,/^(?:CPU(?:\s*\/\s*Processor)?|Processor)\s*:/i),name=String(p.name||'');
 const text=(specific||name).replace(/[®™]/g,'');
 if(/\b(?:apple\s+(?:m[1-9]\b|a\d+)|apple silicon|macbook|m[1-9]\s+(?:pro|max|ultra)\s+chip)\b/i.test(text))return 'apple';
 if(/\b(?:qualcomm|snapdragon|sd\s*x[2-9]?\s*(?:elite|plus|e\d+)|sd\s*x[2-9])\b/i.test(text))return 'qualcomm';
 if(/\b(?:ryzen|athlon|threadripper|amd\s+(?:r[3579]|a\d)|r[3579]\s*[- ]?\d{3,4}(?:[a-z]+)?|ryzen\s+ai|ai\s+[579]\s+\d{3})\b/i.test(text))return 'amd';
 if(/\b(?:intel|core\s+(?:ultra|i[3579]|[3579])|i[3579]\s*[- ]?\d{4,5}|(?:cu|c)[3579]\s*[- ]?\d{3}|celeron|pentium|xeon)\b/i.test(text))return 'intel';
 return '';
}
function deviceGpu(p){
 const specific=deviceFields(p,/^(?:GPU|Graphic(?:s| Card| Cards)?|Graphics? Processor|Grafik)\s*:/i),name=String(p.name||'');
 const text=(specific||name).replace(/[®™]/g,'');
 if(/\b(?:geforce|rtx\s*(?:pro\s*)?\d{3,4}(?:\s*ti)?|gtx\s*\d{3,4}|quadro|nvidia)\b/i.test(text)&&!/\b(?:no|without)\s+(?:dedicated\s+)?(?:nvidia|gpu)\b/i.test(text))return 'nvidia';
 if(/\b(?:radeon\s+(?:rx\s*)?[456789]\d{3}|rx\s*[456789]\d{3}|radeon\s+pro)\b/i.test(text))return 'amd';
 if(/\b(?:intel\s+arc\s+[ab]\s*\d{3}|arc\s+[ab]\s*\d{3})\b/i.test(text))return 'intel';
 if(/\b(?:integrated|onboard|on-board|igpu|uma|uhd|iris\s*xe|intel\s+(?:arc|graphics)|radeon\s+(?:graphics|[6789]\d{2}m)|amd\s+radeon\s+graphics)\b/i.test(text))return 'integrated';
 if(/\b(?:apple\s+gpu|apple\s+m[1-9]|macbook)\b/i.test(text))return 'apple';
 if(/\b(?:adreno|qualcomm|snapdragon)\b/i.test(text))return 'qualcomm';
 // Do not treat an Intel CPU or AMD CPU name as a GPU specification.
 if(/\([^)]*,\s*(?:intel|ati|amd)\s*,\s*(?:w11|windows)/i.test(name))return 'integrated';
 return '';
}
function deviceCapacity(p,kind){
 const field=kind==='ram'?/^(?:RAM|Memory|RAM \/ Memory)\s*:/i:/^(?:Storage|Storan|SSD|Hard Drive)\s*:/i;
 const specs=(p.specs||[]).filter(s=>typeof s==='string'&&field.test(s)&&!/\b(?:supports?(?: up to)?|up to|max(?:imum)?|slots? only|not included|optional)\b/i.test(s));
 for(const spec of specs){const kit=spec.match(/\b(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(GB|TB)\b/i);const m=spec.match(/\b(\d+(?:\.\d+)?)\s*(GB|TB)\b/i);if(m){const n=kit?Number(kit[1])*Number(kit[2])*(kit[3].toUpperCase()==='TB'?1024:1):Number(m[1])*(m[2].toUpperCase()==='TB'?1024:1);if(kind==='ram'?n>=4&&n<=256:n>=64)return String(n);}}
 const name=String(p.name||'');
 const m=kind==='ram'?name.match(/\b(4|8|12|16|24|32|48|64|96|128|192|256)\s*GB\b(?=\s*(?:DDR|LPDDR|D[45]\b|RAM|,\s*\d))/i):name.match(/\b(128|256|500|512|1000|1024|2000|2048|1|2|4|8)\s*(GB|TB)\b(?=\s*(?:SSD|NVMe|HDD|,))/i);
 if(!m)return '';const n=Number(m[1])*(m[2]?.toUpperCase()==='TB'?1024:1);return kind==='storage'&&n<64?'':String(n);
}
function deviceScreen(p){
 const t=deviceFields(p,/^(?:Display(?: Screen(?: \/ Design \/ Resolution)?)?|Screen(?: Size)?)\s*:/i)+' '+String(p.name||'');
 const m=t.match(/\b(1[0-9](?:\.\d+)?)\s*(?:["”″]|''|inch(?:es)?|in\b)/i);return m?String(Math.floor(Number(m[1]))):'';
}
// Category-scoped facets: use explicit product fields first, then the product title.
// Unknown values remain browseable under All; do not infer a spec from compatibility lists.
const facetText=(p,pattern)=>[deviceFields(p,pattern),String(p.name||p.displayName||'')].filter(Boolean).join(' | ');
const firstMatch=(text,re)=>text.match(re)?.[1]||'';
function componentCapacity(p,kind='capacity'){
 const field=kind==='vram'?/^(?:Graphics memory|VRAM|Video memory|Memory size)\s*:/i:/^(?:Capacity|Storage capacity|Memory capacity|Total capacity)\s*:/i;
 const text=deviceFields(p,field)||String(p.name||'');
 const m=text.match(/\b(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(GB|TB)\b/i);
 if(m)return String(Number(m[1])*Number(m[2])*(m[3].toUpperCase()==='TB'?1024:1));
 const found=text.match(/\b(\d+(?:\.\d+)?)\s*(GB|TB)\b/i);
 return found?String(Number(found[1])*(found[2].toUpperCase()==='TB'?1024:1)):'';
}
function accessoryScreen(p){const t=facetText(p,/^(?:Screen size|Panel size|Display size|Diagonal size|Size)\s*:/i);return firstMatch(t,/\b(\d{2}(?:\.\d+)?)\s*(?:["”″]|inch(?:es)?\b|in\b)/i);}
const facetTitles={cpu:'CPU',gpu:'GPU',ram:'RAM',storage:'Storage',screen:'Screen',office:'Microsoft Office',price:'Price',capacity:'Capacity',memoryType:'Memory type',speed:'RAM speed',socket:'Socket',vram:'VRAM',interface:'Interface',generation:'PCIe Gen',wattage:'Wattage',efficiency:'Efficiency',panel:'Panel',refresh:'Refresh rate',resolution:'Resolution',connection:'Connection',form:'Form factor',radiator:'Radiator',fanSize:'Fan size',bays:'Drive bays',wifi:'Wi-Fi standard'};
function deviceValue(p,k){
 const name=String(p.name||'');
 const category=displayCategory(p);
 const match=(field,re)=>firstMatch(facetText(p,field),re).toUpperCase();
 switch(k){
 case 'office':return p.officePackage||'unknown';
 case 'cpu':return deviceCpu(p);
 case 'gpu':return deviceGpu(p);
 case 'ram':case 'storage':return deviceCapacity(p,k);
 case 'screen':return /Monitor|Display/.test(category)?accessoryScreen(p):deviceScreen(p);
 case 'price':{const n=Number(p.price);return n>0?(n<100?'0':n<300?'100':n<500?'300':n<1000?'500':n<2000?'1000':n<5000?'2000':'5000'):'';}
 case 'capacity':case 'vram':return componentCapacity(p,k);
 case 'memoryType':return match(/^(?:Memory type|RAM type)\s*:/i,/\b(DDR[345]|GDDR[567](?:X)?)\b/i);
 case 'speed':return firstMatch(deviceFields(p,/^(?:Rated speed|Memory speed|Speed)\s*:/i),/\b(1[036]\d{2}|[2-9]\d{3})\b/)||firstMatch(name,/\b(?:DDR[345][- ]*|PC)([2-9]\d{3})\b/i)||firstMatch(name,/\b([2-9]\d{3})\s*(?:MHz|MT\/s)\b/i);
 case 'socket':return match(/^(?:Socket|CPU socket|Processor socket)\s*:/i,/\b(AM[345]|TR4|sTRX4|sTR5|LGA\s*\d{4})\b/i).replace(/\s/g,'');
 case 'interface':{const t=facetText(p,/^(?:Interface|Storage interface)\s*:/i);return /\b(?:NVMe|PCIe)\b/i.test(t)?'NVMe':/\bSATA\b/i.test(t)?'SATA':/\bUSB\b/i.test(t)?'USB':'';}
 case 'generation':return match(/^(?:Interface|PCIe generation|PCIe)\s*:/i,/\b(?:gen\s*|PCIe\s*)([345])(?:\.0)?\b/i);
 case 'wattage':return match(/^(?:Wattage|Power|Rated power|Power output)\s*:/i,/\b(\d{3,4})\s*W\b/i);
 case 'efficiency':return match(/^(?:Efficiency|Certification|80 PLUS)\s*:/i,/\b(?:80\s*\+|80\s*PLUS)\s*(Bronze|Silver|Gold|Platinum|Titanium|White|Standard)\b/i);
 case 'panel':return match(/^(?:Panel|Panel type|Display type)\s*:/i,/\b(QD[- ]?OLED|WOLED|OLED|IPS|VA|TN)\b/i);
 case 'refresh':return match(/^(?:Refresh rate|Maximum refresh rate)\s*:/i,/\b(\d{2,3})\s*Hz\b/i);
 case 'resolution':{const t=facetText(p,/^(?:Resolution|Maximum resolution|Display resolution)\s*:/i);return /\b(?:3840\s*[x×]\s*2160|4K|UHD)\b/i.test(t)?'4K UHD':/\b(?:3440\s*[x×]\s*1440|UWQHD)\b/i.test(t)?'WQHD / Ultrawide':/\b(?:2560\s*[x×]\s*1440|WQHD|QHD|1440p)\b/i.test(t)?'QHD':/\b(?:1920\s*[x×]\s*1080|FHD|Full HD|1080p)\b/i.test(t)?'Full HD':'';}
 case 'connection':{const t=facetText(p,/^(?:Connection|Connectivity|Connection type)\s*:/i);return /\b(?:wireless|bluetooth|2\.4\s*GHz)\b/i.test(t)?'Wireless':/\b(?:wired|USB)\b/i.test(t)?'Wired':'';}
 case 'form':{const t=facetText(p,/^(?:Form factor|Motherboard form factor)\s*:/i);return /\b(?:mini[- ]?ITX|ITX)\b/i.test(t)?'Mini ITX':/\b(?:micro[- ]?ATX|mATX)\b/i.test(t)?'Micro ATX':/\bE[- ]?ATX\b/i.test(t)?'E-ATX':/\bATX\b/i.test(t)?'ATX':'';}
 case 'radiator':return match(/^(?:Radiator size|Radiator)\s*:/i,/\b(120|140|240|280|360|420)\s*mm\b/i);
 case 'fanSize':return match(/^(?:Fan size|Size)\s*:/i,/\b(80|92|120|140|200)\s*mm\b/i);
 case 'bays':return match(/^(?:Drive bays|Bays)\s*:/i,/\b(\d{1,2})\s*[- ]?bays?\b/i)||firstMatch(deviceFields(p,/^(?:Drive bays|Bays)\s*:/i),/^(\d{1,2})\b/);
 case 'wifi':return match(/^(?:Wi-Fi standard|Wireless standard)\s*:/i,/\bWi[- ]?Fi\s*(6E|[4567])\b/i);
 default:return '';
 }
}
const priceLabels={'0':'Below RM100','100':'RM100–299','300':'RM300–499','500':'RM500–999','1000':'RM1,000–1,999','2000':'RM2,000–4,999','5000':'RM5,000 and above'};
function deviceLabel(k,v){if(deviceFacetLabels[k])return deviceFacetLabels[k][v]||v;if(k==='price')return priceLabels[v]||v;if(k==='screen')return v+'"'+(hubGroup==='laptops'?' class':'');if(['ram','storage','capacity','vram'].includes(k))return Number(v)>=1024?(Number(v)/1024)+'TB':v+'GB';if(k==='speed')return v+' MT/s';if(k==='wattage')return v+'W';if(k==='refresh')return v+' Hz';if(k==='generation')return 'Gen '+v;if(k==='radiator'||k==='fanSize')return v+' mm';if(k==='bays')return v+' bays';if(k==='wifi')return 'Wi-Fi '+v;return v;}
function facetKeys(group,category){
 const system=['cpu','gpu','ram','storage'];
 if(group==='laptops'||group==='all'&&['Laptop','2-in-1 / Convertible'].includes(category))return [...system,'screen','office'];
 if(group==='prebuilt'||group==='all'&&['Desktop PC','All-in-One PC','Mini PC','Custom PC'].includes(category))return system;
 if(category==='all')return ['price'];
 let keys=[];
 if(category==='CPUs')keys=['cpu','socket'];
 else if(/Motherboards/.test(category))keys=['socket','memoryType','form'];
 else if(/Memory$/.test(category)&&category!=='Memory Cards')keys=['capacity','memoryType','speed'];
 else if(category==='Graphics Cards')keys=['gpu','vram','memoryType'];
 else if(/SSD|Hard Drives|USB Flash Drives|USB OTG Drives|Memory Cards/.test(category))keys=['capacity',...(/SSD/.test(category)?['interface','generation']:[])];
 else if(category==='Power Supplies')keys=['wattage','efficiency'];
 else if(category==='PC Cases')keys=['form'];
 else if(category==='Liquid Cooling')keys=['radiator'];
 else if(category==='Case Fans')keys=['fanSize'];
 else if(/Monitors|Interactive Displays/.test(category))keys=['screen','panel','resolution','refresh'];
 else if(/Keyboards|Mice|Mouse|Headset|Audio|Speaker|Microphone|Webcam/.test(category)&&category!=='Mouse Pads')keys=['connection'];
 else if(/Routers|Access Points|Networking|Mobile Broadband/.test(category))keys=['wifi'];
 else if(/NAS/.test(category))keys=['bays'];
 return [...keys,'price'];
}
function deviceMatches(p){return Object.entries(deviceFilterState).every(([k,v])=>v==='all'||deviceValue(p,k)===v);}
function clearDeviceShared(){const u=new URL(location.href);if(u.searchParams.has('model')||/^#VNP-/.test(u.hash)){u.searchParams.delete('model');if(/^#VNP-/.test(u.hash))u.hash='';history.replaceState(null,'',u);}}
function resetDeviceFilters(){for(const k of Object.keys(deviceFilterState))deviceFilterState[k]='all';}
function renderDeviceFilters(eligible,category){
 const root=document.getElementById('azDeviceFilters');if(!root)return;
 const keys=facetKeys(hubGroup,category),options={};
 for(const k of keys){options[k]=[...new Set(eligible.map(p=>deviceValue(p,k)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));}
 const active=keys.filter(k=>options[k].length>0);
 for(const k of Object.keys(deviceFilterState))if(!active.includes(k)||!options[k].includes(deviceFilterState[k]))deviceFilterState[k]='all';
 root.hidden=!active.length;
 const chips=k=>`<div class="az-device-facet"><span class="az-device-label">${facetTitles[k]}</span><div class="az-device-chips">${['all',...options[k]].map(v=>`<button type="button" data-device-facet="${k}" data-device-value="${esc(v)}" aria-pressed="${deviceFilterState[k]===v}">${esc(v==='all'?'All':deviceLabel(k,v))}</button>`).join('')}</div></div>`;
 const select=k=>`<label class="az-device-select"><span>${facetTitles[k]}</span><select data-device-select="${k}" aria-label="${facetTitles[k]}">${['all',...options[k]].map(v=>`<option value="${esc(v)}"${deviceFilterState[k]===v?' selected':''}>${esc(v==='all'?'All':deviceLabel(k,v))}</option>`).join('')}</select></label>`;
 root.innerHTML=active.map(k=>['cpu','gpu'].includes(k)?chips(k):select(k)).join('')+(active.length?'<button class="az-device-reset" type="button" data-device-reset>Reset filters</button>':'')+(['all','components','accessories'].includes(hubGroup)&&category==='all'?'<div class="az-device-note">Choose a category to see its available specification filters.</div>':'')+(hubGroup==='laptops'&&eligible.some(p=>p.nbLaptopReferenceOnly)?'<div class="az-device-note">Harga bertarikh lama ialah rujukan sahaja. Stok dan harga akhir disahkan melalui sebut harga.</div>':'');
}

function syncHubNav(){document.querySelectorAll('[data-pc-hub-group]').forEach(a=>{if(a.dataset.pcHubGroup===hubGroup)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});}
function setHubGroup(group){if(!HUB_GROUPS.has(group))return;hubGroup=group;page=1;resetDeviceFilters();const u=new URL(location.href);u.searchParams.set('section',group);u.searchParams.delete('model');u.searchParams.delete('catalog');u.searchParams.delete('q');u.hash='';history.replaceState(null,'',u);for(const id of ['azPcShopCategory','azPcShopBrand','azPcShopStore','azPcShopUse']){const e=document.getElementById(id);if(e)e.value='all';}const q=document.getElementById('azPcShopSearch');if(q)q.value='';syncHubNav();draw();}
function manufacturerLink(p){try{const u=new URL(p.specSourceUrl||'');if(u.protocol==='https:'&&/(?:^|\.)(?:intel\.com|amd\.com|asus\.com|gigabyte\.com|msi\.com|tp-link\.com|logitech\.com|epson\.com(?:\.(?:my|sg|br|ph|mt))?|brother\.com\.my|canon|dlink\.com|totolink\.tw|sony\.com|sony\.co\.jp|sony\.jp|audio-technica\.co\.jp|creative\.com|razer\.com|logitechg\.com|netgear\.com|dji\.com|synology\.com|synologydownload\.com|ugreen\.com|kingston\.com|samsung\.com|seagate\.com|westerndigital\.com|coolermaster\.com|deepcool\.com|arctic\.de|corsair\.com|nzxt\.com|tryxzone\.com|tcomastech\.com|invasion\.com\.my)$/.test(u.hostname))return `<a class="az-store-spec-source" href="${esc(u.href)}" target="_blank" rel="noopener">Manufacturer specifications ↗</a>`;}catch(_){}return '';}
function matchesSearch(p,q){if(!q)return true;const clean=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');const category=displayCategory(p);const hay=clean([p.name,p.displayName,p.category,category,category==='Graphics Cards'?'GPU':'',brand(p),...(actions.isAdmin?.()===true?[storeName(p)]:[]),...(p.specs||[])].join(' '));return q.split(/\s+/).filter(Boolean).every(s=>hay.includes(clean(s)));}
const prebuiltCategories=['Laptop','2-in-1 / Convertible','Desktop PC','All-in-One PC','Mini PC'];
const categoryFamilies=[
 ['Komputer & laptop',['Custom PC','Desktop PC','All-in-One PC','Mini PC','Laptop','2-in-1 / Convertible','Office PCs']],
 ['Pemproses & papan induk',['CPUs','Motherboards','Intel Motherboards','AMD Motherboards']],
 ['RAM',['Desktop Memory','Laptop Memory']],
 ['Grafik',['Graphics Cards','GPU Accessories']],
 ['Storan & media',['NVMe SSDs','SATA SSDs','SSDs (Interface Unspecified)','External SSDs','Internal Hard Drives','External Hard Drives','NAS & Servers','USB Flash Drives','USB OTG Drives','Memory Cards','Optical Drives']],
 ['Casing & penyejukan',['PC Cases','CPU Coolers','Liquid Cooling','Case Fans','Cooling Accessories']],
 ['Bekalan kuasa',['Power Supplies','UPS','AVR']],
 ['Monitor & paparan',['LCD Monitors','OLED Monitors','Monitors (Panel Unspecified)','Interactive Displays','Smart Displays','Projector']],
 ['Papan kekunci & tetikus',['Keyboards','Keyboard & Mouse Combos','Mice','Mouse Pads']],
 ['Audio & mikrofon',['Headsets & Earphones','Microphone','Wireless Microphones','Speaker','Speakerphone','Soundbar','Sound Cards','Audio','Turntable']],
 ['Rangkaian',['Routers','Access Points','Network Switches','Networking','Mobile Broadband']],
 ['Kamera & rakaman',['Webcam & Capture','Security Cameras','Action Cameras','Drones']],
 ['Perisian',['Microsoft Software','Security Software']],
 ['Aksesori & pejabat',['Printer','Scanners','Adapter & Cable','Accessories']]
];
function categoryOptions(values){
 const available=new Set(values);
 const groups=categoryFamilies.map(([label,names])=>[label,names.filter(name=>available.delete(name))]);
 groups.push(['Lain-lain',[...available].sort()]);
 return groups.filter(([,names])=>names.length).map(([label,names])=>
  `<optgroup label="${esc(label)}">${names.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('')}</optgroup>`).join('');
}
const prebuiltUses={office:'Office / Study',gaming:'Gaming',creator:'Creator / 3D',workstation:'Workstation / AI'};
function prebuiltCategory(p){
 const name=String(p.name||p.displayName||'');
 if(isLaptop(p))return /\b(?:2[ -]in[ -]1|convertible|Surface Pro|x360|[a-z0-9]+\s+Flip)\b/i.test(name)?prebuiltCategories[1]:prebuiltCategories[0];
 if(/\b(?:all[ -]in[ -]one|AIO)\b/i.test(name))return prebuiltCategories[3];
 if(/^Mini PCs?$/i.test(p.category)||/\bmini PC\b/i.test(name))return prebuiltCategories[4];
 return prebuiltCategories[2];
}
function displayCategory(p){
 return ['prebuilt','laptops'].includes(productGroup(p))?prebuiltCategory(p):window.AZOBSSPcModel?.storefrontCategory?.(p)||p.category;
}
function matchesPrebuiltUse(p,use){
 const name=String(p.name||p.displayName||''),specs=(p.specs||[]).join(' '),group=window.AZOBSSPcModel?.useGroup(p),gpu=deviceGpu(p),ram=Number(deviceCapacity(p,'ram'))||0;
 const dedicated=['nvidia','amd','intel'].includes(gpu),gaming=Boolean(group?.startsWith('gaming-')||/\b(?:gaming|ROG|TUF|Legion|LOQ|Nitro|Predator|OMEN|Victus|Cyborg|Katana|Raider|Crosshair|AORUS)\b/i.test(name));
 const work=group==='workstation'||/\b(?:workstation|ThinkPad\s+P\d|Precision\s+\d|ZBook|RTX\s+PRO|Quadro)\b/i.test(name+' '+specs);
 if(use==='gaming')return gaming||dedicated&&!work;
 if(use==='creator')return /\b(?:ProArt|Creator|Content Creation|MacBook Pro|Studio)\b/i.test(name)||dedicated&&ram>=16;
 if(use==='workstation')return work||dedicated&&ram>=32&&/\b(?:RTX\s*(?:[345]0[789]0|PRO)|Radeon\s+Pro)\b/i.test(name+' '+specs);
 return group==='office'||p.category==='Office PCs'||/\b(?:office|business|productivity|ThinkPad|ThinkBook|Latitude|EliteBook|ProBook|Vivobook|Aspire|IdeaPad|Modern|MacBook Air|Surface|NUC|Mini PC)\b/i.test(name)||isLaptop(p)&&['integrated','apple','qualcomm'].includes(gpu)&&!gaming&&!work;
}
function brand(p){
 if(p.type==='custom-pc')return 'AZOBSS';
 const title=String(p.name||p.displayName||'');
 if(['prebuilt','laptops'].includes(productGroup(p))){
  if(/\bMicrosoft\s+Surface\b/i.test(title))return 'MICROSOFT';
  if(/\bJOI\s+(?:IDEA|GAMING\s+PC)\b/i.test(title))return 'JOI';
 }
 return window.AZOBSSPcModel?.brand(p)||'Others';
}
function matchesProduct(p,query){return window.AZOBSSPcModel?.matchesProduct?window.AZOBSSPcModel.matchesProduct(p,query):p.id===query||p.sourceRecordId===query;}
function adminSourceMetadata(p){
 if(p.type==='custom-pc'||actions.isAdmin?.()!==true)return '';
 const audit=window.AZOBSSSourcePrices?.panel?.(p);if(audit)return audit;
 let url='';try{const u=new URL(String(p.sourceUrl||''));if(u.protocol==='https:')url=u.href;}catch{}
 const date=new Date(p.priceCheckedAt||p.sourceCheckedAt||'');
 return `<details class="az-store-source" data-pc-admin-source><summary>${esc(p.sourceName||p.storeName||'Sumber asal')}</summary>${url?`<a href="${esc(url)}" target="_blank" rel="noopener">Produk asal ↗</a>`:''}${Number.isFinite(date.getTime())?`<div>Harga sumber direkod: ${esc(date.toLocaleString('ms-MY'))}</div>`:''}</details>`;
}
const intelModelCase=value=>window.AZOBSSPcModel?.intelModelCase?.(value)??String(value??'');
function title(p){return intelModelCase(p.displayName||p.name);}
function facts(p){
 if(p.type==='custom-pc')return (p.specs||[]).map(intelModelCase);
 const groups=new Map(),other=[];
 for(const raw of window.AZOBSSPcModel?.productGraphicsSpecs?.(p)||p.specs||[]){const s=intelModelCase(raw).trim();if(!s||/^Model:|Spesifikasi dan konfigurasi tepat|WE APP|general specifications$/i.test(s))continue;let key='';
  if(/^(?:CPU(?: \/ Processor)?|Processor)\s*:/i.test(s))key='CPU';
  else if(/^(?:RAM|Memory)\s*:/i.test(s))key='RAM';
  else if(/^(?:Storage|Storan)\s*:/i.test(s))key='Storage';
  else if(/^(?:Graphics?|Graphic Card|Grafik)\s*:/i.test(s))key='Graphics';
  else if(/^(?:Operating System|Operation System|Sistem operasi|OS)\s*:/i.test(s))key='OS';
  if(key){const previous=groups.get(key);if(!previous||s.length>previous.length)groups.set(key,s);}else if(!/^Konfigurasi:\s*(?:Intel|ATI|H&S|HS\+M365)$/i.test(s))other.push(s);
 }
 return [...['CPU','RAM','Storage','Graphics','OS'].filter(k=>groups.has(k)).map(k=>groups.get(k)),...other.filter((s,i,a)=>a.indexOf(s)===i)];
}
function productShareNotice(p){
 const visibility=window.AZOBSSPcVisibility;
 if(visibility?.status&&visibility.status()!=='ready')return 'Semakan paparan produk belum selesai. Cuba sebentar lagi.';
 if(visibility?.hidden?.(p))return 'Produk ini disembunyikan daripada pelanggan. Tukar kepada Show dahulu jika mahu berkongsi pautan kepada pelanggan.';
 return '';
}

// Display-only masks for visually reviewed, square local photos. Original image bytes stay unchanged.
const nbPromoMasks=Object.freeze({"/PC-Build/images/shop/3f905e0092316b935fbc4b48.webp":[63.78,3.56,96.44,18.44],"/PC-Build/images/shop/7ee483acd32fe200515ce72c.webp":[61.78,1.78,98.0,18.0],"/PC-Build/images/shop/d7766f22297b711316a24c40.webp":[61.78,3.78,97.56,19.78],"/PC-Build/images/shop/2f18763952420f5a94fef85e.webp":[62.0,2.89,97.33,18.89],"/PC-Build/images/shop/ab062aa2b07539a4818d2b56.webp":[65.78,2.89,97.78,17.33],"/PC-Build/images/shop/28bd5dd0afc8b02bb8364014.webp":[65.78,2.89,97.78,17.33],"/PC-Build/images/shop/dc0ae2bc76a1e96591b66cb7.webp":[62.0,2.89,97.78,19.11],"/PC-Build/images/shop/0e3106f350bfbb285eb3ee32.webp":[61.78,3.78,96.44,19.56],"/PC-Build/images/shop/da221f42ed2427de28b11dfa.webp":[61.11,3.78,96.67,19.78],"/PC-Build/images/shop/863e54786f13ea8ca702595f.webp":[65.78,2.89,97.78,17.33],"/PC-Build/images/shop/9189f1d45b1644171427a35c.webp":[61.78,3.78,96.44,19.56],"/PC-Build/images/shop/287b644b2302ffb61bbfb050.webp":[26,16.89,74,32.89],"/PC-Build/images/shop/d2c3c023c7d0ed5aa6c89d32.webp":[26,20.22,74,36.89],"/PC-Build/images/shop/197fee24f6ad367c7510b98d.webp":[26,16.0,74,32.0],"/PC-Build/images/shop/2f87e2a4e5bbbfdf3d14897e.webp":[26,20.22,74,36.89],"/PC-Build/images/shop/19e93b23cdb0475d2ebb263d.webp":[26,20.22,74,36.44],"/PC-Build/images/shop/76cf03f5ba0ada1da9ea40e6.webp":[26,20.22,74,38.22]});
const nbPlaceholder='/assets/images/pc-product-unavailable.svg';
function nbPhotoUrl(value){
 try{const u=new URL(String(value||''));return u.protocol==='https:'&&u.hostname==='cdn.nbplaza.com.my'&&/^\/img\/p\/(?:\d\/)+\d+-home_default\.jpg$/.test(u.pathname)&&!u.search&&!u.hash?u.href:'';}catch(_){return '';}
}
function officeBadges(p){
 if(!isNbLaptop(p))return '';
 const labels=[];
 if(p.officePackage==='included'&&p.officeLabel)labels.push(p.officeLabel);
 else if(p.officePackage==='trial')labels.push('Office Trial');
 else if(p.officeLabel==='Microsoft 365 Basic')labels.push(p.officeLabel);
 const text=[p.name,...(p.specs||[])].join(' ');
 if(/\b(?:Windows\s*11|W11P?)\b/i.test(text))labels.push('Windows 11');
 if(/\bMicrosoft 365 Basic\b/i.test(text)&&!labels.includes('Microsoft 365 Basic'))labels.push('Microsoft 365 Basic');
 return labels.length?'<div class="az-nb-office-badges">'+labels.map(label=>'<span>'+esc(label)+'</span>').join('')+'</div>':'';
}
function prepareNbPhoto(img,p){
 if(!img||!isNbLaptop(p))return;
 const source=p.nbCleanPhotoOnly===true?'':nbPhotoUrl(p.listingImageUrl);
 const mask=nbPromoMasks[p.image];
 let observer;
 const apply=()=>{
  img.style.clipPath='';
  if(!mask||img.getAttribute('src')!==p.image||!img.naturalWidth||img.naturalWidth!==img.naturalHeight)return;
  const w=img.clientWidth,h=img.clientHeight,side=Math.min(w,h);
  if(!side)return;
  const ox=(w-side)/2,oy=(h-side)/2;
  const [a,b,c,d]=mask;
  const x1=ox+side*a/100,x2=ox+side*c/100,y1=oy+side*b/100,y2=oy+side*d/100;
  img.style.clipPath=`polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${x1}px ${y1}px,${x1}px ${y2}px,${x2}px ${y2}px,${x2}px ${y1}px,${x1}px ${y1}px,0 0)`;
 };
 const fail=()=>{
  img.style.clipPath='';
  const current=img.getAttribute('src');
  if(source&&current!==source&&current!==nbPlaceholder){img.src=source;return;}
  if(current!==nbPlaceholder){img.src=nbPlaceholder;img.alt='Model photo pending';}
 };
 img.addEventListener('load',apply);
 img.addEventListener('error',fail);
 if(mask&&typeof ResizeObserver==='function'){observer=new ResizeObserver(apply);observer.observe(img);}
 if(img.complete){if(img.naturalWidth)apply();else fail();}
 return ()=>observer?.disconnect();
}
let nbPhotoCleanup=[];
function refreshNbCardPhotos(grid,shown){
 nbPhotoCleanup.forEach(fn=>fn());nbPhotoCleanup=[];
 const map=new Map(shown.map(p=>[String(p.id),p]));
 grid.querySelectorAll('[data-store-product]').forEach(card=>{
  const p=map.get(card.dataset.storeProduct);if(!p)return;
  const clean=prepareNbPhoto(card.querySelector('img'),p);if(clean)nbPhotoCleanup.push(clean);
 });
}

function card(p){
 const custom=p.type==='custom-pc';
 const date=String(p.priceCheckedAt||'').slice(0,10);
 const status=p.nbLaptopReferenceOnly?'Harga rujukan lama · '+date+' · Sebut harga sahaja':p.sourceRecordId&&/^VNP-/.test(String(p.id))?(p.sourceStatus==='previous'?'Harga rujukan lama · '+date+' · Perlu pengesahan':('Harga rujukan '+date+' · Stok perlu disahkan')):'Reference price · Supplier stock confirmation required';
 const specs=facts(p);
 const shareNotice=productShareNotice(p);
 const share='<button class="az-store-share" type="button" '+(shareNotice?'disabled ':'')+'title="'+esc(shareNotice||'Share product')+'" aria-label="Share '+esc(title(p))+'" data-store-share="'+esc(p.id)+'"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 12l8-5m-8 5 8 5"/><circle cx="6" cy="12" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="18" cy="18" r="2"/></svg></button>';
 const compare=!custom&&!isLaptop(p)&&actions.isAdmin?.()===true?'<button type="button" class="az-store-details" data-store-compare="'+esc(p.id)+'">Compare suppliers</button>':'';
 const photoNote=p.imageCaption||(p.imageKind==='series'?'Series photo':'');

 return `<article class="az-store-product${custom?' az-store-custom':''}" data-store-product="${esc(p.id)}">${p.photoUnavailable?'<div class="az-store-photo is-unavailable">':`<button class="az-store-photo" type="button" data-store-image="${esc(p.id)}" aria-label="${custom?'Lihat butiran ':'Enlarge photo of '}${esc(title(p))}">`}<img src="${esc(p.image)}" alt="${p.photoUnavailable?'Model photo pending':esc(p.imageAlt||title(p))}" width="640" height="640" loading="lazy" decoding="async">${p.photoUnavailable?'<span class="az-store-photo-note">Photo pending</span></div>':(photoNote?`<span class="az-store-photo-note">${esc(photoNote)}</span></button>`:'</button>')}<div class="az-store-product-copy"><div class="az-store-category">${esc(displayCategory(p))} <span>${esc(brand(p))}</span></div><div class="az-store-name"><h3>${esc(title(p))}</h3>${share}</div>${officeBadges(p)}${actions.isAdmin?.()===true?`<small class="az-store-supplier">${esc(storeName(p))}</small>`:''}<ul>${specs.length?specs.slice(0,4).map(s=>`<li>${esc(s)}</li>`).join(''):'<li>Detailed specifications pending confirmation.</li>'}</ul><button type="button" class="az-store-details" data-store-details="${esc(p.id)}">Specifications &amp; details ↗</button>${compare}<div class="az-store-price">${productPrice(p)}</div><div class="az-store-stock">${esc(status)}</div>${adminSourceMetadata(p)}<div class="az-store-actions"><button type="button" data-store-add="${esc(p.id)}">＋ Add to Cart</button><button type="button" class="primary" data-store-buy="${esc(p.id)}">${p.nbLaptopReferenceOnly?'Request quote':'Buy Now'}</button></div></div></article>`;
}
function listRow(p){
 const id=esc(p.id),name=esc(title(p));
 const img='<img src="'+esc(p.image)+'" alt="'+(p.photoUnavailable?'Model photo pending':esc(p.imageAlt||title(p)))+'" width="48" height="48" loading="lazy" decoding="async">';
 const photo=p.photoUnavailable
  ? '<div class="az-store-list-photo">'+img+'</div>'
  : '<button class="az-store-list-photo" type="button" data-store-image="'+id+'" aria-label="'+(p.type==='custom-pc'?'Lihat butiran ':'Enlarge photo of ')+name+'">'+img+'</button>';
 return '<article class="az-store-product az-store-list-row'+(p.type==='custom-pc'?' az-store-custom':'')+'" data-store-product="'+id+'">'+photo+
  '<div class="az-store-list-identity"><span class="az-store-category">'+esc(displayCategory(p))+'</span><h3>'+name+'</h3>'+officeBadges(p)+'</div>'+
  '<div class="az-store-price">'+productPrice(p)+(p.nbLaptopReferenceOnly?'<small class="az-device-old-price">Reference '+esc(String(p.priceCheckedAt||'').slice(0,10))+'</small>':'')+'</div><button type="button" class="az-store-details" data-store-details="'+id+'">Specifications &amp; details ↗</button></article>';
}
function shareProduct(p,button){
 const notice=productShareNotice(p);
 if(notice){actions.modal?.('Perkongsian produk belum tersedia','<p role="status">'+esc(notice)+'</p>');return;}

 const url=new URL(window.AZOBSSPcModel.productUrl(p),location.origin).href;
 window.AZOBSSPcShare.open({title:title(p),text:title(p)+' - '+productPrice(p),url},button);
}
function compareProduct(p){
 if(actions.isAdmin?.()!==true)return;
 const model=window.AZOBSSPcModel,keys=new Set(model.comparisonKeys(p));
 const matches=rows.filter(row=>row.id===p.id||model.comparisonKeys(row).some(key=>keys.has(key)));
 const root=actions.modal('Compare suppliers · '+title(p),'<label>Sort prices <select data-compare-sort><option value="low">Low to high</option><option value="high">High to low</option></select></label><p>Sort by recorded supplier price. AZOBSS selling prices are shown separately.</p><div data-compare-list></div>');
 const select=root.querySelector('[data-compare-sort]'),list=root.querySelector('[data-compare-list]');
 const drawPrices=()=>{
   if(actions.isAdmin?.()!==true){list.replaceChildren();return;}
   const quote=row=>window.AZOBSSSourcePrices?.quote?.(row.id,row.optionLabel);
   const ordered=matches.slice().sort((a,b)=>{const x=quote(a)?.cost,y=quote(b)?.cost;return x==null?(y==null?0:1):y==null?-1:(x-y)*(select.value==='low'?1:-1);});
   list.innerHTML=(new Set(matches.map(storeName)).size<2?'<p>No matching model or part number found at another supplier.</p>':'')+ordered.map(row=>'<div class="az-store-compare-row"><a href="'+esc(model.productUrl(row))+'">'+esc(storeName(row))+' · '+esc(title(row))+'</a><b>'+(quote(row)?money(quote(row).cost)+' · '+esc(String(quote(row).date||'').slice(0,10)):'Supplier price unavailable')+'</b><small>AZOBSS: '+productPrice(row)+'</small>'+adminSourceMetadata(row)+'</div>').join('');
 };
 select.onchange=drawPrices;drawPrices();
 const refresh=()=>{if(list.isConnected)drawPrices();else window.removeEventListener('azobss:source-prices-change',refresh);};
 window.addEventListener('azobss:source-prices-change',refresh);
}
function details(p,trigger){
 const custom=p.type==='custom-pc';
 if(custom&&window.AZOBSSCustomPCDetails){
  window.AZOBSSCustomPCDetails.open(p.customProfile,{trigger,purchase:(qty,buy,configuration)=>actions.add({...p,qty,configuration},buy,true)});
  return;
 }
 const verified=facts(p).filter(spec=>!/^(?:option|pilihan|purchase (?:note|option))\s*:/i.test(spec));
 const modelFacts=[['Model',intelModelCase(p.name)],['Brand',brand(p)],['Category',p.category],['Variant',intelModelCase(p.optionLabel)],...(actions.isAdmin?.()===true?[['Supplier',storeName(p)]]:[])].filter(([,v])=>v);
 const specRows=verified.map(spec=>'<li>'+esc(spec)+'</li>').join('');
 const description=intelModelCase(p.description).trim();

 const root=actions.modal(title(p),`<div class="az-store-detail">${isNbLaptop(p)?`<div class="az-nb-detail-photo"><img src="${esc(p.image)}" alt="${esc(p.imageAlt||title(p))}"></div>`:`<img ${custom?'class="az-store-custom-preview" ':''}src="${esc(p.image)}" alt="${esc(p.imageAlt||title(p))}">`}<div><span class="az-store-category">${esc(p.category)}</span><h3>${esc(title(p))}</h3>${officeBadges(p)}<div class="az-store-price">${productPrice(p)}</div>${p.nbLaptopReferenceOnly?'<p class="az-device-old-price">Harga rujukan lama · '+esc(String(p.priceCheckedAt||'').slice(0,10))+' · Sebut harga sahaja</p>':''}${adminSourceMetadata(p)}${description?'<p>'+esc(description)+'</p>':''}<h4>Specifications</h4><dl class="az-store-facts">${modelFacts.map(([label,value])=>'<dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd>').join('')}</dl>${manufacturerLink(p)}${specRows?'<ul>'+specRows+'</ul>':'<p>Detailed specifications are awaiting confirmation for this model.</p>'}<div class="az-store-actions"><button type="button" data-detail-add>＋ Add to Cart</button><button type="button" class="primary" data-detail-buy>${p.nbLaptopReferenceOnly?'Request quote':'Buy Now'}</button></div></div></div>`);
 if(isNbLaptop(p)){const cleanup=prepareNbPhoto(root.querySelector('.az-nb-detail-photo img'),p);if(cleanup){const observer=new MutationObserver(()=>{if(!root.isConnected){cleanup();observer.disconnect();}});observer.observe(document.body,{childList:true,subtree:true});}}
 const buttons=root.querySelector('.az-store-actions');
 const extra=document.createElement('div');
 extra.className='az-store-detail-actions';
 const share=document.createElement('button');
 share.type='button';share.className='az-store-details';share.textContent='Share product';share.disabled=!!productShareNotice(p);share.title=productShareNotice(p);
 share.onclick=()=>shareProduct(p,share);
 extra.append(share);
 if(!custom&&!isLaptop(p)&&actions.isAdmin?.()===true){
  const compare=document.createElement('button');
  compare.type='button';compare.className='az-store-details';compare.textContent='Compare suppliers';
  compare.onclick=()=>compareProduct(p);
  extra.append(compare);
 }
 buttons?.after(extra);
 const limit=custom?window.AZOBSSCustomPC1707.maxBundleQty(p.customProfile):20;
 buttons?.insertAdjacentHTML('beforebegin','<label class="az-store-quantity">Quantity <input type="number" min="1" max="'+limit+'" value="1" data-detail-qty></label>');
 const selected=()=>({...p,qty:Math.max(1,Math.min(limit,Math.floor(Number(root.querySelector('[data-detail-qty]')?.value)||1)))});
 root.querySelector('[data-detail-add]')?.addEventListener('click',()=>actions.add(selected(),false));
 root.querySelector('[data-detail-buy]')?.addEventListener('click',()=>actions.add(selected(),true));
}
function render(next,callbacks){
 rows=next.filter(p=>!isLaptop(p)||isNbLaptop(p)).map(p=>({...p,category:window.AZOBSSPcModel?.category(p)||p.category,storeId:window.AZOBSSPcModel?.storeKey(p)||p.storeId}));actions=callbacks;window.AZOBSSPcVisibility?.setRows(rows,actions.isAdmin?.());syncHubNav();
 const grid=document.querySelector('#azPcShopGrid');if(!grid)return;
 const toolbar=document.querySelector('.az-pc-shop-toolbar');
 if(!document.querySelector('#azPcShopBrand')){
  toolbar?.insertAdjacentHTML('beforeend','<select class="az-pc-shop-control" id="azPcShopBrand" aria-label="Brand"><option value="all">All brands</option></select><select class="az-pc-shop-control" id="azPcShopStore" aria-label="Supplier" hidden disabled></select><select class="az-pc-shop-control" id="azPcShopUse" aria-label="Use"></select><select class="az-pc-shop-control" id="azPcShopLayout" aria-label="View switcher"><option value="medium">Grid · Medium</option><option value="large">Grid · Large</option><option value="list">List · Details</option></select>');
  const controlsMarkup='<div class="az-store-page-row"><div class="az-store-results" role="status" aria-live="polite" id="azStoreResults"></div><nav class="az-store-pagination" id="azStorePageTop" aria-label="Product pages"></nav></div>';
  if(toolbar){
   toolbar.insertAdjacentHTML('beforebegin','<div id="azStoreControls"></div>');
   const controls=toolbar.previousElementSibling;
   const filterFields=document.createElement('div');
   filterFields.id='azStoreFilterFields';
   filterFields.append(toolbar);
   filterFields.insertAdjacentHTML('beforeend','<div id="azDeviceFilters" class="az-device-filters" aria-label="Product specification filters" hidden></div>');
   controls.append(filterFields);
   controls.insertAdjacentHTML('beforeend',controlsMarkup);
  }else{
   grid.insertAdjacentHTML('beforebegin',controlsMarkup);
  }
  grid.insertAdjacentHTML('afterend','<nav class="az-store-pagination" id="azStorePageBottom" aria-label="Product pages below results"></nav>');
 }
 const brands=document.querySelector('#azPcShopBrand');
 if(!bound){
  const initialQuery=new URL(location.href).searchParams.get('q');if(initialQuery){const search=document.getElementById('azPcShopSearch');if(search)search.value=initialQuery;}
  bound=true;brands.addEventListener('change',draw);
  const clearShared=event=>{if(!['azPcShopSearch','azPcShopCategory','azPcShopBrand','azPcShopStore','azPcShopUse'].includes(event.target.id))return;const u=new URL(location.href);if(u.searchParams.has('model')||/^#VNP-/.test(u.hash)){u.searchParams.delete('model');if(/^#VNP-/.test(u.hash))u.hash='';history.replaceState(null,'',u);}};
  toolbar?.addEventListener?.('input',clearShared,true);toolbar?.addEventListener?.('change',clearShared,true);
  const layout=document.getElementById('azPcShopLayout');
  try{layout.value=localStorage.getItem('azobss-pc-catalog-layout')||'medium';}catch{}
  layout.onchange=()=>{try{localStorage.setItem('azobss-pc-catalog-layout',layout.value);}catch{}draw();};
  for(const id of ['azPcShopStore','azPcShopUse'])document.getElementById(id).onchange=draw;
  const header=document.querySelector('.market-sticky-bar');
  const controls=document.getElementById('azStoreControls');
  const hardware=controls?.parentElement;
  const hub=document.querySelector('.az-pc-hub-nav');
  if(header&&hardware&&hub){
   const size=()=>{
    hub.style.setProperty('--az-pc-nav-top',header.getBoundingClientRect().bottom+'px');
    hardware.style.setProperty('--az-store-header',(header.getBoundingClientRect().bottom+hub.getBoundingClientRect().height)+'px');
   };
   size();
   if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(size);
    observer.observe(header);
    observer.observe(hub);
   }
  }

  document.addEventListener('click',e=>{
   const a=e.target.closest('[data-pc-hub-group]');
   if(!a||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
   e.preventDefault();
   setHubGroup(a.dataset.pcHubGroup);
   if(hardware&&controls.getBoundingClientRect().top>hardware.getBoundingClientRect().top+1)
    hardware.scrollIntoView({block:'start',behavior:'instant'});
  });
  window.addEventListener('popstate',()=>{hubGroup=hubGroupFromUrl(location.href);page=1;resetDeviceFilters();syncHubNav();draw();});
  const devices=document.getElementById('azDeviceFilters');
  devices?.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-device-reset')){resetDeviceFilters();for(const id of ['azPcShopCategory','azPcShopBrand','azPcShopStore','azPcShopUse','azPcShopSort']){const select=document.getElementById(id);if(select)select.value=id==='azPcShopSort'?'recommended':'all';}const q=document.getElementById('azPcShopSearch');if(q)q.value='';const u=new URL(location.href);u.searchParams.delete('model');u.searchParams.delete('q');u.hash='';history.replaceState(null,'',u);page=1;draw();}else if(Object.hasOwn(deviceFilterState,b.dataset.deviceFacet)){clearDeviceShared();deviceFilterState[b.dataset.deviceFacet]=b.dataset.deviceValue;page=1;draw();}});
  devices?.addEventListener('change',e=>{const k=e.target.dataset.deviceSelect;if(Object.hasOwn(deviceFilterState,k)){clearDeviceShared();deviceFilterState[k]=e.target.value;page=1;draw();}});
  document.querySelector('#az-pc-hardware-shop').addEventListener('click',e=>{
   const button=e.target.closest('button');
   if(!button){
    if(e.target.closest('a,input,select,label'))return;
    const card=e.target.closest('.az-store-custom[data-store-product]');
    const product=card&&rows.find(p=>p.id===card.dataset.storeProduct);
    if(product)details(product,card.querySelector('[data-store-details]'));
    return;
   }
   if(button.dataset.storePage){
    if(button.getAttribute('aria-current')==='page')return;
    const pager=button.closest('.az-store-pagination'),step=button.dataset.storeStep;
    const fromTop=controls?.contains(button);
    page=Number(button.dataset.storePage);
    draw();
    const nextFocus=step&&pager?.querySelector('[data-store-step="'+step+'"]:not(:disabled)');
    (nextFocus||pager?.querySelector('[aria-current="page"]'))?.focus({preventScroll:true});
    if(hardware&&(!fromTop||controls.getBoundingClientRect().top>hardware.getBoundingClientRect().top+1)){
     hardware.scrollIntoView({block:'start',behavior:'instant'});
    }else if(!hardware){
     document.querySelector('#azStoreResults').scrollIntoView({block:'nearest'});
    }
    return;
   }
   for(const [key,fn] of [['storeAdd',p=>actions.add(p,false)],['storeBuy',p=>actions.add(p,true)],['storeImage',p=>p.type==='custom-pc'?details(p,button):actions.image(isNbLaptop(p)&&nbPhotoUrl(button.querySelector('img')?.getAttribute('src'))?{...p,image:button.querySelector('img').getAttribute('src')}:p)],['storeDetails',p=>details(p,button)],['storeShare',p=>shareProduct(p,button)],['storeCompare',compareProduct]]){
    if(button.dataset[key]){const p=rows.find(x=>String(x.id)===button.dataset[key]);if(p)fn(p);return;}
   }
  });
 }
 draw();
}
function paginationMarkup(page,pages){
 const first=Math.max(1,Math.min(page-2,pages-4));
 const numbers=Array.from({length:Math.min(5,pages)},(_,index)=>{
  const number=first+index;
  return `<button type="button" data-store-page="${number}" aria-label="Page ${number}" ${number===page?'aria-current="page"':''}>${number}</button>`;
 }).join('');
 return `<button class="az-store-page-step" type="button" data-store-step="prev" data-store-page="${page-1}" aria-label="Previous page" ${page===1?'disabled':''}><span aria-hidden="true">‹</span> PREV</button>
 <div class="az-store-page-numbers">${numbers}</div>
 <button class="az-store-page-step" type="button" data-store-step="next" data-store-page="${page+1}" aria-label="Next page" ${page===pages?'disabled':''}>NEXT <span aria-hidden="true">›</span></button>`;
}
function draw(){
 const grid=document.querySelector('#azPcShopGrid');if(!grid)return;
 const policy=window.AZOBSSPcVisibility?.status?.()||'ready';
 const loading=policy==='loading'||actions.catalogMode==='loading';
 const blocked=policy!=='ready'||(!rows.length&&actions.catalogMode==='unavailable');
 for(const id of ['azStorePageTop','azStorePageBottom']){
  const pagination=document.getElementById(id);if(pagination)pagination.hidden=loading||blocked;
 }
 if(loading||blocked){
  nbPhotoCleanup.forEach(fn=>fn());nbPhotoCleanup=[];
  document.querySelector('#azStoreResults').textContent='';
  grid.innerHTML=loading?'<div class="az-pc-shop-empty" role="status">Memuatkan katalog…</div>':'<div class="az-pc-shop-empty" role="status">Katalog belum dapat dimuatkan. <button class="az-pc-shop-btn" type="button" data-store-retry>Cuba Lagi</button></div>';
  grid.querySelector?.('[data-store-retry]')?.addEventListener('click',event=>{
   event.currentTarget.disabled=true;
   event.currentTarget.textContent='Memuatkan…';
   actions.retry?.();
  });
  return;
 }
 const q=(document.querySelector('#azPcShopSearch')?.value||'').trim().toLowerCase();
 let cat=document.querySelector('#azPcShopCategory')?.value||'all',b=document.querySelector('#azPcShopBrand')?.value||'all';const sort=document.querySelector('#azPcShopSort')?.value||'recommended';
 const u=new URL(location.href),priceList=u.searchParams.get('catalog')==='pricelist',model=u.searchParams.get('model')||(/^#VNP-/.test(u.hash)?u.hash.slice(1):'');
 if(model){const target=rows.find(p=>matchesProduct(p,model));if(target){const group=target.type==='custom-pc'?'all':productGroup(target);if(hubGroup!==group){hubGroup=group;page=1;resetDeviceFilters();syncHubNav();}if(u.searchParams.get('section')!==group){u.searchParams.set('section',group);history.replaceState(null,'',u);}}}
 const isPrebuilt=hubGroup==='prebuilt'||hubGroup==='laptops';
 const groupRows=rows.filter(p=>(hubGroup==='all'||productGroup(p)===hubGroup)&&(!priceList||!!p.sourceRecordId));
 const eligible=groupRows.filter(p=>!window.AZOBSSPcVisibility||window.AZOBSSPcVisibility.visible(p,actions.isAdmin?.()));

 const categories=new Set(eligible.map(displayCategory).filter(Boolean));
 // Category is the parent facet. Rebuild brands only after validating it, so
 // unrelated manufacturers cannot leak in from another category or hub group.
 const categoryValues=isPrebuilt?prebuiltCategories.filter(category=>categories.has(category)):[...categories].sort();
 if(!categoryValues.includes(cat))cat='all';
 const categoryRows=cat==='all'?eligible:eligible.filter(p=>displayCategory(p)===cat);
 const brandValues=[...new Set(categoryRows.map(brand))].sort((a,b)=>a==='Others'?1:b==='Others'?-1:a.localeCompare(b));
 for(const [id,values,label,current] of [['azPcShopCategory',categoryValues,'All categories',cat],['azPcShopBrand',brandValues,'All brands',b]]){
  const select=document.getElementById(id);if(!select)continue;
  select.innerHTML=`<option value="all">${label}</option>`+(id==='azPcShopCategory'?categoryOptions(values):values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join(''));
  select.value=values.includes(current)?current:'all';if(id==='azPcShopCategory')cat=select.value;else b=select.value;
 }
 const storeSelect=document.getElementById('azPcShopStore'),useSelect=document.getElementById('azPcShopUse');
 const isAdmin=actions.isAdmin?.()===true;
 const suppliers=isAdmin?new Map(eligible.map(p=>[p.storeId,storeName(p)])):new Map();
 const groupKeys=new Set(eligible.map(p=>window.AZOBSSPcModel?.useGroup(p)));
 function populate(select,entries,label){
   if(!select)return 'all';
   const previous=select.value;
   select.innerHTML='<option value="all">'+label+'</option>'+entries.map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('');
   select.value=entries.some(([id])=>id===previous)?previous:'all';return select.value;
 }
 let store='all';
 if(storeSelect){
  storeSelect.hidden=!isAdmin;
  storeSelect.disabled=!isAdmin;
  if(isAdmin){
   store=populate(storeSelect,[...suppliers].filter(([id])=>id).sort((a,b)=>a[1].localeCompare(b[1])),'All suppliers');
  }else{
   storeSelect.innerHTML='';
  }
 }
 const uses=isPrebuilt?Object.entries(prebuiltUses).filter(([id])=>eligible.some(p=>matchesPrebuiltUse(p,id))):
  Object.entries(useGroups).filter(([id])=>groupKeys.has(id)||id==='drone'&&['accessories','all'].includes(hubGroup));
 const use=populate(useSelect,uses,'All uses');
 renderDeviceFilters(categoryRows,cat);
 const filter=JSON.stringify([q,cat,b,sort,hubGroup,priceList,model,store,use,deviceFilterState]);if(filter!==lastFilter){page=1;lastFilter=filter;}
 let result=eligible.filter(p=>(!model||matchesProduct(p,model))&&(model||(cat==='all'||displayCategory(p)===cat)&&(b==='all'||brand(p)===b))&&(model||(store==='all'||p.storeId===store)&&(use==='all'||(isPrebuilt?matchesPrebuiltUse(p,use):window.AZOBSSPcModel?.useGroup(p)===use)))&&(model||matchesSearch(p,q))&&(model||deviceMatches(p)));
 const priority={laptop:0,desktop:1,'custom-pc':1,hardware:2};
 const categoryRank=p=>window.AZOBSSPcModel?.rank(p)??8;
 result.sort(sort==='recommended'?(a,b)=>(priority[a.type]??2)-(priority[b.type]??2)||(hubGroup==='components'?categoryRank(a)-categoryRank(b):0)||a.price-b.price:sort==='price-desc'?(a,b)=>b.price-a.price:sort==='name'?(a,b)=>a.name.localeCompare(b.name):(a,b)=>a.price-b.price);
 if(hubGroup==='all'&&sort==='recommended'&&!q&&!model&&!priceList&&[cat,b,store,use,...Object.values(deviceFilterState)].every(value=>value==='all')){
  const featured=new Set(result.filter(p=>p.type==='custom-pc').slice(0,2));
  if(featured.size){
   result=result.filter(p=>!featured.has(p));
   result.splice(2,0,...featured);
  }
 }
 const pages=Math.max(1,Math.ceil(result.length/PAGE_SIZE));page=Math.max(1,Math.min(page,pages));
 const start=(page-1)*PAGE_SIZE,shown=result.slice(start,start+PAGE_SIZE);
 const layout=document.getElementById('azPcShopLayout')?.value||'medium';
 grid.classList.add('az-store-grid');if(grid.dataset)grid.dataset.layout=layout;
 grid.innerHTML=shown.length?(actions.catalogMode==='unavailable'?'<div class="az-pc-shop-empty">Memaparkan harga rujukan. <button class="az-pc-shop-btn" type="button" data-store-retry>Cuba Lagi</button></div>':'')+shown.map(layout==='list'?listRow:card).join(''):(model?'<div class="az-pc-shop-empty" role="status"><h3>'+(actions.adminCatalogPending?'Memuatkan katalog admin...':'Produk belum tersedia')+'</h3><p>'+(actions.adminCatalogPending?'Sesi admin sedang disahkan. Katalog penuh akan dimuatkan semula selepas login tersedia.':actions.isAdmin?.()===true?'Produk mungkin disembunyikan, tiada dalam paparan dipilih atau tidak lagi tersedia. Semak All cards dan tetapan Hide/Show.':'Produk ini tidak tersedia atau telah disembunyikan daripada katalog pelanggan.')+'</p><button class="az-pc-shop-btn" type="button" data-store-browse>Lihat semua produk</button> <button class="az-pc-shop-btn" type="button" data-store-retry>Cuba Lagi</button></div>':'<div class="az-pc-shop-empty">No matching products. Try another category or search.</div>');
 refreshNbCardPhotos(grid,shown);
 grid.querySelector?.('[data-store-retry]')?.addEventListener('click',()=>actions.retry?.());
 grid.querySelector?.('[data-store-browse]')?.addEventListener('click',()=>setHubGroup('all'));
 document.querySelector('#azStoreResults').textContent=result.length?`${start+1}–${Math.min(start+PAGE_SIZE,result.length)} of ${result.length.toLocaleString('ms-MY')} options`:'0 options';
 const nav=paginationMarkup(page,pages);
 for(const id of ['azStorePageTop','azStorePageBottom']){
  const pager=document.getElementById(id),key=page+'/'+pages;
  if(pager.dataset?.pagination===key)continue;
  pager.innerHTML=nav;
  if(pager.dataset)pager.dataset.pagination=key;
 }
 const target=model&&[...(grid.querySelectorAll?.('[data-store-product]')||[])].find(el=>{const p=shown.find(p=>p.id===el.dataset.storeProduct);return p&&matchesProduct(p,model);});
 if(target){target.classList.add('az-store-shared');if(sharedFocused!==model){sharedFocused=model;requestAnimationFrame(()=>grid.querySelector('.az-store-shared')?.scrollIntoView({block:'center'}));}}
 else if(!model)sharedFocused='';
 window.dispatchEvent?.(new CustomEvent('azobss:pc-catalog-render'));
}
window.addEventListener?.('azobss:pc-visibility-change',draw);
window.addEventListener?.('azobss:source-prices-change',()=>{if(rows.length)draw();});
window.AZOBSSPcStorefront={render};Object.assign(window.AZOBSSPcStorefront,{productGroup,setHubGroup,isLaptop,isNbLaptop,deviceCpu,deviceGpu,deviceCapacity,deviceScreen,matchesPrebuiltUse,facetKeys,deviceValue,deviceLabel});
})();
