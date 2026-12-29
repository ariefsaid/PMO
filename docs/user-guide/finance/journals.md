# Journals with a maker and an approver

## What this is for

**Journals** is the desk for accounting entries that no PMO document produces: accruals, corrections,
reclassifications, tax deposits, year-end closing. One person writes the journal, a second person
approves it, and it is then sent to the ledger. The page also lists ledger movements made outside
PMO, marked **Outside PMO**.

## Who can do this

- **Write a journal**: Admin, Executive, Finance.
- **Approve or return a journal**: Admin, Executive, Finance — but never the person who wrote it.
- **Send an approved journal to the ledger**: Admin, Executive, Finance.
- In an organisation with a single member, that member may approve their own journal; the page says
  so. Once a colleague joins, a second person approves.

## Where to find it

- **Finance** → **Journals**.

## Steps

### Write and send a journal

1. Open **Journals** and choose **New journal**.
2. Set **From** and **To** at the top if you want a different period; the list starts with this month.
3. In **New journal**, fill in the **Kind** (accrual, correction, reclassification, and so on), the
   **Date** and a **Memo**, then **Add line** for each side of the entry. A line has an **Account**,
   either a **Debit (⟨currency⟩)** or a **Credit (⟨currency⟩)**, and optional **Project** and **Label**.
4. Watch **Difference** at the foot: **Debits and credits must be equal** before the journal can be
   submitted.
5. Choose **Save draft** to keep it for later, or **Submit** to send it for approval.
6. The journal now waits for a second person. That person opens it and chooses **Approve** — and
   confirms — or **Return** with a reason.

### Approve, send, reverse

1. Click the submitted journal in the list. Its details open in a panel.
2. Choose **Approve** and confirm. The journal is approved and sent to the ledger; the confirm
   window says so.
3. If sending fails, the page says **Approved, but not sent** and offers **Retry send**. An approved
   journal that has not reached the ledger also offers **Send to the ledger**; use it to send it
   again once the cause is fixed.
4. To correct a **Posted** journal, choose **Reverse**: enter the **Reversal date** and a **Reason**,
   then **Draft the reversal**. A new draft swaps every debit and credit, and a second approver
   approves it.

## What the result looks like

- The list shows each journal's **Memo**, **Date**, **Kind**, **Ledger reference**, **Total** and
  **Status**: **Draft**, **Submitted**, **Approved**, **Sending**, **Posted**, **Scheduled**,
  **Needs a check** or **Refused**. A ledger movement made elsewhere carries **Outside PMO** instead
  of a kind.
- Above the list, **Search journals…** finds a journal, **Add filter** filters by **Kind**, **Status**
  or **Source** (**PMO** or **Outside PMO**), **Group by** offers **None**, **Kind** and **Status**,
  and **Columns** chooses the columns. **Export & import** → **Export** downloads the list.
- A **Needs a check** journal shows the reason under its status.
- A returned journal shows **Returned: ⟨reason⟩** in its panel, and can be edited and submitted again.
- The journal's panel shows its lines with **Account**, **Label**, **Debit** and **Credit**, and its
  **Ledger reference** and **Ledger date** once it has been sent.

## Common errors and what to do

- **"Debits and credits must be equal."** — correct the lines until **Difference** reads zero.
- **"Each line needs an account and one amount."** — a line has no account, or has both a debit and
  a credit. Correct it.
- **A notice says "An Admin must choose the Odoo journal for desk entries in Odoo setup before
  journals can post."** — ask an Admin to choose that journal in the Odoo setup.
- **"The amount has more decimals than the currency holds."** — remove the extra decimals.
- **"You cannot make this change"** — your role cannot write journals, or the journal is no longer in
  a state that allows it.
- **You see no Approve on a journal you wrote** — another Admin, Executive or Finance user must approve it.
- **"Approved, but not sent"** — the journal is approved. Choose **Retry send**.
- **"The journal was not accepted"** — read the message under it and correct the journal.
- **A movement you did not write in PMO appears** — a ledger movement made elsewhere is marked
  **Outside PMO**.

---

## Bahasa Indonesia

# Jurnal dengan pembuat dan penyetuju

## Untuk apa ini

**Jurnal** adalah meja untuk entri akuntansi yang tidak dihasilkan dokumen PMO: akrual, koreksi,
reklasifikasi, setoran pajak, penutupan tahun. Satu orang menulis jurnal, orang kedua menyetujuinya,
lalu jurnal dikirim ke buku besar. Halaman ini juga memuat pergerakan buku besar yang dibuat di luar
PMO, bertanda **Di luar PMO**.

## Siapa yang dapat melakukannya

- **Menulis jurnal**: Admin, Eksekutif, Keuangan.
- **Menyetujui atau mengembalikan jurnal**: Admin, Eksekutif, Keuangan — tetapi tidak pernah orang
  yang menulisnya.
- **Mengirim jurnal yang disetujui ke buku besar**: Admin, Eksekutif, Keuangan.
- Di organisasi dengan satu anggota, anggota itu dapat menyetujui jurnalnya sendiri; halamannya
  menyebutkan hal itu. Setelah rekan bergabung, orang kedua yang menyetujui.

