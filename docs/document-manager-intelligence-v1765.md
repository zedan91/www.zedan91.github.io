# Document Manager v1765 • Kategori, pendua dan pautan

Fasa 3 menambah tiga aliran dalam **Admin → Document Manager**.

- **Kategori** menggunakan nama fail, pembekal dan hasil OCR yang disemak. Ia mengisi folder apabila dokumen berada dalam **Other Documents**, terdapat petunjuk yang jelas dan **Auto-file uncategorized receipts** ditanda semasa menyimpan resit. Cadangan untuk dokumen yang sudah difailkan boleh digunakan melalui **Apply category**.
- **Pendua seiras** ditentukan melalui SHA-256 fail asal. Muat naik baharu berhenti sebelum menulis fail apabila padanan dikesan. Admin boleh membuka dokumen sedia ada, membuang item daripada giliran, atau memilih **Keep both and upload**. Padanan OCR ialah kemungkinan pendua. Ia perlu disemak walaupun pembekal, rujukan atau butiran kewangan sepadan. Semakan OCR menyokong rekod v1764 melalui carian rujukan atau tarikh yang terhad. Rekod baharu juga menyimpan kunci padanan ternormal.
- **Pautan** disimpan pada dokumen, melalui **Category, duplicates & links**. Cari rekod Sales & Receipts, pesanan website atau tempahan servis menggunakan nombor rujukan. Carian Document Manager menggunakan tajuk, nama fail atau teks OCR. Kedua-dua dokumen memaparkan pautan apabila dua dokumen dalam Document Manager dipautkan. Untuk rekod jualan, pesanan dan servis, Document Manager membaca rujukan daripada rekod sumber untuk pengesahan. Pautan hanya menyimpan ID rekod dan metadata pautan dalam Document Manager.

Peraturan akses admin digunakan pada semua operasi. Rekod dan data peribadi pelanggan daripada rekod sumber tidak disalin ke dalam Document Manager. Ringkasan hanya memaparkan rujukan, jenis rekod, status dan jumlah jika tersedia. Padanan OCR tidak membuat catatan kewangan atau memadam fail. Jenis rekod yang disokong ialah invois/resit manual dalam `receipts`, pesanan website yang disimpan dalam `purchaseLogs`, `serviceBookings` dan dokumen Document Manager.

## Konfigurasi dan ujian

Gunakan pengasingan projek Firebase, bucket peribadi dan rules koleksi [Fasa 1](document-manager-v1762.md). Fasa 3 menggunakan medan persamaan serta array Firestore dengan indeks lalai. Kekalkan lima indeks gabungan Fasa 1. Uji dengan nombor rujukan dan fail sintetik dahulu.

Fungsi OCR dan crop sedia ada diterangkan dalam [panduan Fasa 2](document-manager-receipt-ocr-v1764.md).

