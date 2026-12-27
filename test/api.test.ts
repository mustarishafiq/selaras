import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, openDb, today, type DB } from '../server/db.ts'
import { createScan } from '../server/scan.ts'
import { DATA, LEFT, zipStream } from '../server/backup.ts'
import { recorded } from '../server/audit.ts'
import { totp } from '../server/two.ts'
import { createApp } from '../server/app.ts'
import { runAlerts } from '../server/alerts.ts'
import { runTimed } from '../server/rules.ts'
import { sweepDocs } from '../server/docs.ts'
import { fake, fakeLog } from './pull.fake.ts'
import { runRepeats } from '../server/repeats.ts'
import { createTg, type Tg } from '../server/tg.ts'
import { createWa, type Wa } from '../server/wa.ts'
import { createAi } from '../server/ai.ts'
import { fakeAi, type Mode } from './ai.fake.ts'
import { createMail, smtp, type Mail } from '../server/mail.ts'
import { createHooks, post as postOut, type Hooks } from '../server/webhooks.ts'
import { createPush, seal, type Push } from '../server/push.ts'
import { createDecipheriv, createECDH, createHmac, createPublicKey, hkdfSync, verify } from 'node:crypto'
import { createServer as web } from 'node:http'
import { API } from '../shared/api.ts'
import { store } from '../server/files.ts'
import { sign } from '../server/hooks.ts'
import { createBilling, type Billing } from '../server/billing.ts'
import { billplzSign, byName, dokuSign } from '../server/gateways.ts'
import { signed } from '../server/webhooks.ts'
import { createServer } from 'node:net'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let billing: Billing, paySay: (u: string, i: any) => Response = () => Response.json({}); const payLog: { url: string; body: string; auth: string }[] = []
let push: Push, pushSay: (u: string) => number = () => 201; const pushLog: { url: string; h: Record<string, string>; body: Buffer }[] = []
let hooks: Hooks, hookSay: (u: string) => number | Error = () => 200; const hookLog: { url: string; h: Record<string, string>; body: any; raw: string }[] = []
let tg: Tg, tgSay: (m: string, b: any) => Response = () => Response.json({}); const tgLog: { m: string; body: any }[] = []
let dialed: any[] = [], dialFail: any = null
let wa: Wa, waSay: (u: string) => Response = () => Response.json({}); const waLog: { url: string; body: any; auth?: string }[] = []
let db: DB, app: ReturnType<typeof createApp>
let mail: ReturnType<typeof createMail>, broken = false
const sent: Mail[] = [], dir = mkdtempSync(join(tmpdir(), 'sl-')), files = store(dir)
const client = () => {
  let cookie = ''
  return async (method: string, path: string, body?: unknown, want = 200) => {
    const r = await app.request('/api' + path, { method, headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost' }, body: body ? JSON.stringify(body) : undefined })
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]
    const j: any = await r.json(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(j)}`); return j
  }
}
const admin = client(), staff = client(), outsider = client()
let staffId = 0, adminId = 0
before(async () => {
  db = await openDb(process.env.TEST_DATABASE_URL, 'memory://'); mail = createMail(db, async m => { if (broken) throw new Error('smtp'); sent.push(m) }, 'https://kerja.test/', async c => ({ verify: async () => { dialed.push(c); if (dialFail) throw dialFail }, send: async m => { if (dialFail) throw dialFail; dialed.push({ ...m, from: c.sender }) } })); wa = createWa(db, { url: 'https://kerja.test/', call: async (u, i) => { waLog.push({ url: u, body: i.body ? JSON.parse(String(i.body)) : null, auth: (i.headers as any)?.authorization }); return waSay(u) } }); tg = createTg(db, { url: 'https://kerja.test/', call: async (u, i) => { const m = u.split('/').at(-1)!, body = JSON.parse(String(i.body)); tgLog.push({ m, body }); return tgSay(m, body) } }); hooks = createHooks(db, { url: 'https://kerja.test/', call: async (url, h, raw) => { const body = String(raw); hookLog.push({ url, h, body: JSON.parse(body), raw: body }); const r = hookSay(url); if (r instanceof Error) throw r; return { status: r, reply: 'jawab ' + r } } }); push = createPush(db, { url: 'https://kerja.test', call: async (url, h, body) => { pushLog.push({ url, h, body: body as Buffer }); return { status: pushSay(url), reply: '' } } }); billing = createBilling(db, { url: 'https://kerja.test/', call: async (url, i) => { payLog.push({ url, body: String(i.body ?? ''), auth: (i.headers as any).authorization }); return paySay(url, i) } }); app = createApp(db, { billing, mail, files, wa, tg, hooks, push, url: 'https://kerja.test/' })
  await admin('POST', '/auth/signup', { name: 'Admin', email: 'a@x.test', password: 'rahsia123', workspace: 'Satu' })
  const { token } = await admin('POST', '/invites', { email: 'b@x.test', role: 'member' })
  await staff('POST', `/invites/${token}/accept`, { name: 'Staff', password: 'rahsia123' })
  await client()('POST', `/invites/${token}/accept`, { name: 'Lagi', password: 'rahsia123' }, 404)
  await outsider('POST', '/auth/signup', { name: 'Luar', email: 'c@x.test', password: 'rahsia123', workspace: 'Dua' })
  staffId = (await staff('GET', '/me')).id; adminId = (await admin('GET', '/me')).id
})
const mk = async (template: string, key: string, visibility = 'org') => admin('GET', `/projects/${(await admin('POST', '/projects', { name: key, key, template, visibility, lang: 'ms' })).id}`)

test('syarikat lain tidak boleh capai data', async () => {
  const p = await mk('umum', 'ISO'), i = await admin('POST', `/projects/${p.id}/items`, { title: 'Rahsia' })
  await outsider('GET', `/projects/${p.id}`, undefined, 404); await outsider('GET', `/items/${i.id}`, undefined, 404); await outsider('PATCH', `/items/${i.id}`, { title: 'x' }, 404)
  assert.equal((await outsider('GET', '/search?q=Rahsia')).length, 0)
  await admin('PATCH', `/items/${i.id}`, { assignee_id: (await outsider('GET', '/me')).id }, 400)
})
test('project private: staff boleh hantar borang tapi tak nampak project', async () => {
  const p = await mk('finance', 'PRV', 'private')
  await staff('GET', `/projects/${p.id}`, undefined, 404)
  const { forms } = await staff('GET', '/requests'), f = forms.find((x: any) => x.id === p.id)
  await staff('POST', `/requests/${p.id}`, { title: 'Tol' }, 400)
  await staff('POST', `/requests/${p.id}`, { title: 'Tol', vals: { [f.fields[0].id]: 25.5 } })
  assert.equal((await staff('GET', '/requests')).mine[0].status_name, 'Tuntutan baru')
  assert.equal((await staff('GET', '/search?q=Tol')).length, 0)
  assert.ok((await admin('GET', '/notifications')).some((n: any) => n.kind === 'request'))
})
test('finance: tak boleh lompat, perlu kelulusan, pemohon tak boleh lulus sendiri', async () => {
  const p = await mk('finance', 'FIN', 'org'), [baru, semak, lulus, bayar] = p.statuses.map((s: any) => s.id), vals = { [p.fields[0].id]: 100 }
  const i = await staff('POST', `/projects/${p.id}/items`, { title: 'Hotel', vals })
  assert.equal(i.status_id, baru)
  await staff('PATCH', `/items/${i.id}`, { status_id: bayar }, 400); await staff('PATCH', `/items/${i.id}`, { status_id: semak })
  await staff('PATCH', `/items/${i.id}`, { status_id: bayar }, 400)
  const r = await staff('PATCH', `/items/${i.id}`, { status_id: lulus }); assert.equal(r.approval_requested, true); assert.equal(r.status_id, semak)
  const a = (await admin('GET', '/home')).approvals.find((x: any) => x.id === i.id)
  await staff('POST', `/approvals/${a.approval_id}/decide`, { approve: true }, 403); await admin('POST', `/approvals/${a.approval_id}/decide`, { approve: false }, 400)
  await admin('POST', `/approvals/${a.approval_id}/decide`, { approve: true })
  assert.equal((await staff('GET', `/items/${i.id}`)).status_id, lulus); await staff('PATCH', `/items/${i.id}`, { status_id: bayar })
  const own = await admin('POST', `/projects/${p.id}/items`, { title: 'Sendiri', vals }); await admin('PATCH', `/items/${own.id}`, { status_id: semak })
  await admin('PATCH', `/items/${own.id}`, { status_id: lulus }, 400)
})
test('marketing: idea tak boleh terus terbit tanpa kelulusan', async () => {
  const p = await mk('marketing', 'MKT'), i = await staff('POST', `/projects/${p.id}/items`, { title: 'Post' })
  await staff('PATCH', `/items/${i.id}`, { status_id: p.statuses[3].id }, 400)
})
test('alert: lewat, naik ke ketua, dan tak berulang', async () => {
  const p = await mk('umum', 'ALR'), d = today()
  const i = await admin('POST', `/projects/${p.id}/items`, { title: 'Lambat', due_date: addDays(d, -3), assignee_id: staffId })
  await admin('POST', `/projects/${p.id}/items`, { title: 'Esok', due_date: addDays(d, 1), assignee_id: staffId })
  await runAlerts(db); await runAlerts(db)
  const s = (await staff('GET', '/notifications')).map((n: any) => n.kind)
  assert.equal(s.filter((k: string) => k === 'overdue').length, 1); assert.equal(s.filter((k: string) => k === 'due_soon').length, 1)
  assert.equal((await admin('GET', '/notifications')).filter((n: any) => n.kind === 'escalate' && n.item_id === i.id).length, 1)
  await db.q(`UPDATE items SET status_id=$1, updated_at=now()-interval '6 days' WHERE id=$2`, [p.statuses[1].id, i.id])
  await db.q(`UPDATE activity SET created_at=now()-interval '1 day' WHERE item_id=$1`, [i.id]); await runAlerts(db)
  const k = (await staff('GET', '/notifications')).map((n: any) => n.kind); assert.ok(k.includes('stale')); assert.ok(k.includes('digest'))
  assert.equal((await admin('GET', '/projects')).find((x: any) => x.id === p.id).health, 'yellow')
})
const RULE = { name: '', event: 'created', status_id: null, days: 0, conds: [], acts: [] as any[] }
test('automation, field wajib dan mention', async () => {
  const p = await mk('umum', 'AUT')
  await admin('POST', `/projects/${p.id}/rules`, { ...RULE, acts: [{ kind: 'assign', who: staffId }] })
  await admin('POST', `/projects/${p.id}/rules`, { ...RULE, event: 'status', status_id: p.statuses[1].id, acts: [{ kind: 'due_in', days: 3 }] })
  await admin('POST', `/projects/${p.id}/fields`, { name: 'Kod', kind: 'text', options: [], required: true })
  await staff('POST', `/projects/${p.id}/fields`, { name: 'X', kind: 'text', options: [], required: false }, 403)
  await admin('POST', `/projects/${p.id}/items`, { title: 'A' }, 400)
  const f = (await admin('GET', `/projects/${p.id}`)).fields[0].id
  const i = await admin('POST', `/projects/${p.id}/items`, { title: 'A', vals: { [f]: 'K1' } }); assert.equal(i.assignee_id, staffId)
  assert.equal((await staff('PATCH', `/items/${i.id}`, { status_id: p.statuses[1].id })).due_date, addDays(today(), 3))
  await staff('POST', `/items/${i.id}/comments`, { body: 'Tolong semak', mentions: [adminId] })
  assert.ok((await admin('GET', '/notifications')).some((n: any) => n.kind === 'mention' && n.item_id === i.id))
})
test('sprint: satu aktif, kerja belum siap balik ke backlog', async () => {
  const p = await mk('it', 'SPR'); for (const n of ['S1', 'S2']) await admin('POST', `/projects/${p.id}/sprints`, { name: n, goal: '', start_date: null, end_date: null })
  const [a, b] = (await admin('GET', `/projects/${p.id}`)).sprints; const i = await admin('POST', `/projects/${p.id}/items`, { title: 'K', sprint_id: a.id })
  await admin('POST', `/projects/${p.id}/sprints/${a.id}/start`); await admin('POST', `/projects/${p.id}/sprints/${b.id}/start`, undefined, 409)
  await admin('POST', `/projects/${p.id}/sprints/${a.id}/close`); assert.equal((await admin('GET', `/items/${i.id}`)).sprint_id, null)
  await admin('GET', `/projects/${p.id}/report`); await admin('GET', '/card/load')
})
test('akses: viewer, admin terakhir, dan ahli dibuang', async () => {
  await admin('PATCH', `/members/${adminId}`, { role: 'member' }, 400)
  await admin('PATCH', `/members/${staffId}`, { role: 'viewer' })
  const p = await mk('umum', 'VWR'); await staff('POST', `/projects/${p.id}/items`, { title: 'x' }, 403)
  await admin('DELETE', `/members/${staffId}`); await staff('GET', '/me', undefined, 401)
})
test('jadual pukal: semua atau tiada, satu alert ringkas, ikut akses', async () => {
  const w = client(), { token } = await admin('POST', '/invites', { email: 'w@x.test', role: 'member' }); await w('POST', `/invites/${token}/accept`, { name: 'Wan', password: 'rahsia123' }); const wid = (await w('GET', '/me')).id
  const p = await mk('umum', 'BLK'), { ids } = await admin('POST', `/projects/${p.id}/items/bulk`, { items: ['A', 'B', 'C', 'D'].map(title => ({ title, assignee_id: wid, start_date: '2027-01-04', due_date: '2027-01-05' })) })
  assert.equal(ids.length, 4); assert.deepEqual((await w('GET', '/notifications')).map((n: any) => n.text), ['4 kerja baru ditugaskan kepada anda'])
  await w('POST', '/schedule', { changes: ids.map((id: number) => ({ id, start_date: '2027-02-01', due_date: '2027-02-02' })) })
  assert.equal((await admin('GET', `/items/${ids[3]}`)).due_date, '2027-02-02')
  await admin('POST', '/schedule', { changes: [{ id: ids[0], start_date: '2027-03-01', due_date: '2027-03-02' }, { id: ids[1], start_date: '2027-03-05', due_date: '2027-03-02' }] }, 400)
  assert.equal((await admin('GET', `/items/${ids[0]}`)).due_date, '2027-02-02')
  const hid = await mk('umum', 'HID', 'private'), h = await admin('POST', `/projects/${hid.id}/items`, { title: 'H' })
  await w('POST', '/schedule', { changes: [{ id: h.id, due_date: '2027-03-01' }] }, 404); assert.ok(!(await w('GET', '/schedule')).some((i: any) => i.id === h.id))
})
test('bahasa: template Inggeris dan pilihan bahasa disimpan', async () => {
  const p = await admin('GET', `/projects/${(await admin('POST', '/projects', { name: 'E', key: 'ENG', template: 'finance', visibility: 'org', lang: 'en' })).id}`)
  assert.equal(p.item_name, 'Claim'); assert.deepEqual(p.statuses.map((s: any) => s.name), ['New claim', 'In review', 'Approved', 'Paid'])
  await admin('PATCH', '/me', { lang: 'en' }); assert.equal((await admin('GET', '/me')).lang, 'en')
})
test('pautan: anjak, tolak pusingan, alert boleh mula, dan undo', async () => {
  const w = client(), { token } = await admin('POST', '/invites', { email: 'l@x.test', role: 'member' }); await w('POST', `/invites/${token}/accept`, { name: 'Lin', password: 'rahsia123' }); const wid = (await w('GET', '/me')).id
  const p = await mk('umum', 'LNK'), mkI = (title: string, s: string, d: string) => admin('POST', `/projects/${p.id}/items`, { title, start_date: s, due_date: d, assignee_id: wid })
  const a = await mkI('A', '2027-01-11', '2027-01-12'), b = await mkI('B', '2027-01-13', '2027-01-14'), c3 = await mkI('C', '2027-01-15', '2027-01-15')
  await w('POST', '/holidays', { items: [{ date: '2027-01-18', name: 'Cuti' }] }, 403); await admin('POST', '/holidays', { items: [{ date: '2027-01-18', name: 'Cuti' }] })
  const r = await admin('POST', '/links', { ids: [a.id, b.id, c3.id] }); assert.equal(r.added.length, 2); assert.equal(r.moved.length, 0)
  await admin('POST', '/links', { ids: [c3.id, a.id] }, 400); await admin('POST', '/links', { ids: [a.id, a.id] }, 400)
  const m = (await admin('POST', '/schedule', { changes: [{ id: a.id, start_date: '2027-01-12', due_date: '2027-01-14' }] })).moved
  assert.deepEqual(m.map((x: any) => x.id).sort(), [b.id, c3.id].sort())
  const at = async (i: any) => { const x = await admin('GET', `/items/${i.id}`); return [x.start_date, x.due_date] }
  assert.deepEqual(await at(b), ['2027-01-15', '2027-01-19']); assert.deepEqual(await at(c3), ['2027-01-20', '2027-01-20']) // langkau hujung minggu dan cuti 18 Jan
  await admin('POST', '/schedule', { push: false, changes: m }); assert.deepEqual(await at(b), ['2027-01-13', '2027-01-14'])
  assert.equal((await admin('GET', `/items/${b.id}`)).waiting, 'LNK-1')
  await admin('PATCH', `/items/${a.id}`, { status_id: p.statuses[2].id }); assert.ok((await w('GET', '/notifications')).some((n: any) => n.kind === 'ready' && n.item_id === b.id))
  const o = await mk('umum', 'LN2'), x = await admin('POST', `/projects/${o.id}/items`, { title: 'X' }); await admin('POST', '/links', { ids: [b.id, x.id] }, 400)
  await outsider('POST', '/links', { ids: [a.id, b.id] }, 404); assert.equal((await outsider('GET', '/links')).length, 0); assert.equal((await outsider('GET', '/me')).holidays.length, 0)
})
const noon = (d = today()) => new Date(d + 'T12:00:00+08:00')
const raw = (cookie: string, method: string, path: string, b?: any) => app.request('/api' + path, { method, headers: { cookie, 'content-type': 'application/octet-stream' }, body: b })
const cookieOf = async (email: string, password = 'rahsia123') => (await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).headers.get('set-cookie')!.split(';')[0]
const joinOrg = async (email: string, by = admin) => { const c = client(), { token } = await by('POST', '/invites', { email, role: 'member' }); await c('POST', `/invites/${token}/accept`, { name: email[0].toUpperCase(), password: 'rahsia123' }); return c }

test('lupa password: tak dedah akaun, link sekali guna, semua sesi ditutup', async () => {
  const w = await joinOrg('lupa@x.test'), pub = client(); await mail.tick(noon()); sent.length = 0
  await pub('POST', '/auth/forgot', { email: 'tiada@x.test' }); await mail.tick(noon()); assert.equal(sent.length, 0)
  await pub('POST', '/auth/forgot', { email: 'lupa@x.test', lang: 'en' }); broken = true; await mail.tick(noon()); broken = false
  await db.q('UPDATE outbox SET next_at=now()'); await mail.tick(noon()); assert.equal(sent.length, 1) // cuba semula selepas gagal
  assert.equal(sent[0].subject, 'Change your Selaras password'); assert.equal((await db.q('SELECT 1 FROM outbox')).length, 0)
  const token = /kerja\.test\/reset\/([\w-]+)/.exec(sent[0].text)![1]
  assert.equal((await pub('GET', `/auth/reset/${token}`)).email, 'lupa@x.test'); await pub('POST', `/auth/reset/${token}`, { password: 'x' }, 400)
  await pub('POST', `/auth/reset/${token}`, { password: 'baharu1234' }); await pub('GET', '/me'); await w('GET', '/me', undefined, 401)
  await client()('POST', `/auth/reset/${token}`, { password: 'lagi12345' }, 404); await client()('POST', '/auth/login', { email: 'lupa@x.test', password: 'rahsia123' }, 401)
  await pub('POST', '/auth/forgot', { email: 'lupa@x.test' }); sent.length = 0; await mail.tick(noon()); assert.ok(sent.some(m => m.subject === 'Change your Selaras password'), 'Inggeris ialah bahasa asal'); await pub('POST', '/auth/forgot', { email: 'lupa@x.test' }); await pub('POST', '/auth/forgot', { email: 'lupa@x.test' }, 429)
  await db.q(`UPDATE resets SET expires_at=now()`); await db.q('DELETE FROM outbox')
})
test('link reset daripada admin: hanya admin, dan tidak boleh ambil alih syarikat lain', async () => {
  const w = await joinOrg('dua@x.test'), id = (await w('GET', '/me')).id
  await w('POST', `/members/${id}/reset`, undefined, 403); await outsider('POST', `/members/${id}/reset`, undefined, 404)
  const { token } = await admin('POST', `/members/${id}/reset`)
  const inv = (await outsider('POST', '/invites', { email: 'dua@x.test', role: 'member' })).token; await client()('POST', `/invites/${inv}/accept`, { password: 'rahsia123' })
  await admin('POST', `/members/${id}/reset`, undefined, 409); await client()('POST', `/auth/reset/${token}`, { password: 'ambilalih1' }, 404)
})
test('tukar password sendiri menutup peranti lain sahaja', async () => {
  const a = await joinOrg('tukar@x.test'), b = client(); await b('POST', '/auth/login', { email: 'tukar@x.test', password: 'rahsia123' })
  await a('POST', '/me/password', { current: 'salah', password: 'baharu1234' }, 400); await a('POST', '/me/password', { current: 'rahsia123', password: 'baharu1234' })
  await a('GET', '/me'); await b('GET', '/me', undefined, 401)
})
test('alert email: digabung, ikut pilihan, hormat masa dan akses', async () => {
  const w = await joinOrg('mel@x.test'), wid = (await w('GET', '/me')).id, p = await mk('umum', 'MEL', 'private'); await admin('PATCH', '/me', { mail: 'off' })
  await admin('PATCH', `/projects/${p.id}`, { member_ids: [wid] }).catch(() => {}); await db.q('INSERT INTO project_members VALUES($1,$2) ON CONFLICT DO NOTHING', [p.id, wid])
  await db.q('UPDATE notifications SET mailed_at=now()'); await db.q('DELETE FROM outbox'); await w('PATCH', '/me', { lang: 'en' })
  const a = await admin('POST', `/projects/${p.id}/items`, { title: 'Satu <b>', assignee_id: wid }), b = await admin('POST', `/projects/${p.id}/items`, { title: 'Dua', assignee_id: wid }), age = (m: number, at: Date) => db.q('UPDATE notifications SET created_at=$1::timestamptz-make_interval(mins=>$2::int) WHERE user_id=$3 AND mailed_at IS NULL', [at.toISOString(), m, wid])
  const run = async (at: Date) => { sent.length = 0; await mail.tick(at); return sent.filter(m => m.to === 'mel@x.test') }, t = noon()
  await age(1, t); assert.equal((await run(t)).length, 0) // masih dalam tempoh tunggu
  const night = new Date(today() + 'T23:00:00+08:00'); await age(5, night); assert.equal((await run(night)).length, 0)
  await age(5, t); const [m, extra] = await run(t); assert.ok(m && !extra); assert.equal(m.subject, '2 new alerts in Selaras'); assert.match(m.text, /Assigned to you: MEL-1/); assert.ok(m.text.includes(`kerja=${a.id}`)); assert.ok(m.html.includes('Satu &lt;b&gt;') && !m.html.includes('Satu <b>'))
  assert.equal((await run(t)).length, 0) // tidak berulang
  await admin('POST', `/items/${b.id}/comments`, { body: 'biasa' }); await age(5, t); await db.q('UPDATE users SET mailed_at=NULL WHERE id=$1', [wid]); assert.equal((await run(t)).length, 0) // komen biasa bukan "penting"
  await w('PATCH', '/me', { mail: 'all' }); assert.equal((await run(t)).length, 1)
  await admin('POST', `/items/${b.id}/comments`, { body: '@M sini', mentions: [wid] }); await age(5, t); assert.equal((await run(t)).length, 0) // jeda 15 minit
  await db.q('UPDATE users SET mailed_at=NULL WHERE id=$1', [wid]); await db.q('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2', [p.id, wid]); assert.equal((await run(t)).length, 0) // akses sudah dibuang
})
test('WhatsApp: sambung, sahkan nombor, gabung, waktu senyap, ralat penyedia', async () => {
  const w = await joinOrg('wa@x.test'); await w('PATCH', '/me', { lang: 'ms' }); const wid = (await w('GET', '/me')).id, p = await mk('umum', 'WAP'), t = noon(), web = 'https://kerja.test'
  const age = (m: number, at: Date) => db.q('UPDATE notifications SET created_at=$1::timestamptz-make_interval(mins=>$2) WHERE user_id=$3 AND wa_at IS NULL', [at.toISOString(), m, wid]), free = () => db.q('UPDATE users SET wa_at=NULL WHERE id=$1', [wid]), give = (title: string) => admin('POST', `/projects/${p.id}/items`, { title, assignee_id: wid })
  const run = async (at = t) => { waLog.length = 0; await wa.tick(at); return waLog.filter(x => x.body?.number === '60123456789' || x.body?.to === '60123456789') }, ok = (extra = {}) => (u: string) => Response.json(u.includes('check_instance') ? { status: 'success', official_api: false, ...extra } : { status: 'success', message_id: 'x1' })
  await w('GET', '/wa', undefined, 403); await w('PUT', '/wa', { kind: 'wabot', ident: 'ABCD1', token: 'rahsia-wabot' }, 403); await w('POST', '/me/phone', { phone: '012-345 6789' }, 400) // belum disambung
  waSay = () => Response.json({ status: 'error', message: 'invalid' }); await admin('PUT', '/wa', { kind: 'wabot', ident: 'ABCD1', token: 'salah' }, 400); assert.equal((await admin('GET', '/wa')).conf, null)
  waSay = ok({ connection_status: 'disconnected' }); await admin('PUT', '/wa', { kind: 'wabot', ident: 'ABCD1', token: 'x' }, 400)
  waSay = ok(); assert.equal((await admin('PUT', '/wa', { kind: 'wabot', ident: 'ABCD1', token: 'rahsia-wabot' })).mode, 'text'); const seen = await admin('GET', '/wa'); assert.ok(seen.conf.ready && !JSON.stringify(seen).includes('rahsia-wabot'))
  // Nombor hanya dipakai selepas link dalam WhatsApp ditekan.
  await w('POST', '/me/phone', { phone: '03 12' }, 400); waLog.length = 0; await w('POST', '/me/phone', { phone: '012-345 6789' }); assert.equal(waLog[0].body.number, '60123456789'); const token = waLog[0].body.message.match(/nombor\/([\w-]+)/)[1]
  assert.equal((await w('GET', '/me/phone')).phone, null); await give('Awal'); await age(5, t); assert.equal((await run()).length, 0); const none = client(); assert.equal((await none('GET', `/auth/phone/${token}`)).phone, '60123456789'); assert.equal((await w('GET', '/me/phone')).phone, null)
  await none('POST', `/auth/phone/${token}`); await none('POST', `/auth/phone/${token}`, undefined, 404); assert.equal((await w('GET', '/me/phone')).phone, '60123456789'); await db.q('UPDATE users SET phone_at=$2 WHERE id=$1', [wid, new Date(+t - 9 * 3600e3).toISOString()]); await db.q('UPDATE notifications SET wa_at=now()')
  const a = await give('Satu'); await give('Dua'); await age(1, t); assert.equal((await run()).length, 0); const night = new Date(today() + 'T23:00:00+08:00'); await age(5, night); assert.equal((await run(night)).length, 0)
  await age(5, t); const one = await run(); assert.equal(one.length, 1); assert.match(one[0].body.message, /2 alert baru/); assert.ok(one[0].body.message.includes(`${web}/?org=`) && one[0].body.message.includes(`kerja=${a.id}`)); assert.equal((await run()).length, 0)
  await admin('POST', `/items/${a.id}/comments`, { body: 'biasa' }); await age(5, t); await free(); assert.equal((await run()).length, 0); await w('PATCH', '/me', { wa: 'all' }); assert.equal((await run()).length, 1) // komen biasa ikut pilihan
  await give('Tiga'); await age(5, t); await free(); await w('PATCH', '/me', { wa: 'off' }); assert.equal((await run()).length, 0); await w('PATCH', '/me', { wa: 'important' })
  // Jawapan yang tak pasti tidak dihantar semula, sebab mesej mungkin sudah sampai.
  waSay = () => new Response('', { status: 502 }); assert.equal((await run()).length, 1); await db.q('UPDATE wa_outbox SET next_at=now()'); assert.equal((await run()).length, 0)
  // Alamat sandaran hanya bila alamat utama tidak dapat dicapai.
  await give('Empat'); await age(5, t); await free(); waSay = u => { if (u.includes('wabot.io')) throw Object.assign(new TypeError('x'), { cause: { code: 'ENOTFOUND' } }); return Response.json({ status: 'success' }) }; const two = await run(); assert.deepEqual(two.map(x => new URL(x.url).host), ['app.wabot.io', 'app.wabot.my'])
  // Cloud API: perlu template, nilai tanpa baris baru, dan token rosak hentikan penghantaran sekali sahaja.
  waSay = u => Response.json(u.includes('fields=') ? { display_phone_number: '+60 11-1111 1111', verified_name: 'Contoh' } : { messages: [{ id: 'wamid.1' }] }); await admin('PUT', '/wa', { kind: 'meta', ident: '1112223334' }, 400); assert.equal((await admin('PUT', '/wa', { kind: 'meta', ident: '1112223334', token: 'EAAG' })).mode, 'template')
  await give('Lima\n  baris'); await age(5, t); await free(); assert.equal((await run()).length, 0); await admin('PATCH', '/wa', { template: 'Salah Nama', langs: ['ms'] }, 400); await admin('PATCH', '/wa', { template: 'selaras_alert', langs: ['ms'] })
  const [m] = await run(); assert.equal(m.auth, 'Bearer EAAG'); assert.equal(m.body.template.language.code, 'ms'); assert.equal(m.body.template.components[0].parameters.length, 4); assert.ok(m.body.template.components[0].parameters.every((x: any) => x.text && !/\s{2}|\n/.test(x.text)))
  waSay = () => Response.json({ error: { code: 190, message: 'expired' } }, { status: 401 }); await give('Enam'); await age(5, t); await free(); await run(); await run(); const bad = await admin('GET', '/wa'); assert.match(bad.conf.error, /Meta menolak token/); assert.equal(bad.conf.ready, false)
  assert.equal((await admin('GET', '/notifications')).filter((n: any) => n.kind === 'wa').length, 1); waSay = () => Response.json({ display_phone_number: '+60 11', messages: [{ id: '1' }] }); await admin('PUT', '/wa', { kind: 'meta', ident: '1112223334', token: 'BARU' }); await db.q('UPDATE wa_outbox SET next_at=now()'); assert.equal((await run()).length, 1) // baris yang tertahan sampai selepas dibaiki
  await w('DELETE', '/me/phone'); await give('Tujuh'); await age(5, t); await free(); assert.equal((await run()).length, 0); await admin('DELETE', '/wa'); assert.equal((await admin('GET', '/wa')).conf, null)
})
test('Telegram: bot syarikat, tekan Start, gabung, sekat', async () => {
  const w = await joinOrg('tg@x.test'); await w('PATCH', '/me', { lang: 'ms' }); const wid = (await w('GET', '/me')).id, p = await mk('umum', 'TGP'), t = noon(), T1 = '123456:' + 'a'.repeat(35), T2 = '777777:' + 'b'.repeat(35)
  let hook = '', updates: any[] = [], mode = 'ok'; const err = (n: number, d: string) => Response.json({ ok: false, error_code: n, description: d }, { status: n })
  tgSay = (m, b) => m === 'getMe' ? Response.json({ ok: true, result: { id: mode === 'dua' ? 777777 : 123456, username: 'contoh_bot' } }) : m === 'getWebhookInfo' ? Response.json({ ok: true, result: { url: hook } }) : m === 'getUpdates' ? Response.json({ ok: true, result: updates.filter(x => x.update_id >= b.offset) }) : mode === 'sekat' ? err(403, 'Forbidden: bot was blocked by the user') : mode === 'token' ? err(401, 'Unauthorized') : Response.json({ ok: true, result: { message_id: 1 } })
  const start = (id: number, token: string, type = 'private') => updates.push({ update_id: id, message: { text: '/start ' + token, chat: { id: 55, type }, from: { first_name: 'Wan', last_name: 'T' } } }), give = (title: string) => admin('POST', `/projects/${p.id}/items`, { title, assignee_id: wid }), rest = () => db.q("UPDATE tg_config SET poll_at=NULL")
  const run = async () => { await db.q("UPDATE notifications SET created_at=$1::timestamptz-interval '5 minutes' WHERE user_id=$2 AND tg_at IS NULL", [t.toISOString(), wid]); await db.q("UPDATE tg_chats SET sent_at=NULL,since=$1::timestamptz-interval '9 hours'", [t.toISOString()]); tgLog.length = 0; await tg.tick(t); return tgLog.filter(x => x.m === 'sendMessage' && x.body.chat_id === '55') }
  await w('PUT', '/telegram', { token: T1 }, 403); await admin('PUT', '/telegram', { token: 'salah' }, 400); hook = 'https://lain'; await admin('PUT', '/telegram', { token: T1 }, 409); hook = ''; await w('POST', '/me/telegram', undefined, 400)
  assert.equal((await admin('PUT', '/telegram', { token: T1 })).username, 'contoh_bot'); assert.ok(!JSON.stringify(await admin('GET', '/telegram')).includes('aaaa')); const other = client(); await other('POST', '/auth/signup', { name: 'Lain', email: 'tglain@x.test', password: 'rahsia123', workspace: 'Lain' }); await other('PUT', '/telegram', { token: T1 }, 409)
  tgLog.length = 0; await tg.poll(); assert.equal(tgLog.length, 0) // tiada yang menunggu, tiada panggilan
  const token = (await w('POST', '/me/telegram')).href.match(/^https:\/\/t\.me\/contoh_bot\?start=([\w-]+)$/)[1]; assert.ok(token.length <= 64)
  start(10, token, 'group'); start(11, 'x'.repeat(32)); await tg.poll(); assert.equal((await w('GET', '/me/telegram')).name, null); start(12, token); await rest(); await tg.poll()
  assert.deepEqual(await w('GET', '/me/telegram'), { on: true, bot: 'contoh_bot', name: 'Wan T', level: 'important', pending: false }); assert.match(tgLog.at(-1)!.body.text, /sudah disambung/); assert.equal(Number((await db.q('SELECT upd FROM tg_config'))[0].upd), 13)
  await db.q('UPDATE notifications SET tg_at=now()'); const a = await give('A <x>'); await give('B'); const [one, extra] = await run(); assert.ok(one && !extra); assert.match(one.body.text, /2 alert baru/); assert.ok(one.body.text.includes(`kerja=${a.id}`) && one.body.text.includes('A &lt;x&gt;')); assert.equal((await run()).length, 0)
  await w('PATCH', '/me/telegram', { level: 'off' }); await give('C'); assert.equal((await run()).length, 0); await w('PATCH', '/me/telegram', { level: 'important' })
  mode = 'token'; assert.equal((await run()).length, 1); assert.match((await admin('GET', '/telegram')).conf.error, /menolak token/); assert.equal((await admin('GET', '/channels')).telegram, 'bad'); mode = 'ok'; await admin('PUT', '/telegram', { token: T1 }); await db.q('UPDATE tg_outbox SET next_at=now()'); assert.equal((await run()).length, 1)
  mode = 'sekat'; await give('D'); await run(); assert.equal((await w('GET', '/me/telegram')).name, null); mode = 'ok'
  const again = (await w('POST', '/me/telegram')).href.split('=')[1]; start(20, again); await rest(); await tg.poll(); assert.equal((await w('GET', '/me/telegram')).name, 'Wan T'); mode = 'dua'; await admin('PUT', '/telegram', { token: T2 }); assert.equal((await w('GET', '/me/telegram')).name, null) // bot lain perlu Start semula
  await admin('DELETE', '/telegram'); assert.equal((await admin('GET', '/telegram')).conf, null)
})
test('email syarikat: alert guna SMTP sendiri, PIN tidak, rosak kembali ke server', async () => {
  const w = await joinOrg('smtp@x.test'), wid = (await w('GET', '/me')).id, p = await mk('umum', 'SMT'), t = noon(), x = { host: 'smtp.contoh.test', port: 587, login: 'u', secret: 'kunci-rahsia', sender: 'kerja@contoh.test', sender_name: 'Contoh' }
  const run = async (title: string) => { await db.q('UPDATE notifications SET mailed_at=now() WHERE mailed_at IS NULL'); await admin('POST', `/projects/${p.id}/items`, { title, assignee_id: wid }); await db.q("UPDATE notifications SET created_at=$1::timestamptz-interval '5 minutes' WHERE mailed_at IS NULL", [t.toISOString()]); await db.q('UPDATE users SET mailed_at=NULL'); sent.length = 0; dialed = []; await mail.tick(t) }
  await db.q('DELETE FROM outbox'); await w('PUT', '/mail', x, 403); await admin('PUT', '/mail', { ...x, port: 22 }, 400); await admin('PUT', '/mail', { ...x, sender_name: 'a\r\nBcc: b' }, 400); dialFail = Object.assign(new Error('x'), { code: 'EAUTH' }); await admin('PUT', '/mail', x, 400); dialFail = null
  await admin('PUT', '/mail', x); assert.equal(dialed.at(-1).secret, 'kunci-rahsia'); assert.ok(!JSON.stringify(await admin('GET', '/mail')).includes('kunci-rahsia')); await admin('PUT', '/mail', { ...x, secret: undefined }); await admin('PUT', '/mail', { ...x, host: 'jahat.test', secret: undefined }, 400) // password lama tidak dihantar ke server lain
  await run('Satu'); const mine = dialed.filter(m => m.to === 'smtp@x.test'); assert.equal(mine.length, 1); assert.equal(mine[0].from, 'kerja@contoh.test'); assert.equal(sent.filter(m => m.to === 'smtp@x.test').length, 0)
  dialed = []; sent.length = 0; await client()('POST', '/auth/forgot', { email: 'smtp@x.test' }); await mail.tick(t); assert.equal(dialed.length, 0); assert.equal(sent.filter(m => m.to === 'smtp@x.test').length, 1)
  dialFail = Object.assign(new Error('x'), { code: 'EAUTH' }); await run('Dua'); await mail.tick(t); dialFail = null; assert.equal(sent.filter(m => m.to === 'smtp@x.test').length, 1); assert.match((await admin('GET', '/mail')).conf.error, /menolak nama pengguna/); assert.equal((await admin('GET', '/channels')).email, 'bad')
  await admin('DELETE', '/mail'); assert.equal((await admin('GET', '/channels')).email, 'ok')
})
test('fail: akses, paparan selamat, had, dan dibersihkan bila kerja dipadam', async () => {
  await joinOrg('fail@x.test'); const A = await cookieOf('a@x.test'), B = await cookieOf('fail@x.test'), C = await cookieOf('c@x.test'), p = await mk('umum', 'FIL', 'private'), i = await admin('POST', `/projects/${p.id}/items`, { title: 'Fail' })
  const up = (c: string, n: string, b: any = 'abc', iid = i.id) => raw(c, 'POST', `/items/${iid}/files?name=${encodeURIComponent(n)}`, b)
  assert.equal((await up(B, 'x.txt')).status, 404); assert.equal((await up(C, 'x.txt')).status, 404); assert.equal((await up('', 'x.txt')).status, 401)
  const pic: any = await (await up(A, '../../résumé "1".PNG')).json(), svg: any = await (await up(A, 'a.svg', '<svg onload=alert(1)>')).json(); assert.equal(pic.name, 'résumé "1".PNG'); assert.equal(pic.size, 3)
  const g = await raw(A, 'GET', `/files/${pic.id}`); assert.equal(await g.text(), 'abc'); assert.equal(g.headers.get('content-type'), 'image/png'); assert.match(g.headers.get('content-disposition')!, /^inline; filename="r_sum_ _1_\.PNG"/)
  const h = await raw(A, 'GET', `/files/${svg.id}`); assert.match(h.headers.get('content-disposition')!, /^attachment/); assert.equal(h.headers.get('content-type'), 'application/octet-stream'); assert.equal(h.headers.get('x-content-type-options'), 'nosniff'); await h.text()
  assert.equal((await raw(B, 'GET', `/files/${pic.id}`)).status, 404); assert.equal((await raw(C, 'GET', `/files/${pic.id}`)).status, 404); assert.equal((await raw(C, 'DELETE', `/files/${pic.id}`)).status, 404)
  assert.equal((await up(A, 'kosong.txt', '')).status, 400); assert.equal((await up(A, 'besar.bin', new Uint8Array(26 * 1048576))).status, 413); assert.equal(readdirSync(dir).length, 2)
  assert.equal((await admin('GET', `/items/${i.id}`)).files.length, 2); await admin('DELETE', `/items/${i.id}`); await files.sweep(db); assert.equal(readdirSync(dir).length, 0)
})
test('virus: tolak semasa muat naik, kunci semasa ClamAV mati, dan semak fail lama', async () => {
  // Pelayan yang bercakap protokol clamd: panjang 4 bait, data, dan 0 di hujung.
  let hang = false; const srv = createServer(s => {
    let b: Buffer = Buffer.alloc(0), done = false; s.on('error', () => {}); s.on('data', (d: Buffer) => {
      b = Buffer.concat([b, d]); if (done) return; if (b.toString('latin1').startsWith('zVERSION\0')) { done = true; return void s.end('ClamAV 1.5.5/28222/Sat Dec 26 07:24:00 2026\0') }
      let at = 'zINSTREAM\0'.length, body = ''; while (b.length >= at + 4) { const n = b.readUInt32BE(at); if (!n) { done = true; return void s.end(hang ? '' : body.includes('JAHAT') ? 'stream: Uji.Jahat-1 FOUND\0' : 'stream: OK\0') } if (b.length < at + 4 + n) return; body += b.subarray(at + 4, at + 4 + n).toString('latin1'); at += 4 + n }
    })
  }); await new Promise<void>(r => srv.listen(0, '127.0.0.1', r)); const addr = '127.0.0.1:' + (srv.address() as any).port, scan = createScan(db, files, { addr }), dead = createScan(db, files, { addr: '127.0.0.1:1' }), was = app
  try {
    await joinOrg('virus@x.test'); const A = await cookieOf('a@x.test'), V = await cookieOf('virus@x.test'), i = await admin('POST', `/projects/${(await mk('umum', 'VIR')).id}/items`, { title: 'Virus' }), up = (n: string, b: any, c = A) => raw(c, 'POST', `/items/${i.id}/files?name=${n}`, b), notes = async (t: string) => (await db.q('SELECT count(*)::int n FROM notifications WHERE text=$1', [t]))[0].n, state = async (id: number) => (await db.q('SELECT scan FROM files WHERE id=$1', [id]))[0].scan
    const old: any = await (await up('lama.txt', 'JAHAT')).json(), fine: any = await (await up('biasa.txt', 'ok')).json(); assert.equal(await state(old.id), null); assert.equal((await admin('GET', '/me')).scan, false)
    app = createApp(db, { mail, files, scan, url: 'https://kerja.test' }); const n0 = readdirSync(dir).length
    const r = await up('resit.pdf', 'x'.repeat(3e6) + 'JAHAT', V); assert.equal(r.status, 400); assert.equal((await r.json() as any).error, 'Virus dikesan dalam resit.pdf. Fail tidak disimpan.'); assert.equal(readdirSync(dir).length, n0); assert.ok((await db.q("SELECT count(*)::int n FROM notifications WHERE text LIKE '%cuba muat naik fail bervirus: resit.pdf' AND user_id=$1", [adminId]))[0].n === 1)
    const ok: any = await (await up('bersih.bin', new Uint8Array(5e6))).json(); assert.equal(ok.scan, 'ok'); assert.equal((await raw(A, 'GET', `/files/${ok.id}`)).status, 200)
    // Fail lama disemak di belakang: yang bervirus dikunci, bukan dibuang.
    assert.equal((await raw(A, 'GET', `/files/${old.id}`)).status, 200); await scan.tick(); assert.equal(await state(old.id), 'bad'); assert.equal(await state(fine.id), 'ok'); assert.equal((await raw(A, 'GET', `/files/${old.id}?download=1`)).status, 403); assert.equal(await notes('Virus dikesan dalam lama.txt. Fail itu dikunci'), 1); assert.equal((await raw(A, 'DELETE', `/files/${old.id}`)).status, 200)
    // ClamAV mati, atau menutup sambungan tanpa jawapan: fail disimpan tetapi belum boleh dibuka.
    app = createApp(db, { mail, files, scan: dead, url: 'https://kerja.test' }); const w: any = await (await up('tunggu.txt', 'baik')).json(); assert.equal(w.scan, 'wait'); assert.equal((await raw(A, 'GET', `/files/${w.id}`)).status, 409); await dead.tick(); assert.equal(await state(w.id), 'wait'); assert.equal((await dead.status()).ok, false)
    hang = true; await assert.rejects(scan.check((await db.q('SELECT key FROM files WHERE id=$1', [w.id]))[0].key)); hang = false; const s = await scan.status(); assert.equal(s.ok, true); assert.equal(s.engine, 'ClamAV 1.5.5'); assert.ok(s.signed)
    app = createApp(db, { mail, files, scan, url: 'https://kerja.test' }); await scan.tick(); assert.equal((await raw(A, 'GET', `/files/${w.id}`)).status, 200); assert.equal((await raw(A, 'GET', '/platform/scan')).status, 403)
  } finally { app = was; srv.close() }
})
test('pemohon boleh lampirkan resit pada permohonan sendiri tanpa akses project', async () => {
  const w = await joinOrg('mohon@x.test'), p = await mk('finance', 'RST', 'private'), B = await cookieOf('mohon@x.test'), { forms } = await w('GET', '/requests'), f = forms.find((x: any) => x.id === p.id)
  const { id } = await w('POST', `/requests/${p.id}`, { title: 'Tol', vals: { [f.fields[0].id]: 9 } })
  const r: any = await (await raw(B, 'POST', `/items/${id}/files?name=resit.pdf`, '%PDF')).json(); assert.equal((await raw(B, 'GET', `/files/${r.id}`)).status, 200)
  const x: any = await (await raw(await cookieOf('a@x.test'), 'POST', `/items/${id}/files?name=dalaman.pdf`, '%PDF')).json(); assert.equal((await raw(B, 'GET', `/files/${x.id}`)).status, 404) // fail dalaman tak terdedah
  assert.deepEqual((await w('GET', '/requests')).mine.find((m: any) => m.id === id).files.map((z: any) => z.name), ['resit.pdf'])
  assert.equal((await raw(B, 'DELETE', `/files/${r.id}`)).status, 403); await db.q('UPDATE items SET done_at=now() WHERE id=$1', [id]); assert.equal((await raw(B, 'POST', `/items/${id}/files?name=lewat.pdf`, 'x')).status, 404)
})
test('penghantaran SMTP sebenar', async () => {
  let got = ''; const srv = createServer(s => { let data = false; s.write('220 ok\r\n'); s.on('error', () => {}); s.on('data', b => { const t = b.toString(); got += t; if (data) { if (t.includes('\r\n.\r\n')) { data = false; s.write('250 ok\r\n') } } else for (const l of t.split('\r\n').filter(Boolean)) { if (/^DATA/i.test(l)) { data = true; s.write('354 go\r\n') } else if (/^QUIT/i.test(l)) s.end('221 bye\r\n'); else s.write('250 ok\r\n') } }) })
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r))
  Object.assign(process.env, { SMTP_URL: `smtp://127.0.0.1:${(srv.address() as any).port}`, MAIL_FROM: '' }); assert.throws(() => smtp(), /MAIL_FROM/)
  Object.assign(process.env, { MAIL_FROM: 'Selaras <alert@x.test>', APP_URL: 'https://kerja.test' }); const o = smtp()!
  await createMail(db, o.send, o.url).test('a@x.test', 'ms'); srv.close(); assert.match(got, /RCPT TO:<a@x\.test>/i); assert.match(got, /Subject: Email ujian Selaras/); assert.match(got, /From: Selaras <alert@x\.test>/)
})
test.after(() => db.close())

// Log masuk tanpa password
const jar = (a: () => ReturnType<typeof createApp> = () => app) => {
  const c = new Map<string, string>()
  return { c, async go(method: string, path: string, body?: unknown, want = 200) {
    const r = await a().request('/api' + path, { method, headers: { 'content-type': 'application/json', cookie: [...c].map(x => x.join('=')).join('; '), origin: 'http://localhost' }, body: body ? JSON.stringify(body) : undefined })
    for (const s of r.headers.getSetCookie()) { const [k, v] = s.split(';')[0].split('='); if (v) c.set(k, v); else c.delete(k) }
    const j: any = r.status === 302 ? { to: r.headers.get('location') } : await r.json(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(j)}`); return j
  } }
}
const pinOf = (to: string) => /\d{6}/.exec(sent.filter(m => m.to === to).at(-1)!.subject)![0], wrong = (p: string) => String((+p + 1) % 1e6).padStart(6, '0')
test('PIN email: daftar, masuk, sekali guna, had cubaan dan terikat pada browser', async () => {
  const a = jar(), e = 'pin@x.test'
  await a.go('POST', '/auth/pin', { email: e }); const p = pinOf(e)
  await jar().go('POST', '/auth/pin/verify', { pin: p }, 400)
  await a.go('POST', '/auth/pin/verify', { pin: wrong(p) }, 400)
  assert.equal((await a.go('POST', '/auth/pin/verify', { pin: p })).join, true); assert.ok(!a.c.has('sid'))
  assert.equal((await a.go('GET', '/auth/join')).email, e)
  await a.go('POST', '/auth/join', { name: 'Pin', workspace: 'Tiga' }); assert.equal((await a.go('GET', '/me')).role, 'admin')
  await a.go('POST', '/auth/join', { name: 'Pin', workspace: 'Tiga' }, 400)
  const b = jar(); await b.go('POST', '/auth/pin', { email: e }); const q = pinOf(e)
  for (let k = 0; k < 5; k++) await b.go('POST', '/auth/pin/verify', { pin: wrong(q) }, 400)
  await b.go('POST', '/auth/pin/verify', { pin: q }, 400)
  await b.go('POST', '/auth/pin', { email: e }); await b.go('POST', '/auth/pin/verify', { pin: pinOf(e) }); assert.equal((await b.go('GET', '/me')).email, e)
  await b.go('POST', '/auth/pin/verify', { pin: pinOf(e) }, 400)
  // Tiada password: login password ditolak, dan password baru boleh ditetapkan sejurus selepas log masuk.
  await jar().go('POST', '/auth/login', { email: e, password: '' }, 401)
  await b.go('POST', '/me/password', { password: 'baharu123' }); await a.go('GET', '/me', undefined, 401)
  await jar().go('POST', '/auth/login', { email: e, password: 'baharu123' })
  await db.q(`UPDATE tickets SET expires_at=now()-interval '1 minute'`)
  assert.ok(!(await db.q('SELECT * FROM tickets')).some((t: any) => JSON.stringify(t).includes(q)))
})
test('akaun yang dibuka dengan email orang lain dibersihkan bila pemilik email masuk', async () => {
  const thief = jar(), e = 'mangsa@x.test'
  await thief.go('POST', '/auth/signup', { name: 'Penipu', email: e, password: 'rahsia123', workspace: 'Palsu' })
  const own = jar(); await own.go('POST', '/auth/pin', { email: e }); assert.equal((await own.go('POST', '/auth/pin/verify', { pin: pinOf(e) })).cleared, true)
  await thief.go('GET', '/me', undefined, 401); await jar().go('POST', '/auth/login', { email: e, password: 'rahsia123' }, 401)
  await own.go('POST', '/me/password', { password: 'milikku123' })
  await own.go('POST', '/auth/pin', { email: e }); assert.equal((await own.go('POST', '/auth/pin/verify', { pin: pinOf(e) })).cleared, false)
  await jar().go('POST', '/auth/login', { email: e, password: 'milikku123' })
})
test('Google: daftar, masuk, sambung, dan tuntutan palsu ditolak', async () => {
  await client()('POST', `/invites/${(await admin('POST', '/invites', { email: 'staf@kerja.test', role: 'member' })).token}/accept`, { name: 'Staf', password: 'rahsia123' })
  let claims: any = {}, seen: any
  const g = createApp(db, { mail, files, url: 'https://kerja.test', google: { id: 'klien', secret: 'x', exchange: async f => { seen = Object.fromEntries(f); return { id_token: 'a.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.b' } } } })
  const start = async (j: ReturnType<typeof jar>, path = '/auth/google', body: object = {}) => new URL((await j.go('POST', path, body)).url).searchParams
  const good = (u: URLSearchParams, x: object = {}) => { claims = { iss: 'https://accounts.google.com', aud: 'klien', exp: Date.now() / 1000 + 60, nonce: u.get('nonce'), sub: 'g1', email: 'baru@gmail.com', email_verified: true, name: 'Baru', ...x } }
  const back = async (j: ReturnType<typeof jar>, u: URLSearchParams, state = u.get('state')) => (await j.go('GET', `/auth/google/callback?code=c&state=${state}`, undefined, 302)).to
  const j = jar(() => g); let u = await start(j)
  assert.equal(u.get('redirect_uri'), 'https://kerja.test/api/auth/google/callback'); good(u); assert.equal(await back(j, u), '/daftar'); assert.ok(seen.code_verifier.length > 42)
  assert.equal((await j.go('GET', '/auth/join')).name, 'Baru'); await j.go('POST', '/auth/join', { name: 'Baru', workspace: 'Empat' })
  const k = jar(() => g); u = await start(k); good(u, { email: 'tukar@gmail.com' }); assert.equal(await back(k, u), '/'); assert.equal((await k.go('GET', '/me')).email, 'baru@gmail.com')
  for (const bad of [{ aud: 'lain' }, { iss: 'https://jahat.test' }, { exp: 1 }, { nonce: 'x' }]) { const b = jar(() => g); u = await start(b); good(u, bad); assert.equal(await back(b, u), '/?ralat=google_gagal'); assert.ok(!b.c.has('sid')) }
  { const b = jar(() => g); u = await start(b); good(u); assert.equal(await back(b, u, 'palsu'), '/?ralat=google_gagal'); assert.equal(await back(b, u), '/?ralat=google_gagal') }
  { const b = jar(() => g); u = await start(b); good(u, { sub: 'g2', email_verified: false }); assert.equal(await back(b, u), '/?ralat=google_email') }
  // Alamat yang Google tidak kuasai tidak boleh masuk ke akaun sedia ada tanpa disambung sendiri.
  { const b = jar(() => g); u = await start(b); good(u, { sub: 'g3', email: 'staf@kerja.test' }); assert.equal(await back(b, u), '/?ralat=google_sambung') }
  const s = jar(() => g); await s.go('POST', '/auth/login', { email: 'staf@kerja.test', password: 'rahsia123' })
  u = await start(s, '/me/google'); good(u, { sub: 'g3', email: 'staf@kerja.test' }); assert.equal(await back(s, u), '/akaun?ok=google'); assert.equal((await s.go('GET', '/me/ways')).google, 'staf@kerja.test')
  { const b = jar(() => g); u = await start(b); good(u, { sub: 'g3', email: 'staf@kerja.test' }); assert.equal(await back(b, u), '/') }
  await db.q(`UPDATE sessions SET created_at=now()-interval '1 hour'`); assert.equal((await s.go('GET', '/me/ways')).fresh, false)
  await s.go('DELETE', '/me/google', undefined, 403); await s.go('POST', '/me/passkeys/options', {}, 403)
  // Jemputan hanya untuk email yang dijemput.
  const { token } = await admin('POST', '/invites', { email: 'jemput@gmail.com', role: 'member' })
  { const b = jar(() => g); u = await start(b, '/auth/google', { invite: token }); good(u); assert.equal(await back(b, u), `/jemputan/${token}?ralat=jemputan`) }
  { const b = jar(() => g); u = await start(b, '/auth/google', { invite: token }); good(u, { sub: 'g4', email: 'jemput@gmail.com' }); assert.equal(await back(b, u), '/daftar'); assert.equal((await b.go('GET', '/auth/join')).org_name, 'Satu'); await b.go('POST', '/auth/join', { name: 'Jemput' }); assert.equal((await b.go('GET', '/me')).role, 'member') }
  // Tanpa email dan password, Google ialah cara terakhir dan tidak boleh dibuang.
  const off = createApp(db, { files, url: 'https://kerja.test' }), l = jar(() => g); u = await start(l); good(u); await back(l, u)
  const o = jar(() => off); o.c.set('sid', l.c.get('sid')!); await o.go('DELETE', '/me/google', undefined, 400); assert.deepEqual(await o.go('GET', '/auth/options'), { mail: false, google: false, passkey: true })
})
test('passkey: jawapan tanpa cabaran atau palsu ditolak', async () => {
  const a = jar(), response = { id: 'x', rawId: 'x', type: 'public-key', response: { clientDataJSON: 'e30', attestationObject: 'e30', authenticatorData: 'e30', signature: 'e30' }, clientExtensionResults: {} }
  await a.go('POST', '/auth/passkey', { response }, 400); const o = await a.go('POST', '/auth/passkey/options', {}); assert.equal(o.userVerification, 'required'); await a.go('POST', '/auth/passkey', { response }, 401)
  await a.go('POST', '/auth/passkey/signup/options', { name: 'Z', email: 'a@x.test', workspace: 'Z' }, 409)
  await a.go('POST', '/auth/passkey/signup/options', { name: 'Z', email: 'z@x.test', workspace: 'Z' }); await a.go('POST', '/auth/passkey/signup', { response }, 400)
  assert.equal((await db.q(`SELECT 1 FROM users WHERE email='z@x.test'`)).length, 0)
})
test('warna disimpan ikut orang', async () => {
  const staff = client(); await staff('POST', '/auth/login', { email: 'staf@kerja.test', password: 'rahsia123' })
  await staff('PATCH', '/me', { theme: '#8B3A9E' }); assert.equal((await staff('GET', '/me')).theme, '#8B3A9E'); assert.equal((await admin('GET', '/me')).theme, null)
  await staff('PATCH', '/me', { theme: 'red' }, 400); await staff('PATCH', '/me', { lang: 'ms' }); assert.equal((await staff('GET', '/me')).theme, '#8B3A9E'); await staff('PATCH', '/me', { theme: null }); assert.equal((await staff('GET', '/me')).theme, null)
})
test('import: atomik, ikut akses dan kelulusan, satu alert, boleh dibatalkan', async () => {
  const lead = client(), st = client(); await st('POST', '/auth/login', { email: 'staf@kerja.test', password: 'rahsia123' }); const sid = (await st('GET', '/me')).id
  await lead('POST', '/auth/login', { email: 'a@x.test', password: 'rahsia123' })
  const p = await mk('umum', 'IMP'), done = p.statuses.at(-1).id, url = `/projects/${p.id}/import`
  await st('POST', url, { rows: [{ title: 'A' }], fields: [{ name: 'X', kind: 'text' }] }, 403); await outsider('POST', url, { rows: [{ title: 'A' }] }, 404)
  await admin('POST', url, { rows: [{ title: 'A' }, { title: 'B', status_id: 999999 }] }, 400); assert.equal((await admin('GET', `/projects/${p.id}/items`)).length, 0)
  await admin('POST', url, { rows: [{ title: 'A' }, { title: 'B', parent: 2 }, { title: 'C', parent: 0 }] }, 400)
  const before = (await st('GET', '/notifications')).length
  const r = await admin('POST', url, { fields: [{ name: 'Bangunan', kind: 'text' }], rows: [{ title: 'Induk', created: '2026-01-02', labels: ['a', 'a'], assignee_id: sid, due_date: '2020-01-01', vals: { n0: 'Blok A' } }, { title: 'Anak', parent: 0, assignee_id: sid }, { title: 'Siap', status_id: done, done: '2026-02-03', assignee_id: sid }, { title: 'D', assignee_id: sid }] })
  const l = await admin('GET', `/projects/${p.id}/items`), f = (await admin('GET', `/projects/${p.id}`)).fields.at(-1); assert.equal(r.n, 4)
  assert.deepEqual(l.map((i: any) => i.code), ['IMP-1', 'IMP-2', 'IMP-3', 'IMP-4']); assert.equal(l[0].vals[f.id], 'Blok A'); assert.deepEqual(l[0].labels, ['a']); assert.equal(l[1].parent_id, l[0].id); assert.match(l[2].done_at, /^2026-02-03/); assert.match(l[0].created_at, /^2026-01-02/)
  assert.equal((await st('GET', '/notifications')).length, before + 1); await runAlerts(db); assert.equal((await st('GET', '/notifications')).filter((n: any) => n.kind === 'overdue' && l.some((i: any) => i.id === n.item_id)).length, 0)
  assert.equal((await admin('POST', `/projects/${p.id}/items`, { title: 'Lepas' })).code, 'IMP-5')
  await admin('PATCH', `/items/${l[3].id}`, { title: 'D2' }); assert.equal((await admin('GET', url)).touched, 1); assert.equal(await st('GET', url), null)
  await st('DELETE', `${url}/${r.id}`, undefined, 404); await admin('DELETE', `${url}/${r.id}`); assert.deepEqual((await admin('GET', `/projects/${p.id}/items`)).map((i: any) => i.title), ['Lepas']); assert.ok(!(await admin('GET', `/projects/${p.id}`)).fields.some((x: any) => x.name === 'Bangunan')); await admin('DELETE', `${url}/${r.id}`, undefined, 404)
  // Staff tidak boleh import terus ke status yang perlu kelulusan atau tinggalkan field wajib.
  const q = await mk('finance', 'IMF', 'org'), v = { [q.fields[0].id]: 5 }; await st('POST', `/projects/${q.id}/import`, { rows: [{ title: 'T', vals: v, status_id: q.statuses[2].id }] }, 400); await st('POST', `/projects/${q.id}/import`, { rows: [{ title: 'T' }] }, 400); await st('POST', `/projects/${q.id}/import`, { rows: [{ title: 'T', vals: v }] })
  const t = Date.now(); assert.equal((await admin('POST', url, { rows: Array.from({ length: 2000 }, (_, k) => ({ title: 'Kerja ' + k, assignee_id: sid })) })).n, 2000); assert.ok(Date.now() - t < 8000)
})
test('kerja berulang: cipta tepat masa sekali sahaja, akses, ralat dan jeda', async () => {
  const st = client(); await st('POST', '/auth/login', { email: 'staf@kerja.test', password: 'rahsia123' }); const sid = (await st('GET', '/me')).id, meId = (await admin('GET', '/me')).id
  const p = await mk('umum', 'RPT'), t0 = today(), url = `/projects/${p.id}/repeats`, items = () => admin('GET', `/projects/${p.id}/items`)
  const rule = { freq: 'day', every: 7, days: [], mode: 'date', day: 1, nth: 1, wday: 1, shift: 'none' }, b = { rule, start_date: t0, until: null, lead: 0, length: 3, wait: false, template: { title: 'Lapor {tarikh}', assignee_id: meId, vals: {}, labels: ['x'], subs: [{ title: 'Kumpul data', assignee_id: sid }] } }
  await outsider('POST', url, b, 404); await admin('POST', url, { ...b, rule: { ...rule, freq: 'week' } }, 400); await admin('POST', url, { ...b, until: addDays(t0, -1) }, 400)
  const before = (await admin('GET', '/notifications')).length, { id } = await admin('POST', url, b); let l = await items()
  assert.equal(l.length, 2); const i = l.find((x: any) => !x.parent_id), k = l.find((x: any) => x.parent_id); assert.match(i.title, /^Lapor \d+\/\d+\/\d{4}$/); assert.equal(i.due_date, t0); assert.equal(i.start_date, addDays(t0, -2)); assert.equal(i.repeat_id, id); assert.equal(k.assignee_id, sid); assert.equal((await admin('GET', '/notifications')).length, before + 1)
  await Promise.all([runRepeats(db), runRepeats(db)]); assert.equal((await items()).length, 2)
  await runRepeats(db, undefined, new Date(Date.now() + 5 * 864e5)); l = await items(); assert.equal(l.length, 4); assert.ok(l.some((x: any) => x.due_date === addDays(t0, 7)))
  // Server tutup lama: hanya giliran terbaru dicipta.
  await runRepeats(db, undefined, new Date(Date.now() + 40 * 864e5)); l = await items(); assert.equal(l.length, 6); assert.ok(l.some((x: any) => x.due_date === addDays(t0, 42)))
  await st('PATCH', `/repeats/${id}`, { enabled: false }, 403); await admin('PATCH', `/repeats/${id}`, { enabled: false }); await runRepeats(db, undefined, new Date(Date.now() + 90 * 864e5)); assert.equal((await items()).length, 6)
  await admin('DELETE', `/repeats/${id}`); assert.equal((await items()).length, 6)
  // Daripada kerja sedia ada: kerja itu jadi giliran pertama. wait menahan giliran baru selagi ia belum siap.
  const w = await admin('POST', `/projects/${p.id}/items`, { title: 'Semak', due_date: t0 }), { id: r2 } = await st('POST', url, { ...b, wait: true, item_id: w.id, template: { title: 'Semak', subs: [] } }); assert.equal((await items()).length, 7)
  await st('POST', url, { ...b, item_id: w.id }, 400); await runRepeats(db, r2, new Date(Date.now() + 7 * 864e5)); assert.equal((await items()).length, 7)
  await admin('PATCH', `/items/${w.id}`, { status_id: p.statuses.at(-1).id }); await runRepeats(db, r2, new Date(Date.now() + 14 * 864e5)); assert.equal((await items()).length, 8)
  // Field wajib baru menghentikan jadual dan memberitahu, bukan gagal senyap.
  await admin('POST', `/projects/${p.id}/fields`, { name: 'Kod', kind: 'text', options: [], required: true }); for (const x of await items()) if (x.repeat_id === r2) await db.q('UPDATE items SET done_at=now() WHERE id=$1', [x.id]); await runRepeats(db, r2, new Date(Date.now() + 21 * 864e5))
  const [r] = (await admin('GET', url)).filter((x: any) => x.id === r2); assert.equal(r.enabled, false); assert.equal(r.error, 'Kod wajib diisi'); assert.ok((await st('GET', '/notifications')).some((n: any) => n.kind === 'repeat'))
  await st('PATCH', `/repeats/${r2}`, { enabled: true }, 400)
})
test('tapisan disimpan: kiraan ikut akses, kongsi, sematan dan hak ubah', async () => {
  const st = client(); await st('POST', '/auth/login', { email: 'staf@kerja.test', password: 'rahsia123' }); const sid = (await st('GET', '/me')).id
  const p = await mk('umum', 'TAP'), q = await mk('umum', 'TPR', 'private'), url = (x: any) => `/projects/${x.id}/items`, d = today()
  const a = await admin('POST', url(p), { title: 'Lewat', due_date: addDays(d, -2), assignee_id: sid, priority: 3 }); await admin('POST', url(p), { title: 'Minggu', due_date: addDays(d, 6), assignee_id: adminId }); await admin('POST', url(p), { title: 'Lepas', due_date: addDays(d, 7) }); await admin('POST', url(q), { title: 'Sulit', due_date: addDays(d, -1) })
  const find = async (j: any, s: string) => (await j('GET', `/search?${s}`)).map((i: any) => i.title).sort(), pq = `project=${p.id},${q.id}`
  assert.deepEqual(await find(admin, `${pq}&when=overdue`), ['Lewat', 'Sulit']); assert.deepEqual(await find(st, `${pq}&when=overdue`), ['Lewat']); assert.deepEqual(await find(admin, `${pq}&state=overdue`), ['Lewat', 'Sulit'])
  assert.deepEqual(await find(admin, `${pq}&when=week`), ['Minggu']); assert.deepEqual(await find(st, `${pq}&assignee=me`), ['Lewat']); assert.deepEqual(await find(admin, `${pq}&assignee=me,none&when=month`), ['Lepas', 'Minggu']); assert.deepEqual(await find(admin, `${pq}&priority=3,2`), ['Lewat'])
  const v = { name: 'Lewat', color: '#D0401F', query: { project: `${q.id},${p.id}`, when: 'overdue', buang: 'x' }, shared: false, pinned: true }
  await admin('POST', '/views', { ...v, query: { sort: 'due' } }, 400); await admin('POST', '/views', { ...v, color: 'red' }, 400)
  const { id } = await admin('POST', '/views', v), see = async (j: any) => (await j('GET', '/views')).views.find((x: any) => x.id === id)
  let x = await see(admin); assert.equal(x.count, 2); assert.equal(x.pinned, true); assert.equal(x.query.buang, undefined); assert.equal(await see(st), undefined); await st('PUT', `/views/${id}/pin`, { on: true }, 404)
  await admin('PATCH', `/views/${id}`, { shared: true }); x = await see(st); assert.equal(x.count, 1); assert.equal(x.can_edit, false); assert.equal(x.pinned, false)
  await st('PUT', `/views/${id}/pin`, { on: true }); assert.equal((await see(st)).pinned, true); await st('PATCH', `/views/${id}`, { name: 'x' }, 403); await st('DELETE', `/views/${id}`, undefined, 403)
  await outsider('PATCH', `/views/${id}`, { name: 'x' }, 404); assert.equal(await see(outsider), undefined)
  await admin('PATCH', `/items/${a.id}`, { status_id: p.statuses.at(-1).id }); assert.equal((await see(st)).count, 0)
  await admin('PATCH', `/views/${id}`, { shared: false }); await admin('PATCH', `/views/${id}`, { shared: true }); assert.equal((await see(st)).pinned, false)
  // Admin boleh urus tapisan yang dikongsi orang lain, tetapi tidak nampak yang peribadi.
  const s = await st('POST', '/views', { ...v, name: 'Staff' }); await admin('DELETE', `/views/${s.id}`, undefined, 404); await st('PATCH', `/views/${s.id}`, { shared: true }); await admin('DELETE', `/views/${s.id}`)
  assert.equal((await st('GET', '/views')).quick.mine, (await st('GET', '/search?assignee=me&state=open&semua=1')).length)
})
test('jejak masa: rekod, had sehari, helaian, hak dan ringkasan', async () => {
  const st = client(); await st('POST', '/auth/login', { email: 'staf@kerja.test', password: 'rahsia123' }); const sid = (await st('GET', '/me')).id
  const p = await mk('umum', 'MSA'), q = await mk('finance', 'MSB'), t = today(), mon = addDays(t, -6), a = await admin('POST', `/projects/${p.id}/items`, { title: 'Ukur masa', estimate: 60 }), b = await st('POST', `/projects/${p.id}/items`, { title: 'Kedua', assignee_id: sid }), tut = await admin('POST', `/projects/${q.id}/items`, { title: 'Tiada masa', vals: Object.fromEntries(q.fields.filter((f: any) => f.required).map((f: any) => [f.id, 1])) }), url = `/items/${a.id}/time`
  await outsider('POST', url, { mins: 5, day: t }, 404); await st('POST', url, { mins: 0, day: t }, 400); await st('POST', url, { mins: 5, day: addDays(t, 1) }, 400); await admin('POST', `/items/${tut.id}/time`, { mins: 5, day: t }, 400)
  await st('POST', url, { mins: 40, day: t, note: 'Mula' }); await st('POST', url, { mins: 50, day: t, note: 'Sambung' }); await admin('POST', url, { mins: 30, day: t })
  let i = await st('GET', `/items/${a.id}`); assert.deepEqual([i.estimate, i.spent, i.times.length], [60, 120, 3])
  await st('POST', `/items/${b.id}/time`, { mins: 1400, day: t }, 400); assert.equal((await st('GET', `/items/${b.id}`)).spent, 0)
  const mineL = i.times.find((w: any) => w.note === 'Mula'), adm = i.times.find((w: any) => w.user_id !== sid)
  await st('PATCH', `/time/${adm.id}`, { mins: 1 }, 403); await st('DELETE', `/time/${adm.id}`, undefined, 403); await outsider('DELETE', `/time/${mineL.id}`, undefined, 404); await st('PATCH', `/time/${mineL.id}`, { mins: 1440 }, 400); await st('PATCH', `/time/${mineL.id}`, { mins: 45 })
  const cell = (item_id: number, mins: number, want = 200, day = t) => st('PUT', '/time/cell', { item_id, day, mins }, want), week = async () => (await st('GET', `/time/week?from=${mon}`)).rows.find((r: any) => r.id === a.id)
  assert.equal((await week()).days[t], 95); await cell(a.id, 100); assert.equal((await week()).days[t], 100); await cell(a.id, 30); assert.deepEqual([(await week()).days[t], (await week()).notes[t]], [30, 'Mula']); await cell(a.id, 0); assert.equal(await week(), undefined); await cell(a.id, 75)
  assert.equal((await st('GET', `/time/week?from=${mon}`)).lead, false); await st('GET', `/time/team?from=${mon}`, undefined, 403); await st('GET', '/time/logs', undefined, 403); await admin('GET', '/time/week?from=x', undefined, 400)
  const team = await admin('GET', `/time/team?from=${mon}`); assert.equal(team.people.find((x: any) => x.id === sid).days[t], 75); assert.equal(team.projects.find((x: any) => x.id === p.id).mins, 105)
  const r = await st('GET', `/projects/${p.id}/time?from=${mon}`); assert.deepEqual([r.people.map((x: any) => x.mins), r.days, r.items], [[75, 30], [{ day: t, mins: 105 }], [{ id: a.id, mins: 105 }]]); await outsider('GET', `/projects/${p.id}/time`, undefined, 404)
  assert.equal((await st('GET', `/time/logs?project=${p.id}`)).length, 2); assert.ok((await st('GET', '/time/pick')).some((x: any) => x.id === b.id)); assert.ok(!(await st('GET', '/time/pick?q=Tiada%20masa')).length)
  await admin('PATCH', `/projects/${p.id}`, { lead_id: sid }); assert.equal((await st('GET', `/time/team?from=${mon}`)).projects.length, 1)
  await runAlerts(db); await runAlerts(db); assert.equal((await st('GET', '/notifications')).filter((n: any) => n.kind === 'over').length, 1)
  await admin('PATCH', `/items/${a.id}`, { estimate: null }); assert.equal((await st('GET', `/items/${a.id}`)).estimate, null)
})
test('timer: satu setiap orang, tukar kerja merekod masa, timer terlupa', async () => {
  const st = client(); await st('POST', '/auth/login', { email: 'staf@kerja.test', password: 'rahsia123' }); const sid = (await st('GET', '/me')).id
  const p = await mk('umum', 'TMR'), t = today(), [a, b] = [await st('POST', `/projects/${p.id}/items`, { title: 'Satu' }), await st('POST', `/projects/${p.id}/items`, { title: 'Dua' })], back = (n: number) => db.q(`UPDATE timers SET started_at=now()-make_interval(mins=>$1) WHERE user_id=$2`, [n, sid]), spent = async (i: any) => (await st('GET', `/items/${i.id}`)).spent
  assert.equal(await st('GET', '/timer'), null); await st('POST', '/timer', { item_id: a.id }); assert.equal((await st('GET', '/timer')).code, 'TMR-1'); await back(25); await st('POST', '/timer', { item_id: a.id }); assert.ok((await st('GET', '/timer')).secs >= 1500)
  await Promise.all([st('POST', '/timer', { item_id: b.id }), st('POST', '/timer', { item_id: b.id })]); assert.deepEqual([await spent(a), (await st('GET', '/timer')).item_id], [25, b.id])
  await st('POST', '/timer/stop', { item_id: a.id, mins: 5, day: t }, 409); await st('POST', '/timer/stop', { item_id: b.id, mins: 5, day: t, note: 'Siap' }); await st('POST', '/timer/stop', { item_id: b.id, mins: 5, day: t }, 409); assert.equal(await spent(b), 5)
  await st('POST', '/timer', { item_id: a.id }); await back(800); await st('POST', '/timer', { item_id: b.id }, 409); await runAlerts(db); await runAlerts(db); assert.equal((await st('GET', '/notifications')).filter((n: any) => n.kind === 'timer').length, 1)
  await st('DELETE', '/timer'); assert.equal(await st('GET', '/timer'), null); assert.equal(await spent(a), 25)
  const v = client(); await v('POST', '/auth/login', { email: 'staf@kerja.test', password: 'rahsia123' }); await db.q(`UPDATE memberships SET role='viewer' WHERE user_id=$1`, [sid]); await v('POST', '/timer', { item_id: a.id }, 403); await db.q(`UPDATE memberships SET role='member' WHERE user_id=$1`, [sid])
})
test('laporan sprint: sejarah penuh, tutup, velocity, hak dan alert', async () => {
  const p = await mk('it', 'BRN'), url = `/projects/${p.id}/sprints`, S = (name: string) => admin('POST', url, { name, goal: '', start_date: null, end_date: null }), add = (title: string, o: any) => admin('POST', `/projects/${p.id}/items`, { title, ...o }), t = today()
  await S('A'); await S('B'); const [a, b] = (await admin('GET', `/projects/${p.id}`)).sprints, done = p.statuses.find((s: any) => s.category === 'done').id, fin = (i: any) => db.q(`UPDATE items SET status_id=$1,done_at=now() WHERE id=$2`, [done, i.id])
  const [x, y, z] = [await add('X', { sprint_id: a.id, points: 3 }), await add('Y', { sprint_id: a.id, points: 5 }), await add('Z', { sprint_id: a.id, points: 1 })]; await admin('GET', `${url}/${a.id}/report`, undefined, 400)
  await admin('POST', `${url}/${a.id}/start`, { end_date: addDays(t, -1) }, 400); await admin('POST', `${url}/${a.id}/start`, { end_date: addDays(t, 6), goal: 'Laju' })
  await new Promise(r => setTimeout(r, 5)); await fin(x); await add('Baru', { sprint_id: a.id, points: 2 }); await admin('PATCH', `/items/${z.id}`, { sprint_id: null }); await admin('PATCH', `/items/${y.id}`, { points: 8 })
  const rep = async () => { const r = await admin('GET', `${url}/${a.id}/report`), q = r.units.points; return [q.committed, q.done, q.left, q.added, q.removed, q.remain.at(-1), r.days.length] }; assert.deepEqual(await rep(), [9, 3, 10, 2, 1, 10, 7])
  await outsider('GET', `${url}/${a.id}/report`, undefined, 404); await outsider('GET', `/projects/${p.id}/velocity`, undefined, 404); await outsider('PATCH', `${url}/${a.id}`, { name: 'x' }, 404); await admin('DELETE', `${url}/${a.id}`, undefined, 400); await admin('PATCH', `${url}/${a.id}`, { end_date: addDays(t, -3) }, 400)
  await db.q('UPDATE sprints SET end_date=$1 WHERE id=$2', [addDays(t, -1), a.id]); await runAlerts(db); await runAlerts(db); assert.equal((await admin('GET', '/notifications')).filter((n: any) => n.kind === 'sprint' && n.text.includes(p.name)).length, 1); await db.q('UPDATE sprints SET end_date=$1 WHERE id=$2', [addDays(t, 6), a.id])
  await admin('POST', `${url}/${a.id}/close`, { to: a.id }, 400); await admin('POST', `${url}/${a.id}/close`, { to: b.id }); assert.equal((await admin('GET', `/items/${y.id}`)).sprint_id, b.id); await admin('PATCH', `${url}/${a.id}`, { name: 'x' }, 400)
  await admin('DELETE', `/items/${x.id}`); await db.q('UPDATE items SET points=99 WHERE id=$1', [y.id]); assert.deepEqual(await rep(), [9, 3, 10, 2, 1, 10, 7]); assert.equal((await admin('GET', `${url}/${a.id}/report`)).items.find((i: any) => i.id === x.id).title, null)
  const v = await admin('GET', `/projects/${p.id}/velocity`); assert.deepEqual([v.sprints.map((s: any) => [s.name, s.points.committed, s.points.done]), v.backlog.points], [[['A', 9, 3]], 1])
  await admin('DELETE', `${url}/${b.id}`); assert.equal((await admin('GET', `/items/${y.id}`)).sprint_id, null); await db.q('DELETE FROM projects WHERE id=$1', [p.id])
})
test('versi: kumpul, keluarkan, nota, kunci, hak dan alert', async () => {
  const p = await mk('it', 'REL'), url = `/projects/${p.id}/releases`, V = (name: string, due_date: string | null = null, st = 200) => admin('POST', url, { name, about: '', due_date }, st), add = (title: string, o: any = {}) => admin('POST', `/projects/${p.id}/items`, { title, ...o }), t = today(), done = p.statuses.find((s: any) => s.category === 'done').id
  const a = (await V('1.0', addDays(t, -1))).id, b = (await V('1.1')).id; await V('1.0', null, 409); const x = await add('X', { release_id: a }), y = await add('Y'), z = await add('Z')
  assert.equal((await admin('POST', `${url}/${a}/items`, { ids: [x.id, y.id] })).n, 1); await outsider('POST', `${url}/${a}/items`, { ids: [z.id] }, 404); await outsider('PATCH', `${url}/${a}`, { name: 'q' }, 404)
  await runAlerts(db); await runAlerts(db); const late = (await admin('GET', '/notifications')).filter((n: any) => n.kind === 'release' && n.link === `/p/${p.id}/release?versi=${a}`); assert.equal(late.length, 1)
  const go = { date: t, notes: '- X', to: b }; await admin('POST', `${url}/${a}/release`, go, 400); await db.q('UPDATE items SET status_id=$1,done_at=now() WHERE id=$2', [done, x.id])
  await admin('POST', `${url}/${a}/release`, { ...go, date: addDays(t, 1) }, 400); await admin('POST', `${url}/${a}/release`, { ...go, to: a }, 400); assert.equal((await admin('POST', `${url}/${a}/release`, go)).moved, 1)
  assert.deepEqual([(await admin('GET', `/items/${x.id}`)).release_name, (await admin('GET', `/items/${y.id}`)).release_name], ['1.0', '1.1']); assert.equal((await admin('GET', `/projects/${p.id}`)).releases.find((r: any) => r.id === a).notes, '- X')
  await admin('PATCH', `/items/${x.id}`, { release_id: null }, 400); await admin('PATCH', `/items/${z.id}`, { release_id: a }, 400); assert.equal((await admin('POST', `${url}/${b}/items`, { ids: [x.id, z.id] })).n, 1); await admin('POST', `${url}/${a}/items`, { ids: [z.id] }, 400); await admin('DELETE', `${url}/${a}`, undefined, 400); await admin('POST', `${url}/${a}/release`, go, 400)
  assert.ok((await admin('GET', '/search?q=1.1')).some((i: any) => i.id === z.id)); await admin('POST', `${url}/${a}/reopen`); await admin('DELETE', `${url}/${a}`); assert.equal((await admin('GET', `/items/${x.id}`)).release_id, null)
  const q = await mk('it', 'RE2'); const other = await admin('POST', `/projects/${q.id}/items`, { title: 'lain' }); await admin('PATCH', `/items/${other.id}`, { release_id: b }, 400); assert.equal((await admin('POST', `${url}/${b}/items`, { ids: [other.id] })).n, 0); for (const k of [p, q]) await db.q('DELETE FROM projects WHERE id=$1', [k.id])
})

test('repo: GitHub, GitLab dan Bitbucket menggerakkan kerja', async () => {
  const p = await mk('it', 'GIT'), at = `/projects/${p.id}/repos`, add = (title: string) => admin('POST', `/projects/${p.id}/items`, { title }), get = (i: any) => admin('GET', `/items/${i.id}`)
  const st = (f: (s: any) => boolean) => p.statuses.find(f)
  const other = client(), { token } = await admin('POST', '/invites', { email: 'git@x.test', role: 'member' }); await other('POST', `/invites/${token}/accept`, { name: 'Git', password: 'rahsia123' }); await other('POST', at, { kind: 'github' }, 403); await other('GET', at, undefined, 403)
  const conn = async (kind: string, pid = at) => { const x = await admin('POST', pid, { kind }), r = (await admin('GET', pid)).repos.find((r: any) => r.id === x.id); assert.ok(!JSON.stringify(r).includes(x.secret)); return { ...x, path: new URL(r.hook).pathname } }
  const post = async (path: string, headers: Record<string, string>, raw: string, want = 200) => { const r = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw }); assert.equal(r.status, want, await r.text()) }
  const gh = await conn('github'), hub = (b: any, ev = 'pull_request', want = 200, key = gh.secret) => { const raw = JSON.stringify(b); return post(gh.path, { 'x-github-event': ev, 'x-hub-signature-256': sign(key, raw) }, raw, want) }
  const repository = { full_name: 'acme/web', html_url: 'https://github.com/acme/web' }, pr = (o: any) => ({ repository, pull_request: { number: 7, title: 'Login', state: 'open', html_url: 'https://github.com/acme/web/pull/7', head: { ref: 'git-1-login' }, user: { login: 'ravi' }, ...o } })
  const a = await add('Login'), done = st(s => s.category === 'done').id, moves = { branch: null, open: st(s => s.category === 'doing').id, merge: done }
  await admin('PATCH', at, moves); await admin('PATCH', at, { open: 999999 }, 400)

  // Mesej palsu, rosak atau dari tempat lain ditolak tanpa mengubah kerja.
  await post('/hook/' + 'a'.repeat(48), { 'x-github-event': 'push' }, '{}', 404)
  await hub(pr({ merged: true, state: 'closed' }), 'pull_request', 401, 'salah'); assert.equal((await admin('GET', at)).repos[0].error, 'Kod rahsia tidak sepadan')
  await post(gh.path, { 'x-github-event': 'push' }, '{}', 401); await post(gh.path, { 'x-gitlab-event': 'Push Hook', 'x-gitlab-token': gh.secret }, '{}', 400)
  await post(gh.path, { 'x-github-event': 'push', 'x-hub-signature-256': sign(gh.secret, 'x') }, 'x', 400); assert.equal((await get(a)).dev.length, 0)

  await hub({ zen: 'x', repository }, 'ping'); let r = (await admin('GET', at)).repos[0]; assert.deepEqual([r.name, r.error, !!r.seen_at], ['acme/web', null, true])
  await hub({ ref: 'refs/heads/GIT-1-login', repository, commits: [{ id: 'abc1234', message: 'Mula GIT-1 dan GIT-999\n\nbutiran', url: 'javascript:alert(1)', author: { name: 'Ravi' }, timestamp: '2026-01-02T03:04:05Z' }] }, 'push')
  let i = await get(a); assert.equal(i.code, 'GIT-1'); assert.deepEqual(i.dev.map((x: any) => x.kind).sort(), ['branch', 'commit']); assert.equal(i.dev.find((x: any) => x.kind === 'commit').url, null); assert.equal(i.status_id, a.status_id ?? p.statuses[0].id)
  await hub(pr({ draft: true })); assert.equal((await get(a)).status_id, p.statuses[0].id)
  await hub(pr({})); await hub(pr({})); i = await get(a); assert.equal(i.status_id, moves.open); assert.equal(i.pr, 'open'); assert.equal(i.activity.filter((x: any) => x.text === 'pull request #7 dibuka').length, 1)
  // Dua PR: kerja siap hanya bila kedua-duanya selesai.
  await hub(pr({ number: 8 })); await hub(pr({ state: 'closed', merged: true })); assert.equal((await get(a)).status_id, moves.open)
  await hub(pr({ number: 8, state: 'closed' })); i = await get(a); assert.equal(i.status_id, done); assert.ok(i.done_at)
  await hub(pr({})); assert.equal((await get(a)).status_id, done); assert.equal((await get(a)).dev.find((x: any) => x.ref === '7').state, 'merged')
  await hub({ ref: 'refs/heads/GIT-1-login', deleted: true, repository, commits: [] }, 'push'); assert.ok(!(await get(a)).dev.some((x: any) => x.kind === 'branch'))

  // Bentuk borang (pilihan asal GitHub), GitLab dan Bitbucket.
  const b = await add('B'), form = new URLSearchParams({ payload: JSON.stringify(pr({ number: 9, title: 'GIT-2', state: 'closed', merged: true, head: { ref: 'x' } })) }).toString()
  await post(gh.path, { 'content-type': 'application/x-www-form-urlencoded', 'x-github-event': 'pull_request', 'x-hub-signature-256': sign(gh.secret, form) }, form); assert.equal((await get(b)).status_id, done)
  const d = await add('C'), gl = await conn('gitlab'), lab = (b: any, want = 200, tok = gl.secret) => post(gl.path, { 'x-gitlab-event': 'x', 'x-gitlab-token': tok }, JSON.stringify(b), want), mr = (state: string) => ({ object_kind: 'merge_request', user: { name: 'Mei' }, project: { path_with_namespace: 'g/api', web_url: 'https://gitlab.com/g/api' }, object_attributes: { iid: 3, title: 'GIT-3 Api', state, source_branch: 'x', url: 'https://gitlab.com/g/api/-/merge_requests/3' } })
  await lab(mr('opened'), 401, 'salah'); await lab(mr('opened')); assert.equal((await get(d)).status_id, moves.open); await lab(mr('merged')); i = await get(d); assert.equal(i.status_id, done); assert.ok(i.activity.some((x: any) => x.text === 'merge request !3 di-merge'))
  const e = await add('D'), bb = await conn('bitbucket'), bit = (ev: string, b: any) => { const raw = JSON.stringify(b); return post(bb.path, { 'x-event-key': ev, 'x-hub-signature': sign(bb.secret, raw) }, raw) }, repo2 = { full_name: 'tim/app', links: { html: { href: 'https://bitbucket.org/tim/app' } } }
  await bit('repo:push', { repository: repo2, push: { changes: [{ old: null, new: { type: 'branch', name: 'feature/GIT-4-x', links: { html: { href: 'https://bitbucket.org/tim/app/branch/x' } } }, commits: [{ hash: 'f00', message: 'GIT-4 a', author: { raw: 'Hafiz <h@x.test>' }, links: {} }] }, { old: { type: 'tag', name: 'GIT-4' }, new: null }] } })
  i = await get(e); assert.deepEqual(i.dev.map((x: any) => x.author ?? x.ref).sort(), ['Hafiz', 'feature/GIT-4-x'])
  await bit('pullrequest:fulfilled', { repository: repo2, pullrequest: { id: 5, title: 'Siap', state: 'MERGED', source: { branch: { name: 'feature/GIT-4-x' } }, links: { html: { href: 'https://bitbucket.org/tim/app/pull-requests/5' } } } }); assert.equal((await get(e)).status_id, done)

  // Kelulusan tidak dilangkau, dan laluan yang tak dibenarkan hanya dicatat.
  const f = await add('E'); await admin('PATCH', `/projects/${p.id}/statuses/${done}`, { needs_approval: true }); for (const _ of [1, 2]) await hub(pr({ number: 20, title: 'GIT-5', state: 'closed', merged: true, head: { ref: 'x' } }))
  i = await get(f); assert.equal(i.approval.status_id, done); assert.notEqual(i.status_id, done); await admin('POST', `/approvals/${i.approval.id}/decide`, { approve: true }); assert.equal((await get(f)).status_id, done)
  const g = await add('F'); await admin('PATCH', `/projects/${p.id}/statuses/${p.statuses[0].id}`, { next_ids: [moves.open] }); await hub(pr({ number: 21, title: 'GIT-6', state: 'closed', merged: true, head: { ref: 'x' } }))
  i = await get(g); assert.equal(i.status_id, p.statuses[0].id); assert.ok(i.activity.some((x: any) => x.text.includes('aliran kerja tidak membenarkannya')))

  // Repo satu project tidak menyentuh project lain, dan kod rahsia lama terbatal.
  const q = await mk('it', 'LAIN'), z = await admin('POST', `/projects/${q.id}/items`, { title: 'Z' }); await hub(pr({ number: 30, title: 'LAIN-1 XGIT-1', head: { ref: 'x' } })); assert.equal((await get(z)).dev.length, 0)
  await admin('DELETE', `/projects/${q.id}/repos/${gh.id}`, undefined, 404); const n = await admin('POST', `${at}/${gh.id}/secret`); await hub({ repository }, 'ping', 401); await hub({ repository }, 'ping', 200, n.secret)
  await admin('DELETE', `${at}/${gh.id}`); assert.equal((await get(a)).dev.length, 0); await hub({ repository }, 'ping', 404, n.secret)
})

const newbie = async (email: string) => { const c = client(), { token } = await admin('POST', '/invites', { email, role: 'member' }); await c('POST', `/invites/${token}/accept`, { name: 'Staff', password: 'rahsia123' }); return [c, (await c('GET', '/me')).id] as const }
const caller = (key: string) => async (method: string, path: string, body?: unknown, want = 200) => {
  const r = await app.request('/api/v1' + path, { method, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), j: any = await r.json(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(j)}`); return j
}
test('API: kunci, akses, nama kepada id, kelulusan dan halaman', async () => {
  const [staff, staffId] = await newbie('api1@x.test'); await db.q('UPDATE sessions SET created_at=now()')
  const p = await admin('POST', '/projects', { name: 'API', key: 'API', template: 'it', visibility: 'org' }), sec = await admin('POST', '/projects', { name: 'Rahsia', key: 'APIX', template: 'it', visibility: 'private' }), full = await admin('GET', `/projects/${p.id}`)
  await staff('POST', '/keys', { name: ' ', can_write: true, days: 30 }, 400); const mk = await staff('POST', '/keys', { name: 'Skrip', can_write: true, days: 30 }), ro = await staff('POST', '/keys', { name: 'Baca', can_write: false, days: null }), adm = await admin('POST', '/keys', { name: 'Admin', can_write: true, days: null })
  const k = caller(mk.key), r = caller(ro.key), a = caller(adm.key); assert.match(mk.key, /^sel_[\w-]{40}$/)
  assert.ok(!JSON.stringify(await db.q('SELECT * FROM api_keys')).includes(mk.key)); assert.ok(!JSON.stringify(await staff('GET', '/keys')).includes(mk.key))
  await caller('sel_salah')('GET', '/me', undefined, 401); assert.equal((await app.request('/api/v1/me')).status, 401); assert.equal((await app.request('/api/me', { headers: { authorization: 'Bearer ' + mk.key } })).status, 401, 'kunci tidak boleh masuk ke API dalaman')
  assert.equal((await k('GET', '/me')).access, 'write'); assert.equal((await r('GET', '/me')).access, 'read')
  const i = await k('POST', '/items', { project: 'api', title: 'Dari luar', assignee: 'A@x.test', priority: 'high', status: full.statuses[1].name.toUpperCase(), due_date: '2027-03-01', estimate_minutes: 90, labels: ['x'] }, 201)
  assert.deepEqual([i.code, i.assignee.id, i.priority, i.status.id, i.due_date, i.estimate_minutes, i.reporter.id], ['API-1', adminId, 'high', full.statuses[1].id, '2027-03-01', 90, staffId]); assert.equal(i.url, `https://kerja.test/p/${p.id}?kerja=${i.id}`)
  await r('POST', '/items', { project: 'API', title: 'x' }, 403); await r('DELETE', '/items/API-1', undefined, 403)
  for (const [b, m] of [[{ titel: 'x' }, /titel/], [{ status: 'Tiada' }, /Tiada.*Options/], [{ priority: 'paling' }, /priority/], [{ due_date: '1/2/2027' }, /due_date/], [{ assignee: 'c@x.test' }, /access/], [{ fields: { Entah: 1 } }, /Entah/], [{ title: '' }, /./], [{ start_date: '2027-04-01' }, /./]] as [any, RegExp][]) assert.match((await k('PATCH', '/items/api-1', b, 400)).error, m)
  assert.equal((await k('PATCH', '/items/API-1', { assignee: null, blocked: 'tunggu' })).assignee, null)
  // Project private kekal tersembunyi, dan setiap syarikat terasing.
  await a('POST', '/items', { project: 'APIX', title: 'sulit' }, 201); for (const x of ['/items/APIX-1', '/projects/APIX', '/items?project=APIX', '/items/APIX-1/comments']) await k('GET', x, undefined, 404); await k('POST', '/items', { project: 'APIX', title: 'x' }, 404); assert.ok(!(await k('GET', '/items?limit=200')).data.some((x: any) => x.project.key === 'APIX'))
  assert.ok(!(await k('GET', '/projects')).data.some((x: any) => x.key === 'APIX')); const lu = await outsider('POST', '/keys', { name: 'L', can_write: true, days: null }); await caller(lu.key)('GET', '/items/API-1', undefined, 404); await outsider('DELETE', `/keys/${mk.id}`, undefined, 404)
  // Kelulusan tidak boleh dipintas melalui API.
  const last = full.statuses.at(-1); await admin('PATCH', `/projects/${p.id}/statuses/${last.id}`, { needs_approval: true }); const w = await k('PATCH', '/items/API-1', { status: last.id }); assert.equal(w.approval_pending, true); assert.notEqual(w.status.id, last.id)
  const n = await k('POST', '/items', { project: 'API', title: 'Terus siap', status: last.name }, 201); assert.equal(n.approval_pending, true)
  const c = await k('POST', '/items/API-1/comments', { text: 'hai' }, 201); assert.equal(c.author.id, staffId); assert.equal((await r('GET', '/items/API-1/comments')).data.length, 1)
  for (let x = 0; x < 3; x++) await k('POST', '/items', { project: 'API', title: 'Hal ' + x }, 201)
  const one = await k('GET', '/items?project=API&limit=2'), two = await k('GET', `/items?project=API&limit=2&after=${one.next}`), three = await k('GET', `/items?project=API&limit=2&after=${two.next}`); assert.deepEqual([one, two, three].map(x => x.data.length), [2, 2, 1]); assert.equal(three.next, null)
  assert.equal((await k('GET', '/items?project=API&q=hal%201')).data.length, 1); assert.equal((await k('GET', '/items?project=API&due_before=2027-03-01')).data.length, 1); await k('GET', '/items?limit=500', undefined, 400); await k('GET', '/items?entah=1', undefined, 400)
  await a('DELETE', '/items/API-2'); await k('DELETE', '/items/API-3'); await k('GET', '/items/API-3', undefined, 404)
  // Setiap laluan dalam dokumentasi wujud, dan bentuk jawapannya sama.
  const doc = await (await app.request('/api/v1/openapi.json')).json() as any; assert.equal(Object.keys(doc.paths).length, new Set(API.map(e => e.path)).size)
  const live: any = { 'items-get': i, 'projects-get': await k('GET', '/projects/API'), me: await k('GET', '/me'), 'items-list': await k('GET', '/items?limit=1'), 'projects-list': await k('GET', '/projects'), 'members-list': await k('GET', '/members'), 'comments-list': await k('GET', '/items/API-1/comments') }
  for (const [id, x] of Object.entries(live)) { const e: any = API.find(q => q.id === id)!.back; assert.deepEqual(Object.keys(x as any).sort(), Object.keys(e).sort(), id); if (e.data) assert.deepEqual(Object.keys((x as any).data[0]).sort(), Object.keys(e.data[0]).sort(), id) }
  // Admin boleh tutup, kunci tamat ditolak, dan ahli yang keluar kehilangan kuncinya.
  await staff('PUT', '/org/keys', { who: 'all' }, 403); await admin('PUT', '/org/keys', { who: 'admin' }); await k('GET', '/me', undefined, 403); await a('GET', '/me'); await staff('POST', '/keys', { name: 'x', can_write: true, days: 30 }, 403); await admin('PUT', '/org/keys', { who: 'all' })
  await db.q(`UPDATE api_keys SET expires_at=now()+interval '3 days',created_at=now()-interval '80 days' WHERE id=$1`, [mk.id]); await runAlerts(db); await runAlerts(db); assert.equal((await staff('GET', '/notifications')).filter((x: any) => x.kind === 'key').length, 1)
  await db.q(`UPDATE api_keys SET expires_at=now()-interval '1 second' WHERE id=$1`, [mk.id]); await k('GET', '/me', undefined, 401)
  await db.q(`UPDATE sessions SET created_at=now()-interval '1 hour' WHERE user_id=$1`, [staffId]); await staff('POST', '/keys', { name: 'x', can_write: true, days: 30 }, 403); await db.q('UPDATE sessions SET created_at=now() WHERE user_id=$1', [staffId])
  let hit = 0; for (let x = 0; x < 130; x++) if ((await app.request('/api/v1/me', { headers: { authorization: 'Bearer ' + ro.key } })).status === 429) hit++; assert.ok(hit > 0 && hit < 60)
  await admin('DELETE', `/keys/${ro.id}`); await r('GET', '/me', undefined, 401); await staff('DELETE', `/keys/${adm.id}`, undefined, 404)
})
test('webhook: gabung, tandatangan, tapisan, cuba semula dan berhenti', async () => {
  const [staff, staffId] = await newbie('api2@x.test')
  const run = async () => { hookLog.length = 0; await hooks.tick(); return hookLog.map(x => x) }, p = await admin('POST', '/projects', { name: 'HK', key: 'HK', template: 'it', visibility: 'org' }), q = await admin('POST', '/projects', { name: 'HL', key: 'HL', template: 'it', visibility: 'org' }), st = (await admin('GET', `/projects/${p.id}`)).statuses
  const all = ['item.created', 'item.updated', 'item.status_changed', 'comment.created', 'approval.requested', 'approval.decided', 'item.deleted']
  await staff('GET', '/webhooks', undefined, 403); await admin('POST', '/webhooks', { name: 'x', url: 'http://a.test', events: all, project_ids: null }, 400); await admin('POST', '/webhooks', { name: 'x', url: 'https://a.test', events: [], project_ids: null }, 400); await outsider('POST', '/webhooks', { name: 'x', url: 'https://a.test', events: all, project_ids: [p.id] }, 400)
  await admin('POST', `/projects/${p.id}/items`, { title: 'sebelum' }); assert.equal((await db.q('SELECT 1 FROM hook_events')).length, 0, 'tiada webhook, tiada rekod')
  const h = await admin('POST', '/webhooks', { name: 'Semua', url: 'https://a.test/h', events: all, project_ids: [p.id] }), s = await admin('POST', '/webhooks', { name: 'Status', url: 'https://b.test/h', events: ['item.status_changed'], project_ids: null })
  await admin('POST', `/projects/${p.id}/rules`, { ...RULE, acts: [{ kind: 'priority', value: 3 }] })
  const i = await staff('POST', `/projects/${p.id}/items`, { title: 'Satu', assignee_id: adminId, due_date: '2027-05-01' }); let got = await run()
  assert.equal(got.length, 1, 'cipta, tugaskan dan automation jadi satu mesej'); const m = got[0]; assert.equal(m.body.event, 'item.created'); assert.equal(m.body.item.priority, 'urgent'); assert.equal(m.body.item.assignee.id, adminId); assert.equal(m.body.actor.id, staffId)
  assert.equal(m.h['webhook-signature'], 'v1,' + createHmac('sha256', Buffer.from(h.secret.slice(6), 'base64')).update(`${m.h['webhook-id']}.${m.h['webhook-timestamp']}.${m.raw}`).digest('base64'))
  await staff('PATCH', `/items/${i.id}`, { status_id: st[1].id, title: 'Dua' }); got = await run(); assert.deepEqual(got.map(x => [x.url, x.body.event]).sort(), [['https://a.test/h', 'item.status_changed'], ['https://b.test/h', 'item.status_changed']]); assert.deepEqual(got[0].body.changes.title, { from: 'Satu', to: 'Dua' }); assert.equal(got[0].body.changes.status.to.name, st[1].name)
  await staff('PATCH', `/items/${i.id}`, { rank: 5 }); assert.equal((await run()).length, 0, 'susunan bukan perubahan')
  await staff('PATCH', `/items/${i.id}`, { assignee_id: null }); got = await run(); assert.deepEqual([got.length, got[0].body.event, got[0].body.changes.assignee.from.id, got[0].body.changes.assignee.to], [1, 'item.updated', adminId, null])
  await staff('POST', `/items/${i.id}/comments`, { body: 'Hai' }); got = await run(); assert.deepEqual([got.length, got[0].body.event, got[0].body.comment.text, got[0].body.actor.id], [1, 'comment.created', 'Hai', staffId])
  await admin('POST', `/projects/${q.id}/items`, { title: 'lain' }); assert.equal((await run()).length, 0, 'project lain')
  await admin('PATCH', `/projects/${p.id}/statuses/${st.at(-1).id}`, { needs_approval: true }); await staff('PATCH', `/items/${i.id}`, { status_id: st.at(-1).id }); got = await run(); assert.deepEqual(got.map(x => x.body.event), ['approval.requested'])
  const ap = (await admin('GET', `/items/${i.id}`)).approval; await admin('POST', `/approvals/${ap.id}/decide`, { approve: true, note: 'ok' }); got = (await run()).filter(x => x.url.includes('a.test')); assert.deepEqual(got.map(x => x.body.event).sort(), ['approval.decided', 'item.status_changed']); assert.equal(got.find(x => x.body.approval)!.body.approval.state, 'approved')
  const im = await admin('POST', `/projects/${p.id}/import`, { rows: [{ title: 'r1' }, { title: 'r2' }] }); await admin('DELETE', `/projects/${p.id}/import/${im.id}`); assert.equal((await run()).length, 0, 'import senyap')
  await admin('DELETE', `/items/${i.id}`); got = await run(); assert.deepEqual([got.length, got[0].body.event, got[0].body.item.code, got[0].body.actor.id], [1, 'item.deleted', i.code, adminId])

  // Gagal: cuba semula dengan isi dan id yang sama, kemudian pulih.
  hookSay = u => u.includes('a.test') ? 500 : 200; const j = await admin('POST', `/projects/${p.id}/items`, { title: 'Tiga' }); const f1 = await run(); assert.equal(f1.length, 1); assert.equal((await run()).length, 0, 'tunggu dahulu')
  let w = (await admin('GET', '/webhooks')).find((x: any) => x.id === h.id); assert.equal(w.error, 'Alamat itu menjawab 500'); assert.equal((await admin('GET', '/channels')).webhook, 'bad')
  hookSay = () => 200; await db.q(`UPDATE hook_sends SET next_at=now() WHERE state='wait'`); const f2 = await run(); assert.equal(f2[0].h['webhook-id'], f1[0].h['webhook-id']); assert.equal(f2[0].raw, f1[0].raw); w = (await admin('GET', '/webhooks')).find((x: any) => x.id === h.id); assert.equal(w.error, null)
  const l = await admin('GET', `/webhooks/${h.id}/sends`); assert.equal(l[0].state, 'ok'); assert.equal(l[0].attempts, 2); await admin('POST', `/webhooks/${h.id}/sends/${l[0].id}/again`); assert.equal((await run()).length, 1); await outsider('GET', `/webhooks/${h.id}/sends/${l[0].id}`, undefined, 404); await outsider('GET', `/webhooks/${h.id}/secret`, undefined, 404)
  // 7 kali gagal: berhenti mencuba. Gagal 3 hari: webhook dimatikan dan admin diberitahu.
  hookSay = () => new Error('ECONNREFUSED'); await admin('PATCH', `/items/${j.id}`, { title: 'Empat' }); for (let x = 0; x < 9; x++) { await db.q(`UPDATE hook_sends SET next_at=now() WHERE state='wait'`); await run() }
  assert.deepEqual((await admin('GET', `/webhooks/${h.id}/sends`)).slice(0, 1).map((x: any) => [x.state, x.attempts]), [['bad', 7]])
  await db.q(`UPDATE webhooks SET bad_since=now()-interval '4 days' WHERE id=$1`, [h.id]); await admin('PATCH', `/items/${j.id}`, { title: 'Lima' }); await run(); w = (await admin('GET', '/webhooks')).find((x: any) => x.id === h.id); assert.equal(w.enabled, false); assert.equal((await admin('GET', '/notifications')).filter((x: any) => x.kind === 'hook').length, 1)
  hookSay = () => 200; await admin('PATCH', `/items/${j.id}`, { title: 'Enam' }); assert.equal((await run()).length, 0); await admin('PATCH', `/webhooks/${h.id}`, { enabled: true }); assert.equal((await admin('POST', `/webhooks/${h.id}/test`)).ok, true)
  const sec = (await admin('POST', `/webhooks/${h.id}/secret`)).secret; assert.notEqual(sec, h.secret); assert.equal((await admin('GET', `/webhooks/${h.id}/secret`)).secret, sec)
  for (const x of [h, s]) await admin('DELETE', `/webhooks/${x.id}`)
})
test('webhook: sambungan sebenar tidak masuk rangkaian dalaman dan tidak ikut redirect', async () => {
  const seen: any[] = [], srv = web((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { seen.push([q.url, q.headers.host, b]); r.writeHead(q.url === '/pindah' ? 302 : 200, { location: '/rahsia' }); r.end('x'.repeat(9000)) }) }); await new Promise<void>(k => srv.listen(0, k)); const port = (srv.address() as any).port
  try {
    for (const u of [`https://127.0.0.1:${port}/`, `https://localhost:${port}/`, `https://[::1]:${port}/`, 'https://169.254.169.254/', 'https://0x7f000001/', 'https://[::ffff:10.0.0.1]/']) await assert.rejects(postOut(u, {}, '{}'), /rangkaian dalaman/, u); await assert.rejects(postOut(`http://localhost:${port}/`, {}, '{}'), /https/); assert.equal(seen.length, 0)
    process.env.ALLOW_PRIVATE_WEBHOOKS = '1'; const r = await postOut(`http://localhost:${port}/a`, { 'content-type': 'application/json' }, '{"é":1}'); assert.equal(r.status, 200); assert.equal(r.reply.length, 1000); assert.deepEqual(seen[0], ['/a', `localhost:${port}`, '{"é":1}'])
    assert.equal((await postOut(`http://localhost:${port}/pindah`, {}, '{}')).status, 302); assert.equal(seen.length, 2)
  } finally { delete process.env.ALLOW_PRIVATE_WEBHOOKS; srv.close() }
})

const B = (s: string) => Buffer.from(s, 'base64url')
const gadget = (n: string) => { const k = createECDH('prime256v1'), auth = Buffer.alloc(16, n); k.generateKeys(); const pub = k.getPublicKey()
  return { sub: { endpoint: `https://push.test/${n}`, keys: { p256dh: pub.toString('base64url'), auth: auth.toString('base64url') }, device: 'Android, Chrome' }, open(b: Buffer) { const salt = b.subarray(0, 16), from = b.subarray(21, 86), h = (i: Buffer, s: Buffer, f: Buffer, l: number) => Buffer.from(hkdfSync('sha256', i, s, f, l)), ikm = h(k.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), pub, from]), 32), d = createDecipheriv('aes-128-gcm', h(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), h(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12)); d.setAuthTag(b.subarray(-16)); const o = Buffer.concat([d.update(b.subarray(86, -16)), d.final()]); assert.equal(o.at(-1), 2); return JSON.parse(o.subarray(0, -1).toString()) } } }
