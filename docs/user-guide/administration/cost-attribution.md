# Place untagged cost onto projects

## What this is for

When cost arrives from your accounting system, most of it already names a project. Some does not — a
shared account, an overhead, a bill booked without a project tag. **Cost attribution** rules place
that untagged cost onto one or more projects by a percentage, so the project's actual cost is complete
without anyone re-keying it.

Rules are read-side only: PMO uses them to show and total the cost. Nothing is written back to your
accounting system.

**Who can do this:** **Finance** and **Admin** add, edit and end rules. Other roles that can open
**Administration** read the list.

## Where to find it

**Administration → Cost attribution** (in the **Finance** group of the Administration side menu).

## Steps

1. Open **Administration → Cost attribution** and choose **Add rule**.
2. Give the rule a **Rule name**.
3. Under **Match by**, choose what the rule looks for: **An account group** (then pick the **ERP account
   group**), or **One ERP account** (then pick the **ERP account**).
4. Optionally narrow it under **Narrow to (optional)** by **Cost centre** and by **Party** (with a
   **Party type** such as Employee).
5. Under **Posting dates it applies to**, set **Applies from** and, if the rule has an end,
   **Applies until (optional)**.
6. Under **Goes to**, add a project and its **Percent**; use **Add project** for more. The
   percentages must total 100.
7. Choose **Preview effect** to see how much of the untagged cost the rule would place on each
   project and month, before you save.
8. Choose **Apply rule**. The rule waits under the list, with **Edit** and **Undo**.
9. Choose **Save changes** at the bottom of the page. The rule is saved only then.
10. To stop a rule, use **End** on its row, confirm **End rule**, and choose **Save changes**. It stops
    applying to cost posted after today; cost already attributed stays attributed.

## What the result looks like

- The list shows each rule with its **Match**, where it **Goes to** with the split, its **Posting
  dates**, and its **Version** — the version goes up each time the rule is saved again.
- Project cost totals include the attributed share, and say so: *Includes … attributed by cost rules*,
  with the tagged amount beside it.
- A **Preview effect** counts the untagged ledger lines that match in the rule's window, and warns if
  some of that cost sits on an account that is not linked to a budget category, because it will not
  then appear in project actuals.
- Ending a rule leaves the past alone: only cost posted after today stops being attributed.
- Changing the split of a saved rule also changes past months, back to the date the rule applies from.
  The form says so before you save. To change only future cost, keep the split, end the rule and add a
  new rule that starts the day after.
- When the account tree in your accounting system changes, two rules with an equal score can start to
  match the same account. The list then marks both rules under **Match**, with both rule names and the
  account.

## Cost rates of people

The cost rates of people stand on their own page: **Administration → Labour cost**, in the same group. Finance and
Admin change them. An Executive reads them. **Cost attribution** has a link to that page below its rules.

1. The line under the title says how many people have approved hours without a rate. Choose it to see only them.
2. Choose **Set rate** in the row of a person. PMO fills in the first day without a rate, so the rate covers all the
   hours. A person does not need a login.
3. Enter the **Amount** and choose **Save rate**. The rate is saved at once and the hours get a price.
4. Choose a name to see the rate of today, every other rate with the hours it priced, and who changed them.

| Tab | What you do there |
| --- | --- |
| **People's rates** | Give one person an own rate. An own rate goes before the rate of a role or a class. |
| **Class and role rates** | Add, end or archive a rate for a class or a role. Choose **Save changes** to save. |
| **Classes** | Name the labour classes and give a person without a login a class. Choose **Save changes** to save. |
| **Settings** | Turn labour cost in money on or off. Choose **Save changes** to save. |

- A rate that already priced hours can only be ended. To change the amount, add a new rate with a later start date.
- **"Hours until … already have a price."** — the start date is too early. Choose **Use …** to take the first day
  that is possible.
- A vendor's worker has the mark **Not priced**. Their cost comes with the bill of the vendor, so they have no rate.

### Import rates from a list

1. On **Administration → Labour cost**, choose **Import rates**. You can take the template from the first step.
2. Fill one row for each rate: **Code** of the person, **Rate per** (hour, day or month), **Amount** and **Start date**.
   The other columns may stay blank. A blank labour class takes the class of the person on the start date.
