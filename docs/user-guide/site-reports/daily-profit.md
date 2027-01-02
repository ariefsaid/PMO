# See daily profit

Daily profit shows what each day of a project earned: the validated revenue of the day minus the cost of
that day. It helps you find a loss day and the cost group behind it. It is a management figure. It posts
nothing to accounting, and it does not change the margin of a work order.

**Who can do this:** Admin, Finance, Executive, the Project Control Manager and the Operational Manager
see every project. A Project Manager sees the projects they manage. Only Admin, Finance and Executive see
named people with their cost. The HR Officer sees no amount.

## Steps

1. Open **Daily profit** in the **Delivery** group. The projects stand side by side for the current
   month. Projects with a negative trend come first. You can also open a project and choose
   **Daily profit** in its menu.
2. Choose a project to see its days. Use the arrows to move one month. Choose the date to pick any range.
3. Read the line under the title. It counts the days that are not complete, the days without a report and
   the days with an incomplete cost. Choose a count to see those days only.
4. Read the figures, the period summary and the chart. A bar below the line is a loss.
5. Choose a day to open it. You see its revenue, cost, profit and margin, then each cost group with its
   share and the records behind it. **Largest** marks the largest group. **Open report** opens the site
   report of the day.
6. Choose **Show list** beside "not counted" to see the people and machines that no day charges. Each row
   has a button that opens the place to correct it, when you may save that correction. Choose **Download
   list** to get the rows on screen as a file. It has no amount.
7. Choose **Export** (for one project it names the number of days). The file has one row for each day and one column for
   each cost group. With all projects on screen, the file holds every day of every project. The export is
   not on a phone.

## What the result looks like

| You see | Meaning |
|---|---|
| **Complete** | The site report is approved and nothing of that day waits. |
| **Not complete** | A report, attendance or machine use waits for approval. The day shows its expected profit. |
| **No report** | No approved site report. The day has no profit, and its cost counts in the period. |
| **Cost incomplete** | A record has no price, or is in another currency, or a line of work has no rate. |
| **Loss day** | The day is complete and its profit is below zero. |
| **Estimate** | The bill has not arrived. The estimate is corrected when the bill comes. |
| **Unused capacity** | The part of the fixed cost from people and machines without a field record that day. |
| **Not shown** | Your role does not see this amount, or a part of the total failed to read. |

- The best day, the worst day, the average, the loss days and the trend count only complete working days
  with a complete cost. A day marked **Cost incomplete** is not in them.
- The trend needs 7 of those days. With fewer days it says **Not enough days**.
- **Counted with its purchase** stands in the place of an amount on an expense line. The cost of that line is in its purchase.
- A cost in another currency stands beside the profit with its rate. PMO never adds it to the profit.
- Unsettled advances stand beside the profit. The advance itself is not a cost.
- **Not in daily profit** is project cost that only your accounting system holds.

## Enter the data so that each cost counts once

| Situation | What to do | What happens if you do not |
|---|---|---|
| A purchase is paid with an expense claim, for example from an advance | Choose the purchase in **Purchase** on the line of the claim | The cost counts twice, as a purchase and as an expense |
| Goods arrive in stock | Link the stock receipt to its purchase | The purchase counts, and the issue from stock counts again |
| One purchase is partly for stock and partly used directly | Split it into two purchases | The part used directly does not count |
| A purchase has several bills | Record every bill | The cost is too low until the next bill is recorded |
| Receipts come from your accounting system | No action is possible | The whole order counts on the day of the last complete receipt |
| A crew is recorded by head count | Set the day or hour rate first, when your organisation has one | The day shows no cost for those people |
| A bill has no receipt and no payment | Record the receipt or the payment | The bill counts on no day until it is paid |
| A rental bill covers several machines | Enter the machine and its days on the bill | The rental days stay **Cost incomplete** |

## Set up the costs of a day

| What you set | Where | Who may save it | What it does |
|---|---|---|---|
| **Home project** of a person | The record of the person, **Move** | Admin, Finance, HR Officer | A working day without a field record is charged to this project. |
| **Home project** of a machine | The record of the machine, **Move** | Admin, Project Manager, Equipment Manager | The same rule for a machine. |
| **Monthly cost** of an owned machine | The record of the machine, **New cost** or **End cost** | Admin, Finance, Project Manager, Equipment Manager, Equipment Officer | The amount is spread over the working days of the month. |
| **Fuel price** | Administration | Admin, Finance | Litres times the price give the fuel cost, when you choose that method. |
| **Cost groups of daily profit** and **Working-day calendar** | Administration | Admin | The names and columns of the cost groups, and the days that carry a monthly cost. |

