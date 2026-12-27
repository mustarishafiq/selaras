// Pelan, had dan bayaran. Dimatikan selagi pemilik platform tidak menghidupkannya, jadi kegunaan dalaman tiada had.
import { randomInt } from 'node:crypto'
import type { Hono } from 'hono'
import { z } from 'zod'
import type { DB } from './db.ts'
import type { User } from './app.ts'
import { ORG_GB } from './files.ts'
import { GATES, type Call, type Kind, type Said } from './gateways.ts'
import { lock, unlock, WaError } from './wa.ts'
import { newSecret } from './webhooks.ts'
import { orgRoutes } from './orgs.ts'
import { GRACE, MOD_NAME, MODS, modStart, nextTerm, price, rm, stateOf, type Mod } from '../shared/bill.ts'

const KINDS: Kind[] = ['billplz', 'bayarcash', 'senangpay', 'securepay', 'bank', 'link'], ms = (d: any) => d ? new Date(d).getTime() : null
// Hanya email yang sudah disahkan boleh menjadi pemilik, supaya mendaftar dengan email orang lain tidak memberi akses.
const OWNERS = () => (process.env.PLATFORM_ADMINS ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)
export const isOwner = async (db: DB, u: { id: number; email: string }) => OWNERS().includes(u.email.toLowerCase()) && !!(await db.q('SELECT 1 FROM users WHERE id=$1 AND verified_at IS NOT NULL', [u.id])).length
export const owners = async (t: DB) => OWNERS().length ? t.q('SELECT u.id,(SELECT org_id FROM memberships WHERE user_id=u.id ORDER BY org_id LIMIT 1) org_id FROM users u WHERE lower(u.email)=ANY($1) AND u.verified_at IS NOT NULL', [OWNERS()]) : []

export async function standing(db: DB, org: number) {
  const [o] = await db.q(`SELECT b.enabled AND NOT o.plan_exempt "on",o.plan_id,o.plan_until,o.plan_rate,(SELECT count(*)::int FROM memberships WHERE org_id=o.id AND NOT guest) used FROM orgs o,billing b WHERE o.id=$1`, [org])
  const until = ms(o?.plan_until), state = stateOf(until, Date.now())
  if (!o?.on) return { on: false as const, state: 'free' as const, until: null, days: 0, used: o?.used ?? 0, people: Infinity, gb: ORG_GB, locked: false, plan: null, rate: 0, has: null, mods: null }
  const live = state === 'ok' || state === 'grace', [p] = await db.q('SELECT * FROM plans WHERE CASE WHEN $1::int IS NULL THEN free ELSE id=$1 END', [live ? o.plan_id : null])
  return { on: true as const, state, until, days: until ? Math.ceil((until + (state === 'ok' ? 0 : GRACE * 864e5) - Date.now()) / 864e5) : 0, used: o.used as number, people: p.people as number, gb: p.gb as number, locked: state === 'ended' && o.used > p.people, plan: p, rate: o.plan_rate as number, has: o.plan_id as number | null, mods: (await db.q('SELECT m FROM unnest($2::text[]) m WHERE has_mod($1,m)', [org, MODS])).map(x => x.m as Mod) }
}
export const FULL = 'Pelan ini sudah penuh. Naik taraf pelan untuk menambah orang.'
// Dipanggil dalam tx: baris org dikunci supaya dua orang tidak boleh mengambil tempat terakhir serentak.
export async function seat(t: DB, org: number, uid: number, fail: (n: 403, m: string) => never) {
  await t.q('SELECT 1 FROM orgs WHERE id=$1 FOR UPDATE', [org]); const s = await standing(t, org)
  if (s.on && s.used >= s.people && !(await t.q('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2 AND NOT guest', [org, uid])).length) fail(403, 'Pelan syarikat ini sudah penuh. Minta admin naik taraf pelan dahulu.')
}
// Selepas tempoh tamat, syarikat yang melebihi had pelan percuma hanya boleh membaca, membayar dan mengurus ahli.
const FREE_PATHS = /^\/api\/(auth|me|billing|platform|members|notifications|push|keys|org\/backup)(\/|$)/
export const LOCKED = 'Pelan syarikat sudah tamat, jadi buat masa ini hanya boleh membaca. Admin boleh sambung pelan di Tetapan.'
export async function barred(db: DB, org: number, method: string, path: string) { return !['GET', 'HEAD'].includes(method) && !FREE_PATHS.test(path) && (await standing(db, org)).locked }

