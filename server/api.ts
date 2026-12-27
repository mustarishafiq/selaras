// API awam (/api/v1) dengan kunci peribadi. Setiap kunci bertindak sebagai pemiliknya: akses, aliran kerja dan kelulusan sama seperti dalam aplikasi.
import { createHash, randomBytes } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { openapi, PAGE, PRIO, RATE } from '../shared/api.ts'
import { SERVER, serverText, translate, type Lang } from '../shared/i18n.ts'
import type { Core, User } from './app.ts'
import { HELD } from './orgs.ts'
import { GUEST } from './guests.ts'
import { barred, hasMod, LOCKED, NOMOD } from './billing.ts'
import type { DB } from './db.ts'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 429, message: string): never => { throw new HTTPException(status, { message }) }
const known = new Set(SERVER.map(x => x[0]))

const who = (a: string) => `CASE WHEN ${a}.id IS NOT NULL THEN json_build_object('id',${a}.id,'name',${a}.name,'email',${a}.email) END`
// Bentuk kerja yang sama untuk API dan webhook.
const SHAPE = `SELECT i.id,p.key||'-'||i.num code,json_build_object('id',p.id,'key',p.key,'name',p.name) project,i.title,i.description,i.type,json_build_object('id',s.id,'name',s.name,'category',s.category) status,(ARRAY['${PRIO.join("','")}'])[i.priority+1] priority,
  ${who('a')} assignee,${who('r')} reporter,(SELECT p.key||'-'||k.num FROM items k WHERE k.id=i.parent_id) parent,(SELECT json_build_object('id',x.id,'name',x.name) FROM sprints x WHERE x.id=i.sprint_id) sprint,(SELECT json_build_object('id',x.id,'name',x.name) FROM releases x WHERE x.id=i.release_id) release,
  i.start_date,i.due_date,i.points::float8 points,i.estimate estimate_minutes,(SELECT coalesce(sum(w.mins),0)::int FROM worklogs w WHERE w.item_id=i.id) spent_minutes,i.labels,i.blocked,EXISTS(SELECT 1 FROM approvals x WHERE x.item_id=i.id AND x.state='pending') approval_pending,
  (SELECT coalesce(jsonb_object_agg(f.name,i.vals->(f.id::text)),'{}') FROM fields f WHERE f.project_id=p.id) fields,i.created_at,i.updated_at,i.done_at
  FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id LEFT JOIN users a ON a.id=i.assignee_id LEFT JOIN users r ON r.id=i.reporter_id`
export async function shaped(db: DB, url: string, where: string, params: unknown[]): Promise<any[]> {
  return (await db.q(`${SHAPE} WHERE ${where}`, params)).map(({ id, code, ...x }) => ({ id, code, url: `${url}/p/${x.project.id}?kerja=${id}`, ...x }))
}

const ref = z.union([z.string().trim().min(1).max(300), z.number().int().positive()]).nullable(), day = z.iso.date().nullable()
const fieldsIn = z.strictObject({
  title: z.string(), description: z.string(), type: z.string(), status: z.union([z.string().trim().min(1), z.number().int().positive()]), priority: z.enum(PRIO), assignee: ref, parent: ref, sprint: ref, release: ref, start_date: day, due_date: day,
  points: z.number().nullable(), estimate_minutes: z.number().nullable(), labels: z.array(z.string()), blocked: z.string().nullable(), fields: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
}).partial()

