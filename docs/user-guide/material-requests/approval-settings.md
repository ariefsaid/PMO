# Set up material approvals

Before anyone can send a material request, an administrator configures how requests are approved:
the ordered approval chain, an optional daily cut-off, the earliest request day, and stand-ins for
people who are away.

**Who can do this:** Admin. Every role can read the settings; only an administrator can change
them. A person who is away can add their own stand-in.

## Steps

1. Open **Material requests** and choose **Material request settings**. You can also open
   **Administration** and choose **Material requests**. The page lists its sections under **On this
   page**.
2. Build the **Approval chain**. Add steps with **Add step**. Each step is **Step N** with:
   - **Built-in role that decides** — pick a built-in role, or **Access level only**. When a built-in role is set,
     **Role** reads "Set by the built-in role."
   - **Role** — the access level that decides the step.
   - **What this step checks** — a purpose label the approvers see, for example "plan vs requested".
   - **Only when a line is over plan** — the step only wakes up when a line exceeds its plan.
   - **Move up**, **Move down** and **Remove step** to change the order.
   A common chain: engineer (over-plan only) → construction manager (always) → material coordinator
   (always). Requests already sent keep the steps they were sent with. Changes apply to new requests
   only. Requests cannot be sent until a chain exists.
3. Set the **Daily cut-off** (optional): requests needed by tomorrow must be sent before this
   **Time**. Leave it empty for no cut-off.
4. Set the **Earliest request day**: **Days ahead** is how many days ahead a request must be needed.
   0 allows a request for today.
5. Add **Stand-ins**: choose the **Person who is away** (Admin only; others add their own), the
   **Stand-in**, and a **From**/**To** date range. The stand-in can decide steps of the away
   person's role in that range. A stand-in cannot hand the role on to a third person (one hop
   only). Choose **End** next to a **Current stand-ins** row to end one.
6. Save with **Save** in the bar at the bottom of the page. It shows how many changes are unsaved.
   **Reset** discards them.

An Admin also sees **Printable delivery note** (**Signature blocks**, **Add signature block**),
**Usage warnings** (**First warning (% of plan)**, **Second warning (% of plan)**) and **What counts
as installed**. They are saved the same way. **Printable delivery note** appears only when
that feature is on for your organisation.

## What the result looks like

- Requests walk the steps in order, and each decision is stored with the actor and time.
- A stand-in's decision is recorded as the stand-in acting for the away person.
- An in-flight request keeps the chain it was sent with even if you edit the chain afterwards.

## Common errors and what to do

- **"No steps yet. Requests cannot be sent until a chain exists."** — add at least one step and
  save.
- **A step never gets answered** — nobody holds that step's role. Grant the role to someone, or
  add a stand-in for the current period. Steps with no eligible approver show "No approver is
  available for the open step" to the requester.
- **"This stand-in is not allowed: choose an active colleague and a valid date range."** — pick an
  active member of your organisation and a range whose start is not after its end.
- **The cut-off control is missing** — you are not an administrator. Only Admin sees and saves the
  daily cut-off and the earliest request day.
- **"Only an Admin can change this."** — you can read the settings but not change the chain.

---

## Bahasa Indonesia

# Menyiapkan persetujuan material

Sebelum siapa pun bisa mengirim permintaan material, administrator mengatur cara permintaan
disetujui: rantai persetujuan berurutan, batas waktu harian opsional, dan pengganti bagi orang
yang berhalangan.

**Siapa yang bisa melakukannya:** Admin. Semua peran dapat melihat pengaturannya; hanya
administrator yang bisa mengubahnya.

## Langkah-langkah

1. Buka **Permintaan material** dan pilih **Pengaturan permintaan material**. Anda juga bisa
   membuka **Administrasi** dan memilih **Permintaan material**. Halaman mendaftar bagiannya di
   **Di halaman ini**.
2. Susun **Rantai persetujuan**. Tambahkan langkah dengan **Tambah langkah**. Setiap langkah
   berupa **Langkah N** dengan:
   - **Peran bawaan yang memutuskan** — pilih peran bawaan, atau **Tingkat akses saja**. Bila peran
     bawaan dipilih, **Peran** berbunyi "Ditentukan oleh peran bawaan."
   - **Peran** — tingkat akses yang memutuskan langkah.
   - **Yang diperiksa langkah ini** — label tujuan yang dilihat penyetuju, misalnya "rencana vs yang
     diminta".
   - **Hanya bila ada barang melebihi rencana** — langkah hanya aktif saat sebuah baris melebihi
     rencananya.
   - **Naikkan**, **Turunkan**, dan **Hapus langkah** untuk mengubah urutan.
   Rantai yang umum: insinyur (hanya melebihi rencana) → pengelola konstruksi (selalu) → koordinator
   material (selalu). Permintaan yang sudah dikirim tetap memakai langkahnya. Perubahan hanya
   berlaku untuk permintaan baru. Permintaan tidak bisa dikirim sebelum rantai ada.
3. Atur **Batas waktu harian** (opsional): permintaan yang dibutuhkan besok harus dikirim sebelum
   **Jam** ini. Kosongkan bila tanpa batas waktu.
4. Atur **Hari permintaan paling awal**: **Hari ke depan** adalah berapa hari ke depan permintaan
   harus dibutuhkan. 0 mengizinkan permintaan untuk hari ini.
5. Tambahkan **Pengganti**: pilih **Orang yang berhalangan** (hanya Admin; yang lain menambah
   penggantinya sendiri), **Pengganti**, dan rentang tanggal **Dari**/**Sampai**. Pengganti dapat
   memutuskan langkah milik peran orang yang berhalangan dalam rentang itu. Pengganti tidak bisa
   meneruskan peran itu kepada orang ketiga (satu tingkat saja). Pilih **Akhiri** di samping baris
   **Pengganti saat ini** untuk mengakhirinya.
