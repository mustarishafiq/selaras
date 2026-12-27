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
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Log masuk Google. Perlu `APP_URL`; redirect URI ialah `<APP_URL>/api/auth/google/callback` |
| `SECRET_KEY` | Mengunci token WhatsApp dan Telegram serta password SMTP syarikat dalam database. Guna teks rawak yang panjang dan simpan salinannya: kalau ia hilang atau bertukar, semuanya perlu dimasukkan semula |
| `AI_KEY` | Kunci AI untuk Pembantu AI (Claude Console atau OpenRouter). Tanpa ini, setiap syarikat sambung kunci sendiri |
| `AI_MODEL`, `AI_LIMIT` | Model bagi `AI_KEY` (`opus`, `sonnet` atau `haiku`, asal `opus`) dan had US$ sebulan bagi setiap syarikat (asal 5) |
| `ALLOW_PRIVATE_SMTP=1` | Benarkan syarikat guna server SMTP dalam rangkaian dalaman. Jangan hidupkan untuk SaaS |
| `ALLOW_PRIVATE_WEBHOOKS=1` | Benarkan webhook ke `http://` dan rangkaian dalaman. Jangan hidupkan untuk SaaS |
| `META_GRAPH_VERSION` | Versi Graph API Meta, asal `v26.0` |
| `FILES_DIR` | Folder lampiran, asal `.data/files` |
| `CLAMAV` | Alamat ClamAV untuk semakan virus, contohnya `/var/run/clamav/clamd.ctl`. Kosong bermaksud tiada semakan |
| `MAX_FILE_MB`, `ORG_STORAGE_GB` | Had setiap fail (25) dan setiap syarikat (5) |

Cara paling mudah: salin `.env.example` ke `.env` dan isi. Selepas itu admin boleh tekan **Hantar email ujian** di Tetapan > Email.

**Backup:** simpan database dan `FILES_DIR` bersama-sama. Folder itu mesti pada disk yang kekal, dan dikongsi kalau guna lebih daripada satu server.

## Susunan

- `shared/templates.ts` template team, paparan dan alert asal
- `server/app.ts` API, akses, aliran kerja, kelulusan dan automation
- `server/auth.ts` log masuk Google, passkey dan PIN email
- `server/alerts.ts` alert berjadual, setiap 10 minit
- `server/mail.ts` email: reset password, jemputan, dan alert yang digabungkan
- `server/files.ts` simpanan lampiran
- `shared/i18n.ts` terjemahan. BM ialah bahasa sumber; ujian gagal kalau ada teks `T('...')` tanpa terjemahan Inggeris
- `shared/sheet.ts` baca dan tulis .xlsx dan CSV tanpa pustaka luar
- `shared/import.ts` padankan lajur, tarikh, status dan orang untuk import
- `server/views.ts`, `shared/filter.ts` tapisan dan carian
- `server/releases.ts`, `shared/release.ts` versi dan nota keluaran
- `server/sprints.ts`, `shared/sprint.ts` sprint, burndown dan velocity
- `server/time.ts`, `shared/time.ts` jejak masa
- `server/repeats.ts`, `shared/repeat.ts` kerja berulang
- `shared/plan.ts` kiraan auto jadual, langkau cuti dan anjakan kerja berpaut
- `shared/holidays.ts` cadangan cuti persekutuan. Tambah senarai tahun baru di sini setiap tahun selepas pengumuman rasmi
- `web/src/theme.ts` satu warna pilihan pengguna menjadi set warna penuh yang cukup kontras
- `web/src/schedule.tsx` penjadual timeline
- `web/src` antara muka
- `test` ujian API: `npm test`, atau dengan PostgreSQL kosong: `TEST_DATABASE_URL=... npm test`

## Panduan mula

Admin syarikat baru terus dibawa ke panduan: pilih team, tulis kerja pertama, dan jemput orang. Setiap team mendapat project sendiri daripada templatenya. Panduan boleh dilangkau, dan bahasanya ikut pilihan orang itu.