export function apiV1({ db, url = '', visible, core, itemPatch }: { db: DB; url?: string; visible: (u: User) => string; core: Core; itemPatch: z.ZodObject<any> }) {
  const app = new Hono<{ Variables: { user: User; write: boolean; lang: Lang } }>(), base = url.replace(/\/+$/, ''), rate = new Map<number, { n: number; at: number }>()
  const say = (c: Context) => c.get('lang') ?? (/^\s*(ms|id)\b/i.test(c.req.header('accept-language') ?? '') ? 'ms' : 'en') as Lang
  app.onError((e, c) => {
    if (e instanceof HTTPException) { if (e.status === 401) c.header('WWW-Authenticate', 'Bearer'); return c.json({ error: serverText(say(c), e.message || 'Permintaan ditolak') }, e.status) }
    console.error(e); return c.json({ error: serverText(say(c), 'Ada masalah pada server. Cuba sekali lagi.') }, 500)
  })
  app.get('/openapi.json', c => { const l = say(c); return c.json(openapi(base || new URL(c.req.url).origin, s => translate(l, s))) })
  app.use(bodyLimit({ maxSize: 1048576, onError: () => fail(413, 'Permintaan terlalu besar') }))
  app.use(async (c, next) => {
    const t = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1]; if (!t) fail(401, 'Kunci API diperlukan dalam header Authorization')
    const [k] = await db.q(`SELECT k.id key_id,k.can_write,k.expires_at<now() old,k.used_at IS NULL OR k.used_at<now()-interval '1 minute' stale,o.api_who,o.held_at,u.id,u.name,u.email,u.lang,m.role,m.guest,o.id org_id,o.name org_name FROM api_keys k JOIN users u ON u.id=k.user_id JOIN orgs o ON o.id=k.org_id JOIN memberships m ON m.org_id=o.id AND m.user_id=u.id WHERE k.hash=$1`, [sha(t!)])
    if (!k) fail(401, 'Kunci API tidak sah atau sudah dibuang'); if (k.old) fail(401, 'Kunci API ini sudah tamat tempoh'); if (k.guest) fail(403, GUEST)
    c.set('lang', k.lang === 'ms' ? 'ms' : 'en')
    if (k.held_at) fail(403, HELD)
    if (k.api_who === 'off' || (k.api_who === 'admin' && k.role !== 'admin')) fail(403, 'Admin syarikat telah menutup akses API untuk anda')
    const now = Date.now(), r = rate.get(k.key_id); if (rate.size > 5000) for (const [a, b] of rate) if (now - b.at > 6e4) rate.delete(a)
    if (!r || now - r.at > 6e4) rate.set(k.key_id, { n: 1, at: now }); else if (++r.n > RATE) { c.header('Retry-After', String(Math.ceil((r.at + 6e4 - now) / 1000))); return c.json({ error: serverText(say(c), 'Terlalu banyak permintaan. Cuba semula sebentar lagi.') }, 429) }
    if (c.req.method !== 'GET' && !k.can_write) fail(403, 'Kunci API ini hanya boleh membaca')
    if (await barred(db, k.org_id, c.req.method, '/api/v1')) fail(403, LOCKED); if (!await hasMod(db, k.org_id, 'api')) fail(403, NOMOD)
    if (k.stale) await db.q('UPDATE api_keys SET used_at=now() WHERE id=$1', [k.key_id])
    c.set('user', { id: k.id, name: k.name, email: k.email, role: k.role, org_id: k.org_id, org_name: k.org_name, lang: k.lang }); c.set('write', k.can_write); await next()
  })
  const read = async <T extends z.ZodType>(c: Context, s: T): Promise<z.infer<T>> => {
    const j = await c.req.json().catch(e => { if (e instanceof HTTPException) throw e; return fail(400, 'Isi permintaan mesti JSON yang sah') }); return check(s, j)
  }
  const check = <T extends z.ZodType>(s: T, j: unknown): z.infer<T> => {
    const r = s.safeParse(j); if (r.success) return r.data
    const e: any = r.error.issues[0]; return fail(400, e.code === 'unrecognized_keys' ? `"${e.keys[0]}" tidak dikenali` : known.has(e.message) ? e.message : `Nilai ${e.path.join('.') || 'JSON'} tidak sah`)
  }
  const projectOf = async (c: Context, key: string) => { const u = c.get('user'), [p] = await db.q(`SELECT p.* FROM projects p WHERE (p.key=upper($1) OR p.id::text=$1) AND ${visible(u)} ORDER BY p.key=upper($1) DESC LIMIT 1`, [key]); return p ?? fail(404, 'Project tidak dijumpai') }
  const idOf = async (c: Context, q: DB, code: string): Promise<number> => {
    const m = /^([a-z][a-z0-9]{1,7})-(\d{1,9})$/i.exec(code), u = c.get('user'); if (!m && !/^\d{1,9}$/.test(code)) fail(404, 'Kerja tidak dijumpai')
    const [i] = await q.q(`SELECT i.id FROM items i JOIN projects p ON p.id=i.project_id WHERE ${m ? 'p.key=upper($1) AND i.num=$2::int' : 'i.id=$1::int'} AND ${visible(u)}`, m ? [m[1], m[2]] : [code]); return i?.id ?? fail(404, 'Kerja tidak dijumpai')
  }
  const one = async (iid: number) => (await shaped(db, base, 'i.id=$1', [iid]))[0]
  // Tukar nama kepada id. Kalau nama itu tiada, beritahu pilihan yang ada.
  const pick = (what: string, list: any[], v: string | number, keys = ['name']) => list.find(x => keys.some(k => String(x[k]).toLowerCase() === String(v).toLowerCase())) ?? list.find(x => String(x.id) === String(v)) ?? fail(400, `${what} "${v}" tidak wujud. Pilihan: ${list.slice(0, 20).map(x => x[keys[0]]).join(', ') || '-'}`)
  const inner = async (c: Context, t: DB, p: any, b: z.infer<typeof fieldsIn>) => {
    const { status, priority, assignee, parent, sprint, release, estimate_minutes, fields, ...rest } = b, o: any = { ...rest }, all = (table: string, more = '') => t.q(`SELECT * FROM ${table} WHERE project_id=$1 ${more} ORDER BY id`, [p.id])
    if (status !== undefined) o.status_id = pick('Status', await t.q('SELECT id,name FROM statuses WHERE project_id=$1 ORDER BY position', [p.id]), status).id
    if (priority !== undefined) o.priority = PRIO.indexOf(priority)
    if (estimate_minutes !== undefined) o.estimate = estimate_minutes
    if (assignee !== undefined) o.assignee_id = assignee === null ? null : (await t.q('SELECT u.id FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.org_id=$1 AND (u.email=lower($2) OR u.id::text=$2)', [p.org_id, String(assignee)]))[0]?.id ?? fail(400, 'Orang ini tiada akses ke project')
    if (parent !== undefined) o.parent_id = parent === null ? null : await idOf(c, t, String(parent))
    if (sprint !== undefined) o.sprint_id = sprint === null ? null : pick('Sprint', await all('sprints', `AND state<>'closed'`), sprint).id
    if (release !== undefined) o.release_id = release === null ? null : pick('Versi', await all('releases'), release).id
    if (fields) { const fs = await all('fields'); o.vals = Object.fromEntries(Object.entries(fields).map(([k, v]) => [pick('Field', fs, k).id, v])) }
    return check(itemPatch, o)
  }

  app.get('/me', c => { const u = c.get('user'); return c.json({ user: { id: u.id, name: u.name, email: u.email, role: u.role }, company: { id: u.org_id, name: u.org_name }, access: c.get('write') && u.role !== 'viewer' ? 'write' : 'read' }) })
  app.get('/members', async c => c.json({ data: await db.q(`SELECT u.id,u.name,u.email,CASE WHEN m.guest THEN 'guest' ELSE m.role END role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY u.id`, [c.get('user').org_id]) }))
  app.get('/projects', async c => c.json({ data: await db.q(`SELECT p.id,p.key,p.name,p.archived FROM projects p WHERE ${visible(c.get('user'))} ORDER BY p.id`) }))
  app.get('/projects/:key', async c => {
    const p = await projectOf(c, c.req.param('key')), q = (s: string) => db.q(s, [p.id]), ids = (await core.people(db, p)).filter(x => !x.guest).map(x => x.id)
    return c.json({ id: p.id, key: p.key, name: p.name, archived: p.archived, types: p.types, statuses: await q('SELECT id,name,category FROM statuses WHERE project_id=$1 ORDER BY position'), fields: await q('SELECT id,name,kind,required,options FROM fields WHERE project_id=$1 ORDER BY position'), sprints: await q('SELECT id,name,state FROM sprints WHERE project_id=$1 ORDER BY id'), releases: await q('SELECT id,name,released_on FROM releases WHERE project_id=$1 ORDER BY id'), people: await db.q('SELECT id,name,email FROM users WHERE id=ANY($1::int[]) ORDER BY id', [ids]) })
  })
  const listQ = z.strictObject({ project: z.string(), state: z.enum(['open', 'done']), status: z.string(), assignee: z.string(), q: z.string().trim().max(200), due_before: z.iso.date(), due_after: z.iso.date(), updated_since: z.iso.datetime({ offset: true }), limit: z.coerce.number().int().min(1).max(PAGE), after: z.coerce.number().int().min(0) }).partial()
  app.get('/items', async c => {
    const u = c.get('user'), f = check(listQ, c.req.query()), v: unknown[] = [], w = [visible(u)], add = (s: string, x: unknown) => { v.push(x); w.push(s.replaceAll('?', '$' + v.length)) }, n = f.limit ?? 50
    if (f.project) add('p.id=?', (await projectOf(c, f.project)).id)
    if (f.state) w.push(`i.done_at IS ${f.state === 'done' ? 'NOT ' : ''}NULL`)
    if (f.status) add('lower(s.name)=lower(?)', f.status)
    if (f.assignee === 'none') w.push('i.assignee_id IS NULL'); else if (f.assignee === 'me') add('i.assignee_id=?', u.id); else if (f.assignee) add('a.email=lower(?)', f.assignee)
    if (f.q) add(`(strpos(lower(i.title),lower(?))>0 OR p.key||'-'||i.num=upper(?))`, f.q)
    if (f.due_before) add('i.due_date<=?::date', f.due_before); if (f.due_after) add('i.due_date>=?::date', f.due_after); if (f.updated_since) add('i.updated_at>=?::timestamptz', f.updated_since); if (f.after) add('i.id>?', f.after)
    const rows = await shaped(db, base, `${w.join(' AND ')} ORDER BY i.id LIMIT ${n + 1}`, v), more = rows.length > n; if (more) rows.pop()
    return c.json({ data: rows, next: more ? rows.at(-1).id : null })
  })
  app.post('/items', async c => {
    const u = c.get('user'), { project: key, ...b } = await read(c, fieldsIn.extend({ project: z.union([z.string().min(1), z.number()], 'Pilih project') })); if (b.title === undefined) fail(400, 'Tajuk wajib diisi')
    const p = await core.project(db, u, (await projectOf(c, String(key))).id, 'write'); if (p.archived) fail(400, 'Project ini sudah diarkibkan')
    const iid = await db.tx(async t => { const x: any = await inner(c, t, p, b), n = await core.createItem(t, u, p, x); if (x.status_id) await core.changeStatus(t, u, p, await core.item(t, u, n, true), x.status_id); return n })
    return c.json(await one(iid), 201)
  })
  app.get('/items/:code', async c => c.json(await one(await idOf(c, db, c.req.param('code')))))
  app.patch('/items/:code', async c => {
    const u = c.get('user'), b = await read(c, fieldsIn), iid = await idOf(c, db, c.req.param('code'))
    await db.tx(async t => {
      await t.q('SELECT 1 FROM items WHERE id=$1 FOR UPDATE', [iid]); const i = await core.item(t, u, iid, true), p = await core.project(t, u, i.project_id, 'write'), x: any = await inner(c, t, p, b)
      await core.updateItem(t, u, p, i, x); if (x.due_date || x.start_date) await core.pushLinked(t, u, i.project_id, [iid])
    }); return c.json(await one(iid))
  })
  app.delete('/items/:code', async c => { const u = c.get('user'), i = await core.item(db, u, await idOf(c, db, c.req.param('code')), true); if (i.reporter_id !== u.id) await core.project(db, u, i.project_id, 'manage'); await core.dropItem(db, u, i.id); return c.json({ ok: true }) })
  const CM = `SELECT k.id,k.body AS text,CASE WHEN k.author IS NOT NULL THEN json_build_object('id',null,'name',k.author,'email',null) ELSE ${who('a')} END author,k.shared,k.created_at FROM comments k LEFT JOIN users a ON a.id=k.user_id WHERE`
  app.get('/items/:code/comments', async c => c.json({ data: await db.q(`${CM} k.item_id=$1 ORDER BY k.id`, [await idOf(c, db, c.req.param('code'))]) }))
  app.post('/items/:code/comments', async c => {
    const u = c.get('user'), b = await read(c, z.strictObject({ text: z.string().trim().min(1, 'Tulis komen dahulu').max(10000), shared: z.boolean().default(false) })), i = await core.item(db, u, await idOf(c, db, c.req.param('code')), true)
    const n = await db.tx(t => core.addComment(t, u, i, b.text, [], b.shared)); return c.json((await db.q(`${CM} k.id=$1`, [n]))[0], 201)
  })
  app.all('*', () => fail(404, 'Tidak dijumpai'))
  return app
}