// Modul berkunci. Membuang sentiasa dibenarkan, dan senarai yang dibaca halaman biasa kekal terbuka.
const GATED: [Mod, RegExp, boolean][] = [
  ['time', /^\/api\/(time\/|(items|projects)\/\d+\/time$)/, true], ['time', /^\/api\/timer$/, false], ['report', /^\/api\/projects\/\d+\/(sprints\/\d+\/report|velocity)$/, true],
  ['release', /^\/api\/projects\/\d+\/releases(\/|$)/, false], ['repeat', /^\/api\/(projects\/\d+\/repeats|repeats\/)/, false], ['chat', /^\/api\/(wa|telegram|me\/phone|me\/telegram)(\/|$)/, false],
  ['repo', /^\/api\/projects\/\d+\/repos(\/|$)/, false], ['api', /^\/api\/(webhooks|keys|org\/keys)(\/|$)/, false], ['ai', /^\/api\/(ai$|projects\/\d+\/ai$)/, false],
]
export const hasMod = async (db: DB, org: number, m: Mod): Promise<boolean> => (await db.q('SELECT has_mod($1,$2) ok', [org, m]))[0]?.ok ?? false
export const NOMOD = 'Modul ini berkunci. Naik taraf pelan atau langgan modul ini sahaja di Tetapan.'
export async function shut(db: DB, org: number, method: string, path: string) { const g = method === 'DELETE' ? null : GATED.find(([, re, reads]) => re.test(path) && (reads || !['GET', 'HEAD'].includes(method))); return !!g && !await hasMod(db, org, g[0]) }

export const tell = (t: DB, org: number, text: string, dedupe: string, link = '/syarikat/pelan') => t.q(`INSERT INTO notifications(org_id,user_id,kind,text,link,dedupe) SELECT org_id,user_id,'bill',$2,$3,$4||':'||user_id FROM memberships WHERE org_id=$1 AND role='admin' ON CONFLICT(dedupe) DO NOTHING`, [org, text, link, dedupe])

// Satu-satunya tempat bil menjadi "dibayar". Selamat dipanggil berulang kali oleh callback, semakan dan pemilik.
export async function settle(db: DB, id: number, paidRef: string | null, by: number | null = null, amount: number | null = null) {
  return db.tx(async t => {
    const [h] = await t.q('SELECT org_id FROM bills WHERE id=$1', [id]); if (!h) return false
    const [o] = await t.q('SELECT * FROM orgs WHERE id=$1 FOR UPDATE', [h.org_id]), [b] = await t.q('SELECT * FROM bills WHERE id=$1 FOR UPDATE', [id])
    if (b.state === 'paid') return false
    if (amount !== null && amount < b.amount) { await t.q(`UPDATE bills SET state='review',note=$2,paid_ref=$3 WHERE id=$1`, [id, `Jumlah diterima ${rm(amount)}, bukan ${rm(b.amount)}`, paidRef]); await nudge(t, b); return false }
    const now = Date.now(), done = (from: number, until: number) => t.q(`UPDATE bills SET state='paid',paid_at=now(),paid_ref=coalesce($2,paid_ref),from_at=$3,until_at=$4,by_id=$5 WHERE id=$1`, [id, paidRef, new Date(from), new Date(until), by])
    const extras = await t.q('SELECT * FROM org_mods WHERE org_id=$1', [o.id])
    if (!b.plan_id) {
      const [p] = await t.q('SELECT mods FROM plans WHERE CASE WHEN $1::int IS NULL THEN free ELSE id=$1 END', [['ok', 'grace'].includes(stateOf(ms(o.plan_until), now)) ? o.plan_id : null]), pl = { mods: p.mods, state: stateOf(ms(o.plan_until), now), until: ms(o.plan_until), rate: o.plan_rate }, ns = []
      for (const [m, cost] of Object.entries<number>(b.mods)) {
        const x = extras.find(e => e.mod === m), n = nextTerm({ plan_id: x ? 1 : null, until: ms(x?.until), rate: x?.rate ?? 0 }, 1, cost, b.cycle, now, 0, modStart(pl, m, now) ?? now); ns.push(n)
        await t.q('INSERT INTO org_mods(org_id,mod,until,rate) VALUES($1,$2,$3,$4) ON CONFLICT(org_id,mod) DO UPDATE SET until=$3,rate=$4', [o.id, m, new Date(n.until), n.rate])
      }
      await done(Math.min(...ns.map(n => n.from)), Math.min(...ns.map(n => n.until)))
      await tell(t, o.id, ns.length > 1 ? `Bayaran diterima. ${ns.length} modul sudah aktif` : `Bayaran diterima. Modul ${MOD_NAME[Object.keys(b.mods)[0] as Mod]} sudah aktif`, 'bill-paid:' + id); return true
    }
    // Modul yang dilanggan berasingan tetapi termasuk dalam pelan baru: bakinya menjadi hari tambahan.
    const [np] = await t.q('SELECT name,mods FROM plans WHERE id=$1', [b.plan_id]), over = extras.filter(e => np.mods.includes(e.mod)), credit = over.reduce((n, e) => n + Math.max(0, ms(e.until)! - now) / 864e5 * e.rate, 0)
    if (over.length) await t.q('DELETE FROM org_mods WHERE org_id=$1 AND mod=ANY($2::text[])', [o.id, over.map(e => e.mod)])
    const n = nextTerm({ plan_id: o.plan_id, until: ms(o.plan_until), rate: o.plan_rate }, b.plan_id, b.amount, b.cycle, now, credit)
    await done(n.from, n.until)
    await t.q('UPDATE orgs SET plan_id=$2,plan_until=$3,plan_rate=$4 WHERE id=$1', [o.id, b.plan_id, new Date(n.until), n.rate])
    await tell(t, o.id, `Bayaran diterima. Pelan ${np.name} sudah aktif`, 'bill-paid:' + id); return true
  })
}
const nudge = async (t: DB, b: any) => { const [o] = await t.q('SELECT name FROM orgs WHERE id=$1', [b.org_id]); for (const x of await owners(t)) if (x.org_id) await t.q(`INSERT INTO notifications(org_id,user_id,kind,text,link,dedupe) VALUES($1,$2,'bill',$3,'/pemilik/bayaran',$4) ON CONFLICT(dedupe) DO NOTHING`, [x.org_id, x.id, `Bayaran perlu disahkan: ${o.name}, ${rm(b.amount)}`, `bill-review:${b.id}:${x.id}`]) }