test('push: isi dikunci sama seperti contoh dalam RFC 8291', () => {
  const e = createECDH('prime256v1'); e.setPrivateKey(B('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'))
  assert.equal(seal('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', B('DGv6ra1nlYgDCS1FRnbzlw'), e).toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
})
test('push: hidupkan, gabung, senyap, matikan dan log keluar', async () => {
  const [u, uid] = await newbie('push1@x.test'); await u('PATCH', '/me', { lang: 'ms' }); const a = gadget('a'), p = await admin('POST', '/projects', { name: 'PU', key: 'PU', template: 'it', visibility: 'org' }), day = new Date(); day.setUTCHours(4, 0, 0, 0)
  await db.q('UPDATE notifications SET push_at=now()')
  const run = async (wait = 30) => { pushLog.length = 0; await db.q(`UPDATE users SET push_at=NULL`); await db.q(`UPDATE push_subs SET created_at=now()-interval '1 day'`); await db.q(`UPDATE notifications SET created_at=$1::timestamptz-make_interval(secs=>$2) WHERE push_at IS NULL AND user_id=$3`, [day.toISOString(), wait, uid]); await db.q(`UPDATE push_subs SET created_at=$1::timestamptz-interval '1 day'`, [day.toISOString()]); await push.tick(day); return pushLog.map(x => x) }
  await u('POST', '/push', { ...a.sub, endpoint: 'http://push.test/a' }, 400); await u('POST', '/push', { ...a.sub, keys: { ...a.sub.keys, auth: 'eA' } }, 400); await u('POST', '/push/test', undefined, 404)
  await u('POST', '/push', { ...a.sub, hello: true }); assert.equal(pushLog.length, 1); assert.equal(a.open(pushLog[0].body).tag, 'uji')
  // Pengenalan server (VAPID) sah dan untuk alamat push itu sahaja.
  const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(pushLog[0].h.authorization)!, [h1, b1, s1] = t.split('.'), pub = B(k), claim = JSON.parse(B(b1).toString()); assert.equal(claim.aud, 'https://push.test'); assert.equal(claim.sub, 'https://kerja.test'); assert.ok(claim.exp * 1000 - Date.now() < 86400_000)
  assert.ok(verify('sha256', Buffer.from(`${h1}.${b1}`), { key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } }), dsaEncoding: 'ieee-p1363' }, B(s1))); assert.equal((await u('GET', '/push')).key, k)
  const add = (title: string) => admin('POST', `/projects/${p.id}/items`, { title, assignee_id: uid }), i = await add('Satu'); assert.equal((await run(5)).length, 0, 'tunggu 15 saat'); let g = await run(); assert.equal(g.length, 1); let n = a.open(g[0].body); assert.match(n.body, /Satu/); assert.equal(n.url, `https://kerja.test/?org=${n.url.match(/org=(\d+)/)[1]}&kerja=${i.id}`); assert.equal(n.n, 1); assert.equal((await run()).length, 0)
  await add('Dua'); await add('Tiga'); g = await run(); assert.equal(g.length, 1, 'digabung'); n = a.open(g[0].body); assert.match(n.title, /2 alert baru/); assert.match(n.body, /Dua[\s\S]*Tiga/); assert.match(n.url, /alert=1/)
  await add('Dibaca'); await u('POST', '/notifications/read', {}); assert.equal((await run()).length, 0, 'sudah dibaca'); await add('Malam'); day.setUTCHours(18); assert.equal((await run()).length, 0, '2 pagi'); day.setUTCHours(4); assert.equal((await run()).length, 1)
  await u('PATCH', '/push', { level: 'off' }); await add('Tutup'); assert.equal((await run()).length, 0); await u('PATCH', '/push', { level: 'important' }); await run()
  // Server push sibuk: cuba lagi. Langganan mati: buang.
  pushSay = () => 503; await add('Sibuk'); assert.equal((await run()).length, 1); pushSay = () => 201; await db.q('UPDATE push_outbox SET next_at=now()'); assert.equal((await run()).length, 1); assert.equal((await db.q('SELECT 1 FROM push_outbox')).length, 0)
  pushSay = () => 410; await add('Mati'); await run(); assert.equal((await u('GET', '/push')).devices.length, 0); pushSay = () => 201; assert.ok((await u('POST', '/push', a.sub)).id, 'langganan mati boleh disambung sendiri')
  // Dimatikan dari peranti lain: tidak menyambung sendiri, hanya bila orang itu tekan Hidupkan.
  const d = (await u('GET', '/push')).devices[0]; assert.equal(d.here, true); await admin('DELETE', `/push/${d.id}`, undefined, 404); await u('DELETE', `/push/${d.id}`); assert.deepEqual(await u('POST', '/push', a.sub), { off: true }); await u('POST', '/push', { ...a.sub, hello: true })
  // Orang lain log masuk pada phone yang sama: alert orang pertama berhenti di situ.
  const [v] = await newbie('push2@x.test'); await v('POST', '/push', { ...a.sub, hello: true }); assert.equal((await u('GET', '/push')).devices.length, 0); assert.equal((await v('GET', '/push')).devices.length, 1)
  await v('POST', '/auth/logout'); assert.equal((await db.q(`SELECT 1 FROM push_subs WHERE endpoint=$1`, [a.sub.endpoint])).length, 0)
  await u('POST', '/push', { ...a.sub, hello: true }); await add('Tamat'); await db.q(`UPDATE sessions SET expires_at=now()-interval '1 second' WHERE user_id=$1`, [uid]); assert.equal((await run()).length, 0, 'sesi tamat')
  await db.q(`UPDATE sessions SET expires_at=now()+interval '5 days' WHERE user_id=$1`, [uid]); await u('GET', '/me'); assert.ok((await db.q(`SELECT 1 FROM sessions WHERE user_id=$1 AND expires_at>now()+interval '29 days'`, [uid])).length, 'sesi disambung')
})

