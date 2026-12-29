# Daily safety checks per work order

## What this is for

Before work starts each day, the crew's safety routine is recorded per work order and per day:
the **fitness check** of the people on the roster, the **toolbox talk** with its attendance
photo, the **pre-work checklist**, the **permit to work**, and the **safety officer's report**.
A submitted day is locked, so the record is proof it was done. The **Safety summary** page
rolls the days up into monthly figures.

## Who can do this

- **Enter, submit and correct** a safety day: Admin, Engineer, and the project's own Project
  Manager.
- **View** the counts and summary: every active member. Worker names and photos are visible to
  Admin, Executive, Engineer and the project's own Project Manager.
- **Set up the lists** (check types, permit types, checklist items) and turn the module on or
  off: Admin.

## Where to find it

- On a **work order's page** (an issued work order), the **Documents and safety** tab: **Daily
  safety records** lists the last 30 days with their state, and **Record safety day** starts one
  for a chosen date. A **Safety today** link sits under the work order's header. It shows the state
  of today's record (**Not started**, **Draft** or **Locked**) and opens it.
- **Safety summary** in the menu opens the monthly figures. Each safety day lives on its own
  page with the five parts in field order.

## Steps

### Record a day

1. On the work order's page, pick the **Date** (today is the latest) and choose **Record
   safety day**. A day already recorded opens instead of creating a second one. Opening a day that
   is **Not started** saves nothing. Your first entry in any part saves the day as a draft. The
   **Go to** row at the top moves to each part, such as **Permit to work**.
2. **Fitness check** — for each worker on the day's roster (or a named visitor), pick the
   check, the result (**Fit**, **Not fit**, **Not checked**) and, when not fit, a note. **Mark
   all crew members fit** fills the common case in one click.
3. **Toolbox talk** — the **Topic**, the **Presenter**, the time it was **Held at**, and the
   **attendance photo**. Attendees come from the roster; add a named visitor if needed. At least one
   attendee is required. Choose **Save toolbox talk**.
4. **Pre-work checklist** — answer **Yes**, **No** or **Not applicable** for each item. A "No"
   answer needs a note. **Answer the rest yes** fills only the items with no answer yet.