3. Choose the file. PMO shows what happens to every row before anything is saved.
4. Choose **Save … rates**. Rows with a fault are not saved. Download them, correct them and import that file.

- Importing the same file again changes nothing. Its rows show **Already saved**.
- Two rows with the same person and start date are both refused. Keep the right one.

### Count labour in project cost

This is for organisations that do not record salaries in an accounting system. Finance and
Admin change it.

1. Open the tab **Settings** and choose the day in **Count hours from**.
2. Choose **See the effect on projects**. PMO shows the cost of each project now and after, and nothing is saved yet.
3. Read **Check: maybe the same salaries**. It lists labour that was already paid through a purchase or a claim. If the
   same people also enter hours, their cost counts twice.
4. Choose **Count labour in … projects**.

**Stop counting** takes labour out of project cost again, after the same preview. When an accounting system with its own
ledger is connected, PMO stops counting by itself and tells each Admin.

## Common errors and what to do

- **"Only Finance and Admin can change cost attribution rules."** — your role reads the list.
- **"Percentages must total 100."** — adjust the percentages across the projects.
- **"Percentages must be above 0, at most 100, with up to 4 decimals."** — correct the figure.
- **"Each project can appear only once."** — put all of a project's share on its one line.
- **"Pick a project for every line."** — a percentage row has no project.
- **"This rule overlaps another rule"** — another rule with equal specificity covers the same cost.
  Narrow one of them by cost centre or party, or change the dates.
- **"… match the same account … with an equal score."** — only one of the two rules applies to that
  account. Narrow one of them by cost centre or party, or change the dates.
- **"This rule has changed since you opened it"** — someone saved a newer version. The list reloads;
  reopen the rule to edit the latest version.
- **"Cannot be earlier than the day before the start date."** — the end date is before the start.
- **"Enter the party, or clear the party type."** — a party type without a party cannot match
  anything.
- **Preview shows "No untagged ledger lines match this rule"** — nothing in that window fits the
  match. Widen the dates or check the account and narrowing.
- **Some cost is “Not mapped”** — map that account to a budget category in the **Budget account map**
  (**Administration → Costs and account mapping**, in the **Finance** group), or the cost will not
  show in project actuals.

---

## Bahasa Indonesia

# Menempatkan biaya tanpa proyek ke proyek

## Untuk apa ini

Saat biaya datang dari sistem akuntansi Anda, sebagian besar sudah menyebut proyek. Sebagian tidak —
akun bersama, biaya overhead, tagihan yang dicatat tanpa tanda proyek. Aturan **Alokasi biaya**
menempatkan biaya tanpa proyek itu ke satu atau beberapa proyek menurut persentase, sehingga biaya
aktual proyek lengkap tanpa diketik ulang.

Aturan hanya untuk sisi baca: PMO memakainya untuk menampilkan dan menjumlahkan biaya. Tidak ada yang
ditulis kembali ke sistem akuntansi Anda.

**Siapa yang bisa melakukannya:** **Keuangan** dan **Admin** menambah, mengubah, dan mengakhiri aturan.
Peran lain yang dapat membuka **Administrasi** membaca daftarnya.

## Di mana menemukannya

**Administrasi → Alokasi biaya** (di grup **Keuangan** pada menu samping Administrasi).

## Langkah-langkah

1. Buka **Administrasi → Alokasi biaya** dan pilih **Tambah aturan**.
2. Beri **Nama aturan**.
3. Di **Cocokkan berdasarkan**, pilih apa yang dicari aturan: **Grup akun** (lalu pilih **Grup akun
   ERP**), atau **Satu akun ERP** (lalu pilih **Akun ERP**).
4. Bila perlu persempit di **Persempit ke (opsional)** menurut **Pusat biaya** dan **Pihak** (dengan
   **Jenis pihak** seperti Karyawan).
5. Di **Tanggal posting yang berlaku**, isi **Berlaku mulai** dan, bila aturan berakhir,
   **Berlaku sampai (opsional)**.
6. Di **Dialokasikan ke**, tambahkan proyek dan **Persen**-nya; gunakan **Tambah proyek** untuk lebih.
   Persentasenya harus berjumlah 100.
7. Pilih **Pratinjau dampak** untuk melihat berapa biaya tanpa proyek yang akan ditempatkan aturan itu ke
   tiap proyek dan bulan, sebelum disimpan.
