# Make, decide and pay a payment list

## What this is for

A payment list collects the bills and expense claims that you want to pay together. Finance puts them
in order and sends the list to one Executive or Admin. That person decides each line: pay it, or not
now. Finance then records the payments on the same page.

The pages work only when payment requests are on (see
[Set up payment requests](../administration/set-up-payment-requests.md)). Every unpaid supplier bill
can go on a list, also a bill that was recorded directly.

## Who can do this

- **Build, send and recall a list**: Finance.
- **Decide a list**: the one Executive or Admin that Finance chose. This person did not send the list
  and did not ask for a payment on it.
- **Record the payments**: Finance or Admin, but not the person who asked for the payment or approved
  its request.
- **Read a list**: Finance, Executive, Admin.

## Where to find it

- **Finance** → **Payment lists**.
- To start from the bills: **Finance** → **Payables**, and select rows.
- The person who decides finds the list in **Approvals** → **Payment lists** → **Open payment list**.

## Steps

### Build a list

1. Open **Payables**. Tick the purchases you want to pay and choose **Add to list**.
2. Choose a draft list, or **New list with this selection**. For a new list, enter the **Planned date**
   and choose **Create list**.
3. Read the answer, for example *Added 3 bills from 2 purchases*, and choose **Open the list**. Each
   unpaid bill of a purchase is its own line.
4. To add more, choose **Add a bill or claim**, tick the lines and choose **Add**.
5. Put the lines in order. The order is the priority. Drag a line, or use **Move up** and **Move
   down** in its **⋯** menu. The same menu has **Change the planned date** and **Remove from the list**.
6. Check **Total proposed**, **Per project** and **Per payment channel**.

You can also start with an empty list: open **Payment lists** and choose **New list**.

### Send the list

1. At **Decided by**, choose the person who decides.
2. Choose **Send 3 bills to ⟨name⟩**. **Save draft** keeps the list for later.

To change a list after you sent it, open the **⋯** menu (**List actions**) and choose **Recall the
list**, then **Recall**. The list becomes a draft again, and decisions that were given are removed.

### Decide the list

1. Open the list. Choose **Pay** or **Not now** on each line.
2. Use the comment button of a line to explain a choice, then choose **Save**.
3. Choose **Mark the rest Pay** to pay all lines that have no decision.
4. Check the totals **Pay** and **Not now**, then choose **Send the decision**. The button waits until
   every line has a decision.

### Record the payments

1. Pay the supplier at your bank. PMO does not move money.
2. Open the list. Its status is **Ready to pay**.
3. On a line, choose **Record payment**. Enter the **Payment date** and the **Bank reference**, and
   check the **Amount**. The amount is already net of the withheld tax.
4. Choose **Save payment**.

### Pay a fast track bill

A bill with the label **Fast track** has no confirmed tax yet. Record its payment on the purchase, not
on the list: today the list does not save the tax of such a bill, and **Save payment** stays inactive.

1. Open **Payables** and open the purchase.
2. Open the **⋯** menu (**More procurement actions**) and choose **Payment**.
3. Choose the **Withheld tax**: **None**, **PPh 23** or **PPh 4(2)**. Check the **Withheld amount**.
4. Check **Amount paid now**, enter the **Date** and the **Bank reference**, and choose **Save
   Payment**.

If the purchase has more bills, pay the fast track bill first. After another bill is paid, the **⋯**
menu can lose **Payment**.

## What the result looks like

- The list moves from **Draft** to **Waiting for a decision**, then **Ready to pay**, then **Done**.
- **Still to pay**, **Already paid** and **Postponed** show the totals. A paid line shows the date and
  the reference.
- A line with **Not now** stays unpaid. You can put it on another list.
- A paid bill leaves [Payables](what-to-pay-and-overdue.md), and the **Payment** step of its request
  reads **Paid**.

## Common errors and what to do

- **"Choose who decides"** — choose a person at **Decided by**.
- **"Nobody can decide this list."** — ask an Admin to give another person the Executive role.
- **"⟨Name⟩ asked for payment of ⟨bill⟩."** — this person cannot decide the list. Choose another
  person, or remove the line.
