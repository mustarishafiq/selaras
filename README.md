<div align="center">

<img src="web/public/icon.svg" alt="" width="72">

# Selaras

**Project management that every team can use, not only developers.**<br>
IT, marketing, finance, HR, support and operations, in one place. English and Bahasa Melayu.

<a href="https://ko-fi.com/mustarishafiq"><img src="docs/images/ko-fi.png" alt="Support on Ko-fi" width="160"></a>

![A tour of Selaras: moving a card, opening a task, filtering, rescheduling on the timeline, and planning an event with the AI assistant](docs/images/tour.gif)

[Watch the video in full quality](docs/images/tour.mp4). The wait for the AI draft is sped up.

</div>

## What it does

- **Fits each team.** Start from a template for IT, marketing, finance, HR, support or operations, then change the statuses, fields, views, approvals and automation without code.
- **Quick to update.** Drag cards, reschedule many tasks at once on the timeline, or fix a status from your phone.
- **Easy to monitor.** Build dashboards from eight kinds of card, share them, and show them full screen on the office TV.
- **Alerts only when they matter.** In the app, on your phone, or by email, WhatsApp and Telegram. They are combined, and quiet at night.
- **Dates that make sense.** Weekends, public holidays and linked tasks are all counted when dates move.
- **An AI assistant with a brake.** Write a plan or paste meeting notes and get tasks with dates and people. You review the draft before anything is added.

Also included: sprints with burndown and velocity, releases, time tracking, documents, repeating tasks, request forms, saved filters, guest access for clients, two-step sign-in, an audit log, calendar sync, a REST API and webhooks, links to GitHub, GitLab and Bitbucket, import from Jira, Trello, Asana and Excel, and a full backup in one ZIP.

## Screenshots

| Board | Schedule |
|---|---|
| ![Project board with cards grouped by status](docs/images/board.webp) | ![Schedule showing each person's tasks across several weeks](docs/images/schedule.webp) |
| **AI assistant** | **Monitor** |
| ![AI assistant draft with tasks, people and dates to review](docs/images/ai.webp) | ![Dashboard with counts, workload and project health](docs/images/monitor.webp) |
| **Sprint report** | **Docs** |
| ![Sprint report with a burndown chart](docs/images/sprint.webp) | ![Meeting notes with live task links](docs/images/docs.webp) |

It works as an app on phones, from 320px wide.

<p align="center">
  <img src="docs/images/phone-work.webp" alt="My work on a phone" width="240">
  <img src="docs/images/phone-board.webp" alt="Project board on a phone" width="240">
  <img src="docs/images/phone-task.webp" alt="Task details on a phone" width="240">
</p>

## Quick start

You need Node 22.18 or later.

```sh
git clone https://github.com/mustarishafiq/selaras.git
cd selaras
npm install
npm run seed     # optional sample data, only on an empty database
npm run dev      # http://localhost:5173
```

Sign in with `aina@example.test` (admin) or `danial@example.test` (staff). The password is `demo12345`. For sample data in Malay, run `SEED_LANG=ms npm run seed`; the addresses then end in `@contoh.test`. Never seed a real server.

Without `DATABASE_URL`, data is kept in `.data/pg` with PGlite, so there is no database to install. For production, use PostgreSQL:

```sh
npm run build
DATABASE_URL=postgres://... COOKIE_SECURE=1 npm start
```

Copy `.env.example` to `.env` for email, sign-in and the other options. They are explained in the [guide](docs/guide.md#configuration).

## Language

English is the default. Anyone can switch to Bahasa Melayu on the sign-in page or from their account menu. The choice is saved to their account, and their emails and alerts follow it.

## Documentation

- [Guide](docs/guide.md): configuration, every feature, and how it behaves
- API reference: open `/dokumen-api` in the app, or `/api/v1/openapi.json`
- [Code layout and tests](docs/guide.md#code-layout)

## Support

If Selaras is useful to you, you can support its development on Ko-fi.

<a href="https://ko-fi.com/mustarishafiq"><img src="docs/images/ko-fi.png" alt="Support on Ko-fi" width="160"></a>

## License

Selaras is free software under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`).

You can use, change and share it, including at work. If you change it and let other people use it over a network, you must offer those people the source code of your version under the same license. The link is on the account page, set by `SOURCE` in `web/src/account.tsx`.

Copyright (C) 2026 mustarishafiq