8. Pilih **Terapkan aturan**. Aturan menunggu di bawah daftar, dengan **Ubah** dan **Urungkan**.
9. Pilih **Simpan perubahan** di bagian bawah halaman. Aturan baru tersimpan saat itu.
10. Untuk menghentikan aturan, gunakan **Akhiri** pada barisnya, konfirmasi **Akhiri aturan**, lalu pilih
    **Simpan perubahan**. Aturan berhenti berlaku untuk biaya yang diposting setelah hari ini; biaya
    yang sudah dialokasikan tetap dialokasikan.

## Hasilnya seperti apa

- Daftar menampilkan setiap aturan dengan **Kecocokan**-nya, **Dialokasikan ke** beserta pembagiannya,
  **Tanggal posting**-nya, dan **Versi**-nya — versinya naik setiap kali aturan disimpan lagi.
- Total biaya proyek memuat bagian yang dialokasikan, dan menyebutnya: *Termasuk … dialokasikan oleh
  aturan biaya*, dengan jumlah yang ditandai di ERP di sampingnya.
- **Pratinjau dampak** menghitung baris buku besar tanpa proyek yang cocok dalam rentang aturan, dan
  memperingatkan bila sebagian biaya itu berada di akun yang tidak tertaut ke kategori anggaran,
  karena biaya itu tidak akan muncul di aktual proyek.
- Mengakhiri aturan tidak mengubah masa lalu: hanya biaya yang diposting setelah hari ini yang berhenti
  dialokasikan.
- Mengubah pembagian aturan yang sudah disimpan juga mengubah bulan-bulan yang sudah lewat, sejak
  tanggal mulai berlakunya aturan. Formulir mengatakannya sebelum Anda menyimpan. Untuk mengubah biaya
  mendatang saja, biarkan pembagiannya, akhiri aturan itu, lalu tambah aturan baru yang mulai sehari
  setelahnya.
- Bila pohon akun di sistem akuntansi Anda berubah, dua aturan dengan skor yang sama bisa mulai cocok
  dengan akun yang sama. Daftar lalu menandai kedua aturan di **Kecocokan**, dengan kedua nama aturan
  dan akunnya.

## Tarif biaya orang

Tarif biaya orang ada di halamannya sendiri: **Administrasi → Biaya tenaga kerja**, di grup yang sama. Keuangan dan
Admin mengubahnya. Eksekutif membacanya. **Alokasi biaya** punya tautan ke halaman itu di bawah aturannya.

1. Baris di bawah judul menyebut berapa orang punya jam yang disetujui tanpa tarif. Pilih baris itu untuk melihat
   mereka saja.
2. Pilih **Isi tarif** di baris orang itu. PMO mengisi hari pertama tanpa tarif, sehingga tarif mencakup semua jamnya.
   Orang itu tidak perlu punya akun.
3. Isi **Jumlah** dan pilih **Simpan tarif**. Tarif langsung tersimpan dan jamnya mendapat harga.
4. Pilih sebuah nama untuk melihat tarif hari ini, tarif lain beserta jam yang dihargainya, dan siapa yang mengubahnya.

| Tab | Yang Anda lakukan di sana |
| --- | --- |
| **Tarif orang** | Beri satu orang tarif sendiri. Tarif sendiri didahulukan dari tarif peran atau kelas. |
| **Tarif kelas dan peran** | Tambah, akhiri, atau arsipkan tarif kelas atau peran. Pilih **Simpan perubahan** untuk menyimpan. |
| **Daftar kelas** | Beri nama kelas dan tetapkan kelas untuk orang tanpa akun. Pilih **Simpan perubahan** untuk menyimpan. |
| **Pengaturan** | Nyalakan atau matikan biaya tenaga kerja dalam uang. Pilih **Simpan perubahan** untuk menyimpan. |

- Tarif yang sudah menghargai jam hanya dapat diakhiri. Untuk mengubah jumlahnya, tambah tarif baru dengan tanggal
  mulai yang lebih lambat.
- **"Jam sampai … sudah punya harga."** — tanggal mulainya terlalu awal. Pilih **Pakai …** untuk memakai hari pertama
  yang mungkin.
