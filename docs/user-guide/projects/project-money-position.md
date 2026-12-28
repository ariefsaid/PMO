# The project's money position

## What this is for

When a customer asks "what have we been invoiced, what have we paid, and what is still open?",
or when leadership wants one project's money position, the answer is on the project page. The
**Money position** panel reads like the project's life: what is in work orders, what is
delivered, invoiced and paid. The contract value is the **Contract** figure in the header. What
is spent is in the **Budget** panel.

## Who can do this

- **View** the money position: Admin, Executive, Finance, and a Project Manager on the projects
  they manage. Engineers see the delivery tabs; money figures their role cannot read are named,
  never shown as zero.
- Sales invoices and receipts themselves live under **Finance → Receivables** (Admin,
  Executive, Finance).

## Where to find it

Open the project. The **Money position** panel is on the **Overview** tab, beside **Needs
attention**; the **Contract** tab carries the contract line and claim figures behind it.

## Steps

1. Open the project and read the **Money position** panel from left to right:
   - **In work orders** — how much of the contract the client's orders draw down.
   - **Delivered** — the value of accepted quantities.
   - **Invoiced** — every non-draft, non-cancelled invoice in the project currency, including
     tax.
   - **Paid** — what the client has settled against those invoices. Paid plus the outstanding
     balance equals invoiced. When customer receipts are matched to the invoices, a line
     **Received …** appears under it.
   - **Gross margin** — shown as one more figure once it can be computed.

   Each figure also shows its share of the contract ("… % of contract"). The header's
   **Contract** figure is the approved contract value.
2. To answer "what is still open", read **Invoiced** minus **Paid**, or choose **Details** at
   the foot of the panel: **Project finances** shows **Invoiced**, **Settled** and
   **Outstanding** per currency.
3. Hover a figure to see its source — every figure says how it is computed.
4. **Project finances**, under **Details**, also shows **Contract remaining after cost**. The
   **Budget** panel shows what is spent against the budget.

## What the result looks like

- Figures you can read aloud to the customer: what is in work orders, delivered, invoiced to
  date and paid to date.
- A figure the system cannot compute yet shows its reason — for example "Invoiced and paid are
  left out because the invoices are not all in the project currency" — instead of a wrong zero.
- **Gross margin** appears once invoices and spending can be compared; until then its reason
  is shown in the note under the figures.

## Common errors and what to do

- **Invoiced shows but Paid is missing** — some invoice balances are not known yet; the line
  "figure hidden" under the figures gives the reason (**Why**): "Paid is left out until every
  invoice balance is known." Finance checks the invoices under **Receivables**.
- **Received is missing although Paid shows** — receipts are not matched to invoices yet; use
  the **Match payments** link (shown to roles that can open Finance) to match them.
- **The reason says "Cash received (receipt reading not verified)"** — the cash figure is held
  back until the receipt reading is confirmed; do not quote it.
- **The figures disagree with the customer's statement** — invoices in draft or cancelled do
  not count as invoiced; compare invoice by invoice under **Finance → Receivables**.
- **You see the delivery tabs but no Money position** — money access is limited on your role
  (a Project Manager sees money only for the projects they manage); ask Finance or an Admin.

---

## Bahasa Indonesia

# Posisi keuangan proyek

## Untuk apa ini

Bila pelanggan bertanya "berapa yang sudah kami ditagih, berapa yang sudah kami bayar, dan apa
yang masih terbuka?", atau bila pimpinan ingin posisi keuangan satu proyek, jawabannya ada di
halaman proyek. Panel **Keuangan** dibaca seperti hidupnya proyek: yang ada di perintah kerja,
yang terkirim, ditagih, dan dibayar. Nilai kontrak adalah angka **Kontrak** di kepala halaman.
Yang terpakai ada di panel **Anggaran**.

## Siapa yang dapat melakukannya

- **Melihat** posisi keuangan: Admin, Eksekutif, Keuangan, dan Manajer Proyek pada proyek yang
  dikelolanya. Engineer melihat tab pelaksanaan; angka keuangan yang tidak bisa dibaca perannya
  disebut keterangannya, tidak pernah ditampilkan sebagai nol.
