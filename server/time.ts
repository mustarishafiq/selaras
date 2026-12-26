// Jejak masa: rekod setiap orang, satu timer setiap orang, helaian mingguan dan ringkasan team.
import type { Hono } from 'hono'
import { z } from 'zod'
import { LONG_TIMER, MAX_DAY } from '../shared/time.ts'
import { addDays, today, type DB } from './db.ts'

type Kit = { db: DB; fail: (s: 400 | 403 | 404 | 409, m: string) => never; body: any; num: any; visible: (u: any) => string; item: (db: DB, u: any, id: number, write?: boolean) => Promise<any>; project: (db: DB, u: any, id: number, level?: 'read' | 'write' | 'manage') => Promise<any> }
export function timeRoutes(app: Hono<any>, { db, fail, body, num, visible, item, project }: Kit) {
  const id = z.number().int().positive(), mins = z.number().int().min(1, 'Masa mesti sekurang-kurangnya 1 minit').max(MAX_DAY, 'Jumlah masa sehari paling banyak 24 jam'), note = z.string().trim().max(300)
  const day = z.iso.date().refine(d => d <= today(), 'Masa tidak boleh direkod untuk tarikh akan datang').refine(d => d >= '2000-01-01', 'Tarikh tidak sah')
  // Kunci baris keahlian supaya had sehari dan timer kekal betul walaupun dua peranti menyimpan serentak.
  const mine = <T>(u: any, fn: (t: DB) => Promise<T>) => db.tx(async t => { await t.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2 FOR UPDATE', [u.org_id, u.id]); return fn(t) }) as Promise<T>
  const open = async (t: DB, u: any, iid: number) => { const i = await item(t, u, iid, true); if (!(await t.q(`SELECT 1 FROM projects WHERE id=$1 AND modules ? 'time'`, [i.project_id])).length) fail(400, 'Jejak masa ditutup untuk project ini'); return i }
  const cap = async (t: DB, u: any, d: string) => { const [x] = await t.q('SELECT coalesce(sum(w.mins),0)::int n FROM worklogs w JOIN items i ON i.id=w.item_id JOIN projects p ON p.id=i.project_id WHERE p.org_id=$1 AND w.user_id=$2 AND w.day=$3::date', [u.org_id, u.id, d]); if (x.n > MAX_DAY) fail(400, 'Jumlah masa sehari paling banyak 24 jam') }
  const add = async (t: DB, u: any, iid: number, d: string, n: number, text = '') => { await t.q('INSERT INTO worklogs(item_id,user_id,day,mins,note) VALUES($1,$2,$3,$4,$5)', [iid, u.id, d, n, text]); await touch(t, iid); await cap(t, u, d) }
  // Merekod masa ialah tanda kerja bergerak, jadi alert "tiada update" bermula semula.
  const touch = (t: DB, iid: number) => t.q('UPDATE items SET updated_at=now() WHERE id=$1', [iid])
  const running = async (t: DB, u: any) => (await t.q('SELECT *,extract(epoch FROM now()-started_at)::float8 secs FROM timers WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]))[0]
  const log = async (t: DB, u: any, wid: number) => { const [w] = await t.q(`SELECT w.*,i.project_id FROM worklogs w JOIN items i ON i.id=w.item_id JOIN projects p ON p.id=i.project_id WHERE w.id=$1 AND ${visible(u)}`, [wid]); if (!w) fail(404, 'Rekod masa tidak dijumpai'); return w }

  app.get('/api/timer', async c => {
    const u = c.get('user'), r = await running(db, u); if (!r) return c.json(null)
    const [i] = await db.q(`SELECT i.title,p.key||'-'||i.num code,p.color,p.name project_name FROM items i JOIN projects p ON p.id=i.project_id WHERE i.id=$1 AND ${visible(u)}`, [r.item_id])
    return c.json({ item_id: r.item_id, started_at: r.started_at, day: today(new Date(r.started_at)), secs: Math.max(0, Math.floor(r.secs)), ...(i ?? { gone: true }) })
  })
  app.post('/api/timer', async c => {
    const u = c.get('user'), b = await body(c, z.object({ item_id: id }))
    return c.json(await mine(u, async t => {
      await open(t, u, b.item_id); const r = await running(t, u); let saved: any = null
      if (r?.item_id === b.item_id) return { saved }
      if (r) {
        const n = Math.round(r.secs / 60), [i] = await t.q(`SELECT p.key||'-'||i.num code FROM items i JOIN projects p ON p.id=i.project_id WHERE i.id=$1 AND ${visible(u)}`, [r.item_id])
        if (n > LONG_TIMER) fail(409, 'Timer sebelum ini berjalan lebih 12 jam. Hentikan dan semak masanya dahulu.')
        if (i && n > 0) { await add(t, u, r.item_id, today(new Date(r.started_at)), n); saved = { code: i.code, mins: n } }
        await t.q('DELETE FROM timers WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id])
      }
      await t.q('INSERT INTO timers(org_id,user_id,item_id) VALUES($1,$2,$3)', [u.org_id, u.id, b.item_id]); return { saved }
    }))
  })
  app.post('/api/timer/stop', async c => {
    // item_id memastikan borang lama pada peranti lain tak merekod masa pada kerja yang salah.
    const u = c.get('user'), b = await body(c, z.object({ item_id: id, mins, day, note: note.default('') }))
    await mine(u, async t => { const r = await running(t, u); if (r?.item_id !== b.item_id) fail(409, 'Timer ini sudah dihentikan'); await item(t, u, b.item_id, true); await add(t, u, b.item_id, b.day, b.mins, b.note); await t.q('DELETE FROM timers WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]) })
    return c.json({ ok: true })
  })
  app.delete('/api/timer', async c => { const u = c.get('user'); await db.q('DELETE FROM timers WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]); return c.json({ ok: true }) })

  app.post('/api/items/:id/time', async c => { const u = c.get('user'), iid = num(c), b = await body(c, z.object({ mins, day, note: note.default('') })); await mine(u, async t => { await open(t, u, iid); await add(t, u, iid, b.day, b.mins, b.note) }); return c.json({ ok: true }) })
  app.patch('/api/time/:id', async c => {
    const u = c.get('user'), wid = num(c), b = await body(c, z.object({ mins, day, note }).partial())
    await mine(u, async t => { const w = await log(t, u, wid); if (w.user_id !== u.id) fail(403, 'Anda hanya boleh ubah rekod masa sendiri'); await open(t, u, w.item_id); await t.q('UPDATE worklogs SET mins=$2,day=$3,note=$4 WHERE id=$1', [wid, b.mins ?? w.mins, b.day ?? w.day, b.note ?? w.note]); await cap(t, u, b.day ?? w.day) })
    return c.json({ ok: true })
  })
  app.delete('/api/time/:id', async c => { const u = c.get('user'), w = await log(db, u, num(c)); await project(db, u, w.project_id, w.user_id === u.id ? 'write' : 'manage'); await db.q('DELETE FROM worklogs WHERE id=$1', [w.id]); return c.json({ ok: true }) })
  // Satu petak helaian: tetapkan jumlah hari itu. Beza ditambah pada, atau ditolak daripada, rekod terakhir supaya nota lain kekal.
  app.put('/api/time/cell', async c => {
    const u = c.get('user'), b = await body(c, z.object({ item_id: id, day, mins: z.number().int().min(0).max(MAX_DAY, 'Jumlah masa sehari paling banyak 24 jam') }))
    await mine(u, async t => {
      await open(t, u, b.item_id); const l = await t.q('SELECT id,mins FROM worklogs WHERE item_id=$1 AND user_id=$2 AND day=$3::date ORDER BY id DESC', [b.item_id, u.id, b.day])
      let d = b.mins - l.reduce((n, w) => n + w.mins, 0); if (!d) return
      if (d > 0 && !l.length) return add(t, u, b.item_id, b.day, d)
      if (d > 0) await t.q('UPDATE worklogs SET mins=mins+$2 WHERE id=$1', [l[0].id, d])
      else for (const w of l) { if (!d) break; if (w.mins <= -d) { d += w.mins; await t.q('DELETE FROM worklogs WHERE id=$1', [w.id]) } else { await t.q('UPDATE worklogs SET mins=mins+$2 WHERE id=$1', [w.id, d]); d = 0 } }
      await touch(t, b.item_id); await cap(t, u, b.day)
    })
    return c.json({ ok: true })
  })

  const BRIEF = `SELECT i.id,i.title,p.key||'-'||i.num code,p.id project_id,p.name project_name,p.color,s.category,i.estimate,(SELECT coalesce(sum(k.mins),0)::int FROM worklogs k WHERE k.item_id=i.id) spent,p.modules ? 'time' live FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id`
  const from = (c: any) => { const r = z.iso.date().safeParse(c.req.query('from')); if (!r.success || r.data < '2000-01-01' || r.data > '2200-01-01') fail(400, 'Tarikh tidak sah'); return r.data as string }
  const leads = async (u: any) => u.role === 'admin' || (u.role !== 'viewer' && (await db.q('SELECT 1 FROM projects WHERE org_id=$1 AND lead_id=$2 LIMIT 1', [u.org_id, u.id])).length > 0)
  app.get('/api/time/week', async c => {
    const u = c.get('user'), a = from(c), z6 = addDays(a, 6), t = today()
    const cells = await db.q(`SELECT w.item_id,w.day,sum(w.mins)::int mins,string_agg(nullif(w.note,''),E'\\n' ORDER BY w.id) note FROM worklogs w JOIN items i ON i.id=w.item_id JOIN projects p ON p.id=i.project_id WHERE w.user_id=$1 AND w.day BETWEEN $2::date AND $3::date AND ${visible(u)} GROUP BY w.item_id,w.day`, [u.id, a, z6])
    // Minggu ini juga tunjuk kerja yang sedang dibuat, supaya masa boleh terus diisi.
    const rows = await db.q(`${BRIEF} WHERE ${visible(u)} AND (i.id=ANY($1::int[]) OR ($2 AND i.id IN(SELECT x.id FROM items x JOIN statuses y ON y.id=x.status_id JOIN projects r ON r.id=x.project_id WHERE x.assignee_id=$3 AND y.category='doing' AND r.org_id=$4 AND NOT r.archived AND r.modules ? 'time' ORDER BY x.due_date NULLS LAST,x.id LIMIT 8))) ORDER BY p.name,i.num`, [cells.map(x => x.item_id), a <= t && t <= z6 && u.role !== 'viewer', u.id, u.org_id])
    return c.json({ from: a, lead: await leads(u), rows: rows.map(r => ({ ...r, days: Object.fromEntries(cells.filter(x => x.item_id === r.id).map(x => [x.day, x.mins])), notes: Object.fromEntries(cells.filter(x => x.item_id === r.id && x.note).map(x => [x.day, x.note])) })) })
  })
  app.get('/api/time/pick', async c => {
    const u = c.get('user'), q = (c.req.query('q') ?? '').trim().slice(0, 100)
    return c.json(await db.q(`${BRIEF} WHERE ${visible(u)} AND NOT p.archived AND p.modules ? 'time' AND (($1<>'' AND (i.title ILIKE $2 OR p.key||'-'||i.num ILIKE $2)) OR ($1='' AND ((i.assignee_id=$3 AND i.done_at IS NULL) OR i.id IN(SELECT item_id FROM worklogs WHERE user_id=$3 AND day>$4::date)))) ORDER BY (i.assignee_id=$3) DESC NULLS LAST,(i.done_at IS NULL) DESC,i.updated_at DESC LIMIT 25`, [q, `%${q.replace(/[\\%_]/g, '\\$&')}%`, u.id, addDays(today(), -14)]))
  })
  const scope = async (u: any) => { if (!await leads(u)) fail(403, 'Hanya admin atau ketua project boleh lihat masa team'); return `${visible(u)}${u.role === 'admin' ? '' : ` AND p.lead_id=${Number(u.id)}`}` }
  app.get('/api/time/team', async c => {
    const u = c.get('user'), a = from(c), z6 = addDays(a, 6), w = await scope(u), IN = `FROM worklogs w JOIN items i ON i.id=w.item_id JOIN projects p ON p.id=i.project_id WHERE w.day BETWEEN $1::date AND $2::date AND ${w}`
    const cells = await db.q(`SELECT w.user_id,w.day,sum(w.mins)::int mins ${IN} GROUP BY w.user_id,w.day`, [a, z6])
    const who = await db.q(`SELECT u.id,u.name FROM users u LEFT JOIN memberships m ON m.user_id=u.id AND m.org_id=$1 WHERE u.id=ANY($2::int[]) OR (m.role<>'viewer' AND ($3 OR EXISTS(SELECT 1 FROM items i JOIN projects p ON p.id=i.project_id WHERE p.org_id=$1 AND i.assignee_id=u.id AND i.done_at IS NULL AND ${w}))) ORDER BY u.name`, [u.org_id, cells.map(x => x.user_id).filter(Boolean), u.role === 'admin'])
    return c.json({ people: who.map(p => ({ ...p, days: Object.fromEntries(cells.filter(x => x.user_id === p.id).map(x => [x.day, x.mins])) })), projects: await db.q(`SELECT p.id,p.name,p.color,sum(w.mins)::int mins ${IN} GROUP BY p.id,p.name,p.color ORDER BY mins DESC`, [a, z6]) })
  })
  app.get('/api/projects/:id/time', async c => {
    const u = c.get('user'), p = await project(db, u, num(c)), a = c.req.query('from') ? from(c) : null, W = `FROM worklogs w JOIN items i ON i.id=w.item_id WHERE i.project_id=$1 AND ($2::date IS NULL OR w.day>=$2::date)`
    return c.json({ people: await db.q(`SELECT x.id,coalesce(x.name,'Ahli lama') name,sum(w.mins)::int mins FROM worklogs w JOIN items i ON i.id=w.item_id LEFT JOIN users x ON x.id=w.user_id WHERE i.project_id=$1 AND ($2::date IS NULL OR w.day>=$2::date) GROUP BY x.id,x.name ORDER BY mins DESC`, [p.id, a]), days: await db.q(`SELECT w.day,sum(w.mins)::int mins ${W} GROUP BY w.day ORDER BY w.day`, [p.id, a]), items: await db.q(`SELECT w.item_id id,sum(w.mins)::int mins ${W} GROUP BY w.item_id`, [p.id, a]) })
  })
  app.get('/api/time/logs', async c => {
    const u = c.get('user'), pid = Number(c.req.query('project')) || null, a = c.req.query('from') ? from(c) : null, to = z.iso.date().safeParse(c.req.query('to')).data ?? null, w = pid ? visible(u) : await scope(u); if (pid) await project(db, u, pid)
    return c.json(await db.q(`SELECT w.day,x.name,p.key||'-'||i.num code,i.title,p.name project_name,w.mins,w.note FROM worklogs w JOIN items i ON i.id=w.item_id JOIN projects p ON p.id=i.project_id LEFT JOIN users x ON x.id=w.user_id WHERE ${w} AND ($1::int IS NULL OR p.id=$1) AND ($2::date IS NULL OR w.day>=$2::date) AND ($3::date IS NULL OR w.day<=$3::date) ORDER BY w.day,x.name,w.id LIMIT 20000`, [pid, a, to]))
  })
}
