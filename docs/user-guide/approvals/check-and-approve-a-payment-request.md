# Check and approve a payment request

## What this is for

A payment request passes a few short checks before the supplier is paid. Each person checks one thing:
the project, the documents, the tax or the payment itself. The last approval creates the supplier
invoice on the purchase, so nobody types it again.

## Who can do this

- **Project approval**: the approver of the project's purchases. When you approve a request without a
  purchase, you also approve the purchase that PMO made for it.
- **Document check**, **Tax check** and **Finance approval**: the people an Admin named for the step.
  With nobody named, every Finance user holds it.
- **Fast track check**: a person who holds the Finance approval, or an Executive.
- Nobody checks their own request. One person cannot give every decision on a request: it needs the
  decisions of two people.
- A person who approved a request cannot record its payment.

## Where to find it

- **Approvals** → **Payment requests** → the request → **Open payment request**.
- Or **My work** → **Payment requests** → **Waiting for you**. Fast track requests stand first, then
  urgent requests.

## Steps

### Approve it for the project

1. Open the request. Read the supplier, the purchase, the amount and the documents. Choose **View** to
   read a file.
2. Choose **Approve**.

The **Document check** and the **Tax check** then open at the same time. Your organisation can skip the
project approval when the order is approved and what was received covers the amount.

### Check the documents

1. Open each document with **View** and compare it with the invoice facts on the page.
2. If your organisation uses the three-way match, fill in **Invoice lines** from the supplier's
   invoice. PMO compares them with the order and the receipts.
3. Choose **Documents complete**.

### Check the tax

1. Go to **Withheld tax**. **Supplier tax number** says whether the number is **On record**.
2. Choose **None**, **PPh 23** or **PPh 4(2)**. With a type chosen, check the **Withheld amount**. PMO
   fills it in when the supplier has a rate.
3. Read **Paid to supplier**. It is the invoice total less the withheld tax.
4. Write a **Comment** when the supplier has no tax number. In other cases the comment is optional. The
   requester can read it.
5. Choose **Tax checked**.

### Give the Finance approval

1. Read **What will be paid**: the amount before tax, the VAT, the withheld tax and **Paid to
   supplier**. With an order, you also see **Already received**, **Billed before** and **Left on the
   order after this**.
2. If **Purchase and supplier** shows a purchase without an order and a real order exists, choose
   **Link to an order**, choose the **Order** and then **Link**. Only approved orders of the same
   supplier and project are listed.
3. Choose **Approve and create invoice**.

### When the supplier is new

The last approval waits while **Purchase and supplier** reads **Not registered**.

1. Add the supplier under **Companies** (see
   [Add or correct a supplier](../purchasing/add-or-correct-a-supplier.md)).
2. Return the request and ask the requester to choose the registered supplier.
3. The requester chooses it and sends the request again. The project approval then repeats, and the
   request comes back to you.

Recording the supplier on the purchase only does not change the request.

### Use the fast track

1. Open the request. The notice **One check replaces all other steps** shows the requester's reason.
2. Read the documents, the **Estimated payment** and the estimated tax. Finance confirms the tax before
   the payment.
3. Choose **Approve**. The request goes straight to **Waiting for payment**.

### Return a request

1. Choose **Return**.
2. Write the **Comment for the requester** and say what to correct. It is required.
3. Choose **Return**. The requester gets the request back. Steps that stay valid do not repeat after
   they send it again.

## What the result looks like

- The step shows your name and the date, and **History** shows your decision.
- After the document check and the tax check, the request reads **Checked by Finance**.
- After the Finance approval it reads **Waiting for payment**. The supplier invoice is on the purchase
  and in [Payables](../finance/what-to-pay-and-overdue.md).
- The payment is recorded from a [payment list](../finance/make-and-decide-a-payment-list.md) or on the
  purchase.

## Common errors and what to do

- **"Choose the withheld tax"** — choose **None** or a tax type before you finish the tax check.
- **"Write a comment: this supplier has no tax number"** — fill in the **Comment**.
- **"Register the supplier first"** — see *When the supplier is new* above.
- **You see no decision buttons** — the step belongs to another person. The line under the title names
  them.
