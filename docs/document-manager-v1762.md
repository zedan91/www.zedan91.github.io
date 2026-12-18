# Document Manager v1762

Calon keluaran Fasa 1 untuk panel admin AZOBSS. Gunakan data sintetik semasa ujian staging.

## Audit baseline

- Sumber tunggal ialah `(1760)FIXED-gambar-laptop-_20261217_194213.zip` daripada folder `Github Zip Store/OLD`. SHA-256 baseline ialah `f9eb3e3c7f634f70ee578ce69b2e34745b7f7a08679c69abac729cedb5c76c3c`.
- ZIP mengandungi 8,267 fail. Berbanding inventori v1737 yang disahkan sebelum ini, baseline mempunyai 71 fail berubah dan 68 fail tambahan.
- ZIP berlabel v1760 sudah mengandungi penapis kategori v1761. Keluaran ini menggunakan v1762 pada metadata pakej dan aset Document Manager.
- Backend aplikasi ialah `deploy-server.js` di Render. Panel admin menggunakan Firebase Authentication. Stor metadata ialah Firestore dalam projek backend dan fail asal berada di bucket Google Cloud Storage peribadi. Fungsi jualan sedia ada masih menjadi tab lalai.

## Perubahan Fasa 1

- Menu **Document Manager** dalam Admin serta pautan `/admin/?tab=documentmanager`.
- 15 kategori lalai, kategori tersuai dan subfolder. Paparan senarai atau grid, carian nama dan tajuk, penapisan folder dan halaman seterusnya. Menyunting tajuk dan folder mengekalkan bait fail asal.
- Muat naik fail melalui pilihan fail atau drag-and-drop, pratonton kamera, tangkapan foto dan pilihan kamera terbina dalam telefon. Paparan menunjukkan kemajuan dan membenarkan percubaan semula.
- Pratonton imej dan PDF, navigasi halaman, zum dan muat turun asal. Ringkasan memaparkan jumlah dokumen, penambahan bulan ini mengikut waktu Malaysia dan saiz fail asal.
- Koleksi `azBusinessDocuments` dan `azBusinessDocumentFolders` diwujudkan apabila digunakan. Tiada migrasi atau backfill diperlukan. Dokumen `azBusinessDocumentFolders/_limits` menyimpan kiraan ciptaan folder secara transaksi. Metadata sedia ada daripada modul AZOBSS yang lain kekal berasingan.

## Konfigurasi dan deployment staging

1. Sediakan bucket khusus dan sahkan akses runtime mengikut [konfigurasi storan](document-manager.storage-access.md). Semak bil GCS dan Firestore melalui akaun projek untuk kadar sebenar.
2. Gabungkan [rules Firestore tambahan](document-manager.firestore-rules.txt) ke rules sedia ada. Firestore menggabungkan peraturan yang bertindih menggunakan OR. Uji bahawa pengguna biasa dan admin melalui SDK klien gagal membaca atau menulis kedua-dua koleksi. Guna Admin SDK melalui endpoint Document Manager untuk operasi sah.
3. Tambahkan [indeks Firestore](document-manager.firestore-indexes.json) ke konfigurasi indeks sedia ada atau buat satu per satu dalam konsol. Tunggu sehingga indeks tersedia. Simpan salinan konfigurasi staging sebelum mengubah rules atau indeks. [Dokumentasi indeks Firestore](https://firebase.google.com/docs/firestore/query-data/indexing)
4. Tetapkan environment backend merujuk [contoh pemboleh ubah Render](document-manager.env.example). Biarkan `AZOBSS_DOCUMENT_BUCKET` kosong sehingga bucket dan IAM sedia. Pentadbir perlu mempunyai UID yang diluluskan atau alamat e-mel Firebase yang disahkan serta sepadan dengan senarai admin backend sedia ada. Jalankan Render menggunakan arahan dalam `render.yaml`.
5. Terbitkan frontend ZIP ke staging pada HTTPS, dengan frontend menunjuk ke backend staging dalam `assets/js/azobss-document-manager.js`. Pastikan hos web menyampaikan `.mjs` dengan MIME JavaScript dan membenarkan kamera pada halaman admin. Jika CSP tersuai dipasang, uji aliran worker PDF dari origin yang sama serta imej Blob. [Keperluan kamera pelayar](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
6. Dengan admin staging, uji cipta folder, muat naik PDF dan foto, carian berhalaman, sunting metadata dan muat turun. Bandingkan SHA-256 asal dengan muat turun. Uji akaun biasa, token dibatalkan, URL objek langsung tanpa nama, dan iOS/Android fizikal termasuk apabila kebenaran kamera ditolak. Luluskan ujian aliran jualan, checkout dan penerbitan sebelum mengaktifkan produksi.

## Ujian keluaran

- Suite baseline melaporkan 789 lulus dan 38 gagal daripada 827 ujian. Calon melaporkan 794 lulus dan 38 gagal daripada 832 ujian. Lima ujian Document Manager menguji laluan HTTP, kawalan akses, bucket peribadi, validasi, percubaan semula, konflik, sunting metadata, pagination dan statistik dengan DB, Auth dan storan simulasi.
- Pelayar Edge headless menguji seksyen admin sebenar, termasuk worker PDF sebenar, imej, muat turun, folder, sunting metadata, carian, grid, percubaan semula dan pelupusan sesi. Paparan 390 px dan tangkapan kamera menggunakan peranti kamera simulasi. Firebase Admin, IAM bucket dan telefon fizikal kekal untuk pengesahan staging.

## Ringkasan keselamatan dan had diketahui

- Setiap operasi memerlukan Firebase ID token sah dan semakan pembatalan serta kelulusan admin. Tiada sandaran akses melalui API key. Akses terus ke fail menggunakan endpoint yang sama dan disahkan setiap kali. Nama dan carian dihantar dalam badan permintaan atau header metadata serta tidak digunakan dalam storage key.
- Had 12 MB per fail secara lalai, 20 fail dalam giliran pelayar, 500 folder tersuai dan enam aras subfolder. Sistem menyemak jenis, nama, saiz dan pengepala fail serta mendekod imej sebelum simpanan. Simpanan menggunakan CRC32C dan SHA-256 dengan precondition penciptaan objek. PDF dipaparkan pada kanvas dengan PDF.js dan eval dimatikan.
- Pratonton menyokong PDF, JPEG, PNG dan WEBP. TXT/CSV UTF-8 tersedia untuk muat turun, dan telefon boleh menggunakan pilihan ambil foto atau memuat naik JPEG/PNG jika format HEIC asal dipilih. Fail PDF yang rosak, dilindungi kata laluan atau menggunakan ciri yang tidak disokong mungkin hanya boleh dimuat turun. Carian Fasa 1 mencari awalan perkataan dalam nama fail dan tajuk.
- Validasi format dan pratonton terasing melindungi laluan asas. Imbasan antimalware, kawalan peranan dokumen terperinci, peristiwa audit khas dokumen, pembetulan foto, OCR, pengesanan pendua antara dokumen, arkib, backup dan integrasi kewangan masuk dalam fasa seterusnya.

## Undur perubahan

Jeda penggunaan Document Manager dan kosongkan `AZOBSS_DOCUMENT_BUCKET` pada backend. Terbitkan semula binaan frontend/backend yang disahkan oleh pemilik dan uji tab jualan serta checkout. Kekalkan bucket, fail asal, metadata, IAM peribadi dan indeks ketika undur kod supaya rekod boleh dipulihkan; simpan konfigurasi asal. Jangan buang objek atau koleksi sebagai sebahagian daripada rollback.

