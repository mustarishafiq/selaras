import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { openDb } from './db.ts'
import { createApp } from './app.ts'
import { runAlerts } from './alerts.ts'

const db = await openDb()
const app = createApp(db)
app.use('*', serveStatic({ root: './web/dist' }))
app.get('*', serveStatic({ path: './web/dist/index.html' }))
const alerts = () => runAlerts(db).catch(e => console.error('Alert gagal:', e))
await alerts()
setInterval(alerts, 10 * 60_000)
const port = +(process.env.PORT ?? 8787)
const server = serve({ fetch: app.fetch, port }, () => console.log(`Selaras berjalan di http://localhost:${port}`))
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.close(); db.close().finally(() => process.exit(0)) })