- **"You approved this request. Another Finance user records it."** — ask another Finance user to
  record this payment. The same holds when you asked for the payment.
- **"The payment cannot be recorded yet"** — a bill of this purchase is held by the three-way match.
  Every payment of this purchase waits. Choose **Review the match** (see
  [Three-way match](../office/three-way-match.md)).
- **"At most ⟨amount⟩ is left on this bill"** — enter a lower amount.
- **"Choose the tax withheld"** — this is a fast track bill. Record its payment on the purchase, as
  above.
- **"Payment lists are off in this organisation"** — ask an Admin to turn on payment requests.

---

## Bahasa Indonesia

# Membuat, memutuskan, dan membayar daftar pembayaran

## Untuk apa ini

Daftar pembayaran mengumpulkan tagihan dan klaim biaya yang ingin Anda bayar bersama. Keuangan
mengurutkannya dan mengirim daftarnya ke satu Eksekutif atau Admin. Orang itu memutuskan setiap baris:
bayar, atau tunda. Keuangan lalu mencatat pembayarannya di halaman yang sama.

Halaman ini hanya berfungsi bila permintaan pembayaran aktif (lihat
[Menyiapkan permintaan pembayaran](../administration/set-up-payment-requests.md)). Setiap tagihan
supplier yang belum dibayar dapat masuk daftar, termasuk tagihan yang dicatat langsung.

## Siapa yang dapat melakukannya

- **Membuat, mengirim, dan menarik kembali daftar**: Keuangan.
- **Memutuskan daftar**: satu Eksekutif atau Admin yang dipilih Keuangan. Orang ini tidak mengirim
  daftarnya dan tidak meminta pembayaran di dalamnya.
- **Mencatat pembayaran**: Keuangan atau Admin, tetapi bukan orang yang meminta pembayaran itu atau
  menyetujui permintaannya.
- **Membaca daftar**: Keuangan, Eksekutif, Admin.

## Di mana menemukannya

- **Keuangan** → **Daftar pembayaran**.
- Untuk mulai dari tagihannya: **Keuangan** → **Utang**, lalu pilih baris.
- Orang yang memutuskan menemukan daftarnya di **Persetujuan** → **Daftar pembayaran** → **Buka daftar
  pembayaran**.

## Langkah-langkah

### Membuat daftar

1. Buka **Utang**. Centang pengadaan yang ingin dibayar dan pilih **Masukkan ke daftar**.
2. Pilih daftar draf, atau **Daftar baru dengan pilihan ini**. Untuk daftar baru, isi **Rencana bayar**
   dan pilih **Buat daftar**.
3. Baca jawabannya, misalnya *Ditambahkan 3 tagihan dari 2 pembelian*, lalu pilih **Buka daftar**.
   Setiap tagihan yang belum dibayar menjadi baris sendiri.
4. Untuk menambah, pilih **Tambah tagihan atau klaim**, centang barisnya, dan pilih **Tambahkan**.
5. Urutkan barisnya. Urutan adalah prioritas. Seret baris, atau gunakan **Naikkan** dan **Turunkan** di
   menu **⋯**-nya. Menu yang sama punya **Ubah rencana bayar** dan **Hapus dari daftar**.
6. Periksa **Total diusulkan**, **Per proyek**, dan **Per kanal pembayaran**.

Anda juga dapat mulai dari daftar kosong: buka **Daftar pembayaran** dan pilih **Daftar baru**.

### Mengirim daftar

1. Di **Diputuskan oleh**, pilih orang yang memutuskan.
2. Pilih **Kirim 3 tagihan ke ⟨nama⟩**. **Simpan draf** menyimpan daftar untuk nanti.

Untuk mengubah daftar yang sudah dikirim, buka menu **⋯** (**Tindakan daftar**) dan pilih **Tarik
kembali daftar**, lalu **Tarik kembali**. Daftar menjadi draf lagi, dan keputusan yang sudah diberikan
dihapus.