- A move starts after the latest home project of the person or machine. The form offers the first date that it accepts.
- Choose **No home project** in the move form when a person or a machine leaves for a time.
- A saved fuel price is never replaced. Archive the earlier price first, then add the new one.
- The people import and the machine import also accept a home project. A row is saved completely or not at all.

## Common errors and what to do

- **"Your role does not read daily profit."** — ask an Admin if you need it.
- **"Daily profit could not be read"** — choose **Try again**. Your filter and period stay.
- **A cost group says "failed to read"** — choose **Try again** on that day. The profit of the day and the
  totals of the period read **Not shown** until every day is read.
- **"File not created"** — PMO could not read every day, so it wrote no file. Choose **Export again**.
- **The export is off** — you are offline. The last figures stay on screen.

---

## Bahasa Indonesia

# Melihat laba harian

Laba harian menunjukkan hasil setiap hari pada suatu proyek: pendapatan tervalidasi hari itu dikurangi
biaya hari itu. Halaman ini membantu Anda menemukan hari rugi dan kelompok biaya penyebabnya. Ini angka
manajemen. Tidak ada yang dibukukan ke akuntansi, dan margin perintah kerja tidak berubah.

**Siapa yang bisa melakukannya:** Admin, Keuangan, Eksekutif, Manajer Pengendalian Proyek, dan Manajer
Operasional melihat semua proyek. Manajer Proyek melihat proyek yang mereka kelola. Hanya Admin, Keuangan,
dan Eksekutif yang melihat nama orang dengan biayanya. Petugas HR tidak melihat nilai uang.

## Langkah-langkah

1. Buka **Laba harian** di grup **Pelaksanaan**. Semua proyek tampil berdampingan untuk bulan ini. Proyek
   dengan tren negatif tampil lebih dulu. Anda juga dapat membuka proyek lalu memilih **Laba harian** di
   menunya.
2. Pilih proyek untuk melihat hari-harinya. Pakai panah untuk pindah satu bulan. Pilih tanggal untuk
   memilih rentang apa pun.
3. Baca baris di bawah judul. Baris itu menghitung hari yang belum lengkap, hari tanpa laporan, dan hari
   dengan biaya belum lengkap. Pilih satu hitungan untuk melihat hari itu saja.
4. Baca angka, ringkasan periode, dan grafik. Batang di bawah garis adalah rugi.
5. Pilih satu hari untuk membukanya. Anda melihat pendapatan, biaya, laba, dan margin, lalu setiap kelompok
   biaya dengan porsinya dan catatan di baliknya. **Terbesar** menandai kelompok terbesar. **Buka laporan**
   membuka laporan lapangan hari itu.
6. Pilih **Lihat daftar** di samping "belum terhitung" untuk melihat orang dan mesin yang tidak dibebankan
   ke hari mana pun. Setiap baris punya tombol ke tempat perbaikannya, jika Anda boleh menyimpan perbaikan
   itu. Pilih **Unduh daftar** untuk mendapat baris yang tampil sebagai berkas. Berkas tidak berisi nilai uang.
7. Pilih **Ekspor** (untuk satu proyek, tombol menyebut jumlah harinya). Berkas berisi satu baris per hari dan satu kolom per
   kelompok biaya. Jika semua proyek tampil, berkas berisi setiap hari dari setiap proyek. Ekspor tidak
   ada di ponsel.

## Hasilnya

| Yang tampil | Artinya |
|---|---|
| **Lengkap** | Laporan lapangan sudah disetujui dan tidak ada yang menunggu pada hari itu. |
| **Belum lengkap** | Laporan, kehadiran, atau pemakaian mesin menunggu persetujuan. Hari itu menampilkan perkiraan laba. |
| **Tanpa laporan** | Tidak ada laporan lapangan yang disetujui. Hari itu tanpa laba, dan biayanya masuk total periode. |
| **Biaya belum lengkap** | Ada catatan tanpa harga atau dalam mata uang lain, atau baris pekerjaan tanpa tarif. |
| **Hari rugi** | Hari itu lengkap dan labanya di bawah nol. |
| **Estimasi** | Tagihan belum datang. Estimasi dikoreksi saat tagihan datang. |
| **Kapasitas tak terpakai** | Bagian biaya tetap dari orang dan mesin tanpa catatan lapangan pada hari itu. |
| **Tidak tampil** | Peran Anda tidak melihat nilai ini, atau sebagian total gagal dibaca. |

- Hari terbaik, hari terburuk, rata-rata, hari rugi, dan tren hanya menghitung hari kerja yang lengkap
  dengan biaya yang lengkap. Hari bertanda **Biaya belum lengkap** tidak termasuk.
