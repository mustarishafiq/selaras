import { createHash, randomBytes } from 'node:crypto'
import type { Hono } from 'hono'
import { z } from 'zod'
import type { DB } from './db.ts'
import type { User } from './app.ts'

export const GUEST = 'Akaun tetamu tidak boleh membuka bahagian ini', GUEST_VIEWS = ['board', 'list', 'calendar', 'timeline'], MAX_GUESTS = 100 // sama dengan mesej di bawah
// Tetamu hanya boleh sampai ke laluan ini. Laluan baru tertutup kepada mereka sehingga ditambah di sini.
const OPEN: Record<string, RegExp> = {
  GET: /^\/api\/(me(\/.*)?|auth\/.*|projects|projects\/\d+|projects\/\d+\/items|items\/\d+|files\/\d+|schedule|links|notifications|push|feeds)$/,
  POST: /^\/api\/(me\/.*|auth\/.*|items\/\d+\/(comments|files|follow)|notifications\/read|push(\/test)?|feeds)$/,
  PATCH: /^\/api\/(me(\/.*)?|push)$/, PUT: /^$/, DELETE: /^\/api\/(me\/.*|files\/\d+|feeds\/\d+|push\/\d+)$/,
}
export const guestPath = (method: string, path: string) => !!OPEN[method === 'HEAD' ? 'GET' : method]?.test(path)