Selepas itu **Langkah mula** muncul di Kerja saya. Admin, staff dan akaun lihat sahaja mendapat langkah yang berbeza. Tanda siap dikira daripada data sebenar, dan setiap orang boleh menutup senarainya sendiri. Ahli yang sudah ada sebelum fungsi ini tidak melihatnya.

## Log masuk

- **PIN email** 6 nombor, sah 10 minit, 5 cubaan, sekali guna, dan hanya pada browser yang memintanya. Perlu email.
- **Google** melalui OpenID Connect. Alamat selain gmail.com dan Google Workspace perlu disambung sendiri di halaman Akaun dahulu.
- **Passkey** terikat pada domain `APP_URL` dan memerlukan HTTPS (kecuali `localhost`).
- **Password** masih boleh digunakan.
- Cara log masuk hanya boleh ditambah atau dibuang dalam 15 minit selepas log masuk.
- Bila pemilik email mengesahkan email buat kali pertama (PIN, Google atau link reset), password, passkey dan sesi yang dibuat sebelum itu dibuang. Ini menghalang orang lain mendaftar awal dengan email mereka.

## Papan pantau

Halaman **Pantau** bermula dengan papan asal. Tekan **Susun** untuk menyeret, menambah, mengubah atau membuang kad; simpanan pertama menjadi papan sendiri. Setiap orang boleh ada 10 papan, dan setiap papan boleh dikongsi dengan syarikat.

- Lapan jenis kad: kiraan, senarai kerja, kedudukan kerja, kerja masuk dan siap, beban kerja, kesihatan project, perlu perhatian, dan sprint aktif.
- Kiraan dan senarai guna tapisan pantas atau tapisan disimpan. Tapisan disalin ke dalam kad, jadi mengubah tapisan asal tidak mengubah kad.
- Papan yang dikongsi hanya menunjukkan kerja yang orang itu sendiri boleh lihat.
- Papan dikemas kini setiap minit, dan ada **Skrin penuh** untuk TV pejabat.

## Automation

Dalam **Tetapan project, Automation**. Setiap automation ada satu pencetus (Bila), syarat pilihan (Kalau), dan sehingga lima tindakan (Buat ini).

- Pencetus: kerja baru, status bertukar, semua subtask siap, tersekat, kelulusan ditolak, hampir tarikh siap, dan lewat.
- Syarat: jenis, keutamaan, penerima, atau nilai mana-mana maklumat tambahan.
- Tindakan: beritahu orang, buat kerja (subtask, project ini atau project lain), tukar status, tugaskan, tukar keutamaan, tetapkan tarikh siap, tulis komen.
- Automation tidak boleh meluluskan. Kalau status baru perlu kelulusan, ia dihantar kepada pelulus.
- Kerja di project lain guna hak orang yang terakhir menyimpan automation itu, dan disemak setiap kali ia berjalan. Field wajibnya boleh diisi kemudian.
- Satu automation yang membuat kerja hanya berjalan sekali bagi setiap perubahan asal, jadi dua project tidak boleh saling membuat kerja tanpa henti.
- Tindakan yang gagal tidak membatalkan perubahan orang itu. Sebabnya ada dalam **Rekod larian** (disimpan 180 hari).
- Import daripada fail tidak menjalankan automation.

## Dokumen

Tab **Dokumen** dalam setiap project: minit mesyuarat, SOP, keputusan dan panduan. Boleh ditutup di Tetapan project.

- Halaman boleh disusun sehingga 4 aras, dan bermula daripada contoh siap atau kosong.
- **Jadikan kerja** menukar baris atau teks yang dipilih kepada kerja. Statusnya terus terkini dalam halaman, dan kerja itu menunjukkan dokumen yang menyebutnya.
- Akses sama seperti project. Ahli boleh menyunting, viewer hanya membaca. Senarai semak boleh ditanda tanpa membuka editor.
- Seorang menyunting pada satu masa. Orang lain boleh mengambil alih, dan tulisan yang bertindih boleh disimpan sebagai salinan.
- Disimpan sendiri semasa menaip. Setiap halaman menyimpan 60 versi terakhir. Simpanan orang yang sama dalam 15 minit dikira satu versi.
- Gambar (PNG, JPG, GIF, WebP) dikira dalam ruang simpanan syarikat dan turut disemak untuk virus.
- Halaman yang dipadam boleh dipulihkan selama 30 hari. Untuk PDF, guna **Cetak atau simpan PDF**.

