# Perdana

Aplikasi administrasi **Karang Taruna** tingkat desa: **kas transparan**, **data anggota**, dan **kegiatan + absensi**.
Berupa PWA **offline-first**: semua fitur inti tetap jalan tanpa sinyal. Data ditulis ke HP lebih dulu, lalu disinkronkan
ke server saat internet tersedia. Antarmuka berbahasa Indonesia.

Stack: Next.js (App Router) · TypeScript strict · Tailwind CSS 4 · PostgreSQL + Prisma · Dexie (IndexedDB) · Serwist · Zod · Font Awesome 7 Free · pnpm.

## Menjalankan di komputer sendiri

Prasyarat: Node.js 20+, pnpm 10, PostgreSQL 14+ (diuji di 17).

```bash
pnpm install

# 1. Siapkan database (sekali), dari psql sebagai superuser:
#    CREATE ROLE perdana LOGIN PASSWORD 'perdana_dev_local' CREATEDB;
#    CREATE DATABASE perdana OWNER perdana;

# 2. Variabel lingkungan
cp .env.example .env        # lalu isi AUTH_SECRET (lihat tabel di bawah)

# 3. Skema + data contoh
pnpm db:generate
pnpm db:deploy              # terapkan migrasi
pnpm db:seed                # organisasi contoh, 12 anggota, kegiatan, kas, 4 akun

# 4. Jalankan
pnpm dev                    # pengembangan (service worker mati)
```

Untuk mencoba **mode offline / PWA**, jalankan versi produksi (service worker hanya aktif di sini):

```bash
pnpm build && pnpm start    # http://localhost:3000
```

### Akun contoh (hanya pengembangan, PIN semuanya `123456`)

| Username     | Peran      | Bisa                                                   |
| ------------ | ---------- | ------------------------------------------------------ |
| `ketua`      | Ketua      | Semua, termasuk kelola pengguna                        |
| `sekretaris` | Sekretaris | Anggota, kegiatan, absensi                             |
| `bendahara`  | Bendahara  | Kas                                                    |
| `ayu`        | Anggota    | Melihat kas/kegiatan/anggota (terbatas), absen sendiri |

> Jangan jalankan seed di produksi. Buat akun Ketua pertama lewat SQL atau skrip sendiri dengan PIN yang kuat.

### Variabel lingkungan

| Nama           | Wajib | Keterangan                                                                 |
| -------------- | ----- | -------------------------------------------------------------------------- |
| `DATABASE_URL` | ya    | `postgresql://user:sandi@host:5432/perdana`                                |
| `AUTH_SECRET`  | ya    | Minimal 32 karakter acak, untuk menandatangani sesi. Ganti = semua keluar. |

Membuat rahasia acak: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## Cara menguji mode offline

1. `pnpm build && pnpm start`, buka `http://localhost:3000` di Chrome, masuk (butuh internet sekali).
2. Biarkan beranda terbuka beberapa detik sampai data diunduh (indikator di atas: **Tersinkron**).
3. DevTools → **Application → Service Workers** harus berstatus _activated_. Lalu **Network → Offline** (atau matikan Wi-Fi).
4. Masuk sebagai `bendahara`, **Kas → Catat**: simpan 2–3 transaksi. Umpan balik: _"Tersimpan di HP, menunggu sinkronisasi"_;
   di daftar tampil lencana **Menunggu kirim**, dan indikator atas berubah menjadi **Offline · n menunggu**.
5. Muat ulang halaman saat masih offline: cangkang terbuka dan data tetap ada.
6. Nyalakan jaringan. Dalam beberapa detik lencana hilang, toast berubah jadi _"Tersimpan dan tersinkron"_.
   Di **Akun → Sinkronisasi** tekan **Sinkronkan sekarang** berkali-kali: jumlah transaksi di server tetap sama (tanpa ganda).
7. Uji juga: absensi offline (Kegiatan → buka kegiatan), tambah anggota offline (sekretaris), dan _Sesi habis_:
   hapus cookie `perdana_session` lalu tekan Sinkronkan → aplikasi masuk **mode baca saja** dan data yang belum terkirim tetap aman.

Di iPhone: buka lewat Safari, **Bagikan → Tambah ke Layar Utama**. Aplikasi menampilkan petunjuk ini sendiri.
Service worker dan kamera membutuhkan **HTTPS** (kecuali `localhost`), jadi untuk uji di HP gunakan hasil deploy ber-HTTPS.

