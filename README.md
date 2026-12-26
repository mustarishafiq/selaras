# Selaras

Sistem project management untuk semua team: IT, marketing, finance, HR, support dan operations. Satu pemasangan boleh menampung banyak syarikat.

## Mula

Perlu Node 22.18 atau lebih baru.

```sh
npm install
npm run seed     # data contoh, pilihan (hanya pada database kosong)
npm run dev      # http://localhost:5173
```

Akaun contoh: `aina@contoh.test` (admin) atau `danial@contoh.test` (staff), password `demo12345`. Jangan jalankan seed pada server sebenar.

Tanpa `DATABASE_URL`, data disimpan dalam `.data/pg` (PGlite). Untuk production, guna PostgreSQL:

```sh
npm run build
DATABASE_URL=postgres://... COOKIE_SECURE=1 npm start
```

| Variable | Guna |
|---|---|
| `DATABASE_URL` | Sambungan PostgreSQL |
| `COOKIE_SECURE=1` | Wajib bila guna HTTPS |
| `PORT` | Asal 8787 |
| `APP_TZ` | Asal `Asia/Kuala_Lumpur` |
| `SMTP_URL`, `MAIL_FROM`, `APP_URL` | Email. Ketiga-tiganya perlu diisi bersama |
| `FILES_DIR` | Folder lampiran, asal `.data/files` |
| `MAX_FILE_MB`, `ORG_STORAGE_GB` | Had setiap fail (25) dan setiap syarikat (5) |

Cara paling mudah: salin `.env.example` ke `.env` dan isi. Selepas itu admin boleh tekan **Hantar email ujian** di halaman Akaun.

**Backup:** simpan database dan `FILES_DIR` bersama-sama. Folder itu mesti pada disk yang kekal, dan dikongsi kalau guna lebih daripada satu server.

## Susunan

- `shared/templates.ts` template team, paparan dan alert asal
- `server/app.ts` API, akses, aliran kerja, kelulusan dan automation
- `server/alerts.ts` alert berjadual, setiap 10 minit
- `server/mail.ts` email: reset password, jemputan, dan alert yang digabungkan
- `server/files.ts` simpanan lampiran
- `shared/i18n.ts` terjemahan. BM ialah bahasa sumber; ujian gagal kalau ada teks `T('...')` tanpa terjemahan Inggeris
- `shared/plan.ts` kiraan auto jadual, langkau cuti dan anjakan kerja berpaut
- `shared/holidays.ts` cadangan cuti persekutuan. Tambah senarai tahun baru di sini setiap tahun selepas pengumuman rasmi
- `web/src/schedule.tsx` penjadual timeline
- `web/src` antara muka
- `test` ujian API: `npm test`, atau dengan PostgreSQL kosong: `TEST_DATABASE_URL=... npm test`

## Akses

- Project private hanya boleh dilihat admin syarikat, ketua project dan orang terpilih.
- Pemohon melalui borang hanya nampak status dan lampiran yang dia sendiri hantar.
- Link reset daripada admin tidak boleh dibuat untuk orang yang juga ahli syarikat lain; dia perlu guna Lupa password melalui email.
- Kelulusan boleh dibuat oleh pelulus yang ditetapkan (atau ketua project) dan admin syarikat.

## Belum ada

WhatsApp, imbasan virus untuk lampiran, billing SaaS, sambungan GitHub, dan had cubaan login yang dikongsi antara beberapa server.