## Pembantu AI

Tekan **Pembantu AI** dalam project (pada phone, dalam menu tiga titik), kemudian:

- **Rancang kerja:** tulis "sediakan majlis bulan depan untuk 80 orang", dan dapat senarai kerja dengan tarikh, turutan dan orangnya. Hujung minggu serta cuti umum dielak.
- **Minit mesyuarat:** tampal minit, atau pilih **Jadikan senarai kerja** dalam menu dokumen. Setiap kerja ditunjukkan bersama ayat asalnya.

Draf disemak dahulu: tajuk, orang dan tarikh boleh diubah, dan kerja yang tidak perlu boleh dibuang. Tiada apa masuk ke project sebelum butang **Tambah** ditekan. Draf disimpan 7 hari dan hanya dilihat oleh pembuatnya.

Admin sambung kunci di **Tetapan > Pembantu AI**, pilih model dan tetapkan had sebulan. Halaman itu juga menunjukkan kos setiap orang. Kos ialah anggaran daripada harga penyedia; bil sebenar datang daripada penyedia. Dalam ujian kami, satu draf berharga kira-kira US$0.03 hingga 0.06 (Opus), US$0.01 hingga 0.03 (Sonnet) dan di bawah US$0.002 (Haiku).

Perkara yang dihantar kepada Claude: teks yang ditulis, nama ahli dan tajuk kerja project itu. Komen, fail dan project lain tidak dihantar. Claude Opus 5.6 memerlukan penyimpanan data 30 hari pada akaun Anthropic; akaun dengan zero data retention perlu memilih model lain. Dengan kunci Claude Console, permintaan yang ditolak oleh semakan keselamatan model dicuba semula pada model lain secara automatik.

## Kerja berulang

Menu tiga titik pada project, atau baris "Ulang" dalam sesuatu kerja. Diperiksa setiap 10 minit bersama alert.

- Harian, mingguan (pilih hari), bulanan dan tahunan: tarikh tetap, hari terakhir, atau contohnya Isnin pertama. Tarikh yang jatuh pada cuti boleh dikekalkan, diawalkan, dilewatkan atau dilangkau.
- `{bulan}`, `{tahun}` dan `{tarikh}` dalam tajuk diganti ikut giliran.
- Kalau server lama tutup, hanya giliran terbaru dicipta. Kalau jadual tak boleh dicipta (contohnya ada field wajib baru), ia dihentikan dan pencipta serta ketua project diberitahu.

## Tapisan disimpan

Halaman "Cari kerja" boleh tapis ikut project, orang, tarikh, keadaan dan keutamaan, setiap satu dengan beberapa pilihan. Tapisan boleh disimpan dengan nama dan warna, ditunjuk di menu, atau dikongsi dengan syarikat.

- Kiraan dan senarai sentiasa ikut akses orang yang membuka, termasuk untuk tapisan yang dikongsi.
- "Saya" dalam tapisan yang dikongsi bermaksud orang yang membukanya.
- Pencipta dan admin boleh ubah atau padam tapisan yang dikongsi. Had 50 tapisan setiap orang.

## Laporan sprint

Paparan "Sprint" ada dua bahagian: Rancang dan Laporan. Laporan tunjuk burndown (baki sebenar lawan rancangan), kerja yang ditambah atau dikeluarkan selepas mula, dan velocity enam sprint terakhir dengan anggaran bila backlog akan habis.

- Kira ikut bilangan kerja, story point atau anggaran masa. Unit yang tiada data tidak ditunjuk.
- Garis rancangan ikut hari bekerja dan cuti syarikat.
- Setiap perubahan direkod oleh trigger `sprint_track` dalam database, jadi import, tindakan pukal dan padam turut dikira. Untuk sprint yang bermula sebelum ciri ini ada, sejarahnya dianggar daripada tarikh mula dan tarikh siap kerja.
- Bila tutup sprint, kerja belum siap boleh dibawa ke sprint seterusnya atau balik ke backlog.

