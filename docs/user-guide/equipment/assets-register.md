# Keep the equipment register

## What this is for

The asset register is the list of every machine your organisation runs or hires: loaders, trucks,
generators, cranes. Each asset has a code, a name, whether it is owned or rented, and the unit its
hours are logged in. The register is what crews pick from when they record machinery usage, and what
the daily status and the availability figures are kept against.

**Who can do this:** everyone can read the register and open an asset. Admin, Project Manager and the
equipment officer add and edit assets. Only an Admin can delete one.

## Where to find it

**Equipment → Assets**. On the **Equipment** screen the same list is linked as **All equipment and
rental terms**.

## Steps

### Add an asset

1. Open **Equipment → Assets** and choose **New asset**.
2. Enter the **Code** and the **Name**.
3. Choose the **Default unit** — **hours** or **days**. This is how its usage is logged.
4. Choose **Owned or rented**.
5. For a rented machine, also fill in the hire details: the **Vendor**, the **Rate**, the **Rate
   basis** (**Hour**, **Per day** or **Per month**), the **Currency**, the **Rental start** and, if
   it is known, the **Rental end (optional)**.
6. Choose **Create asset**.
7. To load many machines at once, use the **Import** button beside **New asset**.

### Open one asset

1. Click an asset's row in the register.
2. Its page shows the machine's code and name, **Last recorded month**, and **In service since**.
3. Below that, its sections:
   - **Documents** — certificates and permits with their expiry dates.
   - **Rental terms** — the vendor, rate and period, with **Add rental terms** or **Change rate from
     date** for a rented machine.
   - **Vendor response to breakdowns** — how quickly the vendor responds when the machine breaks.
   - **Usage** — the machinery usage recorded against the asset.
   - **Costing** — how the machine's cost is worked out, where your role reads it.
   - **Allocations** — how that cost is shared across projects.
4. Choose **Availability** to go to the status board.

### Edit, archive or delete

1. Open the row menu on **Equipment → Assets**.
2. **Edit** changes the asset's details.
3. **Archive** takes it out of the pickers and keeps its past usage and costing.
4. **Delete** removes an unused asset for good. An asset that has usage or costing cannot be deleted;
   archive it instead.

## What the result looks like

- The register lists each asset with its **Code**, **Name**, **Owned or rented**, **Default unit**
  and, if it has one, its **ERP reference**.
- An added machine appears in the equipment pickers — daily status, machinery usage, the monthly
  plan — and in the availability board.
- An archived machine leaves the pickers but keeps its history, so old usage and cost still read
  correctly.
- The page shows the first page of assets with **Load more** beneath; the register is long in a big
  fleet, and the count at the top tells you how many there are.

## Common errors and what to do

- **"No assets yet"** — the register is empty. **New asset**, or **Import** a list.
- **"Choose the vendor the machine is rented from."** — a rented asset needs its vendor.
- **"Enter the rental rate."** — a rented asset needs its rate.
- **"Enter the day the rental starts."** — set the **Rental start**.
- **"The rental cannot end before it starts."** — correct the **Rental end**.
- **"This asset is in use by usage entries or costing. Archive it instead."** — it has history.
  Archive it; the records stay readable.
- **"This asset was not found"** — the link points to an archived machine, or an asset on a later
  page. Go **Back to assets** and use **Load more**.
- **The day's status is missing for a new machine** — status is recorded on **Equipment →
  Availability**, not here (see [Equipment daily status](equipment-daily-status.md)).

---

## Bahasa Indonesia

# Mengelola daftar peralatan

## Untuk apa ini

Daftar aset adalah kumpulan semua mesin yang dijalankan atau disewa organisasi Anda: loader, truk,
genset, crane. Setiap aset punya kode, nama, status milik sendiri atau sewa, dan satuan pencatatan
jamnya. Daftar inilah yang dipilih kru saat mencatat pemakaian peralatan, dan menjadi dasar status
harian serta angka ketersediaan.

**Siapa yang bisa melakukannya:** semua orang dapat membaca daftar dan membuka aset. Admin, Manajer
Proyek, dan petugas peralatan menambah serta mengubah aset. Hanya Admin yang dapat menghapusnya.

## Di mana menemukannya

**Peralatan → Aset**. Di layar **Peralatan**, daftar yang sama tertaut sebagai **Semua alat dan
syarat sewa**.

