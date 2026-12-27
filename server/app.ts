import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { secureHeaders } from 'hono/secure-headers'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { addDays, today, TZ, type DB } from './db.ts'
import { mailRoutes, type Mailer } from './mail.ts'
import { createTg, tgRoutes, type Tg } from './tg.ts'
import { apiV1, keyRoutes } from './api.ts'
import { createPush, pushRoutes, type Push } from './push.ts'
import { createHooks, hookRoutes, type Hooks } from './webhooks.ts'
import { authRoutes, makeUser, proven, settle, type Google } from './auth.ts'
import { repeatRoutes } from './repeats.ts'
import { createScan, Down, VIRUS, type Scan } from './scan.ts'
import { pullRoutes, type Pull } from './pull.ts'
import { audit, auditRoutes, watch } from './audit.ts'
import { backupRoutes } from './backup.ts'
import { aiRoutes, createAi, type Ai } from './ai.ts'
import { askTwo, NEED, setupPath, twoOn, twoPublic, twoRoutes } from './two.ts'
import { GUEST, guestItems, guestPath, guestPeople, guestProject, guestRoutes, guestViews } from './guests.ts'
import { feedPublic, feedRoutes } from './feed.ts'
import { docRoutes } from './docs.ts'
import { boardRoutes } from './boards.ts'
import { guideRoutes, isNew } from './guide.ts'
import { HELD, heldPath } from './orgs.ts'
import { barred, billingRoutes, createBilling, FULL, isOwner, LOCKED, NOMOD, payPublic, seat, shut, standing, type Billing } from './billing.ts'
import { createWa, waPublic, waRoutes, type Wa } from './wa.ts'
import { repoRoutes } from './repos.ts'
import { ruleRoutes, runRules, type Chain } from './rules.ts'
import { releaseRoutes } from './releases.ts'
import { sprintRoutes } from './sprints.ts'
import { timeRoutes } from './time.ts'
import { order, viewRoutes, where } from './views.ts'
import { clean } from '../shared/filter.ts'
import { cleanName, MAX_MB, mimeOf, store, TooBig, type Store } from './files.ts'
import { push, type Cal } from '../shared/plan.ts'
import { clock, MAX_ESTIMATE } from '../shared/time.ts'
import { MAX_IMPORT } from '../shared/import.ts'
import { template as tpl, type Lang } from '../shared/i18n.ts'
import { COLORS, DEFAULT_ALERTS, PRIORITIES, TEMPLATES, VIEWS } from '../shared/templates.ts'

export type User = { id: number; name: string; email: string; role: 'admin' | 'member' | 'viewer'; guest?: boolean; strong?: boolean; org_id: number; org_name: string; lang?: string | null; chain?: Chain; quiet?: Map<number, any[]> }
type Env = { Variables: { user: User } }
const kdf = promisify(scrypt) as (p: string, s: string, n: number) => Promise<Buffer>
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const hashPassword = async (p: string) => { const s = randomBytes(16).toString('hex'); return s + ':' + (await kdf(p, s, 32)).toString('hex') }
const DUMMY = '00:' + '0'.repeat(64)
const checkPassword = async (p: string, h: string) => { const [s, k] = h.split(':'); return timingSafeEqual(await kdf(p, s, 32), Buffer.from(k, 'hex')) }
const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 429, message: string): never => { throw new HTTPException(status, { message }) }

const name = z.string().trim().min(1, 'Wajib diisi').max(80)
const email = z.string().trim().toLowerCase().pipe(z.email('Email tidak sah'))
const password = z.string().min(8, 'Password mesti sekurang-kurangnya 8 aksara').max(200)
const id = z.number().int().positive()
const date = z.iso.date().nullable()
const itemPatch = z.object({
  title: z.string().trim().min(1, 'Tajuk wajib diisi').max(300), description: z.string().max(50000), type: z.string().max(80),
  priority: z.number().int().min(0).max(3), assignee_id: id.nullable(), parent_id: id.nullable(), sprint_id: id.nullable(), release_id: id.nullable(),
  start_date: date, due_date: date, points: z.number().min(0).max(1000).nullable(), estimate: z.number().int().min(1).max(MAX_ESTIMATE, 'Anggaran terlalu besar').nullable(), labels: z.array(z.string().trim().min(1).max(40)).max(20),
  vals: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean(), z.null()])), blocked: z.string().trim().max(300).nullable(),
  rank: z.number(), status_id: id,
}).partial()
const body = async <T extends z.ZodType>(c: Context, s: T): Promise<z.infer<T>> => {
  const r = s.safeParse(await c.req.json().catch(() => ({})))
  if (!r.success) return fail(400, r.error.issues[0].message)
  return r.data
}
const num = (c: Context, k = 'id') => { const n = Number(c.req.param(k)); return Number.isInteger(n) && n > 0 ? n : fail(404, 'Tidak dijumpai') }

// Penapis akses: project private hanya untuk admin, ketua dan ahli project itu. Tetamu mesti dijemput ke setiap project, walaupun project itu terbuka.
export const visible = (u: User) => `(p.org_id=${+u.org_id} AND (${u.role === 'admin'} OR (p.visibility='org' AND NOT EXISTS(SELECT 1 FROM memberships gm WHERE gm.org_id=${+u.org_id} AND gm.user_id=${+u.id} AND gm.guest)) OR p.lead_id=${+u.id} OR EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=p.id AND pm.user_id=${+u.id})))`
// Alert hanya dipaparkan selagi orang itu masih ada akses, atau ia keputusan untuk permohonannya sendiri.
export const noticeAccess = (u: User, me: string) => ({ open: `(i.id IS NOT NULL AND ${visible(u)})`, sql: `(n.item_id IS NULL OR ${visible(u)} OR (n.kind IN('decision','done') AND i.reporter_id=${me}))` })
export const ITEM = `SELECT i.*, p.key||'-'||i.num code, p.name project_name, p.color, s.name status_name, s.category, a.name assignee_name, r.name reporter_name, (SELECT v.name FROM releases v WHERE v.id=i.release_id) release_name, (SELECT v.state FROM code_refs v WHERE v.item_id=i.id AND v.kind='pr' ORDER BY v.state IN('open','draft') DESC,v.at DESC,v.id DESC LIMIT 1) pr,
  (SELECT count(*)::int FROM items k WHERE k.parent_id=i.id) kids, (SELECT count(*)::int FROM items k WHERE k.parent_id=i.id AND k.done_at IS NOT NULL) kids_done,
  (SELECT count(*)::int FROM comments k WHERE k.item_id=i.id) comment_count, (SELECT coalesce(sum(k.mins),0)::int FROM worklogs k WHERE k.item_id=i.id) spent, (SELECT count(*)::int FROM files k WHERE k.item_id=i.id) file_count, EXISTS(SELECT 1 FROM approvals k WHERE k.item_id=i.id AND k.state='pending') pending,
  (SELECT string_agg(p.key||'-'||k.num,', ' ORDER BY k.num) FROM links l JOIN items k ON k.id=l.from_id WHERE l.to_id=i.id AND k.done_at IS NULL) waiting
  FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id LEFT JOIN users a ON a.id=i.assignee_id LEFT JOIN users r ON r.id=i.reporter_id`

