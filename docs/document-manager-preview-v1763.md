# Document Manager v1763

v1763 berasaskan calon v1762 yang disahkan. Perubahan ini menyediakan laluan `/api/admin/document-manager/{id}/preview` untuk PDF dan imej. Kedua-dua laluan fail menyemak Firebase ID token dan akses admin. Laluan pratonton memulangkan bait asal dengan CSP sandbox dan cache peribadi. Laluan `/original` terus menyampaikan lampiran untuk muat turun.

## Keputusan staging

- Google Cloud dan Firebase menggunakan projek `azobss-dm-stg-1762`. Firestore dan bucket ujian berada di Singapore. Bucket mempunyai Uniform bucket-level access dan Public access prevention yang dikuatkuasakan.
- Rules Firestore staging menolak akses klien terus. Lima indeks komposit tersedia dan semua pertanyaan berkaitan disahkan melalui SDK Firestore, termasuk apabila paparan konsol sudah menunjukkan READY sebelum pertanyaan tersedia.
- Firebase Auth sebenar mengesahkan dua akaun sintetik. Ujian meliputi akses admin, penolakan pelanggan dan tetamu, serta pembatalan token admin. Akaun sintetik dibuang selepas ujian.
- Fail TXT, PNG dan PDF dimuat naik ke bucket sebenar. Ujian menyemak SHA-256 asal dan muat turun, perlindungan akses terus, muat naik semula, konflik, sunting tajuk dan folder, carian serta cursor Firestore. Pratonton PDF dilukis dalam Edge menggunakan aset PDF.js asal dan endpoint yang dilindungi.
- Persekitaran ujian menggunakan seksyen Admin dan modul Document Manager daripada calon yang disahkan, dengan backend loopback dan perkhidmatan Google Cloud staging sebenar. Production serta hosting awam tiada deployment.
- Rekod bukti kamera fizikal v1762 kekal sah. Aliran tangkapan kamera bagi Fasa 1 diuji pada Redmi Note 13 Pro+ 5G.

Konfigurasi rules, indeks, storan dan rollback diterangkan dalam [panduan Fasa 1](document-manager-v1762.md).

