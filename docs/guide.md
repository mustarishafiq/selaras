# Selaras guide

**Set up:** [Configuration](#configuration) · [Virus scanning](#virus-scanning) · [Plans and payments](#plans-and-payments) · [Code layout](#code-layout)<br>
**Work:** [Getting started](#getting-started) · [Dashboards](#dashboards) · [Automation](#automation) · [Docs](#docs) · [AI assistant](#ai-assistant) · [Repeating tasks](#repeating-tasks) · [Saved filters](#saved-filters) · [Sprint reports](#sprint-reports) · [Releases](#releases-and-release-notes) · [Time tracking](#time-tracking)<br>
**Connect:** [Alerts](#whatsapp-telegram-and-email-alerts) · [Phone app](#phone-app-and-notifications) · [Git](#github-gitlab-and-bitbucket) · [API and webhooks](#api-and-webhooks) · [Calendar sync](#calendar-sync) · [Import and export](#import-and-export)<br>
**Protect:** [Sign-in](#sign-in) · [Access](#access) · [Guests](#guest-access) · [Two-step sign-in and audit log](#security-two-step-sign-in-and-audit-log) · [Backup](#backup)

## Configuration

Copy `.env.example` to `.env` and fill in what you need. An admin can then choose **Send a test email** in Settings > Email.

| Variable | Use |
|---|---|
| `DATABASE_URL` | PostgreSQL connection. Without it, data is kept in `.data/pg` (PGlite) |
| `COOKIE_SECURE=1` | Required when you use HTTPS |
| `PORT` | Default 8787 |
| `APP_TZ` | Default `Asia/Kuala_Lumpur` |
| `SMTP_URL`, `MAIL_FROM`, `APP_URL` | Email. All three must be set together |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Needs `APP_URL`; the redirect URI is `<APP_URL>/api/auth/google/callback` |
| `SECRET_KEY` | Locks connection tokens, SMTP passwords and company AI keys in the database. Use long random text and keep a copy: if it is lost or changed, they must all be entered again |
| `AI_KEY` | Key for the AI assistant (Claude Console or OpenRouter). Without it, each company connects its own |
| `AI_MODEL`, `AI_LIMIT` | Model for `AI_KEY` (`opus`, `sonnet` or `haiku`, default `opus`) and the monthly US$ limit for each company (default 5) |
| `ALLOW_PRIVATE_SMTP=1` | Let companies use SMTP servers on the internal network. Do not turn on for SaaS |
| `ALLOW_PRIVATE_WEBHOOKS=1` | Allow webhooks to `http://` and the internal network. Do not turn on for SaaS |
| `META_GRAPH_VERSION` | Meta Graph API version, default `v26.0` |
| `PLATFORM_ADMINS` | Platform owners, only if you [sell plans](#plans-and-payments) |
| `FILES_DIR` | Attachments folder, default `.data/files` |
| `CLAMAV` | ClamAV address for [virus scanning](#virus-scanning), such as `/var/run/clamav/clamd.ctl`. Empty means no scanning |
| `MAX_FILE_MB`, `ORG_STORAGE_GB` | Limits for each file (25) and each company (5) |

**Server backup:** keep the database and `FILES_DIR` together. The folder must be on a permanent disk, and shared if you run more than one server.

## Getting started

The admin of a new company goes straight to a setup guide: choose teams, write the first tasks, and invite people. Each team gets its own project from its template. The guide can be skipped, and follows the language that person chose.

After that, **Getting started** appears in My work. Admins, staff and view-only accounts get different steps. Progress is worked out from real data, and each person can close their own list. Members from before this feature do not see it.

## Sign-in

- **Email PIN:** 6 digits, valid for 10 minutes, 5 attempts, single use, and only in the browser that asked for it. Needs email.
- **Google** through OpenID Connect. Addresses outside gmail.com and Google Workspace must first be connected on the account page.
- **Passkeys** are tied to the `APP_URL` domain and need HTTPS (except on `localhost`).
- **Passwords** still work.
- Sign-in methods can only be added or removed within 15 minutes of signing in.
- When the owner of an email address first verifies it (PIN, Google or a reset link), any password, passkey and session made before that is removed. This stops someone else from registering first with their address.

## Dashboards

**Monitor** starts with a default board. Choose **Customise** to drag, add, change or remove cards; your first save becomes your own board. Each person can have 10 boards, and any board can be shared with the company.

- Eight kinds of card: count, task list, task status, created and finished, workload, project health, needs attention, and active sprint.
- Counts and lists use a quick filter or a saved one. The filter is copied into the card, so changing the original does not change the card.
- A shared board only shows tasks that the person viewing it can already see.
- Boards update every minute, and have a **Full screen** mode for an office TV.

## Automation

In a project's settings, under **Automation**. Each automation has one trigger (When), optional conditions (If), and up to five actions (Do this).

- Triggers: new task, status changed, all subtasks done, blocked, approval rejected, due soon, and overdue.
- Conditions: type, priority, assignee, or the value of any custom field.
- Actions: tell someone, create a task (a subtask, in this project or in another), change the status, assign, change the priority, set a due date, write a comment.
- Automation cannot approve. If the new status needs approval, the task is sent to the approver.
- Tasks in other projects use the access of whoever last saved the automation, checked each time it runs. Required fields there can be filled in later.
- An automation that creates tasks runs only once for each original change, so two projects cannot keep creating tasks for each other.
- A failed action does not undo the person's change. The reason is in **Run history** (kept for 180 days).
- Importing from a file does not run automation.

## Docs

The **Docs** tab in each project holds meeting notes, SOPs, decisions and guides. It can be turned off in the project's settings.

- Pages nest up to 4 levels, and start from a sample or blank.
- **Turn into task** makes tasks from selected lines or text. Their status stays current on the page, and each task lists the documents that mention it.
- Access is the same as the project. Members can edit and viewers can only read. Checklists can be ticked without opening the editor.
- One person edits at a time. Others can take over, and clashing text can be saved as a copy.
- Pages save as you type and keep their last 60 versions. Saves by the same person within 15 minutes count as one version.
- Images (PNG, JPG, GIF, WebP) count towards company storage and are scanned for viruses too.
- Deleted pages can be restored for 30 days. For a PDF, use **Print or save PDF**.

## AI assistant

Choose **AI assistant** in a project (on a phone, in the three-dot menu), then:

- **Plan work:** write "organise a dinner next month for 80 people" and get tasks with dates, order and people. Weekends and public holidays are avoided.
- **Meeting notes:** paste them, or choose **Turn into tasks** in a document's menu. Each task shows the sentence it came from.

You review the draft first. Titles, people and dates can be changed, and tasks you do not need can be left out. Nothing enters the project until you choose **Add**. Drafts are kept for 7 days and only their author sees them.

An admin connects a key in **Settings > AI assistant**, picks a model and sets a monthly limit. That page also shows the cost for each person. Costs are estimates from the provider's prices; the real bill comes from the provider. In our tests, one draft cost about US$0.03 to 0.06 (Opus), US$0.01 to 0.03 (Sonnet) and under US$0.002 (Haiku).

What is sent to Claude: the text you write, member names, and that project's task titles. Comments, files and other projects are not sent. Claude Opus 5.6 requires 30-day data retention on the Anthropic account; accounts with zero data retention need another model. With a Claude Console key, a request declined by the model's safety checks is retried on another model automatically.

## Repeating tasks

In the project's three-dot menu, or the "Repeat" row in a task. Checked every 10 minutes along with alerts.

- Daily, weekly (choose the days), monthly and yearly: a fixed date, the last day, or for example the first Monday. When a date falls on a day off, it can stay, move earlier, move later or be skipped.
- `{month}`, `{year}` and `{date}` in the title are replaced for each occurrence.
- If the server was off for a while, only the latest occurrence is created. If a schedule cannot run (for example, a new required field), it is paused and its creator and the project lead are told.

## Saved filters

**Find tasks** filters by project, person, date, state and priority, each with several choices. A filter can be saved with a name and colour, shown in the menu, or shared with the company.

- Counts and lists always follow the access of the person viewing them, including for shared filters.
- "Me" in a shared filter means whoever opens it.
- The creator and admins can change or delete a shared filter. Each person can have 50.

## Sprint reports

The Sprint view has two parts: Plan and Report. The report shows the burndown (actual against plan), tasks added or removed after the start, and the velocity of the last six sprints with an estimate of when the backlog will run out.

- Measured by number of tasks, story points or time estimates. Units without data are not shown.
- The planned line follows working days and company days off.
- Every change is recorded by the `sprint_track` database trigger, so imports, bulk actions and deletions count. For sprints that began before this feature, history is estimated from start and completion dates.
- When a sprint is closed, unfinished tasks can move to the next sprint or return to the backlog.

## Releases and release notes

The release view groups work that goes out together. Turn it on in the project's settings, under Views (the IT template turns it on).

- A task can be in one release. Choose it in the task panel, add many at once, or import it from a column.
- On release, notes are generated from the finished tasks by type, and can be edited. Unfinished tasks move to another release.
- A published release is locked until it is reopened. People who worked on or requested its tasks get one alert.

## GitHub, GitLab and Bitbucket

In the project's settings, under **Repo**. Choose a platform, then paste the address and secret you are given into that repo's webhook settings. The panel shows the steps and tells you when the first message arrives. A project can connect 20 repos, across platforms.

- Write a task code (such as `WEB-12`) in a branch name or pull request title to move the task. A code in a commit message only shows that commit on the task.
- By default, opening a pull request moves the task to the review status (if there is one), and merging moves it to done. Each project can change this. Drafts do not move tasks.
- If a task has several pull requests, it moves to done once all are finished and at least one is merged.
- Tasks only move forward. Approval is still required, and moves that are not allowed are only noted in the history.
- Selaras gets no access to the repo. Webhook messages contain branch names, titles, commit messages and author names; only those that mention a task code are stored.
- `APP_URL` must be the server's public address so the platform can reach it. Bitbucket Cloud is supported; Bitbucket Data Center is not yet.

## WhatsApp, Telegram and email alerts

**Settings** (admins only) has a tab for each channel. Each person then chooses an alert level for each channel in their account: important only, all, or none.

- **WhatsApp:** connect a **Wabot** account (Instance ID and Access Token) or Meta's **WhatsApp Cloud API** (Phone number ID and a permanent token). Each person enters their own number and verifies it by opening the link sent to them on WhatsApp. Official numbers (Cloud API, or Official on Wabot) need a template approved by Meta; the Settings page provides the text. Ordinary Wabot numbers send text directly.
- **Telegram:** create one bot for the company with BotFather and paste its token. Each person presses Start once. There is no template and no webhook: the bot is only read while someone is connecting. It cannot be shared with another system.
- **Email:** use the server's email (`SMTP_URL`), or the company's own (Gmail with an app password, or SMTP on port 465, 587 or 2525 with TLS). Company email is used for alerts and invitations. PINs, password resets and security notices always use the server's email. If company email fails, alerts go back to the server's.

For all channels:

- Alerts wait 3 minutes and are combined into one message, at most every 15 minutes. Nothing is sent between 10 pm and 7 am, and alerts already read are not sent.
- On WhatsApp and Telegram, a message that may or may not have arrived is not repeated, so nobody gets it twice.
- A rejected token or password stops that channel and alerts the admins.
- `APP_URL` is required. Set `SECRET_KEY` so tokens and passwords are stored locked; without it they are stored as plain text in the database.

## Phone app and notifications

Selaras is a PWA. It installs from the browser (Android, iPhone, Windows and Mac) without an app store. The steps are in the app under **Selaras on your phone**.

- **HTTPS is required.** Browsers do not allow installation or notifications on `http://`, except on `localhost`.
- Web Push (VAPID) keys are created automatically and kept in the database, so there is no extra account to set up. The server must be able to reach the internet (`fcm.googleapis.com`, `web.push.apple.com`, `updates.push.services.mozilla.com` and `*.notify.windows.com`).
- Each person turns on alerts for each device in their account. On iPhone, Selaras must be installed first (iOS 16.4 or later).
- A device is tied to its session. Signing out, changing the password or being removed from the company also stops its alerts.
- Alerts are sent about 15 seconds after a change, combined, and quiet from 10 pm to 7 am. Their content is encrypted from the Selaras server to the device.
- The service worker (`web/sw.js`) stores only the app shell. Task data is not kept on the device, so tasks cannot be opened offline.
- On Android, the **Share** menu in other apps can send text or a link straight to Selaras as a new task.

## Time tracking

Each task can have a time estimate. People record actual time with a timer, with **Log time**, or directly in the weekly sheet on the Time page.

- Type `1h 30m`, `45m`, `1:30` or `1.5` (a plain number means hours).
- Each person has one timer. Starting it on another task records the old one first. A forgotten timer triggers an alert after 10 hours.
- Each project has a Time view: estimates against actuals, time by person and period, and an Excel download. Turn it on or off in the project's settings.
- Time on a task is visible to anyone who can see the task. Team summaries are only for admins (all projects) and leads (their own projects).
- People can only change their own records. Admins and leads can delete. The limit is 24 hours a day for each person.

## Guest access

For clients or vendors outside the company. An admin or project lead invites them in the project's settings, under **Access**.

- Guests only see the projects they were invited to, even when other projects are open to the whole company.
- They can view tasks, comment and attach files. They cannot change tasks or be assigned.
- Comments, files and custom fields start as **Team only**. Choose which ones guests see too.
- Time, history, docs, reports, sprints, releases, code, blocked reasons and staff emails are not sent to guests.
- Guests do not count towards the plan. The limit is 100 guests for each company.
- The API routes open to guests are listed one by one in `server/guests.ts`. New routes are closed to them until added there.

## Security: two-step sign-in and audit log

In Settings, on the **Security** tab (admins only).

- Anyone can turn on two-step sign-in from their account page with any authenticator app, and save 10 recovery codes. Signing in with a passkey already counts as two steps.
- Admins can require it for all staff. Anyone without it can only set it up, and sees no company data until they do. Guests and API keys are not affected.
- If someone loses their phone, an admin can remove their two-step sign-in on the same tab. If that person also belongs to another company, they must use a recovery code.
- The audit log records who changed access and settings, and who deleted what. It can be filtered and downloaded as Excel. Records are kept for a year.
- What gets recorded is listed in `server/audit.ts`. Tests fail if a new route that changes something is neither recorded nor listed as daily work.

## Calendar sync

The **Sync calendar** button is on the Schedule page and the account page. Each person creates their own link for Google Calendar, Outlook or a phone calendar.

- Choose your own tasks, one project or everything, and whether to include days off and finished tasks.
- It is one way: dates in Selaras appear in the calendar, not the reverse.
- The link is the key, so it is shown once and only its hash is stored. The owner's access is checked every time a calendar reads it.
- Google and Outlook read from their own servers, so `APP_URL` must be reachable from the internet.

## Import and export

Choose **Import work** in the project's three-dot menu. Files are read in the browser; only the matched tasks are sent to the server.

- Directly from Jira Cloud, Trello or Asana with your own token, or a JSON file from Trello. The server reads the tasks once and does not store the token. For Jira Server and Data Center, use an export file.
- From those systems, it brings in the title, description, status, assignee, dates, labels, subtasks and checklists. Comments come from Jira and Trello with their original author's name. Attachments are not copied; the description links to the original task.
- Statuses that do not exist can be matched to existing ones, or created (admins and project leads).
- Import .xlsx, .csv or pasted text, up to 2,000 tasks at a time. Either everything goes in or nothing does, and it can be undone within 24 hours.
- Only admins and project leads can create new fields or options by importing. For staff, projects with an approval flow always start at the first status.
- Automation does not run. Each assignee gets one short alert, and tasks already late when imported do not send late alerts.
- Export follows the filter in use. The Find page exports up to 5,000 tasks across projects.

## Backup

In Settings, on the **Backup** tab (admins only). One button downloads one ZIP file:

- A folder for each project: tasks, comments, time and history in Excel, documents as HTML, and every attachment by task code.
- Members, days off and the audit log in Excel, plus all data as JSON for moving to another system.
- Passwords, API keys, connection tokens and phone numbers are left out. Files with viruses are skipped and listed.
- Every backup is recorded in the audit log, and other admins are told. Backups work even after a plan ends.
- The ZIP is a copy for the company, not a way to restore a server. For the server, back up the database with `pg_dump` and copy `FILES_DIR`.
- The columns included are written in `server/backup.ts`. Tests fail if a new table is neither included nor deliberately left out.

## Plans and payments

Payments are off by default, so every company can use Selaras without limits. Turn them on only if you sell it to other companies.

1. Set `PLATFORM_ADMINS` to your email address, set `APP_URL` (HTTPS) and `SECRET_KEY`, then restart the server. The address must already be verified by PIN, Google or a password reset.
2. Open **Manage platform**, the **Payment methods** tab, and connect what you use: Billplz, Bayarcash, senangPay, SecurePay, bank transfer or your own payment link. Start in test mode; only the owner's account sees it.
3. Check the prices and limits on the plans tab, then turn payments on. Every existing company can use all modules for 30 days.

- Eight modules can be locked: time tracking, sprint reports, releases, repeating tasks, WhatsApp and Telegram, GitHub and GitLab, API and webhooks, and the AI assistant. Choose the modules for each plan. Boards, schedules, import and export are always open.
- Locked modules stay visible. Admins can upgrade the plan or subscribe to a single module, and members can ask their admin. If a new plan already includes a subscribed module, the remaining value becomes extra days.
- An expired module has 7 more days before it locks. Old data stays, and comes back when the module is unlocked.
- Prices are fixed for each plan, not for each person. Payment is made in advance for a month or a year, with no automatic charge.
- Company admins are reminded 7 days and 1 day before the end. After that there are 7 more days. The company then returns to the free plan, and becomes read-only if it has more members than the free limit. No data is deleted.
- A payment only counts after the provider's signature and the amount are checked. Short payments go to the **Needs confirming** list.
- senangPay uses its new platform (DOKU). Paste `<APP_URL>/api/pay/senangpay` under Settings, Webhook in its dashboard. Old accounts that have not moved are not supported.
- Receipts are not tax invoices or e-Invoices.

Your own payment link can be confirmed by hand, or by your system through `POST <APP_URL>/api/pay/link`:

```json
{ "ref": "SLK…", "status": "paid", "amount": 59.00, "id": "your transaction number" }
```

Sign it with the key in that link's settings, in the [Standard Webhooks](https://www.standardwebhooks.com) format (`webhook-id`, `webhook-timestamp`, `webhook-signature`).

The **Customers** tab lists every company with its plan, member count and file storage. From there the owner can extend a period, change a plan, grant unlimited use, or suspend an account. Members cannot open a suspended company, its API and alerts stop, and its data stays. The owner does not see other companies' projects or tasks, and every action is recorded.

## Virus scanning

Attachments are scanned with [ClamAV](https://www.clamav.net) on your own server, so files are not sent to anyone else. On Ubuntu or Debian:

```sh
sudo apt install clamav-daemon clamav-freshclam

# The size limit must be above MAX_FILE_MB. The second setting stops RAM use doubling while the virus list updates.
sudo sed -i '/^StreamMaxLength/d; /^ConcurrentDatabaseReload/d' /etc/clamav/clamd.conf
printf 'StreamMaxLength 60M\nConcurrentDatabaseReload no\n' | sudo tee -a /etc/clamav/clamd.conf

sudo systemctl enable --now clamav-freshclam   # downloads the virus list, wait for it to finish
sudo systemctl enable clamav-daemon && sudo systemctl restart clamav-daemon
```

Then set `CLAMAV=/var/run/clamav/clamd.ctl` in `.env` and restart Selaras. Its state is shown in **Manage platform**, on the plans tab.

- ClamAV uses about 1 GB of RAM (measured with ClamAV 1.5.5 and the December 2026 virus list). Without `ConcurrentDatabaseReload no`, that can double during updates. ClamAV itself recommends a server with 3 to 4 GB.
- Infected files are rejected on upload, and the company's admins are told.
- If ClamAV does not answer, new files are stored but cannot be opened until they are scanned. The owner is told after 10 minutes.
- Existing files are scanned in the background once ClamAV is on. Infected ones are locked, not deleted.
- No antivirus catches every virus. Password-protected ZIP files cannot be checked.
- For ClamAV on another server, use `CLAMAV=address:3310`. That connection is not encrypted, so keep it on an internal network.

## API and webhooks

The full reference is in the app at `/dokumen-api`, with OpenAPI at `/api/v1/openapi.json`. Both are generated from `shared/api.ts`.

- **API keys** are created on the account page and act as their owner: project access, workflows and approvals are the same as in the app. A key can be read-only and can have an expiry date. Only its hash is stored. The limit is 120 requests a minute for each key.
- Admins decide who can use the API, and can delete any key, in **Settings > API**.
- **Webhooks** are added by admins in **Settings > Webhook**, where they choose events and projects. Changes are recorded by database triggers, so automation, repeating tasks and repos are sent too. File imports are not.
- Messages are signed in the Standard Webhooks format (`webhook-id`, `webhook-timestamp`, `webhook-signature`). Failed deliveries are retried 6 times over 21 hours. A webhook that fails for 3 days in a row is turned off and the admins are told. History is kept for 7 days.
- Addresses must be public and `https://`. For an internal server, set `ALLOW_PRIVATE_WEBHOOKS=1`. Do not use it if outside companies share the server.

## Access

- Private projects are visible only to company admins, the project lead and the people chosen.
- People who submit a request form only see its status and the attachments they sent.
- An admin cannot create a reset link for someone who also belongs to another company; that person must use Forgot password by email.
- Approvals can be given by the chosen approver (or the project lead) and by company admins.
- Not built yet: sign-in attempt limits are counted on each server, not shared between several.

## Code layout

| Path | What is there |
|---|---|
| `server/app.ts` | API, access, workflows and approvals |
| `server/*.ts` | One file for each feature: `auth`, `alerts`, `mail`, `wa`, `tg`, `push`, `files`, `docs`, `ai`, `backup` and so on |
| `server/db.ts` | Database schema and triggers. It upgrades itself on start |
| `shared/templates.ts` | Team templates, with their default views and alerts |
| `shared/i18n.ts` | Translations |
| `shared/plan.ts`, `shared/holidays.ts` | Schedule arithmetic and federal holidays. Add each new year's list after the official announcement |
| `shared/api.ts` | Public API definition |
| `web/src` | Interface |
| `test` | Tests |

Run the tests with `npm test`, or against an empty PostgreSQL database with `TEST_DATABASE_URL=... npm test`.

Malay is the source language of the code: text is written as `T('teks')`, and tests fail if any of it has no English translation. English is what people see by default.
