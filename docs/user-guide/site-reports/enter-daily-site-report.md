# Enter a daily site report

A daily site report records one day of work on one work order: what was built (progress), the hours
worked, the weather, materials used up on site, and photos of the day — usually a photo of your
paper field form. When a validator approves the report it becomes the day's earned revenue for the
work order.

**Who can do this:** Admin, Engineer, or the Project Manager of the report's project.

## Steps

1. Open **Site reports** and choose **New report**.
2. In the **New report** window, pick the **Project**, the **Work order**, and the **Work date**
   (today or an earlier day). Optionally pick a **Crew (optional)**, or a **Person (when no crew
   applies)**: a report names a crew or a person, not both. A foreman's report starts with the crew
   they lead. Pick the **Foreman** from the people of your organisation, with or without a login.
   Each foreman has one report per work order per day, so two foremen on the same work order each
   start their own report. You can also start one report with no foreman for a day.
3. Choose **Start report**. The draft opens.
4. Fill the sections you have:
   - **Progress** — for each contract item on the work order, choose **Add progress**, then the
     **Contract item**, an optional **Sub-stage**, and the **Quantity done** that day (more than 0, up to 3
     decimals). The unit comes from the contract item. Where the work order has sections, each line
     also has a **Section**. Each line shows its day revenue; a line without a rate shows "No rate"
     and adds nothing. The lines show as rows. Choose **Change** on a row to edit it and **Done** when you finish.
     To write work that has no contract item, choose **Write work without an item**, then write the work.
     A line without a quantity is recorded as an activity and earns no revenue. A quantity needs a contract item.
     An **activity line** is work with words only: no quantity, no contract item, no revenue. If you write a quantity on work that has no contract item,
     the report cannot be validated, and the checker or validator names the line and asks for its contract item. Choose the contract item for that line first.
     The **Stage** of a line is a list when its contract item has stages. Everyone who may enter or check the report sees the same list, with names only and no amounts.
     A stage already on the line stays visible. If the list does not load, the field says so, keeps the stage and offers **Load the stages again**.
     The **Paper form** panel beside the lines shows your photo, so you can type from the sheet. On a phone, choose **View paper form**.
     Every line also has an optional **Sub area**, **Scope of work** (each at most 200 characters) and **Line note** (at most 500).
     Your organisation may add its own columns, such as a number "Weld diameter (inch)" or a list "Joint type". They sit beside the **Sub area**.
     A number column takes a number, a list column takes one of its choices, and a text column takes at most 200 characters. You can leave any of them empty.
     The row of a line shows them in one line, for example "Welding 60% · Workshop B · Weld diameter 6 inch". A column that an Admin archived is not offered in a new report,
     and a line that holds a value for it keeps that value. The same values show in the report for everyone who reads it and in a correction of it.
     If you change one of them on a line that was sent before, the row shows **Changed by author** and the history keeps both values.
   - **Crew and area** — the **Foreman**, the crew or person, and the **Rate area** that prices the report.
     You can change the foreman while the report is a draft or returned, not after it is submitted.
   - **Work time** — **Start**, **End** and **Total** hours, plus **Add idle time**: the **Idle
     minutes** and a **Reason** from your organisation's list.
   - **Weather** — pick the day's weather and add an optional **Weather note**.
   - **Consumables used** — choose **Add consumable**, then the **Stock item**, the **Quantity used**
     and, if you can, **Used on contract item**. When the report is validated, each line that can be
     issued is issued from stock. The **Stock** panel names each line that will not post, and why.
   - **Equipment hours** — shown from the equipment usage recorded for that work order and date.
     If an entry is missing, use **Add usage** to record it.
   - **Hours by person** — the total people hours from crew attendance for that work order and date,
     and, under it, each rostered person's hours with their source (**Site report**, **Clock-in** or
     **Office correction**). The rows are read-only. A person who records time can use the row menu
     **Add second record**, and where the two records differ someone else chooses **Decide** which
     hours stand.
   - **Note** — a free-text note for the day.
   - **Photos** — add a **Photo of paper form** (your signed paper field form) and any **Other
     photo**. Photos can be added only before the report is submitted.
5. Choose **Save draft** in the report's ⋯ menu (**Report actions**) as often as you need. Unsaved
   changes are also kept on this device, and **Discard changes** removes them. A draft can be edited
   by you and by people with report-entry permission until it is submitted.
   After a report was sent once, each line keeps the quantity first reported. If you change a line after a return, the row shows
   **Reported** with the first quantity and the label **Changed by author**. **Delete line** keeps the row, struck through, with
   quantity 0. Choose **Restore** to bring it back. A line that a checker removed has no action, and you can add a new line beside it.