test('Pelan: had orang, bayaran melalui gateway, tempoh ihsan dan kunci baca sahaja', async () => {
  const [boss, bossId] = await newbie('bos@x.test'), [org] = await db.q('SELECT org_id id FROM memberships WHERE user_id=$1', [bossId]), post = (kind: string, body: string, headers: Record<string, string> = {}) => app.request('/api/pay/' + kind, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } })
  await db.q("UPDATE memberships SET role='admin' WHERE user_id=$1 AND org_id=$2", [bossId, org.id])
  // Email dalam senarai pemilik tetapi belum disahkan tidak mendapat apa-apa.
  process.env.PLATFORM_ADMINS = 'BOS@x.test'; await db.q('UPDATE users SET verified_at=NULL WHERE id=$1', [bossId]); await boss('GET', '/platform', undefined, 403)
  await db.q('UPDATE users SET verified_at=now() WHERE id=$1', [bossId]); await outsider('GET', '/platform', undefined, 403); assert.equal((await boss('GET', '/me')).owner, true)
  assert.equal((await boss('GET', '/billing')).on, false)

  // Syarikat pelanggan yang berasingan.
  const c = client(); await c('POST', '/auth/signup', { name: 'Pelanggan', email: 'pel@x.test', password: 'rahsia123', workspace: 'Kedai' }); const cid = (await c('GET', '/me')).id, [co] = await db.q('SELECT org_id id FROM memberships WHERE user_id=$1', [cid])
  await db.q("UPDATE sessions SET created_at=now()-interval '1 hour' WHERE user_id=$1", [bossId]); await boss('PUT', '/platform/gateways/bank', { sandbox: false, conf: {} }, 403); await db.q('UPDATE sessions SET created_at=now()')
  await boss('PATCH', '/platform', { exempt: true }); await boss('PATCH', '/platform', { enabled: true, seller: 'Kedai Selaras' })
  const plans = (await boss('GET', '/platform')).plans, team = plans.find((p: any) => p.name === 'Team'); assert.equal((await boss('GET', '/billing')).on, false, 'syarikat pemilik dikecualikan')
  assert.equal((await db.q('SELECT count(*)::int n FROM orgs o WHERE NOT plan_exempt AND plan_until IS NULL'))[0].n, 0, 'semua syarikat sedia ada dapat 30 hari')
  { const t = (await c('GET', '/me')).plan; assert.equal(t.name, 'Bisnes'); assert.equal(t.mods.length, 8); await db.q('UPDATE orgs SET plan_id=NULL,plan_until=NULL WHERE id=$1', [co.id]) }

  // Had 5 orang: jemputan yang belum diterima turut dikira, dan tempat disemak sekali lagi semasa menyertai.
  const inv: string[] = []; for (let i = 0; i < 4; i++) inv.push((await c('POST', '/invites', { email: `k${i}@x.test`, role: 'member' })).token)
  await c('POST', '/invites', { email: 'k9@x.test', role: 'member' }, 403); await c('POST', '/invites', { email: 'k3@x.test', role: 'member' })
  for (let i = 0; i < 3; i++) await client()('POST', `/invites/${inv[i]}/accept`, { name: 'K' + i, password: 'rahsia123' })
  await db.q("INSERT INTO memberships SELECT $1,id,'member' FROM users WHERE email='bos@x.test'", [co.id]); await client()('POST', `/invites/${inv[3]}/accept`, { name: 'K3', password: 'rahsia123' }, 403); assert.equal((await db.q("SELECT used_at FROM invites WHERE email='k3@x.test' ORDER BY id LIMIT 1"))[0].used_at, null)

  // Gateway: kunci diuji sebelum disimpan, tidak pernah dipulangkan, dan mod ujian hanya untuk pemilik.
  const conf = { key: 'kunci-rahsia-1', sign: 'tanda-rahsia-2', collection: 'abc' }
  paySay = () => new Response('{}', { status: 401 }); await boss('PUT', '/platform/gateways/billplz', { sandbox: true, conf }, 400)
  paySay = u => u.endsWith('/bills') ? Response.json({ id: 'BP1', url: 'https://www.billplz-sandbox.com/bills/BP1' }) : Response.json({ id: 'abc' }); await boss('PUT', '/platform/gateways/billplz', { sandbox: true, conf }); assert.ok(!JSON.stringify(await boss('GET', '/platform')).includes('rahsia-1'.slice(0, 7)))
  assert.deepEqual((await c('GET', '/billing')).ways, []); await c('POST', '/billing/pay', { plan_id: team.id, cycle: 'month', way: 'billplz' }, 400)
  await boss('PUT', '/platform/gateways/billplz', { sandbox: false, conf: { collection: 'abc' } }, 400); await boss('PUT', '/platform/gateways/billplz', { sandbox: false, conf })
  paySay = u => u.endsWith('/bills') ? Response.json({ id: 'BP1', url: 'https://www.billplz.com/bills/BP1' }) : Response.json({ id: 'BP1', paid: false, state: 'due', paid_amount: 0 })
  const g = await c('POST', '/billing/pay', { plan_id: team.id, cycle: 'month', way: 'billplz' }); assert.equal(g.url, 'https://www.billplz.com/bills/BP1'); assert.ok(new URLSearchParams(payLog.at(-1)!.body).get('callback_url') === 'https://kerja.test/api/pay/billplz')
  const call = (o: Record<string, string>, key = conf.sign) => { const b = { id: 'BP1', paid: 'true', state: 'paid', amount: '5900', paid_amount: '5900', ...o }; return new URLSearchParams({ ...b, x_signature: billplzSign(key, Object.entries(b)) }).toString() }, now = async () => (await c('GET', '/billing'))
  assert.equal((await post('billplz', call({}, 'palsu'))).status, 401); assert.equal((await post('billplz', call({ paid: 'false', state: 'due', paid_amount: '0' }))).status, 200); assert.equal((await now()).state, 'free')
  assert.deepEqual((await Promise.all([1, 2, 3].map(() => post('billplz', call({}))))).map(r => r.status), [200, 200, 200])
  let b = await now(); assert.equal(b.state, 'ok'); assert.equal(b.people, 25); assert.ok(b.days >= 28 && b.days <= 31, 'callback berulang hanya menambah satu bulan'); assert.equal(b.bills.length, 1)
  await client()('POST', `/invites/${inv[3]}/accept`, { name: 'K3', password: 'rahsia123' })

  // Bayaran kurang tidak mengaktifkan apa-apa, dan syarikat lain tidak nampak bil ini.
  paySay = () => Response.json({ id: 'BP2', url: 'https://www.billplz.com/bills/BP2' }); const g2 = await c('POST', '/billing/pay', { plan_id: team.id, cycle: 'year', way: 'billplz' }), until = b.until
  await post('billplz', call({ id: 'BP2', paid_amount: '100' })); assert.equal((await now()).until, until); assert.equal((await boss('GET', '/platform')).wait[0].note, 'Jumlah diterima RM1, bukan RM590'); await outsider('GET', '/billing/bills/' + g2.bill.ref, undefined, 404)
  await c('POST', `/platform/bills/${g2.bill.id}/confirm`, {}, 403); await boss('POST', `/platform/bills/${g2.bill.id}/reject`, { note: 'Kurang' }); await boss('POST', `/platform/bills/${g2.bill.id}/confirm`, {}, 409)

  // Callback hilang: halaman bil bertanya terus kepada penyedia.
  paySay = (u, i) => i.method === 'POST' ? Response.json({ id: 'BP3', url: 'https://www.billplz.com/bills/BP3' }) : Response.json({ id: 'BP3', paid: true, state: 'paid', paid_amount: 5900 })
  const g3 = await c('POST', '/billing/pay', { plan_id: team.id, cycle: 'month', way: 'billplz' }); assert.equal((await c('GET', '/billing/bills/' + g3.bill.ref)).state, 'paid'); assert.ok((await now()).days > 55)

  // senangPay, SecurePay dan Bayarcash.
  await db.q('DELETE FROM gateways'); paySay = (u, i) => u.includes('selaras-semak') ? new Response('{}', { status: 404 }) : u.includes('portals') ? Response.json({ data: [{ portal_key: 'P' }] }) : u.includes('validate') ? Response.json({ credential: true }) : u.includes('payment-intents') ? Response.json({ id: 'pi_1', url: 'https://bayar.test/1' }) : Response.json({ id: JSON.parse(i.body).id, payment: { checkout_url: 'https://doku.test/1' } })
  await boss('PUT', '/platform/gateways/senangpay', { sandbox: false, conf: { client: 'C', secret: 's1', api: 'k' } }); await boss('PUT', '/platform/gateways/securepay', { sandbox: false, conf: { uid: 'U', token: 'T', sum: 'S' } }); await boss('PUT', '/platform/gateways/bayarcash', { sandbox: false, conf: { token: 't', secret: 'z', portal: 'X' } }, 400); await boss('PUT', '/platform/gateways/bayarcash', { sandbox: false, conf: { token: 't', secret: 'z', portal: 'P' } })
  const pay = async (way: string, more = {}) => c('POST', '/billing/pay', { plan_id: team.id, cycle: 'month', way, ...more }), paid = async (ref: string) => (await db.q('SELECT state FROM bills WHERE ref=$1', [ref]))[0].state
  const d = await pay('senangpay'), raw = JSON.stringify({ id: d.bill.ref, order: { amount: 59, currency: 'MYR' }, payment: { status: 'SUCCESS', amount: 59 } }), stamp = '2027-01-01T00:00:00Z'
  assert.equal((await post('senangpay', raw, { 'client-id': 'C', 'request-timestamp': stamp, signature: dokuSign('s1', 'C', stamp, '/api/pay/senangpay', raw) })).status, 200); assert.equal(await paid(d.bill.ref), 'paid')
  await c('POST', '/billing/pay', { plan_id: team.id, cycle: 'month', way: 'securepay' }, 400); const s = await pay('securepay', { phone: '0123456789' }); assert.equal(s.form.action, 'https://securepay.my/api/v1/payments'); const f = s.form.fields; assert.equal(f.checksum, byName('S', { buyer_email: f.buyer_email, buyer_name: f.buyer_name, buyer_phone: f.buyer_phone, callback_url: f.callback_url, order_number: f.order_number, product_description: f.product_description, redirect_url: f.redirect_url, transaction_amount: '59.00', uid: 'U' }))
  const so: Record<string, string> = { order_number: s.bill.ref, payment_status: 'true', transaction_amount: '59.00', currency: 'MYR' }; await post('securepay', new URLSearchParams({ ...so, checksum: byName('S', so) }).toString()); assert.equal(await paid(s.bill.ref), 'paid')
  const k = await pay('bayarcash'), all = ['record_type', 'transaction_id', 'exchange_reference_number', 'exchange_transaction_id', 'order_number', 'currency', 'amount', 'payer_name', 'payer_email', 'payer_bank_name', 'status', 'status_description', 'datetime'], ko: Record<string, string> = Object.fromEntries(all.map(x => [x, ''])); Object.assign(ko, { record_type: 'transaction', order_number: k.bill.ref, currency: 'MYR', amount: '59.00', status: '3' })
  await post('billplz', call({})); await post('bayarcash', new URLSearchParams({ ...ko, checksum: byName('z', ko) }).toString()); assert.equal(await paid(k.bill.ref), 'paid')

  // Pindahan bank dan link sendiri.
  await boss('PUT', '/platform/gateways/bank', { sandbox: false, conf: { bank: 'Bank A', account: '123', holder: 'Selaras' } }); await boss('PUT', '/platform/gateways/link', { sandbox: false, conf: { label: 'Link kami', url: 'http://x.test' } }, 400); await boss('PUT', '/platform/gateways/link', { sandbox: false, conf: { label: 'Link kami', url: 'https://x.test/?r={ref}&a={amount}' } })
  const t = await pay('bank'); assert.equal(t.bill.bank.account, '123'); assert.equal((await pay('bank')).bill.id, t.bill.id); await c('POST', `/billing/bills/${t.bill.ref}/sent`, { note: 'FT001' }); const w = (await boss('GET', '/platform')).wait; assert.equal(w[0].note, 'FT001'); await boss('POST', `/platform/bills/${w[0].id}/confirm`, {}); assert.equal(await paid(t.bill.ref), 'paid')
  const l = await pay('link'); assert.equal(l.url, `https://x.test/?r=${l.bill.ref}&a=59.00`); const { secret } = await boss('GET', '/platform/link-secret'), lb = JSON.stringify({ ref: l.bill.ref, status: 'paid', amount: '59.00' }), ts = Math.floor(Date.now() / 1000)
  await post('link', lb, { 'webhook-id': 'm1', 'webhook-timestamp': String(ts), 'webhook-signature': signed(secret, 'm1', ts, lb) }); assert.equal(await paid(l.bill.ref), 'paid')
  const back = await app.request(`/api/pay/securepay/back?b=${s.bill.ref}`, { method: 'POST', headers: { origin: 'https://securepay.my', 'content-type': 'application/x-www-form-urlencoded' }, body: 'x=1' }); assert.equal(back.status, 303); assert.equal(back.headers.get('location'), '/syarikat/pelan?bil=' + s.bill.ref)

  // Tamat tempoh: tujuh hari ihsan, kemudian baca sahaja kalau melebihi had percuma. Tiada data dibuang.
  const pr = (await c('POST', '/projects', { name: 'Kedai', key: 'KD', template: 'it', visibility: 'org' })).id
  await db.q("UPDATE orgs SET plan_until=now()-interval '2 days' WHERE id=$1", [co.id]); await billing.tick(); await billing.tick(); assert.equal((await now()).state, 'grace'); await c('PATCH', `/projects/${pr}`, { name: 'Kedai 2' }); assert.equal((await db.q("SELECT count(*)::int n FROM notifications WHERE org_id=$1 AND user_id=$2 AND text LIKE 'Pelan Team sudah tamat. Sambung%'", [co.id, cid]))[0].n, 1)
  await db.q("UPDATE orgs SET plan_until=now()-interval '9 days' WHERE id=$1", [co.id]); const me = await c('GET', '/me'); assert.equal(me.plan.locked, true); await c('PATCH', `/projects/${pr}`, { name: 'Tak boleh' }, 403); await c('GET', `/projects/${pr}`); await c('PATCH', '/me', { lang: 'ms' })
  await c('DELETE', `/members/${bossId}`); await c('PATCH', `/projects/${pr}`, { name: 'Boleh semula' })

  // Modul: berkunci dalam pelan percuma, dibuka dengan langganan sendiri, dan bakinya dikreditkan bila pelan dinaik taraf.
  await db.q('UPDATE orgs SET plan_id=NULL,plan_until=NULL WHERE id=$1', [co.id]); assert.deepEqual((await c('GET', '/me')).plan.mods, [])
  await db.q(`INSERT INTO sprints(project_id,name) VALUES($1,'S1')`, [pr]); const sp = (await c('GET', `/projects/${pr}`)).sprints[0].id, it = (await c('POST', `/projects/${pr}/items`, { title: 'Satu' })).id, hook = { name: 'H', url: 'https://x.test/h', events: ['item.created'], project_ids: null }
  const rep = { rule: { freq: 'day', every: 1, days: [], mode: 'date', day: 1, nth: 1, wday: 1, shift: 'none' }, start_date: today(), until: null, lead: 0, length: 1, wait: false, template: { title: 'Harian', subs: [] } }
  const SHUT: [string, string, any?][] = [['POST', '/timer', { item_id: it }], ['GET', '/time/week'], ['GET', `/projects/${pr}/time`], ['GET', `/projects/${pr}/sprints/${sp}/report`], ['GET', `/projects/${pr}/velocity`], ['POST', `/projects/${pr}/releases`, { name: '1.0', about: '', due_date: null }], ['POST', `/projects/${pr}/repeats`, rep], ['PUT', '/telegram', { token: 'x' }], ['POST', '/me/phone', { phone: '0123456789' }], ['POST', `/projects/${pr}/repos`, { kind: 'github' }], ['POST', '/webhooks', hook], ['POST', '/keys', { name: 'k', can_write: false, days: null }]]
  for (const [m, p, b] of SHUT) await c(m, p, b, 403); for (const p of [`/projects/${pr}`, `/projects/${pr}/repeats`, '/timer', '/telegram', '/webhooks', '/keys', '/billing/mods']) await c('GET', p); await c('POST', `/projects/${pr}/sprints`, { name: 'S2', goal: '', start_date: null, end_date: null })
  await c('POST', '/billing/pay', { mods: [], cycle: 'month', way: 'bank' }, 400); await c('POST', '/billing/pay', { cycle: 'month', way: 'bank' }, 404)
  const buy = async (b: any) => { const x = await c('POST', '/billing/pay', { cycle: 'month', way: 'bank', ...b }); await c('POST', `/billing/bills/${x.bill.ref}/sent`, {}); await boss('POST', `/platform/bills/${x.bill.id}/confirm`, {}); return x.bill }, mod = async (k: string) => (await c('GET', '/billing')).mods.find((x: any) => x.key === k)
  const two = await buy({ mods: ['time', 'repeat'] }); assert.equal(two.amount, 3400); assert.equal(two.title, 'Selaras 2 modul, sebulan'); assert.deepEqual((await c('GET', '/me')).plan.mods, ['time', 'repeat']); assert.equal((await c('GET', '/me')).plan.state, 'free')
  await c('GET', '/time/week?from=2026-12-21'); await c('POST', `/projects/${pr}/repeats`, rep); await c('POST', '/keys', { name: 'k', can_write: false, days: null }, 403)
  const u1 = (await mod('time')).until; await buy({ mods: ['time'] }); const d1 = ((await mod('time')).until - u1) / 864e5; assert.ok(d1 >= 28 && d1 <= 31, 'sambung meneruskan tarikh lama')
  // Kerja berulang berhenti semasa berkunci dan tidak dibuang.
  await db.q(`UPDATE org_mods SET until=now()-interval '3 days' WHERE org_id=$1 AND mod='repeat'`, [co.id]); assert.ok((await c('GET', '/me')).plan.mods.includes('repeat'), 'tempoh ihsan'); await billing.tick()
  await db.q(`UPDATE org_mods SET until=now()-interval '8 days' WHERE org_id=$1 AND mod='repeat'`, [co.id]); const cnt = async () => (await db.q('SELECT count(*)::int n FROM items WHERE project_id=$1', [pr]))[0].n, n0 = await cnt(); await runRepeats(db, undefined, new Date(Date.now() + 3 * 864e5)); assert.equal(await cnt(), n0); assert.equal((await c('GET', `/projects/${pr}/repeats`)).length, 1); await billing.tick()
  assert.deepEqual((await db.q(`SELECT text FROM notifications WHERE org_id=$1 AND user_id=$2 AND text LIKE 'Modul Kerja berulang%' ORDER BY id`, [co.id, cid])).map(x => x.text), ['Modul Kerja berulang sudah tamat. Sambung dalam 7 hari sebelum ia dikunci', 'Modul Kerja berulang kini berkunci. Data anda kekal'])
  // Naik taraf ke pelan yang ada Jejak masa: baki modul menjadi hari tambahan, dan modul itu tidak boleh dibeli dua kali.
  await buy({ plan_id: team.id }); const up = await c('GET', '/billing'), days = (up.until - Date.now()) / 864e5; assert.ok(days > 46 && days < 54, 'baki dikreditkan: ' + days); assert.equal((await db.q('SELECT count(*)::int n FROM org_mods WHERE org_id=$1 AND mod=$2', [co.id, 'time']))[0].n, 0)
  await c('POST', '/billing/pay', { mods: ['time'], cycle: 'month', way: 'bank' }, 400); assert.deepEqual(up.open, ['time', 'report', 'release', 'repeat']); await buy({ mods: ['api'] }); await c('POST', '/webhooks', hook)
  // Ahli meminta admin: sekali sahaja seminggu bagi satu modul.
  const kk = client(); await kk('POST', '/auth/login', { email: 'k0@x.test', password: 'rahsia123' }); await kk('POST', '/billing/ask', { mod: 'chat' }); await kk('POST', '/billing/ask', { mod: 'chat' }); assert.equal((await db.q(`SELECT count(*)::int n FROM notifications WHERE user_id=$1 AND text='K0 mahu guna modul WhatsApp dan Telegram'`, [cid]))[0].n, 1)
  await kk('POST', '/billing/pay', { mods: ['chat'], cycle: 'month', way: 'bank' }, 403); await c('PUT', '/platform/mods/time', { month: 500, year: 5000, active: true }, 403); await boss('PUT', '/platform/mods/chat', { month: 500, year: 5000, active: false }); await c('POST', '/billing/pay', { mods: ['chat'], cycle: 'month', way: 'bank' }, 404)

  // Pemilik memantau syarikat: carian, lanjutkan tempoh, tanpa had dan gantung.
  await outsider('GET', '/platform/orgs', undefined, 403); await c('POST', `/platform/orgs/${co.id}/hold`, { why: 'x' }, 403); await db.q('DELETE FROM org_mods WHERE org_id=$1', [co.id])
  const see = async (x = '') => (await boss('GET', '/platform/orgs?q=pel@x.test' + x)).orgs, get = () => boss('GET', `/platform/orgs/${co.id}`); let o = (await see())[0]; assert.equal(o.name, 'Kedai'); assert.equal(o.state, 'paid'); assert.equal(o.cap, 25); assert.ok(o.seen_at); assert.equal((await see('&show=held')).length, 0)
  const worth = (x: any) => (x.until - Date.now()) / 864e5 * x.rate, w0 = worth(await get()); await boss('POST', `/platform/orgs/${co.id}/extend`, { plan_id: team.id, days: 10 }); let o2 = await get(); assert.ok(Math.abs(o2.until - o.until - 10 * 864e5) < 1000); assert.ok(Math.abs(worth(o2) - w0) < 1, 'hari percuma tidak menambah nilai'); assert.equal(o2.log[0].kind, 'extend')
  const biz = plans.find((p: any) => p.name === 'Bisnes'); await boss('POST', `/platform/orgs/${co.id}/extend`, { plan_id: team.id, days: 0 }, 400); await boss('POST', `/platform/orgs/${co.id}/extend`, { plan_id: biz.id, days: 0 }); assert.equal((await get()).plan, 'Bisnes'); assert.equal((await get()).until, o2.until)
  await boss('PATCH', `/platform/orgs/${co.id}`, { exempt: true }); assert.equal((await c('GET', '/me')).plan, null); await boss('PATCH', `/platform/orgs/${co.id}`, { exempt: false })
  await db.q('UPDATE orgs SET api_who=$2 WHERE id=$1', [co.id, 'all']); const key = (await c('POST', '/keys', { name: 'h', can_write: false, days: null })).key ?? (await c('POST', '/keys', { name: 'h2', can_write: false, days: null })).token, v1 = async () => (await app.request('/api/v1/me', { headers: { authorization: 'Bearer ' + key } })).status; assert.equal(await v1(), 200)
  await boss('POST', `/platform/orgs/${org.id}/hold`, { why: 'x' }, 400); await boss('POST', `/platform/orgs/${co.id}/hold`, { why: ' ' }, 400); await boss('POST', `/platform/orgs/${co.id}/hold`, { why: 'Invois belum jelas' })
  assert.equal((await c('GET', '/me')).held, 'Invois belum jelas'); await c('GET', '/projects', undefined, 403); await c('GET', '/notifications', undefined, 403); await c('POST', '/billing/ask', { mod: 'chat' }, 403); await c('GET', `/projects/${pr}`, undefined, 403); assert.equal(await v1(), 403); assert.deepEqual((await see('&show=held')).map((x: any) => x.held_why), ['Invois belum jelas'])
  assert.equal((await db.q(`SELECT count(*)::int n FROM notifications WHERE org_id=$1 AND user_id=$2 AND text='Akaun syarikat digantung: Invois belum jelas'`, [co.id, cid]))[0].n, 1); assert.equal((await db.q('SELECT has_mod($1,$2) ok', [co.id, 'repeat']))[0].ok, false)
  await boss('DELETE', `/platform/orgs/${co.id}/hold`); await c('GET', '/projects'); assert.equal((await c('GET', '/me')).held, null); assert.equal(await v1(), 200)
  await boss('PATCH', '/platform', { enabled: false }); delete process.env.PLATFORM_ADMINS
})