export function createBilling(db: DB, { url = process.env.APP_URL ?? '', call = ((u, i) => fetch(u, i)) as Call } = {}) {
  const base = url.replace(/\/+$/, '')
  const gate = async (kind: string) => { const [g] = await db.q('SELECT * FROM gateways WHERE kind=$1', [kind]); return g ? { kind: kind as Kind, sandbox: g.sandbox as boolean, enabled: g.enabled as boolean, conf: JSON.parse(unlock(g.conf)) as Record<string, string> } : null }
  const bill = async (b: any) => { const [u] = await db.q('SELECT name,email,phone FROM users WHERE id=$1', [b.user_id]); return { ...b, name: b.payer, email: u?.email ?? '', phone: u?.phone ?? '' } }
  const take = async (b: any, s: Said) => {
    if (s.paid && s.amount !== null) return settle(db, b.id, s.id ?? null, null, s.amount)
    if (s.paid) console.error(`Bil ${b.ref} dibayar tetapi jumlahnya tidak dapat dibaca`)
    if (s.failed) await db.q(`UPDATE bills SET failed_at=now() WHERE id=$1 AND state='open'`, [b.id]); return false
  }
  // Callback: hanya data yang ditandatangani dipercayai, dan bil dicari daripada data itu, bukan daripada alamat.
  const hear = async (kind: string, raw: string, header: (n: string) => string | undefined, path: string) => {
    const g = KINDS.includes(kind as Kind) ? await gate(kind).catch(() => null) : null, said = g && GATES[g.kind].said; if (!g || !said) return 'none'
    const s = said({ conf: g.conf }, { raw, header, path }); if (!s) return 'bad'
    const [b] = await db.q(`SELECT * FROM bills WHERE gateway=$1 AND sandbox=$2 AND CASE WHEN $3::text IS NOT NULL THEN ref=$3 ELSE gateway_ref=$4 END`, [kind, g.sandbox, s.ref ?? null, s.gateway_ref ?? null])
    if (!b) return 'none'; await take(b, s); return 'ok'
  }
  // Tanya penyedia terus kalau callback lambat atau hilang. Tidak lebih kerap daripada sekali setiap `gap` saat bagi satu bil.
  const look = async (id: number, gap = 15) => {
    const [b] = await db.q(`UPDATE bills SET checked_at=now() WHERE id=$1 AND state IN('open','expired') AND gateway_ref IS NOT NULL AND (checked_at IS NULL OR checked_at<now()-make_interval(secs=>$2)) RETURNING *`, [id, gap]); if (!b) return
    try { const g = await gate(b.gateway), q = g && GATES[g.kind].ask; if (!g || !q || g.sandbox !== b.sandbox) return; const s = await q({ conf: g.conf, sandbox: g.sandbox, call, base }, await bill(b)); if (s && (s.ref ? s.ref === b.ref : s.gateway_ref === b.gateway_ref)) await take(b, s) }
    catch (e) { if (!(e instanceof WaError)) throw e }
  }
  return {
    db, base, call, gate, bill, hear, look,
    // Semak bil yang belum selesai, tamatkan yang lama, dan ingatkan admin sebelum pelan tamat.
    async tick() {
      for (const b of await db.q(`SELECT id FROM bills WHERE state='open' AND gateway_ref IS NOT NULL AND created_at BETWEEN now()-interval '2 days' AND now()-interval '3 minutes' AND (checked_at IS NULL OR checked_at<now()-CASE WHEN created_at>now()-interval '1 hour' THEN interval '5 minutes' ELSE interval '2 hours' END) ORDER BY checked_at NULLS FIRST LIMIT 40`)) await look(b.id, 200)
      await db.q(`UPDATE bills SET state='expired' WHERE state='open' AND created_at<now()-interval '7 days'`)
      if (!(await db.q('SELECT enabled FROM billing'))[0].enabled) return
      const say = async (when: string, text: string, key: string) => { for (const o of await db.q(`SELECT o.id,o.plan_until,p.name FROM orgs o JOIN plans p ON p.id=o.plan_id WHERE NOT o.plan_exempt AND o.held_at IS NULL AND ${when}`)) await tell(db, o.id, text.replace('{p}', o.name), `bill-${key}:${o.id}:${new Date(o.plan_until).getTime()}`) }
      await say(`o.plan_until>now()+interval '36 hours' AND o.plan_until<now()+interval '7 days'`, 'Pelan {p} akan tamat dalam 7 hari', 'week')
      await say(`o.plan_until>now() AND o.plan_until<=now()+interval '36 hours'`, 'Pelan {p} akan tamat esok', 'day')
      await say(`o.plan_until<=now() AND o.plan_until>now()-interval '${GRACE} days'`, `Pelan {p} sudah tamat. Sambung dalam ${GRACE} hari supaya kerja team tidak terganggu`, 'grace')
      await say(`o.plan_until<=now()-interval '${GRACE} days' AND o.plan_until>now()-interval '60 days'`, 'Pelan {p} sudah tamat dan syarikat kini guna pelan percuma', 'end')
      const sayMod = async (when: string, text: string, key: string) => { for (const x of await db.q(`SELECT m.* FROM org_mods m JOIN orgs o ON o.id=m.org_id WHERE NOT o.plan_exempt AND o.held_at IS NULL AND NOT EXISTS(SELECT 1 FROM plans p WHERE p.id=o.plan_id AND o.plan_until>now() AND m.mod=ANY(p.mods)) AND ${when}`)) await tell(db, x.org_id, text.replace('{p}', MOD_NAME[x.mod as Mod]), `mod-${key}:${x.org_id}:${x.mod}:${new Date(x.until).getTime()}`) }
      await sayMod(`m.until>now()+interval '36 hours' AND m.until<now()+interval '7 days'`, 'Modul {p} akan tamat dalam 7 hari', 'week')
      await sayMod(`m.until>now() AND m.until<=now()+interval '36 hours'`, 'Modul {p} akan tamat esok', 'day')
      await sayMod(`m.until<=now() AND m.until>now()-interval '${GRACE} days'`, `Modul {p} sudah tamat. Sambung dalam ${GRACE} hari sebelum ia dikunci`, 'grace')
      await sayMod(`m.until<=now()-interval '${GRACE} days' AND m.until>now()-interval '60 days'`, 'Modul {p} kini berkunci. Data anda kekal', 'end')
    },
  }
}
export type Billing = ReturnType<typeof createBilling>

