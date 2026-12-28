# Request materials

When a work order needs material, raise a material request: the items, the quantities and the date
you need them. The request walks through your organisation's approval steps in order, and when it
is fully approved a delivery document (a stock transfer) is created automatically for the store
keeper to post.

**Who can do this:** any member of the organisation can raise and send a request. Only its author
can edit the draft, resubmit after a return, or withdraw it.

## Steps

1. Open **Material requests** (in the **My work** group of the menu) and choose **New request**.
2. Pick the **Project**, then the **Work order**. When the work order has sections, a field for the
   section appears below it.
3. If the project has several delivery locations, choose **Deliver to**. A project with one
   location uses it. A project with none shows "This project has no delivery location yet." and the
   request cannot be sent.
4. Check the **Needed by** date. It starts as tomorrow. The earliest date you can pick follows your
   organisation's **Earliest request day** setting.
5. Under **Items**, choose the item (**Choose an item**) and enter the **Quantity** (more than 0).
   Add more lines with **Add item**. Remove a line with **Remove item**.
6. Read each line's figures: **Plan**, **Requested before**, **Quantity** and **New total**. If the
   new total is over plan, the line asks "Why do you need more than the plan?" A work order with no
   plan asks "Why do you need this without a plan?" Give a reason (up to 500 characters). The
   request cannot be sent without it.
7. Add an optional **Note (optional)**.
8. Choose **Save draft** while you work, then **Send for approval**. When **Send for approval** is
   off, the reason shows beside it, for example "Choose a project first." or "Choose an item on
   every line."
9. A request sent back to you opens with the banner **Sent back to you** and the reason.

## What the result looks like

- The request moves through its statuses: **Draft** → **Waiting for approval** → **Approved** →
  **Delivered**. **Rejected** and **Withdrawn** are endings.