- Invoice penjualan dan penerimaannya sendiri ada di **Keuangan → Piutang** (Admin, Eksekutif,
  Keuangan).

## Di mana menemukannya

Buka proyek. Panel **Keuangan** ada di tab **Ringkasan**, di samping **Perlu perhatian**; tab
**Kontrak** menyimpan angka baris kontrak dan klaim di belakangnya.

## Langkah-langkah

1. Buka proyek dan baca panel **Keuangan** dari kiri ke kanan:
   - **Dalam Perintah kerja** — seberapa besar pesanan klien menyerap kontraknya.
   - **Terkirim** — nilai kuantitas yang diterima.
   - **Ditagih** — semua invoice dalam mata uang proyek yang bukan draf atau batal, termasuk
     pajak.
   - **Dibayar** — yang sudah dilunasi klien terhadap invoice-invoice itu. Dibayar ditambah
     saldo terutang sama dengan Ditagih.
     Bila penerimaan pelanggan sudah dicocokkan ke invoice, baris **Diterima …** muncul di
     bawahnya.
   - **Margin kotor** — tampil sebagai satu angka lagi begitu bisa dihitung.

   Setiap angka juga menunjukkan porsinya terhadap kontrak ("… % dari kontrak"). Angka
   **Kontrak** di kepala halaman adalah nilai kontrak yang disetujui.
2. Untuk menjawab "apa yang masih terbuka", baca **Ditagih** dikurangi **Dibayar**, atau pilih
   **Detail** di dasar panel: **Keuangan proyek** menampilkan **Ditagihkan**, **Diselesaikan**,
   dan **Belum dibayar** per mata uang.
3. Arahkan kursor ke sebuah angka untuk melihat sumbernya — setiap angka menyebut cara
   perhitungannya.
4. **Keuangan proyek**, di bawah **Detail**, juga menampilkan **Sisa kontrak setelah biaya**.
   Panel **Anggaran** menampilkan yang terpakai terhadap anggaran.

## Hasilnya seperti apa

- Angka yang bisa Anda bacakan kepada pelanggan: yang ada di perintah kerja, yang terkirim,
  yang ditagih s.d. saat ini, dan yang dibayar s.d. saat ini.
- Angka yang belum bisa dihitung menampilkan alasannya — misalnya "Ditagihkan dan dibayar tidak
  ditampilkan karena invoice tidak semuanya dalam mata uang proyek." — alih-alih nol yang
  salah.
- **Margin kotor** muncul begitu invoice dan pengeluaran bisa dibandingkan; sebelum itu
  alasannya ditampilkan di catatan di bawah angka-angka.

## Kesalahan umum dan cara mengatasinya

- **Ditagih tampil tetapi Dibayar tidak** — beberapa saldo invoice belum diketahui; baris
  "angka disembunyikan" di bawah angka memberi alasannya (**Mengapa**): "Nilai dibayar tidak
  ditampilkan sampai setiap saldo invoice diketahui." Keuangan memeriksa invoice di **Piutang**.
- **Diterima tidak ada padahal Dibayar tampil** — penerimaan belum dicocokkan ke invoice;
  gunakan tautan **Cocokkan pembayaran** (tampil untuk peran yang dapat membuka Keuangan) untuk
  mencocokkannya.
- **Alasannya berbunyi "Kas diterima (pembacaan kwitansi belum diverifikasi)"** — angka kasnya
  ditahan sampai pembacaan buktinya dikonfirmasi; jangan kutip angkanya.
- **Angka-angkanya tidak cocok dengan pernyataan pelanggan** — invoice draf atau batal tidak
  dihitung sebagai ditagih; bandingkan invoice demi invoice di **Keuangan → Piutang**.
- **Anda melihat tab pelaksanaan tetapi tanpa Posisi keuangan** — akses keuangan terbatas pada
  peran Anda (Manajer Proyek hanya melihat keuangan proyek yang dikelolanya); minta Keuangan
  atau Admin.