// Penyedia bayaran tidak menghantar header Origin, jadi laluan ini dipasang sebelum semakan CSRF. Tandatangan yang melindunginya.
export function payPublic(app: Hono<any>, bl: Billing) {
  app.post('/api/pay/:kind', async c => {
    if (Number(c.req.header('content-length') ?? 0) > 65536) return c.text('Terlalu besar', 413)
    const raw = await c.req.text(); if (raw.length > 65536) return c.text('Terlalu besar', 413)
    const r = await bl.hear(c.req.param('kind'), raw, n => c.req.header(n), c.req.path); return r === 'bad' ? c.text('Tandatangan tidak sah', 401) : c.text('OK')
  })
  // Pulangan browser tidak pernah dipercayai. Ia hanya membuka halaman bil, dan halaman itu bertanya kepada server.
  app.on(['GET', 'POST'], '/api/pay/:kind/back', c => { const b = c.req.query('b') ?? ''; return c.redirect('/syarikat/pelan' + (/^[A-Z0-9]{4,30}$/.test(b) ? '?bil=' + b : ''), 303) })
}

const ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', newRef = () => 'SL' + Array.from({ length: 10 }, () => ABC[randomInt(ABC.length)]).join('')
const BILL = 'b.id,b.ref,b.cycle,b.mods,b.amount,b.title,b.payer,b.gateway,b.sandbox,b.paid_ref,b.state,b.note,b.failed_at,b.created_at,b.paid_at,b.from_at,b.until_at'
const sen = z.number().int().min(0).max(3000000), str = (n: number) => z.string().trim().max(n)

