# Cancel an invoice and bill it again

## What this is for

Sometimes an invoice is wrong: the quantities are not what was agreed, the customer or project is
wrong, or the work was never done. Cancel the invoice so it stops counting as billed, then bill the
work again correctly.

## Who can do this

- **Cancel an invoice**: Admin, Finance.
- **Read invoices, including cancelled ones**: Admin, Executive, Finance.
- An invoice written in PMO that has already been **Paid** cannot be cancelled.

## Where to find it

- **Finance** → **Receivables** → the **Invoices** list.
- The **Cancel** action is in the row menu (⋯ at the end of the row).

## Steps

### Cancel the invoice

1. Open **Receivables** and find the invoice.
2. Open the row menu and choose **Cancel**.
3. Read the confirm window. It says the invoice stops counting as billed, and that an invoice with
   receipts can be cancelled only after its receipts are cancelled.
4. Choose **Cancel invoice**. The message **Invoice cancelled** appears.

If a receipt has been recorded against the invoice, cancel the receipt first: open
**Payments received**, open the payment's row menu and choose **Cancel**. Then cancel the invoice.

### Bill the work again

1. Check what was wrong, so the new invoice is right:
   - Wrong quantities or a wrong line: the amounts come from a claim, so the new claim carries the
     corrected quantities (see [Raise an invoice from a claim](raise-an-invoice-from-a-claim.md)).
   - Wrong customer or project: write the invoice by hand with the right ones
     (see [Create an invoice by hand](create-an-invoice.md)).
2. For a claim, open the project's **Contract** tab, choose **New claim** and enter the corrected
   quantities.
3. Attach the evidence with **Attach evidence** and choose **Raise invoice**.
4. A different Admin or Finance user approves the new invoice, as always.

## What the result looks like

- The cancelled invoice keeps its row in the list with the status **Cancelled**, and it is left out
  of **Client balance**, **Overdue** and the balances by age.
- Its page shows the status **Cancelled**.
- The new invoice starts again as a **Draft** with the line **Needs a second approver** under it.

## Common errors and what to do

- **Cancel is not offered** — the invoice is already **Cancelled**, it is a **Paid** invoice written
  in PMO, or your role cannot cancel invoices.
- **"Cancel this invoice's receipts first"** — cancel the payment first, then the invoice.
- **"Claims already deduct this down payment"** — a progress claim gave part of the down payment back
  to the customer. Withdraw those claims, or cancel their invoices, then cancel the down payment.
- **You cancelled the wrong invoice** — a cancelled invoice has no way forward. Create a new invoice
  for the work, so the record shows the cancelled one and its replacement.

---

## Bahasa Indonesia

# Membatalkan invoice dan menagih ulang

## Untuk apa ini

Kadang sebuah invoice salah: kuantitasnya tidak sesuai kesepakatan, pelanggan atau proyeknya salah,
atau pekerjaannya tidak pernah dilakukan. Batalkan invoice itu agar tidak lagi dihitung sebagai
tagihan, lalu tagih pekerjaannya sekali lagi dengan benar.

## Siapa yang dapat melakukannya

- **Membatalkan invoice**: Admin, Keuangan.
- **Membaca invoice, termasuk yang dibatalkan**: Admin, Eksekutif, Keuangan.
- Invoice yang ditulis di PMO dan sudah **Lunas** tidak dapat dibatalkan.

## Di mana menemukannya

- **Keuangan** → **Piutang** → daftar **Invoice**.
- Tindakan **Batal** ada di menu baris (⋯ di ujung baris).

## Langkah-langkah

### Membatalkan invoice

1. Buka **Piutang** dan cari invoicenya.
2. Buka menu baris dan pilih **Batal**.
3. Baca jendela konfirmasi. Jendela itu menyebut bahwa invoice tidak lagi dihitung sebagai tagihan,
   dan bahwa invoice yang memiliki penerimaan hanya dapat dibatalkan setelah penerimaannya
   dibatalkan.
4. Pilih **Batalkan invoice**. Pesan **Invoice dibatalkan** muncul.

Bila sebuah penerimaan sudah dicatat pada invoice itu, batalkan penerimaannya lebih dulu: buka
**Pembayaran**, buka menu baris pembayarannya, dan pilih **Batal**. Lalu batalkan
invoicenya.

### Menagih pekerjaan lagi

1. Periksa apa yang salah, supaya invoice baru benar:
   - Kuantitas atau baris yang salah: jumlahnya berasal dari tagihan (klaim), jadi tagihan baru
     membawa kuantitas yang benar (lihat
     [Menerbitkan invoice dari tagihan](raise-an-invoice-from-a-claim.md)).
   - Pelanggan atau proyek yang salah: tulis invoice secara manual dengan yang benar
     (lihat [Membuat invoice secara manual](create-an-invoice.md)).
2. Untuk sebuah tagihan, buka tab **Kontrak** proyek, pilih **Tagihan baru**, dan masukkan kuantitas
   yang benar.
3. Lampirkan bukti dengan **Lampirkan bukti** dan pilih **Terbitkan invoice**.
4. Admin atau pengguna Keuangan lain menyetujui invoice baru itu, seperti biasa.

## Bagaimana hasilnya

- Invoice yang dibatalkan tetap punya barisnya di daftar dengan status **Dibatalkan**, dan tidak
  masuk ke **Saldo klien**, **Terlambat**, dan saldo menurut umur.
- Halamannya menampilkan status **Dibatalkan**.
- Invoice baru mulai lagi sebagai **Draf** dengan baris **Perlu penyetuju kedua** di bawahnya.

## Kesalahan umum dan cara mengatasinya

- **Batal tidak ditawarkan** — invoice sudah **Dibatalkan**, atau invoice yang ditulis di PMO itu
  sudah **Lunas**, atau peran Anda tidak dapat membatalkan invoice.
- **"Batalkan penerimaan invoice ini terlebih dahulu"** — batalkan pembayarannya lebih dulu, lalu
  invoicenya.
- **"Ada klaim yang sudah memotong uang muka ini"** — sebuah klaim progres sudah mengembalikan sebagian
  uang muka kepada pelanggan. Tarik klaim itu, atau batalkan invoice-nya, lalu batalkan uang mukanya.
- **Anda membatalkan invoice yang salah** — invoice yang dibatalkan tidak punya jalan maju. Buat
  invoice baru untuk pekerjaannya, sehingga catatan menunjukkan invoice yang dibatalkan dan
  penggantinya.
