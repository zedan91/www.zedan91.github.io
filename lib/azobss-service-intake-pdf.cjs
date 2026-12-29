'use strict';

const {readFileSync}=require('node:fs');
const {join}=require('node:path');

const logo=readFileSync(join(__dirname,'..','favicon-192x192.png'));
const business='AZOBSS ENTERPRISE | SSM: 202603287983 (CT0171167-W)';
const website='www.azobss.com';
const documentTitle='SERVICE NOTE';
const formatDate=new Intl.DateTimeFormat('ms-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'});
const statusLabels={received:'Barang diterima',checking:'Dalam pemeriksaan',assessed:'Anggaran tersedia',collected:'Barang dipulangkan'};
const money=sen=>'RM'+(sen/100).toFixed(2);

async function serviceNotePdf(record,details,signature,PDFDocument,store){
  const pdf=new PDFDocument({
    size:'A4',margins:{left:42,right:42,top:116,bottom:68},bufferPages:true,
    info:{Title:'Service Note '+record.reference,Author:'AZOBSS ENTERPRISE'}
  });
  const read=pdf.toArray().then(parts=>Buffer.concat(parts));
  const left=pdf.page.margins.left;
  const width=pdf.page.width-left-pdf.page.margins.right;
  const ink='#142439',muted='#466078',green='#12705c';
  const line=(value,options={})=>pdf.font(options.bold?'Helvetica-Bold':'Helvetica')
    .fontSize(options.size||10).fillColor(options.color||ink)
    .text(String(value),left,pdf.y,{width,lineGap:2});
  function keepTogether(height){
    if(pdf.y+height>pdf.page.height-pdf.page.margins.bottom)pdf.addPage();
  }
  function section(title){
    keepTogether(42);
    pdf.moveDown(.65);
    line(title,{bold:true,size:12,color:green});
    pdf.moveDown(.25);
  }
  function field(label,value){
    if(!value)return;
    keepTogether(30);
    line(label,{bold:true,size:9,color:muted});
    line(value);
    pdf.moveDown(.32);
  }

  line('Tarikh serahan: '+formatDate.format(record.receivedAtMs),{color:muted});

  section('Maklumat pelanggan');
  field('Nama',record.name);
  field('No. telefon','+'+record.phone);

  section('Barang diterima');
  field('Peranti',[details.deviceType,details.brand,details.model].filter(Boolean).join(' '));
  field('No. siri',details.serial);
  field('Spesifikasi',details.specs);
  field('Aksesori ditinggalkan',details.accessories);
  field('Keadaan semasa',details.condition);
  field('Masalah dilaporkan',details.problem);
  field('Pemeriksaan awal',details.assessment);

  section('Anggaran dan status');
  const min=details.estimateMinSen,max=details.estimateMaxSen;
  const estimate=min==null?'Belum ditentukan':min===max?money(min):money(min)+' - '+money(max);
  field('Anggaran kasar',estimate);
  field('Status',statusLabels[details.status]||statusLabels.received);
  keepTogether(26);
  line('Harga akhir disahkan selepas pemeriksaan. Pembaikan dibuat selepas persetujuan pelanggan.',{size:9,color:muted});

  if(signature){
    keepTogether(145);
    section('Tandatangan bukti serahan');
    const signatureTop=pdf.y;
    pdf.roundedRect(left,signatureTop,196,80,5).strokeColor('#c7d9e0').lineWidth(1).stroke();
    pdf.image(signature,left+4,signatureTop+4,{fit:[188,72],align:'center',valign:'center'});
    pdf.y=signatureTop+86;
    if(record.originalSigner&&record.originalSigner!==record.name){
      line('Nama semasa serahan: '+record.originalSigner,{size:9,color:muted});
    }
    line('Ditandatangani pada '+formatDate.format(record.receivedAtMs),{size:9,color:muted});
  }else{
    section('Bukti serahan');
    line('Serahan direkodkan oleh admin. Tiada tandatangan pelanggan direkodkan.',{size:9,color:muted});
  }

  const pages=pdf.bufferedPageRange();
  for(let i=pages.start;i<pages.start+pages.count;i++){
    pdf.switchToPage(i);
    pdf.rect(0,0,pdf.page.width,92).fill('#eef1f5');
    pdf.rect(0,92,pdf.page.width,4).fill('#10b981');
    pdf.image(logo,left,18,{width:31,height:31});
    const brandX=left+41;
    pdf.font('Helvetica-Bold').fontSize(31).fillColor('#374151')
      .text('AZOBSS',brandX,19,{lineBreak:false});
    const brandCenter=brandX+pdf.widthOfString('AZOBSS')/2;
    const brandWidth=(brandCenter-left)*2;
    pdf.fontSize(7.6).fillColor('#566a81')
      .text(website,left,53,{width:brandWidth,align:'center',lineBreak:false});
    pdf.fontSize(6.5)
      .text(business,left,68,{width:brandWidth,align:'center',lineBreak:false});
    pdf.fontSize(16).fillColor('#374151')
      .text(documentTitle,left,19,{width,align:'right',lineBreak:false});
    pdf.font('Helvetica').fontSize(9).fillColor(muted)
      .text(record.reference,left,48,{width,align:'right',lineBreak:false});

    const bottom=pdf.page.margins.bottom;
    const footerY=pdf.page.height-56;
    pdf.page.margins.bottom=14;
    pdf.moveTo(left,footerY).lineTo(left+width,footerY).strokeColor('#cbd5e1').lineWidth(.7).stroke();
    pdf.font('Helvetica-Bold').fontSize(7).fillColor(muted)
      .text(business+' | '+website,left,footerY+12,{lineBreak:false});
    pdf.font('Helvetica').fontSize(7.5)
      .text('Halaman '+(i-pages.start+1)+' / '+pages.count,left,footerY+12,{width,align:'right',lineBreak:false})
      .text('Dokumen ini merekodkan serahan barang untuk servis.',left,footerY+28,{lineBreak:false});
    if(store){
      const contact=store.phone+' | '+store.address;
      pdf.fontSize(6.5);
      if(pdf.widthOfString(contact)>width)pdf.fontSize(5.8);
      pdf.text(contact,left,footerY+20,{width,ellipsis:true,height:8,lineBreak:false});
    }
    pdf.page.margins.bottom=bottom;
  }
  pdf.end();
  return read;
}

module.exports={serviceNotePdf};

