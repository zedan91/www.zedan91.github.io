'use strict';

const vendor = new URL('/assets/vendor/document-ocr/',self.location.origin);

async function model(language) {
  importScripts(new URL(language+'.traineddata.js',vendor).href);
  const encoded = self.azDocumentOcrLanguageData;
  delete self.azDocumentOcrLanguageData;
  const compressed = Uint8Array.from(atob(encoded),char=>char.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

self.addEventListener('message',async ({data}) => {
  let api;
  try {
    importScripts(new URL('tesseract-core-lstm.js',vendor).href);
    const core = await self.TesseractCore({
      locateFile: name => new URL(name,vendor).href,
      TesseractProgress: percent => self.postMessage({progress:Math.max(0,Math.min(100,percent))})
    });
    for (const language of ['eng','msa']) core.FS.writeFile('/'+language+'.traineddata',await model(language));
    api = new core.TessBaseAPI();
    if (api.Init(null,'eng+msa',1) !== 0) throw Error('Cannot initialize OCR models.');
    api.SetVariable('tessedit_pageseg_mode','11');
    core.FS.writeFile('/input',new Uint8Array(data));
    if (api.SetImageFile(1,0) !== 0 || api.Recognize(null) !== 0) throw Error('Cannot read the receipt image.');
    self.postMessage({result:{text:api.GetUTF8Text(),confidence:api.MeanTextConf()}});
  } catch {
    self.postMessage({error:'OCR could not read this receipt. Try again or enter the details manually.'});
  } finally {
    if (api) {
      api.End();
      api.delete();
    }
  }
},{once:true});

