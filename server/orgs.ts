// Senarai syarikat untuk pemilik platform. Hanya kiraan dan email admin dipaparkan, bukan isi kerja syarikat itu.
import type { Hono } from 'hono'
import { z } from 'zod'
import type { DB } from './db.ts'
import type { User } from './app.ts'
import { ORG_GB } from './files.ts'
import { DAY, extend, GRACE, stateOf } from '../shared/bill.ts'
import { tell } from './billing.ts'

const ms = (d: any) => d ? new Date(d).getTime() : null
export const HELD = 'Akaun syarikat ini digantung'
// Syarikat yang digantung hanya boleh menukar syarikat, log keluar dan melihat sebabnya.
export const heldPath = (method: string, path: string) => /^\/api\/(auth|platform)(\/|$)/.test(path) || path === '/api/me' && ['GET', 'PATCH'].includes(method)

async function rows(db: DB, id: number | null = null) {
  const plans = await db.q('SELECT * FROM plans'), free = plans.find(p => p.free), [{ enabled }] = await db.q('SELECT enabled FROM billing'), now = Date.now()
  const list = await db.q(`SELECT o.id,o.name,o.created_at,o.seen_at,o.plan_id,o.plan_until,o.plan_rate,o.plan_exempt,o.held_at,o.held_why,coalesce(m.n,0) people,coalesce(m.who,'') who,coalesce(f.n,0)::float8 bytes FROM orgs o
    LEFT JOIN (SELECT m.org_id,(count(*) FILTER(WHERE NOT m.guest))::int n,string_agg(u.email,' ') FILTER(WHERE m.role='admin') who FROM memberships m JOIN users u ON u.id=m.user_id GROUP BY m.org_id) m ON m.org_id=o.id
    LEFT JOIN (SELECT p.org_id,sum(f.size) n FROM files f LEFT JOIN items i ON i.id=f.item_id LEFT JOIN docs d ON d.id=f.doc_id JOIN projects p ON p.id=coalesce(i.project_id,d.project_id) GROUP BY p.org_id) f ON f.org_id=o.id
    WHERE $1::int IS NULL OR o.id=$1`, [id])
  return list.map(o => {
    const until = ms(o.plan_until), term = stateOf(until, now), live = term === 'ok' || term === 'grace', plan = live ? plans.find(p => p.id === o.plan_id) ?? free : free, open = !enabled || o.plan_exempt
    const days = until ? Math.ceil((until + (term === 'ok' ? 0 : GRACE * DAY) - now) / DAY) : 0, cap = open ? null : plan.people as number, gb = open ? ORG_GB : plan.gb as number
    const state = o.held_at ? 'held' : o.plan_exempt || !enabled && !live ? 'open' : term === 'ended' && !open && o.people > plan.people ? 'locked' : term === 'grace' ? 'grace' : term === 'ok' ? o.plan_rate > 0 ? 'paid' : 'trial' : 'free'
    const flags = [state === 'locked' && 'locked', state === 'grace' && 'grace', term === 'ok' && !o.plan_exempt && days <= 7 && 'soon', o.bytes > gb * 1073741824 * .9 && 'disk'].filter(Boolean) as string[]
    return { id: o.id as number, name: o.name as string, who: o.who as string, created_at: o.created_at, seen_at: o.seen_at, held_at: o.held_at, held_why: o.held_why as string, exempt: o.plan_exempt as boolean, state, flags: o.held_at ? [] : flags, plan: plan.name as string, plan_id: live ? o.plan_id as number : null, until, rate: o.plan_rate as number, days, people: o.people as number, cap, bytes: o.bytes as number, gb }
  })
}
const SHOW = { all: () => true, paid: (o: any) => o.state === 'paid', trial: (o: any) => o.state === 'trial', care: (o: any) => o.flags.length > 0, held: (o: any) => o.state === 'held' }
const t0 = (d: any) => d ? new Date(d).getTime() : 0
const SORT: Record<string, (a: any, b: any) => number> = { new: (a, b) => t0(b.created_at) - t0(a.created_at) || b.id - a.id, name: (a, b) => a.name.localeCompare(b.name), people: (a, b) => b.people - a.people, disk: (a, b) => b.bytes - a.bytes, idle: (a, b) => t0(a.seen_at) - t0(b.seen_at), end: (a, b) => (a.until && a.days > 0 ? a.until : Infinity) - (b.until && b.days > 0 ? b.until : Infinity) || a.id - b.id }