6. Simpan dengan **Simpan** di bilah bawah halaman. Bilah itu menunjukkan jumlah perubahan yang
   belum disimpan. **Setel ulang** membuang perubahan itu.

Admin juga melihat **Surat jalan siap cetak** (**Kolom tanda tangan**, **Tambah kolom tanda
tangan**), **Peringatan pemakaian** (**Peringatan pertama (% dari rencana)**, **Peringatan kedua (%
dari rencana)**), dan **Yang dihitung terpasang**. Semuanya disimpan dengan cara yang sama. **Surat
jalan siap cetak** hanya muncul bila fitur itu aktif untuk organisasi Anda.

## Hasilnya seperti apa

- Permintaan berjalan melewati langkah-langkah sesuai urutan, dan setiap keputusan disimpan
  beserta pelakunya dan waktunya.
- Keputusan pengganti tercatat sebagai pengganti yang bertindak untuk orang yang berhalangan.
- Permintaan yang sedang berjalan tetap memakai rantai saat ia dikirim, walaupun rantainya Anda
  ubah setelahnya.

## Kesalahan umum dan cara mengatasinya

- **"Belum ada langkah. Permintaan tidak dapat dikirim sampai rantai dibuat."** — tambahkan
  minimal satu langkah dan simpan rantainya.
- **Sebuah langkah tidak pernah dijawab** — tidak ada yang memegang peran langkah itu. Berikan
  peran itu kepada seseorang, atau tambahkan pengganti untuk periode sekarang. Langkah tanpa
  penyetuju menampilkan "Tidak ada penyetuju untuk langkah yang terbuka" kepada pemohon.
- **"Pengganti ini tidak diizinkan: pilih rekan aktif dan rentang tanggal yang valid."** — pilih
  anggota aktif organisasi Anda dan rentang yang awalnya tidak setelah akhirnya.
- **Kontrol batas waktu tidak muncul** — Anda bukan administrator. Hanya Admin yang melihat dan
  menyimpan batas waktu harian dan hari permintaan paling awal.
- **"Hanya Admin yang dapat mengubah ini."** — Anda dapat melihat pengaturan tetapi tidak dapat
  mengubah rantainya.