5. **Permit to work** — add each permit with its **Permit type**, **Permit number**, who it was
   **Issued by**, and **Valid from**/**Valid to**. Close it when the work ends; reopen or add
   another as needed.
6. **Safety officer's report** — the day's counts of **Near misses** and **Observations**, and
   the report text.
7. The header shows **Still needed: …** with the parts that are missing.
8. Choose **Submit and lock** and confirm. After locking, the record cannot be edited.

### Correct a locked day

1. Choose **Correct** and give the **Reason for the correction**.
2. The day reopens as a new version; the correction reason stays on the record. Submit and lock
   it again when done.

### Read the month

1. Open **Safety summary**, pick the **Month** and a **Project** (or all projects).
2. **Waits on you** shows the **Open incidents**. **Off track** shows **Lost-time incidents**,
   **Recordable incidents** and **Near misses**, each only when it is above zero. Otherwise it says
   **No incidents recorded this month.**
3. **Position** shows **Worked hours** and **Safe hours** (from locked or approved attendance),
   **Toolbox talks held**, **Complete days**, and **Days worked without a safety record**.
4. **Show the rows** under a figure opens the underlying days. **Client view** shows the figures
   only — no names, no photos, no project names. On that view, **Print** produces the month for
   the office or the client, and **Back to the full summary** returns.

## What the result looks like

- The work order's section shows each of the last 30 days as **Complete**, **Draft**,
  **Missing: …** (the parts still owed), or **Worked without a safety record** — with the
  **present** count of rostered workers.
- A locked day carries the locked pill and its version number; corrections add versions rather
  than overwrite.
- The monthly summary is the proof of routine: complete days counted, gaps named.

## Common errors and what to do

- **"Safety records are turned off for this organisation. An Admin can turn them on under
  Modules."** — the summary page (and the work-order section) appear once the module is on.
- **"No one is rostered on this work order for this date"** — place the crew on the work
  order's roster first; see [Set up crews and rosters](../crews/set-up-crews-and-roster.md).
- **"Write a note for the No answers first: …"** — a checklist "No" needs its note before the
  day locks.
- **"Not yet checked: …"** — these workers are marked present and have no fitness result. You can lock the day, but it then
  shows as incomplete until a correction adds the missing results.
- **"The entry was not saved"** — what you typed is still in the form. Check the connection and save
  it again.
- **"This day is already locked. Reload the page."** — someone else locked it; reload and use
  **Correct** if it must change.
- **The worked-hours figures say "no locked or approved attendance in this month"** — record
  and approve the crew's attendance first; see
  [Record daily attendance](../crews/record-daily-attendance.md).
- **The checklist is empty** — an Admin adds its items under **Safety records** in **Administration →
  Project setup → Daily site reports**, then chooses **Save changes**.

---

## Bahasa Indonesia

# Pemeriksaan keselamatan harian per perintah kerja

## Untuk apa ini

Sebelum pekerjaan dimulai setiap hari, rutinitas keselamatan regu dicatat per perintah kerja
dan per hari: **pemeriksaan kebugaran** orang-orang di daftar tugas, **pengarahan keselamatan**
dengan foto kehadirannya, **daftar periksa sebelum kerja**, **izin kerja**, dan **laporan
petugas keselamatan**. Hari yang diajukan terkunci, sehingga catatannya menjadi bukti bahwa
rutinitas itu dijalankan. Halaman **Ringkasan keselamatan** menggulung hari-hari itu menjadi
angka bulanan.

## Siapa yang dapat melakukannya

- **Mengisi, mengajukan, dan mengoreksi** hari keselamatan: Admin, Engineer, dan Manajer Proyek
  proyek itu sendiri.
- **Melihat** hitungan dan ringkasan: semua anggota aktif. Nama pekerja dan foto terlihat oleh
  Admin, Eksekutif, Engineer, dan Manajer Proyek proyek itu.
- **Menyiapkan daftar-daftarnya** (jenis pemeriksaan, jenis izin, butir daftar periksa) dan
  menyalakan atau mematikan modulnya: Admin.

## Di mana menemukannya

- Di **halaman perintah kerja** (perintah kerja yang sudah diterbitkan), tab **Dokumen dan
  keselamatan**: **Catatan keselamatan harian** memuat 30 hari terakhir beserta keadaannya, dan
  **Catat hari keselamatan** memulainya untuk tanggal pilihan. Tautan **Keselamatan hari ini** ada di
  bawah kepala halaman perintah kerja. Tautan itu menampilkan keadaan catatan hari ini (**Belum
  dimulai**, **Draf**, atau **Terkunci**) dan membukanya.
- **Ringkasan keselamatan** di menu membuka angka bulanannya. Setiap hari keselamatan punya
  halamannya sendiri dengan lima bagiannya dalam urutan lapangan.

## Langkah-langkah

### Catat satu hari

1. Di halaman perintah kerja, pilih **Tanggal**nya (hari ini adalah yang terbaru) dan pilih
   **Catat hari keselamatan**. Hari yang sudah tercatat terbuka, bukan membuat yang kedua. Membuka
   hari yang **Belum dimulai** tidak menyimpan apa pun. Entri pertama Anda di bagian mana pun
   menyimpan hari itu sebagai draf. Baris **Buka bagian** di atas menuju setiap bagian, misalnya
   **Izin kerja**.
2. **Pemeriksaan kebugaran** — untuk setiap pekerja di daftar tugas hari itu (atau tamu yang
   disebut namanya), pilih pemeriksaannya, hasilnya (**Bugar**, **Tidak bugar**, **Belum
   diperiksa**) dan, bila tidak bugar, catatannya. **Tandai semua anggota regu fit** mengisi
   kasus umumnya sekali klik.
3. **Pengarahan keselamatan** — **Topik**, **Penyampai**, **Dilaksanakan pukul**, dan
   **foto kehadiran**. Pesertanya diambil dari daftar tugas; tambahkan tamu bernama bila perlu.
   Setidaknya satu peserta wajib ada. Pilih **Simpan pengarahan keselamatan**.
4. **Daftar periksa sebelum kerja** — jawab **Ya**, **Tidak**, atau **Tidak berlaku** untuk
   setiap butir. Jawaban "Tidak" butuh catatan. **Jawab sisanya ya** hanya mengisi butir yang
   belum dijawab.
5. **Izin kerja** — tambahkan setiap izin dengan **Jenis izin**, **Nomor izin**, siapa yang
   **Diterbitkan oleh**, dan **Berlaku dari**/**Berlaku sampai**. Tutup saat pekerjaannya
   berakhir; buka kembali atau tambahkan yang lain bila perlu.
