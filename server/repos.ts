// Sambungan repo: alamat webhook setiap project, rujukan pada kerja, dan pergerakan status automatik.
import { randomBytes } from 'node:crypto'
import type { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import type { DB } from './db.ts'
import { codes, read, sender, trusted, type Kind, type News } from './hooks.ts'

type Kit = { db: DB; url?: string; fail: (s: 400 | 401 | 403 | 404 | 409 | 413, m: string) => never; body: any; num: any; project: (db: DB, u: any, id: number, level?: 'read' | 'write' | 'manage') => Promise<any>; load: (db: DB, id: number) => Promise<any>; move: (db: DB, u: any, p: any, i: any, to: number) => Promise<boolean>; log: (db: DB, item: number, user: number | null, text: string) => Promise<unknown> }
const MAX = 10 * 1048576, NAME: Record<Kind, string> = { github: 'GitHub', gitlab: 'GitLab', bitbucket: 'Bitbucket' }
export type Moves = { branch: number | null; open: number | null; merge: number | null }
// Cadangan awal: PR dibuka ke status semakan, merge ke status siap. Status yang perlu kelulusan tidak dicadangkan.
export function guess(st: any[]): Moves {
  const doing = st.filter(s => s.category === 'doing' && !s.needs_approval), done = st.filter(s => s.category === 'done' && !s.needs_approval)
  return { branch: null, open: doing.find(s => /review|semak/i.test(s.name))?.id ?? null, merge: done[0]?.id ?? null }
}
export function repoRoutes(app: Hono<any>, { db, url, fail, body, num, project, load, move, log }: Kit) {
  const at = '/api/projects/:id/repos', boss = (c: any) => project(db, c.get('user'), num(c), 'manage'), fresh = () => randomBytes(24).toString('hex')
  const base = (c: any) => (url || c.req.header('origin') || new URL(c.req.url).origin).replace(/\/+$/, ''), statuses = (t: DB, p: any) => t.q('SELECT * FROM statuses WHERE project_id=$1 ORDER BY position', [p.id])
  const one = async (t: DB, p: any, rid: number) => (await t.q('SELECT * FROM repos WHERE id=$1 AND project_id=$2', [rid, p.id]))[0] ?? fail(404, 'Sambungan repo tidak dijumpai')

  app.get(at, async c => { const p = await boss(c); return c.json({ moves: p.code_moves ?? guess(await statuses(db, p)), repos: (await db.q('SELECT id,kind,key,name,url,seen_at,error,created_at FROM repos WHERE project_id=$1 ORDER BY id', [p.id])).map(({ key, ...r }) => ({ ...r, hook: `${base(c)}/hook/${key}` })) }) })
  // Kod rahsia hanya dipulangkan sekali, semasa dicipta atau ditukar.
  app.post(at, async c => {
    const u = c.get('user'), p = await boss(c), b = await body(c, z.object({ kind: z.enum(['github', 'gitlab', 'bitbucket']) })), secret = fresh()
    return c.json(await db.tx(async t => {
      await t.q('SELECT 1 FROM projects WHERE id=$1 FOR UPDATE', [p.id]); if ((await t.q('SELECT count(*)::int n FROM repos WHERE project_id=$1', [p.id]))[0].n >= 20) fail(400, 'Satu project boleh sambung 20 repo sahaja')
      const [r] = await t.q('INSERT INTO repos(project_id,kind,key,secret,user_id) VALUES($1,$2,$3,$4,$5) RETURNING id', [p.id, b.kind, fresh(), secret, u.id]); return { id: r.id, secret }
    }))
  })
  app.post(at + '/:rid/secret', async c => { const p = await boss(c), r = await one(db, p, num(c, 'rid')), secret = fresh(); await db.q('UPDATE repos SET secret=$2,seen_at=NULL,error=NULL WHERE id=$1', [r.id, secret]); return c.json({ id: r.id, secret }) })
  app.delete(at + '/:rid', async c => { const p = await boss(c), r = await one(db, p, num(c, 'rid')); await db.q('DELETE FROM repos WHERE id=$1', [r.id]); return c.json({ ok: true }) })
  app.patch(at, async c => {
    const sid = z.number().int().positive().nullable(), p = await boss(c), b = await body(c, z.object({ branch: sid, open: sid, merge: sid }).partial()), st = await statuses(db, p), n = { ...(p.code_moves ?? guess(st)), ...b }
    for (const k of ['branch', 'open', 'merge'] as const) if (n[k] && !st.some(s => s.id === n[k])) { if (b[k]) fail(400, 'Status tidak sah'); n[k] = null }
    await db.q('UPDATE projects SET code_moves=$2 WHERE id=$1', [p.id, JSON.stringify(n)]); return c.json({ ok: true })
  })

  // Pelakon "sistem": tiada pengguna, jadi sejarah menunjukkan Sistem dan tiada sesiapa dikecualikan daripada alert.
  const step = async (t: DB, p: any, iid: number, to: number | null) => {
    if (!to) return; await t.q('SELECT 1 FROM items WHERE id=$1 FOR UPDATE', [iid]); const st = await statuses(t, p), i = await load(t, iid), a = st.find(s => s.id === i.status_id), b = st.find(s => s.id === to)
    // Hanya ke depan: merge lama tak boleh menarik balik kerja yang sudah lebih jauh.
    if (!a || !b || b.position <= a.position || i.category === 'done') return
    if (b.needs_approval && (await t.q(`SELECT 1 FROM approvals WHERE item_id=$1 AND state='pending' AND status_id=$2`, [iid, to])).length) return
    try { await move(t, { id: null, org_id: p.org_id, name: '', role: 'member' }, p, i, to) } catch (e) { if (!(e instanceof HTTPException)) throw e; await log(t, iid, null, `tak dapat digerakkan ke ${b.name} kerana aliran kerja tidak membenarkannya`) }
  }
  const apply = async (t: DB, r: any, p: any, n: News) => {
    const go: Moves = p.code_moves ?? guess(await statuses(t, p)), mr = r.kind === 'gitlab' ? 'merge request' : 'pull request'
    const find = async (...s: string[]) => { const l = codes(p.key, ...s); return l.length ? (await t.q('SELECT id FROM items WHERE project_id=$1 AND num=ANY($2::int[]) ORDER BY id', [p.id, l])).map(x => x.id as number) : [] }
    const put = async (iid: number, kind: string, ref: string, title: string, link: string | null, state: string | null, author: string | null, when: string | null) => (await t.q(`INSERT INTO code_refs(repo_id,item_id,kind,ref,title,url,state,author,at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9::timestamptz,now())) ON CONFLICT(repo_id,item_id,kind,ref) DO UPDATE SET title=excluded.title,url=coalesce(excluded.url,code_refs.url),state=excluded.state,at=CASE WHEN code_refs.kind='commit' THEN code_refs.at ELSE excluded.at END RETURNING (xmax=0) fresh`, [r.id, iid, kind, ref, title, link, state, author, when]))[0].fresh as boolean
    for (const b of n.branches) {
      if (b.gone) { await t.q(`DELETE FROM code_refs WHERE repo_id=$1 AND kind='branch' AND ref=$2`, [r.id, b.name]); continue }
      for (const iid of await find(b.name)) if (await put(iid, 'branch', b.name, b.name, b.url, null, null, null)) { await log(t, iid, null, `branch dibuat: ${b.name}`); await step(t, p, iid, go.branch) }
    }
    for (const k of n.commits) for (const iid of await find(k.text)) await put(iid, 'commit', k.id, k.text.split('\n')[0].slice(0, 200), k.url, null, k.author, k.at)
    if (!n.pr) return
    const x = n.pr, ids = await find(x.title, x.branch), was = new Map((await t.q(`SELECT item_id,state FROM code_refs WHERE repo_id=$1 AND kind='pr' AND ref=$2`, [r.id, x.no])).map(o => [o.item_id, o.state]))
    // "Merged" ialah penghujungnya. Mesej lama yang lambat sampai tidak mengubahnya.
    if ([...was.values()].includes('merged') && x.state !== 'merged') return
    await t.q(`DELETE FROM code_refs WHERE repo_id=$1 AND kind='pr' AND ref=$2 AND NOT item_id=ANY($3::int[])`, [r.id, x.no, ids])
    for (const iid of ids) {
      const old = was.get(iid); await put(iid, 'pr', x.no, x.title, x.url, x.state, x.author, null); if (old === x.state) continue
      const no = (r.kind === 'gitlab' ? '!' : '#') + x.no; await log(t, iid, null, x.state === 'merged' ? `${mr} ${no} di-merge` : x.state === 'closed' ? `${mr} ${no} ditutup tanpa merge` : x.state === 'draft' ? `${mr} ${no} dibuka sebagai draf` : `${mr} ${no} dibuka`)
      if (x.state === 'open') await step(t, p, iid, go.open)
      else if (x.state !== 'draft') { const [z] = await t.q(`SELECT count(*) FILTER(WHERE state IN('open','draft'))::int live,count(*) FILTER(WHERE state='merged')::int merged FROM code_refs WHERE item_id=$1 AND kind='pr'`, [iid]); if (!z.live && z.merged) await step(t, p, iid, go.merge) }
    }
  }
  // Di luar /api kerana pengirimnya bukan pelayar: tiada sesi, dan setiap mesej disahkan dengan kod rahsia.
  app.post('/hook/:key', async c => {
    const h = (k: string) => c.req.header(k), key = c.req.param('key'), [r] = /^[0-9a-f]{48}$/.test(key) ? await db.q('SELECT * FROM repos WHERE key=$1', [key]) : []; if (!r) fail(404, 'Tidak dijumpai')
    if (+(h('content-length') ?? 0) > MAX) fail(413, 'Mesej terlalu besar'); const parts: Uint8Array[] = []; let size = 0
    if (c.req.raw.body) for await (const x of c.req.raw.body as any) { size += x.length; if (size > MAX) fail(413, 'Mesej terlalu besar'); parts.push(x) }
    const raw = Buffer.concat(parts), bad = async (s: 400 | 401, m: string) => { await db.q('UPDATE repos SET error=$2 WHERE id=$1', [r.id, m]); return fail(s, m) }, from = sender(h)
    if (from !== r.kind) return bad(400, from ? `Mesej datang daripada ${NAME[from]}, bukan ${NAME[r.kind as Kind]}` : 'Mesej ini bukan daripada repo')
    if (!trusted(r.kind, r.secret, h, raw)) return bad(401, 'Kod rahsia tidak sepadan')
    let b: any; try { const s = raw.toString('utf8'); b = JSON.parse(/^application\/x-www-form-urlencoded/i.test(h('content-type') ?? '') ? new URLSearchParams(s).get('payload') ?? '' : s) } catch { return bad(400, 'Isi mesej tidak dapat dibaca') }
    const n = read(r.kind, b)
    await db.tx(async t => {
      if (!(await t.q('SELECT 1 FROM repos WHERE id=$1 FOR UPDATE', [r.id])).length) return
      await t.q(`UPDATE repos SET seen_at=now(),error=NULL,name=coalesce(nullif($2,''),name),url=coalesce($3,url) WHERE id=$1`, [r.id, n.repo.name, n.repo.url])
      const [p] = await t.q('SELECT * FROM projects WHERE id=$1 AND NOT archived AND has_mod(org_id,\'repo\')', [r.project_id]); if (p) await apply(t, r, p, n)
    })
    return c.json({ ok: true })
  })
}
