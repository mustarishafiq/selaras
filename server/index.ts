import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { openDb } from './db.ts'
import { createApp } from './app.ts'
import { runAlerts } from './alerts.ts'
import { runRepeats } from './repeats.ts'
import { createMail, smtp } from './mail.ts'
import { createWa } from './wa.ts'
import { createTg } from './tg.ts'
import { createHooks } from './webhooks.ts'
import { store } from './files.ts'
import { googleEnv } from './auth.ts'

const out = smtp(), db = await openDb(), mail = createMail(db, out?.send ?? null, out?.url ?? process.env.APP_URL), wa = createWa(db), tg = createTg(db), hooks = createHooks(db), files = store()
const app = createApp(db, { mail, files, wa, tg, hooks, google: googleEnv() })
app.use('*', serveStatic({ root: './web/dist' }))
app.get('*', serveStatic({ path: './web/dist/index.html' }))
const alerts = async () => { await runRepeats(db).catch(e => console.error('Kerja berulang gagal:', e)); await runAlerts(db).catch(e => console.error('Alert gagal:', e)) }
await alerts()
setInterval(alerts, 10 * 60_000)
setInterval(() => mail.tick().catch(e => console.error('Email gagal:', e)), 10_000)
setInterval(() => wa.tick().catch(e => console.error('WhatsApp gagal:', e)), 10_000)
setInterval(() => tg.tick().catch(e => console.error('Telegram gagal:', e)), 10_000)
setInterval(() => tg.poll().catch(e => console.error('Telegram gagal:', e)), 3000)
setInterval(() => hooks.tick().catch(e => console.error('Webhook gagal:', e)), 3000)
setInterval(() => files.sweep(db).catch(e => console.error('Buang fail gagal:', e)), 60_000)
const port = +(process.env.PORT ?? 8787)
const server = serve({ fetch: app.fetch, port }, () => console.log(`Selaras berjalan di http://localhost:${port} (email ${mail.on ? 'hidup' : 'belum disediakan'})`))
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.close(); db.close().finally(() => process.exit(0)) })
