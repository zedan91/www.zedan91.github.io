AZOBSS – PC-BUILD LAPTOPS + PREBUILT PCS (GUARDED PATCH)
=======================================================
Baseline diperiksa: ZIP diberi bertajuk (1754), package.json 1.0.1755.
Screenshot pengguna menunjukkan v1756. Kod sebenar v1756 tidak tersedia.
Patch ini tidak menaikkan versi global dan tidak boleh overwrite kod yang berbeza.

CARA PASANG
1. Extract ZIP patch ke folder SEPARATE (bukan terus ke website).
2. Extract baseline website jika masih di dalam ZIP.
3. Run APPLY-PATCH.bat; masukkan path root website.
4. Installer menyemak SHA-256 semua 4 fail asal dahulu. Jika berbeza, ia berhenti
   tanpa mengganti apa-apa. Jika sepadan, backup dan replace 4 fail sahaja.
   Node.js 20+ diperlukan. Alternatif: node APPLY-PATCH.cjs "C:\path\website"
5. Push ke GitHub dan semak PC-Build selepas deployment. Ctrl+F5 jika cache.

PERUBAHAN
- Tab Prebuilt PCs dan Laptops diasingkan; All juga tidak menunjukkan laptop
  pembekal lain. Tab Prebuilt PCs mengekalkan sumber desktop sedia ada.
- CPU/GPU chips, Brand, Use, kategori, sort, RAM, Storage dan Screen (laptop sahaja).
  Use adalah pengelasan cadangan berasaskan nama/spec, bukan benchmark.
- Laptop hanya NB Plaza. 185 rekod laptop sumber NB Plaza dalam baseline,
  termasuk ID yang sepadan dengan katalog backend dan gambar lokal tersedia.
- Harga rujukan 5 November 2026 sudah lama: dipaparkan dengan tarikh dan
  Request quote, bukan tawaran live. Jika API membekalkan rekod semasa,
  data semasa diutamakan. Stok yang diketahui unavailable tidak dimasukkan.
- Semakan sumber: https://www.nbplaza.com.my/21-laptop
  Halaman sumber yang dapat diperiksa ialah cache web, bukan inventori live.
  Import penuh produk baharu NB Plaza dan refresh harga/stock belum selesai.
- Tiada perubahan kepada catalog JSON, Viewnet, formula harga, backend,
  Custom PC, checkout, PA/BM atau Lot Kadaster.
- Ujian Node VM dengan rekod baseline: lulus ujian tab, 185 rekod NB, pagination,
  penapis gabungan, brand, use, RAM, sort, direct links, visibility, quote label.
  Node syntax checks lulus. Ujian browser sebenar disekat oleh environment;
  deployment live belum diuji. Ujian lama yang menjangka tab gabungan perlu
  disesuaikan dengan kehendak baru; full regression tidak dibuat.
