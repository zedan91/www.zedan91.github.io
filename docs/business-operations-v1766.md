# AZOBSS Business Finance v1766

Buka **Admin → Business Finance → Purchases, expenses, stock and warranty**.

1. Rekod pembelian dengan nombor invois pembekal, kos seunit dan kuantiti. Masukkan satu baris untuk setiap unit bersiri. Lampirkan rujukan fail dengan **Copy document ID** dalam Document Manager. Apabila rekod diluluskan, stok diterima sebagai lot pembelian.
2. Rekod perbelanjaan dan pilih kategori operasi, aset, pindahan atau pengeluaran peribadi. Perbelanjaan operasi yang diluluskan masuk ke semakan untung.
3. Pilih **Issue to sale** pada rekod stok dan masukkan nombor resit berbayar daripada Sales & Receipts. Masukkan semua lot yang perlu dikeluarkan untuk resit itu sebelum menyimpan. Bagi jualan tanpa keluaran stok, gunakan kos yang direkodkan pada resit dengan pilihan pengesahan yang disediakan.
4. Buka rekod jualan dan pilih **Register warranty** pada unit berkenaan. Rekod bermula pada tarikh jualan. **Update RMA** digunakan untuk merekodkan perubahan status dan rujukan tuntutan.
5. Import penyata bank dan buka transaksinya. Pilih **Allocate to records**. Cadangan berdasarkan amaun atau padanan nombor rujukan dalam lingkungan 14 hari. Satu transaksi boleh diagihkan kepada beberapa dokumen. Satu dokumen boleh menerima beberapa transaksi. **Reverse allocation** mengembalikan baki untuk padanan semula dan merekodkan sebab dalam audit.
6. Buka **Net profit review**. Semakan meliputi jualan berbayar yang didaftarkan, kos barang terjual, kos langsung pada resit dan perbelanjaan operasi yang diluluskan. Laporan berasingan dalam Business Finance masih mengikut penyata bank. Pulangan stok, susut nilai, cukai dan pelarasan refund ialah di luar kiraan automatik ini.

Rekod operasi disimpan dalam Firestore melalui laluan admin Business Finance dengan penyulitan Finance sedia ada. Dokumen sokongan kekal dalam bucket Document Manager. Fail peraturan Firestore dalam folder ini merangkumi koleksi operasi yang dikhaskan untuk akses melalui Admin SDK.