export async function project(db: DB, u: User, pid: number, level: 'read' | 'write' | 'manage' = 'read') {
  const [p] = await db.q(`SELECT p.* FROM projects p WHERE p.id=$1 AND ${visible(u)}`, [pid])
  if (!p) fail(404, 'Project tidak dijumpai')
  if (level !== 'read' && u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat')
  if (level === 'manage' && u.role !== 'admin' && p.lead_id !== u.id) fail(403, 'Hanya admin atau ketua project boleh ubah setting')
  return p
}
async function item(db: DB, u: User, iid: number, write = false) {
  const [i] = await db.q(`${ITEM} WHERE i.id=$1 AND ${visible(u)}`, [iid])
  if (!i) fail(404, 'Kerja tidak dijumpai')
  if (write && u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat')
  return i
}
export const people = (db: DB, p: any) => db.q(`SELECT u.id,u.name,m.role,m.guest FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.org_id=$1 AND (($2='org' AND NOT m.guest) OR m.role='admin' OR u.id=$3 OR EXISTS(SELECT 1 FROM project_members x WHERE x.project_id=$4 AND x.user_id=u.id)) ORDER BY u.name`, [p.org_id, p.visibility, p.lead_id, p.id])
export const log = (db: DB, iid: number, uid: number | null, text: string) => db.q('INSERT INTO activity(item_id,user_id,text) VALUES($1,$2,$3)', [iid, uid, text])
export const follow = (db: DB, iid: number, uid: number) => db.q('INSERT INTO followers VALUES($1,$2) ON CONFLICT DO NOTHING', [iid, uid])
export const notify = async (db: DB, u: User, to: (number | null)[], iid: number, kind: string, text: string) => {
  for (const t of new Set(to)) if (t && t !== u.id) await db.q('INSERT INTO notifications(org_id,user_id,item_id,kind,text) VALUES($1,$2,$3,$4,$5)', [u.org_id, t, iid, kind, text])
}

export const calendar = async (db: DB, org: number): Promise<Cal & { holidays: { date: string; name: string }[] }> => ({
  weekend: (await db.q('SELECT weekend FROM orgs WHERE id=$1', [org]))[0].weekend, holidays: await db.q('SELECT date,name FROM holidays WHERE org_id=$1 ORDER BY date', [org]),
})
// Pautan hanya dalam project yang sama, jadi sesiapa yang boleh ubah satu boleh ubah kedua-duanya.
async function pushLinked(db: DB, u: User, pid: number, changed: number[]) {
  const links = await db.q('SELECT l.* FROM links l JOIN items i ON i.id=l.to_id WHERE i.project_id=$1', [pid])
  if (!links.length) return []
  const all = await db.q('SELECT i.id,i.assignee_id,i.start_date,i.due_date,i.done_at IS NOT NULL done FROM items i WHERE i.project_id=$1 ORDER BY i.id FOR UPDATE', [pid])
  const moved = push(all, links, changed, await calendar(db, u.org_id))
  for (const m of moved) {
    await db.q('UPDATE items SET start_date=$1,due_date=$2,updated_at=now() WHERE id=$3', [m.start_date, m.due_date, m.id])
    await log(db, m.id, u.id, `anjak ke ${m.start_date ?? m.due_date} sebab kerja sebelumnya berubah`)
  }
  return moved.map(m => { const o = all.find(x => x.id === m.id)!; return { id: m.id, start_date: o.start_date, due_date: o.due_date } })
}
async function addLink(db: DB, u: User, a: any, b: any) {
  if (a.id === b.id) fail(400, 'Kerja tak boleh dipautkan kepada diri sendiri')
  if (a.project_id !== b.project_id) fail(400, 'Pautan hanya boleh dalam project yang sama')
  if ((await db.q('WITH RECURSIVE r(id) AS(SELECT to_id FROM links WHERE from_id=$1 UNION SELECT l.to_id FROM links l JOIN r ON l.from_id=r.id) SELECT 1 FROM r WHERE id=$2', [b.id, a.id])).length) fail(400, 'Pautan ini akan jadi pusingan')
  const [n] = await db.q('INSERT INTO links VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING from_id', [a.id, b.id])
  if (n) await log(db, b.id, u.id, `mula selepas ${a.code} siap`)
  return !!n
}

async function deciders(db: DB, p: any, s: any, reporter: number | null) {
  const admins = (await db.q(`SELECT user_id FROM memberships WHERE org_id=$1 AND role='admin'`, [p.org_id])).map(r => r.user_id)
  const main = s.approver_id ?? p.lead_id
  let all = [...new Set<number>([...(main ? [main] : []), ...admins])]
  if (s.block_self) all = all.filter(x => x !== reporter)
  return { all, primary: all.includes(main) ? [main] : all }
}
async function applyStatus(db: DB, u: User, p: any, i: any, to: any) {
  await db.q(`UPDATE items SET status_id=$1, done_at=CASE WHEN $2='done' THEN coalesce(done_at,now()) END, updated_at=now() WHERE id=$3`, [to.id, to.category, i.id])
  await log(db, i.id, u.id, `tukar status dari ${i.status_name} ke ${to.name}`)
  await db.q(`UPDATE approvals SET state='cancelled',decided_at=now() WHERE item_id=$1 AND state='pending'`, [i.id])
  if (to.category === 'done') await notify(db, u, [i.reporter_id], i.id, 'done', `${i.code} siap: ${i.title}`)
  if (to.category === 'done' && i.category !== 'done') for (const n of await db.q(`${ITEM} JOIN links l ON l.to_id=i.id AND l.from_id=$1 WHERE i.done_at IS NULL AND NOT EXISTS(SELECT 1 FROM links x JOIN items k ON k.id=x.from_id WHERE x.to_id=i.id AND k.done_at IS NULL)`, [i.id]))
    await notify(db, u, [n.assignee_id], n.id, 'ready', `Boleh mula sekarang: ${n.code} ${n.title}`)
  await runRules(db, u, p, i.id, 'status', { status: to.id, note: `Status jadi ${to.name}`, quiet: u.quiet })
  if (to.category === 'done' && i.category !== 'done' && i.parent_id && !(await db.q('SELECT 1 FROM items WHERE (parent_id=$1 OR id=$1) AND (id=$1)=(done_at IS NOT NULL) LIMIT 1', [i.parent_id])).length) await runRules(db, u, p, i.parent_id, 'subs', { note: 'Semua subtask siap', quiet: u.quiet })
}
export async function changeStatus(db: DB, u: User, p: any, i: any, toId: number) {
  if (i.status_id === toId) return false
  const st = await db.q('SELECT * FROM statuses WHERE project_id=$1', [p.id])
  const from = st.find(s => s.id === i.status_id), to = st.find(s => s.id === toId) ?? fail(400, 'Status tidak sah')
  if (from.next_ids && !from.next_ids.includes(toId)) fail(400, `Dari "${from.name}" hanya boleh ke: ${st.filter(s => from.next_ids.includes(s.id)).map(s => s.name).join(', ') || 'tiada'}`)
  if (to.needs_approval) {
    const d = await deciders(db, p, to, i.reporter_id)
    // Automation tidak boleh meluluskan bagi pihak pelulus.
    if (u.chain || !d.all.includes(u.id)) {
      if (!d.all.length) fail(400, 'Tiada orang lain yang boleh meluluskan. Tetapkan pelulus dalam setting project.')
      await db.q(`UPDATE approvals SET state='cancelled',decided_at=now() WHERE item_id=$1 AND state='pending'`, [i.id])
      await db.q('INSERT INTO approvals(item_id,status_id,requested_by) VALUES($1,$2,$3)', [i.id, toId, u.id])
      await log(db, i.id, u.id, `minta kelulusan untuk ${to.name}`)
      await notify(db, u, d.primary, i.id, 'approval', `Perlu kelulusan anda: ${i.code} ${i.title}`)
      return true
    }
  }
  await applyStatus(db, u, p, i, to)
  return false
}
const cleanValues = (fields: any[], vals: Record<string, any>) => Object.fromEntries(fields.filter(f => Object.hasOwn(vals, f.id)).map(f => [f.id, vals[f.id] === undefined || vals[f.id] === '' ? null : vals[f.id]]))
export function fieldError(fields: any[], vals: Record<string, any>, all: boolean) {
  for (const f of fields) {
    const v = vals[f.id]; if (!Object.hasOwn(vals, f.id) && !all) continue
    if (v === undefined || v === null || v === '') { if (f.required) return `${f.name} wajib diisi`; continue }
    const ok = f.kind === 'number' || f.kind === 'money' ? typeof v === 'number' : f.kind === 'checkbox' ? typeof v === 'boolean'
      : f.kind === 'select' ? f.options.includes(v) : f.kind === 'date' ? z.iso.date().safeParse(v).success : typeof v === 'string'
    if (!ok) return `Nilai ${f.name} tidak sah`
  }
}
async function checkValues(db: DB, p: any, vals: Record<string, any>, all: boolean) {
  const fields = await db.q('SELECT * FROM fields WHERE project_id=$1', [p.id]), bad = fieldError(fields, vals, all)
  if (bad) fail(400, bad)
  return cleanValues(fields, vals)
}
async function updateItem(db: DB, u: User, p: any, i: any, b: z.infer<typeof itemPatch>, quiet?: Map<number, any[]>) {
  const { status_id, vals, ...rest } = b
  const set: Record<string, any> = { ...rest }
  if (b.type !== undefined && !p.types.includes(b.type)) fail(400, 'Jenis tidak sah')
  let who: any
  if (b.assignee_id) who = (await people(db, p)).find(x => x.id === b.assignee_id && !x.guest) ?? fail(400, 'Orang ini tiada akses ke project')
  if (b.sprint_id && !(await db.q(`SELECT 1 FROM sprints WHERE id=$1 AND project_id=$2 AND state<>'closed'`, [b.sprint_id, p.id])).length) fail(400, 'Sprint tidak sah')
  let ver: any
  if (b.release_id !== undefined && b.release_id !== i.release_id) {
    const l = await db.q('SELECT * FROM releases WHERE project_id=$1 AND id=ANY($2::int[]) FOR SHARE', [p.id, [b.release_id, i.release_id].filter(Boolean)]); ver = l.find(x => x.id === b.release_id)
    if (b.release_id && !ver) fail(400, 'Versi tidak sah'); if (l.some(x => x.released_on)) fail(400, 'Versi ini sudah keluar. Buka semula untuk mengubah kerjanya.')
  }
  if (b.parent_id) {
    const [par] = await db.q('SELECT parent_id FROM items WHERE id=$1 AND project_id=$2', [b.parent_id, p.id])
    if (!par || par.parent_id || b.parent_id === i.id || (i.id && i.kids)) fail(400, 'Induk tidak sah. Subtask hanya boleh satu aras.')
  }
  const start = b.start_date !== undefined ? b.start_date : i.start_date, due = b.due_date !== undefined ? b.due_date : i.due_date
  if (start && due && start > due) fail(400, 'Tarikh mula mesti sebelum tarikh siap')
  if (vals) set.vals = JSON.stringify({ ...i.vals, ...await checkValues(db, p, vals, false) })
  if (b.labels) set.labels = JSON.stringify([...new Set(b.labels)])
  const keys = Object.keys(set)
  if (keys.length) {
    // Susun semula (rank) bukan update kerja, jadi ia tak reset alert "tiada update".
    const touch = keys.some(k => k !== 'rank') ? ',updated_at=now()' : ''
    await db.q(`UPDATE items SET ${keys.map((k, n) => `${k}=$${n + 2}`).join(',')}${touch} WHERE id=$1`, [i.id, ...keys.map(k => set[k])])
    const says: Record<string, () => string> = {
      title: () => 'tukar tajuk', description: () => 'kemas kini penerangan', type: () => `tukar jenis ke ${b.type}`, priority: () => `tukar keutamaan ke ${PRIORITIES[b.priority!]}`,
      assignee_id: () => who ? `tugaskan kepada ${who.name}` : 'buang penerima tugas', due_date: () => b.due_date ? `tetapkan tarikh siap ${b.due_date}` : 'buang tarikh siap',
      start_date: () => b.start_date ? `tetapkan tarikh mula ${b.start_date}` : 'buang tarikh mula', blocked: () => b.blocked ? `tandakan tersekat: ${b.blocked}` : 'tanda tidak lagi tersekat',
      vals: () => 'kemas kini maklumat', labels: () => 'tukar label', sprint_id: () => b.sprint_id ? 'masukkan ke sprint' : 'pindah ke backlog', release_id: () => ver ? `masukkan ke versi ${ver.name}` : 'keluarkan daripada versi', points: () => `tetapkan anggaran ${b.points ?? 'kosong'}`, estimate: () => b.estimate ? `tetapkan anggaran masa ${clock(b.estimate)}` : 'buang anggaran masa', parent_id: () => 'tukar induk',
    }
    for (const k of keys) if (says[k] && (k === 'vals' || k === 'labels' || set[k] !== i[k])) await log(db, i.id, u.id, says[k]())
    if (who && who.id !== i.assignee_id) { await follow(db, i.id, who.id); const job = { id: i.id, text: `Ditugaskan kepada anda: ${i.code} ${b.title ?? i.title}` }; if (quiet) quiet.set(who.id, [...quiet.get(who.id) ?? [], job]); else await notify(db, u, [who.id], i.id, 'assigned', job.text) }
    if (b.blocked && !i.blocked) await notify(db, u, [p.lead_id], i.id, 'blocked', `Tersekat: ${i.code} ${i.title}`)
    if (b.blocked && !i.blocked) await runRules(db, u, p, i.id, 'blocked', { note: 'Tersekat', quiet })
  }
  return status_id ? changeStatus(db, quiet ? { ...u, quiet } : u, p, i, status_id) : false
}
// Tindakan pukal: satu alert ringkas setiap orang, bukan satu untuk setiap kerja.
async function notifyBatch(db: DB, u: User, q: Map<number, any[]>) {
  for (const [who, jobs] of q) if (jobs.length < 3) for (const j of jobs) await notify(db, u, [who], j.id, 'assigned', j.text)
    else if (who !== u.id) await db.q(`INSERT INTO notifications(org_id,user_id,kind,text) VALUES($1,$2,'assigned',$3)`, [u.org_id, who, `${jobs.length} kerja baru ditugaskan kepada anda`])
}
export async function createItem(db: DB, u: User, p: any, b: z.infer<typeof itemPatch> & { title: string }, quiet?: Map<number, any[]>) {
  // Kerja daripada automation dibuat dahulu, field wajibnya diisi kemudian.
  const vals = await checkValues(db, p, b.vals ?? {}, !u.chain)
  const [s] = await db.q('SELECT id FROM statuses WHERE project_id=$1 ORDER BY position LIMIT 1', [p.id])
  const [{ n }] = await db.q('UPDATE projects SET next_num=next_num+1 WHERE id=$1 RETURNING next_num-1 n', [p.id])
  const [{ id: iid }] = await db.q(`INSERT INTO items(project_id,num,title,type,status_id,reporter_id,rank,vals) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [p.id, n, b.title, b.type ?? p.types[0], s.id, u.id, n, JSON.stringify(vals)])
  await follow(db, iid, u.id); await log(db, iid, u.id, 'cipta kerja ini')
  const [i] = await db.q(`${ITEM} WHERE i.id=$1`, [iid])
  const { title: _t, vals: _v, status_id: _s, rank: _r, ...rest } = b
  await updateItem(db, u, p, i, rest, quiet)
  await runRules(db, u, p, iid, 'created', { quiet, note: 'Kerja baru' })
  return iid as number
}
export async function addComment(t: DB, u: User, i: any, text: string, mentions: number[] = [], open = false) {
  const shared = open || !!u.guest
  const [{ id: cid }] = await t.q('INSERT INTO comments(item_id,user_id,body,shared) VALUES($1,$2,$3,$4) RETURNING id', [i.id, u.id, text, shared]); await t.q('UPDATE items SET updated_at=now() WHERE id=$1', [i.id]); await log(t, i.id, u.id, 'tulis komen'); await follow(t, i.id, u.id)
  const p = await project(t, u, i.project_id), all = await people(t, p), near = u.guest ? new Set((await guestPeople(t, p)).map(x => x.id)) : null, ok = all.filter(x => mentions.includes(x.id) && (shared || !x.guest) && (!near || near.has(x.id))).map(x => x.id)
  for (const m of ok) await follow(t, i.id, m)
  await notify(t, u, ok, i.id, 'mention', `${u.name} mention anda dalam ${i.code}: ${text.slice(0, 120)}`)
  // Setiap tetamu project diberitahu bila komen dikongsi, dan ketua diberitahu bila tetamu bertanya pada kerja yang belum ada penerima.
  const fans = shared ? all.filter(x => x.guest).map(x => x.id) : []
  await notify(t, u, [i.assignee_id ?? (u.guest ? p.lead_id : null), ...fans].filter(x => x && !ok.includes(x)), i.id, 'comment', `${u.name} komen pada ${i.code} ${i.title}`)
  return cid as number
}
const dropItem = (db: DB, u: User, iid: number) => db.tx(async t => { await t.q(`SELECT set_config('selaras.user',$1,true)`, [String(u.id)]); const [i] = await t.q(`SELECT p.key||'-'||i.num||' '||i.title n,p.id FROM items i JOIN projects p ON p.id=i.project_id WHERE i.id=$1`, [iid]); await t.q('DELETE FROM items WHERE id=$1', [iid]); if (i) await audit(t, u, 'padam', `padam kerja: ${i.n}`, i.id) })
// Import dan pembatalannya tidak menghantar webhook untuk setiap baris.
const quiet = (t: DB) => t.q(`SELECT set_config('selaras.quiet','1',true)`)
const core = { project, item, people, createItem, updateItem, changeStatus, pushLinked, addComment, dropItem }
export type Core = typeof core
export async function createProject(db: DB, u: User, b: { name: string; key: string; template: string; about?: string; visibility?: 'org' | 'private'; lead_id?: number | null; lang?: Lang }) {
  const L = b.lang ?? 'en'
  const t = TEMPLATES.find(t => t.id === b.template) ?? fail(400, 'Template tidak sah')
  if ((await db.q('SELECT 1 FROM projects WHERE org_id=$1 AND key=$2', [u.org_id, b.key])).length) fail(409, `Kod ${b.key} sudah digunakan`)
  const [p] = await db.q(`INSERT INTO projects(org_id,key,name,about,color,item_name,types,modules,default_view,visibility,intake,alerts,lead_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
    [u.org_id, b.key, b.name, b.about ?? '', t.color, tpl(L, t.itemName), JSON.stringify([...new Set(t.types.map(x => tpl(L, x)))]), JSON.stringify(t.modules), t.view, b.visibility ?? (t.private ? 'private' : 'org'), !!t.intake, JSON.stringify(DEFAULT_ALERTS), b.lead_id ?? u.id])
  const ids: number[] = []
  for (const [n, s] of t.statuses.entries()) ids.push((await db.q('INSERT INTO statuses(project_id,name,category,position,needs_approval,block_self) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [p.id, tpl(L, s.name), s.category, n, !!s.approval, !!s.blockSelf]))[0].id)
  for (const [n, s] of t.statuses.entries()) {
    // Status yang boleh memintas kelulusan disekat: hanya status kelulusan boleh ke langkah selepasnya.
    const gate = t.statuses.findIndex(x => x.approval)
    const next = s.next ?? (gate >= 0 && n < gate ? t.statuses.map((_, k) => k).filter(k => k <= gate && k !== n) : null)
    if (next) await db.q('UPDATE statuses SET next_ids=$1 WHERE id=$2', [JSON.stringify(next.map(k => ids[k])), ids[n]])
  }
  for (const [n, f] of t.fields.entries()) await db.q('INSERT INTO fields(project_id,name,kind,options,required,position) VALUES($1,$2,$3,$4,$5,$6)', [p.id, tpl(L, f.name), f.kind, JSON.stringify((f.options ?? []).map(x => tpl(L, x))), !!f.required, n])
  return p
}

export function createApp(db: DB, { pull, mail, files = store(), scan = createScan(db, files, { addr: '' }), google, url = process.env.APP_URL, wa = createWa(db, { url }), tg = createTg(db, { url }), hooks = createHooks(db, { url }), push = createPush(db, { url }), billing = createBilling(db, { url }), ai = createAi(db) }: { ai?: Ai; pull?: Pull; mail?: Mailer; files?: Store; scan?: Scan; google?: Google; url?: string; wa?: Wa; tg?: Tg; hooks?: Hooks; push?: Push; billing?: Billing } = {}) {
  const app = new Hono<Env>()
  app.use(secureHeaders())
  // API awam guna kunci sendiri dan tidak pernah membaca cookie, jadi ia berada di luar semakan CSRF.
  app.route('/api/v1', apiV1({ db, url, visible, core, itemPatch }))
  payPublic(app, billing); feedPublic(app, db, url)
  app.use('/api/*', csrf())
  app.onError((e, c) => {
    if (e instanceof HTTPException) return c.json({ error: e.message || 'Permintaan ditolak' }, e.status)
    console.error(e); return c.json({ error: 'Ada masalah pada server. Cuba sekali lagi.' }, 500)
  })
  const tries = new Map<string, { n: number; at: number }>()
  const limit = (k: string, max = 10) => {
    const now = Date.now(); if (tries.size > 5000) for (const [a, b] of tries) if (now - b.at > 9e5) tries.delete(a)
    const t = tries.get(k); if (!t || now - t.at > 9e5) tries.set(k, { n: 1, at: now }); else if (++t.n > max) fail(429, 'Terlalu banyak cubaan. Cuba semula dalam 15 minit.')
  }
  // Sesi yang masih digunakan disambung sendiri, supaya app di phone tidak minta log masuk setiap bulan.
  const keep = (c: Context, t: string) => setCookie(c, 'sid', t, { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 2592000, secure: process.env.COOKIE_SECURE === '1' })
  // strong: langkah kedua sudah dibuktikan (app authenticator, kod pemulihan atau passkey).
  const login = async (c: Context, uid: number, org: number, extra: object = {}, strong = false) => !strong && await twoOn(db, uid) ? askTwo(db, c, uid, org, extra) : session(c, uid, org, extra, strong)
  const session = async (c: Context, uid: number, org: number, extra: object = {}, strong = false) => {
    const t = randomBytes(32).toString('base64url')
    await db.q(`INSERT INTO sessions(token_hash,user_id,org_id,expires_at,strong) VALUES($1,$2,$3,now()+interval '30 days',$4)`, [sha(t), uid, org, strong])
    keep(c, t); return c.json({ ok: true, ...extra })
  }

  const invite = async (q: DB, token: string) => (await q.q(`SELECT i.*,o.name org_name FROM invites i JOIN orgs o ON o.id=i.org_id WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now()`, [sha(token)]))[0] ?? fail(404, 'Jemputan ini sudah digunakan atau tamat tempoh')
  const kit = { db, mail, google, url, fail, body, limit, login, invite, name, email }, secured = authRoutes(app, kit)
  twoPublic(app, { db, fail, body, limit, session })

  app.post('/api/auth/signup', async c => {
    const b = await body(c, z.object({ name, email, password, workspace: name }))
    const h = await hashPassword(b.password)
    const r = await db.tx(t => makeUser(t, kit, { ...b, hash: h }))
    return login(c, r.u, r.o)
  })
  app.post('/api/auth/login', async c => {
    const b = await body(c, z.object({ email, password: z.string().max(200) })); limit('login:' + b.email)
    const [u] = await db.q('SELECT * FROM users WHERE email=$1', [b.email])
    if (!await checkPassword(b.password, u?.password_hash ?? DUMMY) || !u) return fail(401, 'Email atau password salah')
    const [m] = await db.q('SELECT org_id FROM memberships WHERE user_id=$1 ORDER BY org_id LIMIT 1', [u.id])
    if (!m) fail(403, 'Akaun ini tidak lagi dalam mana-mana syarikat')
    tries.delete('login:' + b.email)
    return login(c, u.id, m.org_id)
  })
  app.post('/api/auth/forgot', async c => {
    const b = await body(c, z.object({ email, lang: z.enum(['ms', 'en']).optional() })); limit('forgot:' + b.email, 3)
    if (!mail?.on) fail(400, 'Email belum disediakan. Minta admin syarikat buat link reset.')
    const [u] = await db.q('SELECT id,lang FROM users WHERE email=$1', [b.email])
    if (u) { const t = randomBytes(32).toString('base64url'); await db.q(`DELETE FROM resets WHERE expires_at<now()`); await db.q(`INSERT INTO resets(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')`, [sha(t), u.id]); await mail!.reset(b.email, u.lang ?? b.lang ?? null, t) }
    return c.json({ ok: true }) // Jawapan sama walaupun akaun tiada, supaya email orang tak boleh diteka.
  })
  // Link daripada admin hanya sah selagi orang itu ahli satu syarikat sahaja. Kalau tidak, admin satu syarikat boleh ambil alih akses syarikat lain.
  const RESET = `SELECT r.*,u.email,u.lang FROM resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=$1 AND r.expires_at>now() AND (r.org_id IS NULL OR NOT EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=r.user_id AND m.org_id<>r.org_id))`
  const resetRow = async (q: DB, token: string) => (await q.q(RESET, [sha(token)]))[0] ?? fail(404, 'Link ini sudah digunakan atau tamat tempoh. Minta link baru.')
  app.get('/api/auth/reset/:token', async c => c.json({ email: (await resetRow(db, c.req.param('token'))).email }))
  app.post('/api/auth/reset/:token', async c => {
    const token = c.req.param('token'), b = await body(c, z.object({ password })), h = await hashPassword(b.password)
    const u = await db.tx(async t => {
      const r = await resetRow(t, token)
      if (!(await t.q('DELETE FROM resets WHERE token_hash=$1 RETURNING 1', [sha(token)])).length) fail(404, 'Link ini sudah digunakan atau tamat tempoh. Minta link baru.')
      await t.q('DELETE FROM resets WHERE user_id=$1', [r.user_id]); await t.q('DELETE FROM sessions WHERE user_id=$1', [r.user_id])
      if (r.org_id === null) await proven(t, r.user_id) // link yang sampai melalui email membuktikan pemiliknya
      await t.q('UPDATE users SET password_hash=$1 WHERE id=$2', [h, r.user_id])
      await mail?.changed(t, r.email, r.lang); return r
    })
    tries.delete('login:' + u.email)
    const [m] = await db.q('SELECT org_id FROM memberships WHERE user_id=$1 ORDER BY org_id LIMIT 1', [u.user_id])
    if (!m) fail(403, 'Akaun ini tidak lagi dalam mana-mana syarikat')
    return login(c, u.user_id, m.org_id)
  })
  app.get('/api/invites/:token', async c => {
    const i = await invite(db, c.req.param('token'))
    return c.json({ email: i.email, org_name: i.org_name, guest: i.guest, project: i.project_id ? (await db.q('SELECT name FROM projects WHERE id=$1', [i.project_id]))[0]?.name : null, existing: (await db.q('SELECT 1 FROM users WHERE email=$1', [i.email])).length > 0 })
  })
  app.post('/api/invites/:token/accept', async c => {
    const token = c.req.param('token'); limit('invite:' + sha(token))
    const b = await body(c, z.object({ name: name.optional(), password }))
    const h = await hashPassword(b.password)
    const r = await db.tx(async t => {
      const i = await invite(t, token), [u] = await t.q('SELECT * FROM users WHERE email=$1', [i.email])
      if (!u) return makeUser(t, kit, { email: i.email, name: b.name ?? fail(400, 'Nama wajib diisi'), invite: token, hash: h })
      if (!await checkPassword(b.password, u.password_hash ?? DUMMY)) fail(401, 'Password salah')
      return { u: u.id as number, o: await settle(t, kit, u.id, u.email, token) }
    })
    return login(c, r.u, r.o)
  })

  const waKit = { db, wa, fail, body, limit }; waPublic(app, waKit)
  app.use('/api/*', async (c, next) => {
    const t = getCookie(c, 'sid')
    const [u] = t ? await db.q(`SELECT u.id,u.name,u.email,u.lang,u.mail,u.theme,m.role,m.guest,s.strong,o.need_two AND NOT m.guest AND NOT s.strong gate,o.id org_id,o.name org_name,CASE WHEN o.held_at IS NOT NULL THEN o.held_why END held,o.seen_at IS NULL OR o.seen_at<now()-interval '1 hour' quiet,s.expires_at<now()+interval '23 days' aging FROM sessions s JOIN users u ON u.id=s.user_id JOIN orgs o ON o.id=s.org_id JOIN memberships m ON m.org_id=o.id AND m.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now()`, [sha(t)]) : []
    if (!u) fail(401, 'Sila log masuk')
    if (u.aging) { await db.q(`UPDATE sessions SET expires_at=now()+interval '30 days' WHERE token_hash=$1`, [sha(t!)]); keep(c, t!) }
    delete u.aging; if (u.held !== null && !heldPath(c.req.method, c.req.path)) fail(403, HELD); if (u.quiet && u.held === null) await db.q('UPDATE orgs SET seen_at=now() WHERE id=$1', [u.org_id]); delete u.quiet; if (await barred(db, u.org_id, c.req.method, c.req.path)) fail(403, LOCKED); if (await shut(db, u.org_id, c.req.method, c.req.path)) fail(403, NOMOD); if (u.guest && !guestPath(c.req.method, c.req.path)) fail(403, GUEST); if (u.gate && !setupPath(c.req.path)) fail(403, NEED); c.set('user', u); const note = await watch(db, u, c); await next(); if (note && c.res.status < 300) await note().catch(e => console.error('Audit log failed:', e))
  })
  const { fresh, recent, enrol } = secured()
  const admin = (c: Context<Env>) => { const u = c.get('user'); if (u.role !== 'admin') fail(403, 'Hanya admin boleh buat ini'); return u }

  twoRoutes(app, { db, fail, body, num, admin, limit, fresh, recent, enrol }); auditRoutes(app, { db, fail, admin }); backupRoutes(app, { db, fail, body, admin, limit, files }); aiRoutes(app, { db, ai, fail, body, num, admin, limit, project, people, calendar })

  app.get('/api/me', async c => { const u = c.get('user'); return c.json({ ...u, today: today(), ai: !u.guest && u.role !== 'viewer' && await ai.ready(u.org_id), mail_on: !!mail && (mail.on || !!await mail.own(u.org_id)), max_mb: MAX_MB, scan: scan.on, fresh: await isNew(db, u), owner: await isOwner(db, u), plan: u.guest ? null : await (async () => { const s = await standing(db, u.org_id); return s.on ? { state: s.state, days: s.days, until: s.until, locked: s.locked, name: s.plan.name, full: s.used >= s.people, mods: s.mods } : null })(), ...await calendar(db, u.org_id), orgs: await db.q('SELECT o.id,o.name FROM orgs o JOIN memberships m ON m.org_id=o.id WHERE m.user_id=$1 ORDER BY o.name', [u.id]) }) })
  app.patch('/api/me', async c => { const b = await body(c, z.object({ lang: z.enum(['ms', 'en']), mail: z.enum(['important', 'all', 'off']), wa: z.enum(['important', 'all', 'off']), name, theme: z.string().regex(/^#[0-9a-f]{6}$/i, 'Warna tidak sah').nullable() }).partial()); await db.q('UPDATE users SET lang=coalesce($1,lang),mail=coalesce($2,mail),name=coalesce($3,name),theme=CASE WHEN $4 THEN $5 ELSE theme END,wa=coalesce($7,wa) WHERE id=$6', [b.lang ?? null, b.mail ?? null, b.name ?? null, b.theme !== undefined, b.theme ?? null, c.get('user').id, b.wa ?? null]); return c.json({ ok: true }) })
  app.post('/api/me/password', async c => {
    const u = c.get('user'), b = await body(c, z.object({ current: z.string().max(200).optional(), password })); limit('pw:' + u.id)
    const [x] = await db.q('SELECT password_hash FROM users WHERE id=$1', [u.id]); if (!x.password_hash) await fresh(c); else if (!await checkPassword(b.current ?? '', x.password_hash)) fail(400, 'Password sekarang salah')
    const h = await hashPassword(b.password)
    await db.tx(async t => { await t.q('UPDATE users SET password_hash=$1 WHERE id=$2', [h, u.id]); await t.q('DELETE FROM resets WHERE user_id=$1', [u.id]); await t.q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [u.id, sha(getCookie(c, 'sid')!)]); await mail?.changed(t, u.email, u.lang ?? null) })
    tries.delete('pw:' + u.id); return c.json({ ok: true })
  })
  app.post('/api/members/:id/reset', async c => {
    const u = admin(c), uid = num(c), ms = await db.q('SELECT org_id FROM memberships WHERE user_id=$1', [uid])
    if (!ms.some(m => m.org_id === u.org_id)) fail(404, 'Tidak dijumpai')
    if (ms.length > 1) fail(409, 'Orang ini juga ahli syarikat lain, jadi dia perlu guna Lupa password sendiri.')
    const t = randomBytes(32).toString('base64url')
    await db.q(`INSERT INTO resets VALUES($1,$2,$3,now()+interval '24 hours')`, [sha(t), uid, u.org_id])
    if (uid !== u.id) await db.q(`INSERT INTO notifications(org_id,user_id,kind,text) VALUES($1,$2,'security',$3)`, [u.org_id, uid, `${u.name} buat link reset password untuk akaun anda`])
    return c.json({ token: t })
  })
  app.put('/api/calendar/weekend', async c => {
    const u = admin(c), b = await body(c, z.object({ weekend: z.array(z.number().int().min(0).max(6)).max(6, 'Mesti ada sekurang-kurangnya satu hari bekerja') }))
    await db.q('UPDATE orgs SET weekend=$1 WHERE id=$2', [JSON.stringify([...new Set(b.weekend)].sort()), u.org_id]); return c.json({ ok: true })
  })
  app.post('/api/holidays', async c => {
    const u = admin(c), b = await body(c, z.object({ items: z.array(z.object({ date: z.iso.date('Tarikh tidak sah'), name })).min(1).max(100) }))
    await db.tx(async t => { for (const h of b.items) await t.q('INSERT INTO holidays VALUES($1,$2,$3) ON CONFLICT(org_id,date) DO UPDATE SET name=excluded.name', [u.org_id, h.date, h.name]) }); return c.json({ ok: true })
  })
  app.delete('/api/holidays/:date', async c => { const u = admin(c), d = c.req.param('date'); if (!z.iso.date().safeParse(d).success) fail(400, 'Tarikh tidak sah'); await db.q('DELETE FROM holidays WHERE org_id=$1 AND date=$2', [u.org_id, d]); return c.json({ ok: true }) })
  app.post('/api/auth/logout', async c => { await db.q('DELETE FROM sessions WHERE token_hash=$1', [sha(getCookie(c, 'sid')!)]); deleteCookie(c, 'sid', { path: '/' }); return c.json({ ok: true }) })
  app.post('/api/auth/switch', async c => {
    const { org_id } = await body(c, z.object({ org_id: id }))
    if (!(await db.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2', [org_id, c.get('user').id])).length) fail(404, 'Syarikat tidak dijumpai')
    await db.q('UPDATE sessions SET org_id=$1 WHERE token_hash=$2', [org_id, sha(getCookie(c, 'sid')!)]); return c.json({ ok: true })
  })

  feedRoutes(app, { db, fail, body, num, url, project })

  // Orang
  app.get('/api/members', async c => c.json(await db.q(`SELECT u.id,u.name,u.email,m.role,m.guest,CASE WHEN m.guest THEN (SELECT coalesce(json_agg(p.name ORDER BY p.name),'[]') FROM project_members x JOIN projects p ON p.id=x.project_id WHERE x.user_id=u.id AND p.org_id=$1 AND ${visible(c.get('user'))}) END projects FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY m.guest,u.name`, [c.get('user').org_id])))
  app.post('/api/invites', async c => {
    const u = admin(c), b = await body(c, z.object({ email, role: z.enum(['admin', 'member', 'viewer']) }))
    if ((await db.q('SELECT 1 FROM memberships m JOIN users x ON x.id=m.user_id WHERE m.org_id=$1 AND x.email=$2', [u.org_id, b.email])).length) fail(409, 'Orang ini sudah menjadi ahli')
    const s = await standing(db, u.org_id); if (s.on && s.used + (await db.q('SELECT count(DISTINCT email)::int n FROM invites WHERE org_id=$1 AND NOT guest AND email<>$2 AND used_at IS NULL AND expires_at>now()', [u.org_id, b.email]))[0].n >= s.people) fail(403, FULL)
    const t = randomBytes(24).toString('base64url')
    await db.q(`INSERT INTO invites(token_hash,org_id,email,role,expires_at) VALUES($1,$2,$3,$4,now()+interval '7 days')`, [sha(t), u.org_id, b.email, b.role])
    const mailed = !!mail && (mail.on || !!await mail.own(u.org_id)); if (mailed) { limit('invites:' + u.org_id, 50); await mail!.invite(b.email, u.lang ?? null, u.name, u.org_name, t, u.org_id) }
    return c.json({ token: t, mailed })
  })
  const keepAdmin = async (t: DB, org: number) => {
    // Kunci baris org supaya dua admin tak boleh buang satu sama lain serentak.
    await t.q('SELECT 1 FROM orgs WHERE id=$1 FOR UPDATE', [org])
    return async () => { if (!(await t.q(`SELECT 1 FROM memberships WHERE org_id=$1 AND role='admin'`, [org])).length) fail(400, 'Syarikat mesti ada sekurang-kurangnya seorang admin') }
  }
  app.patch('/api/members/:id', async c => {
    const u = admin(c), uid = num(c), b = await body(c, z.object({ role: z.enum(['admin', 'member', 'viewer']) }))
    await db.tx(async t => { const chk = await keepAdmin(t, u.org_id); await seat(t, u.org_id, uid, fail); await t.q('UPDATE memberships SET role=$1,guest=false WHERE org_id=$2 AND user_id=$3', [b.role, u.org_id, uid]); await chk() }); return c.json({ ok: true })
  })
  app.delete('/api/members/:id', async c => {
    const u = admin(c), uid = num(c)
    await db.tx(async t => { const chk = await keepAdmin(t, u.org_id); await dropMember(t, u.org_id, uid); await chk() }); return c.json({ ok: true })
  })
  const dropMember = async (t: DB, org: number, uid: number) => {
    await t.q('DELETE FROM memberships WHERE org_id=$1 AND user_id=$2', [org, uid])
    await t.q('DELETE FROM sessions WHERE org_id=$1 AND user_id=$2', [org, uid]); await t.q('DELETE FROM timers WHERE org_id=$1 AND user_id=$2', [org, uid]); await t.q('DELETE FROM api_keys WHERE org_id=$1 AND user_id=$2', [org, uid]); await t.q('DELETE FROM feeds WHERE org_id=$1 AND user_id=$2', [org, uid])
    await t.q('DELETE FROM project_members WHERE user_id=$1 AND project_id IN(SELECT id FROM projects WHERE org_id=$2)', [uid, org])
    await t.q('UPDATE items SET assignee_id=NULL WHERE assignee_id=$1 AND done_at IS NULL AND project_id IN(SELECT id FROM projects WHERE org_id=$2)', [uid, org])
    await t.q('UPDATE projects SET lead_id=NULL WHERE lead_id=$1 AND org_id=$2', [uid, org])
    await t.q('UPDATE statuses SET approver_id=NULL WHERE approver_id=$1 AND project_id IN(SELECT id FROM projects WHERE org_id=$2)', [uid, org])
  }
  guestRoutes(app, { db, fail, body, num, project, limit, mail, email, drop: dropMember })

  // Project
  app.get('/api/projects', async c => {
    const rows = await db.q(`SELECT p.id,p.key,p.name,p.about,p.color,p.visibility,p.item_name,p.archived,p.modules,l.name lead_name,
      count(i.id) FILTER(WHERE i.done_at IS NULL)::int open, count(i.id) FILTER(WHERE i.done_at IS NOT NULL)::int done,
      count(i.id) FILTER(WHERE i.done_at IS NULL AND i.due_date<$1::date)::int overdue, count(i.id) FILTER(WHERE i.done_at IS NULL AND i.blocked IS NOT NULL)::int blocked,
      coalesce(max($1::date-i.due_date) FILTER(WHERE i.done_at IS NULL),0)::int worst
      FROM projects p LEFT JOIN users l ON l.id=p.lead_id LEFT JOIN items i ON i.project_id=p.id WHERE ${visible(c.get('user'))} GROUP BY p.id,l.name ORDER BY p.name`, [today()])
    if (c.get('user').guest) return c.json(rows.map(r => ({ id: r.id, key: r.key, name: r.name, about: r.about, color: r.color, visibility: r.visibility, item_name: r.item_name, archived: r.archived, modules: guestViews(r.modules), lead_name: r.lead_name, open: r.open, done: r.done, overdue: r.overdue, blocked: 0, worst: r.worst, health: r.overdue ? 'yellow' : 'green' })))
    return c.json(rows.map(r => ({ ...r, health: r.overdue && (r.worst > 7 || (r.overdue > 1 && r.overdue / r.open > .25)) ? 'red' : r.overdue || r.blocked ? 'yellow' : 'green' })))
  })
  app.post('/api/projects', async c => {
    const u = c.get('user'); if (u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat')
    const b = await body(c, z.object({ name, key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,7}$/, 'Kod mesti 2-8 huruf atau nombor, bermula dengan huruf'), template: z.string(), visibility: z.enum(['org', 'private']), lang: z.enum(['ms', 'en']).optional() }))
    return c.json(await db.tx(t => createProject(t, u, b)))
  })
  app.get('/api/projects/:id', async c => {
    const u = c.get('user'), p = await project(db, u, num(c))
    const [statuses, fields, sprints, members] = [await db.q('SELECT * FROM statuses WHERE project_id=$1 ORDER BY position', [p.id]), await db.q('SELECT * FROM fields WHERE project_id=$1 ORDER BY position', [p.id]),
      await db.q('SELECT * FROM sprints WHERE project_id=$1 ORDER BY id', [p.id]), await db.q('SELECT user_id FROM project_members WHERE project_id=$1', [p.id])]
    if (u.guest) return c.json(guestProject({ ...p, statuses, fields, people: await guestPeople(db, p) }))
    return c.json({ ...p, statuses, fields, sprints, guests: (await db.q('SELECT count(*)::int n FROM project_members x JOIN memberships m ON m.user_id=x.user_id AND m.org_id=$2 AND m.guest WHERE x.project_id=$1', [p.id, p.org_id]))[0].n, repo_count: (await db.q('SELECT count(*)::int n FROM repos WHERE project_id=$1', [p.id]))[0].n, releases: await db.q('SELECT id,name,about,due_date,released_on,notes FROM releases WHERE project_id=$1 ORDER BY released_on NULLS LAST,due_date NULLS LAST,id', [p.id]), member_ids: members.map(m => m.user_id), people: await people(db, p), can_manage: u.role === 'admin' || p.lead_id === u.id, can_write: u.role !== 'viewer' })
  })
  const list = z.array(z.string().trim().min(1).max(40)).min(1).max(20)
  app.patch('/api/projects/:id', async c => {
    const u = c.get('user'), p = await project(db, u, num(c), 'manage')
    const b = await body(c, z.object({
      name, about: z.string().max(300), color: z.enum(COLORS as [string, ...string[]]), item_name: name, types: list, modules: z.array(z.enum(VIEWS.map(v => v[0]) as [string, ...string[]])).min(1, 'Pilih sekurang-kurangnya satu paparan'), default_view: z.string(),
      visibility: z.enum(['org', 'private']), intake: z.boolean(), lead_id: id.nullable(), archived: z.boolean(), member_ids: z.array(id).max(500),
      alerts: z.object({ due_soon: z.boolean(), overdue: z.boolean(), escalate_days: z.number().int().min(0).max(90), stale_days: z.number().int().min(0).max(90), over_time: z.boolean().default(true) }),
    }).partial())
    const { member_ids, ...set } = b as any
    const mods = set.modules ?? p.modules
    if (!mods.includes(set.default_view ?? p.default_view)) set.default_view = mods[0]
    const inOrg = async (x: number) => (await db.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2 AND NOT guest', [u.org_id, x])).length > 0
    if (set.lead_id && !await inOrg(set.lead_id)) fail(400, 'Ketua mesti ahli syarikat')
    for (const k of ['types', 'modules', 'alerts']) if (set[k]) set[k] = JSON.stringify(set[k])
    await db.tx(async t => {
      const ks = Object.keys(set)
      if (ks.length) await t.q(`UPDATE projects SET ${ks.map((k, n) => `${k}=$${n + 2}`).join(',')} WHERE id=$1`, [p.id, ...ks.map(k => set[k])])
      if (member_ids) {
        await t.q('DELETE FROM project_members x WHERE project_id=$1 AND NOT EXISTS(SELECT 1 FROM memberships m WHERE m.org_id=$2 AND m.user_id=x.user_id AND m.guest)', [p.id, p.org_id])
        for (const m of new Set(member_ids)) await t.q('INSERT INTO project_members SELECT $1,user_id FROM memberships WHERE org_id=$2 AND user_id=$3 AND NOT guest ON CONFLICT DO NOTHING', [p.id, u.org_id, m])
      }
    }); return c.json({ ok: true })
  })
  const statusBody = z.object({ name, category: z.enum(['todo', 'doing', 'done']), needs_approval: z.boolean(), block_self: z.boolean(), approver_id: id.nullable(), next_ids: z.array(id).nullable(), position: z.number().int().min(0) }).partial()
  app.post('/api/projects/:id/statuses', async c => {
    const p = await project(db, c.get('user'), num(c), 'manage'), b = await body(c, z.object({ name, category: z.enum(['todo', 'doing', 'done']) }))
    return c.json((await db.q('INSERT INTO statuses(project_id,name,category,position) SELECT $1,$2,$3,coalesce(max(position),-1)+1 FROM statuses WHERE project_id=$1 RETURNING *', [p.id, b.name, b.category]))[0])
  })
  app.patch('/api/projects/:id/statuses/:sid', async c => {
    const p = await project(db, c.get('user'), num(c), 'manage'), sid = num(c, 'sid'), b: any = await body(c, statusBody)
    const st = await db.q('SELECT * FROM statuses WHERE project_id=$1 ORDER BY position', [p.id]), s = st.find(x => x.id === sid) ?? fail(404, 'Status tidak dijumpai')
    if (b.next_ids) b.next_ids = JSON.stringify(b.next_ids.filter((x: number) => st.some(y => y.id === x)))
    if (b.approver_id && !(await people(db, p)).some(x => x.id === b.approver_id && !x.guest)) fail(400, 'Pelulus tiada akses ke project')
    await db.tx(async t => {
      if (b.position !== undefined) {
        const o = st.filter(x => x.id !== sid); o.splice(b.position, 0, s); delete b.position
        for (const [n, x] of o.entries()) await t.q('UPDATE statuses SET position=$1 WHERE id=$2', [n, x.id])
      }
      const ks = Object.keys(b); if (ks.length) await t.q(`UPDATE statuses SET ${ks.map((k, n) => `${k}=$${n + 2}`).join(',')} WHERE id=$1`, [sid, ...ks.map(k => b[k])])
      if (b.category && b.category !== s.category) await t.q(`UPDATE items SET done_at=CASE WHEN $1='done' THEN coalesce(done_at,now()) END WHERE status_id=$2`, [b.category, sid])
    }); return c.json({ ok: true })
  })
  app.delete('/api/projects/:id/statuses/:sid', async c => {
    const p = await project(db, c.get('user'), num(c), 'manage'), sid = num(c, 'sid')
    await db.tx(async t => {
      const st = await t.q('SELECT * FROM statuses WHERE project_id=$1', [p.id])
      if (!st.some(s => s.id === sid)) fail(404, 'Status tidak dijumpai')
      if (st.length < 2) fail(400, 'Project mesti ada sekurang-kurangnya satu status')
      if ((await t.q('SELECT 1 FROM items WHERE status_id=$1 LIMIT 1', [sid])).length) fail(400, 'Pindahkan kerja dari status ini dahulu')
      for (const s of st) if (s.next_ids?.includes(sid)) await t.q('UPDATE statuses SET next_ids=$1 WHERE id=$2', [JSON.stringify(s.next_ids.filter((x: number) => x !== sid)), s.id])
      await t.q('DELETE FROM statuses WHERE id=$1', [sid])
    }); return c.json({ ok: true })
  })
  app.post('/api/projects/:id/fields', async c => {
    const p = await project(db, c.get('user'), num(c), 'manage')
    const b = await body(c, z.object({ name, kind: z.enum(['text', 'number', 'money', 'date', 'select', 'checkbox']), options: z.array(z.string().trim().min(1).max(60)).max(50), required: z.boolean() }))
    if (b.kind === 'select' && !b.options.length) fail(400, 'Tambah sekurang-kurangnya satu pilihan')
    await db.q('INSERT INTO fields(project_id,name,kind,options,required,position) SELECT $1,$2,$3,$4,$5,coalesce(max(position),-1)+1 FROM fields WHERE project_id=$1', [p.id, b.name, b.kind, JSON.stringify(b.options), b.required]); return c.json({ ok: true })
  })
  app.patch('/api/projects/:id/fields/:fid', async c => {
    const p = await project(db, c.get('user'), num(c), 'manage'), b = await body(c, z.object({ required: z.boolean(), shared: z.boolean() }).partial())
    await db.q('UPDATE fields SET required=coalesce($1,required),shared=coalesce($4,shared) WHERE id=$2 AND project_id=$3', [b.required ?? null, num(c, 'fid'), p.id, b.shared ?? null]); return c.json({ ok: true })
  })
  app.delete('/api/projects/:id/fields/:fid', async c => { const p = await project(db, c.get('user'), num(c), 'manage'); await db.q('DELETE FROM fields WHERE id=$1 AND project_id=$2', [num(c, 'fid'), p.id]); return c.json({ ok: true }) })
  ruleRoutes(app, { db, fail, body, num })
  guideRoutes(app, { db, fail, body, admin, name, create: createProject, item: createItem })
  sprintRoutes(app, { db, fail, body, num, project, calendar })
  keyRoutes(app, { db, fail, body, num, admin, recent }); billingRoutes(app, billing, { fail, body, num, admin, limit, recent }); hookRoutes(app, { db, hooks, fail, body, num, admin }); pushRoutes(app, { db, push, fail, body, num, limit, sid: c => sha(getCookie(c, 'sid') ?? '') })
  waRoutes(app, waKit); tgRoutes(app, { db, tg, fail, body, limit }); mailRoutes(app, { db, mail, fail, body, limit })
  repoRoutes(app, { db, url, fail, body, num, project, log, move: changeStatus, load: async (t, iid) => (await t.q(`${ITEM} WHERE i.id=$1`, [iid]))[0] })
  releaseRoutes(app, { db, fail, body, num, project, people })

  // Kerja
  app.get('/api/projects/:id/items', async c => { const p = await project(db, c.get('user'), num(c)), r = await db.q(`${ITEM} WHERE i.project_id=$1 ORDER BY i.rank,i.id`, [p.id]); return c.json(c.get('user').guest ? await guestItems(db, r) : r) })
  app.post('/api/projects/:id/items', async c => {
    const u = c.get('user'), p = await project(db, u, num(c), 'write'), b = await body(c, itemPatch.required({ title: true }))
    if (p.archived) fail(400, 'Project ini sudah diarkibkan')
    return c.json(await item(db, u, await db.tx(t => createItem(t, u, p, b))))
  })
  app.post('/api/projects/:id/items/bulk', async c => {
    const u = c.get('user'), p = await project(db, u, num(c), 'write')
    const b = await body(c, z.object({ items: z.array(itemPatch.pick({ title: true, description: true, priority: true, assignee_id: true, start_date: true, due_date: true }).required({ title: true }).extend({ after: z.array(z.number().int().min(0)).max(50).default([]) })).min(1).max(200), link: z.boolean().default(false), run: id.optional() }))
    if (p.archived) fail(400, 'Project ini sudah diarkibkan')
    const ids: number[] = []
    await db.tx(async t => {
      // Draf AI hanya boleh ditambah sekali, walaupun butangnya ditekan dua kali atau dari dua tab.
      if (b.run && !(await t.q('UPDATE ai_runs SET result=NULL,made=$4 WHERE id=$1 AND user_id=$2 AND project_id=$3 AND result IS NOT NULL RETURNING id', [b.run, u.id, p.id, b.items.length])).length) fail(409, 'Draf ini sudah ditambah atau sudah diganti')
      const q = new Map(); for (const { after, ...x } of b.items) ids.push(await createItem(t, u, p, x, q))
      // `after` hanya merujuk kerja yang lebih awal dalam senarai, jadi pautan tidak boleh berpusing.
      for (const [k, x] of b.items.entries()) for (const a of new Set(x.after)) if (a < k) await t.q('INSERT INTO links VALUES($1,$2)', [ids[a], ids[k]])
      if (b.link) for (let k = 1; k < ids.length; k++) { await t.q('INSERT INTO links VALUES($1,$2)', [ids[k - 1], ids[k]]) }; await notifyBatch(t, u, q) })
    return c.json({ ids })
  })
  repeatRoutes(app, { db, fail, body, num, project, item, itemPatch })
  // Import: semua baris masuk atau tiada langsung. Automation tidak dijalankan, dan setiap orang dapat satu alert ringkas sahaja.
  pullRoutes(app, { db, fail, body, num, project, people, limit, call: pull })
  app.post('/api/projects/:id/import', async c => {
    const u = c.get('user'), p = await project(db, u, num(c), 'write'), boss = u.role === 'admin' || p.lead_id === u.id; limit('import:' + u.id, 30)
    if (p.archived) fail(400, 'Project ini sudah diarkibkan')
    const day = z.iso.date(), b = await body(c, z.object({
      fields: z.array(z.object({ name, kind: z.enum(['text', 'number', 'date']) })).max(20).default([]), options: z.array(z.object({ field_id: id, values: z.array(z.string().trim().min(1).max(60)).max(50) })).max(50).default([]),
      from: z.enum(['jira', 'trello', 'asana']).optional(), statuses: z.array(z.object({ name, category: z.enum(['todo', 'doing', 'done']) })).max(20).default([]),
      rows: z.array(itemPatch.pick({ title: true, description: true, type: true, priority: true, assignee_id: true, start_date: true, due_date: true, points: true, estimate: true, labels: true, blocked: true, sprint_id: true, release_id: true, vals: true }).required({ title: true }).extend({ created: day.optional(), done: day.optional(), parent: z.number().int().min(0).optional(), status_id: z.number().int().optional(), said: z.array(z.object({ who: z.string().trim().min(1).max(80), at: z.iso.datetime(), text: z.string().trim().min(1).max(10000) })).max(100).optional() })).min(1, 'Tiada kerja untuk diimport').max(MAX_IMPORT),
    }))
    if (!boss && (b.fields.length || b.options.length || b.statuses.length)) fail(403, 'Hanya admin atau ketua project boleh ubah setting')
    return c.json(await db.tx(async t => {
      await quiet(t); const n = b.rows.length, [{ first }] = await t.q('UPDATE projects SET next_num=next_num+$2::int WHERE id=$1 RETURNING next_num-$2::int first', [p.id, n])
      for (const o of b.options) {
        const [f] = await t.q(`SELECT options FROM fields WHERE id=$1 AND project_id=$2 AND kind='select'`, [o.field_id, p.id]); if (!f) fail(400, 'Field tidak sah')
        const all = [...new Set([...f.options, ...o.values])]; if (all.length > 50) fail(400, 'Satu field boleh ada 50 pilihan sahaja'); await t.q('UPDATE fields SET options=$1 WHERE id=$2', [JSON.stringify(all), o.field_id])
      }
      const made: number[] = []; for (const f of b.fields) made.push((await t.q('INSERT INTO fields(project_id,name,kind,options,required,position) SELECT $1::int,$2,$3,$4,false,coalesce(max(position),-1)+1 FROM fields WHERE project_id=$1::int RETURNING id', [p.id, f.name, f.kind, '[]']))[0].id)
      // Status baru duduk selepas status sedia ada yang sama peringkat. Rujukannya dalam baris ialah -1, -2 dan seterusnya.
      const fresh: number[] = []
      if (b.statuses.length) {
        const now = await t.q('SELECT id,name,category FROM statuses WHERE project_id=$1 ORDER BY position,id', [p.id]), at = { todo: 0, doing: 1, done: 2 } as any; if (now.length + b.statuses.length > 30) fail(400, 'Satu project boleh ada 30 status sahaja')
        for (const x of b.statuses) { if (now.some(s => s.name.toLowerCase() === x.name.toLowerCase())) fail(400, `Status ${x.name} sudah ada`); const [s] = await t.q('INSERT INTO statuses(project_id,name,category,position) VALUES($1,$2,$3,0) RETURNING id,name,category', [p.id, x.name, x.category]); fresh.push(s.id); const k = now.findLastIndex(y => at[y.category] <= at[s.category]); now.splice(k + 1, 0, s) }
        await t.q('UPDATE statuses s SET position=x.n-1 FROM unnest($1::int[]) WITH ORDINALITY x(id,n) WHERE s.id=x.id', [now.map(s => s.id)])
      }
      const st = await t.q('SELECT * FROM statuses WHERE project_id=$1 ORDER BY position', [p.id]), who = new Set((await people(t, p)).filter(x => x.role !== 'viewer').map(x => x.id)), sp = new Set((await t.q(`SELECT id FROM sprints WHERE project_id=$1 AND state<>'closed'`, [p.id])).map(x => x.id)), vers = new Set((await t.q('SELECT id FROM releases WHERE project_id=$1 AND released_on IS NULL FOR SHARE', [p.id])).map(x => x.id)), fields = await t.q('SELECT * FROM fields WHERE project_id=$1', [p.id])
      // Tanpa hak ketua, import tidak boleh jadi jalan pintas melepasi kelulusan atau aliran kerja.
      const strict = !boss && st.some(s => s.needs_approval || s.next_ids), jobs = new Map<number, any[]>(), bad = (k: number, m: string): never => fail(400, `Baris ${k + 1}: ${m}`)
      const rows = b.rows.map((r, k) => {
        const s = r.status_id === undefined ? st[0] : st.find(x => x.id === (r.status_id! < 0 ? fresh[-r.status_id! - 1] : r.status_id)) ?? bad(k, 'Status tidak sah')
        if (strict && s.id !== st[0].id) bad(k, 'Status perlu bermula dari awal kerana project ini ada aliran kelulusan')
        if (r.type !== undefined && !p.types.includes(r.type)) bad(k, 'Jenis tidak sah'); if (r.assignee_id && !who.has(r.assignee_id)) bad(k, 'Orang ini tiada akses ke project'); if (r.sprint_id && !sp.has(r.sprint_id)) bad(k, 'Sprint tidak sah'); if (r.release_id && !vers.has(r.release_id)) bad(k, 'Versi tidak sah')
        if (r.start_date && r.due_date && r.start_date > r.due_date) bad(k, 'Tarikh mula mesti sebelum tarikh siap')
        if (r.parent !== undefined && (r.parent >= n || r.parent === k || b.rows[r.parent].parent !== undefined)) bad(k, 'Induk tidak sah. Subtask hanya boleh satu aras.')
        const vals: Record<string, any> = {}; for (const [q, v] of Object.entries(r.vals ?? {})) vals[/^n\d+$/.test(q) ? made[+q.slice(1)] ?? bad(k, 'Field tidak sah') : q] = v
        const m = fieldError(fields, vals, !boss); if (m) bad(k, m)
        return { k, num: first + k, title: r.title, description: r.description ?? '', type: r.type ?? p.types[0], status_id: s.id, priority: r.priority ?? 1, assignee_id: r.assignee_id ?? null, start_date: r.start_date ?? null, due_date: r.due_date ?? null, points: r.points ?? null, estimate: r.estimate ?? null, labels: [...new Set(r.labels ?? [])], blocked: r.blocked || null, sprint_id: r.sprint_id ?? null, release_id: r.release_id ?? null, vals: cleanValues(fields, vals), created: r.created ?? null, done: r.done ?? null, is_done: s.category === 'done', parent: r.parent ?? null }
      })
      const [{ id: batch }] = await t.q('INSERT INTO imports(project_id,user_id,fields,statuses) VALUES($1,$2,$3,$4) RETURNING id', [p.id, u.id, JSON.stringify(made), JSON.stringify(fresh)]), noon = (k: string) => `least(now(),(x.${k}+time '12:00') AT TIME ZONE '${TZ}')`
      const got = await t.q(`INSERT INTO items(project_id,num,title,description,type,status_id,priority,assignee_id,reporter_id,sprint_id,release_id,start_date,due_date,points,estimate,labels,vals,blocked,rank,created_at,updated_at,done_at,import_id)
        SELECT $1::int,x.num,x.title,x.description,x.type,x.status_id,x.priority,x.assignee_id,$2::int,x.sprint_id,x.release_id,x.start_date,x.due_date,x.points,x.estimate,x.labels,x.vals,x.blocked,x.num,coalesce(${noon('created')},now()),now(),CASE WHEN x.is_done THEN coalesce(${noon('done')},now()) END,$3::int
        FROM jsonb_to_recordset($4::jsonb) x(num int,title text,description text,type text,status_id int,priority int,assignee_id int,sprint_id int,release_id int,start_date date,due_date date,points float8,estimate int,labels jsonb,vals jsonb,blocked text,created date,done date,is_done boolean) RETURNING id,num`, [p.id, u.id, batch, JSON.stringify(rows)])
      const at = new Map<number, number>(got.map(x => [x.num - first, x.id])), kids = rows.filter(r => r.parent !== null).map(r => ({ id: at.get(r.k), up: at.get(r.parent!) }))
      if (kids.length) await t.q('UPDATE items i SET parent_id=x.up FROM jsonb_to_recordset($1::jsonb) x(id int,up int) WHERE i.id=x.id', [JSON.stringify(kids)])
      await t.q('INSERT INTO followers SELECT id,$2::int FROM items WHERE import_id=$1 UNION SELECT id,assignee_id FROM items WHERE import_id=$1 AND assignee_id IS NOT NULL', [batch, u.id])
      await t.q(`INSERT INTO activity(item_id,user_id,text) SELECT id,$2::int,$3 FROM items WHERE import_id=$1`, [batch, u.id, `import kerja ini daripada ${b.from ? { jira: 'Jira', trello: 'Trello', asana: 'Asana' }[b.from] : 'fail'}`])
      const talk = b.rows.flatMap((r, k) => (r.said ?? []).map(s => ({ i: at.get(k), ...s }))); if (talk.length) await t.q('INSERT INTO comments(item_id,author,body,created_at) SELECT i,who,text,least(at,now()) FROM jsonb_to_recordset($1::jsonb) x(i int,who text,text text,at timestamptz) ORDER BY at', [JSON.stringify(talk)])
      for (const r of rows) if (r.assignee_id && !r.is_done) jobs.set(r.assignee_id, [...jobs.get(r.assignee_id) ?? [], { id: at.get(r.k), text: `Ditugaskan kepada anda: ${p.key}-${r.num} ${r.title}` }])
      await notifyBatch(t, u, jobs)
      return { id: batch, n }
    }))
  })
  const LAST = `SELECT m.id,m.created_at,m.user_id,w.name by_name,count(i.id)::int n,count(i.id) FILTER(WHERE i.updated_at>m.created_at OR EXISTS(SELECT 1 FROM comments k WHERE k.item_id=i.id AND k.author IS NULL) OR EXISTS(SELECT 1 FROM files k WHERE k.item_id=i.id) OR EXISTS(SELECT 1 FROM items k WHERE k.parent_id=i.id AND k.import_id IS DISTINCT FROM m.id))::int touched
    FROM imports m JOIN items i ON i.import_id=m.id LEFT JOIN users w ON w.id=m.user_id WHERE m.project_id=$1 AND m.created_at>now()-interval '24 hours' AND ($2::boolean OR m.user_id=$3::int)`
  app.get('/api/projects/:id/import', async c => { const u = c.get('user'), p = await project(db, u, num(c), 'write'); return c.json((await db.q(LAST + ' GROUP BY m.id,w.name ORDER BY m.id DESC LIMIT 1', [p.id, u.role === 'admin' || p.lead_id === u.id, u.id]))[0] ?? null) })
  app.delete('/api/projects/:id/import/:iid', async c => {
    const u = c.get('user'), p = await project(db, u, num(c), 'write'), [m] = await db.q(LAST + ' AND m.id=$4 GROUP BY m.id,w.name', [p.id, u.role === 'admin' || p.lead_id === u.id, u.id, num(c, 'iid')])
    if (!m) fail(404, 'Import ini sudah dibatalkan atau melebihi 24 jam'); 
    await db.tx(async t => {
      await quiet(t); await t.q('DELETE FROM items WHERE import_id=$1', [m.id])
      // Field yang dicipta import ini turut dibuang, kecuali kerja lain sudah menggunakannya.
      await t.q(`DELETE FROM fields f USING imports m WHERE m.id=$1 AND f.project_id=m.project_id AND m.fields @> to_jsonb(f.id) AND NOT EXISTS(SELECT 1 FROM items i WHERE i.project_id=f.project_id AND coalesce(i.vals->>f.id::text,'')<>'')`, [m.id])
      const gone = (await t.q(`DELETE FROM statuses s USING imports m WHERE m.id=$1 AND s.project_id=m.project_id AND m.statuses @> to_jsonb(s.id) AND NOT EXISTS(SELECT 1 FROM items i WHERE i.status_id=s.id) RETURNING s.id`, [m.id])).map(s => s.id)
      if (gone.length) for (const s of await t.q('SELECT id,next_ids FROM statuses WHERE project_id=$1 AND next_ids IS NOT NULL', [p.id])) if (s.next_ids.some((x: number) => gone.includes(x))) await t.q('UPDATE statuses SET next_ids=$1 WHERE id=$2', [JSON.stringify(s.next_ids.filter((x: number) => !gone.includes(x))), s.id])
    }); return c.json({ n: m.n })
  })
  app.get('/api/schedule', async c => { const r = await db.q(`${ITEM} WHERE i.done_at IS NULL AND NOT p.archived AND ${visible(c.get('user'))} ORDER BY i.rank,i.id LIMIT 2000`); return c.json(c.get('user').guest ? await guestItems(db, r) : r) })
  // Semua tarikh berubah sekali gus, atau tiada langsung.
  app.post('/api/schedule', async c => {
    const u = c.get('user'), b = await body(c, z.object({ changes: z.array(itemPatch.pick({ start_date: true, due_date: true, assignee_id: true }).extend({ id })).min(1).max(500), push: z.boolean().default(true) }))
    const moved: any[] = []
    await db.tx(async t => {
      const ps = new Map<number, any>(), q = new Map()
      for (const { id: iid, ...x } of [...b.changes].sort((m, n) => m.id - n.id)) {
        await t.q('SELECT 1 FROM items WHERE id=$1 FOR UPDATE', [iid])
        const i = await item(t, u, iid, true)
        if (!ps.has(i.project_id)) ps.set(i.project_id, await project(t, u, i.project_id, 'write'))
        await updateItem(t, u, ps.get(i.project_id), i, x, q)
      }
      await notifyBatch(t, u, q)
      if (b.push && b.changes.some(x => x.start_date !== undefined || x.due_date !== undefined)) for (const pid of [...ps.keys()].sort((m, n) => m - n)) moved.push(...await pushLinked(t, u, pid, b.changes.map(x => x.id)))
    }); return c.json({ moved })
  })
  app.get('/api/links', async c => c.json(await db.q(`SELECT l.* FROM links l JOIN items i ON i.id=l.to_id JOIN projects p ON p.id=i.project_id WHERE ${visible(c.get('user'))}`)))
  // ids disambung ikut turutan: pertama, kedua, ketiga...
  app.post('/api/links', async c => {
    const u = c.get('user'), b = await body(c, z.object({ ids: z.array(id).min(2, 'Pilih sekurang-kurangnya dua kerja').max(200) }))
    const added: number[][] = []; let moved: any[] = []
    await db.tx(async t => {
      const first = await item(t, u, b.ids[0], true); await t.q('SELECT 1 FROM projects WHERE id=$1 FOR UPDATE', [first.project_id])
      let prev = first; for (const x of b.ids.slice(1)) { const n = await item(t, u, x, true); if (await addLink(t, u, prev, n)) added.push([prev.id, n.id]); prev = n }
      moved = await pushLinked(t, u, first.project_id, b.ids)
    }); return c.json({ added, moved })
  })
  app.post('/api/links/remove', async c => {
    const u = c.get('user'), b = await body(c, z.object({ pairs: z.array(z.tuple([id, id])).min(1).max(200) }))
    await db.tx(async t => { for (const [x, y] of b.pairs) { const i = await item(t, u, y, true); await item(t, u, x, true); if ((await t.q('DELETE FROM links WHERE from_id=$1 AND to_id=$2 RETURNING 1', [x, y])).length) await log(t, i.id, u.id, 'buang pautan kerja') } }); return c.json({ ok: true })
  })
  app.get('/api/items/:id', async c => {
    const u = c.get('user'), i = await item(db, u, num(c))
    if (u.guest) return c.json({ ...(await guestItems(db, [i]))[0], approval: null, activity: [], times: [], dev: [], docs: [], before: await guestItems(db, await db.q(`${ITEM} JOIN links l ON l.from_id=i.id WHERE l.to_id=$1 ORDER BY i.num`, [i.id])), after: await guestItems(db, await db.q(`${ITEM} JOIN links l ON l.to_id=i.id WHERE l.from_id=$1 ORDER BY i.num`, [i.id])), children: await guestItems(db, await db.q(`${ITEM} WHERE i.parent_id=$1 ORDER BY i.rank`, [i.id])),
      comments: await db.q('SELECT c.id,c.user_id,c.body,c.created_at,c.shared,coalesce(c.author,u.name) "name" FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE item_id=$1 AND c.shared ORDER BY c.id', [i.id]),
      files: await db.q('SELECT f.id,f.name,f.mime,f.size,f.scan,f.user_id,f.created_at,f.shared,u.name by_name FROM files f LEFT JOIN users u ON u.id=f.user_id WHERE f.item_id=$1 AND f.shared ORDER BY f.id', [i.id]), following: (await db.q('SELECT 1 FROM followers WHERE item_id=$1 AND user_id=$2', [i.id, u.id])).length > 0 })
    const [ap] = await db.q(`SELECT a.*,s.name status_name,s.approver_id,s.block_self,x.name requested_name FROM approvals a JOIN statuses s ON s.id=a.status_id LEFT JOIN users x ON x.id=a.requested_by WHERE a.item_id=$1 AND a.state='pending'`, [i.id])
    if (ap) ap.can_decide = (await deciders(db, await project(db, u, i.project_id), ap, i.reporter_id)).all.includes(u.id)
    return c.json({ ...i, approval: ap ?? null, before: await db.q(`${ITEM} JOIN links l ON l.from_id=i.id WHERE l.to_id=$1 ORDER BY i.num`, [i.id]), after: await db.q(`${ITEM} JOIN links l ON l.to_id=i.id WHERE l.from_id=$1 ORDER BY i.num`, [i.id]), children: await db.q(`${ITEM} WHERE i.parent_id=$1 ORDER BY i.rank`, [i.id]),
      comments: await db.q('SELECT c.*,coalesce(c.author,u.name) "name" FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE item_id=$1 ORDER BY c.id', [i.id]),
      activity: await db.q('SELECT a.*,u.name FROM activity a LEFT JOIN users u ON u.id=a.user_id WHERE item_id=$1 ORDER BY a.id DESC LIMIT 100', [i.id]),
      times: await db.q('SELECT w.id,w.user_id,w.day,w.mins,w.note,u.name FROM worklogs w LEFT JOIN users u ON u.id=w.user_id WHERE w.item_id=$1 ORDER BY w.day DESC,w.id DESC', [i.id]),
      files: await db.q('SELECT f.id,f.name,f.mime,f.size,f.scan,f.user_id,f.created_at,f.shared,u.name by_name FROM files f LEFT JOIN users u ON u.id=f.user_id WHERE f.item_id=$1 ORDER BY f.id', [i.id]),
      dev: await db.q(`SELECT x.id,x.kind,x.ref,x.title,x.url,x.state,x.author,x.at,r.kind host,r.name repo FROM code_refs x JOIN repos r ON r.id=x.repo_id WHERE x.item_id=$1 ORDER BY x.at DESC,x.id DESC LIMIT 100`, [i.id]),
      docs: await db.q(`SELECT d.id,d.title FROM docs d JOIN projects p ON p.id=d.project_id WHERE d.project_id=$1 AND p.modules ? 'docs' AND d.items @> ARRAY[$2::int] AND d.gone_at IS NULL ORDER BY d.updated_at DESC LIMIT 10`, [i.project_id, i.id]),
      following: (await db.q('SELECT 1 FROM followers WHERE item_id=$1 AND user_id=$2', [i.id, u.id])).length > 0 })
  })
  app.patch('/api/items/:id', async c => {
    const u = c.get('user'), iid = num(c), b = await body(c, itemPatch)
    let moved: any[] = []
    const pending = await db.tx(async t => {
      await t.q('SELECT 1 FROM items WHERE id=$1 FOR UPDATE', [iid]); const i = await item(t, u, iid, true)
      const r = await updateItem(t, u, await project(t, u, i.project_id, 'write'), i, b)
      if (b.due_date || b.start_date) moved = await pushLinked(t, u, i.project_id, [iid])
      return r
    })
    return c.json({ ...await item(db, u, iid), approval_requested: pending, moved })
  })
  app.delete('/api/items/:id', async c => { const u = c.get('user'), i = await item(db, u, num(c), true); if (i.reporter_id !== u.id) await project(db, u, i.project_id, 'manage'); await dropItem(db, u, i.id); return c.json({ ok: true }) })
  app.post('/api/items/:id/follow', async c => { const u = c.get('user'), i = await item(db, u, num(c)), b = await body(c, z.object({ on: z.boolean() })); if (b.on) await follow(db, i.id, u.id); else await db.q('DELETE FROM followers WHERE item_id=$1 AND user_id=$2', [i.id, u.id]); return c.json({ ok: true }) })
  // Fail ikut akses kerja. Pemohon borang juga boleh tambah fail pada permohonannya yang belum selesai, dan lihat fail miliknya sahaja.
  const OWN = `SELECT i.id,i.done_at,i.project_id FROM items i JOIN projects p ON p.id=i.project_id WHERE i.id=$1 AND p.org_id=$2 AND p.intake AND i.reporter_id=$3`
  app.post('/api/items/:id/files', async c => { const u = c.get('user'), iid = num(c), [own] = await db.q(OWN, [iid, u.org_id, u.id]); if (!own || own.done_at) await item(db, u, iid, !u.guest); return c.json(await take(c, { item: iid })) })
  // Satu laluan muat naik untuk kerja dan dokumen: had saiz, ruang syarikat dan semakan virus sama.
  const take = async (c: Context<Env>, { item: iid = null, doc = null }: { item?: number | null; doc?: number | null }) => {
    const u = c.get('user'), nm = cleanName(c.req.query('name') ?? ''); if (!nm) fail(400, 'Nama fail tidak sah'); if (doc && !mimeOf(nm).startsWith('image/')) fail(400, 'Hanya gambar boleh dimasukkan. Fail lain lampirkan pada kerja.')
    const big = () => fail(413, `Fail terlalu besar. Had ialah ${MAX_MB} MB.`)
    const room = async (q: DB, add: number) => {
      const [x] = await q.q(`SELECT coalesce(sum(f.size),0)::float8 used,count(*) FILTER(WHERE f.item_id=$2 OR f.doc_id=$3)::int n FROM files f LEFT JOIN items i ON i.id=f.item_id LEFT JOIN docs d ON d.id=f.doc_id JOIN projects p ON p.id=coalesce(i.project_id,d.project_id) WHERE p.org_id=$1`, [u.org_id, iid, doc])
      if (x.used + add > (await standing(q, u.org_id)).gb * 1073741824) fail(413, 'Ruang simpanan syarikat sudah penuh'); if (x.n >= (doc ? 200 : 50)) fail(400, doc ? 'Satu halaman boleh ada 200 gambar sahaja' : 'Satu kerja boleh ada 50 fail sahaja')
    }
    const said = Number(c.req.header('content-length') ?? 0); if (said > MAX_MB * 1048576) big(); await room(db, said)
    if (!c.req.raw.body) fail(400, 'Fail kosong')
    const f = await files.save(c.req.raw.body!).catch(e => { if (e instanceof TooBig) return big(); throw e })
    try {
      if (!f.size) fail(400, 'Fail kosong')
      let state: string | null = null
      if (scan.on) try {
        const virus = await scan.check(f.key); state = 'ok'
        if (virus) { console.error(`Virus rejected: ${virus}`); await db.q(`INSERT INTO notifications(org_id,user_id,item_id,kind,text,dedupe) SELECT org_id,user_id,$2,'security',$3,'virus-up:'||$4::text||':'||user_id FROM memberships WHERE org_id=$1 AND role='admin' AND user_id<>$5 ON CONFLICT(dedupe) DO NOTHING`, [u.org_id, iid, `${u.name} cuba muat naik fail bervirus: ${nm}`, `${u.id}:${today()}:${nm}`, u.id]); fail(400, VIRUS(nm)) }
      } catch (e) { if (state) throw e; if (!(e instanceof Down)) console.error('File scan failed:', e); state = 'wait' }
      return await db.tx(async t => {
        await t.q('SELECT 1 FROM orgs WHERE id=$1 FOR UPDATE', [u.org_id]); await room(t, f.size)
        const [r] = await t.q('INSERT INTO files(item_id,user_id,name,mime,size,key,scan,scanned_at,doc_id,shared) VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $7::text=\'ok\' THEN now() END,$8,$9) RETURNING id,name,mime,size,scan', [iid, u.id, nm, mimeOf(nm), f.size, f.key, state, doc, !!u.guest])
        if (iid) { await t.q('UPDATE items SET updated_at=now() WHERE id=$1', [iid]); await log(t, iid, u.id, `lampirkan ${nm}`) }; return r
      })
    } catch (e) { await files.remove(f.key); throw e }
  }
  docRoutes(app, { db, fail, body, num, visible, project, take })
  const fileRow = async (u: User, fid: number) => (await db.q(`SELECT f.*,p.lead_id,${visible(u)} seen FROM files f LEFT JOIN items i ON i.id=f.item_id LEFT JOIN docs d ON d.id=f.doc_id JOIN projects p ON p.id=coalesce(i.project_id,d.project_id) WHERE f.id=$1 ${u.guest ? 'AND f.shared AND f.item_id IS NOT NULL' : ''} AND (${visible(u)} OR (p.org_id=$2 AND p.intake AND i.reporter_id=$3 AND f.user_id=$3))`, [fid, u.org_id, u.id]))[0] ?? fail(404, 'Fail tidak dijumpai')
  app.get('/api/files/:id', async c => {
    const f = await fileRow(c.get('user'), num(c)), inline = f.mime !== 'application/octet-stream' && !c.req.query('download')
    if (f.scan === 'bad') fail(403, 'Fail ini mengandungi virus dan tidak boleh dibuka'); if (f.scan === 'wait' && scan.on) fail(409, 'Fail ini sedang disemak untuk virus. Cuba semula sebentar lagi.')
    const s = await files.open(f.key).catch(() => { console.error(`File ${f.id} is missing on disk`); return fail(404, 'Fail tidak dijumpai') })
    return c.body(s, 200, { 'content-type': f.mime, 'content-length': String(f.size), 'cache-control': 'private, max-age=3600', 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${f.name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, x => '%' + x.charCodeAt(0).toString(16))}` })
  })
  app.get('/api/platform/scan', async c => await isOwner(db, c.get('user')) ? c.json(await scan.status()) : fail(403, 'Halaman ini untuk pemilik platform sahaja'))
  app.delete('/api/files/:id', async c => {
    const u = c.get('user'), f = await fileRow(u, num(c)); if (!f.seen || (u.role === 'viewer' && !(u.guest && f.user_id === u.id))) fail(403, 'Akaun anda hanya boleh melihat')
    if (f.user_id !== u.id && u.role !== 'admin' && f.lead_id !== u.id) fail(403, 'Hanya orang yang lampirkan, ketua atau admin boleh padam fail')
    await db.tx(async t => { if ((await t.q('DELETE FROM files WHERE id=$1 RETURNING 1', [f.id])).length && f.item_id) await log(t, f.item_id, u.id, `padam fail ${f.name}`) }); return c.json({ ok: true })
  })
  app.patch('/api/files/:id', async c => {
    const u = c.get('user'), f = await fileRow(u, num(c)), b = await body(c, z.object({ shared: z.boolean() })); if (!f.seen || !f.item_id || u.role === 'viewer') fail(403, 'Akaun anda hanya boleh melihat')
    await db.q('UPDATE files SET shared=$1 WHERE id=$2', [b.shared, f.id]); await log(db, f.item_id, u.id, `${b.shared ? 'kongsi dengan tetamu' : 'berhenti kongsi dengan tetamu'}: ${f.name}`); return c.json({ ok: true })
  })
  app.post('/api/items/:id/comments', async c => {
    const u = c.get('user'), i = await item(db, u, num(c), !u.guest), b = await body(c, z.object({ shared: z.boolean().default(false), body: z.string().trim().min(1, 'Tulis komen dahulu').max(10000), mentions: z.array(id).max(50).default([]) }))
    await db.tx(t => addComment(t, u, i, b.body, b.mentions, b.shared)); return c.json({ ok: true })
  })
  app.post('/api/approvals/:id/decide', async c => {
    const u = c.get('user'), b = await body(c, z.object({ approve: z.boolean(), note: z.string().trim().max(1000).default('') }))
    if (!b.approve && !b.note) fail(400, 'Nyatakan sebab ditolak')
    await db.tx(async t => {
      const [a] = await t.q(`SELECT * FROM approvals WHERE id=$1 AND state='pending' FOR UPDATE`, [num(c)]); if (!a) fail(404, 'Permintaan ini sudah diputuskan')
      const i = await item(t, u, a.item_id), p = await project(t, u, i.project_id), [s] = await t.q('SELECT * FROM statuses WHERE id=$1', [a.status_id])
      if (!(await deciders(t, p, s, i.reporter_id)).all.includes(u.id)) fail(403, 'Anda bukan pelulus untuk kerja ini')
      await t.q('UPDATE approvals SET state=$1,decided_by=$2,note=$3,decided_at=now() WHERE id=$4', [b.approve ? 'approved' : 'rejected', u.id, b.note, a.id])
      await log(t, i.id, u.id, (b.approve ? `luluskan ke ${s.name}` : `tolak kelulusan ${s.name}`) + (b.note ? `: ${b.note}` : ''))
      if (b.approve) await applyStatus(t, u, p, i, s)
      await notify(t, u, [a.requested_by, i.assignee_id], i.id, 'decision', `${i.code} ${b.approve ? 'diluluskan' : 'ditolak'}: ${b.note || i.title}`)
      if (!b.approve) await runRules(t, u, p, i.id, 'rejected', { note: 'Kelulusan ditolak' })
    }); return c.json({ ok: true })
  })

  // Borang permohonan: ahli syarikat boleh hantar tanpa akses ke project private.
  app.get('/api/requests', async c => {
    const u = c.get('user')
    const forms = await db.q(`SELECT p.id,p.name,p.about,p.color,p.key,p.item_name,p.types FROM projects p WHERE p.org_id=$1 AND p.intake AND NOT p.archived ORDER BY p.name`, [u.org_id])
    for (const f of forms) f.fields = await db.q('SELECT id,name,kind,options,required FROM fields WHERE project_id=$1 ORDER BY position', [f.id])
    const mine = await db.q(`SELECT i.id,p.key||'-'||i.num code,i.title,p.name project_name,p.color,s.name status_name,s.category,i.created_at,(SELECT coalesce(json_agg(json_build_object('id',f.id,'name',f.name) ORDER BY f.id),'[]') FROM files f WHERE f.item_id=i.id AND f.user_id=$2) files,(SELECT a.note FROM approvals a WHERE a.item_id=i.id AND a.state='rejected' ORDER BY a.id DESC LIMIT 1) rejected_note FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id WHERE p.org_id=$1 AND p.intake AND i.reporter_id=$2 ORDER BY i.id DESC LIMIT 50`, [u.org_id, u.id])
    return c.json({ forms, mine })
  })
  app.post('/api/requests/:id', async c => {
    const u = c.get('user'), [p] = await db.q('SELECT * FROM projects WHERE id=$1 AND org_id=$2 AND intake AND NOT archived', [num(c), u.org_id]); if (!p) fail(404, 'Borang tidak dijumpai')
    const b = await body(c, itemPatch.pick({ title: true, description: true, type: true, vals: true }).required({ title: true }))
    return c.json({ id: await db.tx(async t => { const iid = await createItem(t, u, p, b); await notify(t, u, [p.lead_id], iid, 'request', `Permohonan baru daripada ${u.name}: ${b.title}`); return iid }) })
  })

  // Pantau
  app.get('/api/home', async c => {
    const u = c.get('user'), d = today()
    const mine = await db.q(`${ITEM} WHERE i.assignee_id=$1 AND i.done_at IS NULL AND NOT p.archived AND ${visible(u)} ORDER BY i.due_date NULLS LAST,i.priority DESC,i.id`, [u.id])
    const pend = await db.q(`SELECT a.id approval_id,a.created_at asked_at,s2.name to_name,s2.approver_id,s2.block_self,x.name requested_name,i.id,i.title,i.reporter_id,p.key||'-'||i.num code,p.color,p.org_id,p.lead_id,p.name project_name FROM approvals a JOIN items i ON i.id=a.item_id JOIN projects p ON p.id=i.project_id JOIN statuses s2 ON s2.id=a.status_id LEFT JOIN users x ON x.id=a.requested_by WHERE a.state='pending' AND ${visible(u)} ORDER BY a.id`)
    const approvals = []; for (const a of pend) if ((await deciders(db, a, a, a.reporter_id)).primary.includes(u.id)) approvals.push(a)
    const weave = await db.q(`SELECT p.id project_id,p.name,p.color,i.due_date,count(i.id)::int n FROM projects p JOIN items i ON i.project_id=p.id WHERE i.done_at IS NULL AND i.due_date BETWEEN $1::date AND $1::date+13 AND NOT p.archived AND ${visible(u)} GROUP BY p.id,i.due_date ORDER BY p.name`, [d])
    const [{ n: doneWeek }] = await db.q(`SELECT count(*)::int n FROM items i JOIN projects p ON p.id=i.project_id WHERE i.assignee_id=$1 AND i.done_at>now()-interval '7 days' AND ${visible(u)}`, [u.id])
    return c.json({ mine, approvals, weave, done_week: doneWeek })
  })
  app.get('/api/projects/:id/report', async c => {
    const p = await project(db, c.get('user'), num(c))
    return c.json({
      statuses: await db.q('SELECT s.id,s.name,s.category,count(i.id)::int n FROM statuses s LEFT JOIN items i ON i.status_id=s.id WHERE s.project_id=$1 GROUP BY s.id ORDER BY s.position', [p.id]),
      people: await db.q(`SELECT coalesce(a.name,'Belum ditugaskan') name,count(*)::int n FROM items i LEFT JOIN users a ON a.id=i.assignee_id WHERE i.project_id=$1 AND i.done_at IS NULL GROUP BY a.id,a.name ORDER BY n DESC`, [p.id]),
      weeks: await db.q(`SELECT to_char(w,'YYYY-MM-DD') week,(SELECT count(*)::int FROM items i WHERE i.project_id=$1 AND (i.done_at AT TIME ZONE '${TZ}')::date>=w::date AND (i.done_at AT TIME ZONE '${TZ}')::date<w::date+7) done,(SELECT count(*)::int FROM items i WHERE i.project_id=$1 AND (i.created_at AT TIME ZONE '${TZ}')::date>=w::date AND (i.created_at AT TIME ZONE '${TZ}')::date<w::date+7) created FROM generate_series(date_trunc('week',$2::date::timestamp)-interval '7 weeks',date_trunc('week',$2::date::timestamp),interval '1 week') w`, [p.id, today()]),
      avg_days: (await db.q('SELECT round(avg(extract(epoch from done_at-created_at)/86400)::numeric,1)::float n FROM items WHERE project_id=$1 AND done_at IS NOT NULL', [p.id]))[0].n,
    })
  })
  app.get('/api/search', async c => {
    const u = c.get('user'), f = clean(c.req.query()), v: unknown[] = []
    return c.json(await db.q(`${ITEM} WHERE ${visible(u)} AND ${where(f, u.id, v)} ORDER BY ${order(f)} LIMIT ${c.req.query('semua') === '1' ? 5000 : 100}`, v))
  })
  boardRoutes(app, { db, fail, body, num, visible, ITEM })
  viewRoutes(app, { db, fail, body, num, visible })
  timeRoutes(app, { db, fail, body, num, visible, item, project })
  app.get('/api/notifications', async c => {
    const u = c.get('user'), { sql, open } = noticeAccess(u, '$1')
    return c.json(await db.q(`SELECT n.*,${open} openable FROM notifications n LEFT JOIN items i ON i.id=n.item_id LEFT JOIN projects p ON p.id=i.project_id WHERE n.user_id=$1 AND n.org_id=$2 AND ${sql} ORDER BY n.id DESC LIMIT 60`, [u.id, u.org_id]))
  })
  app.post('/api/notifications/read', async c => { const u = c.get('user'), b = await body(c, z.object({ id: id.optional() })); await db.q('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND org_id=$2 AND read_at IS NULL AND ($3::int IS NULL OR id=$3)', [u.id, u.org_id, b.id ?? null]); return c.json({ ok: true }) })
  app.all('/api/*', c => c.json({ error: 'Tidak dijumpai' }, 404))
  return app
}