## Di mana menemukannya

- **Keuangan** → **Jurnal**.

## Langkah-langkah

### Menulis dan mengirim jurnal

1. Buka **Jurnal** dan pilih **Jurnal baru**.
2. Tentukan **Dari** dan **Sampai** di bagian atas bila Anda ingin periode lain; daftarnya mulai
   dengan bulan ini.
3. Di **Jurnal baru**, isi **Jenis** (akrual, koreksi, reklasifikasi, dan seterusnya), **Tanggal**,
   dan **Keterangan**, lalu **Tambah baris** untuk tiap sisi entri. Satu baris memiliki **Akun**,
   salah satu dari **Debet (⟨mata uang⟩)** atau **Kredit (⟨mata uang⟩)**, serta **Proyek** dan **Uraian** bila perlu.
4. Perhatikan **Selisih** di bagian bawah: **Debet dan kredit harus sama** sebelum jurnal dapat
   diajukan.
5. Pilih **Simpan draf** untuk menyimpannya nanti, atau **Ajukan** untuk mengirimnya ke persetujuan.
6. Jurnal kini menunggu orang kedua. Orang itu membukanya lalu memilih **Setujui** — dan
   mengonfirmasi — atau **Kembalikan** beserta alasannya.

### Menyetujui, mengirim, membalik

1. Klik jurnal yang diajukan di daftarnya. Rinciannya terbuka di sebuah panel.
2. Pilih **Setujui** dan konfirmasi. Jurnal disetujui dan dikirim ke buku besar; jendela
   konfirmasinya menyebutkan hal itu.
3. Bila pengiriman gagal, halamannya berbunyi **Disetujui, tetapi belum terkirim** dan menawarkan
   **Kirim ulang**. Jurnal yang sudah disetujui tetapi belum sampai ke buku besar juga menawarkan
   **Kirim ke buku besar**; gunakan itu untuk mengirimnya lagi setelah penyebabnya dibereskan.
4. Untuk memperbaiki jurnal yang sudah **Diposting**, pilih **Balik**: isi **Tanggal pembalikan** dan
   **Alasan**, lalu **Buat draf pembalikan**. Draf baru menukar setiap debet dan kredit, dan penyetuju
   kedua menyetujuinya.

## Bagaimana hasilnya

- Daftarnya menampilkan **Keterangan**, **Tanggal**, **Jenis**, **Referensi buku besar**, **Total**,
  dan **Status** tiap jurnal: **Draf**, **Diajukan**, **Disetujui**, **Sedang dikirim**,
  **Diposting**, **Terjadwal**, **Perlu dicek**, atau **Ditolak**. Pergerakan buku besar yang dibuat
  di tempat lain membawa **Di luar PMO** menggantikan jenisnya.
- Di atas daftar, **Cari jurnal…** menemukan jurnal, **Tambah filter** menyaring menurut **Jenis**,
  **Status**, atau **Sumber** (**PMO** atau **Di luar PMO**), **Kelompokkan menurut** menawarkan
  **Tidak ada**, **Jenis**, dan **Status**, dan **Kolom** memilih kolom. **Ekspor & impor** →
  **Ekspor** mengunduh daftarnya.
- Jurnal **Perlu dicek** menampilkan alasannya di bawah statusnya.
- Jurnal yang dikembalikan menampilkan **Dikembalikan: ⟨alasan⟩** di panelnya, dan dapat diubah
  lalu diajukan lagi.
- Panel jurnal menampilkan barisnya dengan **Akun**, **Uraian**, **Debet**, dan **Kredit**, serta
  **Referensi buku besar** dan **Tanggal di buku besar** setelah dikirim.

## Kesalahan umum dan cara mengatasinya

- **"Debet dan kredit harus sama."** — perbaiki barisnya sampai **Selisih** bernilai nol.
- **"Setiap baris memerlukan akun dan satu jumlah."** — ada baris tanpa akun, atau berisi debet dan
  kredit sekaligus. Perbaiki.
- **Ada pemberitahuan "Admin harus memilih jurnal Odoo untuk entri manual di pengaturan Odoo
  sebelum jurnal dapat diposting."** — minta Admin memilih jurnal itu di pengaturan Odoo.
- **"Jumlah memiliki lebih banyak desimal daripada yang dimiliki mata uang. Hapus desimal yang berlebih."** — hapus angka desimal yang berlebih.
- **"Anda tidak dapat melakukan perubahan ini"** — peran Anda tidak dapat menulis jurnal, atau jurnalnya sudah
  tidak dalam keadaan yang memungkinkan.
- **Tidak ada Setujui pada jurnal yang Anda tulis** — Admin, Eksekutif, atau pengguna Keuangan lain
  yang harus menyetujuinya.
- **"Disetujui, tetapi belum terkirim"** — jurnalnya sudah disetujui. Pilih **Kirim ulang**.
- **"Jurnal tidak diterima"** — baca pesan di bawahnya dan perbaiki jurnalnya.
- **Muncul pergerakan yang tidak Anda tulis di PMO** — pergerakan buku besar yang dibuat di tempat
  lain bertanda **Di luar PMO**.