test('panduan mula: project dan kerja pertama dibuat sekali, dan langkah dikira daripada data', async () => {
  const B = client(); await B('POST', '/auth/signup', { name: 'Baru', email: 'mula@x.test', password: 'rahsia123', workspace: 'Kedai Mula' }); assert.equal((await B('GET', '/me')).fresh, true)
  const done = async (f: any) => { const g = await f('GET', '/guide'); return g.on ? g.steps.filter((s: any) => s.done).map((s: any) => s.key).join() : 'off' }; assert.equal(await done(B), '')
  await B('POST', '/guide/start', { lang: 'ms', teams: [] }, 400); await B('POST', '/guide/start', { lang: 'ms', teams: [{ template: 'tiada', name: 'X' }] }, 400)
  // Kerja untuk Finance gagal kerana jumlah wajib, jadi tiada apa pun disimpan.
  await B('POST', '/guide/start', { lang: 'ms', teams: [{ template: 'umum', name: 'Satu' }, { template: 'finance', name: 'Dua', tasks: [{ title: 'Tol' }] }] }, 400); assert.equal((await B('GET', '/projects')).length, 0)
  const r = await B('POST', '/guide/start', { lang: 'en', teams: [{ template: 'umum', name: 'Kedai Mula', tasks: [{ title: 'Satu' }, { title: 'Dua', due_date: '2099-01-02' }] }, { template: 'finance', name: 'Kewangan Mula' }, { template: 'it', name: '7' }] })
  assert.deepEqual(r.map((p: any) => p.key), ['KM', 'KM2', 'IT']); assert.equal((await B('GET', `/projects/${r[0].id}`)).statuses[0].name, 'To do'); assert.equal((await B('GET', '/home')).mine.length, 2)
  await B('POST', '/guide/start', { lang: 'ms', teams: [{ template: 'umum', name: 'Lagi' }] }, 409); assert.equal((await B('GET', '/me')).fresh, false); assert.equal(await done(B), 'project,task,due')
  const { token } = await B('POST', '/invites', { email: 'mula2@x.test', role: 'member' }); assert.equal(await done(B), 'project,task,due,invite')
  const M = client(); await M('POST', `/invites/${token}/accept`, { name: 'Rakan', password: 'rahsia123' }); assert.equal((await M('GET', '/me')).fresh, false); assert.equal(await done(M), ''); await M('POST', '/guide/start', { lang: 'ms', teams: [{ template: 'umum', name: 'X' }] }, 403)
  await M('POST', `/items/${(await B('GET', '/home')).mine[0].id}/comments`, { body: 'hai' }); await M('PATCH', '/me', { theme: '#007f6d' }); assert.equal(await done(M), 'work,theme')
  await B('PATCH', '/guide', { state: 'off' }); assert.equal(await done(B), 'off'); assert.equal(await done(M), 'work,theme')
})

