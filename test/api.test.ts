import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, openDb, today, type DB } from '../server/db.ts'
import { createApp } from '../server/app.ts'
import { runAlerts } from '../server/alerts.ts'

let db: DB, app: ReturnType<typeof createApp>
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
  db = await openDb(process.env.TEST_DATABASE_URL, 'memory://'); app = createApp(db)
  await admin('POST', '/auth/signup', { name: 'Admin', email: 'a@x.test', password: 'rahsia123', workspace: 'Satu' })
  const { token } = await admin('POST', '/invites', { email: 'b@x.test', role: 'member' })
  await staff('POST', `/invites/${token}/accept`, { name: 'Staff', password: 'rahsia123' })
  await client()('POST', `/invites/${token}/accept`, { name: 'Lagi', password: 'rahsia123' }, 404)
  await outsider('POST', '/auth/signup', { name: 'Luar', email: 'c@x.test', password: 'rahsia123', workspace: 'Dua' })
  staffId = (await staff('GET', '/me')).id; adminId = (await admin('GET', '/me')).id
})
const mk = async (template: string, key: string, visibility = 'org') => admin('GET', `/projects/${(await admin('POST', '/projects', { name: key, key, template, visibility })).id}`)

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
test('automation, field wajib dan mention', async () => {
  const p = await mk('umum', 'AUT')
  await admin('POST', `/projects/${p.id}/rules`, { event: 'created', status_id: null, action: 'assign', value: String(staffId) })
  await admin('POST', `/projects/${p.id}/rules`, { event: 'status', status_id: p.statuses[1].id, action: 'due_in', value: '3' })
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
  await admin('GET', `/projects/${p.id}/report`); await admin('GET', '/overview')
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
test.after(() => db.close())