- Each approval step is recorded in the request's history with who decided, when, and why.
- When the last step approves, the request's **Delivery** section reads "Approved. The stock keeper
  chooses the warehouse and sends the stock next." The stock keeper chooses the warehouse and
  creates the transfer draft with your lines. The section then links to it ("Open the delivery
  document"). When the stock keeper posts the transfer, the request shows **Delivered**.
- If your organisation set a **daily cut-off**, a request needed tomorrow must be sent before that
  time of day. After it, tomorrow is refused and you must pick a later date.

## Common errors and what to do

- **"A line over plan needs a reason."** — fill in the reason on the over-plan line.
- **"The daily cut-off has passed for tomorrow. Choose a later needed-by date."** — move the
  needed-by date one day later, or wait until tomorrow and send early.
- **"Choose a project to see its work orders."** — pick the project before the work order.
- **"Enter a quantity above zero."** — quantities must be positive.
- **"This item is already on another line. Put it on one line."** — each item appears once.
- **Sent for the wrong work order** — you cannot change a sent request. Use **Withdraw request**
  while it is still waiting (the approvers are no longer asked), then raise a new one.
- **The request was sent back ("Sent back")** — the requester amends the draft and sends it for
  approval again; it starts again at step 1.
- **"No approval chain is set up yet. Ask an administrator."** — an Admin must configure the
  approval chain first (see [Set up material approvals](approval-settings.md)).
- **The delivery document is missing although the request is approved** — the stock keeper has not
  chosen the warehouse yet, or the transfer was cancelled ("The transfer was cancelled. The request
  is still approved."). A stock keeper, who is not the author, chooses **Choose warehouse and send**
  or **Create the transfer again** in the **Delivery** section.
- **"This project has no delivery location yet."** — the project needs a site, yard or staging
  location. The stock keeper adds one.

---

## Bahasa Indonesia

# Mengajukan permintaan material

Bila sebuah perintah kerja butuh material, ajukan permintaan material: barangnya, jumlahnya, dan
tanggal Anda membutuhkannya. Permintaan melewati langkah-langkah persetujuan organisasi Anda
sesuai urutan, dan ketika disetujui penuh, dokumen pengiriman (sebuah transfer stok) dibuat
otomatis untuk diposting oleh penjaga gudang.

**Siapa yang bisa melakukannya:** semua anggota organisasi dapat membuat dan mengirim permintaan.
Hanya pembuatnya yang bisa mengubah draf, mengirim ulang setelah dikembalikan, atau menariknya.

## Langkah-langkah

1. Buka **Permintaan material** (di grup **Pekerjaan saya** pada menu) dan pilih **Permintaan
   baru**.
2. Pilih **Proyek**, lalu **Perintah kerja**. Bila perintah kerja punya bagian, kolom untuk bagian
   itu muncul di bawahnya.
3. Bila proyek punya beberapa lokasi pengiriman, pilih **Kirim ke**. Proyek dengan satu lokasi
   memakainya otomatis. Proyek tanpa lokasi menampilkan "Proyek ini belum punya lokasi pengiriman."
   dan permintaan tidak bisa dikirim.
4. Periksa **Dibutuhkan pada**. Isinya awalnya besok. Tanggal paling awal yang bisa dipilih
   mengikuti pengaturan **Hari permintaan paling awal** organisasi Anda.
5. Di bawah **Barang**, pilih barang (**Pilih barang**) dan isi **Jumlah** (lebih dari 0). Tambahkan
   baris lain dengan **Tambah barang**. Hapus baris dengan **Hapus barang**.
6. Baca angka setiap baris: **Rencana**, **Sudah diminta**, **Jumlah**, dan **Total baru**. Bila
   total baru melebihi rencana, baris itu bertanya "Mengapa Anda butuh lebih dari rencana?"
   Perintah kerja tanpa rencana bertanya "Mengapa Anda membutuhkan ini tanpa rencana?" Berikan alasan
   (maksimal 500 karakter). Permintaan tidak bisa dikirim tanpanya.
7. Tambahkan **Catatan (opsional)** bila perlu.
8. Pilih **Simpan draf** selama mengerjakan, lalu **Kirim untuk persetujuan**. Bila **Kirim untuk
   persetujuan** nonaktif, alasannya tampil di sebelahnya, misalnya "Pilih proyek terlebih dahulu."
   atau "Pilih item di setiap baris."
9. Permintaan yang dikembalikan kepada Anda dibuka dengan banner **Dikembalikan kepada Anda** beserta
   alasannya.

## Hasilnya seperti apa

- Permintaan berpindah status: **Draf** → **Menunggu persetujuan** → **Disetujui** → **Terkirim**.
  **Ditolak** dan **Ditarik** adalah akhir.
- Setiap langkah persetujuan tercatat di riwayat permintaan: siapa memutuskan, kapan, dan mengapa.
- Saat langkah terakhir menyetujui, bagian **Pengiriman** permintaan berbunyi "Disetujui.
  Berikutnya penjaga gudang memilih gudang dan mengirim stoknya." Penjaga gudang memilih gudang dan
  membuat draf transfer berisi barang-barang Anda. Bagian itu lalu menautkannya ("Buka dokumen
  pengiriman"). Ketika petugas gudang memposting transfernya, permintaan menjadi **Terkirim**.
- Bila organisasi Anda menetapkan **batas waktu harian**, permintaan yang dibutuhkan besok harus
  dikirim sebelum jam itu; setelahnya, tanggal besok ditolak dan Anda harus memilih tanggal lebih
  lambat.

## Kesalahan umum dan cara mengatasinya

- **"Barang yang melebihi rencana perlu alasan."** — isi alasan pada baris yang melebihi rencana.
- **"Batas waktu harian untuk besok sudah lewat. Pilih tanggal dibutuhkan yang lebih lambat."** —
  geser tanggal dibutuhkan satu hari, atau tunggu besok dan kirim lebih awal.
- **"Pilih proyek untuk melihat Perintah kerja di dalamnya."** — pilih proyek sebelum perintah kerja.
- **"Masukkan jumlah lebih dari nol."** — jumlah harus di atas nol.
- **"Barang ini sudah ada di baris lain. Gabungkan dalam satu baris."** — setiap barang muncul sekali.
- **Terkirim ke perintah kerja yang salah** — permintaan terkirim tidak bisa diubah. Gunakan
  **Tarik permintaan** selagi masih menunggu (penyetujunya tidak lagi diminta), lalu ajukan yang
  baru.
- **Permintaan dikembalikan ("Dikembalikan")** — pemohon memperbaiki drafnya dan mengirimnya lagi
  untuk persetujuan; permintaan mulai lagi dari langkah 1.
- **"Rantai persetujuan belum diatur. Hubungi administrator."** — Admin harus mengatur rantai
  persetujuan lebih dahulu (lihat [Menyiapkan persetujuan material](approval-settings.md)).
- **Dokumen pengiriman tidak muncul padahal permintaan disetujui** — penjaga gudang belum memilih
  gudang, atau transfernya dibatalkan ("Transfer dibatalkan. Permintaan tetap disetujui."). Penjaga
  gudang, yang bukan pembuat permintaan, memilih **Pilih gudang dan kirim** atau **Buat transfer
  lagi** di bagian **Pengiriman**.
- **"Proyek ini belum punya lokasi pengiriman."** — proyek memerlukan lokasi proyek, halaman
  penimbunan, atau area persiapan. Penjaga stok menambahkannya.
