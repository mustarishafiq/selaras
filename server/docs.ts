// Dokumen dan nota project. Akses sama seperti project. Seorang menyunting pada satu masa; `rev` menghalang simpanan lama menindih yang baru.
import type { Hono } from 'hono'
import { z } from 'zod'
import { cleanDoc, EMPTY } from '../shared/doc.ts'
import type { DB } from './db.ts'

type Kit = { db: DB; fail: (s: 400 | 403 | 404 | 409 | 413, m: string) => never; body: any; num: any; visible: (u: any) => string; project: any; take: (c: any, to: { item?: number; doc?: number }) => Promise<any> }
const LIVE = `interval '75 seconds'`, SAME = `interval '15 minutes'`, KEEP = 60, MAX = 600_000
export function docRoutes(app: Hono<any>, { db, fail, body, num, visible, project, take }: Kit) {
  const id = z.number().int().positive(), title = z.string().trim().max(200)
  const page = z.unknown().transform((x, c) => { const d = JSON.stringify(x ?? null).length > MAX ? null : cleanDoc(x); if (!d) { c.addIssue({ code: 'custom', message: 'Isi halaman tidak sah atau terlalu panjang' }); return z.NEVER } return d })
  const get = async (q: DB, u: any, did: number, write = false) => {
    const [d] = await q.q(`SELECT d.*,p.archived,p.lead_id,d.editing_at>now()-${LIVE} live,e.name editing_name FROM docs d JOIN projects p ON p.id=d.project_id LEFT JOIN users e ON e.id=d.editing_id WHERE d.id=$1 AND d.gone_at IS NULL AND ${visible(u)}${write ? ' FOR UPDATE OF d' : ''}`, [did])
    if (!d) fail(404, 'Halaman tidak dijumpai'); if (write && u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat'); if (write && d.archived) fail(400, 'Project ini sudah diarkibkan'); return d
  }
  const writable = async (c: any) => { const p = await project(db, c.get('user'), num(c), 'write'); if (p.archived) fail(400, 'Project ini sudah diarkibkan'); return p }
  const level = async (q: DB, pid: number, parent: number | null | undefined) => {
    if (!parent) return 0
    const l = await q.q(`WITH RECURSIVE r AS(SELECT id,parent_id,1 n FROM docs WHERE id=$1 AND project_id=$2 AND gone_at IS NULL UNION ALL SELECT d.id,d.parent_id,n+1 FROM docs d JOIN r ON d.id=r.parent_id WHERE n<10) SELECT id FROM r`, [parent, pid]); if (!l.length) fail(400, 'Halaman induk tidak sah'); if (l.length > 3) fail(400, 'Halaman hanya boleh sampai 4 aras'); return l.length
  }
  // Simpanan orang yang sama dalam 15 minit jadi satu versi, supaya sejarah mudah dibaca.
  const keep = async (q: DB, d: any, uid: number) => {
    const [v] = await q.q('SELECT id,user_id,started>now()-' + SAME + ' fresh,fixed FROM doc_versions WHERE doc_id=$1 ORDER BY id DESC LIMIT 1', [d.id])
    if (v && v.user_id === uid && v.fresh && !v.fixed) await q.q('UPDATE doc_versions SET title=$2,body=$3,at=now() WHERE id=$1', [v.id, d.title, JSON.stringify(d.body)])
    else { await q.q('INSERT INTO doc_versions(doc_id,user_id,title,body) VALUES($1,$2,$3,$4)', [d.id, uid, d.title, JSON.stringify(d.body)]); await q.q('DELETE FROM doc_versions WHERE doc_id=$1 AND id NOT IN(SELECT id FROM doc_versions WHERE doc_id=$1 ORDER BY id DESC LIMIT ' + KEEP + ')', [d.id]) }
  }
  const save = async (q: DB, d: any, u: any, b: { title?: string; body?: any }) => {
    // Gambar mesti milik halaman dalam project ini, kerja yang disebut mesti dalam project yang sama.
    if (b.body?.files.length && (await q.q('SELECT count(*)::int n FROM files f JOIN docs x ON x.id=f.doc_id WHERE f.id=ANY($1::int[]) AND x.project_id=$2', [b.body.files, d.project_id]))[0].n !== b.body.files.length) fail(400, 'Gambar ini bukan milik project ini. Muat naik semula di sini.')
    const n = { id: d.id, title: b.title ?? d.title, body: b.body?.body ?? d.body }
    const [r] = await q.q('UPDATE docs SET title=$2,body=$3,text=$4,items=$5,rev=rev+1,updated_at=now(),updated_by=$6 WHERE id=$1 RETURNING rev', [d.id, n.title, JSON.stringify(n.body), b.body?.text ?? d.text, b.body?.items ?? d.items, u.id]); await keep(q, n, u.id); return r.rev
  }
  app.get('/api/projects/:id/docs', async c => { const p = await project(db, c.get('user'), num(c)); return c.json(await db.q(`SELECT d.id,d.parent_id,d.title,d.updated_at,u.name by_name,d.updated_by,left(d.text,160) peek,CASE WHEN d.editing_at>now()-${LIVE} THEN e.name END editing FROM docs d LEFT JOIN users u ON u.id=d.updated_by LEFT JOIN users e ON e.id=d.editing_id WHERE d.project_id=$1 AND d.gone_at IS NULL ORDER BY d.position,d.id`, [p.id])) })
  app.get('/api/docs', async c => {
    const u = c.get('user'), q = (c.req.query('q') ?? '').trim().slice(0, 100); if (q.length < 2) return c.json([])
    const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'
    return c.json(await db.q(`SELECT d.id,d.title,d.project_id,p.name project_name,p.color,d.updated_at,CASE WHEN d.text ILIKE $1 THEN CASE WHEN position(lower($2) in lower(d.text))>41 THEN '…'||regexp_replace(substr(d.text,position(lower($2) in lower(d.text))-40,140),'^\\S*\\s+','') ELSE left(d.text,140) END END peek FROM docs d JOIN projects p ON p.id=d.project_id WHERE ${visible(u)} AND NOT p.archived AND p.modules ? 'docs' AND d.gone_at IS NULL AND (d.title ILIKE $1 OR d.text ILIKE $1) ORDER BY d.title ILIKE $1 DESC,d.updated_at DESC LIMIT 8`, [like, q]))
  })
  app.post('/api/projects/:id/docs', async c => {
    const u = c.get('user'), p = await writable(c), b = await body(c, z.object({ title, parent_id: id.nullable().default(null), body: page.optional() }))
    return c.json(await db.tx(async t => {
      await t.q('SELECT 1 FROM projects WHERE id=$1 FOR UPDATE', [p.id]); await level(t, p.id, b.parent_id); if ((await t.q('SELECT count(*)::int n FROM docs WHERE project_id=$1', [p.id]))[0].n >= 2000) fail(400, 'Project ini sudah ada terlalu banyak halaman')
      const [d] = await t.q('INSERT INTO docs(project_id,parent_id,title,body,created_by,updated_by,position) VALUES($1,$2,$3,$4,$5,$5,(SELECT coalesce(max(position),0)+1 FROM docs WHERE project_id=$1)) RETURNING *', [p.id, b.parent_id, b.title, JSON.stringify(EMPTY), u.id])
      if (b.body) await save(t, d, u, { body: b.body }); return { id: d.id }
    }))
  })
  app.get('/api/docs/:id', async c => {
    const u = c.get('user'), d = await get(db, u, num(c)), [x] = await db.q('SELECT a.name created_name,b.name updated_name FROM docs d LEFT JOIN users a ON a.id=d.created_by LEFT JOIN users b ON b.id=d.updated_by WHERE d.id=$1', [d.id])
    return c.json({ id: d.id, project_id: d.project_id, parent_id: d.parent_id, title: d.title, body: d.body, rev: d.rev, created_at: d.created_at, updated_at: d.updated_at, updated_by: d.updated_by, ...x, editing: d.live && d.editing_id !== u.id ? d.editing_name : null, can_write: u.role !== 'viewer' && !d.archived, can_delete: !d.archived && u.role !== 'viewer' && (u.role === 'admin' || d.created_by === u.id || d.lead_id === u.id) })
  })
  // Ambil giliran menyunting. Dipanggil semula setiap 30 saat selagi editor terbuka.
  app.post('/api/docs/:id/edit', async c => { const u = c.get('user'), b = await body(c, z.object({ force: z.boolean().default(false) })); return c.json(await db.tx(async t => { const d = await get(t, u, num(c), true); if (d.live && d.editing_id !== u.id && !b.force) fail(409, `${d.editing_name} sedang menyunting halaman ini`); await t.q('UPDATE docs SET editing_id=$2,editing_at=now() WHERE id=$1', [d.id, u.id]); return { title: d.title, body: d.body, rev: d.rev } })) })
  app.post('/api/docs/:id/done', async c => { const u = c.get('user'); await db.q('UPDATE docs SET editing_id=NULL,editing_at=NULL WHERE id=$1 AND editing_id=$2', [(await get(db, u, num(c))).id, u.id]); return c.json({ ok: true }) })
  app.patch('/api/docs/:id', async c => {
    const u = c.get('user'), b = await body(c, z.object({ rev: z.number().int(), title: title.optional(), body: page.optional() }))
    return c.json(await db.tx(async t => { const d = await get(t, u, num(c), true); if (d.live && d.editing_id !== u.id) fail(409, `${d.editing_name} sedang menyunting halaman ini`); if (d.rev !== b.rev) fail(409, 'Halaman ini sudah diubah oleh orang lain'); return { rev: await save(t, d, u, b) } }))
  })
  app.post('/api/docs/:id/move', async c => {
    const u = c.get('user'), b = await body(c, z.object({ parent_id: id.nullable(), after: id.nullable() }))
    await db.tx(async t => {
      const d = await get(t, u, num(c), true); await t.q('SELECT 1 FROM projects WHERE id=$1 FOR UPDATE', [d.project_id])
      const under = await t.q('WITH RECURSIVE r AS(SELECT id,0 n FROM docs WHERE id=$1 UNION ALL SELECT d.id,n+1 FROM docs d JOIN r ON d.parent_id=r.id WHERE d.gone_at IS NULL AND n<10) SELECT id,n FROM r', [d.id])
      if (under.some(x => x.id === b.parent_id)) fail(400, 'Halaman tidak boleh dipindahkan ke bawah dirinya sendiri'); if (await level(t, d.project_id, b.parent_id) + Math.max(...under.map(x => x.n)) > 3) fail(400, 'Halaman hanya boleh sampai 4 aras')
      const l = (await t.q('SELECT id FROM docs WHERE project_id=$1 AND parent_id IS NOT DISTINCT FROM $2::int AND gone_at IS NULL AND id<>$3 ORDER BY position,id', [d.project_id, b.parent_id, d.id])).map(x => x.id); l.splice(b.after === null ? 0 : l.indexOf(b.after) < 0 ? l.length : l.indexOf(b.after) + 1, 0, d.id)
      await t.q('UPDATE docs SET parent_id=$2 WHERE id=$1', [d.id, b.parent_id]); await t.q('UPDATE docs d SET position=x.n FROM unnest($1::int[]) WITH ORDINALITY x(id,n) WHERE d.id=x.id', [l])
    }); return c.json({ ok: true })
  })
  // Padam boleh diundur selama 30 hari. Halaman di bawahnya naik satu aras, tidak turut hilang.
  app.delete('/api/docs/:id', async c => { const u = c.get('user'); await db.tx(async t => { const d = await get(t, u, num(c), true); if (u.role !== 'admin' && d.created_by !== u.id && d.lead_id !== u.id) fail(403, 'Hanya pencipta, ketua atau admin boleh padam halaman'); await t.q('UPDATE docs SET parent_id=$2 WHERE parent_id=$1', [d.id, d.parent_id]); await t.q('UPDATE docs SET gone_at=now(),editing_id=NULL,editing_at=NULL WHERE id=$1', [d.id]) }); return c.json({ ok: true }) })
  app.get('/api/projects/:id/docs/gone', async c => { const u = c.get('user'), p = await project(db, u, num(c), 'write'); return c.json(await db.q(`SELECT id,title,gone_at FROM docs WHERE project_id=$1 AND gone_at IS NOT NULL ORDER BY gone_at DESC LIMIT 50`, [p.id])) })
  app.post('/api/docs/:id/back', async c => { const u = c.get('user'), [d] = await db.q(`SELECT d.id,d.parent_id,p.id pid FROM docs d JOIN projects p ON p.id=d.project_id WHERE d.id=$1 AND d.gone_at IS NOT NULL AND ${visible(u)}`, [num(c)]); if (!d) fail(404, 'Halaman tidak dijumpai'); await project(db, u, d.pid, 'write'); await db.q('UPDATE docs SET gone_at=NULL,parent_id=(SELECT x.id FROM docs x WHERE x.id=docs.parent_id AND x.gone_at IS NULL) WHERE id=$1', [d.id]); return c.json({ ok: true }) })
  app.get('/api/docs/:id/versions', async c => { const d = await get(db, c.get('user'), num(c)); return c.json(await db.q('SELECT v.id,v.title,v.at,v.user_id,u.name by_name FROM doc_versions v LEFT JOIN users u ON u.id=v.user_id WHERE v.doc_id=$1 ORDER BY v.id DESC', [d.id])) })
  app.get('/api/docs/:id/versions/:vid', async c => { const d = await get(db, c.get('user'), num(c)); return c.json((await db.q('SELECT id,title,body,at FROM doc_versions WHERE id=$1 AND doc_id=$2', [num(c, 'vid'), d.id]))[0] ?? fail(404, 'Versi halaman tidak dijumpai')) })
  app.post('/api/docs/:id/restore', async c => {
    const u = c.get('user'), b = await body(c, z.object({ version: id }))
    await db.tx(async t => { const d = await get(t, u, num(c), true); if (d.live && d.editing_id !== u.id) fail(409, `${d.editing_name} sedang menyunting halaman ini`); const [v] = await t.q('SELECT * FROM doc_versions WHERE id=$1 AND doc_id=$2', [b.version, d.id]); if (!v) fail(404, 'Versi halaman tidak dijumpai'); await t.q('UPDATE doc_versions SET fixed=true WHERE doc_id=$1', [d.id]); await save(t, d, u, { title: v.title, body: cleanDoc(v.body) }) }); return c.json({ ok: true })
  })
  app.post('/api/docs/:id/files', async c => { const d = await get(db, c.get('user'), num(c)); if (c.get('user').role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat'); if (d.archived) fail(400, 'Project ini sudah diarkibkan'); return c.json(await take(c, { doc: d.id })) })
}
export const sweepDocs = (db: DB) => db.q(`DELETE FROM docs WHERE gone_at<now()-interval '30 days'`)