6. Choose **Submit**. The report moves to "Waiting to validate" and appears in the **Waiting to
   validate** view of **Site reports**. A report without a photo of the paper form is not sent.

## What the result looks like

- The report header names the **Foreman** and the person who typed the report, and links to **Other
  reports that day**. It shows **This report's revenue** (the sum of this report's progress lines) and, next to the work order's
  order value, the **Validated to date** figure. Only validated reports count toward it.
- After validation the rate used for each line is frozen, so later price changes never change a
  validated day.
- A validator who is not happy chooses **Return** with a reason. The report comes back to you as
  "Returned", you edit it and submit again.
- When the organisation turns on the check step, a sent report first waits for a checker. A checker compares it with the photo of the paper form and may correct it. Then another person validates it. Your quantity stays visible as **Reported**, and the checker's quantity shows as **Checked**. Revenue uses the checked quantity. See [Check daily site reports](check-daily-site-reports.md).
- A checker who returns the report sends it back to you with a reason, as "Returned". A validator who returns it sends it back to the checker first.

## Common errors and what to do

- **"<Foreman> already has a report for this work order on <date>"** — that foreman's report for the
  day exists. Choose **Open that report** in the window instead of creating a new one. A second report with no
  foreman for the same day is refused the same way.
- **Hours and idle time of a day with several reports** — the work order adds the work time and the idle
  time of the day's reports together, so two foremen who report the same stop add up in the idle time.
  People hours and equipment hours are counted once for the work order and day, whatever the number of
  reports.
- **"No rate" on a progress line** — the rate catalogue has no price for that contract item (or
  sub-stage) on that date. The line is counted in the report header as a line without a rate. Ask
  the person who maintains rates to add one; a validated report keeps the rate it was validated
  with.
- **"Not sent: add a photo of the paper form first"** — add the **Photo of paper form**, then choose
  **Submit** again.
- **A photo upload failed** — your draft is kept and your text is not lost. Use **Retry** on the
  photo.
- **The work order or date is wrong after saving** — they cannot be changed on a saved report, and
  there is no delete. Check them before you start; an unused draft adds nothing to any figure, and
  a report for the correct work order and date can always be created.

---

## Bahasa Indonesia

# Mengisi laporan lapangan harian

Laporan lapangan harian mencatat satu hari kerja pada satu perintah kerja: apa yang dikerjakan
(progres), jam kerja, cuaca, bahan yang habis dipakai di lokasi, dan foto hari itu — biasanya foto
formulir kertas Anda. Setelah validator menyetujuinya, laporan menjadi pendapatan hari itu untuk
perintah kerja.

**Siapa yang bisa melakukannya:** Admin, Insinyur, atau Manajer Proyek proyek laporan tersebut.

## Langkah-langkah

1. Buka **Laporan lapangan** dan pilih **Laporan baru**.
2. Di jendela **Laporan baru**, pilih **Proyek**, **Perintah kerja**, dan **Tanggal kerja** (hari ini
   atau hari sebelumnya). Bila perlu pilih **Regu (opsional)**, atau **Orang (jika tanpa regu)**:
   laporan menyebut satu regu atau satu orang, tidak keduanya. Laporan seorang mandor dimulai dengan
   regu yang ia pimpin. Pilih **Mandor** dari daftar orang di organisasi Anda, dengan atau tanpa akun
   masuk. Setiap mandor punya satu laporan per perintah kerja per tanggal, jadi dua mandor pada perintah
   kerja yang sama masing-masing memulai laporannya sendiri. Anda juga dapat memulai satu laporan tanpa
   mandor untuk satu hari.