test('papan pantau: susunan sendiri, perkongsian, dan data ikut akses orang yang membuka', async () => {
  await joinOrg('papan@x.test'); const V = await cookieOf('papan@x.test'), as = async (c: string, m: string, p: string, b?: any, want = 200) => { const r = await raw(c, m, p, b && JSON.stringify(b)); const j: any = await r.json(); assert.equal(r.status, want, `${m} ${p} ${JSON.stringify(j)}`); return j }
  const p = await mk('umum', 'PAP', 'private'), today = (await admin('GET', '/me')).today; for (const [t, d] of [['PapA', '2020-01-01'], ['PapB', null], ['PapC', null]] as const) await admin('POST', `/projects/${p.id}/items`, { title: t, due_date: d, assignee_id: adminId })
  const i = (await admin('GET', '/search?q=PapC'))[0], st = p.statuses.at(-1).id; await admin('PATCH', `/items/${i.id}`, { status_id: st })
  const card = { id: 'x1', kind: 'number', w: 1, title: 'Pap', color: '#5347D9', query: { q: 'Pap', palsu: 'x' } }
  await admin('POST', '/boards', { name: 'P', shared: false, cards: [{ ...card, query: {} }] }, 400); await admin('POST', '/boards', { name: 'P', shared: false, cards: [card, card] }, 400); await admin('POST', '/boards', { name: 'P', shared: false, cards: [{ id: 'z', kind: 'lain', w: 1 }] }, 400)
  const { id } = await admin('POST', '/boards', { name: 'Isnin', shared: false, cards: [card, { id: 'x2', kind: 'status', w: 2, projects: [p.id] }] }); assert.deepEqual((await admin('GET', '/boards')).find((b: any) => b.id === id).cards[0].query, { q: 'Pap' })
  assert.ok(!(await as(V, 'GET', '/boards')).some((b: any) => b.id === id)); await as(V, 'PATCH', `/boards/${id}`, { name: 'x' }, 404); await admin('PATCH', `/boards/${id}`, { shared: true })
  assert.equal((await as(V, 'GET', '/boards')).find((b: any) => b.id === id).can_edit, false); await as(V, 'PATCH', `/boards/${id}`, { name: 'x' }, 403); await as(V, 'DELETE', `/boards/${id}`, undefined, 403); assert.ok(!(await outsider('GET', '/boards')).length); await outsider('DELETE', `/boards/${id}`, undefined, 404)
  assert.deepEqual(await admin('GET', '/card/number?q=Pap'), { n: 3, late: 1 }); assert.deepEqual(await as(V, 'GET', '/card/number?q=Pap'), { n: 0, late: 0 }); await admin('GET', '/card/number', undefined, 400); assert.equal((await admin('GET', '/card/list?q=Pap')).length, 3)
  const q = `?projects=${p.id}`; assert.deepEqual(await admin('GET', '/card/status' + q), { todo: 2, doing: 0, done: 1 }); assert.deepEqual(await as(V, 'GET', '/card/status' + q), { todo: 0, doing: 0, done: 0 })
  const f = await admin('GET', '/card/flow' + q); assert.equal(f.length, 8); assert.deepEqual([f[7].created, f[7].done], [3, 1]); assert.ok(f[7].week <= today); assert.deepEqual((await admin('GET', '/card/load' + q)).map((x: any) => [x.open, x.overdue]), [[2, 1]]); assert.equal((await admin('GET', '/card/attention' + q)).length, 1); assert.deepEqual(await as(V, 'GET', '/card/attention' + q), [])
  const s = await admin('POST', `/projects/${p.id}/sprints`, { name: 'S1', goal: '', start_date: null, end_date: null }); await db.q("UPDATE sprints SET state='active' WHERE project_id=$1", [p.id]); assert.ok(s); assert.deepEqual((await admin('GET', '/card/sprints' + q)).map((x: any) => [x.name, x.n]), [['S1', 0]]); assert.equal((await as(V, 'GET', '/card/sprints' + q)).length, 0); await admin('GET', '/card/lain', undefined, 404)
  for (let n = 1; n < 10; n++) await admin('POST', '/boards', { name: 'B' + n, shared: false, cards: [] }); await admin('POST', '/boards', { name: 'lebih', shared: false, cards: [] }, 400); await admin('DELETE', `/boards/${id}`)
})