- **"Two different people must approve a request."** — you gave the other decisions. Ask another holder
  to give this one.
- **"This request waits for another approver"** — no other person holds the step. An Admin names one in
  **Steps and people** (see
  [Set up payment requests](../administration/set-up-payment-requests.md)).
- **"Similar invoice without a number"** — another record has the same supplier, date and amount. Open
  it, then go on or return the request.
- **"The invoice will be held by the match"** — you can finish the check, but the payment waits until
  the lines match or an exception is approved (see [Three-way match](../office/three-way-match.md)).

---

## Bahasa Indonesia

# Memeriksa dan menyetujui permintaan pembayaran

## Untuk apa ini

Permintaan pembayaran melewati beberapa pemeriksaan singkat sebelum supplier dibayar. Setiap orang
memeriksa satu hal: proyek, dokumen, pajak, atau pembayarannya. Persetujuan terakhir membuat invoice
supplier pada pengadaannya, jadi tidak ada yang mengetiknya lagi.

## Siapa yang dapat melakukannya

- **Persetujuan proyek**: penyetuju pengadaan proyek itu. Bila Anda menyetujui permintaan tanpa
  pengadaan, Anda juga menyetujui pengadaan yang dibuat PMO untuknya.
- **Pemeriksaan dokumen**, **Pemeriksaan pajak**, dan **Persetujuan Keuangan**: orang yang ditunjuk
  Admin untuk langkah itu. Bila tidak ada yang ditunjuk, semua pengguna Keuangan memegangnya.
- **Pemeriksaan jalur cepat**: pemegang persetujuan Keuangan, atau seorang Eksekutif.
- Tidak ada yang memeriksa permintaannya sendiri. Satu orang tidak dapat memberi semua keputusan pada
  satu permintaan: perlu keputusan dua orang.
- Orang yang menyetujui permintaan tidak dapat mencatat pembayarannya.

## Di mana menemukannya

- **Persetujuan** → **Permintaan pembayaran** → permintaannya → **Buka permintaan pembayaran**.
- Atau **Pekerjaan saya** → **Permintaan pembayaran** → **Menunggu Anda**. Permintaan jalur cepat ada
  paling atas, lalu permintaan mendesak.

## Langkah-langkah

### Menyetujui untuk proyek

1. Buka permintaannya. Baca supplier, pengadaan, jumlah, dan dokumennya. Pilih **Lihat** untuk membaca
   berkas.
2. Pilih **Setujui**.

**Pemeriksaan dokumen** dan **Pemeriksaan pajak** lalu terbuka bersamaan. Organisasi Anda dapat
melewati persetujuan proyek bila pesanannya sudah disetujui dan nilai yang diterima mencakup jumlahnya.

### Memeriksa dokumen

1. Buka setiap dokumen dengan **Lihat** dan bandingkan dengan data invoice di halaman.
2. Bila organisasi Anda memakai pencocokan tiga arah, isi **Baris invoice** dari invoice supplier. PMO
   membandingkannya dengan pesanan dan penerimaan.
3. Pilih **Dokumen lengkap**.

### Memeriksa pajak

1. Buka **Pajak dipotong**. **NPWP supplier** menyebut apakah nomornya **Sudah ada**.
2. Pilih **Tidak ada**, **PPh 23**, atau **PPh 4(2)**. Setelah jenisnya dipilih, periksa **Jumlah
   PPh**. PMO mengisinya bila supplier punya tarif.
3. Baca **Dibayar ke supplier**. Nilainya total invoice dikurangi pajak yang dipotong.
4. Tulis **Komentar** bila supplier tidak punya NPWP. Selain itu komentar bersifat opsional. Pemohon
   dapat membacanya.
5. Pilih **Pajak sudah diperiksa**.

### Memberi persetujuan Keuangan