3. Pilih **Mulai laporan**. Draf terbuka.
4. Isi bagian yang tersedia:
   - **Progres** — untuk setiap item kontrak pada perintah kerja, pilih **Tambah progres**, lalu
     **Item kontrak**, **Sub-tahap** opsional, dan **Jumlah dikerjakan** hari itu (lebih dari 0,
     paling banyak 3 desimal). Satuan mengikuti item kontrak. Bila perintah kerja punya bagian, setiap
     baris juga punya **Bagian**. Setiap baris menampilkan pendapatannya; baris tanpa tarif
     menampilkan "Tanpa tarif" dan tidak menambah apa pun. Baris tampil sebagai daftar. Pilih **Ubah** pada sebuah baris untuk
     mengubahnya dan **Selesai** bila sudah. Untuk menulis pekerjaan tanpa item kontrak, pilih **Tulis pekerjaan tanpa item**, lalu
     tulis pekerjaannya. Baris tanpa jumlah tercatat sebagai kegiatan dan tidak menghasilkan pendapatan. Jumlah perlu item kontrak.
     **Baris kegiatan** adalah pekerjaan yang hanya berupa kata: tanpa jumlah, tanpa item kontrak, tanpa pendapatan. Bila Anda menulis jumlah pada pekerjaan tanpa item kontrak,
     laporan tidak dapat divalidasi, dan pengecek atau validator menyebut barisnya dan meminta item kontraknya. Pilih dulu item kontrak untuk baris itu.
     **Tahap** sebuah baris berupa daftar bila item kontraknya punya tahap. Setiap orang yang boleh mengisi atau mengecek laporan melihat daftar yang sama, hanya nama tanpa nilai uang.
     Tahap yang sudah ada pada baris tetap terlihat. Bila daftar tidak termuat, kolom ini mengatakannya, menyimpan tahapnya dan menawarkan **Muat tahap lagi**.
     Panel **Formulir kertas** di samping baris menampilkan foto Anda, jadi Anda bisa mengetik dari lembar itu. Di ponsel, pilih **Lihat formulir kertas**.
     Setiap baris juga punya **Sub area**, **Lingkup kerja** (masing-masing paling banyak 200 karakter) dan **Catatan baris** (paling banyak 500) yang bersifat opsional.
     Organisasi Anda dapat menambah kolomnya sendiri, misalnya angka "Diameter las (inci)" atau daftar "Jenis sambungan". Kolom itu berada di samping **Sub area**.
     Kolom angka menerima angka, kolom daftar menerima salah satu pilihannya, dan kolom teks menerima paling banyak 200 karakter. Semuanya boleh dikosongkan.
     Baris menampilkannya dalam satu kalimat, misalnya "Las 60% · Bengkel B · Diameter las 6 inci". Kolom yang diarsipkan Admin tidak ditawarkan pada laporan baru,
     dan baris yang sudah punya nilai untuk kolom itu tetap menyimpannya. Nilai yang sama tampil di laporan bagi semua orang yang membacanya dan dalam koreksinya.
     Bila Anda mengubah salah satunya pada baris yang pernah dikirim, baris menampilkan **Diubah oleh penulis** dan riwayat menyimpan kedua nilainya.
   - **Regu dan wilayah** — **Mandor**, regu atau orangnya, dan **Wilayah tarif** yang menentukan harga laporan.
     Mandor dapat diganti selama laporan masih draf atau dikembalikan, tidak setelah dikirim.
   - **Waktu kerja** — jam **Mulai**, **Selesai**, dan **Total**, ditambah **Tambah waktu menganggur**:
     **Menit menganggur** dan **Alasan** dari daftar organisasi Anda.
   - **Cuaca** — pilih cuaca hari itu dan tambahkan **Catatan cuaca** bila perlu.
   - **Bahan habis pakai** — pilih **Tambah bahan habis pakai**, lalu **Barang stok**, **Jumlah dipakai**, dan
     bila bisa, **Dipakai pada butir kontrak**. Saat laporan divalidasi, setiap baris yang dapat
     dikeluarkan dikeluarkan dari stok. Panel **Stok** menyebut baris yang tidak akan diposting, beserta
     alasannya.
   - **Jam alat** — ditampilkan dari pemakaian alat yang tercatat untuk perintah kerja dan tanggal
     itu. Bila belum ada, gunakan **Tambah pemakaian** untuk mencatatnya.
   - **Jam per orang** — total jam orang dari kehadiran regu untuk perintah kerja dan tanggal itu,
     dan di bawahnya jam setiap orang yang dijadwalkan beserta sumbernya (**Laporan lapangan**,
     **Absen masuk**, atau **Koreksi kantor**). Barisnya hanya bisa dibaca. Orang yang mencatat waktu
     dapat memakai menu baris **Tambah catatan kedua**, dan bila kedua catatan berbeda, orang lain
     memilih **Putuskan** jam mana yang berlaku.
   - **Catatan** — catatan bebas untuk hari itu.
   - **Foto** — tambahkan **Foto formulir kertas** (formulir kertas yang sudah ditandatangani) dan
     **Foto lain**. Foto hanya dapat ditambahkan sebelum laporan dikirim.