export function billingRoutes(app: Hono<any>, bl: Billing, { fail, body, num, admin, limit, recent }: { fail: any; body: any; num: any; admin: (c: any) => User; limit: (k: string, n?: number) => void; recent: (c: any) => Promise<boolean> }) {
  const { db, base } = bl, say = (e: any): any => { if (e instanceof WaError) return fail(400, e.message); throw e }
  const ways = async (own: boolean) => (await db.q('SELECT kind,sandbox,conf FROM gateways WHERE enabled AND (NOT sandbox OR $1)', [own])).map(g => ({ kind: g.kind as Kind, sandbox: g.sandbox, ...(g.kind === 'link' ? { label: JSON.parse(unlock(g.conf)).label } : {}) })).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind))
  const wire = async (b: any) => {
    if (b.state !== 'open' || !['bank', 'link'].includes(b.gateway)) return b; const g = await bl.gate(b.gateway); if (!g) return b
    return b.gateway === 'bank' ? { ...b, bank: g.conf } : { ...b, link: (await GATES.link.open!({ conf: g.conf, sandbox: false, call: bl.call, base }, { ...b, name: b.payer, email: '', gateway_ref: null })).url, label: g.conf.label }
  }
  const mine = async (c: any) => (await db.q(`SELECT ${BILL} FROM bills b WHERE b.ref=$1 AND b.org_id=$2`, [c.req.param('ref'), admin(c).org_id]))[0] ?? fail(404, 'Bil tidak dijumpai')

  app.get('/api/billing', async c => {
    const u = admin(c), s = await standing(db, u.org_id); if (!s.on) return c.json({ on: false })
    const [f] = await db.q('SELECT coalesce(sum(f.size),0)::float8 used FROM files f LEFT JOIN items i ON i.id=f.item_id LEFT JOIN docs d ON d.id=f.doc_id JOIN projects p ON p.id=coalesce(i.project_id,d.project_id) WHERE p.org_id=$1', [u.org_id])
    return c.json({ on: true, state: s.state, until: s.until, days: s.days, locked: s.locked, people: s.people, used: s.used, gb: s.gb, bytes: f.used, plan: s.plan, sub: { plan_id: s.has, until: s.until, rate: s.rate }, phone: (await db.q('SELECT phone FROM users WHERE id=$1', [u.id]))[0].phone,
      team: await db.q('SELECT u.id,u.name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND NOT m.guest ORDER BY u.id LIMIT 200', [u.org_id]), plans: await db.q('SELECT * FROM plans WHERE active OR id=$1 ORDER BY free DESC,month,id', [s.plan.id]), open: s.mods,
      mods: (await db.q('SELECT m.*,x.until,x.rate FROM mods m LEFT JOIN org_mods x ON x.mod=m.key AND x.org_id=$1 WHERE m.active OR x.until IS NOT NULL', [u.org_id])).map(m => ({ ...m, until: ms(m.until) })).sort((a, b) => MODS.indexOf(a.key) - MODS.indexOf(b.key)), ways: await ways(await isOwner(db, u)),
      bills: await db.q(`SELECT ${BILL} FROM bills b WHERE b.org_id=$1 AND (b.state IN('paid','review','rejected') OR b.state='open' AND b.gateway IN('bank','link') AND b.created_at>now()-interval '7 days') ORDER BY b.id DESC LIMIT 60`, [u.org_id]) })
  })
  // Untuk halaman berkunci: sesiapa boleh melihat harga, dan ahli boleh meminta admin.
  app.get('/api/billing/mods', async c => {
    const u = c.get('user') as User, s = await standing(db, u.org_id); if (!s.on) return c.json([])
    return c.json(await db.q(`SELECT m.*,(SELECT json_build_object('id',p.id,'name',p.name,'month',p.month) FROM plans p WHERE p.active AND NOT p.free AND m.key=ANY(p.mods) AND p.people>=$1 ORDER BY p.month LIMIT 1) plan FROM mods m`, [s.used]))
  })
  app.post('/api/billing/ask', async c => {
    const u = c.get('user') as User, { mod } = await body(c, z.object({ mod: z.enum(MODS) })); limit('ask:' + u.id, 20)
    await tell(db, u.org_id, `${u.name} mahu guna modul ${MOD_NAME[mod as Mod]}`, `mod-ask:${u.id}:${mod}:${Math.floor(Date.now() / 6048e5)}`, '/syarikat/pelan?modul=' + mod); return c.json({ ok: true })
  })
  app.post('/api/billing/pay', async c => {
    const u = admin(c), b = await body(c, z.object({ plan_id: z.number().int().optional(), mods: z.array(z.enum(MODS)).min(1).max(MODS.length).optional(), cycle: z.enum(['month', 'year']), way: z.enum(KINDS as [Kind, ...Kind[]]), phone: str(20).regex(/^\+?[0-9][0-9 -]{7,18}$/, 'Nombor telefon tidak sah').optional() })); limit('pay:' + u.org_id, 20)
    const s = await standing(db, u.org_id), parts: Record<string, number> = {}; if (!s.on) fail(400, 'Bayaran belum dibuka')
    if (b.mods) {
      if (s.locked) fail(400, 'Sambung pelan dahulu sebelum menambah modul')
      for (const m of new Set<Mod>(b.mods)) {
        const [x] = await db.q('SELECT m.* FROM mods m WHERE m.key=$1 AND (m.active OR EXISTS(SELECT 1 FROM org_mods x WHERE x.mod=m.key AND x.org_id=$2))', [m, u.org_id]); if (!x) fail(404, 'Modul ini tidak dijual')
        if (modStart({ mods: s.plan.mods, state: s.state, until: s.until, rate: s.rate }, m, Date.now()) === null) fail(400, 'Modul ini sudah ada dalam pelan anda'); parts[m] = price(x, b.cycle)
      }
    }
    const [p] = b.mods ? [null] : await db.q('SELECT * FROM plans WHERE id=$1 AND (active OR id=$2) AND NOT free', [b.plan_id ?? 0, s.has]); if (!p && !b.mods) fail(404, 'Pelan tidak dijumpai')
    if (p && s.used > p.people) fail(400, `Pelan ini untuk ${p.people} orang, tetapi syarikat ada ${s.used} orang`)
    if (!(await ways(await isOwner(db, u))).some(w => w.kind === b.way)) fail(400, 'Cara bayar ini tidak tersedia')
    const amount = p ? price(p, b.cycle) : Object.values(parts).reduce((a, n) => a + n, 0), g = (await bl.gate(b.way))!, G = GATES[b.way as Kind]; if (amount < Math.max(1, G.min)) fail(400, 'Jumlah ini terlalu kecil untuk cara bayar ini')
    if (b.way === 'securepay' && !b.phone) fail(400, 'Nombor telefon diperlukan untuk cara bayar ini'); if (b.way !== 'bank' && !/^https?:\/\//.test(base)) fail(400, 'APP_URL belum ditetapkan pada server')
    // Pindahan bank yang belum dihantar tidak perlu dibuat berkali-kali.
    if (b.way === 'bank') { const [old] = await db.q(`SELECT ${BILL} FROM bills b WHERE org_id=$1 AND gateway='bank' AND state='open' AND plan_id IS NOT DISTINCT FROM $2::int AND cycle=$3 AND amount=$4 AND mods=$5::jsonb ORDER BY id DESC LIMIT 1`, [u.org_id, p?.id ?? null, b.cycle, amount, JSON.stringify(parts)]); if (old) return c.json({ bill: await wire(old) }) }
    const keys = Object.keys(parts), title = `Selaras ${p ? p.name : keys.length > 1 ? keys.length + ' modul' : 'modul ' + MOD_NAME[keys[0] as Mod]}, ${b.cycle === 'year' ? 'setahun' : 'sebulan'}`, [n] = await db.q('INSERT INTO bills(mods,ref,org_id,user_id,plan_id,cycle,amount,title,payer,gateway,sandbox) VALUES($11,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [newRef(), u.org_id, u.id, p?.id ?? null, b.cycle, amount, title, u.name, b.way, g.sandbox, JSON.stringify(parts)])
    const row = async () => (await db.q(`SELECT ${BILL} FROM bills b WHERE b.id=$1`, [n.id]))[0]
    if (!G.open) return c.json({ bill: await wire(await row()) })
    try {
      const x = await G.open({ conf: g.conf, sandbox: g.sandbox, call: bl.call, base }, { ...await row(), name: u.name, email: u.email, phone: b.phone?.replace(/[ -]/g, '') ?? '', gateway_ref: null })
      if (x.gateway_ref) await db.q('UPDATE bills SET gateway_ref=$2 WHERE id=$1', [n.id, x.gateway_ref]); return c.json({ bill: await wire(await row()), url: x.url, form: x.form })
    } catch (e) { await db.q('DELETE FROM bills WHERE id=$1', [n.id]); return say(e) }
  })
  app.get('/api/billing/bills/:ref', async c => { const b = await mine(c); if (b.state === 'open') await bl.look(b.id); return c.json({ ...await wire(await mine(c)), seller: (await db.q('SELECT seller FROM billing'))[0].seller, org_name: c.get('user').org_name }) })
  app.post('/api/billing/bills/:ref/sent', async c => {
    const b = await mine(c), { note } = await body(c, z.object({ note: str(200).default('') })); if (!['bank', 'link'].includes(b.gateway)) fail(400, 'Bayaran ini disahkan sendiri oleh penyedia')
    if (!(await db.q(`UPDATE bills SET state='review',note=$2 WHERE id=$1 AND state='open' RETURNING id`, [b.id, note])).length) fail(409, 'Bil ini sudah dihantar'); await nudge(db, { ...b, org_id: c.get('user').org_id }); return c.json({ ok: true })
  })

  // ---- Pemilik platform
  const own = async (c: any): Promise<User> => { const u = c.get('user'); return await isOwner(db, u) ? u : fail(403, 'Halaman ini untuk pemilik platform sahaja') }
  const fresh = async (c: any) => { const u = await own(c); if (!await recent(c)) fail(403, 'Log masuk semula dahulu untuk mengubah cara bayar'); return u }
  const open = (kind: Kind, f: string) => ['bank', 'link'].includes(kind) && f !== 'secret' || ['collection', 'portal', 'client', 'uid'].includes(f)
  const plain = (kind: Kind, conf: any) => Object.fromEntries(GATES[kind].fields.map(f => [f, open(kind, f) ? conf[f] ?? '' : conf[f] ? '••••' + conf[f].slice(-4) : '']))
  app.get('/api/platform', async c => {
    const u = await own(c), [b] = await db.q('SELECT enabled,seller FROM billing'), gs = await db.q('SELECT * FROM gateways')
    return c.json({ ...b, url: base, fresh: await recent(c), exempt: (await db.q('SELECT plan_exempt FROM orgs WHERE id=$1', [u.org_id]))[0].plan_exempt, over: (await db.q(`SELECT count(*)::int n FROM orgs o WHERE NOT o.plan_exempt AND o.plan_until IS NULL`))[0].n,
      mods: (await db.q('SELECT m.*,(SELECT count(*)::int FROM org_mods x JOIN orgs o ON o.id=x.org_id WHERE x.mod=m.key AND x.until>now() AND NOT o.plan_exempt) orgs FROM mods m')).sort((a, b) => MODS.indexOf(a.key) - MODS.indexOf(b.key)),
      plans: await db.q(`SELECT p.*,(SELECT count(*)::int FROM orgs o WHERE o.plan_id=p.id AND o.plan_until>now() AND NOT o.plan_exempt) orgs FROM plans p ORDER BY free DESC,month,id`),
      gates: KINDS.map(kind => { const g = gs.find(x => x.kind === kind); let conf: any = {}, broken = false; try { conf = g ? JSON.parse(unlock(g.conf)) : {} } catch { broken = true } return { kind, set: !!g, broken, enabled: !!g?.enabled, sandbox: !!g?.sandbox, conf: g ? plain(kind, conf) : null } }),
      wait: await db.q(`SELECT ${BILL},o.name org_name FROM bills b JOIN orgs o ON o.id=b.org_id WHERE b.state='review' ORDER BY b.id`), recent: await db.q(`SELECT ${BILL},o.name org_name FROM bills b JOIN orgs o ON o.id=b.org_id WHERE b.state IN('paid','rejected') ORDER BY coalesce(b.paid_at,b.created_at) DESC LIMIT 50`),
      month: (await db.q(`SELECT to_char(m,'YYYY-MM') m,(SELECT coalesce(sum(amount),0)::int FROM bills WHERE state='paid' AND NOT sandbox AND paid_at>=m AND paid_at<m+interval '1 month') total FROM generate_series(date_trunc('month',now())-interval '5 months',date_trunc('month',now()),interval '1 month') m ORDER BY 1`)) })
  })
  orgRoutes(app, db, { fail, body, num, own })
  app.patch('/api/platform', async c => {
    const u = await own(c), b = await body(c, z.object({ enabled: z.boolean(), seller: str(500), exempt: z.boolean() }).partial())
    await db.tx(async t => {
      if (b.seller !== undefined) await t.q('UPDATE billing SET seller=$1', [b.seller]); if (b.exempt !== undefined) await t.q('UPDATE orgs SET plan_exempt=$2 WHERE id=$1', [u.org_id, b.exempt])
      if (b.enabled !== undefined) await t.q('UPDATE billing SET enabled=$1', [b.enabled])
      // Semua syarikat sedia ada diberi 30 hari pada pelan paling lengkap yang muat, supaya tiada sesiapa atau modul terkunci serta-merta.
      if (b.enabled) for (const o of await t.q(`UPDATE orgs o SET plan_id=(SELECT id FROM plans WHERE NOT free AND active ORDER BY people<(SELECT count(*) FROM memberships m WHERE m.org_id=o.id AND NOT m.guest),cardinality(mods) DESC,month LIMIT 1),plan_until=now()+interval '30 days',plan_rate=0 WHERE NOT plan_exempt AND plan_until IS NULL AND EXISTS(SELECT 1 FROM plans WHERE NOT free AND active) RETURNING id`)) await tell(t, o.id, 'Selaras kini ada pelan. Syarikat anda boleh guna semua seperti biasa selama 30 hari', 'bill-start:' + o.id)
    }); return c.json({ ok: true })
  })
  const PLAN = z.object({ name: str(30).min(1, 'Nama wajib diisi'), month: sen, year: sen, people: z.number().int().min(1).max(100000), gb: z.number().int().min(1).max(100000), active: z.boolean(), mods: z.array(z.enum(MODS)).max(MODS.length) })
  const priced = (b: any, free: boolean) => { if (!free && (b.month < 200 || b.year < 200)) fail(400, 'Harga pelan berbayar sekurang-kurangnya RM2') }
  app.post('/api/platform/plans', async c => { await own(c); const b = await body(c, PLAN); priced(b, false); await db.q('INSERT INTO plans(name,month,year,people,gb,active,mods) VALUES($1,$2,$3,$4,$5,$6,$7)', [b.name, b.month, b.year, b.people, b.gb, b.active, [...new Set(b.mods)]]); return c.json({ ok: true }) })
  app.put('/api/platform/plans/:id', async c => { await own(c); const id = num(c), b = await body(c, PLAN), [p] = await db.q('SELECT free FROM plans WHERE id=$1', [id]); if (!p) fail(404, 'Pelan tidak dijumpai'); priced(b, p.free); await db.q('UPDATE plans SET name=$2,month=$3,year=$4,people=$5,gb=$6,active=$7,mods=$8 WHERE id=$1', [id, b.name, p.free ? 0 : b.month, p.free ? 0 : b.year, b.people, b.gb, p.free || b.active, [...new Set(b.mods)]]); return c.json({ ok: true }) })
  app.put('/api/platform/mods/:key', async c => { await own(c); const b = await body(c, z.object({ month: sen, year: sen, active: z.boolean() })); if (b.month < 200 || b.year < 200) fail(400, 'Harga modul sekurang-kurangnya RM2'); if (!(await db.q('UPDATE mods SET month=$2,year=$3,active=$4 WHERE key=$1 RETURNING key', [c.req.param('key'), b.month, b.year, b.active])).length) fail(404, 'Tidak dijumpai'); return c.json({ ok: true }) })
  const kindOf = (c: any): Kind => KINDS.includes(c.req.param('kind')) ? c.req.param('kind') : fail(404, 'Tidak dijumpai')
  app.put('/api/platform/gateways/:kind', async c => {
    const kind = kindOf(c), u = await fresh(c), G = GATES[kind], b = await body(c, z.object({ sandbox: z.boolean(), conf: z.record(z.string(), str(3000)) })); limit('gate:' + u.id, 30)
    const old = await bl.gate(kind).catch(() => null), conf: any = {}
    // Medan rahsia yang dibiarkan kosong mengekalkan nilai lama, kecuali bila mod ujian ditukar.
    for (const f of G.fields) conf[f] = b.conf[f] || (old && !open(kind, f) && old.sandbox === b.sandbox && old.conf[f]) || ''
    if (kind === 'link' && !conf.secret) conf.secret = newSecret()
    if (G.need.some(f => !conf[f])) fail(400, 'Isi semua medan yang diperlukan')
    const sandbox = kind !== 'bank' && kind !== 'link' && b.sandbox; try { await G.check?.({ conf, sandbox, call: bl.call, base }) } catch (e) { say(e) }
    await db.q(`INSERT INTO gateways(kind,conf,sandbox,enabled) VALUES($1,$2,$3,true) ON CONFLICT(kind) DO UPDATE SET conf=$2,sandbox=$3,updated_at=now()`, [kind, lock(JSON.stringify(conf)), sandbox]); return c.json({ ok: true })
  })
  app.patch('/api/platform/gateways/:kind', async c => { const kind = kindOf(c); await own(c); const b = await body(c, z.object({ enabled: z.boolean() })); if (!(await db.q('UPDATE gateways SET enabled=$2 WHERE kind=$1 RETURNING kind', [kind, b.enabled])).length) fail(404, 'Tidak dijumpai'); return c.json({ ok: true }) })
  app.delete('/api/platform/gateways/:kind', async c => { const kind = kindOf(c); await fresh(c); await db.q('DELETE FROM gateways WHERE kind=$1', [kind]); return c.json({ ok: true }) })
  app.get('/api/platform/link-secret', async c => { await fresh(c); return c.json({ secret: (await bl.gate('link'))?.conf.secret ?? null }) })
  app.post('/api/platform/bills/:id/confirm', async c => { const u = await own(c), id = num(c), [b] = await db.q('SELECT state FROM bills WHERE id=$1', [id]); if (!b) fail(404, 'Bil tidak dijumpai'); if (b.state !== 'review' || !await settle(db, id, null, u.id)) fail(409, 'Bil ini sudah selesai'); return c.json({ ok: true }) })
  app.post('/api/platform/bills/:id/reject', async c => {
    const u = await own(c), id = num(c), { note } = await body(c, z.object({ note: str(200).default('') }))
    await db.tx(async t => { const [b] = await t.q(`UPDATE bills SET state='rejected',note=$2,by_id=$3 WHERE id=$1 AND state='review' RETURNING *`, [id, note, u.id]); if (!b) fail(409, 'Bil ini sudah selesai'); await tell(t, b.org_id, `Bayaran ${rm(b.amount)} tidak dapat disahkan`, 'bill-no:' + id) }); return c.json({ ok: true })
  })
}
