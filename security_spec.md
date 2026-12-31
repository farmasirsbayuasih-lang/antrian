# Security Specification — Antrian Farmasi

## Data Invariants
1. **Isolasi PII Pasien**: Seluruh data pasien (`namaPasien`, `noRm`, `tanggalLahir`, `rawBarcode`) hanya disimpan di bawah `/users/{userId}/queueDays/{dateKey}/entries/{entryId}` dan hanya dapat dibaca/ditulis oleh pemilik akun (`request.auth.uid == userId`) yang telah terverifikasi emailnya (`request.auth.token.email_verified == true`) atau admin terverifikasi (`farmasi.rsbayuasih@gmail.com`).
2. **Integritas Identitas**: `ownerId` pada `QueueDaySummary` dan `QueueEntry` wajib sama dengan `request.auth.uid` dan path `{userId}`, serta bersifat permanen (immutable) setelah pembuatan.
3. **Integritas Tanggal & Atomisitas**: Kunci tanggal `{dateKey}` wajib mengikuti format `YYYY-MM-DD`, dan pembuatan `QueueEntry` wajib disertai eksistensi dokumen induk `queueDays/{dateKey}` dalam transaksi yang sama (`existsAfter`).
4. **Kunci Status Terminal**: Setelah entri antrian mencapai status terminal (`Selesai` atau `Batal`), perubahan status lebih lanjut oleh akun staf biasa ditolak.
5. **Validasi Ketat Tanpa Shadow Field**: Setiap `create` wajib memenuhi `keys().hasAll(...) && keys().hasOnly(...)` dan setiap `update` wajib lolos `isValid...()` serta `affectedKeys().hasOnly(...)`.
6. **Integritas Waktu Server**: `createdAt` dan `updatedAt` wajib sama dengan `request.time`.
7. **Pencegahan Eskalasi Peran**: Pengguna baru tidak dapat menetapkan `role: "admin"` saat membuat dokumen `/users/{userId}` kecuali email terverifikasi cocok dengan admin bootstrap.
8. **Query Aman di Sisi Rule**: Seluruh aturan `allow list` mengevaluasi `resource.data.ownerId == request.auth.uid` secara eksplisit.

## The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write** ke `/users/u1/queueDays/2026-12-30/entries/e1`.
2. **Unverified email write** (`email_verified: false`) dengan email admin `farmasi.rsbayuasih@gmail.com`.
3. **Cross-user PII read** oleh `userB` ke `/users/userA/queueDays/2026-12-30/entries/e1`.
4. **Identity spoofing**: `userA` membuat `QueueEntry` dengan `ownerId: "userB"`.
5. **Role escalation**: `userA` membuat `/users/userA` dengan `role: "admin"`.
6. **Shadow field injection**: `create` `QueueEntry` dengan field tambahan `isVerified: true`.
7. **ID poisoning**: `entryId` sepanjang 200 karakter atau mengandung karakter terlarang (`../`, `$`, spasi).
8. **Invalid dateKey format**: `dateKey` bernilai `2026-13-99` atau `today`.
9. **Client timestamp spoofing**: `create` dengan `createdAt` di masa lalu/depan (bukan `request.time`).
10. **Orphaned entry**: `create` `QueueEntry` tanpa membuat/memiliki `queueDays/{dateKey}` via `existsAfter`.
11. **Terminal state bypass**: Mengubah `status` dari `Selesai` kembali menjadi `Menunggu`.
12. **Value poisoning on update**: Mengubah `namaPasien` menjadi string kosong atau tipe boolean/string > 160 karakter.