test('automation: syarat, beritahu, kerja di project lain, kelulusan dan tiada pusingan', async () => {
  const [fin, finId] = await newbie('auto1@x.test'), [lain] = await newbie('auto2@x.test'), a = await mk('it', 'AUA'), b = await mk('umum', 'AUB', 'private'), rule = (p: any, x: any, want = 200) => admin('POST', `/projects/${p.id}/rules`, { ...RULE, ...x }, want), get = (i: number, c = admin) => c('GET', `/items/${i}`), auto = async (c: any) => (await c('GET', '/notifications')).filter((n: any) => n.kind === 'auto')
  await admin('POST', `/projects/${a.id}/fields`, { name: 'Jumlah', kind: 'money', options: [], required: false }); const f = String((await admin('GET', `/projects/${a.id}`)).fields.at(-1).id), done = a.statuses.at(-1).id
  await rule(a, { acts: [] }, 400); await rule(a, { event: 'status', status_id: b.statuses[0].id, acts: [{ kind: 'priority', value: 1 }] }, 400); await rule(a, { event: 'status', status_id: done, acts: [{ kind: 'status', status_id: done }] }, 400); await rule(b, { acts: [{ kind: 'notify', who: [finId], text: '' }] }, 400); await rule(a, { conds: [{ k: 'field', id: f, op: 'gt', v: 'banyak' }], acts: [{ kind: 'priority', value: 1 }] }, 400); await fin('GET', `/projects/${a.id}/rules`, undefined, 403); await fin('POST', `/projects/${a.id}/rules`, { ...RULE, acts: [{ kind: 'priority', value: 1 }] }, 403)
  // Syarat jumlah, dan alert kepada orang tertentu
  await rule(a, { name: 'Besar', conds: [{ k: 'field', id: f, op: 'gt', v: 1000 }], acts: [{ kind: 'notify', who: [finId, 'assignee'], text: 'Semak {kod}' }, { kind: 'priority', value: 3 }] })
  const kecil = await admin('POST', `/projects/${a.id}/items`, { title: 'Kecil', vals: { [f]: 1000 } }); assert.equal(kecil.priority, 1); assert.equal((await auto(fin)).length, 0)
  const besar = await admin('POST', `/projects/${a.id}/items`, { title: 'Besar', vals: { [f]: 1001 } }); assert.equal(besar.priority, 3); assert.equal((await auto(fin))[0].text, `Semak ${besar.code}: ${besar.code} Besar`)
  // Siap di sini, kerja baru di project private. Peraturan balas tidak berpusing.
  const r = await rule(a, { event: 'status', status_id: done, acts: [{ kind: 'create', to: b.id, title: 'Bayar {tajuk}', who: adminId, days: 2 }] }); await rule(b, { acts: [{ kind: 'create', to: a.id, title: 'Balik {tajuk}', who: null, days: null }] })
  await lain('PATCH', `/items/${besar.id}`, { status_id: done }); const nb = await admin('GET', `/projects/${b.id}/items`); assert.deepEqual(nb.map((i: any) => [i.title, i.assignee_id, i.due_date]), [['Bayar Besar', adminId, addDays(today(), 2)]]); assert.equal((await admin('GET', `/projects/${a.id}/items`)).filter((i: any) => i.title.startsWith('Balik')).length, 1); await lain('GET', `/items/${nb[0].id}`, undefined, 404)
  assert.ok((await get(besar.id)).activity.some((x: any) => x.text === `automation: buat ${nb[0].code}`))
  // Project tujuan hilang: perubahan orang itu tetap jadi, ralat dicatat
  await admin('PATCH', `/projects/${b.id}`, { archived: true }); await lain('PATCH', `/items/${kecil.id}`, { status_id: done }); assert.equal((await get(kecil.id)).status_id, done); assert.equal((await admin('GET', `/projects/${a.id}/rules`)).find((x: any) => x.id === r.id).last_note, 'Project tujuan tidak boleh dicapai'); assert.equal((await admin('GET', `/projects/${a.id}/rules/${r.id}/runs`)).length, 2)
  // Subtask semua siap, dan kelulusan tidak dilangkau walaupun pelulus yang menggerakkan
  const c = await mk('umum', 'AUC'), last = c.statuses.at(-1).id; await admin('POST', `/projects/${c.id}/fields`, { name: 'Kod', kind: 'text', options: [], required: true }); const kod = (await admin('GET', `/projects/${c.id}`)).fields[0].id; await admin('PATCH', `/projects/${c.id}/statuses/${last}`, { needs_approval: true, approver_id: adminId }); await rule(c, { event: 'subs', acts: [{ kind: 'status', status_id: last }] }); await rule(c, { conds: [{ k: 'type', v: [c.types[0]] }], acts: [{ kind: 'create', to: 'sub', title: 'Semak {tajuk}', who: null, days: null }] })
  const par = await admin('POST', `/projects/${c.id}/items`, { title: 'Induk', vals: { [kod]: 'K' } }), [kid, ...more] = (await admin('GET', `/projects/${c.id}/items`)).filter((i: any) => i.parent_id === par.id); assert.equal(more.length, 0); assert.equal(kid.title, 'Semak Induk'); assert.equal((await admin('GET', `/projects/${c.id}/items`)).length, 2)
  await admin('PATCH', `/items/${kid.id}`, { status_id: last }); const ip = await get(par.id); assert.notEqual(ip.status_id, last); assert.equal(ip.pending, true)
  // Ditolak
  await rule(c, { event: 'rejected', acts: [{ kind: 'comment', text: 'Sila betulkan {kod}' }] }); await admin('POST', `/approvals/${ip.approval.id}/decide`, { approve: false, note: 'Belum' }); assert.ok((await get(par.id)).comments.some((x: any) => x.body === `Sila betulkan ${par.code}`))
  // Ubah dan matikan
  await admin('PATCH', `/projects/${a.id}/rules/${r.id}`, { enabled: false }); await admin('PATCH', `/projects/${a.id}/rules/${r.id}`, { ...RULE, name: 'Baru', acts: [{ kind: 'priority', value: 0 }] }); const now = (await admin('GET', `/projects/${a.id}/rules`)).find((x: any) => x.id === r.id); assert.deepEqual([now.name, now.enabled, now.event], ['Baru', false, 'created']); await admin('PATCH', `/projects/${b.id}/rules/${r.id}`, { enabled: true }, 404)
})
test('automation ikut masa: sekali bagi setiap tarikh, dan alert pukal dikira', async () => {
  const [st, stId] = await newbie('auto3@x.test'), p = await mk('umum', 'AUD'), t = today(), add = (title: string, due: string | null) => admin('POST', `/projects/${p.id}/items`, { title, due_date: due, assignee_id: stId }), auto = async (c: any) => (await c('GET', '/notifications')).filter((n: any) => n.kind === 'auto')
  for (const [event, days] of [['late', 2], ['soon', 1]] as const) await admin('POST', `/projects/${p.id}/rules`, { ...RULE, event, days, acts: [{ kind: 'notify', who: ['assignee', adminId], text: '' }] })
  const a = await add('TmA', addDays(t, -2)); await add('TmB', addDays(t, -1)); await add('TmC', addDays(t, 1)); await add('TmD', addDays(t, 5)); await add('TmE', addDays(t, -40)); const before = (await auto(admin)).length
  await runTimed(db); await runTimed(db); assert.deepEqual((await auto(st)).map((n: any) => n.text).sort(), [`Lewat 2 hari: ${a.code} TmA`, `Perlu siap dalam 1 hari: AUD-3 TmC`].sort()); assert.equal((await auto(admin)).length, before + 2, 'penulis automation pun diberitahu')
  await admin('PATCH', `/items/${a.id}`, { due_date: addDays(t, 1) }); await runTimed(db); assert.equal((await auto(st)).length, 3, 'tarikh baru, kiraan baru')
  await admin('POST', `/projects/${p.id}/rules`, { ...RULE, acts: [{ kind: 'notify', who: [stId], text: 'Mula' }] })
  await admin('POST', `/projects/${p.id}/items/bulk`, { items: Array.from({ length: 6 }, (_, n) => ({ title: 'P' + n })), link: false }); const l = (await auto(st)).slice(0, 4).map((n: any) => n.text); assert.equal((await auto(st)).length, 7); assert.ok(l.includes('3 lagi kerja daripada automation'), l.join())
})

