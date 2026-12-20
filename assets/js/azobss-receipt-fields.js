((root, factory) => {
  const fields = factory();
  if (typeof module === 'object' && module.exports) module.exports = fields;
  else root.azReceiptFields = fields;
})(globalThis, () => {
  'use strict';

  const fullCrop = Object.freeze({left:0,top:0,width:10000,height:10000});

  function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
  }

  function receiptDate(text) {
    const dated = text.split('\n').find(line => /\b(?:receipt\s+date|invoice\s+date|date|tarikh)\b/i.test(line));
    for (const input of [dated || '',text]) {
      const iso = /\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(input);
      const local = /\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)\d{2})\b/.exec(input);
      const parts = iso ? iso.slice(1) : local ? [local[3],local[2],local[1]] : [];
      const result = parts.map(part => part.padStart(2,'0')).join('-');
      if (isDate(result)) return result;
    }
    return '';
  }

  function total(lines) {
    const stronger = /^\s*(?:grand\s+total|total\s+(?:due|amount|paid|payable)|amount\s+(?:due|paid|payable)|jumlah\s+(?:besar|bayaran|dibayar|keseluruhan))\b/i;
    const simple = /^\s*(?:total|jumlah)\b(?!\s+(?:item|items|tax|discount|cukai|diskaun))/i;
    for (const pattern of [stronger,simple]) {
      for (const [index,line] of lines.entries()) {
        if (!pattern.test(line)) continue;
        const number = /(?:\b(MYR|RM|SGD|USD|EUR|GBP|THB|IDR|AUD)\s*)?(\d[\d, .]*[.,]\d{2})(?!\d)/gi;
        const next = lines[index + 1] || '';
        const match = [...line.matchAll(number)].at(-1) ||
          (/^\s*(?:(?:MYR|RM|SGD|USD|EUR|GBP|THB|IDR|AUD)\s*)?\d[\d, .]*[.,]\d{2}\s*$/i.test(next) ?
            [...next.matchAll(number)].at(-1) : null);
        if (!match) continue;
        const value = match[2].trim();
        const separator = Math.max(value.lastIndexOf('.'),value.lastIndexOf(','));
        const amount = value.slice(0,separator).replace(/[ .,]/g,'') + '.' + value.slice(separator+1);
        return {amount,currency:match[1]?.toUpperCase().replace(/^RM$/,'MYR') || ''};
      }
    }
    return {amount:'',currency:''};
  }

  function receiptReference(lines) {
    const explicit = /(?:\b(?:receipt|invoice|resit|invois)\s*(?:(?:no(?:\.|\b)|number\b|nombor\b|#)\s*[:#-]?|[:#])|\b(?:no(?:\.|\b)|nombor\b)\s*(?:resit|invois)\b\s*[:#-]?)\s*(.*)$/iu;
    const implicit = /^(?:(?:tax\s+|e[- ]))?(?:receipt|invoice|resit|invois)\s+(\S+)\s*$/iu;
    const token = /^[\p{Letter}\d][\p{Letter}\d./_-]{1,35}$/u;
    const label = /^(?:date|tarikh|total|jumlah|amount|payment|tax|receipt|invoice|resit|invois|number|nombor|no|paid|due)$/i;
    const price = /^(?:(?:RM|MYR|USD|SGD|EUR|GBP|AUD|THB|IDR)\d+(?:[.,]\d{2})?|\d+[.,]\d{2})$/i;
    const date = /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})$/;
    function clean(value) {
      const id = value.replace(/[./]$/,'');
      return token.test(id) && !label.test(id) ? id : '';
    }
    for (const [index,line] of lines.entries()) {
      const match = explicit.exec(line);
      if (!match) continue;
      const remainder = match[1].trim();
      const candidate = clean(remainder ? remainder.split(/\s+/)[0] : (lines[index+1] || ''));
      if (candidate) return candidate;
    }
    for (const line of lines) {
      const candidate = clean(implicit.exec(line)?.[1] || '');
      if (candidate && /\d/.test(candidate) && !date.test(candidate) && !price.test(candidate)) return candidate;
    }
    return '';
  }

  function extract(text) {
    const lines = text.split(/\r?\n/).map(line => line.trim().replace(/\s+/g,' ')).filter(Boolean);
    const pattern = /^(?:supplier|vendor|merchant|pembekal|nama\s+(?:syarikat|kedai))\s*:\s*(.+)$/i;
    const named = lines.map(line => pattern.exec(line)).find(Boolean);
    const header = lines.slice(0,5).find(line => line.length <= 70 && /\p{Letter}{2}/u.test(line) &&
      !/^(?:\d|receipt\b|resit\b|(?:tax\s+)?invoice\b|invois\b|payment\b|cash\b|sale\b|terima kasih\b|date\b|tarikh\b|reference\b|no\.?\s)/i.test(line));
    const payment = total(lines);
    if (payment.amount && !payment.currency && /(?:\bMYR\b|\bRM(?=\s*\d))/i.test(text)) payment.currency = 'MYR';
    return {supplier:(named?.[1] || header || '').slice(0,96),date:receiptDate(text),
      reference:receiptReference(lines),...payment};
  }

  function suggestedName(fields, originalName) {
    const slug = (value, max) => value.normalize('NFKD').replace(/\p{Mark}/gu,'')
      .toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,max).replace(/-+$/,'');
    const suffix = /\.([a-z0-9]{2,8})$/i.exec(originalName)?.[0].toLowerCase() || '';
    const amount = /^\d{1,12}\.\d{2}$/.test(fields.amount) ? fields.amount : '';
    const currency = /^[A-Z]{3}$/.test(fields.currency) ? fields.currency.replace(/^MYR$/,'RM') : '';
    const name = [isDate(fields.date) ? fields.date : '',slug(fields.supplier,48),
      slug(fields.reference,36) || 'RECEIPT',amount && (currency + amount)].filter(Boolean).join('_');
    if (!fields.supplier && !fields.reference && !fields.date && !amount) return '';
    return name + suffix;
  }

  function validCrop(crop) {
    if (!crop || typeof crop !== 'object') return false;
    return ['left','top','width','height'].every(key => Number.isInteger(crop[key]) && crop[key] >= 0) &&
      crop.width >= 1400 && crop.height >= 1400 && crop.left + crop.width <= 10000 && crop.top + crop.height <= 10000;
  }

  // Pick the largest pale region when its edges are distinct from the outer background.
  // A low-contrast or already cropped photo keeps its full frame for manual review.
  function findPaperCrop(pixels,width,height) {
    const edge = [];
    const center = [];
    for (let y=0;y<height;y+=2) {
      for (let x=0;x<width;x+=2) {
        const value = pixels[y*width+x];
        if (y < height*.07 || y > height*.93 || x < width*.07 || x > width*.93) edge.push(value);
        if (y > height*.22 && y < height*.78 && x > width*.22 && x < width*.78) center.push(value);
      }
    }
    const percentile = (values,part) => values.sort((a,b)=>a-b)[Math.floor((values.length-1)*part)];
    const background = percentile(edge,.65);
    const paper = percentile(center,.8);
    if (!(paper >= 130 && paper-background >= 32)) return fullCrop;
    const threshold = Math.max(110,background + (paper-background)*.53);
    const visited = new Uint8Array(pixels.length);
    const queue = new Int32Array(pixels.length);
    let best = null;
    // Join bright paper regions across thin dark text strokes without bridging wide margins.
    function visible(index) {
      if (pixels[index] >= threshold) return true;
      const column = index % width;
      return column > 1 && column < width-2 && pixels[index-2] >= threshold && pixels[index+2] >= threshold;
    }
    function add(index, end) {
      if (visited[index] || !visible(index)) return end;
      visited[index] = 1;
      queue[end] = index;
      return end + 1;
    }
    for (let start=0;start<pixels.length;start++) {
      let end = add(start,0);
      if (!end) continue;
      let left=width, top=height, right=0, bottom=0;
      for (let j=0;j<end;j++) {
        const index = queue[j], x=index%width, y=Math.floor(index/width);
        left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y);
        if (x>0) end=add(index-1,end);
        if (x<width-1) end=add(index+1,end);
        if (y>0) end=add(index-width,end);
        if (y<height-1) end=add(index+width,end);
      }
      if (!best || end>best.count) best={left,top,right,bottom,count:end};
    }
    if (!best || best.count < pixels.length*.15) return fullCrop;
    const boxArea = (best.right-best.left+1)*(best.bottom-best.top+1);
    if (best.count / boxArea < .58 || boxArea >= pixels.length*.95) return fullCrop;
    const left = Math.max(0,Math.floor(10000*best.left/width)-110);
    const top = Math.max(0,Math.floor(10000*best.top/height)-110);
    const right = Math.min(10000,Math.ceil(10000*(best.right+1)/width)+110);
    const bottom = Math.min(10000,Math.ceil(10000*(best.bottom+1)/height)+110);
    const result = {left,top,width:right-left,height:bottom-top};
    return validCrop(result) ? result : fullCrop;
  }

  return {fullCrop,extract,suggestedName,isDate,validCrop,findPaperCrop};
});