- Pekerja vendor bertanda **Tidak bertarif**. Biayanya datang bersama tagihan vendor, jadi mereka tidak punya tarif.

### Impor tarif dari daftar

1. Di **Administrasi → Biaya tenaga kerja**, pilih **Impor tarif**. Templat dapat diambil di langkah pertama.
2. Isi satu baris untuk setiap tarif: **Kode** orang itu, **Tarif per** (jam, hari, atau bulan), **Jumlah**, dan
   **Tanggal mulai**. Kolom lain boleh kosong. Kelas yang kosong memakai kelas orang itu pada tanggal mulai.
3. Pilih filenya. PMO menampilkan apa yang terjadi pada setiap baris sebelum ada yang disimpan.
4. Pilih **Simpan … tarif**. Baris yang salah tidak disimpan. Unduh baris itu, perbaiki, lalu impor file tersebut.

- Mengimpor file yang sama lagi tidak mengubah apa pun. Barisnya bertanda **Sudah tersimpan**.
- Dua baris dengan orang dan tanggal mulai yang sama ditolak keduanya. Simpan satu yang benar.

### Hitung tenaga kerja dalam biaya proyek

Ini untuk organisasi yang gajinya tidak dicatat di sistem akuntansi. Keuangan dan Admin
mengubahnya.

1. Buka tab **Pengaturan** dan pilih tanggal di **Hitung jam mulai tanggal**.
2. Pilih **Lihat pengaruh ke proyek**. PMO menampilkan biaya setiap proyek sekarang dan sesudahnya. Belum ada yang
   disimpan.
3. Baca **Periksa: mungkin gaji yang sama**. Daftar ini memuat tenaga kerja yang sudah dibayar lewat pembelian atau
   klaim. Jika orangnya juga mengisi jam, biayanya terhitung dua kali.
4. Pilih **Hitung tenaga kerja di … proyek**.

**Berhenti menghitung** mengeluarkan tenaga kerja dari biaya proyek, setelah pratinjau yang sama. Bila sistem akuntansi
dengan buku besarnya sendiri terhubung, PMO berhenti menghitung dengan sendirinya dan memberi tahu setiap Admin.

## Kesalahan umum dan cara mengatasinya

- **"Hanya Finance dan Admin yang dapat mengubah aturan alokasi biaya."** — peran Anda membaca
  daftarnya.
- **"Persentase harus berjumlah 100."** — sesuaikan persentasenya di antara proyek.
- **"Persentase harus di atas 0, paling banyak 100, dengan maksimal 4 desimal."** — betulkan angkanya.
- **"Setiap proyek hanya boleh muncul sekali."** — masukkan seluruh bagian proyek pada satu barisnya.
- **"Pilih proyek untuk setiap baris."** — ada baris persentase tanpa proyek.
- **"Aturan ini tumpang tindih dengan aturan lain"** — aturan lain dengan kekhususan yang sama
  mencakup biaya yang sama. Persempit salah satunya menurut pusat biaya atau pihak, atau ubah
  tanggalnya.
- **"… cocok dengan akun yang sama … dengan skor yang sama."** — hanya salah satu dari kedua aturan itu
  yang berlaku untuk akun tersebut. Persempit salah satunya menurut pusat biaya atau pihak, atau ubah
  tanggalnya.
- **"Aturan ini telah berubah sejak Anda membukanya"** — seseorang menyimpan versi yang lebih baru. Daftar
  dimuat ulang; buka lagi aturannya untuk mengubah versi terbaru.
- **"Tidak boleh lebih awal dari sehari sebelum tanggal mulai."** — tanggal akhirnya sebelum tanggal
  mulai.
- **"Isi pihak, atau kosongkan jenis pihak."** — jenis pihak tanpa pihak tidak dapat mencocokkan
  apa pun.
- **Pratinjau menampilkan "Tidak ada baris buku besar tanpa proyek yang cocok dengan aturan ini pada
  periodenya."** — tidak ada yang cocok dalam rentang itu. Lebarkan tanggalnya atau periksa akun dan persempitannya.
- **Sebagian biaya “Belum dipetakan”** — petakan akun itu ke kategori anggaran di **Peta akun
  anggaran** (**Administrasi → Biaya dan pemetaan akun**, di grup **Keuangan**), atau
  biayanya tidak akan muncul di aktual proyek.