// Urus kunci dari dalam aplikasi (dengan sesi log masuk biasa).
export function keyRoutes(app: Hono<any>, { db, fail, body, num, admin, recent }: { db: DB; fail: any; body: any; num: any; admin: (c: any) => User; recent: (c: any) => Promise<boolean> }) {
  const COLS = 'k.id,k.name,k.tail,k.can_write,k.expires_at,k.used_at,k.created_at'
  const open = async (u: User) => { const [o] = await db.q('SELECT api_who FROM orgs WHERE id=$1', [u.org_id]); return o.api_who === 'all' || (o.api_who === 'admin' && u.role === 'admin') }
  app.get('/api/keys', async c => { const u = c.get('user'); return c.json({ open: await open(u), fresh: await recent(c), keys: await db.q(`SELECT ${COLS} FROM api_keys k WHERE k.org_id=$1 AND k.user_id=$2 ORDER BY k.id DESC`, [u.org_id, u.id]) }) })
  app.post('/api/keys', async c => {
    const u = c.get('user') as User, b = await body(c, z.object({ name: z.string().trim().min(1, 'Wajib diisi').max(80), can_write: z.boolean(), days: z.union([z.literal(30), z.literal(90), z.literal(365)]).nullable() }))
    if (!await open(u)) fail(403, 'Admin syarikat telah menutup akses API untuk anda')
    // Kunci hidup lebih lama daripada sesi, jadi ia hanya boleh dicipta sejurus selepas log masuk.
    if (!await recent(c)) fail(403, 'Log masuk semula dahulu untuk mencipta kunci API.')
    if ((await db.q('SELECT count(*)::int n FROM api_keys WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]))[0].n >= 20) fail(400, 'Setiap orang boleh ada 20 kunci API sahaja')
    const key = 'sel_' + randomBytes(30).toString('base64url'), [r] = await db.q(`INSERT INTO api_keys(org_id,user_id,name,hash,tail,can_write,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+make_interval(days=>$7::int)) RETURNING id`, [u.org_id, u.id, b.name, sha(key), key.slice(-4), b.can_write && u.role !== 'viewer', b.days])
    return c.json({ id: r.id, key })
  })
  app.delete('/api/keys/:id', async c => { const u = c.get('user') as User; if (!(await db.q('DELETE FROM api_keys WHERE id=$1 AND org_id=$2 AND (user_id=$3 OR $4::boolean) RETURNING 1', [num(c), u.org_id, u.id, u.role === 'admin'])).length) fail(404, 'Tidak dijumpai'); return c.json({ ok: true }) })
  app.get('/api/org/keys', async c => { const u = admin(c); return c.json({ who: (await db.q('SELECT api_who FROM orgs WHERE id=$1', [u.org_id]))[0].api_who, keys: await db.q(`SELECT ${COLS},k.user_id,w.name owner FROM api_keys k JOIN users w ON w.id=k.user_id WHERE k.org_id=$1 ORDER BY k.used_at DESC NULLS LAST,k.id DESC`, [u.org_id]) }) })
  app.put('/api/org/keys', async c => { const u = admin(c), b = await body(c, z.object({ who: z.enum(['all', 'admin', 'off']) })); await db.q('UPDATE orgs SET api_who=$1 WHERE id=$2', [b.who, u.org_id]); return c.json({ ok: true }) })
}
