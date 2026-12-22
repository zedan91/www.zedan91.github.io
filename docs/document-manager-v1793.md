# Document Manager dan ERP v1793

Calon staging berdasarkan arkib v1792, SHA-256 ce05d31acf80a08be4d92a691ff167a295db2a570aacbe365da700fe088f5e8f.

## Perubahan

- Carian teks penuh OCR, julat tarikh dan amaun, penapis status, pembekal, nombor siri, pembayaran dan dokumen. Susunan nama dan amaun berindeks, pagination dan carian dokumen lama.
- Pengurusan folder dengan warna, ikon, susunan, arkib, pemulihan, gabungan serta kawalan akses mengikut kebenaran.
- OCR setempat dengan butiran resit dan barangan, PDF berbilang halaman sehingga 20 halaman, putaran, pilihan kontras, pembetulan perspektif, salinan diproses dan draf peranti disulitkan. Fail asal kekal boleh dimuat turun.
- Import dari folder Google Drive peribadi serta ZIP dengan had pengekstrakan, semakan laluan dan pencegahan import berulang. Rekod audit backup dan restore.
- Padanan imej dan teks OCR bagi cadangan dokumen pendua, dengan kelulusan pengguna.
- Rekod pemulangan pelanggan dan pembekal, pelarasan stok, aset, waranti, susut nilai, cukai dan laporan keuntungan.
- MyInvois Sandbox menyokong invois, credit note, debit note, refund note dan consolidated invoice.
- Kawalan pilihan untuk pengimbasan ClamAV, pendaftaran authenticator TOTP di panel admin dan staf, cabaran login dan tuntutan faktor kedua Firebase ID token yang telah disahkan.

## Konfigurasi staging

Gunakan projek Firebase staging dan bucket peribadi khusus. Gabungkan semua indeks dalam document-manager.firestore-indexes.json dengan indeks projek terdahulu dan tunggu sehingga tersedia. Admin perlu menyediakan indeks nama dan amaun melalui butang Prepare sorting index sebelum aktivasi susunan global. Pemulihan backup lama boleh menyebabkan indeks perlu disediakan sekali lagi.

Folder Google Drive untuk import mesti peribadi dan berasingan daripada rekod pelanggan. Gunakan pemboleh ubah dalam document-manager.env.example. Semak kapasiti storage dan kadar sebenar sebelum menetapkan had atau anggaran caj.

Untuk ClamAV, sediakan daemon pada rangkaian peribadi dan pangkalan tandatangan dikemas kini melalui freshclam. Tetapkan had pengimbasan sekurang-kurangnya sebesar had muat naik, dengan AlertExceedsMax dan AlertEncrypted. Apabila pengimbas diwajibkan, kegagalan sambungan atau keputusan meragukan menghasilkan penolakan sementara. Fail tidak dihantar kepada perkhidmatan imbasan awam.

Firebase Identity Platform TOTP telah diuji dengan akaun sintetik staging. Gating MFA hanya akan berfungsi untuk sesi yang membawa tuntutan faktor kedua yang sah. Sebelum mewajibkan MFA dalam produksi, aktifkan provider TOTP dalam projek Identity Platform yang betul. Admin dan staf perlu mendaftar menggunakan Set up authenticator, keluar, dan log masuk semula dengan TOTP. Sahkan setiap akaun yang memerlukan akses sebelum menetapkan AZOBSS_DOCUMENT_REQUIRE_MFA=true. Uji juga aliran Google sebenar jika akaun bergantung padanya. Konfigurasi awal staging dikembalikan selepas ujian.
Rujuk https://firebase.google.com/docs/auth/web/totp-mfa.

OCR tempatan berjalan secara berjujukan dalam pelayar dan boleh digunakan tanpa API AI berbayar. Tetapkan AZOBSS_DOCUMENT_CAMERA_JPEG_QUALITY bagi kualiti JPEG kamera. Untuk OCR AI pilihan, sediakan kunci penyedia yang diluluskan dan AZOBSS_OCR_AI_MONTHLY_LIMIT bagi had permintaan bulanan waktu Malaysia. Had diproses sebagai transaksi Firestore sebelum panggilan provider, termasuk percubaan yang mungkin dicaj oleh provider. MyInvois hanya dikonfigurasikan untuk Sandbox bagi ujian ini. Tiada penghantaran dokumen cukai produksi.

## Ujian

Laporan pengesahan staging disimpan bersama calon binaan. Gunakan data sintetik, akaun ujian, dan folder Drive ujian. Jangan jalankan ujian restore ke projek produksi. 