5. Pilih **Simpan draf** di menu ⋯ laporan (**Tindakan laporan**) sesering perlu. Perubahan yang belum
   disimpan juga dipertahankan di perangkat ini, dan **Buang perubahan** menghapusnya. Draf dapat diubah
   oleh Anda dan oleh orang dengan izin pengisian laporan sampai dikirim.
   Setelah laporan pernah dikirim, setiap baris menyimpan jumlah yang pertama dilaporkan. Bila Anda mengubah baris setelah
   dikembalikan, barisnya menampilkan **Dilaporkan** dengan jumlah pertama dan label **Diubah oleh penulis**. **Hapus baris**
   menyimpan barisnya, dicoret, dengan jumlah 0. Pilih **Pulihkan** untuk mengembalikannya. Baris yang dihapus pengecek tidak
   punya tindakan, dan Anda bisa menambah baris baru di sebelahnya.
6. Pilih **Kirim**. Laporan berubah menjadi "Menunggu validasi" dan muncul di tampilan **Menunggu
   validasi** pada **Laporan lapangan**. Laporan tanpa foto formulir kertas tidak terkirim.

## Hasilnya seperti apa

- Kepala laporan menyebut **Mandor** dan orang yang mengetik laporan, serta tautan ke **Laporan lain pada
  hari itu**. Laporan menampilkan **Pendapatan laporan ini** (jumlah baris progres laporan ini) dan, di samping nilai
  pesanan perintah kerja, angka **Tervalidasi sampai kini**. Hanya laporan tervalidasi yang
  dihitung.
- Setelah validasi, tarif setiap baris dibekukan, sehingga perubahan harga kemudian tidak pernah
  mengubah hari yang sudah tervalidasi.
- Validator yang kurang setuju memilih **Kembalikan** dengan alasan. Laporan kembali ke Anda
  dengan status "Dikembalikan"; ubah lalu kirim lagi.
- Bila organisasi menyalakan tahap pengecekan, laporan yang dikirim lebih dulu menunggu pengecek. Pengecek mencocokkannya dengan foto formulir kertas dan boleh memperbaikinya. Setelah itu orang lain memvalidasinya. Jumlah Anda tetap terlihat sebagai **Dilaporkan**, dan jumlah pengecek tampil sebagai **Dicek**. Pendapatan memakai jumlah yang dicek. Lihat [Mengecek laporan lapangan](check-daily-site-reports.md).
- Pengecek yang mengembalikan laporan mengirimnya kembali ke Anda dengan alasan, dengan status "Dikembalikan". Validator yang mengembalikannya mengirimnya ke pengecek lebih dulu.

## Kesalahan umum dan cara mengatasinya

- **"<Mandor> sudah memiliki laporan untuk perintah kerja ini pada <tanggal>"** — laporan mandor itu
  untuk hari tersebut sudah ada. Pilih **Buka laporan itu** di jendela, jangan membuat baru. Laporan kedua
  tanpa mandor untuk hari yang sama ditolak dengan cara yang sama.
- **Jam dan waktu menganggur pada hari dengan beberapa laporan** — perintah kerja menjumlahkan waktu
  kerja dan waktu menganggur dari laporan hari itu, jadi dua mandor yang melaporkan penghentian yang sama
  menambah waktu menganggur. Jam orang dan jam alat dihitung sekali untuk perintah kerja dan hari itu,
  berapa pun jumlah laporannya.
- **"Tanpa tarif" pada baris progres** — katalog tarif belum punya harga untuk item kontrak (atau
  sub-tahap) itu pada tanggal itu. Barisnya dihitung di kepala laporan sebagai baris tanpa tarif.
  Minta pengelola tarif menambahkannya; laporan tervalidasi memakai tarif saat divalidasi.
- **"Belum terkirim: tambahkan dulu foto formulir kertas"** — tambahkan **Foto formulir kertas**, lalu
  pilih **Kirim** lagi.
- **Unggah foto gagal** — draf Anda tetap tersimpan dan teks tidak hilang. Gunakan **Coba lagi**
  pada foto tersebut.
- **Perintah kerja atau tanggal salah setelah tersimpan** — keduanya tidak bisa diubah pada
  laporan tersimpan, dan tidak ada penghapusan. Periksa keduanya sebelum mulai; draf yang tidak
  dipakai tidak menambah angka apa pun, dan laporan untuk perintah kerja serta tanggal yang benar
  tetap bisa dibuat.
