import type { Hono } from 'hono'
import { z } from 'zod'
import { addDays, today, type DB } from './db.ts'
import { calendar, createItem, fieldError, notify, people, type User } from './app.ts'
import { fillTitle, firstDate, nextDate, shifted, type Rule } from '../shared/repeat.ts'

const ruleOf = (r: any): Rule => ({ ...r.rule, start: r.start_date })
// Cipta kerja berulang yang sudah sampai masa. Selamat dipanggil berulang kali dan oleh beberapa server.
export async function runRepeats(db: DB, only?: number, now = new Date()) {
  const d = today(now), list = await db.q(`SELECT r.id FROM repeats r JOIN projects p ON p.id=r.project_id WHERE r.enabled AND has_mod(p.org_id,'repeat') AND NOT p.archived AND r.next_date IS NOT NULL AND r.next_date-r.lead-7<=$1::date AND ($2::int IS NULL OR r.id=$2) ORDER BY r.id`, [d, only ?? null])
  for (const { id } of list) try { await db.tx(t => one(t, id, d)) } catch (e: any) {
    if (!e?.status) { console.error('Repeating tasks failed:', e); continue }
    await db.tx(async t => {
      const [r] = await t.q('UPDATE repeats SET enabled=false,error=$1 WHERE id=$2 AND enabled RETURNING *', [e.message, id]); if (!r) return
      const [p] = await t.q('SELECT * FROM projects WHERE id=$1', [r.project_id])
      for (const w of new Set([r.created_by, p.lead_id])) if (w && (await people(t, p)).some(x => x.id === w)) await t.q(`INSERT INTO notifications(org_id,user_id,kind,text) VALUES($1,$2,'repeat',$3)`, [p.org_id, w, `Kerja berulang dihentikan: ${r.template.title}`])
    })
  }
}
async function one(t: DB, id: number, d: string) {
  const [r] = await t.q('SELECT * FROM repeats WHERE id=$1 AND enabled FOR UPDATE', [id]); if (!r?.next_date) return
  const [p] = await t.q('SELECT * FROM projects WHERE id=$1', [r.project_id]), rule = ruleOf(r), cal = await calendar(t, p.org_id), b = r.template, lead = Math.max(r.lead, r.length - 1), ready = (x: string) => addDays(shifted(rule, x, cal), -lead) <= d
  let at: string | null = r.next_date
  const over = () => at === null || (r.until && at > r.until)
  if (over() || !ready(at!)) return
  // Kalau server lama tutup, cipta giliran yang terbaru sahaja, bukan semua yang tertinggal.
  for (let n = nextDate(rule, at!, cal); n && shifted(rule, at!, cal) < d && ready(n) && !(r.until && n > r.until); n = nextDate(rule, n, cal)) at = n
  const busy = r.wait && (await t.q('SELECT 1 FROM items WHERE repeat_id=$1 AND done_at IS NULL LIMIT 1', [r.id])).length
  if (!busy) {
    const who = await people(t, p), ok = (x: any) => who.some(w => w.id === x && w.role !== 'viewer') ? x : null, due = shifted(rule, at!, cal)
    const [u] = await t.q(`SELECT u.id,u.name,u.email,u.lang,m.role,m.org_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY (u.id=$2) DESC,(u.id=$3) DESC,(m.role='admin') DESC,u.id LIMIT 1`, [p.org_id, r.created_by, p.lead_id]) as User[]
    const [sp] = p.modules.includes('sprint') ? await t.q(`SELECT id FROM sprints WHERE project_id=$1 AND state='active' LIMIT 1`, [p.id]) : []
    const jobs = new Map<number, any[]>(), iid = await createItem(t, u, p, { title: fillTitle(b.title, due, u.lang ?? 'en'), description: b.description, type: p.types.includes(b.type) ? b.type : p.types[0], priority: b.priority, labels: b.labels, vals: b.vals, assignee_id: ok(b.assignee_id), sprint_id: sp?.id ?? null }, jobs)
    // Tarikh jadual menang ke atas automation "tetapkan tarikh siap".
    const [i] = await t.q('UPDATE items SET due_date=$1,start_date=$2,repeat_id=$3 WHERE id=$4 RETURNING num,title,assignee_id', [due, r.length > 1 ? addDays(due, 1 - r.length) : null, r.id, iid])
    await t.q(`UPDATE activity SET user_id=NULL,text='dicipta oleh kerja berulang' WHERE item_id=$1 AND text='cipta kerja ini'`, [iid])
    for (const s of b.subs) await createSub(t, u, p, iid, s, ok(s.assignee_id), sp?.id ?? null)
    // Id 0: pencipta jadual pun dapat alert, sebab bukan dia yang cipta kerja ini sekarang.
    for (const [w, l] of jobs) await notify(t, { ...u, id: 0 }, [w], l[0].id, 'assigned', l[0].text)
    if (b.assignee_id && !ok(b.assignee_id) && !i.assignee_id) await notify(t, { ...u, id: 0 }, [p.lead_id], iid, 'repeat', `Perlu penerima baru: ${p.key}-${i.num} ${i.title}`)
  }
  const n = nextDate(rule, at!, cal)
  await t.q('UPDATE repeats SET last_date=$1,next_date=$2 WHERE id=$3', [at, n && r.until && n > r.until ? null : n, r.id])
}
// Subtask tidak perlu field wajib dan tidak menjalankan automation.
async function createSub(t: DB, u: User, p: any, parent: number, s: any, who: number | null, sprint: number | null) {
  const [{ n }] = await t.q('UPDATE projects SET next_num=next_num+1 WHERE id=$1 RETURNING next_num-1 n', [p.id])
  const [{ id }] = await t.q(`INSERT INTO items(project_id,num,title,type,status_id,reporter_id,parent_id,assignee_id,sprint_id,rank) SELECT $1::int,$2::int,$3,$4,(SELECT id FROM statuses WHERE project_id=$1::int ORDER BY position LIMIT 1),$5,$6,$7,$8,$2::int RETURNING id`, [p.id, n, s.title, p.types[0], u.id, parent, who, sprint])
  for (const w of new Set([u.id, who])) if (w) await t.q('INSERT INTO followers VALUES($1,$2) ON CONFLICT DO NOTHING', [id, w])
}

