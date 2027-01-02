# Load master data with import templates

## What this is for

Typing a hundred stock items, a rate catalogue or a crew list by hand is slow and easy to get wrong.
Wherever PMO offers an **Import** button, it also offers a spreadsheet template: download it, fill it,
upload it, and PMO checks every row before it saves anything. Rows that fail are listed in a file you
can correct and upload again.

**Who can do this:** the import button appears only for a role that may create that kind of record —
an Admin, Project Manager, Finance or Executive, depending on the list (for people and equipment, also
the HR Officer or Equipment Officer job role). If you do not see the button, your role may read the
list but not add to it.

## Where to find it

Each list carries its own **Import** button:

- **Projects** — **Import** for projects, **Import budgets** for budget lines.
- **A project → Contract** — **Import lines** for contract lines, and the rate catalogue import
  under **Rate catalogue**.
- **A project → Work order** — **Import work orders**.
- **Stock → Materials** — **Import items**.
- **Stock → Setup**, **Warehouses** tab — **Import**.
- **Stock → Setup**, then **Options** and **Opening stock** — a page of its own with its own template (see
  [Load opening stock](../stock/opening-stock.md)); it does not use the steps below.
- **Assets** (in the menu) — **Import**.
- **People** (under **HR** in the menu) — **Import people**; a person's own page imports their documents.
- **Crews** — **Import crews** and **Import crew members**.
- **Administration → Labour cost** — **Import rates** for the cost rate of each person (Finance and Admin).
- **Companies** and **Contacts** — **Import**.

## Steps

1. Open the list you want to fill and choose **Import**.
2. **Download template** and open it. Each template has one sheet of column headers, a second sheet
   explaining each field, and the accepted values for lists such as a kind or a status. Read the
   notes sheet before typing.
3. Fill one record per row. Leave a column blank when the notes say it is optional — do not invent a
   value.
4. Save as `.xlsx`. The first row must stay as the header row, and a file holds up to the row count
   the wizard states.
5. Choose the file with **Choose an .xlsx file** (the wizard says how many rows it takes). (If the list offers it, you can also **paste rows
   copied from a spreadsheet**, header row included, and use **Use pasted rows**.)
6. On **Match columns**, confirm which column of your file feeds each field. PMO guesses from the
   headers; correct anything it guessed wrongly.
7. On **Review before importing**, read the counts and fix anything flagged. Invalid rows are
   skipped, so only valid rows are imported.
8. Choose the import button, which names the count — for example **Import 12 stock items**. (On the
   people import it reads **Add n**, **Update n** or **Add n and update m**.) The final step, **Import
   complete**, says how many records were created, and how many were skipped because they were
   already there.
9. If anything did not import, choose **Download rows not imported**. That file holds your original
   rows plus **Row in your file** and **Why not imported**, so you can correct them and upload the
   same file again.

## What the result looks like

- The list updates with the imported records, each created exactly as a hand-typed one would be.
- The result step reports **created**, **skipped because already imported**, **skipped for errors** and
  **failed** counts separately, so a partly good file is never mistaken for a clean one.
- Rows left out because the record already exists are listed on their own sheet (**Already there**),
  apart from genuine failures.
- A fixed row can be re-uploaded: the two extra columns in the download match no field, so the
  column matching step ignores them.

## Common errors and what to do

- **The wizard asks for an .xlsx file** — it takes a spreadsheet, not a CSV or a PDF. Save your sheet
  as `.xlsx` from the template.
- **A required column is not matched** — on **Match columns**, choose the column that holds it. A
  field marked required cannot be left unmatched.
- **Rows skipped for errors** — open **Download rows not imported**; the **Why not imported** column
  names the problem on each row.
- **"Already imported."** — the record exists already; most imports do not overwrite it. Edit the
  existing record instead. The people import is the exception: a row whose employee code is already in
  the register updates that person.
- **A row is marked "already there" on a second upload** — the import compares each row with the records
  that exist. Companies match on name and type, contacts on person and company, projects on name and customer,
  purchases on title, project and supplier, and take-off lines on item. A work order with no client
  reference matches on title and dates. A budget line with no **Reference** matches on project,
  category, description and year. To change an amount that already exists, edit the record, or give the
  budget line a **Reference**.
- **A date is refused** — write dates year-month-day, for example 2026-12-31. A date such as 03/04/2026
  can mean 3 April or 4 March, so PMO does not guess.
- **PMO asks how to read a number such as 2,500 or 1.250** — one comma or dot followed by three digits
  can mean a group of thousands or a decimal. PMO asks once for the file and waits for your choice. One
  choice reads every such dot and comma in the file the same way. A number such as 0,25 is refused
  because it is written with a decimal comma: write 0.25. A number such as 0x10 is refused because it is
  not an amount.
