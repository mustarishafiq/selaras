// Papan pantau: setiap orang susun sendiri, dan boleh dikongsi. Data kad sentiasa ikut akses orang yang membuka, bukan pemilik papan.
import type { Hono } from 'hono'
import { z } from 'zod'
import { active, clean } from '../shared/filter.ts'
import { KINDS } from '../shared/board.ts'
import { COLORS } from '../shared/templates.ts'
import { today, TZ, type DB } from './db.ts'
import { where, order } from './views.ts'

type Kit = { db: DB; fail: (s: 400 | 403 | 404, m: string) => never; body: any; num: any; visible: (u: any) => string; ITEM: string }
export function boardRoutes(app: Hono<any>, { db, fail, body, num, visible, ITEM }: Kit) {
  const card = z.object({ id: z.string().regex(/^[a-z0-9]{1,12}$/i), kind: z.enum(KINDS), w: z.union([z.literal(1), z.literal(2), z.literal(4)]), title: z.string().trim().max(60).optional(), color: z.enum(COLORS as [string, ...string[]]).optional(), query: z.record(z.string(), z.unknown()).transform(clean).optional(), projects: z.array(z.number().int().positive()).max(50).optional() })
    .refine(x => !['number', 'list'].includes(x.kind) || (x.query && active(x.query)), 'Pilih tapisan untuk kad ini')
  const shape = z.object({ name: z.string().trim().min(1, 'Nama wajib diisi').max(60), cards: z.array(card).max(24, 'Satu papan boleh ada 24 kad sahaja').refine(l => new Set(l.map(x => x.id)).size === l.length, 'Kad berulang'), shared: z.boolean() })
  const own = async (c: any) => { const u = c.get('user'), [b] = await db.q('SELECT * FROM boards WHERE id=$1 AND org_id=$2 AND (user_id=$3 OR shared)', [num(c), u.org_id, u.id]); if (!b) fail(404, 'Papan tidak dijumpai'); if (b.user_id !== u.id && u.role !== 'admin') fail(403, 'Hanya pencipta atau admin boleh ubah papan ini'); return { u, b } }

  app.get('/api/boards', async c => { const u = c.get('user'); return c.json(await db.q(`SELECT b.id,b.name,b.cards,b.shared,b.user_id=$2 mine,b.user_id=$2 OR $3 can_edit,x.name owner FROM boards b JOIN users x ON x.id=b.user_id WHERE b.org_id=$1 AND (b.user_id=$2 OR b.shared) ORDER BY b.user_id=$2 DESC,b.id LIMIT 60`, [u.org_id, u.id, u.role === 'admin'])) })
  app.post('/api/boards', async c => {
    const u = c.get('user'), b = await body(c, shape); if (b.shared && u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat')
    return c.json(await db.tx(async t => {
      await t.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2 FOR UPDATE', [u.org_id, u.id]); if ((await t.q('SELECT count(*)::int n FROM boards WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]))[0].n >= 10) fail(400, 'Setiap orang boleh ada 10 papan sahaja')
      return (await t.q('INSERT INTO boards(org_id,user_id,name,cards,shared) VALUES($1,$2,$3,$4,$5) RETURNING id', [u.org_id, u.id, b.name, JSON.stringify(b.cards), b.shared]))[0]
    }))
  })
  app.patch('/api/boards/:id', async c => { const { u, b: o } = await own(c), b = await body(c, shape.partial()); if (b.shared && u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat'); await db.q('UPDATE boards SET name=$2,cards=$3,shared=$4 WHERE id=$1', [o.id, b.name ?? o.name, JSON.stringify(b.cards ?? o.cards), b.shared ?? o.shared]); return c.json({ ok: true }) })
  app.delete('/api/boards/:id', async c => { const { b } = await own(c); await db.q('DELETE FROM boards WHERE id=$1', [b.id]); return c.json({ ok: true }) })

  app.get('/api/card/:kind', async c => {
    const u = c.get('user'), kind = c.req.param('kind'), d = today()
    if (kind === 'number' || kind === 'list') {
      const f = clean(c.req.query()), v: unknown[] = []; if (!active(f)) fail(400, 'Pilih tapisan untuk kad ini'); const w = `${visible(u)} AND ${where(f, u.id, v)}`
      if (kind === 'list') return c.json(await db.q(`${ITEM} WHERE ${w} ORDER BY ${order(f)} LIMIT 8`, v))
      v.push(d); return c.json((await db.q(`SELECT count(*)::int n,count(*) FILTER(WHERE i.done_at IS NULL AND i.due_date<$${v.length}::date)::int late FROM items i JOIN projects p ON p.id=i.project_id WHERE ${w}`, v))[0])
    }
    const only = (c.req.query('projects') ?? '').split(',').filter((x: string) => /^\d{1,9}$/.test(x)).slice(0, 50).map(Number), P = `NOT p.archived AND ${visible(u)} AND (cardinality($1::int[])=0 OR p.id=ANY($1::int[]))`
    if (kind === 'status') return c.json((await db.q(`SELECT count(*) FILTER(WHERE s.category='todo')::int todo,count(*) FILTER(WHERE s.category='doing')::int doing,count(*) FILTER(WHERE s.category='done')::int done FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id WHERE ${P}`, [only]))[0])
    if (kind === 'flow') return c.json(await db.q(`WITH x AS(SELECT (i.created_at AT TIME ZONE '${TZ}')::date a,(i.done_at AT TIME ZONE '${TZ}')::date z FROM items i JOIN projects p ON p.id=i.project_id WHERE ${P}) SELECT to_char(w,'YYYY-MM-DD') week,(SELECT count(*)::int FROM x WHERE a>=w::date AND a<w::date+7) created,(SELECT count(*)::int FROM x WHERE z>=w::date AND z<w::date+7) done FROM generate_series(date_trunc('week',$2::date::timestamp)-interval '7 weeks',date_trunc('week',$2::date::timestamp),interval '1 week') w`, [only, d]))
    if (kind === 'load') return c.json(await db.q(`SELECT a.id,a.name,count(*)::int open,count(*) FILTER(WHERE i.due_date<$2::date)::int overdue,count(*) FILTER(WHERE i.due_date BETWEEN $2::date AND $2::date+7)::int soon FROM items i JOIN projects p ON p.id=i.project_id JOIN users a ON a.id=i.assignee_id WHERE i.done_at IS NULL AND ${P} GROUP BY a.id ORDER BY open DESC,a.name LIMIT 30`, [only, d]))
    if (kind === 'attention') return c.json(await db.q(`${ITEM} WHERE i.done_at IS NULL AND (i.due_date<$2::date OR i.blocked IS NOT NULL) AND ${P} ORDER BY i.due_date NULLS LAST LIMIT 50`, [only, d]))
    if (kind === 'sprints') return c.json(await db.q(`SELECT s.id,s.name,s.end_date,p.id project_id,p.name project_name,p.key,p.color,count(i.id)::int n,count(i.done_at)::int done FROM sprints s JOIN projects p ON p.id=s.project_id LEFT JOIN items i ON i.sprint_id=s.id WHERE s.state='active' AND ${P} GROUP BY s.id,p.id ORDER BY s.end_date NULLS LAST,s.id LIMIT 30`, [only]))
    return fail(404, 'Tidak dijumpai')
  })
}