- Tren memerlukan 7 hari seperti itu. Jika kurang, tampil **Belum cukup hari**.
- **Dihitung bersama pembeliannya** tampil di tempat nilai pada baris pengeluaran. Biaya baris itu ada di pembeliannya.
- Biaya dalam mata uang lain tampil di samping laba dengan kursnya. PMO tidak pernah menambahkannya ke laba.
- Uang muka yang belum diselesaikan tampil di samping laba. Uang muka itu sendiri bukan biaya.
- **Tidak termasuk laba harian** adalah biaya proyek yang hanya ada di sistem akuntansi Anda.

## Isi data agar setiap biaya dihitung sekali

| Keadaan | Yang harus dilakukan | Akibat jika tidak |
|---|---|---|
| Pembelian dibayar dengan klaim pengeluaran, misalnya dari uang muka | Pilih pembelian itu di **Pembelian** pada rincian klaim | Biaya dihitung dua kali, sebagai pembelian dan sebagai pengeluaran |
| Barang masuk ke stok | Kaitkan penerimaan stok dengan pembeliannya | Pembelian dihitung, lalu pengeluaran dari stok dihitung lagi |
| Satu pembelian sebagian untuk stok dan sebagian langsung dipakai | Pisahkan menjadi dua pembelian | Bagian yang langsung dipakai tidak dihitung |
| Satu pembelian punya beberapa tagihan | Catat setiap tagihan | Biaya terlalu rendah sampai tagihan berikutnya dicatat |
| Penerimaan berasal dari sistem akuntansi Anda | Tidak ada yang dapat dilakukan | Seluruh pesanan dihitung pada hari penerimaan lengkap terakhir |
| Regu dicatat dengan jumlah orang | Atur dulu tarif harian atau per jam, jika organisasi Anda memakainya | Hari itu tidak menampilkan biaya orang tersebut |
| Tagihan tanpa penerimaan dan tanpa pembayaran | Catat penerimaan atau pembayarannya | Tagihan tidak masuk hari mana pun sampai dibayar |
| Tagihan sewa mencakup beberapa mesin | Isi mesin dan harinya pada tagihan | Hari sewa tetap **Biaya belum lengkap** |

## Mengatur biaya per hari

| Yang diatur | Di mana | Siapa yang boleh menyimpan | Kegunaannya |
|---|---|---|---|
| **Proyek penempatan** orang | Data orang, **Pindahkan** | Admin, Keuangan, Petugas HR | Hari kerja tanpa catatan lapangan dibebankan ke proyek ini. |
| **Proyek penempatan** mesin | Data mesin, **Pindahkan** | Admin, Manajer Proyek, Manajer Peralatan | Aturan yang sama untuk mesin. |
| **Biaya bulanan** mesin milik sendiri | Data mesin, **Biaya baru** atau **Akhiri biaya** | Admin, Keuangan, Manajer Proyek, Manajer Peralatan, Petugas Peralatan | Nilainya dibagi ke hari kerja dalam bulan itu. |
| **Harga BBM** | Administrasi | Admin, Keuangan | Liter dikali harga menjadi biaya BBM, jika cara itu dipilih. |
| **Kelompok biaya laba harian** dan **Kalender hari kerja** | Administrasi | Admin | Nama dan kolom kelompok biaya, dan hari yang memikul biaya bulanan. |

- Perpindahan dimulai setelah proyek penempatan terakhir orang atau mesin itu. Formulir menawarkan tanggal pertama yang diterima.
- Pilih **Tanpa proyek penempatan** di formulir perpindahan jika orang atau mesin keluar untuk sementara.
- Harga BBM yang tersimpan tidak pernah diganti. Arsipkan dahulu harga sebelumnya, lalu tambahkan yang baru.
- Impor orang dan impor mesin juga menerima proyek penempatan. Satu baris tersimpan seluruhnya atau tidak sama sekali.

## Kesalahan umum dan solusinya

- **"Peran Anda tidak membaca laba harian."** — minta Admin jika Anda memerlukannya.
- **"Laba harian tidak terbaca"** — pilih **Coba lagi**. Filter dan periode Anda tetap tersimpan.
- **Kelompok biaya bertuliskan "gagal dibaca"** — pilih **Coba lagi** pada hari itu. Laba hari itu dan total
  periode bertuliskan **Tidak tampil** sampai semua hari terbaca.
- **"Berkas tidak dibuat"** — PMO tidak dapat membaca semua hari, jadi tidak ada berkas yang dibuat. Pilih
  **Ekspor lagi**.
- **Ekspor tidak aktif** — Anda sedang luring. Angka terakhir tetap tampil.