## Langkah-langkah

### Menambah aset

1. Buka **Peralatan → Aset** dan pilih **Aset baru**.
2. Isi **Kode** dan **Nama**.
3. Pilih **Satuan bawaan** — **jam** atau **hari**. Inilah cara pemakaiannya dicatat.
4. Pilih **Milik sendiri atau sewa**.
5. Untuk mesin sewaan, isi juga detail sewanya: **Supplier**, **Tarif**, **Dasar tarif** (**Jam**,
   **Per hari**, atau **Per bulan**), **Mata uang**, **Awal sewa**, dan bila sudah diketahui **Akhir
   sewa (opsional)**.
6. Pilih **Buat aset**.
7. Untuk memuat banyak mesin sekaligus, gunakan tombol **Impor** di samping **Aset baru**.

### Membuka satu aset

1. Klik baris aset di daftar.
2. Halamannya menampilkan kode dan nama mesin, **Bulan terakhir dicatat**, dan **Beroperasi sejak**.
3. Di bawahnya bagian-bagiannya:
   - **Dokumen** — sertifikat dan izin beserta tanggal kedaluwarsanya.
   - **Ketentuan sewa** — vendor, tarif, dan periodenya, dengan **Tambah ketentuan sewa** atau **Ubah
     tarif mulai tanggal** untuk mesin sewaan.
   - **Respons vendor terhadap kerusakan** — seberapa cepat vendor merespons saat mesin rusak.
   - **Pemakaian** — pemakaian peralatan yang dicatat untuk aset ini.
   - **Penetapan biaya** — cara biaya mesin dihitung, bila peran Anda membacanya.
   - **Alokasi** — cara biaya itu dibagi ke proyek.
4. Pilih **Ketersediaan** untuk membuka papan status.

### Mengubah, mengarsipkan, atau menghapus

1. Buka menu baris di **Peralatan → Aset**.
2. **Ubah** mengganti detail asetnya.
3. **Arsipkan** mengeluarkannya dari daftar pilihan dan menyimpan pemakaian serta biaya sebelumnya.
4. **Hapus** membuang aset yang tidak terpakai secara permanen. Aset yang punya pemakaian atau
   penetapan biaya tidak dapat dihapus; arsipkan saja.

## Hasilnya seperti apa

- Daftar menampilkan setiap aset dengan **Kode**, **Nama**, **Milik sendiri atau sewa**, **Satuan
  bawaan**, dan bila ada **Referensi ERP**-nya.
- Mesin yang ditambahkan muncul di daftar pilihan peralatan — status harian, pemakaian peralatan,
  rencana bulanan — dan di papan ketersediaan.
- Mesin yang diarsipkan keluar dari daftar pilihan tetapi menyimpan riwayatnya, sehingga pemakaian
  dan biaya lama tetap terbaca benar.
- Halaman menampilkan aset halaman pertama dengan **Muat lebih banyak** di bawahnya; daftar bisa
  panjang pada armada besar, dan angka di atas menunjukkan berapa banyak aset.
- **Tambah** aset baru juga bisa lewat **Impor** dengan berkas spreadsheet.

## Kesalahan umum dan cara mengatasinya

- **"Belum ada aset"** — daftarnya kosong. Pilih **Aset baru**, atau **Impor** daftarnya.
- **"Pilih vendor tempat alat ini disewa."** — aset sewaan perlu vendornya.
- **"Isi tarif sewa."** — aset sewaan perlu tarifnya.
- **"Isi tanggal mulai sewa."** — isi **Awal sewa**.
- **"Sewa tidak boleh berakhir sebelum dimulai."** — betulkan **Akhir sewa**.
- **"Aset ini dipakai oleh entri pemakaian atau penetapan biaya. Arsipkan saja."** — aset punya
  riwayat. Arsipkan; catatannya tetap terbaca.
- **"Aset ini tidak ditemukan"** — tautannya menunjuk mesin yang diarsipkan, atau aset di halaman
  berikutnya. Kembali ke daftar aset dan gunakan **Muat lebih banyak**.
- **Status hari ini belum ada untuk mesin baru** — status dicatat di **Peralatan → Ketersediaan**,
  bukan di sini (lihat [Status harian peralatan](equipment-daily-status.md)).
