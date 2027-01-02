# Set up payment requests

## What this is for

Payment requests let members ask for a payment with the required documents. You turn the feature on,
say which documents are required, name the people for each step, and load the requests of your old
system. Recording an invoice and a payment directly stays possible.

## Who can do this

- **Change these settings and import the history**: Admin.
- **Hold a step**: an active Admin, Executive, Project Manager or Finance member. The requester never
  holds a step on their own request.

## Where to find it

**Administration** → **Payment requests** (under **Finance**). The page has the settings, **Steps and
people** and **History from the old system**.

## Steps

### Turn it on and set the number

1. Turn on **Payment requests**.
2. Under **Request number**, set the **Prefix**, the **Digits** and the **First number**. Read the
   **Example**, such as PAY-021. If your old system used numbers, start above the last one.
3. Choose **Save changes**.

### Set the required documents

1. Under **Required documents**, choose **Add a required document**.
2. Choose the **Type**: **Goods**, **Service** or **Rental**. Enter the **Document name**.
3. To ask for the document only for larger payments, fill in **Required from amount (optional)**.
4. Write a **Note for the requester (optional)**, for example who must sign.
5. Turn on **Tax document** when the tax checker reads this file. When such a file is replaced, the tax
   check repeats.
6. Choose **Save**. The document is saved at once.

To change or stop a document, open the **⋯** menu of its row and choose **Edit** or **Archive**.
Requests that were sent keep their own list.

### Name the people for each step

1. Go to **Steps and people**.
2. Keep **Document check** and **Tax check** on, or turn off a check you do not use.
3. At **Document check**, **Tax check** and **Finance approval**, choose **Add a person**. With nobody
   chosen, every Finance user holds the step.
4. Name at least two people. One person cannot give every decision on a request, and the person who
   approves does not record the payment.
5. Turn on **Skip project approval** if an approved order with enough received value needs no second
   project approval. It works only for orders with receipt lines. It needs the document check or the tax
   check.
6. Turn on **Fast track** to allow one check by an Executive or a Finance approver in place of all
   steps.
7. Choose **Save changes**. Waiting requests move to the new people. Decisions already taken stay.

The project approval has no list here. It follows the approvers of the project's purchases (see
[Approval routing](../office/approval-routing.md)).

### Load the history of your old system

1. Prepare an .xlsx file with one row for each old request. These columns are required: **Source key**,
   **Old number**, **Status**, **Date requested**, **Requester**, **Supplier**, **Amount**,
   **Currency** and **Description**. Use these rules:
   - **Source key** is the key of the row in the old system. It keeps a second import from adding the
     row again.
   - **Status** is Paid, Rejected, Cancelled or Open.
   - Write dates as year-month-day, for example 2026-03-02.
   - **Project** is the project code. Blank means overhead.
   - Put | between two **Approvers** or two **Document links**.
2. Under **History from the old system**, choose **Import history**.
3. Enter the **Allowed document hosts**: the host names of your document links, for example
   files.example.com. Choose **Next**.
4. Choose the file. Confirm **Match columns**.
5. Read **Review before importing**. Nothing is saved yet. Each row says what it becomes or why it is
   refused.
6. Choose **Load 7 rows**, then **Done**.
7. Choose **See the result and the total per project**. Compare the **Amount in the file** with the
   **Amount stored**. The **Explanation** names the rows behind each **Difference**.
8. Choose **Download refused and left out rows**, correct them in the file and import it again. Rows
   that are already loaded do not change.

## What the result looks like

- Members see **Payment requests** under **My work**. Finance, Executive and Admin see **Payment lists**
  under **Finance**.
- A finished old request becomes a read-only record with the status **Imported**. It adds no cost,
  invoice or payment.
- An open old request becomes a draft. A member must send it.
- The next automatic number does not change after an import.

## Common errors and what to do

- **"Not available for your ERP"** — the supplier invoices of your organisation are made in the ERP.
  Payment requests cannot be turned on now. Requests that exist are paused: members can read them, and
  Finance can cancel the open ones.
- **"The first number cannot be below ⟨number⟩."** — a request already uses that number. Enter a
  higher number.
- **"Cannot be saved yet"** — skipping the project approval needs the document check or the tax check.
  Turn on one of them.
- **"⟨Name⟩ cannot hold this step"** — the person's role is not one of the four. Remove them, or
  change their role (see
  [Add a person, give them a role, and remove access](users-and-access.md)).
- **"1 request waits without a holder"** — add another person to the step. The request then opens for
  that person.