test('dokumen: akses, giliran menyunting, konflik, versi, susunan, gambar dan kerja yang disebut', async () => {
  await joinOrg('dok@x.test'); await joinOrg('dokv@x.test'); const M = await cookieOf('dok@x.test'), V = await cookieOf('dokv@x.test'), vid = (await db.q("SELECT id FROM users WHERE email='dokv@x.test'"))[0].id; await db.q("UPDATE memberships SET role='viewer' WHERE user_id=$1", [vid])
  const as = async (c: string, m: string, p: string, b?: any, want = 200) => { const r = await raw(c, m, p, b && JSON.stringify(b)); const j: any = await r.json(); assert.equal(r.status, want, `${m} ${p} ${JSON.stringify(j)}`); return j }
  const p = await mk('umum', 'DOK'), T = (...content: any[]) => ({ type: 'doc', content }), P = (text: string, marks?: any[]) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks && { marks }) }] }); assert.ok(p.modules.includes('docs'))
  const i = await admin('POST', `/projects/${p.id}/items`, { title: 'Hantar borang' }), D = `/projects/${p.id}/docs`
  const { id: a } = await admin('POST', D, { title: 'SOP Cuti', body: T(P('Isi 100% penting'), { type: 'paragraph', content: [{ type: 'kerja', attrs: { id: i.id, code: i.code, title: i.title } }] }) }), { id: b } = await admin('POST', D, { title: 'B', parent_id: a })
  await outsider('GET', `/docs/${a}`, undefined, 404); await outsider('GET', D, undefined, 404); await as(V, 'GET', `/docs/${a}`); await as(V, 'POST', D, { title: 'x' }, 403); await as(V, 'POST', `/docs/${a}/edit`, {}, 403); await as(V, 'PATCH', `/docs/${a}`, { rev: 1, title: 'x' }, 403)
  assert.deepEqual((await admin('GET', `/items/${i.id}`)).docs, [{ id: a, title: 'SOP Cuti' }]); assert.equal((await admin('GET', '/docs?q=100%25%20pen')).length, 1); assert.equal((await admin('GET', '/docs?q=sop%25')).length, 0); assert.equal((await outsider('GET', '/docs?q=penting')).length, 0)
  // Isi yang tidak dikenali atau berbahaya ditolak; pautan skrip dibuang.
  for (const bad of [{ type: 'paragraph' }, T({ type: 'script' }), T({ type: 'image', attrs: { src: 'https://jahat.test/x.png' } }), T({ type: 'heading', attrs: { level: 9 } }), T({ type: 'image', attrs: { src: '/api/files/999999' } })]) await admin('PATCH', `/docs/${b}`, { rev: 1, body: bad }, 400)
  await admin('PATCH', `/docs/${b}`, { rev: 1, body: T(P('klik', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]), P('ok', [{ type: 'link', attrs: { href: 'https://a.test', onclick: 'x' } }])) })
  const l = (await admin('GET', `/docs/${b}`)).body.content; assert.deepEqual(l[0].content[0].marks, []); assert.deepEqual(l[1].content[0].marks, [{ type: 'link', attrs: { href: 'https://a.test' } }])
  // Seorang menyunting pada satu masa.
  let r = (await admin('POST', `/docs/${a}/edit`, {})).rev; await as(M, 'POST', `/docs/${a}/edit`, {}, 409); await as(M, 'PATCH', `/docs/${a}`, { rev: r, title: 'x' }, 409); assert.equal((await as(M, 'GET', `/docs/${a}`)).editing, 'Admin')
  await as(M, 'POST', `/docs/${a}/edit`, { force: true }); r = (await as(M, 'PATCH', `/docs/${a}`, { rev: r, title: 'SOP Cuti baru' })).rev; await admin('PATCH', `/docs/${a}`, { rev: r, title: 'y' }, 409); await as(M, 'POST', `/docs/${a}/done`); await admin('PATCH', `/docs/${a}`, { rev: r - 1, title: 'y' }, 409)
  r = (await admin('PATCH', `/docs/${a}`, { rev: r, body: T(P('dua')) })).rev; r = (await admin('PATCH', `/docs/${a}`, { rev: r, body: T(P('tiga')) })).rev
  const v = await as(V, 'GET', `/docs/${a}/versions`); assert.deepEqual(v.map((x: any) => x.title), ['SOP Cuti baru', 'SOP Cuti baru', 'SOP Cuti']); await as(V, 'POST', `/docs/${a}/restore`, { version: v[2].id }, 403); await admin('POST', `/docs/${a}/restore`, { version: v[2].id })
  assert.equal((await admin('GET', `/docs/${a}`)).title, 'SOP Cuti'); assert.equal((await admin('GET', `/docs/${a}/versions`)).length, 4); await admin('GET', `/docs/${b}/versions/${v[2].id}`, undefined, 404)
  // Susunan: paling banyak 4 aras, tiada pusingan.
  const { id: c } = await admin('POST', D, { title: 'C', parent_id: b }), { id: d } = await admin('POST', D, { title: 'D', parent_id: c }); await admin('POST', D, { title: 'E', parent_id: d }, 400); await admin('POST', `/docs/${a}/move`, { parent_id: c, after: null }, 400)
  const { id: e } = await admin('POST', D, { title: 'E' }); await admin('POST', `/docs/${a}/move`, { parent_id: e, after: null }, 400); await admin('POST', `/docs/${e}/move`, { parent_id: null, after: null }); assert.deepEqual((await admin('GET', D)).filter((x: any) => !x.parent_id).map((x: any) => x.id), [e, a])
  // Gambar ikut akses halaman dan dikira dalam ruang simpanan.
  const up = (id: number, name: string, ck: string) => app.request(`/api/docs/${id}/files?name=${name}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', cookie: ck, origin: 'http://localhost' }, body: 'gambar' })
  assert.equal((await up(a, 'x.pdf', M)).status, 400); assert.equal((await up(a, 'x.png', V)).status, 403); const f: any = await (await up(a, 'x.png', M)).json(); assert.equal((await raw(V, 'GET', `/files/${f.id}`)).status, 200); await outsider('GET', `/files/${f.id}`, undefined, 404)
  await admin('PATCH', `/docs/${c}`, { rev: 1, body: T({ type: 'image', attrs: { src: `/api/files/${f.id}`, alt: 'x' } }) }); const p2 = await mk('umum', 'DOL'), { id: z } = await admin('POST', `/projects/${p2.id}/docs`, { title: 'Z' }); await admin('PATCH', `/docs/${z}`, { rev: 1, body: T({ type: 'image', attrs: { src: `/api/files/${f.id}` } }) }, 400); await admin('POST', `/docs/${z}/move`, { parent_id: a, after: null }, 400)
  // Padam: anak naik satu aras, boleh dipulihkan, dan hilang terus selepas 30 hari.
  await as(M, 'DELETE', `/docs/${b}`, undefined, 403); await admin('DELETE', `/docs/${b}`); await admin('GET', `/docs/${b}`, undefined, 404); assert.equal((await admin('GET', D)).find((x: any) => x.id === c).parent_id, a); assert.equal((await admin('GET', `${D}/gone`)).length, 1); await admin('POST', `/docs/${b}/back`, {}); await admin('GET', `/docs/${b}`)
  await admin('DELETE', `/docs/${a}`); await db.q("UPDATE docs SET gone_at=now()-interval '31 days' WHERE id=$1", [a]); await sweepDocs(db); assert.equal((await db.q('SELECT 1 FROM files WHERE id=$1', [f.id])).length, 0); await admin('POST', `/docs/${a}/back`, {}, 404)
  await admin('PATCH', `/projects/${p.id}`, { archived: true }); await admin('PATCH', `/docs/${c}`, { rev: 2, title: 'x' }, 400)
})

test('import terus: Jira, Trello dan Asana, status baru, komen asal dan pembatalan', async () => {
  const g = createApp(db, { mail, files, url: 'https://kerja.test', pull: fake }), A = await cookieOf('a@x.test'), O = await cookieOf('c@x.test'), as = async (m: string, p: string, b?: any, want = 200, ck = A) => { const r = await g.request('/api' + p, { method: m, headers: { 'content-type': 'application/json', cookie: ck, origin: 'http://localhost' }, body: b && JSON.stringify(b) }), j: any = await r.json(); assert.equal(r.status, want, `${m} ${p} ${JSON.stringify(j)}`); return j }
  const p = await mk('umum', 'PUL'), P = `/projects/${p.id}/pull`, J = { source: 'jira', site: 'https://Contoh.atlassian.net/jira', email: 'a@x.test', token: 'rahsia-token' }
  for (const site of ['localhost', '127.0.0.1', 'jahat.test', 'atlassian.net', 'x.atlassian.net.jahat.test', 'jahat.test#.atlassian.net', 'a@b.atlassian.net']) await as('POST', P, { ...J, site }, 400)
  await as('POST', P, J, 404, O); await as('POST', P, { ...J, board: 'APP" OR 1=1' }, 400); const n = await as('POST', P, { ...J, token: 'salah-token' }, 400); assert.match(n.error, /^Jira menolak token/)
  assert.deepEqual((await as('POST', P, J)).map((x: any) => x.id), ['APP', 'OPS']); fakeLog.length = 0; const j = await as('POST', P, { ...J, board: 'APP' }); assert.ok(fakeLog.every(x => x.url.startsWith('https://contoh.atlassian.net/rest/api/3/') && !x.url.includes('rahsia')))
  assert.equal(j.rows.length, 4); assert.deepEqual(j.cats, { 'Code review': 'doing', Backlog: 'todo', Released: 'done' }); assert.equal(j.said[0][0].who, 'Sarah Lee'); assert.equal(j.rows[1][2], 'Guna PIN.\n\n- iOS\n- Android\n\nhttps://contoh.atlassian.net/browse/APP-1'); assert.deepEqual([j.rows[1][7], j.rows[1][8], j.rows[1][9], j.rows[1][10], j.rows[2][12]], ['2026-12-20', '2026-12-30', 5, 1.5, 'APP-1'])
  const t = await as('POST', P, { source: 'trello', key: 'kunci-api', token: 'rahsia-token', board: '65a1b2c30000000000000000' }); assert.deepEqual(t.rows.slice(1).map((r: any) => [r[1], r[3]]), [['Poster utama', 'Reka bentuk'], ['Logo betul', 'Done'], ['Tarikh betul', 'Reka bentuk'], ['Video pendek', 'Idea'], ['Senarai tetamu', 'Done']]); assert.equal(t.rows[0].at(-1), 'Saluran'); assert.equal(t.rows[1].at(-1), 'Instagram'); assert.equal(t.rows[1][8], '2026-12-30')
  const s = await as('POST', P, { source: 'asana', token: 'rahsia-token', board: '900' }); assert.deepEqual(s.rows.slice(1).map((r: any) => [r[1], r[3], r[12]]), [['Tulis siaran media', 'Minggu ini', null], ['Tempah dewan', 'Minggu ini', null], ['Semak ejaan', 'Done', '11']]); assert.deepEqual(s.rows[0].slice(-2), ['Priority', 'Bajet'])
  // Import dengan status baru dan komen: penulis asal kekal, dan semuanya hilang bila dibatalkan.
  const I = `/projects/${p.id}/import`, row = { title: 'Skrin', status_id: -1, said: [{ who: 'Sarah Lee', at: '2026-11-02T02:00:00.000Z', text: 'Lulus' }] }; await as('POST', I, { rows: [row] }, 400); await as('POST', I, { rows: [row], statuses: [{ name: p.statuses[0].name.toUpperCase(), category: 'todo' }] }, 400)
  const im = await as('POST', I, { from: 'jira', statuses: [{ name: 'Semakan kod', category: 'doing' }], rows: [row] }), now = await admin('GET', `/projects/${p.id}`), cats = now.statuses.map((x: any) => x.category); assert.deepEqual(cats, [...cats].sort((a, b) => ['todo', 'doing', 'done'].indexOf(a) - ['todo', 'doing', 'done'].indexOf(b)))
  const i = await admin('GET', `/items/${(await admin('GET', `/projects/${p.id}/items`))[0].id}`); assert.equal(i.status_name, 'Semakan kod'); assert.deepEqual([i.comments[0].name, i.comments[0].user_id], ['Sarah Lee', null]); assert.ok(i.activity.some((x: any) => x.text === 'import kerja ini daripada Jira')); assert.equal((await admin('GET', I)).touched, 0)
  await admin('DELETE', `${I}/${im.id}`); assert.equal((await admin('GET', `/projects/${p.id}`)).statuses.length, p.statuses.length)
})

test('sync kalendar: isi ikut pilihan dan akses semasa, tanpa log masuk', async () => {
  await joinOrg('kal@x.test'); const ck = await cookieOf('kal@x.test'), outs = async (m: string, u: string, b?: any, want = 200) => { const r = await app.request('/api' + u, { method: m, headers: { 'content-type': 'application/json', cookie: ck, origin: 'http://localhost' }, body: b && JSON.stringify(b) }), j: any = await r.json(); assert.equal(r.status, want, `${m} ${u} ${JSON.stringify(j)}`); return j }
  const p = await mk('umum', 'KAL', 'private'), i = await admin('POST', `/projects/${p.id}/items`, { title: 'Siapkan; laporan, akhir ' + 'é'.repeat(60), type: p.types[0], start_date: addDays(today(), 1), due_date: addDays(today(), 3) }), done = p.statuses.find((s: any) => s.category === 'done').id
  const j = await admin('POST', `/projects/${p.id}/items`, { title: 'Sudah beres', type: p.types[0], due_date: today() }); await admin('PATCH', `/items/${j.id}`, { status_id: done })
  await admin('POST', '/feeds', { scope: 'project', span: true, done: false, holidays: false }, 400); await admin('POST', '/holidays', { items: [{ date: addDays(today(), 5), name: 'Cuti ujian' }] })
  const get = async (u: string, h = {}) => { const r = await app.request(new URL(u).pathname, { headers: h }); return { s: r.status, tag: r.headers.get('etag')!, type: r.headers.get('content-type'), t: (await r.text()) } }, open = (s: string) => s.replace(/\r\n /g, ''), d = (n: number) => addDays(today(), n).replace(/-/g, '')
  const a = (await admin('POST', '/feeds', { scope: 'project', project_id: p.id, span: true, done: false, holidays: true })).url, r = await get(a); assert.match(r.type!, /text\/calendar/, r.s + r.t + a); assert.ok(r.t.split('\r\n').every(l => Buffer.byteLength(l) <= 75))
  const t = open(r.t); assert.ok(t.includes(`DTSTART;VALUE=DATE:${d(1)}\r\nDTEND;VALUE=DATE:${d(4)}\r\nSUMMARY:Siapkan\\; laporan\\, akhir`)); assert.ok(t.includes('SUMMARY:Cuti ujian')); assert.ok(!t.includes('Sudah beres')); assert.ok(t.includes(`kerja=${i.id}`)); assert.equal((await get(a, { 'if-none-match': r.tag })).s, 304)
  const b = (await admin('POST', '/feeds', { scope: 'me', span: false, done: true, holidays: false })).url; assert.ok(!open((await get(b)).t).includes('Siapkan')); await admin('PATCH', `/items/${i.id}`, { assignee_id: (await admin('GET', '/me')).id }); assert.ok(open((await get(b)).t).includes(`DTSTART;VALUE=DATE:${d(3)}`))
  // Project private: orang luar tidak boleh buat link, dan link lama kosong bila akses ditarik.
  await outs('POST', '/feeds', { scope: 'project', project_id: p.id, span: true, done: true, holidays: false }, 404); const m = (await outs('GET', '/me')).id; await admin('PATCH', `/projects/${p.id}`, { member_ids: [m] }); const c = (await outs('POST', '/feeds', { scope: 'project', project_id: p.id, span: true, done: true, holidays: false })).url; assert.ok((await get(c)).t.includes('Sudah beres')); await admin('PATCH', `/projects/${p.id}`, { member_ids: [] }); const gone = (await get(c)).t; assert.ok(!gone.includes('VEVENT') && !gone.includes(p.name))
  const l = await admin('GET', '/feeds'); assert.equal(l.length, 2); assert.ok(l[0].used_at && !JSON.stringify(l).includes('hash')); await outs('DELETE', `/feeds/${l[0].id}`, undefined, 404); await admin('DELETE', `/feeds/${l[0].id}`); assert.equal((await get(b)).s, 404); assert.equal((await get('http://x/kalendar/salah.ics')).s, 404)
})

test('akses tetamu: hanya project yang dijemput, dan tiada maklumat dalaman terlepas', async () => {
  const p = await mk('umum', 'TMU'), q = await mk('umum', 'LNX'), P = `/projects/${p.id}`, used = async () => (await db.q('SELECT count(*)::int n FROM memberships m JOIN users u ON u.id=m.user_id WHERE NOT m.guest AND m.org_id=(SELECT org_id FROM projects WHERE id=$1)', [p.id]))[0].n
  await admin('POST', `${P}/fields`, { name: 'Bajet', kind: 'text', options: [], required: false }); await admin('POST', `${P}/fields`, { name: 'Lokasi', kind: 'text', options: [], required: false })
  const [bajet, lokasi] = (await admin('GET', P)).fields.slice(-2), team = (await admin('GET', '/me')), i = await admin('POST', `${P}/items`, { title: 'Reka kad', assignee_id: team.id, due_date: addDays(today(), 2), vals: { [bajet.id]: 'SULIT-bajet', [lokasi.id]: 'Shah Alam' } }), z = await admin('POST', `/projects/${q.id}/items`, { title: 'SULIT-lain' })
  await admin('PATCH', `${P}/fields/${lokasi.id}`, { shared: true }); await admin('PATCH', `/items/${i.id}`, { blocked: 'SULIT-sekat', estimate: 60 }); await admin('POST', '/links', { ids: [z.id, i.id] }).catch(() => {})
  const file = async (ck: string, name: string) => (await app.request(`/api/items/${i.id}/files?name=${name}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', cookie: ck, origin: 'http://localhost' }, body: 'isi' })).json() as any, A = await cookieOf('a@x.test')
  const f1 = await file(A, 'SULIT-fail.pdf'), f2 = await file(A, 'lukisan.pdf'); await admin('PATCH', `/files/${f2.id}`, { shared: true })
  await admin('POST', `/items/${i.id}/comments`, { body: 'SULIT-nota' }); await admin('POST', `/items/${i.id}/comments`, { body: 'Draf pertama siap', shared: true })
  // Jemput: orang biasa tidak boleh, ahli sedia ada ditolak, dan tetamu tidak dikira dalam pelan.
  await (await joinOrg('biasa@x.test'))('POST', `${P}/guests`, { email: 'client@luar.test' }, 403); await admin('POST', `${P}/guests`, { email: 'a@x.test' }, 409); const n0 = await used(), { token } = await admin('POST', `${P}/guests`, { email: 'client@luar.test' }), g = client(), inv = await g('GET', `/invites/${token}`); assert.equal(inv.project, p.name); assert.equal(inv.guest, true)
  assert.equal((await admin('GET', `${P}/guests`)).waiting.length, 1); await g('POST', `/invites/${token}/accept`, { name: 'Client Satu', password: 'rahsia123' }); assert.equal(await used(), n0); const u = await g('GET', '/me'), G = await cookieOf('client@luar.test'); assert.equal(u.guest, true); assert.equal(u.role, 'viewer')
  // Project terbuka yang lain tetap tidak nampak.
  assert.deepEqual((await g('GET', '/projects')).map((x: any) => x.id), [p.id]); await g('GET', `/projects/${q.id}`, undefined, 404); await g('GET', `/projects/${q.id}/items`, undefined, 404); await g('GET', `/items/${z.id}`, undefined, 404); await g('POST', `/items/${z.id}/comments`, { body: 'x' }, 404)
  // Setiap bacaan yang dibenarkan disemak untuk teks sulit dan email staff.
  const all = JSON.stringify([await g('GET', '/projects'), await g('GET', P), await g('GET', `${P}/items`), await g('GET', `/items/${i.id}`), await g('GET', '/schedule'), await g('GET', '/links'), await g('GET', '/notifications'), await g('GET', '/feeds')])
  assert.ok(!all.includes('SULIT'), all.slice(Math.max(0, all.indexOf('SULIT') - 200), all.indexOf('SULIT') + 40)); assert.ok(!all.includes('a@x.test')); assert.ok(all.includes('Shah Alam') && all.includes('Draf pertama siap') && all.includes('lukisan.pdf'))
  const get = async (id: number) => (await app.request(`/api/files/${id}`, { headers: { cookie: G } })).status; assert.equal(await get(f1.id), 404); assert.equal(await get(f2.id), 200)
  // Semua laluan lain tertutup, termasuk yang ditambah kemudian.
  const open = new Set(['GET /api/me', 'PATCH /api/me', 'GET /api/projects', 'GET /api/projects/:id', 'GET /api/projects/:id/items', 'GET /api/items/:id', 'GET /api/files/:id', 'DELETE /api/files/:id', 'GET /api/schedule', 'GET /api/links', 'GET /api/notifications', 'POST /api/notifications/read', 'GET /api/feeds', 'POST /api/feeds', 'DELETE /api/feeds/:id', 'POST /api/items/:id/comments', 'POST /api/items/:id/files', 'POST /api/items/:id/follow'])
  let shut = 0; for (const r of app.routes) { const k = `${r.method} ${r.path}`; if (!r.path.startsWith('/api/') || r.method === 'ALL' || /^\/api\/(auth|me|invites|push|v1|reset|pay)(\/|$)/.test(r.path) || r.path.includes('*') || open.has(k)) continue
    const x = await app.request(r.path.replace(/:\w+(\{[^}]*\})?/g, '1'), { method: r.method, headers: { 'content-type': 'application/json', cookie: G, origin: 'http://localhost' }, ...(r.method === 'GET' ? {} : { body: '{}' }) }), t = await x.text(); if (x.status === 403 && t.includes('Akaun tetamu')) shut++; else assert.ok(['/api/health', '/api/hooks', '/api/repo', '/api/telegram', '/api/wa'].some(o => r.path.startsWith(o)) && x.status !== 200, `${k} terbuka kepada tetamu: ${x.status} ${t.slice(0, 90)}`) }
  assert.ok(shut > 80, String(shut))
  // Komen tetamu sentiasa dikongsi dan sampai kepada penerima. Mention tetamu dalam nota dalaman diabaikan.
  await g('POST', `/items/${i.id}/comments`, { body: 'Boleh besarkan logo?' }); assert.ok((await admin('GET', '/notifications')).some((x: any) => x.text.startsWith('Client Satu komen pada TMU-1'))); await admin('POST', `/items/${i.id}/comments`, { body: '@Client Satu SULIT', mentions: [u.id] }); assert.equal((await g('GET', '/notifications')).filter((x: any) => x.kind === 'mention').length, 0)
  await admin('POST', `/items/${i.id}/comments`, { body: '@Client Satu boleh', mentions: [u.id], shared: true }); assert.equal((await g('GET', '/notifications')).filter((x: any) => x.kind === 'mention').length, 1); await g('PATCH', `/items/${i.id}`, { title: 'x' }, 403)
  const mine = await file(G, 'logo.png'); assert.ok((await admin('GET', `/items/${i.id}`)).files.find((x: any) => x.id === mine.id).shared); await g('DELETE', `/files/${f2.id}`, undefined, 403); await g('DELETE', `/files/${mine.id}`)
  // Tidak boleh memegang kerja, menjadi ketua atau pelulus, dan senarai ahli project tidak membuang mereka.
  await admin('PATCH', `/items/${i.id}`, { assignee_id: u.id }, 400); await admin('PATCH', P, { lead_id: u.id }, 400); await admin('PATCH', `${P}/statuses/${p.statuses[0].id}`, { approver_id: u.id }, 400); await admin('PATCH', P, { member_ids: [] }); assert.equal((await admin('GET', `${P}/guests`)).guests.length, 1); await admin('PATCH', `/projects/${q.id}`, { member_ids: [u.id] }); await g('GET', `/projects/${q.id}`, undefined, 404)
  // Jemput ke project kedua terus ditambah; buang dari kedua-duanya menutup akaun.
  assert.equal((await admin('POST', `/projects/${q.id}/guests`, { email: 'client@luar.test' })).added, 'Client Satu'); assert.equal((await g('GET', '/projects')).length, 2); await admin('DELETE', `${P}/guests/${u.id}`); assert.equal((await g('GET', '/projects')).length, 1); await admin('DELETE', `/projects/${q.id}/guests/${u.id}`); await g('GET', '/projects', undefined, 401)
})