export function orgRoutes(app: Hono<any>, db: DB, { fail, body, num, own }: { fail: any; body: any; num: any; own: (c: any) => Promise<User> }) {
  const log = async (t: DB, org: number, u: User, kind: string, data: object = {}) => (await t.q('INSERT INTO org_log(org_id,who,kind,data) VALUES($1,$2,$3,$4) RETURNING id', [org, u.name, kind, JSON.stringify(data)]))[0].id as number
  const lockOrg = async (t: DB, id: number) => (await t.q('SELECT * FROM orgs WHERE id=$1 FOR UPDATE', [id]))[0] ?? fail(404, 'Syarikat tidak dijumpai')
  app.get('/api/platform/orgs', async c => {
    await own(c); const all = await rows(db), q = (c.req.query('q') ?? '').trim().toLowerCase(), show = (c.req.query('show') ?? 'all') as keyof typeof SHOW, max = Math.min(Math.max(Number(c.req.query('max')) || 30, 1), 1000)
    const hit = all.filter(o => !q || o.name.toLowerCase().includes(q) || o.who.toLowerCase().includes(q)), list = hit.filter(Object.hasOwn(SHOW, show) ? SHOW[show] : SHOW.all).sort(SORT[c.req.query('sort') ?? 'new'] ?? SORT.new)
    return c.json({ all: all.length, counts: Object.fromEntries(Object.entries(SHOW).map(([k, f]) => [k, hit.filter(f).length])), total: list.length, orgs: list.slice(0, max).map(({ who: _, rate: _r, ...o }) => o) })
  })
  app.get('/api/platform/orgs/:id', async c => {
    const u = await own(c), id = num(c), [o] = await rows(db, id); if (!o) fail(404, 'Syarikat tidak dijumpai')
    return c.json({ ...o, mine: (await db.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2', [id, u.id])).length > 0,
      admins: await db.q(`SELECT u.id,u.name,u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.role='admin' ORDER BY u.id LIMIT 20`, [id]),
      projects: (await db.q('SELECT count(*)::int n FROM projects WHERE org_id=$1 AND NOT archived', [id]))[0].n,
      mods: await db.q('SELECT mod,until FROM org_mods WHERE org_id=$1 AND until>now() ORDER BY until', [id]),
      bills: await db.q(`SELECT id,title,amount,state,gateway,paid_at,created_at FROM bills WHERE org_id=$1 AND state IN('paid','review','rejected') ORDER BY id DESC LIMIT 10`, [id]),
      log: await db.q('SELECT id,who,kind,data,at FROM org_log WHERE org_id=$1 ORDER BY id DESC LIMIT 20', [id]) })
  })
  app.post('/api/platform/orgs/:id/extend', async c => {
    const u = await own(c), id = num(c), b = await body(c, z.object({ plan_id: z.number().int(), days: z.number().int().min(0).max(1100) }))
    await db.tx(async t => {
      const o = await lockOrg(t, id), [p] = await t.q('SELECT * FROM plans WHERE id=$1 AND NOT free', [b.plan_id]), now = Date.now(), until = ms(o.plan_until), same = p?.id === o.plan_id; if (!p) fail(404, 'Pelan tidak dijumpai')
      if (!b.days && (stateOf(until, now) !== 'ok' || same)) fail(400, 'Pilih sekurang-kurangnya 1 hari')
      const [{ n }] = await t.q('SELECT count(*)::int n FROM memberships WHERE org_id=$1 AND NOT guest', [id]); if (n > p.people) fail(400, `Pelan ini hanya untuk ${p.people} orang, syarikat ini ada ${n}`)
      const x = extend({ until, rate: o.plan_rate }, b.days, now); await t.q('UPDATE orgs SET plan_id=$2,plan_until=$3,plan_rate=$4 WHERE id=$1', [id, p.id, new Date(x.until), x.rate])
      const l = await log(t, id, u, 'extend', { plan: p.name, days: b.days }); await tell(t, id, b.days ? `Pelan ${p.name} dilanjutkan ${b.days} hari` : `Syarikat anda kini guna pelan ${p.name}`, 'org-extend:' + l)
    }); return c.json({ ok: true })
  })
  app.patch('/api/platform/orgs/:id', async c => { const u = await own(c), id = num(c), b = await body(c, z.object({ exempt: z.boolean() })); await db.tx(async t => { const o = await lockOrg(t, id); if (o.plan_exempt === b.exempt) return; await t.q('UPDATE orgs SET plan_exempt=$2 WHERE id=$1', [id, b.exempt]); await log(t, id, u, b.exempt ? 'exempt' : 'limit') }); return c.json({ ok: true }) })
  app.post('/api/platform/orgs/:id/hold', async c => {
    const u = await own(c), id = num(c), b = await body(c, z.object({ why: z.string().trim().min(1, 'Tulis sebab supaya syarikat ini tahu').max(300) }))
    await db.tx(async t => {
      const o = await lockOrg(t, id); if ((await t.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2', [id, u.id])).length) fail(400, 'Syarikat yang anda sertai tidak boleh digantung')
      await t.q('UPDATE orgs SET held_at=coalesce(held_at,now()),held_why=$2 WHERE id=$1', [id, b.why]); const l = await log(t, id, u, 'hold', { why: b.why }); if (!o.held_at) await tell(t, id, `Akaun syarikat digantung: ${b.why}`, 'org-hold:' + l, '/')
    }); return c.json({ ok: true })
  })
  app.delete('/api/platform/orgs/:id/hold', async c => {
    const u = await own(c), id = num(c)
    await db.tx(async t => { const o = await lockOrg(t, id); if (!o.held_at) return; await t.q(`UPDATE orgs SET held_at=NULL,held_why='' WHERE id=$1`, [id]); const l = await log(t, id, u, 'free'); await tell(t, id, 'Akaun syarikat dibuka semula', 'org-free:' + l, '/') }); return c.json({ ok: true })
  })
}