- **"No required documents yet"** — a request can be sent without files. Add what each type needs.
- **"Project code ⟨code⟩ does not exist"** in the import — create the project or correct the code.
- **"Key ⟨key⟩ is in the file twice"** — keep one of the rows.
- **"Left out: invoice ⟨number⟩ of this supplier is already entered by hand"** — the invoice is
  already in PMO. No action is needed.
- **"The link check stopped"** — the rows are saved and the addresses stay. Choose **Try again**.
- **Import history in the ⋯ menu of Payment requests opens another page** — use **Administration** →
  **Payment requests**.

---

## Bahasa Indonesia

# Menyiapkan permintaan pembayaran

## Untuk apa ini

Dengan permintaan pembayaran, anggota meminta pembayaran disertai dokumen wajib. Anda mengaktifkan
fiturnya, menentukan dokumen wajib, menunjuk orang untuk setiap langkah, dan memuat permintaan dari
sistem lama. Mencatat invoice dan pembayaran secara langsung tetap bisa.

## Siapa yang dapat melakukannya

- **Mengubah pengaturan ini dan mengimpor riwayat**: Admin.
- **Memegang langkah**: anggota aktif dengan peran Admin, Eksekutif, Manajer Proyek, atau Keuangan.
  Pemohon tidak pernah memegang langkah pada permintaannya sendiri.

## Di mana menemukannya

**Administrasi** → **Permintaan pembayaran** (di bawah **Keuangan**). Halamannya memuat pengaturan,
**Langkah dan orang**, dan **Riwayat dari sistem lama**.

## Langkah-langkah

### Mengaktifkan dan mengatur nomor

1. Aktifkan **Permintaan pembayaran**.
2. Di **Nomor permintaan**, atur **Awalan**, **Lebar angka**, dan **Nomor pertama**. Baca **Contoh**,
   misalnya PAY-021. Bila sistem lama memakai nomor, mulai di atas nomor terakhirnya.
3. Pilih **Simpan perubahan**.

### Mengatur dokumen wajib

1. Di **Dokumen wajib**, pilih **Tambah dokumen wajib**.
2. Pilih **Jenis**: **Barang**, **Jasa**, atau **Sewa**. Isi **Nama dokumen**.
3. Untuk meminta dokumen hanya pada pembayaran besar, isi **Wajib mulai dari jumlah (opsional)**.
4. Tulis **Catatan untuk pemohon (opsional)**, misalnya siapa yang harus menandatangani.
5. Aktifkan **Dokumen pajak** bila pemeriksa pajak membaca berkas ini. Bila berkas seperti itu diganti,
   pemeriksaan pajak diulang.
6. Pilih **Simpan**. Dokumennya langsung tersimpan.

Untuk mengubah atau menghentikan dokumen, buka menu **⋯** barisnya dan pilih **Ubah** atau
**Arsipkan**. Permintaan yang sudah dikirim tetap memakai daftarnya sendiri.

### Menunjuk orang untuk setiap langkah

1. Buka **Langkah dan orang**.
2. Biarkan **Pemeriksaan dokumen** dan **Pemeriksaan pajak** aktif, atau matikan pemeriksaan yang tidak
   Anda pakai.
3. Di **Pemeriksaan dokumen**, **Pemeriksaan pajak**, dan **Persetujuan Keuangan**, pilih **Tambah
   orang**. Tanpa orang terpilih, semua pengguna Keuangan memegang langkah itu.
4. Tunjuk sedikitnya dua orang. Satu orang tidak dapat memberi semua keputusan pada satu permintaan, dan
   orang yang menyetujui tidak mencatat pembayarannya.
5. Aktifkan **Lewati persetujuan proyek** bila pesanan yang disetujui dengan nilai penerimaan yang cukup
   tidak memerlukan persetujuan proyek lagi. Ini hanya berlaku untuk pesanan dengan baris penerimaan.
   Pengaturan ini membutuhkan pemeriksaan dokumen atau pemeriksaan pajak.
6. Aktifkan **Jalur cepat** untuk mengizinkan satu pemeriksaan oleh Eksekutif atau penyetuju Keuangan
   sebagai pengganti semua langkah.
7. Pilih **Simpan perubahan**. Permintaan yang menunggu berpindah ke orang yang baru. Keputusan yang
   sudah diambil tetap berlaku.

Persetujuan proyek tidak punya daftar di sini. Langkah itu mengikuti penyetuju pengadaan proyeknya
(lihat [Perutean persetujuan](../office/approval-routing.md)).

