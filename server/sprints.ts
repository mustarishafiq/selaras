// Sprint: rancang, mula, tutup, dan laporan. Sejarahnya direkod oleh trigger dalam db.ts.
import type { Hono } from 'hono'
import { z } from 'zod'
import { sprintReport, UNITS } from '../shared/sprint.ts'
import { today, type DB } from './db.ts'

type Kit = { db: DB; fail: (s: 400 | 403 | 404 | 409, m: string) => never; body: any; num: any; project: (db: DB, u: any, id: number, level?: 'read' | 'write' | 'manage') => Promise<any>; calendar: (db: DB, org: number) => Promise<any> }
export function sprintRoutes(app: Hono<any>, { db, fail, body, num, project, calendar }: Kit) {
  const date = z.iso.date().nullable(), shape = z.object({ name: z.string().trim().min(1, 'Wajib diisi').max(80), goal: z.string().max(300), start_date: date, end_date: date })
  const order = (a: string | null, b: string | null) => { if (a && b && a > b) fail(400, 'Tarikh mula mesti sebelum tarikh tamat') }
  const lock = async (t: DB, p: any, sid: number) => { const [s] = await t.q('SELECT * FROM sprints WHERE id=$1 AND project_id=$2 FOR UPDATE', [sid, p.id]); if (!s) fail(404, 'Sprint tidak dijumpai'); return s }
  const write = (c: any) => project(db, c.get('user'), num(c), 'write')

  app.post('/api/projects/:id/sprints', async c => {
    const p = await write(c), b = await body(c, shape); order(b.start_date, b.end_date)
    await db.q('INSERT INTO sprints(project_id,name,goal,start_date,end_date) VALUES($1,$2,$3,$4,$5)', [p.id, b.name, b.goal, b.start_date, b.end_date]); return c.json({ ok: true })
  })
  app.patch('/api/projects/:id/sprints/:sid', async c => {
    const p = await write(c), b = await body(c, shape.partial())
    await db.tx(async t => {
      const s = await lock(t, p, num(c, 'sid')); if (s.state === 'closed') fail(400, 'Sprint yang sudah ditutup tidak boleh diubah')
      const n = { ...s, ...b }; order(n.start_date, n.end_date); if (s.state === 'active' && n.end_date && n.end_date < today(new Date(s.started_at))) fail(400, 'Tarikh tamat mesti selepas sprint bermula')
      await t.q('UPDATE sprints SET name=$2,goal=$3,start_date=$4,end_date=$5 WHERE id=$1', [s.id, n.name, n.goal, n.start_date, n.end_date])
    }); return c.json({ ok: true })
  })
  app.delete('/api/projects/:id/sprints/:sid', async c => { const p = await write(c); await db.tx(async t => { const s = await lock(t, p, num(c, 'sid')); if (s.state !== 'planned') fail(400, 'Hanya sprint yang belum bermula boleh dipadam'); await t.q('DELETE FROM sprints WHERE id=$1', [s.id]) }); return c.json({ ok: true }) })
  app.post('/api/projects/:id/sprints/:sid/start', async c => {
    const p = await write(c), b = await body(c, shape.pick({ goal: true, end_date: true }).partial())
    await db.tx(async t => {
      const s = await lock(t, p, num(c, 'sid')); if (s.state !== 'planned') fail(400, 'Sprint ini sudah dimulakan')
      if ((await t.q(`SELECT 1 FROM sprints WHERE project_id=$1 AND state='active'`, [p.id])).length) fail(409, 'Tutup sprint yang sedang berjalan dahulu')
      const end = b.end_date !== undefined ? b.end_date : s.end_date; if (end && end < today()) fail(400, 'Tarikh tamat sudah berlalu')
      await t.q(`UPDATE sprints SET state='active',started_at=now(),start_date=$2::date,end_date=$3::date,goal=$4 WHERE id=$1`, [s.id, today(), end, b.goal ?? s.goal])
    }); return c.json({ ok: true })
  })
  app.post('/api/projects/:id/sprints/:sid/close', async c => {
    const p = await write(c), b = await body(c, z.object({ to: z.number().int().positive().nullable().default(null) }))
    await db.tx(async t => {
      const s = await lock(t, p, num(c, 'sid')); if (s.state !== 'active') fail(400, 'Sprint ini tidak aktif')
      if (b.to && (await lock(t, p, b.to)).state !== 'planned') fail(400, 'Sprint tidak sah')
      await t.q(`UPDATE sprints SET state='closed',closed_at=now() WHERE id=$1`, [s.id]); await t.q('UPDATE items SET sprint_id=$2 WHERE sprint_id=$1 AND done_at IS NULL', [s.id, b.to])
    }); return c.json({ ok: true })
  })

  // Perubahan ketika menutup sprint mempunyai masa yang sama dengan closed_at, jadi ia tidak masuk dalam hasil.
  const reports = async (list: any[], org: number) => {
    const cal = await calendar(db, org), logs = await db.q(`SELECT l.sprint_id,l.item_id,l.at,l.here,l.done,l.points,l.estimate,l.at<=s.started_at early FROM sprint_log l JOIN sprints s ON s.id=l.sprint_id WHERE l.sprint_id=ANY($1::int[]) AND (s.closed_at IS NULL OR l.at<s.closed_at) ORDER BY l.at,l.id`, [list.map(s => s.id)])
    return list.map(s => sprintReport(logs.filter(l => l.sprint_id === s.id).map(l => ({ ...l, day: today(new Date(l.at)) })), { start: today(new Date(s.started_at)), end: s.end_date, closed: s.closed_at ? today(new Date(s.closed_at)) : null }, today(), cal))
  }
  app.get('/api/projects/:id/sprints/:sid/report', async c => {
    const u = c.get('user'), p = await project(db, u, num(c)), [s] = await db.q('SELECT * FROM sprints WHERE id=$1 AND project_id=$2', [num(c, 'sid'), p.id]); if (!s) fail(404, 'Sprint tidak dijumpai'); if (s.state === 'planned') fail(400, 'Sprint ini belum bermula')
    const [r] = await reports([s], u.org_id), info = new Map((await db.q(`SELECT i.id,i.title,$2||'-'||i.num code FROM items i WHERE i.id=ANY($1::int[]) AND i.project_id=$3`, [r.items.map(i => i.id), p.key, p.id])).map(i => [i.id, i]))
    return c.json({ sprint: s, ...r, items: r.items.map(i => ({ title: null, code: null, ...info.get(i.id), ...i })) })
  })
  app.get('/api/projects/:id/velocity', async c => {
    const u = c.get('user'), p = await project(db, u, num(c)), list = (await db.q(`SELECT * FROM sprints WHERE project_id=$1 AND state='closed' ORDER BY closed_at DESC,id DESC LIMIT 6`, [p.id])).reverse(), r = await reports(list, u.org_id)
    const [left] = await db.q('SELECT count(*)::int n,coalesce(sum(points),0)::float8 points,coalesce(sum(estimate),0)::int estimate FROM items WHERE project_id=$1 AND done_at IS NULL AND sprint_id IS NULL', [p.id])
    return c.json({ backlog: left, sprints: list.map((s, k) => ({ id: s.id, name: s.name, ...Object.fromEntries(UNITS.map(x => [x, { committed: r[k].units[x].committed, done: r[k].units[x].done }])) })) })
  })
}