## Versi dan nota keluaran

Paparan "Versi" kumpulkan kerja yang keluar bersama. Hidupkan dalam Setting project, bahagian Paparan (template IT menghidupkannya terus).

- Satu kerja boleh berada dalam satu versi. Pilih pada panel kerja, tambah banyak sekali gus, atau import daripada lajur "Versi".
- Bila dikeluarkan, nota dijana daripada kerja yang siap ikut jenis dan boleh diubah. Kerja belum siap dipindah ke versi lain.
- Versi yang sudah keluar dikunci sehingga dibuka semula. Orang yang buat atau minta kerja di dalamnya dapat satu alert.

## Sambungan GitHub, GitLab dan Bitbucket

**Setting project > Repo.** Pilih platform, kemudian tampal alamat dan kod rahsia yang diberi ke dalam setting webhook repo itu. Panel itu menunjukkan langkahnya dan memberitahu sebaik mesej pertama sampai. Satu project boleh sambung 20 repo, bercampur platform.

- Tulis kod kerja (contohnya `WEB-12`) dalam nama branch atau tajuk pull request untuk menggerakkan kerja. Kod dalam mesej commit hanya memaparkan commit itu pada kerja.
- Asalnya pull request dibuka membawa kerja ke status semakan (kalau ada), dan merge membawanya ke status siap. Setiap project boleh menukarnya. Draf tidak menggerakkan kerja.
- Kalau satu kerja ada beberapa pull request, ia bergerak ke siap selepas semuanya selesai dan sekurang-kurangnya satu di-merge.
- Kerja hanya bergerak ke depan. Kelulusan tetap diminta, dan laluan yang tidak dibenarkan hanya dicatat dalam sejarah.
- Selaras tidak diberi akses kepada repo. Mesej webhook mengandungi nama branch, tajuk, mesej commit dan nama pengarang; hanya yang menyebut kod kerja disimpan.
- `APP_URL` perlu ditetapkan kepada alamat awam server supaya platform itu boleh sampai kepadanya. Bitbucket Data Center belum disokong, hanya Bitbucket Cloud.

Kod: `server/hooks.ts` membaca dan mengesahkan mesej setiap platform, `server/repos.ts` menyimpan rujukan dan menggerakkan kerja.

## Alert WhatsApp, Telegram dan email

**Tetapan** (admin sahaja) ada satu tab untuk setiap saluran. Setiap orang kemudian memilih tahap alert bagi setiap saluran di **Akaun**: yang penting sahaja, semua, atau tiada.

- **WhatsApp:** sambung akaun **Wabot** (Instance ID dan Access Token) atau **WhatsApp Cloud API** Meta (Phone number ID dan token kekal). Setiap orang memasukkan nombor sendiri dan mengesahkannya dengan menekan link yang sampai di WhatsApp. Nombor rasmi (Cloud API, atau Official di Wabot) perlukan template yang Meta luluskan; halaman Tetapan memberi teksnya. Nombor Wabot biasa menghantar teks terus.
- **Telegram:** buat satu bot untuk syarikat melalui BotFather dan tampal tokennya. Setiap orang menekan Start sekali. Tiada template dan tiada webhook: bot hanya dibaca semasa ada orang sedang menyambung. Bot itu tidak boleh dikongsi dengan sistem lain.
- **Email:** guna email server (`SMTP_URL`), atau email syarikat sendiri (Gmail dengan app password, atau SMTP pada port 465, 587 atau 2525 dengan TLS). Email syarikat digunakan untuk alert dan jemputan. PIN, reset password dan amaran keselamatan sentiasa guna email server. Kalau email syarikat rosak, alert kembali ke email server.

Untuk semua saluran:

- Alert menunggu 3 minit dan digabung dalam satu mesej, paling kerap setiap 15 minit. Tiada mesej antara 10 malam dan 7 pagi, dan alert yang sudah dibaca tidak dihantar.
- Untuk WhatsApp dan Telegram, mesej yang tidak pasti sampai tidak diulang supaya orang tidak menerimanya dua kali.
- Token atau password yang ditolak menghentikan saluran itu dan memberitahu admin.
- `APP_URL` wajib. Tetapkan `SECRET_KEY` supaya token dan password disimpan berkunci; tanpanya ia disimpan sebagai teks biasa dalam database.

Kod: `server/wa.ts`, `server/tg.ts` dan `server/mail.ts` untuk penghantaran dan API, `shared/wa.ts` untuk teks mesej, `web/src/channels.tsx` untuk halaman Tetapan dan kad Alert.

## API dan webhook

Dokumentasi penuh ada dalam aplikasi di `/dokumen-api`, dan format OpenAPI di `/api/v1/openapi.json`. Kedua-duanya dijana daripada `shared/api.ts`.

- **Kunci API** dicipta di **Akaun** dan bertindak sebagai pemiliknya: akses project, aliran kerja dan kelulusan sama seperti dalam aplikasi. Kunci boleh dihadkan kepada baca sahaja dan diberi tarikh tamat. Hanya hash kunci disimpan. Had ialah 120 permintaan seminit bagi setiap kunci.
- Admin menentukan siapa boleh guna API, dan boleh memadam mana-mana kunci, di **Tetapan > API**.
- **Webhook** ditambah oleh admin di **Tetapan > Webhook**. Admin memilih peristiwa dan project. Perubahan dicatat oleh trigger dalam database, jadi automation, kerja berulang dan repo turut dihantar. Import dari fail tidak dihantar.
- Mesej ditandatangani ikut format Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature`). Hantaran yang gagal dicuba lagi 6 kali dalam masa 21 jam. Webhook yang gagal 3 hari berturut-turut dimatikan dan admin diberitahu. Sejarah disimpan 7 hari.
- Alamat mesti `https://` dan awam. Untuk server dalaman, tetapkan `ALLOW_PRIVATE_WEBHOOKS=1`. Jangan guna tetapan ini kalau syarikat luar turut menggunakan server yang sama.

Kod: `server/api.ts`, `server/webhooks.ts` dan trigger `hook_track` dalam `server/db.ts`.

## App phone dan notification

Selaras ialah PWA: ia dipasang terus dari pelayar (Android, iPhone, Windows dan Mac) tanpa Play Store atau App Store. Panduan pemasangan ada dalam aplikasi di **Selaras di phone**.

- **Perlu HTTPS.** Pelayar tidak membenarkan pemasangan atau notification pada alamat `http://`, kecuali `localhost`.
- Kunci server untuk Web Push (VAPID) dibuat sendiri dan disimpan dalam database, jadi tiada akaun atau tetapan tambahan. Server perlu boleh menghubungi internet (`fcm.googleapis.com`, `web.push.apple.com`, `updates.push.services.mozilla.com` dan `*.notify.windows.com`).
- Setiap orang menghidupkan alert pada setiap peranti di **Akaun > Alert**. Pada iPhone, Selaras mesti dipasang dahulu (iOS 16.4 ke atas).
- Peranti terikat pada sesi log masuk. Log keluar, tukar password atau dibuang daripada syarikat turut menghentikan alert pada peranti itu.
- Alert dihantar kira-kira 15 saat selepas perubahan, digabung, dan senyap dari 10 malam hingga 7 pagi. Isinya dikunci dari server Selaras hingga ke peranti.
- Service worker (`web/sw.js`) menyimpan rangka aplikasi sahaja. Data kerja tidak disimpan pada peranti, jadi kerja tidak boleh dibuka tanpa internet.
- Di Android, menu **Kongsi** dalam app lain boleh menghantar teks atau link terus ke Selaras sebagai kerja baru.

Kod: `server/push.ts`, `web/sw.js`, `web/src/push.ts` dan `web/src/phone.tsx`.

## Jejak masa