- **A budget fiscal year is refused** — write the year as 2027, or as 2026-2027 when the fiscal year
  starts after January. Years such as FY2026 or 26 do not show on the budget screen.
- **A work-order area is refused because two areas have that name** — write the area code.
- **A purchase history file reports that the purchase was imported under another project** — nothing
  was added. Change the project on the purchase first, or use a new case reference.
- **A code the file refers to is refused** — a reference such as a unit code, project code or crew
  code must exist already. Add the reference first, then import the rows again.
- **The file has too many rows** — split it into files within the row count the wizard states.
- **Nothing was imported, though the file looked right** — the column headers must stay on row one.
  A title row above them makes every column unmatchable.

---

## Bahasa Indonesia

# Memuat data induk dengan templat impor

## Untuk apa ini

Mengetik seratus barang stok, katalog tarif, atau daftar kru dengan tangan itu lambat dan mudah salah.
Di setiap tempat PMO menawarkan tombol **Impor**, ia juga menawarkan templat spreadsheet: unduh, isi,
unggah, dan PMO memeriksa setiap baris sebelum menyimpan apa pun. Baris yang gagal didaftar dalam
berkas yang dapat Anda betulkan lalu unggah lagi.

**Siapa yang bisa melakukannya:** tombol impor hanya muncul untuk peran yang boleh membuat jenis
catatan itu — Admin, Manajer Proyek, Keuangan, atau Eksekutif, tergantung daftarnya (untuk orang dan
peralatan, juga jabatan Petugas SDM atau Petugas Peralatan). Bila tombolnya
tidak terlihat, peran Anda boleh membaca daftar tetapi tidak boleh menambah.

## Di mana menemukannya

Setiap daftar membawa tombol **Impor**-nya sendiri:

- **Proyek** — **Impor** untuk proyek, **Impor anggaran** untuk baris anggaran.
- **Sebuah proyek → Kontrak** — **Impor baris** untuk baris kontrak, dan impor katalog tarif
  di bagian **Daftar tarif**.
- **Sebuah proyek → Perintah kerja** — **Impor perintah kerja**.
- **Stok → Bahan** — **Impor item**.
- **Stok → Pengaturan**, tab **Gudang** — **Impor**.
- **Stok → Pengaturan**, lalu **Opsi** dan **Stok awal** — halaman tersendiri dengan templatnya sendiri
  (lihat [Memuat stok awal](../stock/opening-stock.md)); halaman itu tidak memakai langkah di bawah.
- **Aset** (di menu) — **Impor**.
- **Personel** (di grup **SDM** pada menu) — **Impor personel**; halaman orangnya sendiri mengimpor dokumennya.
- **Kru** — **Impor kru** dan **Impor anggota kru**.
- **Administrasi → Biaya tenaga kerja** — **Impor tarif** untuk tarif biaya setiap orang (Keuangan dan Admin).
- **Perusahaan** dan **Kontak** — **Impor**.

## Langkah-langkah

1. Buka daftar yang ingin diisi dan pilih **Impor**.
2. **Unduh templat** lalu buka. Setiap templat punya satu lembar berisi judul kolom, satu lembar
   penjelasan tiap kolom, dan nilai yang diterima untuk daftar seperti jenis atau status. Baca lembar
   catatan sebelum mengetik.
3. Isi satu catatan per baris. Kosongkan kolom yang menurut catatan opsional — jangan mengarang nilai.
4. Simpan sebagai `.xlsx`. Baris pertama harus tetap baris judul, dan satu berkas memuat sampai jumlah
   baris yang disebut wizard.
5. Pilih berkasnya dengan **Pilih file .xlsx** (wizard menyebut berapa baris yang diterima). (Bila daftarnya menawarkan, Anda juga dapat
   **menempel baris yang disalin dari spreadsheet**, termasuk baris judul, lalu pilih **Pakai baris
   yang ditempel**.)
6. Di **Cocokkan kolom**, pastikan kolom mana di berkas Anda mengisi tiap kolom isian. PMO menebaknya
   dari judul kolom; betulkan yang salah tebak.
7. Di **Tinjau sebelum mengimpor**, baca jumlahnya dan betulkan yang ditandai. Baris tidak valid
   dilewati, jadi hanya baris valid yang diimpor.
8. Pilih tombol impor yang menyebut jumlahnya — misalnya **Impor 12 barang stok**. (Pada impor orang
   bunyinya **Tambah n**, **Perbarui n**, atau **Tambah n dan perbarui m**.) Langkah akhir, **Impor
   selesai**, menyebut berapa catatan dibuat, dan berapa yang dilewati karena sudah ada.
