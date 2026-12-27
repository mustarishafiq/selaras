import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { openDb } from './db.ts'
import { createApp } from './app.ts'
import { runAlerts } from './alerts.ts'
import { sweepDocs } from './docs.ts'
import { sweepAudit } from './audit.ts'
import { runTimed } from './rules.ts'
import { runRepeats } from './repeats.ts'
import { createMail, smtp } from './mail.ts'
import { createWa } from './wa.ts'
import { createTg } from './tg.ts'
import { createPush } from './push.ts'
import { createHooks } from './webhooks.ts'
import { createBilling } from './billing.ts'
import { store } from './files.ts'
import { createScan } from './scan.ts'
import { googleEnv } from './auth.ts'

const out = smtp(), db = await openDb(), mail = createMail(db, out?.send ?? null, out?.url ?? process.env.APP_URL), wa = createWa(db), tg = createTg(db), hooks = createHooks(db), push = createPush(db), files = store(), billing = createBilling(db), scan = createScan(db, files)
const app = createApp(db, { mail, files, scan, wa, tg, hooks, push, billing, google: googleEnv() })
// Fail dalam /assets ada hash pada namanya, jadi ia tidak pernah berubah. Yang lain mesti disemak setiap kali.
app.use('*', async (c, next) => { await next(); if (!c.req.path.startsWith('/api/')) c.header('cache-control', c.req.path.startsWith('/assets/') && c.res.ok ? 'public, max-age=31536000, immutable' : 'no-cache') })
app.use('*', serveStatic({ root: './web/dist' }))
app.get('/assets/*', c => c.text('Tidak dijumpai', 404))
app.get('*', serveStatic({ path: './web/dist/index.html' }))
const alerts = async () => { await runRepeats(db).catch(e => console.error('Kerja berulang gagal:', e)); await runTimed(db).catch(e => console.error('Automation gagal:', e)); await runAlerts(db).catch(e => console.error('Alert gagal:', e)) }
await alerts()
const bills = () => billing.tick().catch(e => console.error('Semakan bayaran gagal:', e)); bills(); setInterval(bills, 5 * 60_000)
setInterval(alerts, 10 * 60_000)
setInterval(() => sweepAudit(db).catch(e => console.error('Bersih log audit gagal:', e)), 6 * 3600_000)
setInterval(() => mail.tick().catch(e => console.error('Email gagal:', e)), 10_000)
setInterval(() => wa.tick().catch(e => console.error('WhatsApp gagal:', e)), 10_000)
setInterval(() => tg.tick().catch(e => console.error('Telegram gagal:', e)), 10_000)
setInterval(() => push.tick().catch(e => console.error('Push gagal:', e)), 5000)
setInterval(() => tg.poll().catch(e => console.error('Telegram gagal:', e)), 3000)
setInterval(() => hooks.tick().catch(e => console.error('Webhook gagal:', e)), 3000)
setInterval(() => sweepDocs(db).then(() => files.sweep(db)).catch(e => console.error('Buang fail gagal:', e)), 60_000)
setInterval(() => scan.tick().catch(e => console.error('Semakan virus gagal:', e)), 20_000)
const port = +(process.env.PORT ?? 8787)
const server = serve({ fetch: app.fetch, port }, () => console.log(`Selaras berjalan di http://localhost:${port} (email ${mail.on ? 'hidup' : 'belum disediakan'})`))
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.close(); db.close().finally(() => process.exit(0)) })