// Kerja seperti yang tetamu nampak: tiada masa, code, versi, sprint atau sebab tersekat. Field dan komen hanya yang dikongsi.
export async function guestItems(db: DB, rows: any[]) {
  if (!rows.length) return []
  const ids = rows.map(r => r.id), open = new Set((await db.q('SELECT id FROM fields WHERE shared AND project_id=ANY($1::int[])', [[...new Set(rows.map(r => r.project_id))]])).map(f => String(f.id)))
  const n = new Map((await db.q('SELECT i.id,(SELECT count(*)::int FROM comments c WHERE c.item_id=i.id AND c.shared) c,(SELECT count(*)::int FROM files f WHERE f.item_id=i.id AND f.shared) f FROM items i WHERE i.id=ANY($1::int[])', [ids])).map(x => [x.id, x]))
  return rows.map(r => ({ id: r.id, project_id: r.project_id, num: r.num, code: r.code, project_name: r.project_name, color: r.color, title: r.title, description: r.description, type: r.type, status_id: r.status_id, status_name: r.status_name, category: r.category, priority: r.priority, assignee_id: r.assignee_id, assignee_name: r.assignee_name, reporter_id: r.reporter_id, reporter_name: r.reporter_name,
    parent_id: r.parent_id, start_date: r.start_date, due_date: r.due_date, done_at: r.done_at, created_at: r.created_at, updated_at: r.updated_at, rank: r.rank, labels: r.labels, waiting: r.waiting, kids: r.kids, kids_done: r.kids_done, vals: Object.fromEntries(Object.entries(r.vals ?? {}).filter(([k]) => open.has(k))),
    comment_count: n.get(r.id)?.c ?? 0, file_count: n.get(r.id)?.f ?? 0, blocked: null, pending: false, spent: 0, estimate: null, points: null, sprint_id: null, release_id: null, release_name: null, pr: null, repeat_id: null }))
}
export const guestViews = (m: string[]) => { const l = GUEST_VIEWS.filter(v => m.includes(v)); return l.length ? l : ['list'] }
export function guestProject(p: any) {
  const modules = guestViews(p.modules), next = p.statuses.map((s: any) => ({ id: s.id, project_id: s.project_id, name: s.name, category: s.category, position: s.position, needs_approval: false, block_self: false, approver_id: null, next_ids: null }))
  return { id: p.id, key: p.key, name: p.name, about: p.about, color: p.color, item_name: p.item_name, types: p.types, modules, default_view: modules.includes(p.default_view) ? p.default_view : modules[0], visibility: p.visibility, archived: p.archived, lead_id: p.lead_id, intake: false, alerts: {}, statuses: next, fields: p.fields.filter((f: any) => f.shared).map((f: any) => ({ ...f, required: false })), sprints: [], releases: [], repo_count: 0, member_ids: [], guests: 0, people: p.people, can_manage: false, can_write: false }
}
// Nama yang tetamu boleh lihat dan mention: ketua, orang yang memegang kerja, dan tetamu lain.
export const guestPeople = (db: DB, p: any) => db.q(`SELECT u.id,u.name,m.role,m.guest FROM users u JOIN memberships m ON m.user_id=u.id AND m.org_id=$1 WHERE u.id=$2 OR (NOT m.guest AND EXISTS(SELECT 1 FROM items i WHERE i.project_id=$3 AND i.assignee_id=u.id)) OR (m.guest AND EXISTS(SELECT 1 FROM project_members x WHERE x.project_id=$3 AND x.user_id=u.id)) ORDER BY u.name`, [p.org_id, p.lead_id, p.id])

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export function guestRoutes(app: Hono<any>, { db, fail, body, num, project, limit, mail, email, drop }: any) {
  const at = '/api/projects/:id/guests', boss = (c: any) => project(db, c.get('user'), num(c), 'manage')
  app.get(at, async c => { const p = await boss(c); return c.json({ guests: await db.q(`SELECT u.id,u.name,u.email FROM project_members x JOIN memberships m ON m.user_id=x.user_id AND m.org_id=$2 AND m.guest JOIN users u ON u.id=x.user_id WHERE x.project_id=$1 ORDER BY u.name`, [p.id, p.org_id]), waiting: await db.q('SELECT DISTINCT ON (email) id,email,expires_at FROM invites WHERE project_id=$1 AND guest AND used_at IS NULL AND expires_at>now() ORDER BY email,id DESC', [p.id]) }) })
  app.post(at, async c => {
    const u: User = c.get('user'), p = await boss(c), b = await body(c, z.object({ email })); if (p.archived) fail(400, 'Project ini sudah diarkibkan'); limit('guests:' + u.org_id, 50)
    const [m] = await db.q('SELECT x.id,x.name,m.guest FROM memberships m JOIN users x ON x.id=m.user_id WHERE m.org_id=$1 AND x.email=$2', [p.org_id, b.email]); if (m && !m.guest) fail(409, 'Orang ini sudah menjadi ahli')
    if (m) { await db.q('INSERT INTO project_members VALUES($1,$2) ON CONFLICT DO NOTHING', [p.id, m.id]); await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link) VALUES($1,$2,'request',$3,$4)`, [p.org_id, m.id, `${u.name} jemput anda ke project ${p.name}`, `/p/${p.id}`]); return c.json({ added: m.name }) }
    const [n] = await db.q('SELECT (SELECT count(*) FROM memberships WHERE org_id=$1 AND guest)+(SELECT count(DISTINCT email) FROM invites WHERE org_id=$1 AND guest AND email<>$2 AND used_at IS NULL AND expires_at>now()) n', [p.org_id, b.email]); if (Number(n.n) >= MAX_GUESTS) fail(400, 'Syarikat boleh ada 100 tetamu sahaja')
    const t = randomBytes(24).toString('base64url')
    await db.tx(async (q: DB) => { await q.q('DELETE FROM invites WHERE project_id=$1 AND guest AND email=$2 AND used_at IS NULL', [p.id, b.email]); await q.q(`INSERT INTO invites(token_hash,org_id,email,role,expires_at,guest,project_id) VALUES($1,$2,$3,'viewer',now()+interval '7 days',true,$4)`, [sha(t), p.org_id, b.email, p.id]) })
    const mailed = !!mail && (mail.on || !!await mail.own(p.org_id)); if (mailed) await mail.invite(b.email, u.lang ?? null, u.name, u.org_name, t, p.org_id, p.name)
    return c.json({ token: t, mailed })
  })
  app.delete(at + '/:uid', async c => {
    const p = await boss(c), uid = num(c, 'uid'), [m] = await db.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2 AND guest', [p.org_id, uid]); if (!m) fail(404, 'Tidak dijumpai')
    await db.tx(async (t: DB) => { await t.q('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2', [p.id, uid]); if (!(await t.q('SELECT 1 FROM project_members x JOIN projects p ON p.id=x.project_id WHERE x.user_id=$1 AND p.org_id=$2', [uid, p.org_id])).length) await drop(t, p.org_id, uid) }); return c.json({ ok: true })
  })
  app.delete('/api/projects/:id/guest-invites/:iid', async c => { const p = await boss(c); await db.q('DELETE FROM invites WHERE project_id=$1 AND guest AND used_at IS NULL AND email=(SELECT email FROM invites WHERE id=$2 AND project_id=$1)', [p.id, num(c, 'iid')]); return c.json({ ok: true }) })
}
