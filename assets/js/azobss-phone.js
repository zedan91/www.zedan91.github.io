// One formatter for account forms and admin documents. Keep country information out of clipboard text.
(() => {
  'use strict';
  const countries = [
  ["🇲🇾", "Malaysia", "60"],
  ["🇸🇬", "Singapore", "65"],
  ["🇮🇩", "Indonesia", "62"],
  ["🇧🇳", "Brunei", "673"],
  ["🇹🇭", "Thailand", "66"],
  ["🇵🇭", "Philippines", "63"],
  ["🇻🇳", "Vietnam", "84"],
  ["🇨🇳", "China", "86"],
  ["🇭🇰", "Hong Kong", "852"],
  ["🇹🇼", "Taiwan", "886"],
  ["🇯🇵", "Japan", "81"],
  ["🇰🇷", "South Korea", "82"],
  ["🇮🇳", "India", "91"],
  ["🇵🇰", "Pakistan", "92"],
  ["🇧🇩", "Bangladesh", "880"],
  ["🇦🇺", "Australia", "61"],
  ["🇳🇿", "New Zealand", "64"],
  ["🇬🇧", "United Kingdom", "44"],
  ["🇺🇸", "United States", "1"],
  ["🇨🇦", "Canada", "1"],
  ["🇸🇦", "Saudi Arabia", "966"],
  ["🇦🇪", "United Arab Emirates", "971"],
  ["🇦🇫", "Afghanistan", "93"],
  ["🇦🇱", "Albania", "355"],
  ["🇩🇿", "Algeria", "213"],
  ["🇦🇸", "American Samoa", "1684"],
  ["🇦🇴", "Angola", "244"],
  ["🇦🇮", "Anguilla", "1264"],
  ["🇦🇬", "Antigua and Barbuda", "1268"],
  ["🇦🇷", "Argentina", "54"],
  ["🇦🇲", "Armenia", "374"],
  ["🇦🇼", "Aruba", "297"],
  ["🇦🇹", "Austria", "43"],
  ["🇦🇿", "Azerbaijan", "994"],
  ["🇧🇭", "Bahrain", "973"],
  ["🇧🇧", "Barbados", "1246"],
  ["🇧🇾", "Belarus", "375"],
  ["🇧🇪", "Belgium", "32"],
  ["🇧🇿", "Belize", "501"],
  ["🇧🇯", "Benin", "229"],
  ["🇧🇲", "Bermuda", "1441"],
  ["🇧🇹", "Bhutan", "975"],
  ["🇧🇴", "Bolivia", "591"],
  ["🇧🇦", "Bosnia and Herzegovina", "387"],
  ["🇧🇼", "Botswana", "267"],
  ["🇧🇷", "Brazil", "55"],
  ["🇮🇴", "British Indian Ocean Territory", "246"],
  ["🇧🇬", "Bulgaria", "359"],
  ["🇧🇫", "Burkina Faso", "226"],
  ["🇧🇮", "Burundi", "257"],
  ["🇰🇭", "Cambodia", "855"],
  ["🇨🇲", "Cameroon", "237"],
  ["🇨🇻", "Cape Verde", "238"],
  ["🇰🇾", "Cayman Islands", "1345"],
  ["🇨🇫", "Central African Republic", "236"],
  ["🇹🇩", "Chad", "235"],
  ["🇨🇱", "Chile", "56"],
  ["🇨🇽", "Christmas Island", "61"],
  ["🇨🇨", "Cocos (Keeling) Islands", "61"],
  ["🇨🇴", "Colombia", "57"],
  ["🇰🇲", "Comoros", "269"],
  ["🇨🇰", "Cook Islands", "682"],
  ["🇨🇷", "Costa Rica", "506"],
  ["🇭🇷", "Croatia", "385"],
  ["🇨🇺", "Cuba", "53"],
  ["🇨🇾", "Cyprus", "357"],
  ["🇨🇿", "Czech Republic", "420"],
  ["🇨🇩", "Democratic Republic of the Congo", "243"],
  ["🇩🇰", "Denmark", "45"],
  ["🇩🇯", "Djibouti", "253"],
  ["🇩🇲", "Dominica", "1767"],
  ["🇩🇴", "Dominican Republic", "1809"],
  ["🇩🇴", "Dominican Republic", "1829"],
  ["🇩🇴", "Dominican Republic", "1849"],
  ["🇹🇱", "East Timor", "670"],
  ["🇪🇨", "Ecuador", "593"],
  ["🇪🇬", "Egypt", "20"],
  ["🇸🇻", "El Salvador", "503"],
  ["🇬🇶", "Equatorial Guinea", "240"],
  ["🇪🇷", "Eritrea", "291"],
  ["🇪🇪", "Estonia", "372"],
  ["🇪🇹", "Ethiopia", "251"],
  ["🇫🇰", "Falkland Islands", "500"],
  ["🇫🇴", "Faroe Islands", "298"],
  ["🇫🇲", "Federated States of Micronesia", "691"],
  ["🇫🇯", "Fiji", "679"],
  ["🇫🇮", "Finland", "358"],
  ["🇫🇷", "France", "33"],
  ["🇬🇫", "French Guiana", "594"],
  ["🇵🇫", "French Polynesia", "689"],
  ["🇬🇦", "Gabon", "241"],
  ["🇬🇪", "Georgia", "995"],
  ["🇩🇪", "Germany", "49"],
  ["🇬🇭", "Ghana", "233"],
  ["🇬🇮", "Gibraltar", "350"],
  ["🇬🇷", "Greece", "30"],
  ["🇬🇱", "Greenland", "299"],
  ["🇬🇩", "Grenada", "1473"],
  ["🇬🇵", "Guadeloupe", "590"],
  ["🇬🇺", "Guam", "1671"],
  ["🇬🇹", "Guatemala", "502"],
  ["🇬🇬", "Guernsey", "44"],
  ["🇬🇳", "Guinea", "224"],
  ["🇬🇼", "Guinea-Bissau", "245"],
  ["🇬🇾", "Guyana", "592"],
  ["🇭🇹", "Haiti", "509"],
  ["🇭🇳", "Honduras", "504"],
  ["🇭🇺", "Hungary", "36"],
  ["🇮🇸", "Iceland", "354"],
  ["🇮🇷", "Iran", "98"],
  ["🇮🇶", "Iraq", "964"],
  ["🇮🇪", "Ireland", "353"],
  ["🇮🇲", "Isle of Man", "44"],
  ["🇮🇱", "Israel", "972"],
  ["🇮🇹", "Italy", "39"],
  ["🇨🇮", "Ivory Coast", "225"],
  ["🇯🇲", "Jamaica", "1876"],
  ["🇯🇪", "Jersey", "44"],
  ["🇯🇴", "Jordan", "962"],
  ["🇰🇿", "Kazakhstan", "76"],
  ["🇰🇿", "Kazakhstan", "77"],
  ["🇰🇪", "Kenya", "254"],
  ["🇰🇮", "Kiribati", "686"],
  ["🇰🇼", "Kuwait", "965"],
  ["🇰🇬", "Kyrgyzstan", "996"],
  ["🇱🇦", "Laos", "856"],
  ["🇱🇻", "Latvia", "371"],
  ["🇱🇧", "Lebanon", "961"],
  ["🇱🇸", "Lesotho", "266"],
  ["🇱🇷", "Liberia", "231"],
  ["🇱🇾", "Libya", "218"],
  ["🇱🇮", "Liechtenstein", "423"],
  ["🇱🇹", "Lithuania", "370"],
  ["🇱🇺", "Luxembourg", "352"],
  ["🇲🇴", "Macau", "853"],
  ["🇲🇬", "Madagascar", "261"],
  ["🇲🇼", "Malawi", "265"],
  ["🇲🇻", "Maldives", "960"],
  ["🇲🇱", "Mali", "223"],
  ["🇲🇹", "Malta", "356"],
  ["🇲🇭", "Marshall Islands", "692"],
  ["🇲🇶", "Martinique", "596"],
  ["🇲🇷", "Mauritania", "222"],
  ["🇲🇺", "Mauritius", "230"],
  ["🇾🇹", "Mayotte", "262"],
  ["🇲🇽", "Mexico", "52"],
  ["🇲🇩", "Moldova", "373"],
  ["🇲🇨", "Monaco", "377"],
  ["🇲🇳", "Mongolia", "976"],
  ["🇲🇸", "Montserrat", "1664"],
  ["🇲🇦", "Morocco", "212"],
  ["🇲🇿", "Mozambique", "258"],
  ["🇳🇦", "Namibia", "264"],
  ["🇳🇷", "Nauru", "674"],
  ["🇳🇵", "Nepal", "977"],
  ["🇳🇱", "Netherlands", "31"],
  ["🇳🇨", "New Caledonia", "687"],
  ["🇳🇮", "Nicaragua", "505"],
  ["🇳🇪", "Niger", "227"],
  ["🇳🇬", "Nigeria", "234"],
  ["🇳🇺", "Niue", "683"],
  ["🇳🇫", "Norfolk Island", "672"],
  ["🇰🇵", "North Korea", "850"],
  ["🇲🇵", "Northern Mariana Islands", "1670"],
  ["🇳🇴", "Norway", "47"],
  ["🇴🇲", "Oman", "968"],
  ["🇵🇼", "Palau", "680"],
  ["🇵🇦", "Panama", "507"],
  ["🇵🇬", "Papua New Guinea", "675"],
  ["🇵🇾", "Paraguay", "595"],
  ["🇵🇪", "Peru", "51"],
  ["🇵🇳", "Pitcairn Islands", "64"],
  ["🇵🇱", "Poland", "48"],
  ["🇵🇹", "Portugal", "351"],
  ["🇵🇷", "Puerto Rico", "1787"],
  ["🇵🇷", "Puerto Rico", "1939"],
  ["🇶🇦", "Qatar", "974"],
  ["🇲🇰", "Republic of Macedonia", "389"],
  ["🇨🇬", "Republic of the Congo", "242"],
  ["🇷🇴", "Romania", "40"],
  ["🇷🇺", "Russia", "7"],
  ["🇷🇼", "Rwanda", "250"],
  ["🇷🇪", "Réunion", "262"],
  ["🇸🇭", "Saint Helena", "290"],
  ["🇰🇳", "Saint Kitts and Nevis", "1869"],
  ["🇱🇨", "Saint Lucia", "1758"],
  ["🇵🇲", "Saint Pierre and Miquelon", "508"],
  ["🇻🇨", "Saint Vincent and the Grenadines", "1784"],
  ["🇼🇸", "Samoa", "685"],
  ["🇸🇲", "San Marino", "378"],
  ["🇸🇳", "Senegal", "221"],
  ["🇷🇸", "Serbia", "381"],
  ["🇸🇨", "Seychelles", "248"],
  ["🇸🇱", "Sierra Leone", "232"],
  ["🇸🇰", "Slovakia", "421"],
  ["🇸🇮", "Slovenia", "386"],
  ["🇸🇧", "Solomon Islands", "677"],
  ["🇸🇴", "Somalia", "252"],
  ["🇿🇦", "South Africa", "27"],
  ["🇬🇸", "South Georgia", "500"],
  ["🇸🇸", "South Sudan", "211"],
  ["🇪🇸", "Spain", "34"],
  ["🇱🇰", "Sri Lanka", "94"],
  ["🇸🇩", "Sudan", "249"],
  ["🇸🇷", "Suriname", "597"],
  ["🇸🇯", "Svalbard and Jan Mayen", "4779"],
  ["🇸🇿", "Swaziland", "268"],
  ["🇸🇪", "Sweden", "46"],
  ["🇨🇭", "Switzerland", "41"],
  ["🇸🇾", "Syria", "963"],
  ["🇸🇹", "São Tomé and Príncipe", "239"],
  ["🇹🇯", "Tajikistan", "992"],
  ["🇹🇿", "Tanzania", "255"],
  ["🇧🇸", "The Bahamas", "1242"],
  ["🇬🇲", "The Gambia", "220"],
  ["🇹🇬", "Togo", "228"],
  ["🇹🇰", "Tokelau", "690"],
  ["🇹🇴", "Tonga", "676"],
  ["🇹🇹", "Trinidad and Tobago", "1868"],
  ["🇹🇳", "Tunisia", "216"],
  ["🇹🇷", "Turkey", "90"],
  ["🇹🇲", "Turkmenistan", "993"],
  ["🇹🇻", "Tuvalu", "688"],
  ["🇺🇬", "Uganda", "256"],
  ["🇺🇦", "Ukraine", "380"],
  ["🇺🇾", "Uruguay", "598"],
  ["🇺🇿", "Uzbekistan", "998"],
  ["🇻🇺", "Vanuatu", "678"],
  ["🇻🇪", "Venezuela", "58"],
  ["🇼🇫", "Wallis and Futuna", "681"],
  ["🇪🇭", "Western Sahara", "212"],
  ["🇾🇪", "Yemen", "967"],
  ["🇿🇲", "Zambia", "260"],
  ["🇿🇼", "Zimbabwe", "263"]
];
  const codes = [...new Set(countries.map(row=>row[2]))].sort((a,b)=>b.length-a.length);
  const fields = [
    '[data-country-phone] input[type="tel"]','#azRegEditPhone','#salesReceiptCustomerPhone',
    '#azBizPartyPhone','#azBizPOShipPhone','input[data-sl-field="phone"]',
    '#counterForm input[name="customerPhone"]','#notePhone','#intakeManualForm input[name="phone"]','#dropForm input[name="phone"]'
  ].join(',');
  const originals = new WeakMap();
  const digits = value => String(value ?? '').replace(/\D/g,'');
  const tidy = value => String(value ?? '').trim().replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'').replace(/[\u2010-\u2015\u2212]/g,'-');
  function parts(value, selected='') {
    const raw = tidy(value);
    const num = digits(raw);
    if (!num || !/^\+?[\d\s().-]+$/.test(raw)) return {display:raw, stored:raw, dial:''};
    const intl = num.startsWith('00') || (raw.startsWith('+') && !num.startsWith('0'));
    const full = num.replace(/^00/,'');
    const myPrefix = /^600?[1-9]\d{7,9}$/.test(full);
    if (intl && !myPrefix) {
      const dial = codes.find(c=>full.startsWith(c) && full.length>c.length+3) || '';
      return {display:full,stored:'+'+full,dial,foreign:true};
    }
    if (selected && selected!=='60' && !intl) {
      return {display:num,stored:'+'+selected+num,dial:selected,foreign:true};
    }
    let local = myPrefix ? '0'+full.slice(2).replace(/^0/,'') : num;
    if (/^1\d{8,9}$/.test(local)) local='0'+local;
    if (/^0[1-9]\d{7,9}$/.test(local)) return {display:local,stored:'+60'+local.slice(1),dial:'60'};
    return {display:num,stored:num,dial:''};
  }
  const display = value=>parts(value).display;
  function country(code) {
    if(!code)return '';
    const names=countries.filter(c=>c[2]===code).map(c=>c[1]);
    return names.length>3 ? 'International (+'+code+')' : names.join(' / ')+' (+'+code+')';
  }
  const title = value=>country(parts(value).dial);
  function set(input,value) {
    const p=parts(value);
    input.value=p.display;
    input.title=country(p.dial);
    originals.set(input,{shown:p.display,raw:String(value??'').trim(),foreign:p.foreign});
  }
  function read(input) {
    if(!input)return '';
    const old=originals.get(input);
    return old && old.shown===input.value ? old.raw : input.value.trim();
  }
  function update(input,final=false,event=null) {
    const row=input.closest('[data-country-phone]');
    const selected=row?.querySelector('input[id$="Dial"]')?.value || '';
    const value=input.value, n=digits(value), old=originals.get(input);
    if(!row && old?.shown===value && !event && !old.pending) return;
    const formatted=tidy(value)!==n;
    const complete=final || formatted || event?.inputType==='insertFromPaste' || !event?.inputType || event.data?.length>1;
    const international=/^(?:\+|00)/.test(value.trim())&&!/^\+0[1-9]/.test(value.trim());
    // Keep the prefix intact while the user types an international number digit by digit.
    if(row && !n && !value.trim()){input.title=country(selected);return;}
    if(!final && international && (n.length<8 || (event?.data?.length===1 && event.inputType==='insertText'))){input.title='';return;}
    let p=parts(value,selected);
    if(row && international && p.dial && p.dial!==selected) {
      const option=row.querySelector('[data-dial="'+p.dial+'"]');
      if(option)option.click();
      else return;
    }
    if(row && p.foreign && international && p.dial)p.display=p.stored.slice(1+p.dial.length);
    if(row && !p.dial && !international)p.dial=selected;
    if(!complete && !international && !formatted && n[0]!=='0')p.display=n;
    if(!row && !international && old?.foreign && !formatted && n && n[0]!=='0' && event?.inputType!=='insertFromPaste' && (event?.data?.length||0)<=1) p=parts('+'+n);
    const cursor=input.selectionStart??value.length;
    if(value!==p.display){
      const right=digits(value.slice(cursor)).length;
      input.value=p.display;
      const pos=Math.max(0,p.display.length-right);
      input.setSelectionRange(pos,pos);
    }
    input.title=country(p.dial);
    if(!row)originals.set(input,{shown:p.display,raw:p.foreign?p.stored:p.display,foreign:p.foreign,pending:!complete});
  }
  for(const type of ['input','change','focusout'])document.addEventListener(type,event=>{
    const input=event.target;
    if(!event.isComposing && input.matches?.(fields))update(input,type!=='input',type==='input'?event:null);
  },true);
  window.AZPhone=Object.freeze({countries,parts,display,title,country,set,read});
})();