Setiap kerja boleh ada anggaran masa. Orang rekod masa sebenar dengan timer, dengan "Catat masa", atau terus dalam helaian mingguan di halaman "Masa".

- Tulis `1j 30m`, `45m`, `1:30` atau `1.5` (nombor sahaja bermaksud jam).
- Satu orang ada satu timer. Mula timer pada kerja lain akan merekod timer yang lama dahulu. Timer yang terlupa dihentikan dapat alert selepas 10 jam.
- Setiap project ada paparan "Masa": anggaran lawan sebenar, masa ikut orang dan tempoh, dan muat turun Excel. Tutup atau buka di setting project.
- Masa pada kerja boleh dilihat oleh sesiapa yang ada akses kepada kerja itu. Ringkasan team hanya untuk admin (semua project) dan ketua (project yang dia ketuai).
- Orang hanya boleh ubah rekod sendiri. Admin dan ketua boleh padam. Had 24 jam sehari untuk setiap orang.

## Akses tetamu

Untuk client atau vendor di luar syarikat. Admin atau ketua project menjemput mereka di Tetapan project, bahagian **Akses**.

- Tetamu hanya nampak project yang dijemput, walaupun project lain terbuka kepada semua orang dalam syarikat.
- Mereka boleh melihat kerja, komen dan melampirkan fail. Mereka tidak boleh mengubah kerja atau menerima tugasan.
- Komen, fail dan maklumat tambahan bermula sebagai **team sahaja**. Pilih mana yang tetamu turut nampak.
- Masa, sejarah, dokumen, laporan, sprint, versi, code, sebab tersekat dan email staff tidak dihantar kepada tetamu.
- Tetamu tidak dikira dalam pelan. Had 100 tetamu bagi setiap syarikat.
- Laluan API untuk tetamu disenaraikan satu per satu dalam `server/guests.ts`. Laluan baru tertutup kepada mereka sehingga ditambah di situ.

## Keselamatan: 2FA dan log audit

Di Tetapan, tab **Keselamatan** (admin sahaja).

- Setiap orang boleh menghidupkan 2FA di halaman Akaun dengan mana-mana app authenticator, dan menyimpan 10 kod pemulihan. Log masuk dengan passkey sudah dikira dua langkah.
- Admin boleh mewajibkannya untuk semua staff. Sesiapa yang belum ada hanya boleh menyediakannya, dan tidak nampak data syarikat sehingga siap. Tetamu dan kunci API tidak terlibat.
- Kalau phone staff hilang, admin boleh buang 2FA mereka di tab yang sama. Kalau orang itu juga ahli syarikat lain, dia perlu guna kod pemulihan sendiri.
- Log audit merekod siapa ubah akses dan tetapan, dan siapa padam apa. Boleh ditapis dan dimuat turun sebagai Excel. Rekod disimpan setahun.
- Senarai perkara yang direkod ada dalam `server/audit.ts`. Ujian gagal kalau laluan baru yang mengubah sesuatu tidak direkod atau tidak disenaraikan sebagai kerja harian.

## Sync kalendar

Butang **Sync kalendar** di halaman Jadual, atau di halaman Akaun. Setiap orang buat link sendiri untuk Google Calendar, Outlook atau kalendar phone.

- Pilih kerja sendiri, satu project atau semua kerja, dan sama ada cuti serta kerja siap turut dimasukkan.
- Sehala: tarikh dalam Selaras masuk ke kalendar, bukan sebaliknya.
- Link ialah kuncinya, jadi ia dipaparkan sekali dan hanya hash disimpan. Akses pemilik disemak setiap kali kalendar membacanya.
- Google dan Outlook membaca dari server mereka, jadi `APP_URL` mesti boleh dicapai dari internet.

## Import dan export

Menu tiga titik pada project, **Import kerja**. Fail dibaca dalam browser; hanya kerja yang dipadankan dihantar ke server.