test('2FA: langkah kedua, kod pemulihan, diwajibkan oleh syarikat, dan buang oleh admin', async () => {
  const W = await joinOrg('langkah@x.test'), login = async (email: string, password = 'rahsia123') => { const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }), ck = r.headers.getSetCookie().map(x => x.split(';')[0]); return { j: await r.json() as any, ck: ck.join('; ') } }
  const go = async (ck: string, m: string, u: string, b?: any) => { const r = await app.request('/api' + u, { method: m, headers: { 'content-type': 'application/json', cookie: ck, origin: 'http://localhost' }, ...(b ? { body: JSON.stringify(b) } : {}) }); return { s: r.status, j: await r.json() as any, ck: r.headers.getSetCookie().map(x => x.split(';')[0]).find(x => x.startsWith('sid=') && x.length > 10) ?? '' } }
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), '287082'); assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', Math.floor(1111111109 / 30)), '081804')
  const other = await cookieOf('langkah@x.test'), id = (await W('GET', '/me')).id, { secret } = await W('POST', '/me/two/setup'), now = () => Math.floor(Date.now() / 30_000), s0 = now(); await W('POST', '/me/two', { code: '000000' }, 400)
  const { codes } = await W('POST', '/me/two', { code: totp(secret, s0) }); assert.equal(codes.length, 10); assert.equal((await go(other, 'GET', '/me')).s, 401, 'peranti lain dilog keluar'); assert.ok(!JSON.stringify(await db.q('SELECT * FROM recovery')).includes(codes[0])); await W('POST', '/me/two/setup', undefined, 409)
  // Password betul sahaja tidak memberi sesi. Kod yang sudah diguna ditolak, kod seterusnya diterima.
  const a = await login('langkah@x.test'); assert.deepEqual(a.j, { two: true }); assert.ok(!/(^|; )sid=/.test(a.ck)); assert.equal((await go(a.ck, 'GET', '/me')).s, 401); assert.equal((await go(a.ck, 'POST', '/auth/two', { code: totp(secret, s0) })).s, 400)
  const ok = await go(a.ck, 'POST', '/auth/two', { code: totp(secret, s0 + 1) }); assert.equal(ok.s, 200); assert.equal((await go(ok.ck, 'GET', '/me')).j.strong, true); assert.equal((await go(a.ck, 'POST', '/auth/two', { code: codes[1] })).s, 401, 'tiket sekali guna')
  const b = await login('langkah@x.test'), r1 = await go(b.ck, 'POST', '/auth/two', { code: codes[0].toUpperCase() }); assert.equal(r1.s, 200); assert.equal((await go(r1.ck, 'GET', '/me/two')).j.left, 9); const b2 = await login('langkah@x.test'); assert.equal((await go(b2.ck, 'POST', '/auth/two', { code: codes[0] })).s, 400)
  for (let n = 0; n < 5; n++) await go(b2.ck, 'POST', '/auth/two', { code: '111111' }); assert.equal((await go(b2.ck, 'POST', '/auth/two', { code: codes[2] })).s, 401, 'terlalu banyak cubaan')
  // Admin tidak boleh mewajibkan selagi dia sendiri belum ada. Selepas itu, sesi satu langkah hanya boleh menyediakan langkah kedua.
  await admin('PUT', '/org/security', { need_two: true }, 400); await W('PUT', '/org/security', { need_two: true }, 403); await db.q("UPDATE sessions SET strong=true WHERE user_id=(SELECT id FROM users WHERE email='a@x.test')"); await admin('PUT', '/org/security', { need_two: true })
  const L = await joinOrg('lemah2fa@x.test'); assert.equal((await L('GET', '/me')).gate, true); assert.match((await L('GET', '/projects', undefined, 403)).error, /mewajibkan 2FA/); await L('POST', '/keys', { name: 'x', can_write: true, days: 30 }, 403); const x = await L('POST', '/me/two/setup'); await L('POST', '/me/two', { code: totp(x.secret, now()) }); await L('GET', '/projects')
  const g0 = await mk('umum', 'TFA'), { token } = await admin('POST', `/projects/${g0.id}/guests`, { email: 'tdua@luar.test' }), g = client(); await g('POST', `/invites/${token}/accept`, { name: 'T', password: 'rahsia123' }); await g('GET', '/projects')
  await W('DELETE', `/members/${id}/two`, undefined, 403); await admin('DELETE', `/members/${id}/two`); await admin('PUT', '/org/security', { need_two: false }); const c = await login('langkah@x.test'); assert.equal(c.j.ok, true); assert.equal((await db.q('SELECT count(*)::int n FROM recovery WHERE user_id=$1', [id]))[0].n, 0)
})

test('log audit: perubahan akses, tetapan dan pemadaman direkod, admin sahaja boleh baca', async () => {
  const p = await mk('umum', 'ADT'), P = `/projects/${p.id}`, m = await joinOrg('rekod@x.test'), id = (await m('GET', '/me')).id, first = (await admin('GET', '/audit')).rows[0]; assert.equal(first.text, 'sertai syarikat')
  await admin('PATCH', P, { visibility: 'private', member_ids: [id] }); await admin('PATCH', P, { visibility: 'private' }); await admin('PATCH', P, { visibility: 'salah' }, 400); await admin('PATCH', `/members/${id}`, { role: 'viewer' }); await m('PATCH', `/members/${id}`, { role: 'admin' }, 403)
  const i = await admin('POST', `${P}/items`, { title: 'Hilang nanti' }); await admin('DELETE', `/items/${i.id}`); await admin('DELETE', `/members/${id}`)
  const { rows } = await admin('GET', '/audit'), since = rows.filter((r: any) => r.id > first.id).map((r: any) => [r.kind, r.text]).reverse()
  assert.deepEqual(since, [['akses', 'hadkan ADT kepada orang terpilih'], ['akses', 'beri akses ADT kepada R'], ['akses', 'tukar peranan R: Staff ke Lihat sahaja'], ['padam', 'padam kerja: ADT-1 Hilang nanti'], ['akses', 'buang R daripada syarikat']])
  assert.ok((await admin('GET', '/audit?kind=padam')).rows.every((r: any) => r.kind === 'padam')); assert.equal((await admin('GET', '/audit?q=hilang')).rows.length, 1); await admin('GET', '/audit?kind=x', undefined, 400); assert.equal((await admin('GET', `/audit?before=${first.id}`)).rows.some((r: any) => r.id >= first.id), false)
  const o = await joinOrg('rekod2@x.test'); await o('GET', '/audit', undefined, 403); assert.ok(!(await outsider('GET', '/audit')).rows.some((r: any) => r.text.includes('ADT')))
  // Setiap laluan yang mengubah sesuatu mesti direkod, atau disenaraikan di sini sebagai kerja harian biasa.
  const daily = /^\/api\/(auth|invites\/|platform|billing|pay|push|notifications|feeds|views|timer|time|links|schedule|requests|approvals|items|guide|telegram\/test|wa\/test|mail\/test|webhooks\/\d+\/(test|sends)|hooks|repo|repeats\/\d+$|ai\/runs\/\d+$|docs|boards(\/\d+)?$|me(\/(google|phone.*|telegram|passkeys\/options|two\/(setup|codes)))?$|projects\/\d+\/(items.*|docs|ai|pull|repeats|sprints.*|releases.*)$)/
  for (const r of app.routes) { if (['GET', 'ALL'].includes(r.method) || !r.path.startsWith('/api/') || /\/v1|\*/.test(r.path)) continue; const u = r.path.replace(/:\w+(\{[^}]*\})?/g, '1'); assert.ok(recorded(r.method, u) || daily.test(u) && !(r.method === 'DELETE' && /docs|boards|sprints|releases|repeats/.test(u)) || r.path === '/api/items/:id', `${r.method} ${r.path} tidak direkod`) }
})

test('backup: ZIP lengkap untuk admin sahaja, tanpa rahsia, link sekali guna', async () => {
  const p = await mk('umum', 'BKP'), i = await admin('POST', `/projects/${p.id}/items`, { title: 'Kerja <b>backup</b>' }), dir = mkdtempSync(join(tmpdir(), 'bk-')); await admin('POST', `/items/${i.id}/comments`, { body: 'Komen backup' })
  const up = await raw(await cookieOf('a@x.test'), 'POST', `/items/${i.id}/files?name=${encodeURIComponent('Resit: Mac é.txt')}`, 'isi fail backup'); assert.equal(up.status, 200)
  const d = await admin('POST', `/projects/${p.id}/docs`, { title: 'Minit: A/B', body: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '<script>x</script>' }] }] } }); assert.ok(d.id)
  const op = await outsider('POST', '/projects', { template: 'umum', name: 'Luar', key: 'LUR', visibility: 'org' }); await outsider('POST', `/projects/${op.id}/items`, { title: 'Milik syarikat lain' })
  const s = await joinOrg('bk@x.test'); await s('GET', '/org/backup', undefined, 403); await s('POST', '/org/backup', { files: true }, 403); const n = await admin('GET', '/org/backup'); assert.ok(n.items > 0 && n.bytes > 0)
  const take = async (files: boolean) => { const { url } = await admin('POST', '/org/backup', { files }), get = () => app.request(url, { headers: { cookie: jar } }), jar = await cookieOf('a@x.test'), r = await get(); assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition')!, /Selaras .*\.zip/); const f = join(dir, files + '.zip'); writeFileSync(f, Buffer.from(await r.arrayBuffer())); assert.equal((await get()).status, 404, 'link sekali guna')
    return JSON.parse(execFileSync('python3', ['-I', '-c', "import zipfile,sys,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps({n:z.read(n).decode('utf-8','replace') if not n.endswith('.xlsx') else '' for n in z.namelist()}))", f], { maxBuffer: 1e9 }).toString()) as Record<string, string> }
  const z = await take(true), html = Object.entries(z).find(([k]) => k.includes("(BKP)") && k.endsWith('.html'))![1], names = Object.keys(z), at = names.find(x => x.endsWith('.txt') && x.includes('/BKP-1/'))!; assert.equal(z[at], 'isi fail backup'); assert.ok(html.includes('&#60;script') && !html.includes('<script')); assert.ok(!/[:<>"|?*]/.test(names.join(''))); assert.equal(new Set(names.map(x => x.toLowerCase())).size, names.length)
  assert.ok(names.some(x => /^Project\/.* \(BKP\)\/.*\.xlsx$/.test(x)) && names.some(x => /^Project\/.* \(BKP\)\/.*\.html$/.test(x))); assert.ok(JSON.parse(z['data/comments.json']).some((x: any) => x.body === 'Komen backup')); assert.ok(!JSON.parse(z['data/projects.json']).some((x: any) => x.org_id))
  const flat = names.filter(x => x.startsWith('data/')).map(x => z[x]).join(''); for (const w of ['password_hash', 'token', 'secret', '"hash"', '"phone"', '"key":"' + (await db.q('SELECT key FROM files LIMIT 1'))[0].key]) assert.ok(!flat.includes(w + '"') && !flat.includes('"' + w), w)
  const other = (await db.q('SELECT name FROM orgs ORDER BY id DESC LIMIT 1'))[0].name, theirs = await db.q('SELECT i.id FROM items i JOIN projects p ON p.id=i.project_id WHERE p.org_id<>(SELECT org_id FROM projects WHERE id=$1)', [p.id]), mine = new Set(JSON.parse(z['data/items.json']).map((x: any) => x.id)); assert.ok(other && theirs.length && !theirs.some((x: any) => mine.has(x.id)))
  const small = Object.keys(await take(false)); assert.ok(!small.some(x => x.includes('/BKP-1/'))); assert.equal((await admin('GET', '/audit')).rows[0].text, 'muat turun backup tanpa lampiran')
  // Jadual baru mesti dimasukkan ke dalam backup atau ditinggalkan dengan sengaja.
  const tables = (await db.q("SELECT table_name t FROM information_schema.tables WHERE table_schema='public'")).map((x: any) => x.t).sort(); assert.deepEqual([...Object.keys(DATA), ...LEFT].sort(), tables)
  // ZIP64: had dikecilkan supaya laluan fail melebihi 4 GB turut diuji.
  const big = join(dir, 'big.zip'), parts: Uint8Array[] = []; for await (const b of zipStream((async function* () { yield { name: 'a.txt', data: 'satu' }; yield { name: 'b/é.txt', data: 'dua' } })(), 1)) parts.push(b); writeFileSync(big, Buffer.concat(parts))
  assert.equal(execFileSync('python3', ['-I', '-c', "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.read('a.txt').decode()+z.read('b/é.txt').decode())", big]).toString().trim(), 'satudua'); rmSync(dir, { recursive: true })
})

test('Pembantu AI: draf disemak dahulu, had kos, kunci tersembunyi dan ralat penyedia', async () => {
  const pr = await mk('umum', 'AIP', 'org'), other = await joinOrg('nadiaai@contoh.my'), F = fakeAi({ draft: () => D }), day = (n: number) => new Date(Date.parse(today()) + n * 864e5).toISOString().slice(0, 10)
  const ppl = (await admin('GET', `/projects/${pr.id}`)).people, me = ppl[0].id, T = (x: object) => ({ title: 'Kerja', description: '', who: null, start: null, due: null, priority: 1, after: [], quote: '', ...x })
  const D: any = { note: 'Nota', decisions: ['Guna borang digital'], questions: ['Bila?'], tasks: [T({ title: 'Tempah dewan', who: me, start: day(1), due: day(3) }), T({ title: 'Hantar jemputan', who: 999999, start: day(5), due: day(4), after: [0, 0, 7] }), T({ title: 'Bertindih', start: day(2), due: day(6), after: [0] }), T({ title: 'Lama', due: '2001-01-01', priority: 9 }), T({ title: '  ' })] }
  const was = app, ai = createAi(db, { key: '', fetch: F.fetch }); app = createApp(db, { mail, url: 'https://kerja.test', ai })
  try {
    // Tiada kunci: staff tidak nampak, dan tiada panggilan dibuat.
    assert.equal((await admin('GET', '/me')).ai, false); await admin('POST', `/projects/${pr.id}/ai`, { mode: 'plan', text: 'sediakan event bulan depan' }, 400); await other('GET', '/ai', undefined, 403); await other('PUT', '/ai', { secret: 'sk-ant-rahsia12345' }, 403); await admin('PUT', '/ai', { secret: 'salah' }, 400); await admin('PUT', '/ai', { cap: 5 }, 400)
    F.st.mode = 'key'; await admin('PUT', '/ai', { secret: 'sk-ant-rahsia12345' }, 400); F.st.mode = 'money'; await admin('PUT', '/ai', { secret: 'sk-ant-rahsia12345' }, 400); assert.equal((await admin('GET', '/ai')).own, false)
    F.st.mode = 'ok'; await admin('PUT', '/ai', { secret: 'sk-ant-rahsia12345', model: 'opus', cap: 1 }); const c0 = await admin('GET', '/ai'); assert.equal(c0.tail, '2345'); assert.ok(!JSON.stringify(c0).includes('rahsia')); assert.equal((await other('GET', '/me')).ai, true)
    // Draf: orang luar project, tarikh lama, turutan salah dan pautan bertindih dibersihkan.
    await admin('POST', `/projects/${pr.id}/items`, { title: 'Kerja sedia ada AI' }); F.st.calls.length = 0; F.st.delay = 25
    const { id } = await admin('POST', `/projects/${pr.id}/ai`, { mode: 'plan', text: 'sediakan event bulan depan' }); assert.equal((await admin('GET', `/projects/${pr.id}/ai`)).run, id); await admin('POST', `/projects/${pr.id}/ai`, { mode: 'plan', text: 'yang kedua serentak' }, 409); await ai.idle(); F.st.delay = 0
    const b = F.st.calls[0]; assert.equal(b.model, 'claude-opus-5-6'); assert.equal(b.fallbacks, 'default'); assert.match(b.messages[0].content, /Kerja sedia ada AI/); assert.match(b.messages[0].content, new RegExp(`Today: \\w+ ${today()}`)); assert.match(F.st.urls[0], /^https:\/\/api\.anthropic\.com\//)
    const r = await admin('GET', `/ai/runs/${id}`); assert.equal(r.state, 'done'); assert.equal(r.result.tasks.length, 4); assert.equal(r.result.tasks[0].who, me); assert.deepEqual([r.result.tasks[1].who, r.result.tasks[1].start, r.result.tasks[1].after], [null, day(4), [0]]); assert.deepEqual(r.result.tasks[2].after, []); assert.deepEqual([r.result.tasks[3].due, r.result.tasks[3].priority], [null, 3]); assert.equal(r.result.text, 'sediakan event bulan depan'); assert.ok(Math.abs(r.cost - .044) < 1e-9)
    await other('GET', `/ai/runs/${id}`, undefined, 404); await outsider('GET', `/ai/runs/${id}`, undefined, 404)
    const n = async () => (await admin('GET', `/projects/${pr.id}/items`)).length, n0 = await n(); assert.equal(n0, 1, 'draf tidak menambah apa-apa sendiri')
    // Tambah: sekali sahaja, dengan pautan.
    const items = [{ title: 'Tempah dewan', description: 'Untuk 80 orang', priority: 2, assignee_id: me, start_date: day(1), due_date: day(3) }, { title: 'Hantar jemputan', start_date: day(4), due_date: day(4), after: [0, 0, 1, 9] }]
    await other('POST', `/projects/${pr.id}/items/bulk`, { items, run: id }, 409); const a = await admin('POST', `/projects/${pr.id}/items/bulk`, { items, run: id }); await admin('POST', `/projects/${pr.id}/items/bulk`, { items, run: id }, 409); assert.equal(await n(), n0 + 2)
    const it = await admin('GET', `/items/${a.ids[0]}`); assert.deepEqual([it.description, it.priority], ['Untuk 80 orang', 2]); assert.deepEqual(await db.q('SELECT from_id,to_id FROM links WHERE to_id=ANY($1::int[])', [a.ids]), [{ from_id: a.ids[0], to_id: a.ids[1] }]); assert.equal((await admin('GET', `/projects/${pr.id}/ai`)).run, null)
    const u = await admin('GET', '/ai'); assert.deepEqual([u.runs, u.made, u.people.length], [1, 2, 1])
    // Ralat penyedia: jelas, kunci yang ditolak ditanda, dan bentuk yang salah dicuba sekali lagi sahaja.
    const set = (m: Mode) => { F.st.mode = m }, go = async (m: Parameters<typeof set>[0], who = other, body: any = { mode: 'notes', text: 'Danial siapkan borang' }) => { set(m); F.st.calls.length = 0; const x = await who('POST', `/projects/${pr.id}/ai`, body); await ai.idle(); return who('GET', `/ai/runs/${x.id}`) }
    const s1 = await go('schema-once'); assert.equal(s1.state, 'done'); assert.equal(F.st.calls.length, 2); for (const m of ['schema', 'junk'] as const) { assert.match((await go(m)).error, /tidak dapat/); assert.equal(F.st.calls.length, 2) }
    assert.match((await go('refusal')).error, /menolak/); assert.equal(F.st.calls.length, 1); assert.match((await go('max')).error, /terlalu panjang/); await db.q('UPDATE ai_runs SET cost=0')
    assert.match((await go('key')).error, /ditolak/); assert.match((await admin('GET', '/ai')).error, /ditolak/); assert.equal((await admin('GET', '/channels')).ai, 'bad'); assert.equal((await go('ok')).state, 'done'); assert.equal((await admin('GET', '/ai')).error, null)
    // Dokumen: teksnya dibaca di server, dan hanya dari project yang sama.
    const d = await admin('POST', `/projects/${pr.id}/docs`, { title: 'Minit AI' }), zz = await mk('umum', 'AIQ', 'org'); await db.q(`UPDATE docs SET text='Danial siapkan laporan' WHERE id=$1`, [d.id]); await go('ok', admin, { mode: 'notes', doc_id: d.id }); assert.match(F.st.calls[0].messages[0].content, /Danial siapkan laporan/); await admin('POST', `/projects/${zz.id}/ai`, { mode: 'notes', doc_id: d.id }, 404); await admin('POST', `/projects/${pr.id}/ai`, { mode: 'notes', text: 'x'.repeat(30_001) }, 400)
    // Had bulanan, OpenRouter, dan suis tutup.
    await db.q('UPDATE ai_runs SET cost=1 WHERE id=$1', [id]); await admin('POST', `/projects/${pr.id}/ai`, { mode: 'plan', text: 'sediakan event lagi' }, 400); await admin('PUT', '/ai', { cap: 50 }); await go('ok', admin, { mode: 'plan', text: 'sediakan event lagi' })
    await admin('PUT', '/ai', { secret: 'sk-or-v1-abcdefgh', model: 'sonnet' }); await go('ok'); assert.match(F.st.urls.at(-1)!, /^https:\/\/openrouter\.ai\/api\//); assert.equal(F.st.calls[0].model, 'anthropic/claude-sonnet-5.6'); assert.equal(F.st.calls[0].fallbacks, undefined)
    await admin('PUT', '/ai', { off: true }); assert.equal((await other('GET', '/me')).ai, false); await other('POST', `/projects/${pr.id}/ai`, { mode: 'plan', text: 'sediakan event lagi' }, 400); await admin('PUT', '/ai', { off: false }); await admin('DELETE', '/ai'); assert.equal((await admin('GET', '/ai')).on, false)
  } finally { await ai.idle(); app = was; await db.q('DELETE FROM ai_config') }
})
