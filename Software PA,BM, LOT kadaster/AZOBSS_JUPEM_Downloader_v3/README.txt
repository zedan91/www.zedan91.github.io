AZOBSS JUPEM DOWNLOADER
BM/SBM + PA/Lot Kadaster Berdigit
Version 3 - 11 July 2026

CARA GUNA
1. Extract keseluruhan ZIP terlebih dahulu.
2. Buka AZOBSS_JUPEM_Downloader.exe.
3. Jangan pindahkan EXE sahaja atau buang folder Lib, DLLs, _tcl_data dan _tk_data.
4. Pilih Folder Simpan Utama di bahagian atas software.

PENAMBAHBAIKAN VERSION 3
- Tambah satu pilihan Folder Simpan Utama untuk semua jenis download.
- Lokasi terakhir disimpan secara automatik dan digunakan semula apabila software dibuka.
- BM, SBM, PA dan Lot Kadaster diasingkan mengikut negeri.
- PA diasingkan lagi kepada folder PDF dan TIF.
- log.csv PA disimpan berasingan bagi setiap negeri.
- Butang Buka Folder PA, Buka Folder LOT dan Buka Folder Utama menggunakan lokasi semasa.
- Semua fungsi Version 2 seperti tab aktif highlight, PA Julat, skip fail sedia ada, progress dan log dikekalkan.

STRUKTUR FOLDER
Folder Simpan Utama
├── BM
│   ├── JOHOR
│   └── SELANGOR
├── SBM
│   ├── JOHOR
│   └── SELANGOR
├── PA
│   ├── JOHOR
│   │   ├── PDF
│   │   ├── TIF
│   │   └── log.csv
│   └── SELANGOR
│       ├── PDF
│       ├── TIF
│       └── log.csv
└── LOT_KADASTER_BERDIGIT
    ├── JOHOR
    └── SELANGOR

TAB BM / SBM DOWNLOADER
- Cari mengikut stesen, negeri, daerah atau Product ID.
- Pilih satu atau beberapa rekod, kemudian tekan Mula Download.
- Pilihan Download semua hasil carian boleh digunakan selepas senarai ditapis.
- Fail dinamakan menggunakan nama stesen + Product ID.
- Fail disusun ke BM\NEGERI atau SBM\NEGERI.
- Rekod proses disimpan dalam download_log.csv di Folder Simpan Utama.

TAB PA / LOT KADASTER
PA TUNGGAL
- Pilih negeri.
- Masukkan 2131, PA2131, PA2131.TIF atau pautan penuh.
- Software membuka pautan melalui Microsoft Edge.
- PDF disimpan dalam PA\NEGERI\PDF.
- TIF asal disimpan dalam PA\NEGERI\TIF.

PA JULAT / BERKELOMPOK
- Isi Dari PA dan Hingga PA.
- Untuk PA1 hingga PA999999, isi Dari PA = 1 dan Hingga PA = 999999.
- Dari PA boleh dikosongkan; nilai automatik ialah 1.
- Software cuba memuat turun terus satu demi satu melalui HTTPS.
- Fail sedia ada dalam negeri yang dipilih akan di-SKIP.
- Keputusan direkodkan dalam PA\NEGERI\log.csv.
- Status termasuk DOWNLOADED, DOWNLOADED_PDF, TIF_ONLY, SKIPPED_EXISTS, NOT_FOUND, AUTH_REQUIRED, FAILED dan STOPPED.
- Jalankan semula julat sama untuk menyambung; fail yang telah berjaya akan dilangkau.

LOT KADASTER BERDIGIT
- Pilih negeri.
- Masukkan kod LOT atau pautan penuh.
- Software membuka pautan melalui Microsoft Edge.
- Fail ZIP dipindahkan ke LOT_KADASTER_BERDIGIT\NEGERI.

PENTING
- Microsoft Edge diperlukan untuk PA tunggal dan LOT.
- Jika JUPEM meminta login/pengesahan, selesaikan dahulu di Edge.
- PA Julat menggunakan sambungan HTTPS terus. Jika log menunjukkan AUTH_REQUIRED, uji PA tunggal melalui Edge dan semak sesi JUPEM.
- Julat yang sangat besar boleh mengambil masa yang sangat lama.
- Jeda minimum ialah 0.5 saat.
- Software tidak menggunakan download selari bagi mengurangkan beban pada server.

KEPERLUAN
- Windows 10/11 64-bit.
- Tidak memerlukan pemasangan Python.
- Tidak memerlukan Run as Administrator.
