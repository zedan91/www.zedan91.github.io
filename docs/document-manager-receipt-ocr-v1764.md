# Document Manager v1764 • OCR resit

Dokumen Fasa 2 boleh diproses dari **Admin → Document Manager → dokumen → Receipt OCR & crop**.

1. Buka foto JPEG, PNG atau WEBP, atau buka halaman PDF.
2. Semak crop automatik. **Adjust crop margins** membenarkan pembetulan manual. **Download cropped copy** menghasilkan PNG berasingan.
3. Pilih **Run OCR** untuk membaca Bahasa Melayu dan Inggeris. Jika PDF mengandungi lapisan teks yang mencukupi, sistem membaca teks tersebut.
4. Semak atau betulkan pembekal, nombor resit, tarikh, mata wang, jumlah dan teks. **Save receipt** menyimpan data semakan dalam Firestore. Pilihan **Use suggested file name** menerapkan nama cadangan pada tajuk dan nama muat turun dari paparan admin.

Nama mengikuti format tarikh, pembekal, rujukan dan jumlah yang diketahui. Fail asal dan nama asal kekal dalam rekod. Crop disimpan sebagai koordinat dan PNG boleh dijana semula dari fail asal. Laluan teks dan tajuk menggunakan gabungan awalan bidang penting serta petikan OCR untuk carian. Teks OCR yang disimpan terhad kepada 12,000 aksara.

## Pengoperasian

- OCR berjalan dalam pelayar dengan enjin WASM Tesseract.js Core dan model Bahasa Melayu serta Inggeris yang dihoskan bersama aset laman. Semak fail lesen dan sumber model dalam `assets/vendor/document-ocr`. Tiada perubahan pada konfigurasi peranan, indeks atau storan v1763 diperlukan.
- Foto diproses satu demi satu. Untuk PDF, proses satu halaman yang dipilih dan semak keputusan sebelum menyimpannya. Auto crop menggunakan kontras kertas dan latar belakang. Jika sempadan kurang jelas, semak bingkai penuh atau laraskan margin.
- Jika OCR gagal, input manual kekal tersedia. Keputusan OCR memerlukan semakan manusia sebelum digunakan sebagai rekod urus niaga.
- Uji di projek Firebase staging berasingan sebelum menerbitkan. Kekalkan akses bucket peribadi dan rules Firestore sedia ada. ZIP ini calon keluaran dan tidak dihantar ke pemantau deployment.

[Rujukan Tesseract.js](https://github.com/naptha/tesseract.js) · [Model Tesseract](https://github.com/tesseract-ocr/tessdata_best) · [Panduan Document Manager Fasa 1](document-manager-v1762.md)

