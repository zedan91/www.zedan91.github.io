# Akses storan Document Manager v1762

Gunakan satu bucket Google Cloud Storage khusus untuk Document Manager dalam projek yang anda kawal. Tetapkan **Uniform bucket-level access** dan **Public access prevention** kepada **Enforced**. Beri hanya akaun perkhidmatan backend serta pentadbir storan yang diluluskan akses kepada bucket. Semak juga peranan yang diwarisi daripada projek.

- Keizinan minimum akaun perkhidmatan Render pada bucket ialah `storage.buckets.get`, `storage.objects.create` dan `storage.objects.get`. Jika menggunakan peranan tersuai, hadkan pemberiannya kepada bucket ini. Akaun perkhidmatan memerlukan keizinan Firestore dan pengesahan Firebase Admin sedia ada.
- Gunakan bucket GCS khusus melalui server. Jangan sambungkan bucket ini kepada Firebase Storage untuk akses SDK pelanggan. Elakkan pemberian `allUsers` dan `allAuthenticatedUsers`, akses langsung pelanggan, CORS pada bucket dan URL bertandatangan.
- Backend menyemak status privasi bucket dan membaca fail bagi pihak admin. Fail disimpan dengan ID rawak di bawah `document-manager/original/`. Guna objek ujian sintetik untuk mengesahkan akses tanpa nama kepada bucket dan objek ditolak.
- Semak region, bil, kuota dan retention sebelum menggunakan fail syarikat. Tinggalkan objek pending untuk percubaan semula apabila muat naik sudah sampai ke storan tetapi pengesahan metadata belum selesai. Semak objek pending bersama rekod Firestore sebelum sebarang pembersihan manual.

Rujukan rasmi [Uniform bucket-level access](https://docs.cloud.google.com/storage/docs/uniform-bucket-level-access), [Public access prevention](https://docs.cloud.google.com/storage/docs/public-access-prevention) dan [IAM](https://docs.cloud.google.com/storage/docs/access-control/iam).