### Memutuskan daftar

1. Buka daftarnya. Pilih **Bayar** atau **Tunda** pada setiap baris.
2. Gunakan tombol komentar pada baris untuk menjelaskan pilihan, lalu pilih **Simpan**.
3. Pilih **Tandai sisanya Bayar** untuk membayar semua baris yang belum diputuskan.
4. Periksa total **Bayar** dan **Tunda**, lalu pilih **Kirim keputusan**. Tombolnya menunggu sampai
   setiap baris diputuskan.

### Mencatat pembayaran

1. Bayar supplier di bank Anda. PMO tidak memindahkan uang.
2. Buka daftarnya. Statusnya **Siap dibayar**.
3. Pada sebuah baris, pilih **Catat pembayaran**. Isi **Tanggal bayar** dan **Referensi bank**, lalu
   periksa **Jumlah**. Jumlahnya sudah dikurangi pajak yang dipotong.
4. Pilih **Simpan pembayaran**.

### Membayar tagihan jalur cepat

Tagihan berlabel **Jalur cepat** belum punya pajak yang dipastikan. Catat pembayarannya pada
pengadaannya, bukan pada daftar: saat ini daftar tidak menyimpan pajak tagihan seperti itu, dan
**Simpan pembayaran** tetap tidak aktif.

1. Buka **Utang** dan buka pengadaannya.
2. Buka menu **⋯** (**Tindakan pengadaan lainnya**) dan pilih **Pembayaran**.
3. Pilih **Pajak dipotong**: **Tidak ada**, **PPh 23**, atau **PPh 4(2)**. Periksa **Jumlah PPh**.
4. Periksa **Jumlah dibayar sekarang**, isi **Tanggal** dan **Referensi bank**, lalu pilih **Simpan
   pembayaran**.

Bila pengadaannya punya beberapa tagihan, bayar tagihan jalur cepat lebih dulu. Setelah tagihan lain
dibayar, **Pembayaran** dapat hilang dari menu **⋯**.

## Bagaimana hasilnya

- Daftar berpindah dari **Draf** ke **Menunggu keputusan**, lalu **Siap dibayar**, lalu **Selesai**.
- **Masih harus dibayar**, **Sudah dibayar**, dan **Ditunda** menampilkan totalnya. Baris yang dibayar
  menampilkan tanggal dan referensinya.
- Baris dengan **Tunda** tetap belum dibayar. Anda dapat memasukkannya ke daftar lain.
- Tagihan yang dibayar keluar dari [Utang](what-to-pay-and-overdue.md), dan langkah **Pembayaran** pada
  permintaannya berbunyi **Dibayar**.

## Kesalahan umum dan cara mengatasinya

- **"Pilih siapa yang memutuskan"** — pilih orang di **Diputuskan oleh**.
- **"Tidak ada yang dapat memutuskan daftar ini."** — minta Admin memberi orang lain peran Eksekutif.
- **"⟨Nama⟩ meminta pembayaran ⟨tagihan⟩."** — orang ini tidak dapat memutuskan daftarnya. Pilih orang
  lain, atau hapus barisnya.
- **"Anda menyetujui permintaan ini. Pengguna Keuangan lain mencatatnya."** — minta pengguna Keuangan
  lain mencatat pembayaran ini. Hal yang sama berlaku bila Anda yang meminta pembayarannya.
- **"Pembayaran belum bisa dicatat"** — ada tagihan pengadaan ini yang ditahan pencocokan tiga arah.
  Semua pembayaran pengadaan ini menunggu. Pilih **Tinjau pencocokan** (lihat
  [Pencocokan tiga arah](../office/three-way-match.md)).
- **"Sisa tagihan ini paling banyak ⟨jumlah⟩"** — isi jumlah yang lebih kecil.
- **"Pilih pajak dipotong"** — ini tagihan jalur cepat. Catat pembayarannya pada pengadaannya, seperti di
  atas.
- **"Daftar pembayaran tidak aktif di organisasi ini"** — minta Admin mengaktifkan permintaan
  pembayaran.
