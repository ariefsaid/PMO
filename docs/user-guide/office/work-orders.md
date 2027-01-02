# Work orders and the work-order page

## What this is for

A **work order** is one client order under a project — usually the client's purchase order.
It records what the client ordered, its value, and how far the work has got. One project can
hold several work orders; together they draw down the project's contract ceiling.

Every work order has its own page that gathers, in one place: what it covers, how far it has
got, what it has cost, what has been billed, what documents and issues belong to it.

## Who can do this

- **View** work orders and open the work-order page: every role.
- **Create** a work order: Admin, Executive, Project Manager and Finance. A site engineer named on
  the project may also create one.
- **Edit** a work order, and **Set value**: only while it is a **Draft**. Same roles.
- **Issue** and **Cancel**: Admin, Executive, Project Manager and Finance. Cancel works on a
  Draft or an Issued order. Issuing has extra checks the server applies (for example, who set
  the value and who issues it must be separated for certain steps).
- **Reopen** a closed order: Admin only, and only when the order has no confirmed final BAST.

## Where to find it

- Choose **Work order** in the left menu (the name follows your organisation's own term). The
  page lists every work order, with the tabs **Work orders** and **Materials**.
- Or open a project, then its **Work order** tab. It lists that project's work orders and has
  the same **New work order** button.
- On the **Work order** page, click a row to open a side panel, then choose **Open full page**.
  On the project's tab, click a row to open its page at once.

## Steps

1. On the **Work order** page or the project's **Work order** tab, choose **New work order**.
   Choose the project (already set on the project's tab) and record the client's order. The new
   order starts as a **Draft**, shows **Not yet numbered** and opens on its own page.
2. To change a Draft, open the "⋯" menu on its row in the project's **Work order** tab. Use
   **Edit work order**, **Set value** or **Allocate contract lines** (the quantities this order
   takes from the contract).
3. When the order is ready, choose **Issue work order** in the page header and confirm. An
   issued order gets its number and its content is frozen. To amend it, cancel it and create a
   new one.
4. To stop an order, choose **More actions** → **Cancel work order** and give a reason.
   Cancelling is final. To finish one, use **Close order** in the row menu. An Admin may use
   **Reopen work order** on a closed order that has no confirmed final BAST.
5. To follow progress day to day, open the order's page.

### Keep the organisation's cost disciplines (Admin)

Cost records name a discipline (civil, mechanical, electrical, …) so costs and plans can be read
by discipline. The list is the organisation's own.

1. Open **Administration** → **Project setup** → **Numbering and project lists** and find **Cost disciplines**.
2. **Add discipline**: a **Code** (up to 20 characters, one live code per organisation) and a
   **Name** (up to 120). Use **Edit** to rename one.
3. **Archive** a discipline you no longer use. It leaves the discipline pickers; cost records that
   already name it keep it. Edits and archiving wait for **Save changes** on the page. Other roles see the list read-only.

### Give a work order a short name and a type

A work order can carry a **Short name** (up to 40 characters) and a **Type**. Both are optional. A work order without them stays valid.

1. In **New work order** or **Edit work order**, enter the **Short name**.
2. Choose a **Type**. The field appears when your Admin has added at least one work order type.
3. The work order page shows both in the header, after the client reference.
4. An archived type stays on the work orders that already hold it. A new work order does not offer it.

The people who can create or edit a draft work order can set both. An Admin, Executive, Project Manager, Finance member or site engineer can change both later on the work order page, including after issue and when the work order is closed or cancelled, using **Change** in **Short name and type**. **History** shows the old and new values.

An Admin keeps the list of types in **Administration** → **Project setup** → **Work orders** → **Work order types**. Choose **Add**, then **Save changes**. **Archive** a type to retire it.

## What the result looks like

The page opens on **Site and scope** and carries the rest as tabs. Each tab has its own address,
so Back and a shared link return to the area you were reading. The tab bar shows **Materials**
only when stock, client material or equipment is available to you, and **Issues** only when
incident tracking is on.

**Header.** The title, the status pill, the order number (or *Not yet numbered*) and the client
PO number. Below them: **Held by** with the person's name and the next step (use **History** to
see past steps), then **Project**, **Client**, **Order value** and **Progress**. A cancelled order
shows the reason.

| Tab | What it shows |
|---|---|
| **Site and scope** | **Responsible person** (the site engineer who gets material warnings), **Scope and progress** (each allocated contract line with accepted quantity and percent complete), **Progress curve**, **Sections** with readiness (**Not ready**, **Ready**, **Blocked**) and **Add section**, **Crews today**, **Site reports**. |
| **Cost and plan** | Figures for **Cost plan**, **Actual cost**, **Cost difference**, **Direct margin** and **After shared cost**. Then **Plan and targets** and **Daily target**, with today's target, actual and gap in one line. Below them: **Cost by category** (switch **By category** or **By discipline**), **Revenue plan curve against actual**, **Cost and schedule performance index** and **Cost variations**. Records with no discipline group under *No discipline*. |
| **Billing** | **Invoices** (**Invoiced**, **Pending**, **Paid**, **Remaining**), **Acceptances** (Draft, Confirmed, Final), **Done, not yet claimed**, **Billing steps**, **Surveys** and **Quantity changes** (**Request change**). If an issued order has no billing steps, Finance or an Admin can choose **Apply a template** to copy a template's steps to it. |
| **Materials** | **Stock for this work order**, **Consumables**, **Equipment on this work order**, **Material stages** and **Client material**. |
| **Inspections and close-out** | **Third-party inspections** and **Still missing**, the checklist of what is left to close the order. |
| **Documents and safety** | **Documents** (**Add document**) and **Daily safety records**. |
| **Issues** | The incidents that name this order, with a status filter. **File incident** files one against this order. |
| **Tasks** | This order's tasks, with the same filters, views and grouping as the project's Tasks tab. The list is already limited to this order. |

Other records link here too: a sales invoice, an acceptance, a cost record, a task or an issue
that names the work order links to its page. The breadcrumb at the top returns you to the
project.

## Common problems

| What you see | What to do |
|---|---|
| *Work order not found — It doesn't exist, or you don't have access.* | The link points to an order you cannot read (a typo, another organisation, or no access). Ask your Admin if you expect access. |
| *Not yet numbered* in place of a number | The order is still a Draft. Issue it to give it its number. |
| *Cost and plan are hidden for your role.* | Your role cannot read prices. Ask an administrator for access. |
| A section fails to load | Use that section's retry button. Other sections keep working. |
| *Your role does not see …* | Retrying does not help, because your role does not read that part. Ask an admin for access. |
| The **Responsible person** has no picker | Only Admin, Executive, Project Manager and Finance name the site engineer. |
| A close-out item has no **Update** button | The line under the item names who completes it. Items are completed only while the order is **Issued**. |
| *“…” did not open* at the top of the **Contract** tab | A link asked for an action you cannot do now. The line says whether it is your role, the status of the order or a setting. Close it with **×**. |
| *No contract lines are allocated to this work order yet.* | Allocate contract lines with **Allocate contract lines** in the row menu on the project's **Work order** tab. |
| No **Issue work order** button on a Draft | Your role cannot issue, or the order cannot be issued yet. The server decides, and its refusal message names the remedy. Usually a different person must do the step. |
## Bahasa Indonesia

# Perintah kerja dan halaman perintah kerja

## Untuk apa ini

**Perintah kerja** adalah satu pesanan klien di bawah sebuah proyek — biasanya purchase order
klien. Ia mencatat apa yang dipesan klien, nilainya, dan seberapa jauh pekerjaan berjalan.
Satu proyek dapat memiliki beberapa perintah kerja; semuanya bersama-sama mengurangi pagu
kontrak proyek.

Setiap perintah kerja punya halamannya sendiri yang mengumpulkan dalam satu tempat: apa
lingkupnya, seberapa jauh kemajuannya, berapa biayanya, apa yang sudah ditagihkan, dan
dokumen serta masalah yang melekat padanya.

## Siapa yang dapat melakukannya

- **Melihat** perintah kerja dan membuka halaman perintah kerja: semua peran.
- **Membuat** perintah kerja: Admin, Eksekutif, Manajer Proyek, dan Keuangan. Insinyur lapangan
  yang tercatat pada proyek juga dapat membuatnya.
- **Mengubah** perintah kerja dan **Tetapkan nilai**: hanya selagi berstatus **Draf**. Peran yang sama.
- **Menerbitkan** dan **Membatalkan**: Admin, Eksekutif, Manajer Proyek, dan Keuangan.
  Pembatalan berlaku untuk pesanan Draf atau Diterbitkan. Penerbitan punya pemeriksaan tambahan
  dari server (misalnya, orang yang menetapkan nilai dan yang menerbitkan harus berbeda pada
  langkah tertentu).
- **Membuka kembali** pesanan yang sudah ditutup: hanya Admin, dan hanya bila pesanan belum
  punya BAST akhir yang dikonfirmasi.

## Di mana menemukannya

- Pilih **Perintah kerja** di menu kiri (namanya mengikuti istilah organisasi Anda). Halaman itu
  mendaftar semua perintah kerja, dengan tab **Perintah kerja** dan **Material**.
- Atau buka proyek, lalu tab **Perintah kerja**-nya. Tab itu mendaftar perintah kerja proyek
  tersebut dan punya tombol **Perintah kerja baru** yang sama.
- Di halaman **Perintah kerja**, klik baris untuk membuka panel samping, lalu pilih **Buka halaman
  penuh**. Di tab proyek, klik baris langsung membuka halamannya.

## Langkah-langkah

1. Di halaman **Perintah kerja** atau tab **Perintah kerja** proyek, pilih **Perintah kerja
   baru**. Pilih proyek (sudah terisi di tab proyek) lalu catat pesanan klien. Pesanan baru
   berstatus **Draf**, bertanda **Belum bernomor**, dan terbuka di halamannya sendiri.
2. Untuk mengubah Draf, buka menu "⋯" pada barisnya di tab **Perintah kerja** proyek. Gunakan
   **Edit SPK**, **Tetapkan nilai**, atau **Alokasikan baris kontrak** (kuantitas yang diambil
   pesanan ini dari kontrak).
3. Saat pesanan siap, pilih **Terbitkan Perintah kerja** di kepala halaman lalu konfirmasi.
   Pesanan yang diterbitkan mendapat nomornya dan isinya dibekukan. Untuk mengubahnya, batalkan
   lalu buat yang baru.
4. Untuk menghentikan pesanan, pilih **Tindakan lainnya** → **Batalkan Perintah kerja** dan isi
   alasan. Pembatalan bersifat final. Untuk menyelesaikan pesanan, gunakan **Tutup SPK** di menu
   baris. Admin dapat memakai **Buka kembali Perintah kerja** pada pesanan tertutup yang belum
   punya BAST akhir yang dikonfirmasi.
5. Untuk memantau kemajuan sehari-hari, buka halaman pesanan.

### Mengelola disiplin biaya organisasi (Admin)

Catatan biaya menyebut disiplin (sipil, mekanikal, elektrikal, …) agar biaya dan rencana dapat
dibaca per disiplin. Daftarnya milik organisasi sendiri.

1. Buka **Administrasi** → **Pengaturan proyek** → **Penomoran dan daftar proyek** dan cari **Disiplin biaya**.
2. **Tambah disiplin**: **Kode** (hingga 20 karakter, satu kode aktif per organisasi) dan
   **Nama** (hingga 120). Gunakan **Ubah** untuk mengganti nama.
3. **Arsipkan** disiplin yang tidak dipakai lagi. Ia keluar dari pilihan disiplin; catatan biaya
   yang sudah menyebutnya tetap memakainya. Perubahan dan pengarsipan menunggu **Simpan perubahan** di halaman. Peran lain melihat daftar ini tanpa dapat mengubah.

### Memberi perintah kerja nama singkat dan jenis

Perintah kerja dapat memiliki **Nama singkat** (hingga 40 karakter) dan **Jenis**. Keduanya opsional. Perintah kerja tanpa keduanya tetap sah.

1. Di **Perintah kerja baru** atau **Edit SPK**, isi **Nama singkat**.
2. Pilih **Jenis**. Kolom ini muncul jika Admin sudah menambahkan setidaknya satu jenis perintah kerja.
3. Halaman perintah kerja menampilkan keduanya di kepala halaman, setelah referensi klien.
4. Jenis yang diarsipkan tetap ada pada perintah kerja yang sudah memilikinya. Perintah kerja baru tidak menawarkannya.

Orang yang dapat membuat atau mengubah draf perintah kerja dapat mengisi keduanya. Admin mengelola daftar jenis di **Administrasi** → **Pengaturan proyek** → **Perintah kerja** → **Jenis perintah kerja**. Pilih **Tambah**, lalu **Simpan perubahan**. **Arsipkan** jenis untuk menghentikannya.

## Bagaimana hasilnya

Halaman terbuka pada **Lokasi dan lingkup** dan membawa sisanya sebagai tab. Tiap tab punya
alamatnya sendiri, jadi tombol Kembali dan tautan yang dibagikan kembali ke area yang Anda baca.
Tab **Material** hanya tampil bila stok, material klien, atau peralatan tersedia bagi Anda, dan
**Masalah** hanya bila pelacakan insiden aktif.

**Kepala halaman.** Judul, pil status, nomor pesanan (atau *Belum bernomor*), dan nomor PO klien.
Di bawahnya: **Dipegang oleh** dengan nama orangnya dan langkah berikutnya (gunakan **Riwayat**
untuk melihat langkah sebelumnya), lalu **Proyek**, **Klien**, **Nilai pesanan**, dan
**Kemajuan**. Pesanan yang dibatalkan menampilkan alasannya.

| Tab | Isinya |
|---|---|
| **Lokasi dan lingkup** | **Penanggung jawab** (insinyur lapangan yang menerima peringatan material), **Lingkup dan kemajuan** (tiap baris kontrak yang dialokasikan dengan kuantitas diterima dan persen selesai), **Kurva progres**, **Bagian** dengan kesiapan (**Belum siap**, **Siap**, **Terhambat**) dan **Tambah bagian**, **Regu hari ini**, **Laporan lapangan**. |
| **Biaya dan rencana** | Angka **Rencana biaya**, **Biaya aktual**, **Selisih biaya**, **Margin langsung**, dan **Setelah biaya bersama**. Lalu **Rencana dan target** dan **Target harian**, dengan target, aktual, dan selisih hari ini dalam satu baris. Di bawahnya: **Biaya per kategori** (pilih **Per kategori** atau **Per disiplin**), **Kurva rencana pendapatan vs aktual**, **Indeks kinerja biaya dan jadwal**, dan **Variasi biaya**. Catatan tanpa disiplin dikelompokkan di bawah *Tanpa disiplin*. |
| **Penagihan** | **Invoice** (**Ditagihkan**, **Menunggu**, **Dibayar**, **Sisa**), **Penerimaan** (Draf, Dikonfirmasi, Akhir), **Selesai, belum diklaim**, **Langkah penagihan**, **Survei**, dan **Perubahan kuantitas** (**Minta perubahan**). |
| **Material** | **Stok untuk perintah kerja ini**, **Bahan habis pakai**, **Peralatan pada perintah kerja ini**, **Tahap material**, dan **Material klien**. |
| **Inspeksi dan penutupan** | **Inspeksi pihak ketiga** dan **Masih kurang**, daftar yang tersisa untuk menutup pesanan. |
| **Dokumen dan keselamatan** | **Dokumen** (**Tambah dokumen**) dan **Catatan keselamatan harian**. |
| **Masalah** | Insiden yang menyebut pesanan ini, dengan filter status. **Laporkan insiden** mencatat satu untuk pesanan ini. |
| **Tugas** | Tugas pesanan ini, dengan filter, tampilan, dan pengelompokan yang sama seperti tab Tugas proyek. Daftarnya sudah terbatas pada pesanan ini. |

Catatan lain juga menaut ke sini: faktur penjualan, penerimaan, catatan biaya, tugas, atau
masalah yang menyebut perintah kerja akan menaut ke halamannya. Jejak navigasi di bagian atas
mengembalikan Anda ke proyek.

## Masalah umum

| Yang Anda lihat | Yang perlu dilakukan |
|---|---|
| *Perintah kerja tidak ditemukan — Perintah kerja ini tidak ada, atau Anda tidak memiliki akses.* | Tautan menunjuk pesanan yang tidak dapat Anda baca (salah ketik, organisasi lain, atau tanpa akses). Tanyakan ke Admin bila Anda merasa seharusnya punya akses. |
| *Belum bernomor* menggantikan nomor | Pesanan masih Draf. Terbitkan untuk memberinya nomor. |
| *Biaya dan rencana disembunyikan untuk peran Anda.* | Peran Anda tidak dapat membaca harga. Minta akses kepada administrator. |
| Satu bagian gagal dimuat | Gunakan tombol coba lagi pada bagian itu. Bagian lain tetap berjalan. |
| *Peran Anda tidak melihat …* | Mencoba lagi tidak membantu, karena peran Anda tidak membaca bagian itu. Minta akses ke admin. |
| **Penanggung jawab** tidak punya pilihan | Hanya Admin, Eksekutif, Manajer Proyek dan Finance yang menunjuk insinyur lapangan. |
| Butir penutupan tidak punya tombol **Perbarui** | Baris di bawah butir menyebut siapa yang menyelesaikannya. Butir hanya diisi selagi pesanan berstatus **Diterbitkan**. |
| *“…” tidak dibuka* di bagian atas tab **Kontrak** | Tautan meminta tindakan yang belum dapat Anda lakukan. Baris itu menyebut penyebabnya: peran Anda, status pesanan, atau pengaturan. Tutup dengan **×**. |
| *Belum ada baris kontrak yang dialokasikan ke perintah kerja ini.* | Alokasikan baris kontrak dengan **Alokasikan baris kontrak** di menu baris pada tab **Perintah kerja** proyek. |
| Tidak ada tombol **Terbitkan Perintah kerja** pada Draf | Peran Anda tidak dapat menerbitkan, atau pesanan belum dapat diterbitkan. Server yang memutuskan, dan pesan penolakannya menyebut jalan keluarnya. Biasanya orang lain yang harus melakukan langkah itu. |