- Terus dari Jira Cloud, Trello atau Asana dengan token anda sendiri, atau fail JSON dari Trello. Server membaca kerja sekali sahaja, dan token tidak disimpan. Jira Server dan Data Center: guna fail export.
- Dari sistem itu, yang masuk ialah tajuk, penerangan, status, penerima, tarikh, label, subtask dan senarai semak. Komen masuk dari Jira dan Trello dengan nama penulis asal. Lampiran tidak dibawa; pautan ke kerja asal ada dalam penerangan.
- Status yang tiada boleh dipadankan dengan status sedia ada, atau dicipta (admin dan ketua project).
- Import .xlsx, .csv atau teks yang ditampal, sehingga 2,000 kerja sekali. Semua masuk atau tiada langsung, dan boleh dibatalkan dalam 24 jam.
- Hanya admin dan ketua project boleh cipta field atau pilihan baru melalui import. Untuk staff, project yang ada aliran kelulusan sentiasa bermula di status pertama.
- Automation tidak dijalankan. Setiap penerima dapat satu alert ringkas, dan kerja yang memang sudah lewat semasa import tidak dihantar alert lewat.
- Export mengikut tapisan yang sedang dipakai. Halaman Cari mengeksport sehingga 5,000 kerja merentas project.

## Backup

Di Tetapan, tab **Backup** (admin sahaja). Satu butang memuat turun satu fail ZIP:

- Satu folder untuk setiap project: kerja, komen, masa dan sejarah dalam Excel, dokumen sebagai HTML, dan semua lampiran ikut kod kerja.
- Ahli, cuti dan log audit dalam Excel, serta semua data dalam JSON untuk dipindahkan ke sistem lain.
- Password, kunci API, token sambungan dan nombor phone tidak disertakan. Fail yang mengandungi virus ditinggalkan dan disenaraikan.
- Setiap backup direkod dalam log audit, dan admin lain diberitahu. Backup boleh diambil walaupun pelan sudah tamat.
- ZIP ini ialah salinan untuk syarikat, bukan untuk memulihkan server. Untuk server, backup database dengan `pg_dump` dan salin folder `FILES_DIR`.
- Lajur yang disertakan ditulis dalam `server/backup.ts`. Ujian gagal kalau jadual baru tidak dimasukkan atau ditinggalkan dengan sengaja.

## Pelan dan bayaran

Bayaran ditutup secara asal, jadi semua syarikat boleh guna Selaras tanpa had. Buka hanya kalau anda menjualnya kepada syarikat lain.

1. Isi `PLATFORM_ADMINS` dengan email anda, tetapkan `APP_URL` (HTTPS) dan `SECRET_KEY`, kemudian mulakan semula server. Email itu mesti sudah disahkan melalui PIN, Google atau reset password.
2. Buka **Urus platform**, tab **Cara bayar**, dan sambungkan yang anda guna: Billplz, Bayarcash, senangPay, SecurePay, pindahan bank atau link bayaran sendiri. Mulakan dengan mod ujian; ia hanya nampak pada akaun pemilik.
3. Semak harga dan had di tab **Pelan**, kemudian hidupkan suis bayaran. Semua syarikat sedia ada boleh guna setiap modul selama 30 hari.

- Tujuh modul boleh dikunci: jejak masa, laporan sprint, versi, kerja berulang, WhatsApp dan Telegram, GitHub dan GitLab, serta API dan webhook. Pilih modul bagi setiap pelan di tab **Pelan**. Papan, jadual, import dan export sentiasa terbuka.
- Modul yang berkunci tetap nampak. Admin boleh menaik taraf pelan atau melanggan modul itu sahaja, dan ahli boleh meminta admin. Kalau pelan baru sudah merangkumi modul yang dilanggan, bakinya menjadi hari tambahan.
- Modul yang tamat ada 7 hari lagi sebelum berkunci. Data lama kekal dan muncul semula bila modul dibuka.
- Harga tetap bagi setiap pelan, bukan bagi setiap orang. Bayaran dibuat di hadapan untuk sebulan atau setahun, tanpa potongan automatik.
- Admin syarikat diingatkan 7 hari dan sehari sebelum tamat. Selepas tamat ada 7 hari lagi. Lepas itu syarikat kembali ke pelan percuma, dan hanya boleh membaca kalau ahlinya melebihi had percuma. Tiada data dipadam.
- Bayaran hanya dikira selepas tandatangan penyedia dan jumlahnya disemak. Jumlah yang kurang masuk ke senarai **Perlu disahkan**.
- senangPay menggunakan platform barunya (DOKU). Tampal `<APP_URL>/api/pay/senangpay` di Settings, Webhook dalam papan pemukanya. Akaun lama yang belum berpindah tidak disokong.
- Resit bukan invois cukai atau e-Invois.