## Tes

```bash
pnpm test        # Vitest: saldo, koreksi, batas usia, hak akses, idempotensi sync, pull/paginasi
pnpm typecheck
pnpm lint
```

Tes server memakai database `perdana_test` di server PostgreSQL yang sama (dibuat otomatis, migrasi diterapkan otomatis).
Yang diuji antara lain: kirim ulang batch yang sama tidak menggandakan data (juga untuk dua kiriman bersamaan),
kas tidak bisa diubah/dihapus, koreksi hanya sekali, tiap peran hanya bisa menulis entitasnya, anggota hanya mengisi absensi dirinya,
dan anggota biasa tidak menerima kontak anggota lain.

## Perintah

| Perintah                         | Fungsi                                                            |
| -------------------------------- | ----------------------------------------------------------------- |
| `pnpm dev`                       | Server pengembangan (Turbopack)                                   |
| `pnpm build` / `pnpm start`      | Build produksi (webpack, karena Serwist) / jalankan               |
| `pnpm db:migrate`                | Buat migrasi baru dari `schema.prisma` (dev)                      |
| `pnpm db:deploy`                 | Terapkan migrasi (produksi)                                       |
| `pnpm db:seed` / `pnpm db:reset` | Isi data contoh / ulang dari nol (dev saja)                       |
| `pnpm db:import-members`         | Impor anggota dari `data/anggota.csv` (`--tulis` untuk menyimpan) |
| `pnpm db:member-accounts`        | Buat akun untuk anggota yang belum punya (`--pin=`, `--tulis`)    |
| `node scripts/make-icons.mjs`    | Buat ulang ikon PWA (butuh Chrome terpasang)                      |

## Struktur

```
src/
  app/                   route Next.js
    (auth)/login
    (app)/beranda | kas | anggota | kegiatan | akun
    api/auth | sync/push | sync/pull | receipts/[id] | users
    sw.ts                service worker (Serwist)
  features/              kas, anggota, kegiatan: skema Zod, repository lokal (Dexie), komponen
  lib/
    db/local.ts          skema Dexie (versi dikelola)
    sync/                outbox, mesin sinkronisasi, protokol, status
    auth/                sesi di perangkat, hak akses (dipakai klien dan server)
    format/              rupiah, tanggal id-ID
  components/ui/         komponen dasar buatan sendiri; icons.tsx = satu-satunya tempat ikon Font Awesome didaftarkan
  server/                Prisma, otorisasi, logika push/pull
prisma/schema.prisma     skema server + migrasi (+ seed)
public/manifest.webmanifest
docs/keputusan.md        keputusan desain dan batasan
```

Aturan yang dijaga: komponen UI hanya memanggil **repository lokal** (tidak langsung ke jaringan); setiap tulis masuk IndexedDB
**dan** antrean outbox dalam satu transaksi; hak akses ditegakkan di **server** (UI hanya menyembunyikan tombol).
Menambah modul baru = folder baru di `features/`, satu entitas di `lib/sync/protocol.ts`, satu handler di `server/sync/push.ts`.

## Penerangan, struktur, dan denda

| Halaman       | Isi                                                                                                   | Data                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `/penerangan` | Laporan lampu mati/redup/rusak: lokasi, jenis, sejak kapan, status. Siapa pun melapor (offline juga). | Tabel baru `lighting_issues`, ikut sinkronisasi                   |
| `/struktur`   | Bagan pengurus dan pemegang jabatan periode ini; Ketua/Sekretaris mengatur jabatan dan periode.       | Kolom `position` anggota + `organizations.term_start`             |
| `/kas/denda`  | Denda alpa per anggota: jumlah alpa, denda, sudah dibayar, sisa. Anggota biasa hanya melihat dirinya. | Absensi "alpa" + kas kategori Denda + `organizations.fine_absent` |

Migrasi `20261012090000_penerangan_periode_denda` menambah tabel dan dua kolom (aditif). **Terapkan ke database
sebelum men-deploy kode ini**: `pnpm db:deploy` dengan URL port 5432.

## Tema tampilan

Dua gaya, dipilih di **Akun → Tampilan** dan disimpan per HP (`localStorage`, tidak memengaruhi data atau pengguna lain):

