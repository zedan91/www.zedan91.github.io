
(function(root){
  'use strict';
  const accessories=Object.freeze({
    adapter:'Pengecas / Adapter',
    bag:'Beg Laptop',
    mouse:'Tetikus',
    keyboard:'Papan Kekunci',
    pendrive:'Pendrive / USB',
    cable:'Kabel',
    storage:'Storan Luaran'
  });
  function accessoryKeys(values){
    if(!Array.isArray(values))return [];
    const wanted=new Set(values);
    return Object.keys(accessories).filter(key=>wanted.has(key));
  }
  function accessoryText(selections,notes){
    return [...accessoryKeys(selections).map(key=>accessories[key]),String(notes||'').trim()]
      .filter(Boolean).join(', ');
  }
  const api={accessories,accessoryKeys,accessoryText};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.AZOBSSServiceIntakeAccessories=api;
})(globalThis);

