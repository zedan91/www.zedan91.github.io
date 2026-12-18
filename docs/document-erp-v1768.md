# AZOBSS ERP and integrations v1768

Buka **Admin → Document Manager → ERP integrations & business management**.

## Gmail

1. Cipta label Gmail khusus untuk invois dan resit pembekal. Tetapkan filter yang sesuai pada akaun yang diluluskan. Benarkan OAuth dengan scope `https://www.googleapis.com/auth/gmail.readonly`.
2. Simpan Client ID, Client Secret, refresh token, nama pengenal mailbox yang stabil dan ID label tersuai bermula dengan `Label_` melalui pemboleh ubah backend dalam contoh environment.
3. Gunakan **Search supplier emails** dengan julat 1 hingga 90 hari dan alamat e-mel pembekal jika perlu. Pilih lampiran secara manual dan folder Document Manager yang sesuai.
4. Import memeriksa label dan format fail semula di backend. Lampiran yang sama dipadankan dengan salinan beridentiti SHA-256 sedia ada. Rekod import memaut kepada dokumen asal yang tersimpan secara peribadi di bucket AZOBSS.

Gmail API digunakan bagi bacaan sahaja. Rekod mesej atau lampiran di luar label yang dikonfigurasi tidak boleh diimport. OAuth API sebenar memerlukan konfigurasi dan persetujuan pemilik akaun serta keperluan pengesahan aplikasi Google yang berkaitan. [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) dan [List Gmail messages](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list).

## MyInvois sandbox

1. Daftar ERP melalui portal MyInvois pre-production dan dapatkan Client ID dan Client Secret sandbox. Gunakan credential tersebut pada backend. Sediakan `AZOBSS_MYINVOIS_SANDBOX_SUPPLIER_JSON` dengan maklumat pembekal sandbox yang sah.
2. Profil pembekal memerlukan `name`, `tin`, `idType`, `idValue`, `sst`, `ttx`, `phone`, `address`, `city`, `postcode`, `state`, `msic` dan `activity`. Medan `email` pilihan. Gunakan nombor identiti dan kod sebenar yang disahkan untuk sandbox. Jangan gunakan data contoh untuk pengeluaran invois rasmi.
3. Cari resit atau invois berbayar dalam Sales & Receipts. Sediakan butiran pembeli dan baris invois. Jumlah item termasuk cukai mesti sama dengan amaun jualan disahkan. Muat turun draf UBL JSON jika diperlukan dan semak data serta SHA-256 sebelum menekan **Approve reviewed draft**.
4. Hanya apabila ujian sandbox dipersetujui, tetapkan `AZOBSS_MYINVOIS_ENABLE_SANDBOX_SUBMISSION=true`. Backend menggunakan endpoint **preprod-api.myinvois.hasil.gov.my** yang tetap. Ia menyemak TIN pembekal dan pembeli melalui sandbox, menyimpan hasil semakan, dan memerlukan pengesahan khusus penghantaran.
5. Semak status melalui **Check sandbox status**. Status submitted ialah penerimaan awal. Valid hanya dipaparkan apabila status dokumen daripada MyInvois disahkan. Jika respons penghantaran tidak pasti, rekod menjadi unknown dan penghantaran semula automatik dihalang. Rujuk UID sandbox pada portal untuk menyemak dokumen berkenaan.

Skop draf versi ini adalah invois individu domestik dalam MYR dengan kuantiti unit bulat, harga seunit dan cukai peratusan atau pengecualian eksplisit. Versi dokumen UBL 1.0 sandbox digunakan. Kredit nota, debit nota, refund nota, self-billing, invois konsolidasi, kadar pertukaran mata wang, caj tambahan berasingan, cukai per unit dan tandatangan v1.1 memerlukan pelaksanaan khusus sebelum penggunaan rasmi. Tiada endpoint penghantaran production untuk modul ini. [Invoice v1.0](https://sdk.myinvois.hasil.gov.my/documents/invoice-v1-0/), [sandbox environment](https://sdk.myinvois.hasil.gov.my/faq/), [Submit Documents](https://sdk.myinvois.hasil.gov.my/einvoicingapi/02-submit-documents/) dan [Get Submission](https://sdk.myinvois.hasil.gov.my/einvoicingapi/06-get-submission/).

## Pengurusan ERP

- **Supplier directory** menyimpan contact dan tempoh kredit pembekal. Rekod PO boleh diluluskan atau dibatalkan. Penerimaan dipaut kepada rekod pembelian yang telah diluluskan dalam Business Finance apabila pembekal, tarikh, jumlah kuantiti dan kos seunit sepadan. Keluaran stok dan penerimaan stok terus diurus oleh Fasa 4.
- **Supplier & financial analytics** menyediakan jumlah pembelian, baki yang telah dipadankan ke bank, baki belum bayar, anggaran baki lewat berdasarkan tempoh kredit pembekal, purata kos SKU berwajaran dan keuntungan operasi bagi tempoh yang dipilih. Eksport PDF, CSV atau XLSX tersedia.
- **Business reminders** menyediakan reminder manual dan paparan invois pembekal, waranti, RMA, PO serta backup gagal yang memerlukan perhatian. Reminder dipaparkan dalam dashboard pentadbir.
- **Advanced receipt review** menyemak semula hasil OCR yang disimpan, memaparkan perbezaan serta bukti teks subtotal dan cukai. Jika API AI dikonfigurasi, pentadbir boleh memilih untuk menghantar teks OCR yang disimpan kepada penyedia AI. Cadangan mesti mempunyai bukti teks yang sepadan. Ia tidak mengubah rekod atau harga secara automatik.

Laporan keuntungan masih terhad kepada jualan berdaftar dan perbelanjaan operasi yang diluluskan. Refund, susut nilai dan cukai memerlukan pelarasan berasingan. Rekod ERP disimpan dengan penyulitan Business Finance sedia ada. Backup Fasa 5 meliputi koleksi ERP baharu dan memerlukan kunci Finance asal untuk restore. Gunakan fail rules tambahan dan kekalkan semua rahsia pada backend.

Rujukan pilihan AI [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs).