6. **Laporan petugas keselamatan** — hitungan **Nyaris celaka** dan **Observasi** hari itu,
   beserta teks laporannya.
7. Kepala halaman menampilkan **Masih dibutuhkan: …** dengan bagian yang belum ada.
8. Pilih **Kirim dan kunci** lalu konfirmasi. Setelah terkunci, catatan ini tidak bisa diubah.

### Koreksi hari yang terkunci

1. Pilih **Koreksi** dan beri **Alasan koreksi**.
2. Hari itu terbuka lagi sebagai versi baru; alasan koreksinya tetap tercatat. Ajukan dan kunci
   lagi bila sudah selesai.

### Baca bulannya

1. Buka **Ringkasan keselamatan**, pilih **Bulan** dan **Proyek**-nya (atau semua proyek).
2. **Menunggu Anda** menampilkan **Insiden terbuka**. **Di luar jalur** menampilkan **Insiden
   kehilangan waktu kerja**, **Insiden tercatat**, dan **Nyaris celaka**, masing-masing hanya bila di
   atas nol. Bila tidak, tertulis **Tidak ada insiden tercatat bulan ini.**
3. **Posisi** menampilkan **Jam kerja** dan **Jam aman** (dari kehadiran yang terkunci atau
   disetujui), **Pengarahan keselamatan**, **Hari lengkap**, dan **Hari bekerja tanpa catatan
   keselamatan**.
4. **Tampilkan barisnya** di bawah satu angka membuka hari-hari di belakangnya. **Tampilan klien**
   menampilkan angkanya saja — tanpa nama, tanpa foto, tanpa nama proyek. Pada tampilan itu, **Cetak**
   menghasilkan bulan itu untuk kantor atau klien, dan **Kembali ke ringkasan lengkap** mengembalikan
   Anda.

## Hasilnya seperti apa

- Bagian perintah kerja menampilkan setiap hari dari 30 hari terakhir sebagai **Lengkap**,
  **Draf**, **Kurang: …** (bagian yang masih ditunggu), atau **Bekerja tanpa catatan
  keselamatan** — dengan hitungan **hadir** pekerja daftar tugas.
- Hari yang terkunci membawa pil terkunci dan nomor versinya; koreksi menambah versi, bukan
  menimpa.
- Ringkasan bulanannya adalah bukti rutinitas: hari lengkap dihitung, celahnya disebut.

## Kesalahan umum dan cara mengatasinya

- **"Catatan keselamatan dimatikan untuk organisasi ini. Admin dapat mengaktifkannya di
  Modul."** — halaman ringkasan (dan bagian perintah kerja) muncul setelah modulnya menyala.
- **"Tidak ada yang ditugaskan pada perintah kerja ini untuk tanggal ini"** — tempatkan dulu
  regu di daftar tugas perintah kerja; lihat [Menyiapkan regu dan daftar tugas](../crews/set-up-crews-and-roster.md).
- **"Tulis catatan untuk jawaban Tidak lebih dulu: …"** — jawaban "Tidak" pada daftar periksa
  butuh catatannya sebelum hari itu terkunci.
- **"Belum diperiksa: …"** — pekerja ini tercatat hadir tetapi belum punya hasil kebugaran. Hari itu tetap
  bisa dikunci, tetapi tampil belum lengkap sampai koreksi menambahkan hasilnya.
- **"Entri tidak disimpan"** — yang Anda ketik masih ada di formulir. Periksa koneksi, lalu simpan
  lagi.
- **"Hari ini sudah dikunci. Muat ulang halaman."** — orang lain menguncinya; muat ulang dan
  gunakan **Koreksi** bila harus berubah.
- **Angka jam kerja menyebut "belum ada kehadiran terkunci atau disetujui pada bulan ini"** —
  catat dan setujui dulu kehadiran regunya; lihat
  [Mencatat kehadiran harian](../crews/record-daily-attendance.md).
- **Daftar periksanya kosong** — Admin menambahkan butirnya di **Catatan keselamatan** pada
  **Administrasi → Pengaturan proyek → Laporan harian lapangan**, lalu memilih **Simpan perubahan**.
