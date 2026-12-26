// Tapisan disimpan: milik sendiri atau dikongsi dengan syarikat. Kiraannya ikut apa yang orang itu boleh nampak.
import type { Hono } from 'hono'
import { z } from 'zod'
import { active, clean, QUICK, type Query } from '../shared/filter.ts'
import { COLORS } from '../shared/templates.ts'
import { addDays, today, type DB } from './db.ts'

// Syarat SQL bagi satu tapisan. `v` ialah senarai parameter yang ditambah.
export function where(f: Query, me: number, v: unknown[]) {
  const w: string[] = [], d = today(), add = (sql: string, x: unknown) => { v.push(x); w.push(sql.replaceAll('?', `$${v.length}`)) }, ids = (s: string) => s.split(',').filter(x => /^\d+$/.test(x)).map(Number)
  if (f.q) add(`(i.title ILIKE ? OR i.description ILIKE ? OR p.key||'-'||i.num ILIKE ? OR i.labels::text ILIKE ? OR EXISTS(SELECT 1 FROM releases v WHERE v.id=i.release_id AND v.name ILIKE ?))`, `%${f.q.replace(/[\\%_]/g, '\\$&')}%`)
  if (f.project) add('p.id=ANY(?::int[])', ids(f.project)); else if (!f.q) w.push('NOT p.archived')
  if (f.assignee) { const a = f.assignee.split(','), l = ids(f.assignee); if (a.includes('me')) l.push(me); add(`(i.assignee_id=ANY(?::int[])${a.includes('none') ? ' OR i.assignee_id IS NULL' : ''})`, l) }
  if (f.state) w.push(`(${f.state.split(',').map(s => ({ open: 'i.done_at IS NULL', done: 'i.done_at IS NOT NULL', blocked: '(i.blocked IS NOT NULL AND i.done_at IS NULL)' })[s]).join(' OR ')})`)
  if (f.priority) add('i.priority=ANY(?::int[])', ids(f.priority))
  // Tarikh merujuk kerja yang belum siap, melainkan "Siap" dipilih.
  const live = f.state?.split(',').includes('done') ? '' : ' AND i.done_at IS NULL'
  if (f.due) add(`i.due_date=?::date${live}`, f.due)
  if (f.when === 'overdue') add('(i.due_date<?::date AND i.done_at IS NULL)', d)
  if (f.when === 'today') add(`i.due_date=?::date${live}`, d)
  if (f.when === 'week' || f.when === 'month') { add('i.due_date>=?::date', d); add(`i.due_date<=?::date${live}`, addDays(d, f.when === 'week' ? 6 : 29)) }
  if (f.when === 'none') w.push(`i.due_date IS NULL${live}`)
  return w.join(' AND ') || 'true'
}
export const order = (f: Query) => f.sort === 'due' ? 'i.due_date NULLS LAST,i.priority DESC,i.id' : f.sort === 'prio' ? 'i.priority DESC,i.due_date NULLS LAST,i.id' : 'i.updated_at DESC'

type Kit = { db: DB; fail: (s: 400 | 403 | 404, m: string) => never; body: any; num: any; visible: (u: any) => string }
export function viewRoutes(app: Hono<any>, { db, fail, body, num, visible }: Kit) {
  const query = z.record(z.string(), z.unknown()).transform(clean).refine(active, 'Pilih sekurang-kurangnya satu tapisan')
  const shape = z.object({ name: z.string().trim().min(1, 'Nama wajib diisi').max(60), color: z.enum(COLORS as [string, ...string[]]), query, shared: z.boolean(), pinned: z.boolean() })
  const get = async (c: any) => { const u = c.get('user'), [v] = await db.q('SELECT * FROM views WHERE id=$1 AND org_id=$2 AND (user_id=$3 OR shared)', [num(c), u.org_id, u.id]); if (!v) fail(404, 'Tapisan tidak dijumpai'); return { u, v } }
  const own = async (c: any) => { const { u, v } = await get(c); if (v.user_id !== u.id && u.role !== 'admin') fail(403, 'Hanya pencipta atau admin boleh ubah tapisan ini'); return { u, v } }
  const pin = (t: DB, view: number, user: number, on: boolean) => t.q(on ? 'INSERT INTO view_pins(view_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING' : 'DELETE FROM view_pins WHERE view_id=$1 AND user_id=$2', [view, user])

  app.get('/api/views', async c => {
    const u = c.get('user'), views = await db.q(`SELECT v.id,v.name,v.color,v.query,v.shared,v.user_id=$2 mine,u.name owner,EXISTS(SELECT 1 FROM view_pins x WHERE x.view_id=v.id AND x.user_id=$2) pinned FROM views v LEFT JOIN users u ON u.id=v.user_id WHERE v.org_id=$1 AND (v.user_id=$2 OR v.shared) ORDER BY v.user_id=$2 DESC,v.id LIMIT 200`, [u.org_id, u.id])
    const p: unknown[] = [], keys = Object.keys(QUICK), all: Query[] = [...keys.map(k => QUICK[k]), ...views.map(v => v.query)]
    const [n] = await db.q(`SELECT ${all.map((f, k) => `count(*) FILTER (WHERE ${where(f, u.id, p)})::int c${k}`).join(',')} FROM items i JOIN projects p ON p.id=i.project_id WHERE ${visible(u)}`, p)
    return c.json({ quick: Object.fromEntries(keys.map((k, x) => [k, n[`c${x}`]])), views: views.map((v, x) => ({ ...v, count: n[`c${keys.length + x}`], can_edit: v.mine || u.role === 'admin' })) })
  })
  app.post('/api/views', async c => {
    const u = c.get('user'), b = await body(c, shape); if (b.shared && u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat')
    return c.json({ id: await db.tx(async t => {
      await t.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2 FOR UPDATE', [u.org_id, u.id])
      if ((await t.q('SELECT count(*)::int n FROM views WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]))[0].n >= 50) fail(400, 'Setiap orang boleh simpan 50 tapisan sahaja')
      const [v] = await t.q('INSERT INTO views(org_id,user_id,name,color,query,shared) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [u.org_id, u.id, b.name, b.color, JSON.stringify(b.query), b.shared]); await pin(t, v.id, u.id, b.pinned); return v.id
    }) })
  })
  app.patch('/api/views/:id', async c => {
    const { u, v } = await own(c), b = await body(c, shape.partial()); if (b.shared && u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat')
    await db.tx(async t => {
      await t.q('UPDATE views SET name=$1,color=$2,query=$3,shared=$4 WHERE id=$5', [b.name ?? v.name, b.color ?? v.color, JSON.stringify(b.query ?? v.query), b.shared ?? v.shared, v.id])
      if (b.shared === false) await t.q('DELETE FROM view_pins WHERE view_id=$1 AND user_id<>$2', [v.id, v.user_id ?? 0])
      if (b.pinned !== undefined) await pin(t, v.id, u.id, b.pinned)
    }); return c.json({ ok: true })
  })
  app.put('/api/views/:id/pin', async c => { const { u, v } = await get(c), { on } = await body(c, z.object({ on: z.boolean() })); await pin(db, v.id, u.id, on); return c.json({ ok: true }) })
  app.delete('/api/views/:id', async c => { const { v } = await own(c); await db.q('DELETE FROM views WHERE id=$1', [v.id]); return c.json({ ok: true }) })
}
