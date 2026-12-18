# AZOBSS Backup & Reporting v1767

Buka **Admin → Document Manager → Backup, exports & reports**.

- **Backup now** menjalankan snapshot incremental. Kandungan asal dengan SHA-256 yang sama digunakan semula selepas semakan fail Drive sebenar.
- **Full backup** menjalankan snapshot lengkap dan memuat naik semula fail asal. Setiap versi mempunyai manifest yang ditandatangani dengan kunci backend. Fail snapshot tidak dipadam apabila versi baharu dibuat.
- Gangguan sementara Google Drive termasuk had kadar akan menjadualkan cubaan semula pada snapshot yang sama. Progres memaparkan masa menunggu, dan fail asal yang sudah disahkan dalam snapshot tersebut digunakan semula. Percubaan dihadkan oleh tempoh snapshot 55 minit.
- **Continue backup** menyambung snapshot yang belum selesai. Jika snapshot tamat atau gagal, mulakan backup baharu. Progres memaparkan bilangan rekod yang telah disemak dan fail yang digunakan semula atau dimuat naik.
- **Find Drive backups** mencari manifest dalam folder Drive yang serasi dengan scope dan kunci tandatangan sistem. Ia boleh digunakan walaupun sejarah backup Firestore hilang.
- **Verify**, **Download backup ZIP** dan **Restore missing records** menggunakan manifest yang dipilih. Restore mengesahkan tandatangan, checksum dan saiz setiap bahagian. Ia menambah rekod yang hilang dan membaiki fail asal yang hilang. Rekod sedia ada yang berbeza dikekalkan sebagai konflik untuk semakan pentadbir.
- **Export documents** menghasilkan ZIP dengan struktur tahun dan kategori, metadata setiap dokumen serta manifest. Gunakan julat tarikh, kategori, supplier, status pemprosesan atau ID dokumen. Tarikh resit digunakan apabila tersedia, diikuti tarikh kemasukan dokumen dalam waktu Malaysia.
- **Business reports** menghasilkan PDF, CSV atau XLSX untuk tempoh bulanan atau tahunan. Laporan keuntungan meliputi jualan berdaftar dan belanja operasi yang diluluskan. Status waranti dan baki stok dalam laporan ialah nilai semasa. Laporan cukai menyenaraikan dokumen sokongan. Pelarasan refund, susut nilai dan cukai perlu dibuat secara berasingan.

## Konfigurasi backend

Tetapkan pemboleh ubah dalam persekitaran backend yang sesuai. Gunakan folder Drive khusus yang tiada akses awam atau seluruh domain. Untuk My Drive gunakan OAuth 2.0 pengguna dengan refresh token yang sah. Kunci klien, refresh token dan kunci tandatangan kekal pada backend.

- `AZOBSS_DRIVE_BACKUP_FOLDER_ID`
- `AZOBSS_DRIVE_CLIENT_ID`
- `AZOBSS_DRIVE_CLIENT_SECRET`
- `AZOBSS_DRIVE_REFRESH_TOKEN`
- `AZOBSS_BACKUP_SIGNING_KEY` (minimum 24 bait, kekalkan salinan selamat untuk pemulihan). Jika tidak ditetapkan, kunci Business Finance sedia ada digunakan.
- `AZOBSS_DRIVE_BACKUP_SCOPE` (pilihan, tetapkan ID stabil bagi persekitaran). Lalai ialah nama bucket asal. Kekalkan scope dan kunci bagi pemulihan ke bucket baharu.

Backup mengandungi dokumen asal dan metadata pemprosesan OCR, folder, rekod Business Finance yang disulitkan, dan rekod `receipts`. Koleksi aplikasi luar yang dirujuk melalui pautan Document Manager kekal dalam sistem sumber masing-masing. Fail snapshot kewangan menggunakan kunci Finance asal. Simpan kunci tersebut secara berasingan dalam storan rahsia bagi pemulihan.

Proses backup membaca snapshot Firestore pada masa yang sama dan meneruskan beberapa rekod bagi setiap langkah. Snapshot yang melebihi 55 minit akan gagal dengan status sebenar untuk percubaan baharu. Uji saiz dan tempoh sebelum menggunakan backup untuk volume data yang besar. ZIP dokumen distrim di backend. Browser yang menyokong pemilih fail boleh menulis aliran ZIP terus ke fail.

## Backup automatik

Workflow `.github/workflows/document-backup.yml` dijadualkan sekali sehari pada 02:00 waktu Malaysia. Ia menghubungi endpoint HTTPS backend, meneruskan langkah snapshot dan menyemak keputusan sehingga selesai. Tetapkan dua rahsia GitHub apabila bersedia untuk mengaktifkannya.

- `AZOBSS_BACKUP_SCHEDULER_URL` dengan URL lengkap `https://<backend>/api/admin/document-manager/backup/scheduled`.
- `AZOBSS_BACKUP_SCHEDULER_KEY` dengan nilai rawak sekurang-kurangnya 32 aksara yang sama dengan pemboleh ubah backend.

Workflow tidak menjalankan backup jika rahsia tersebut masih kosong. Jadual dan rahsia production perlu dikonfigurasi semasa kelulusan deployment. Sebarang kegagalan hendaklah disemak dalam halaman backup dan log workflow.

Rujukan [Google Drive resumable uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads), [Google Drive shared drives](https://developers.google.com/workspace/drive/api/guides/about-shareddrives) dan [Cloud Scheduler HTTP targets](https://cloud.google.com/scheduler/docs/http-target-auth).