Link bayaran sendiri boleh disahkan dengan tangan, atau oleh sistem anda melalui `POST <APP_URL>/api/pay/link`:

```json
{ "ref": "SLK…", "status": "paid", "amount": 59.00, "id": "nombor transaksi anda" }
```

Tandatangani dengan kunci dalam tetapan link itu, ikut format [Standard Webhooks](https://www.standardwebhooks.com) (`webhook-id`, `webhook-timestamp`, `webhook-signature`).

Tab **Pelanggan** menyenaraikan semua syarikat dengan pelan, bilangan ahli dan ruang fail. Dari situ pemilik boleh melanjutkan tempoh, menukar pelan, memberi guna tanpa had, atau menggantung akaun. Syarikat yang digantung tidak boleh dibuka oleh ahlinya, API serta alert berhenti, dan data kekal. Pemilik tidak nampak project atau kerja syarikat lain, dan setiap tindakan direkod.

## Semakan virus

Lampiran disemak dengan [ClamAV](https://www.clamav.net) pada server anda sendiri, jadi fail tidak dihantar ke pihak luar. Pada Ubuntu atau Debian:

```sh
sudo apt install clamav-daemon clamav-freshclam

# Had saiz mesti melebihi MAX_FILE_MB. Tetapan kedua mengelakkan RAM berganda semasa senarai virus dikemas kini.
sudo sed -i '/^StreamMaxLength/d; /^ConcurrentDatabaseReload/d' /etc/clamav/clamd.conf
printf 'StreamMaxLength 60M\nConcurrentDatabaseReload no\n' | sudo tee -a /etc/clamav/clamd.conf

sudo systemctl enable --now clamav-freshclam   # muat turun senarai virus, tunggu siap
sudo systemctl enable clamav-daemon && sudo systemctl restart clamav-daemon
```

Kemudian isi `CLAMAV=/var/run/clamav/clamd.ctl` dalam `.env` dan mulakan semula Selaras. Statusnya ada di **Urus platform**, tab **Pelan**.

- ClamAV menggunakan lebih kurang 1 GB RAM (diukur dengan ClamAV 1.5.5 dan senarai virus Disember 2026). Tanpa `ConcurrentDatabaseReload no`, ia boleh berganda semasa kemas kini. ClamAV sendiri mengesyorkan server dengan 3 hingga 4 GB RAM.
- Fail bervirus ditolak semasa dimuat naik, dan admin syarikat diberitahu.
- Kalau ClamAV tidak menjawab, fail baru disimpan tetapi tidak boleh dibuka sehingga ia disemak. Pemilik diberitahu selepas 10 minit.
- Fail lama disemak di belakang selepas ClamAV dihidupkan. Yang bervirus dikunci, bukan dibuang.
- Tiada antivirus yang mengesan semua virus. Fail ZIP berkata laluan tidak dapat diperiksa.
- ClamAV pada server lain: guna `CLAMAV=alamat:3310`. Sambungan itu tidak disulitkan, jadi guna dalam rangkaian dalaman sahaja.

## Akses

- Project private hanya boleh dilihat admin syarikat, ketua project dan orang terpilih.
- Pemohon melalui borang hanya nampak status dan lampiran yang dia sendiri hantar.
- Link reset daripada admin tidak boleh dibuat untuk orang yang juga ahli syarikat lain; dia perlu guna Lupa password melalui email.
- Kelulusan boleh dibuat oleh pelulus yang ditetapkan (atau ketua project) dan admin syarikat.

## Belum ada

Had cubaan login yang dikongsi antara beberapa server.