9. Bila ada yang tidak terimpor, pilih **Unduh baris yang tidak diimpor**. Berkas itu memuat baris
   asli Anda ditambah **Baris di berkas Anda** dan **Alasan tidak diimpor**, sehingga Anda dapat
   membetulkannya dan mengunggah berkas yang sama lagi.

## Hasilnya seperti apa

- Daftar diperbarui dengan catatan yang diimpor, masing-masing dibuat persis seperti yang diketik
  tangan.
- Langkah hasil melaporkan jumlah **dibuat**, **dilewati karena sudah diimpor**, **dilewati karena
  kesalahan**, dan **gagal** secara terpisah, sehingga berkas yang sebagian benar tidak pernah
  disangka bersih.
- Baris yang dilewati karena catatannya sudah ada didaftar pada lembarnya sendiri (**Sudah ada**),
  terpisah dari kegagalan sungguhan.
- Baris yang sudah dibetulkan dapat diunggah lagi: dua kolom tambahan pada unduhan tidak cocok dengan
  kolom isian mana pun, jadi langkah pencocokan mengabaikannya.

## Kesalahan umum dan cara mengatasinya

- **Wizard meminta file .xlsx** — wizard menerima spreadsheet, bukan CSV atau PDF. Simpan lembar Anda
  sebagai `.xlsx` dari templatnya.
- **Kolom wajib tidak tercocokkan** — di **Cocokkan kolom**, pilih kolom yang memuatnya. Kolom isian
  yang wajib tidak boleh dibiarkan tidak tercocokkan.
- **Baris dilewati karena kesalahan** — buka **Unduh baris yang tidak diimpor**; kolom **Alasan tidak
  diimpor** menyebut masalahnya di tiap baris.
- **"Sudah diimpor."** — catatannya sudah ada; sebagian besar impor tidak menimpanya. Ubah catatan
  yang sudah ada. Impor orang adalah pengecualian: baris dengan kode karyawan yang sudah ada di daftar
  memperbarui orang itu.
- **Baris ditandai "sudah ada" pada unggahan kedua** — impor membandingkan tiap baris dengan catatan
  yang ada. Perusahaan dicocokkan dari nama dan jenis, kontak dari orang dan perusahaan, proyek dari
  nama dan pelanggan, pembelian dari judul, proyek, dan pemasok, serta baris take-off dari item. Perintah kerja tanpa
  referensi klien dicocokkan dari judul dan tanggal. Baris anggaran tanpa **Referensi** dicocokkan dari
  proyek, kategori, deskripsi, dan tahun. Untuk mengubah jumlah yang sudah ada, ubah catatannya, atau
  beri baris anggaran sebuah **Referensi**.
- **Tanggal ditolak** — tulis tanggal dengan urutan tahun-bulan-hari, misalnya 2026-12-31. Tanggal
  seperti 03/04/2026 bisa berarti 3 April atau 4 Maret, jadi PMO tidak menebak.
- **PMO bertanya cara membaca angka seperti 2,500 atau 1.250** — satu koma atau titik diikuti tiga
  digit bisa berarti ribuan atau desimal. PMO bertanya sekali untuk satu berkas dan menunggu pilihan
  Anda. Satu pilihan membaca semua titik dan koma seperti itu di berkas dengan cara yang sama. Angka
  seperti 0,25 ditolak karena memakai koma desimal: tulis 0.25. Angka seperti 0x10 ditolak karena
  bukan jumlah.
- **Tahun fiskal anggaran ditolak** — tulis tahunnya sebagai 2027, atau 2026-2027 bila tahun fiskal
  mulai setelah Januari. Tahun seperti FY2026 atau 26 tidak tampil di layar anggaran.
- **Area perintah kerja ditolak karena dua area bernama sama** — tulis kode areanya.
- **Berkas riwayat pembelian melaporkan pembelian sudah diimpor di proyek lain** — tidak ada yang
  ditambahkan. Ubah dulu proyek pada pembelian, atau pakai referensi kasus baru.
- **Kode yang dirujuk berkas ditolak** — rujukan seperti kode satuan, kode proyek, atau kode kru harus
  sudah ada. Tambahkan rujukannya dulu, lalu impor barisnya lagi.
- **Berkas punya terlalu banyak baris** — bagi menjadi beberapa berkas sesuai jumlah baris yang disebut
  wizard.
- **Tidak ada yang terimpor, padahal berkasnya tampak benar** — judul kolom harus tetap di baris
  pertama. Baris judul tambahan di atasnya membuat semua kolom tidak dapat dicocokkan.
