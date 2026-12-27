// Log audit: siapa ubah akses dan tetapan, dan siapa padam apa. Satu senarai di sini, supaya mudah disemak apa yang direkod.
import type { Context, Hono } from 'hono'
import type { DB } from './db.ts'
import type { User } from './app.ts'

export type Kind = 'akses' | 'tetapan' | 'padam'
type Row = [Kind, string, number?]
export const audit = async (t: DB, u: { id: number; org_id: number; name?: string }, kind: Kind, text: string, pid?: number | null) => void await t.q(`INSERT INTO audit(org_id,user_id,who,kind,text,project_id) SELECT $1,x.id,x.name,$3,$4,(SELECT id FROM projects WHERE id=$5) FROM users x WHERE x.id=$2`, [u.org_id, u.id, kind, text.slice(0, 500), pid ?? null])
export const sweepAudit = (db: DB) => db.q(`DELETE FROM audit WHERE created_at<now()-interval '1 year'`)
export const ROLE: Record<string, string> = { admin: 'Admin', member: 'Staff', viewer: 'Lihat sahaja' }

type X = { db: DB; u: User; m: string[]; b: any; one: (table: string, id: string | number, col?: string) => Promise<string>; proj: () => Promise<any> }
const P = '^/api/projects/(\\d+)', CONN: Record<string, string> = { wa: 'WhatsApp', telegram: 'Telegram', mail: 'Email' }
const set = (what: (x: X, name: string) => string | Promise<string>, kind: Kind = 'tetapan') => async (x: X): Promise<Row[]> => { const p = await x.proj(); return p ? [[kind, await what(x, p.name), p.id]] : [] }
const R: [string, RegExp, (x: X) => Promise<Row[]> | Row[]][] = [
  ['POST', /^\/api\/invites$/, x => [['akses', `jemput ${x.b.email} sebagai ${ROLE[x.b.role]}`]]],
  ['PATCH', /^\/api\/members\/(\d+)$/, async x => { const [o] = await x.db.q('SELECT u.name,m.role,m.guest FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND u.id=$2', [x.u.org_id, x.m[1]]); return o ? [['akses', `tukar peranan ${o.name}: ${o.guest ? 'Tetamu' : ROLE[o.role]} ke ${ROLE[x.b.role]}`]] : [] }],
  ['DELETE', /^\/api\/members\/(\d+)$/, async x => [['akses', `buang ${await x.one('users', x.m[1])} daripada syarikat`]]],
  ['POST', /^\/api\/members\/(\d+)\/reset$/, async x => [['akses', `buat link reset password untuk ${await x.one('users', x.m[1])}`]]],
  ['DELETE', /^\/api\/members\/(\d+)\/two$/, async x => [['akses', `buang 2FA dan passkey ${await x.one('users', x.m[1])}`]]],
  ['PUT', /^\/api\/org\/security$/, x => [['akses', x.b.need_two ? 'wajibkan 2FA untuk semua staff' : 'tidak lagi wajibkan 2FA']]],
  ['POST', /^\/api\/org\/backup$/, x => [['akses', x.b.files ? 'muat turun backup penuh' : 'muat turun backup tanpa lampiran']]],
  ['PUT', /^\/api\/ai$/, x => [['tetapan', x.b.secret ? 'sambung kunci Pembantu AI' : x.b.off === undefined ? 'ubah model atau had Pembantu AI' : x.b.off ? 'matikan Pembantu AI' : 'hidupkan Pembantu AI']]], ['DELETE', /^\/api\/ai$/, () => [['tetapan', 'buang kunci Pembantu AI']]],
  ['POST', /^\/api\/me\/two$/, () => [['akses', 'hidupkan 2FA sendiri']]], ['POST', /^\/api\/me\/two\/off$/, () => [['akses', 'matikan 2FA sendiri']]],
  ['POST', /^\/api\/me\/password$/, () => [['akses', 'tukar password sendiri']]], ['POST', /^\/api\/me\/passkeys$/, () => [['akses', 'tambah passkey sendiri']]],
  ['DELETE', /^\/api\/me\/passkeys\//, () => [['akses', 'buang passkey sendiri']]], ['DELETE', /^\/api\/me\/google$/, () => [['akses', 'buang log masuk Google sendiri']]],
  ['POST', /^\/api\/keys$/, x => [['akses', `buat kunci API: ${x.b.name}`]]], ['DELETE', /^\/api\/keys\/(\d+)$/, async x => [['akses', `buang kunci API: ${await x.one('api_keys', x.m[1])}`]]], ['PUT', /^\/api\/org\/keys$/, () => [['akses', 'ubah siapa boleh guna API']]],
  // Sambungan dan kalendar
  ['*', /^\/api\/(wa|telegram|mail)$/, x => [['tetapan', x.b === null ? `buang sambungan ${CONN[x.m[1]]}` : `ubah tetapan ${CONN[x.m[1]]}`]]],
  ['POST', /^\/api\/webhooks$/, x => [['tetapan', `tambah webhook: ${x.b.name}`]]], ['PATCH', /^\/api\/webhooks\/(\d+)$/, async x => [['tetapan', `ubah webhook: ${await x.one('webhooks', x.m[1])}`]]],
  ['DELETE', /^\/api\/webhooks\/(\d+)$/, async x => [['padam', `padam webhook: ${await x.one('webhooks', x.m[1])}`]]], ['POST', /^\/api\/webhooks\/(\d+)\/secret$/, async x => [['tetapan', `tukar rahsia webhook: ${await x.one('webhooks', x.m[1])}`]]],
  ['PUT', /^\/api\/calendar\/weekend$/, () => [['tetapan', 'ubah hari cuti mingguan']]], ['POST', /^\/api\/holidays$/, x => [['tetapan', x.b.items.length === 1 ? `tambah cuti: ${x.b.items[0].name}` : `tambah ${x.b.items.length} hari cuti`]]],
  ['DELETE', /^\/api\/holidays\/(.+)$/, async x => [['padam', `padam cuti: ${(await x.db.q('SELECT name FROM holidays WHERE org_id=$1 AND date::text=$2', [x.u.org_id, x.m[1]]))[0]?.name ?? x.m[1]}`]]],
  // Project
  ['POST', /^\/api\/projects$/, x => [['tetapan', `buat project: ${x.b.name}`]]],
  ['PATCH', new RegExp(P + '$'), async x => {
    const p = await x.proj(), b = x.b, r: Row[] = []; if (!p) return r
    if (b.name !== undefined && b.name !== p.name) r.push(['tetapan', `tukar nama project: ${p.name} ke ${b.name}`])
    if (b.visibility && b.visibility !== p.visibility) r.push(['akses', b.visibility === 'org' ? `buka ${p.name} kepada semua orang dalam syarikat` : `hadkan ${p.name} kepada orang terpilih`])
    if (b.lead_id !== undefined && b.lead_id !== p.lead_id) r.push(['akses', `tukar ketua ${p.name}: ${p.lead_id ? await x.one('users', p.lead_id) : 'tiada'} ke ${b.lead_id ? await x.one('users', b.lead_id) : 'tiada'}`])
    if (b.archived !== undefined && b.archived !== p.archived) r.push(['tetapan', b.archived ? `arkibkan project: ${p.name}` : `buka semula project: ${p.name}`])
    if (b.member_ids) {
      const now = new Set((await x.db.q('SELECT x.user_id FROM project_members x JOIN memberships m ON m.user_id=x.user_id AND m.org_id=$2 WHERE x.project_id=$1 AND NOT m.guest', [p.id, p.org_id])).map(y => y.user_id)), next = new Set<number>(b.member_ids)
      const names = async (l: number[]) => (await x.db.q('SELECT u.name FROM users u JOIN memberships m ON m.user_id=u.id AND m.org_id=$2 WHERE u.id=ANY($1::int[]) AND NOT m.guest ORDER BY u.name', [l, p.org_id])).map(y => y.name).join(', ')
      const add = await names([...next].filter(y => !now.has(y))), cut = await names([...now].filter(y => !next.has(y))); if (add) r.push(['akses', `beri akses ${p.name} kepada ${add}`]); if (cut) r.push(['akses', `tarik akses ${p.name} daripada ${cut}`])
    }
    if (Object.keys(b).some(k => !['name', 'visibility', 'lead_id', 'archived', 'member_ids'].includes(k))) r.push(['tetapan', `ubah tetapan project: ${p.name}`])
    return r.map(y => [y[0], y[1], p.id])
  }],
  ['POST', new RegExp(P + '/guests$'), set((x, p) => `jemput tetamu ${x.b.email} ke ${p}`, 'akses')], ['DELETE', new RegExp(P + '/guests/(\\d+)$'), set(async (x, p) => `buang tetamu ${await x.one('users', x.m[2])} dari ${p}`, 'akses')],
  ['DELETE', new RegExp(P + '/guest-invites/(\\d+)$'), set(async (x, p) => `batalkan jemputan tetamu ${await x.one('invites', x.m[2], 'email')} ke ${p}`, 'akses')],
  ['DELETE', new RegExp(P + '/statuses/(\\d+)$'), set(async (x, p) => `padam status ${await x.one('statuses', x.m[2])} dalam ${p}`, 'padam')], ['*', new RegExp(P + '/statuses(/\\d+)?$'), set((_, p) => `ubah aliran kerja: ${p}`)],
  ['DELETE', new RegExp(P + '/fields/(\\d+)$'), set(async (x, p) => `padam maklumat tambahan ${await x.one('fields', x.m[2])} dalam ${p}`, 'padam')],
  ['PATCH', new RegExp(P + '/fields/(\\d+)$'), async x => { const p = await x.proj(), n = await x.one('fields', x.m[2]); return x.b.shared === undefined ? [['tetapan', `ubah maklumat tambahan: ${p?.name}`, p?.id]] : [['akses', `${x.b.shared ? 'kongsi' : 'berhenti kongsi'} ${n} dengan tetamu ${p?.name}`, p?.id]] }], ['POST', new RegExp(P + '/fields$'), set((_, p) => `ubah maklumat tambahan: ${p}`)],
  ['DELETE', new RegExp(P + '/rules/\\d+$'), set((_, p) => `padam automation dalam ${p}`, 'padam')], ['*', new RegExp(P + '/rules(/\\d+)?$'), set((_, p) => `ubah automation: ${p}`)],
  ['DELETE', new RegExp(P + '/repos/\\d+$'), set((_, p) => `buang sambungan repo dalam ${p}`)], ['*', new RegExp(P + '/repos(/.+)?$'), set((_, p) => `ubah sambungan repo: ${p}`)],
  ['DELETE', new RegExp(P + '/sprints/(\\d+)$'), set(async (x, p) => `padam sprint ${await x.one('sprints', x.m[2])} dalam ${p}`, 'padam')], ['DELETE', new RegExp(P + '/releases/(\\d+)$'), set(async (x, p) => `padam versi ${await x.one('releases', x.m[2])} dalam ${p}`, 'padam')],
  ['POST', new RegExp(P + '/import$'), set((x, p) => `import ${x.b.rows?.length ?? 0} kerja ke ${p}`)], ['DELETE', new RegExp(P + '/import/\\d+$'), set((_, p) => `batalkan import dalam ${p}`, 'padam')],
  ['DELETE', /^\/api\/repeats\/(\d+)$/, async x => { const [r] = await x.db.q('SELECT p.id,p.name FROM repeats r JOIN projects p ON p.id=r.project_id WHERE r.id=$1', [x.m[1]]); return [['padam', `padam kerja berulang dalam ${r?.name}`, r?.id]] }],
  ['DELETE', /^\/api\/docs\/(\d+)$/, async x => { const [r] = await x.db.q('SELECT title,project_id FROM docs WHERE id=$1', [x.m[1]]); return [['padam', `padam dokumen: ${r?.title}`, r?.project_id]] }],
  ['DELETE', /^\/api\/files\/(\d+)$/, async x => { const [r] = await x.db.q('SELECT f.name,i.project_id FROM files f LEFT JOIN items i ON i.id=f.item_id WHERE f.id=$1', [x.m[1]]); return [['padam', `padam fail: ${r?.name}`, r?.project_id]] }],
  ['PATCH', /^\/api\/files\/(\d+)$/, async x => { const [r] = await x.db.q('SELECT f.name,i.project_id FROM files f LEFT JOIN items i ON i.id=f.item_id WHERE f.id=$1', [x.m[1]]); return [['akses', x.b.shared ? `kongsi dengan tetamu: ${r?.name}` : `berhenti kongsi dengan tetamu: ${r?.name}`, r?.project_id]] }],
  ['DELETE', /^\/api\/boards\/(\d+)$/, async x => [['padam', `padam dashboard: ${await x.one('boards', x.m[1])}`]]],
]
export const recorded = (method: string, path: string) => R.some(([m, re]) => (m === method || m === '*') && re.test(path))
// Dibaca sebelum tindakan berlaku (nama masih ada), ditulis hanya selepas ia berjaya.
export async function watch(db: DB, u: User, c: Context) {
  const method = c.req.method, path = c.req.path; if (method === 'GET' || method === 'HEAD') return null
  const r = R.find(([m, re]) => (m === method || m === '*') && re.test(path)); if (!r) return null
  const m = r[1].exec(path)!, b = method === 'DELETE' ? null : await c.req.json().catch(() => ({})) ?? {}
  const x: X = { db, u, m, b, one: async (t, id, col = 'name') => Number(id) < 2 ** 31 ? (await db.q(`SELECT ${col} n FROM ${t} WHERE id=$1`, [id]))[0]?.n ?? '?' : '?', proj: async () => Number(m[1]) < 2 ** 31 ? (await db.q('SELECT * FROM projects WHERE id=$1 AND org_id=$2', [m[1], u.org_id]))[0] : null }
  // Badan yang tidak sah ditolak oleh laluan itu sendiri, jadi ralat di sini diabaikan.
  const rows = await Promise.resolve().then(() => r[2](x)).catch(() => [] as Row[])
  return rows.length ? async () => { for (const [k, t, p] of rows) await audit(db, u, k, t, p) } : null
}

export function auditRoutes(app: Hono<any>, { db, fail, admin }: any) {
  const where = (c: Context) => {
    const u = admin(c), q = (k: string) => c.req.query(k) ?? '', a: any[] = [u.org_id], w = ['a.org_id=$1'], add = (s: string, v: any) => { a.push(v); w.push(s.replace('?', '$' + a.length)) }
    if (q('kind')) { if (!['akses', 'tetapan', 'padam'].includes(q('kind'))) fail(400, 'Tapisan tidak sah'); add('a.kind=?', q('kind')) }
    if (/^\d{1,9}$/.test(q('user'))) add('a.user_id=?', +q('user')); if (q('q').trim()) add(`strpos(lower(a.text||' '||a.who),lower(?))>0`, q('q').trim().slice(0, 80)); if (/^\d{1,9}$/.test(q('before'))) add('a.id<?', +q('before'))
    return { a, w: w.join(' AND ') }
  }
  app.get('/api/audit', async c => { const { a, w } = where(c), r = await db.q(`SELECT a.id,a.who name,a.user_id,a.kind,a.text,a.created_at FROM audit a WHERE ${w} ORDER BY a.id DESC LIMIT 51`, a); return c.json({ rows: r.slice(0, 50), more: r.length > 50 }) })
  app.get('/api/audit/all', async c => { const { a, w } = where(c); return c.json(await db.q(`SELECT a.who name,a.kind,a.text,a.created_at FROM audit a WHERE ${w} ORDER BY a.id DESC LIMIT 20000`, a)) })
}