type Kit = { db: DB; fail: (s: 400 | 403 | 404, m: string) => never; body: any; num: any; project: any; item: any; itemPatch: any }
export function repeatRoutes(app: Hono<any>, { db, fail, body, num, project, item, itemPatch }: Kit) {
  const day = z.iso.date(), wday = z.number().int().min(0).max(6), id = z.number().int().positive()
  const shape = z.object({
    rule: z.object({ freq: z.enum(['day', 'week', 'month', 'year']), every: z.number().int().min(1).max(52), days: z.array(wday).max(7), mode: z.enum(['date', 'weekday']), day: z.number().int().min(0).max(31), nth: z.number().int().min(0).max(4), wday, shift: z.enum(['none', 'before', 'after', 'skip']) }).refine(r => r.freq !== 'week' || r.days.length, 'Pilih sekurang-kurangnya satu hari').refine(r => r.freq !== 'year' || r.every <= 5, 'Had ulangan tahunan ialah 5 tahun'),
    start_date: day, until: day.nullable(), lead: z.number().int().min(0).max(90), length: z.number().int().min(1).max(90), wait: z.boolean(),
    template: itemPatch.pick({ title: true, description: true, type: true, priority: true, assignee_id: true, labels: true, vals: true }).required({ title: true }).extend({ subs: z.array(z.object({ title: z.string().trim().min(1).max(300), assignee_id: id.nullable() })).max(50) }),
  }).refine(b => !b.until || b.until >= b.start_date, 'Tarikh tamat mesti selepas tarikh mula')
  const check = async (t: DB, p: any, b: any) => {
    if (p.archived) fail(400, 'Project ini sudah diarkibkan'); if (b.template.type !== undefined && !p.types.includes(b.template.type)) fail(400, 'Jenis tidak sah')
    const who = new Set((await people(t, p)).map(x => x.id)); for (const w of [b.template.assignee_id, ...b.template.subs.map((s: any) => s.assignee_id)]) if (w && !who.has(w)) fail(400, 'Orang ini tiada akses ke project')
    const bad = fieldError(await t.q('SELECT * FROM fields WHERE project_id=$1', [p.id]), b.template.vals ?? {}, true); if (bad) fail(400, bad)
    return { ...b, template: { description: '', type: p.types[0], priority: 1, assignee_id: null, labels: [], vals: {}, ...b.template } }
  }
  const next = async (t: DB, p: any, b: any, last: string | null) => {
    const y = addDays(today(), -1), d = firstDate({ ...b.rule, start: b.start_date }, last && last > y ? last : y, await calendar(t, p.org_id), today()); if (!d || (b.until && d > b.until)) fail(400, 'Tiada tarikh akan datang untuk ulangan ini'); return d
  }
  const own = async (c: any) => {
    const u = c.get('user'), [r] = await db.q('SELECT * FROM repeats WHERE id=$1', [num(c)]); if (!r) fail(404, 'Kerja berulang tidak dijumpai')
    const p = await project(db, u, r.project_id, 'write'); if (r.created_by !== u.id && u.role !== 'admin' && p.lead_id !== u.id) fail(403, 'Hanya pencipta, ketua project atau admin boleh ubah kerja berulang ini'); return { u, r, p }
  }
  app.get('/api/projects/:id/repeats', async c => { const p = await project(db, c.get('user'), num(c)); return c.json(await db.q('SELECT r.*,u.name by_name FROM repeats r LEFT JOIN users u ON u.id=r.created_by WHERE r.project_id=$1 ORDER BY r.enabled DESC,r.next_date NULLS LAST,r.id', [p.id])) })
  app.post('/api/projects/:id/repeats', async c => {
    const u = c.get('user'), p = await project(db, u, num(c), 'write'), raw = await body(c, z.object({ item_id: id.optional() }).and(shape)), b = await check(db, p, raw)
    const made = await db.tx(async t => {
      await t.q('SELECT 1 FROM projects WHERE id=$1 FOR UPDATE', [p.id]); if ((await t.q('SELECT count(*)::int n FROM repeats WHERE project_id=$1', [p.id]))[0].n >= 200) fail(400, 'Satu project boleh ada 200 kerja berulang sahaja')
      let last: string | null = null
      if (raw.item_id) { const i = await item(t, u, raw.item_id, true); if (i.project_id !== p.id || i.parent_id || i.repeat_id) fail(400, 'Kerja ini tidak boleh dijadikan kerja berulang'); last = i.due_date ?? today() }
      const [r] = await t.q('INSERT INTO repeats(project_id,created_by,rule,start_date,until,lead,length,wait,template,last_date,next_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id', [p.id, u.id, JSON.stringify(b.rule), b.start_date, b.until, b.lead, b.length, b.wait, JSON.stringify(b.template), last, await next(t, p, b, last)])
      if (raw.item_id) await t.q('UPDATE items SET repeat_id=$1 WHERE id=$2', [r.id, raw.item_id])
      return r.id
    })
    await runRepeats(db, made); return c.json({ id: made })
  })
  app.put('/api/repeats/:id', async c => {
    const { r, p } = await own(c), b = await check(db, p, await body(c, shape))
    await db.q('UPDATE repeats SET rule=$1,start_date=$2,until=$3,lead=$4,length=$5,wait=$6,template=$7,next_date=$8,enabled=true,error=NULL WHERE id=$9', [JSON.stringify(b.rule), b.start_date, b.until, b.lead, b.length, b.wait, JSON.stringify(b.template), await next(db, p, b, r.last_date), r.id])
    await runRepeats(db, r.id); return c.json({ ok: true })
  })
  app.patch('/api/repeats/:id', async c => {
    const { r, p } = await own(c), { enabled } = await body(c, z.object({ enabled: z.boolean() }))
    if (enabled) { await check(db, p, r); await db.q('UPDATE repeats SET enabled=true,error=NULL,next_date=$1 WHERE id=$2', [await next(db, p, r, r.last_date), r.id]); await runRepeats(db, r.id) } else await db.q('UPDATE repeats SET enabled=false WHERE id=$1', [r.id])
    return c.json({ ok: true })
  })
  app.delete('/api/repeats/:id', async c => { const { r } = await own(c); await db.q('DELETE FROM repeats WHERE id=$1', [r.id]); return c.json({ ok: true }) })
}