### Memuat riwayat sistem lama

1. Siapkan berkas .xlsx dengan satu baris untuk setiap permintaan lama. Kolom ini wajib: **Kunci
   sumber**, **Nomor lama**, **Status**, **Tanggal diajukan**, **Pemohon**, **Supplier**, **Jumlah**,
   **Mata uang**, dan **Keterangan**. Ikuti aturan ini:
   - **Kunci sumber** adalah kunci baris di sistem lama. Dengan kunci ini impor kedua tidak menambah
     baris yang sama.
   - **Status** berisi Lunas, Ditolak, Dibatalkan, atau Menunggu.
   - Tulis tanggal sebagai tahun-bulan-hari, misalnya 2026-03-02.
   - **Proyek** adalah kode proyek. Kosong berarti overhead.
   - Taruh | di antara dua **Penyetuju** atau dua **Tautan dokumen**.
2. Di **Riwayat dari sistem lama**, pilih **Impor riwayat**.
3. Isi **Host dokumen yang diizinkan**: nama host tautan dokumen Anda, misalnya files.example.com.
   Pilih **Lanjut**.
4. Pilih berkasnya. Konfirmasi **Cocokkan kolom**.
5. Baca **Tinjau sebelum mengimpor**. Belum ada yang disimpan. Setiap baris menyebut menjadi apa baris
   itu atau mengapa ditolak.
6. Pilih **Muat 7 baris**, lalu **Selesai**.
7. Pilih **Lihat hasil dan total per proyek**. Bandingkan **Jumlah di file** dengan **Jumlah
   tersimpan**. **Penjelasan** menyebut baris di balik setiap **Selisih**.
8. Pilih **Unduh baris yang ditolak dan dilewati**, perbaiki di berkasnya, lalu impor lagi. Baris yang
   sudah dimuat tidak berubah.

## Bagaimana hasilnya

- Anggota melihat **Permintaan pembayaran** di **Pekerjaan saya**. Keuangan, Eksekutif, dan Admin
  melihat **Daftar pembayaran** di **Keuangan**.
- Permintaan lama yang sudah selesai menjadi catatan hanya baca dengan status **Diimpor**. Catatan itu
  tidak menambah biaya, invoice, atau pembayaran.
- Permintaan lama yang masih terbuka menjadi draf. Seorang anggota harus mengirimnya.
- Nomor otomatis berikutnya tidak berubah setelah impor.

## Kesalahan umum dan cara mengatasinya

- **"Tidak tersedia untuk ERP Anda"** — invoice supplier organisasi Anda dibuat di ERP. Permintaan
  pembayaran saat ini tidak dapat diaktifkan. Permintaan yang sudah ada dijeda: anggota dapat
  membacanya, dan Keuangan dapat membatalkan yang masih berjalan.
- **"Nomor pertama tidak boleh di bawah ⟨nomor⟩."** — sebuah permintaan sudah memakai nomor itu. Isi
  nomor yang lebih tinggi.
- **"Belum bisa disimpan"** — melewati persetujuan proyek membutuhkan pemeriksaan dokumen atau
  pemeriksaan pajak. Aktifkan salah satunya.
- **"⟨Nama⟩ tidak dapat memegang langkah ini"** — perannya bukan salah satu dari empat peran itu. Hapus
  orang itu dari daftar, atau ubah perannya (lihat
  [Menambah orang, memberi peran, dan mencabut akses](users-and-access.md)).
- **"1 permintaan menunggu tanpa pemegang"** — tambahkan orang lain pada langkah itu. Permintaannya lalu
  terbuka untuk orang itu.
- **"Belum ada dokumen wajib"** — permintaan bisa dikirim tanpa berkas. Tambahkan yang wajib untuk tiap
  jenis.
- **"Kode proyek ⟨kode⟩ tidak ada"** saat impor — buat proyeknya atau perbaiki kodenya.
- **"Kunci ⟨kunci⟩ muncul dua kali di file"** — sisakan satu barisnya.
- **"Dilewati: invoice ⟨nomor⟩ dari supplier ini sudah dimasukkan manual"** — invoice-nya sudah ada di
  PMO. Tidak perlu tindakan.
- **"Pemeriksaan tautan terhenti"** — barisnya sudah tersimpan dan alamatnya tetap ada. Pilih **Coba
  lagi**.
- **Riwayat impor di menu ⋯ Permintaan pembayaran membuka halaman lain** — gunakan **Administrasi** →
  **Permintaan pembayaran**.