1. Baca **Yang akan dibayar**: jumlah sebelum pajak, PPN, pajak yang dipotong, dan **Dibayar ke
   supplier**. Bila ada pesanan, Anda juga melihat **Sudah diterima**, **Sudah ditagih sebelumnya**,
   dan **Sisa pesanan setelah ini**.
2. Bila **Pengadaan dan supplier** menampilkan pengadaan tanpa pesanan padahal pesanannya ada, pilih
   **Hubungkan ke pesanan**, pilih **Pesanan**, lalu **Hubungkan**. Hanya pesanan yang disetujui dari
   supplier dan proyek yang sama yang tampil.
3. Pilih **Setujui dan buat invoice**.

### Bila suppliernya baru

Persetujuan terakhir menunggu selama **Pengadaan dan supplier** berbunyi **Belum terdaftar**.

1. Tambahkan supplier di **Perusahaan** (lihat
   [Tambah atau perbaiki supplier](../purchasing/add-or-correct-a-supplier.md)).
2. Kembalikan permintaannya dan minta pemohon memilih supplier yang sudah terdaftar.
3. Pemohon memilihnya dan mengirim ulang. Persetujuan proyek lalu diulang, dan permintaan kembali
   kepada Anda.

Mencatat supplier pada pengadaannya saja tidak mengubah permintaan.

### Memakai jalur cepat

1. Buka permintaannya. Pemberitahuan **Satu pemeriksaan menggantikan semua langkah lain** menampilkan
   alasan pemohon.
2. Baca dokumen, **Perkiraan dibayar**, dan perkiraan pajaknya. Keuangan memastikan pajaknya sebelum
   membayar.
3. Pilih **Setujui**. Permintaan langsung menjadi **Menunggu pembayaran**.

### Mengembalikan permintaan

1. Pilih **Kembalikan**.
2. Tulis **Komentar untuk pemohon** dan sebutkan apa yang harus diperbaiki. Komentar ini wajib.
3. Pilih **Kembalikan**. Permintaan kembali ke pemohon. Langkah yang tetap berlaku tidak diulang setelah
   dikirim lagi.

## Bagaimana hasilnya

- Langkahnya menampilkan nama Anda dan tanggalnya, dan **Riwayat** menampilkan keputusan Anda.
- Setelah pemeriksaan dokumen dan pajak, permintaan berstatus **Diperiksa Keuangan**.
- Setelah persetujuan Keuangan, statusnya **Menunggu pembayaran**. Invoice supplier ada pada
  pengadaannya dan di [Utang](../finance/what-to-pay-and-overdue.md).
- Pembayarannya dicatat dari [daftar pembayaran](../finance/make-and-decide-a-payment-list.md) atau pada
  pengadaannya.

## Kesalahan umum dan cara mengatasinya

- **"Pilih pajak dipotong"** — pilih **Tidak ada** atau satu jenis pajak sebelum menyelesaikan
  pemeriksaan pajak.
- **"Tulis komentar: supplier ini tidak punya NPWP"** — isi **Komentar**.
- **"Daftarkan supplier dulu"** — lihat *Bila suppliernya baru* di atas.
- **Anda tidak melihat tombol keputusan** — langkah itu milik orang lain. Baris di bawah judul menyebut
  namanya.
- **"Permintaan harus disetujui oleh dua orang yang berbeda."** — Anda sudah memberi keputusan lainnya.
  Minta pemegang lain memberi yang ini.
- **"Permintaan ini menunggu penyetuju lain"** — tidak ada orang lain yang memegang langkah itu. Admin
  menunjuk orang di **Langkah dan orang** (lihat
  [Menyiapkan permintaan pembayaran](../administration/set-up-payment-requests.md)).
- **"Invoice serupa tanpa nomor"** — catatan lain punya supplier, tanggal, dan jumlah yang sama. Buka
  catatan itu, lalu lanjutkan atau kembalikan permintaannya.
- **"Invoice akan ditahan oleh pencocokan"** — Anda dapat menyelesaikan pemeriksaan, tetapi
  pembayarannya menunggu sampai barisnya cocok atau pengecualiannya disetujui (lihat
  [Pencocokan tiga arah](../office/three-way-match.md)).
