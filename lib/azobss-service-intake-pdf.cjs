'use strict';


const formatDate=new Intl.DateTimeFormat('ms-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'});
const statusLabels={received:'Barang diterima',checking:'Dalam pemeriksaan',assessed:'Anggaran tersedia',collected:'Barang dipulangkan'};
const money=sen=>'RM'+(sen/100).toFixed(2);

async function serviceNotePdf(record,details,signature,PDFDocument){
  const pdf=new PDFDocument({
    size:'A4',margin:44,bufferPages:true,
    info:{Title:'Nota Serahan Servis '+record.reference,Author:'AZOBSS ENTERPRISE'}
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

  line('AZOBSS ENTERPRISE',{bold:true,size:19});
  line('www.azobss.com',{size:10,color:muted});
  pdf.moveDown(.85);
  line('NOTA SERAHAN SERVIS',{bold:true,size:22});
  line(record.reference,{bold:true,size:13,color:green});
  line('Tarikh serahan: '+formatDate.format(record.receivedAtMs),{color:muted});
  pdf.moveDown(.7);
  pdf.moveTo(left,pdf.y).lineTo(left+width,pdf.y).strokeColor('#44b6a1').lineWidth(2).stroke();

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
    const bottom=pdf.page.margins.bottom;
    pdf.page.margins.bottom=22;
    pdf.font('Helvetica').fontSize(8).fillColor(muted)
      .text(record.reference+'  |  '+(i-pages.start+1)+' / '+pages.count,left,pdf.page.height-34,{width,lineBreak:false,align:'right'});
    pdf.page.margins.bottom=bottom;
  }
  pdf.end();
  return read;
}

module.exports={serviceNotePdf};

