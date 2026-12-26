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

## Susunan

- `shared/templates.ts` template team, paparan dan alert asal
- `server/app.ts` API, akses, aliran kerja, kelulusan dan automation
- `server/alerts.ts` alert berjadual, setiap 10 minit
- `shared/i18n.ts` terjemahan. BM ialah bahasa sumber; ujian gagal kalau ada teks `T('...')` tanpa terjemahan Inggeris
- `shared/plan.ts` kiraan auto jadual, langkau cuti dan anjakan kerja berpaut
- `shared/holidays.ts` cadangan cuti persekutuan. Tambah senarai tahun baru di sini setiap tahun selepas pengumuman rasmi
- `web/src/schedule.tsx` penjadual timeline
- `web/src` antara muka
- `test` ujian API: `npm test`, atau dengan PostgreSQL kosong: `TEST_DATABASE_URL=... npm test`

## Akses

- Project private hanya boleh dilihat admin syarikat, ketua project dan orang terpilih.
- Pemohon melalui borang hanya nampak status permohonan sendiri.
- Kelulusan boleh dibuat oleh pelulus yang ditetapkan (atau ketua project) dan admin syarikat.

## Belum ada

Lampiran fail, email dan WhatsApp, reset password, billing SaaS, sambungan GitHub, dan had cubaan login yang dikongsi antara beberapa server.
