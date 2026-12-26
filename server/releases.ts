// Versi: kumpulan kerja yang keluar bersama, tarikhnya, dan nota keluaran.
import type { Hono } from 'hono'
import { z } from 'zod'
import { today, type DB } from './db.ts'

type Kit = { db: DB; fail: (s: 400 | 403 | 404 | 409, m: string) => never; body: any; num: any; project: (db: DB, u: any, id: number, level?: 'read' | 'write' | 'manage') => Promise<any>; people: (db: DB, p: any) => Promise<any[]> }
export function releaseRoutes(app: Hono<any>, { db, fail, body, num, project, people }: Kit) {
  const date = z.iso.date().nullable(), notes = z.string().max(20000, 'Nota terlalu panjang'), shape = z.object({ name: z.string().trim().min(1, 'Wajib diisi').max(60), about: z.string().trim().max(300), due_date: date })
  const at = '/api/projects/:id/releases', write = (c: any) => project(db, c.get('user'), num(c), 'write')
  // Kunci project supaya nama yang sama atau dua tindakan serentak tidak bertindih.
  const hold = (t: DB, p: any) => t.q('SELECT 1 FROM projects WHERE id=$1 FOR UPDATE', [p.id])
  const get = async (t: DB, p: any, rid: number) => { const [r] = await t.q('SELECT * FROM releases WHERE id=$1 AND project_id=$2 FOR UPDATE', [rid, p.id]); if (!r) fail(404, 'Versi tidak dijumpai'); return r }
  const free = async (t: DB, p: any, name: string, me = 0) => { if ((await t.q('SELECT 1 FROM releases WHERE project_id=$1 AND lower(name)=lower($2) AND id<>$3', [p.id, name, me])).length) fail(409, 'Nama versi ini sudah digunakan') }
  const says = (t: DB, ids: number[], uid: number, text: string) => t.q('INSERT INTO activity(item_id,user_id,text) SELECT x,$2::int,$3::text FROM unnest($1::int[]) x', [ids, uid, text])

  app.post(at, async c => {
    const p = await write(c), b = await body(c, shape)
    return c.json(await db.tx(async t => { await hold(t, p); await free(t, p, b.name); return (await t.q('INSERT INTO releases(project_id,name,about,due_date) VALUES($1,$2,$3,$4) RETURNING id', [p.id, b.name, b.about, b.due_date]))[0] }))
  })
  app.patch(at + '/:rid', async c => {
    const p = await write(c), b = await body(c, shape.extend({ notes }).partial())
    await db.tx(async t => { await hold(t, p); const r = await get(t, p, num(c, 'rid')), n = { ...r, ...b }; if (n.name !== r.name) await free(t, p, n.name, r.id); await t.q('UPDATE releases SET name=$2,about=$3,due_date=$4,notes=$5 WHERE id=$1', [r.id, n.name, n.about, n.due_date, n.notes]) })
    return c.json({ ok: true })
  })
  app.delete(at + '/:rid', async c => { const p = await write(c); await db.tx(async t => { await hold(t, p); const r = await get(t, p, num(c, 'rid')); if (r.released_on) fail(400, 'Buka semula versi ini sebelum memadamnya'); await t.q('DELETE FROM releases WHERE id=$1', [r.id]) }); return c.json({ ok: true }) })
  app.post(at + '/:rid/items', async c => {
    const u = c.get('user'), p = await write(c), b = await body(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(500) }))
    return c.json({ n: await db.tx(async t => {
      await hold(t, p); const r = await get(t, p, num(c, 'rid')); if (r.released_on) fail(400, 'Versi ini sudah keluar. Buka semula untuk mengubah kerjanya.')
      const ids = (await t.q('UPDATE items i SET release_id=$1,updated_at=now() WHERE id=ANY($2::int[]) AND project_id=$3 AND release_id IS DISTINCT FROM $1 AND NOT EXISTS(SELECT 1 FROM releases o WHERE o.id=i.release_id AND o.released_on IS NOT NULL) RETURNING id', [r.id, b.ids, p.id])).map(x => x.id)
      await says(t, ids, u.id, `masukkan ke versi ${r.name}`); return ids.length
    }) })
  })
  app.post(at + '/:rid/release', async c => {
    const u = c.get('user'), p = await write(c), b = await body(c, z.object({ date: z.iso.date(), notes, to: z.number().int().positive().nullable() })); if (b.date > today()) fail(400, 'Tarikh keluar tidak boleh selepas hari ini')
    return c.json(await db.tx(async t => {
      await hold(t, p); const r = await get(t, p, num(c, 'rid')); if (r.released_on) fail(400, 'Versi ini sudah keluar')
      const to = b.to ? await get(t, p, b.to) : null; if (to && (to.id === r.id || to.released_on)) fail(400, 'Versi tidak sah')
      if (!(await t.q('SELECT 1 FROM items WHERE release_id=$1 AND done_at IS NOT NULL LIMIT 1', [r.id])).length) fail(400, 'Belum ada kerja yang siap dalam versi ini')
      const left = (await t.q('UPDATE items SET release_id=$2 WHERE release_id=$1 AND done_at IS NULL RETURNING id', [r.id, to?.id ?? null])).map(x => x.id)
      await says(t, left, u.id, to ? `masukkan ke versi ${to.name}` : 'keluarkan daripada versi')
      await t.q('UPDATE releases SET released_on=$2,notes=$3 WHERE id=$1', [r.id, b.date, b.notes])
      // Satu alert setiap orang yang buat atau minta kerja dalam versi ini, bukan satu bagi setiap kerja.
      const who = new Set((await people(t, p)).map(x => x.id)), told = (await t.q('SELECT assignee_id id FROM items WHERE release_id=$1 UNION SELECT reporter_id FROM items WHERE release_id=$1', [r.id])).map(x => x.id).filter(x => x && x !== u.id && who.has(x))
      if (told.length) await t.q(`INSERT INTO notifications(org_id,user_id,kind,text,link,dedupe) SELECT $1::int,x,'release',$3::text,$4::text,'release:'||$5::text||':'||x FROM unnest($2::int[]) x ON CONFLICT(dedupe) DO NOTHING`, [u.org_id, told, `Versi sudah keluar: ${r.name}, ${p.name}`, `/p/${p.id}/release?versi=${r.id}`, r.id])
      return { moved: left.length }
    }))
  })
  app.post(at + '/:rid/reopen', async c => { const p = await write(c); await db.tx(async t => { await hold(t, p); const r = await get(t, p, num(c, 'rid')); if (!r.released_on) fail(400, 'Versi ini belum keluar'); await t.q('UPDATE releases SET released_on=NULL WHERE id=$1', [r.id]) }); return c.json({ ok: true }) })
}