| Tema     | Ciri                                                                                                      |
| -------- | --------------------------------------------------------------------------------------------------------- |
| Buku Kas | Kertas bergaris, huruf kuitansi (Besley), kolom tanggal garis merah ganda, stempel Lunas.                 |
| iOS      | Latar abu-abu kelompok, huruf sistem, sudut membulat, kontrol tinted, bilah tab buram, sheet berpegangan. |

Cara kerja: atribut `data-tema` pada `<html>` mengganti variabel CSS (warna, huruf, radius, bentuk komponen) di
`src/app/globals.css`; perbedaan bentuk per komponen memakai varian Tailwind `ios:`. Skrip kecil di `<head>`
memasang tema sebelum halaman tampil, jadi tidak berkedip. Menambah tema = satu blok `html[data-tema="..."]`
dan satu entri di `src/lib/tema.ts`.

## Produksi di Vercel + Supabase

Alamat: `https://perdanaku.vercel.app`. Database: Supabase (Singapura); fungsi Vercel dipasang di `sin1` (`vercel.json`)
supaya jaraknya dekat ke database.

1. **Vercel → Add New → Project**, impor repo ini. Framework terdeteksi Next.js; build memakai `pnpm build`
   (sudah `prisma generate` + `next build --webpack`), tidak perlu diubah.
2. **Settings → Environment Variables** (centang Production dan Preview; `DATABASE_URL` dibutuhkan saat build):

   | Nama           | Nilai                                                                                                                                       |
   | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
   | `DATABASE_URL` | `postgresql://postgres.<project-ref>:<PASSWORD>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?sslmode=require&uselibpqcompat=true` |
   | `AUTH_SECRET`  | acak 32 byte, **berbeda** dari lokal (perintah di bagian Variabel lingkungan)                                                               |

   Port **6543** (transaction pooler) untuk Vercel; port 5432 hanya untuk migrasi dari laptop.

3. Deploy. Setelah itu buka `/login`, masuk dengan akun Sup Admin.
4. Migrasi skema baru: dari laptop, `.env` berisi URL port 5432, jalankan `pnpm db:deploy` **sebelum** deploy
   yang memakai skema itu.

Catatan:

- Preview deployment (URL `*-git-<cabang>-*.vercel.app`) memakai database yang sama bila variabelnya dicentang untuk
  Preview. Pisahkan dengan proyek Supabase kedua bila ingin data uji terpisah.
- Sesi (cookie 30 hari) ditandatangani `AUTH_SECRET`; mengganti nilainya mengeluarkan semua orang.
- Wajib HTTPS (Vercel sudah); itu syarat service worker dan cookie sesi `secure`.

Keputusan desain dan hal yang belum dikerjakan: lihat [docs/keputusan.md](docs/keputusan.md).

## Peran dan akun pertama

| Peran          | Bisa                                                                               |
| -------------- | ---------------------------------------------------------------------------------- |
| Sup Admin      | Kelola akun (termasuk akun Sup Admin lain). Melihat semua; tidak menulis data kas. |
| Ketua          | Semua data organisasi, kelola akun (kecuali akun Sup Admin).                       |
| Sekretaris     | Anggota, kegiatan, absensi semua orang.                                            |
| Bendahara      | Kas (semua kategori).                                                              |
| S. Kelistrikan | Kas: hanya pemasukan kategori **Listrik** (dan mengoreksinya).                     |
| S. Denda       | Kas: hanya pemasukan kategori **Denda** (dan mengoreksinya).                       |
| Anggota        | Melihat; absen untuk dirinya sendiri.                                              |

Aturan ada di satu tempat: `src/lib/auth/permissions.ts`; server menegakkannya di `src/server/sync/push.ts`
dan `src/app/api/users`. Peran disimpan sebagai teks, jadi menambah peran tidak butuh migrasi.

Akun Sup Admin pertama (juga membuat organisasi bila database masih kosong; tidak menimpa apa pun):

```bash
pnpm db:admin supadmin1            # PIN diacak dan dicetak sekali
ADMIN_PIN=123456 pnpm db:admin x   # atau tentukan PIN sendiri
```

Akun lain dibuat dari **Akun → Kelola pengguna** oleh Sup Admin atau Ketua.
