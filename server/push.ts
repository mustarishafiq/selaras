// Notification terus ke phone dan komputer (Web Push): RFC 8291 untuk kunci isi, RFC 8292 untuk pengenalan server.
// Setiap peranti terikat pada sesi log masuknya, jadi log keluar juga menghentikan alert pada peranti itu.
import { createCipheriv, createECDH, createHash, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign, type ECDH } from 'node:crypto'
import type { Hono } from 'hono'
import { z } from 'zod'
import { noticeAccess, type User } from './app.ts'
import type { DB } from './db.ts'
import { quiet, URGENT } from './mail.ts'
import { noticeRows } from './wa.ts'
import { post, type Post } from './webhooks.ts'
import { translate, type Lang } from '../shared/i18n.ts'

const b64 = (b: Uint8Array | string) => Buffer.from(b).toString('base64url'), un = (s: string) => Buffer.from(s, 'base64url'), cut = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + '…' : s, L = (l?: string | null): Lang => l === 'en' ? 'en' : 'ms'
const WAIT = 15, GAP = 60 // saat: lebih cepat daripada email, tetapi perubahan bertalu-talu tetap digabung

export function seal(text: string, p256dh: string, auth: string, salt = randomBytes(16), mine: ECDH = (() => { const e = createECDH('prime256v1'); e.generateKeys(); return e })()) {
  const to = un(p256dh), from = mine.getPublicKey(), key = (ikm: Uint8Array, s: Uint8Array, info: Uint8Array | string, n: number) => Buffer.from(hkdfSync('sha256', ikm, s, info, n))
  const ikm = key(mine.computeSecret(to), un(auth), Buffer.concat([Buffer.from('WebPush: info\0'), to, from]), 32)
  const c = createCipheriv('aes-128-gcm', key(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), key(ikm, salt, 'Content-Encoding: nonce\0', 12)), head = Buffer.alloc(5); head.writeUInt32BE(4096); head[4] = from.length
  return Buffer.concat([salt, head, from, c.update(text, 'utf8'), c.update(Buffer.from([2])), c.final(), c.getAuthTag()])
}
type Sub = { id: number; endpoint: string; p256dh: string; auth: string }
export type Note = { title: string; body: string; url: string; tag: string; n?: number }

export function createPush(db: DB, { url: base = process.env.APP_URL ?? '', call = post as Post } = {}) {
  const url = base.replace(/\/+$/, ''), who = url.startsWith('https://') ? url : 'mailto:selaras@example.com', jwts = new Map<string, { t: string; till: number }>()
  let pair: Promise<{ pub: string; priv: string }> | null = null
  // Kunci server dibuat sekali dan kekal. Kalau ia bertukar, setiap peranti perlu melanggan semula.
  const keys = () => pair ??= (async () => {
    const k = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }), pub = b64(Buffer.concat([Buffer.from([4]), un(k.x!), un(k.y!)]))
    await db.q('INSERT INTO push_keys(pub,priv) VALUES($1,$2) ON CONFLICT DO NOTHING', [pub, k.d]); return (await db.q('SELECT pub,priv FROM push_keys'))[0] as { pub: string; priv: string }
  })().catch(e => { pair = null; throw e })
  async function pass(origin: string) {
    const k = await keys(), old = jwts.get(origin); if (old && old.till > Date.now()) return `vapid t=${old.t}, k=${k.pub}`
    const p = un(k.pub), key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(p.subarray(1, 33)), y: b64(p.subarray(33)), d: k.priv } })
    const s = `${b64('{"typ":"JWT","alg":"ES256"}')}.${b64(JSON.stringify({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: who }))}`, t = `${s}.${b64(sign('sha256', Buffer.from(s), { key, dsaEncoding: 'ieee-p1363' }))}`
    if (jwts.size > 50) jwts.clear(); jwts.set(origin, { t, till: Date.now() + 10 * 3600_000 }); return `vapid t=${t}, k=${k.pub}`
  }
  // 'gone' bermaksud langganan itu sudah mati atau dibuat dengan kunci lain. Peranti melanggan semula bila aplikasi dibuka.
  async function send(s: Sub, body: string, urgent = true): Promise<'ok' | 'gone' | 'later' | 'no'> {
    try {
      const r = await call(s.endpoint, { 'content-type': 'application/octet-stream', 'content-encoding': 'aes128gcm', ttl: '43200', urgency: urgent ? 'high' : 'normal', authorization: await pass(new URL(s.endpoint).origin) }, seal(body, s.p256dh, s.auth))
      if (r.status >= 200 && r.status < 300) { await db.q('UPDATE push_subs SET sent_at=now() WHERE id=$1', [s.id]); return 'ok' }
      if ([401, 403, 404, 410].includes(r.status)) { console.error(`Push #${s.id} ditamatkan: ${r.status}`); await db.q('DELETE FROM push_subs WHERE id=$1', [s.id]); return 'gone' }
      return r.status === 429 || r.status >= 500 ? 'later' : 'no'
    } catch (e: any) { console.error(`Push #${s.id}: ${e?.message}`); return 'later' }
  }
  async function collect(now: Date) {
    if (quiet(now)) return
    const at = now.toISOString(), live = `EXISTS(SELECT 1 FROM push_subs s JOIN sessions e ON e.token_hash=s.session_hash AND e.expires_at>now() WHERE s.user_id=n.user_id AND s.created_at<n.created_at)`
    const due = `n.push_at IS NULL AND (n.kind='bill' OR EXISTS(SELECT 1 FROM orgs h WHERE h.id=n.org_id AND h.held_at IS NULL)) AND n.read_at IS NULL AND n.created_at>$1::timestamptz-interval '24 hours' AND (u.push='all' OR (u.push='important' AND n.kind=ANY($2::text[]))) AND ${live}`
    const groups = await db.q(`SELECT u.id,u.name,u.email,u.lang,m.role,o.id org_id,o.name org_name FROM notifications n JOIN users u ON u.id=n.user_id JOIN orgs o ON o.id=n.org_id JOIN memberships m ON m.org_id=o.id AND m.user_id=u.id
      WHERE ${due} AND (u.push_at IS NULL OR u.push_at<=$1::timestamptz-interval '${GAP} seconds') GROUP BY u.id,m.role,o.id HAVING min(n.created_at)<=$1::timestamptz-interval '${WAIT} seconds'`, [at, URGENT])
    for (const u of groups as any[]) await db.tx(async t => {
      const got = await t.q(`UPDATE notifications n SET push_at=$1::timestamptz FROM users u WHERE u.id=n.user_id AND n.user_id=$3 AND n.org_id=$4 AND ${due} RETURNING n.id`, [at, URGENT, u.id, u.org_id]), { rows, home } = await noticeRows(t, u, got.map(x => x.id), url); if (!rows.length) return
      const [{ n }] = await t.q(`SELECT count(*)::int n FROM notifications n LEFT JOIN items i ON i.id=n.item_id LEFT JOIN projects p ON p.id=i.project_id WHERE n.user_id=$1 AND n.org_id=$2 AND n.read_at IS NULL AND ${noticeAccess(u, '$1').sql}`, [u.id, u.org_id])
      const one = rows.length === 1, note: Note = { title: one ? u.org_name : `${u.org_name}, ${translate(L(u.lang), '{0} alert baru', rows.length)}`, body: one ? cut(rows[0].text, 400) : [...rows.slice(0, 4).map(r => cut(r.text, 140)), ...(rows.length > 4 ? [translate(L(u.lang), 'Lihat {0} lagi', rows.length - 4)] : [])].join('\n'), url: one ? rows[0].href : `${home}&alert=1`, tag: one ? rows[0].href : `org${u.org_id}`, n }
      await t.q('UPDATE users SET push_at=$1 WHERE id=$2', [at, u.id])
      await t.q('INSERT INTO push_outbox(sub_id,body) SELECT s.id,$2 FROM push_subs s JOIN sessions e ON e.token_hash=s.session_hash AND e.expires_at>now() WHERE s.user_id=$1', [u.id, JSON.stringify(note)])
    })
  }
  async function deliver() {
    await db.q(`DELETE FROM push_outbox WHERE created_at<now()-interval '12 hours' OR attempts>=6`)
    for (let k = 0; k < 20; k++) {
      const ms = await db.q(`UPDATE push_outbox SET attempts=attempts+1,next_at=now()+make_interval(mins=>(2^attempts)::int) WHERE id IN(SELECT id FROM push_outbox WHERE next_at<=now() AND attempts<6 ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED) RETURNING *`); if (!ms.length) return
      await Promise.all(ms.map(async m => {
        const [s] = await db.q('SELECT s.* FROM push_subs s JOIN sessions e ON e.token_hash=s.session_hash AND e.expires_at>now() WHERE s.id=$1', [m.sub_id])
        if (!s || await send(s as Sub, m.body) !== 'later') await db.q('DELETE FROM push_outbox WHERE id=$1', [m.id])
      }))
    }
  }
  let busy = false
  return { keys, send, async tick(now = new Date()) { if (busy) return; busy = true; try { await collect(now); await deliver() } finally { busy = false } } }
}
export type Push = ReturnType<typeof createPush>

const point = (s: string, n: number, first?: number) => { const b = un(s); return b.length === n && (first === undefined || b[0] === first) }
const SUB = z.object({ endpoint: z.url().max(1000).refine(s => s.startsWith('https://')), keys: z.object({ p256dh: z.string().max(200).refine(s => point(s, 65, 4)), auth: z.string().max(60).refine(s => point(s, 16)) }), device: z.string().trim().min(1).max(60), hello: z.boolean().default(false) })
export function pushRoutes(app: Hono<any>, { db, push, fail, body, num, limit, sid }: { db: DB; push: Push; fail: (s: 400 | 404 | 409, m: string) => never; body: any; num: any; limit: (k: string, max?: number) => void; sid: (c: any) => string }) {
  const hello = async (u: User, s: Sub) => { const l = L(u.lang); return push.send(s, JSON.stringify({ title: 'Selaras', body: translate(l, 'Alert sudah hidup pada peranti ini.'), url: `/?org=${u.org_id}`, tag: 'uji' } satisfies Note)) }
  const sent = (r: string) => { if (r === 'gone') fail(400, 'Langganan peranti ini sudah tamat. Hidupkan alert semula.'); if (r !== 'ok') fail(400, 'Alert ujian tidak dapat dihantar sekarang. Cuba sebentar lagi.') }
  app.get('/api/push', async c => { const u = c.get('user'), [{ push: level }] = await db.q('SELECT push FROM users WHERE id=$1', [u.id]); return c.json({ key: (await push.keys()).pub, level, devices: await db.q('SELECT s.id,s.device,s.created_at,s.sent_at,s.session_hash=$2 here FROM push_subs s JOIN sessions e ON e.token_hash=s.session_hash AND e.expires_at>now() WHERE s.user_id=$1 ORDER BY 5 DESC,s.id DESC', [u.id, sid(c)]) }) })
  app.post('/api/push', async c => {
    const u = c.get('user'), b = await body(c, SUB) as z.infer<typeof SUB>; if (b.hello) limit('push:' + u.id, 20)
    // Peranti yang dimatikan dari tempat lain tidak boleh menyambung sendiri semula.
    if (b.hello) await db.q('UPDATE sessions SET push_off=false WHERE token_hash=$1', [sid(c)]); else if ((await db.q('SELECT 1 FROM sessions WHERE token_hash=$1 AND push_off', [sid(c)])).length) return c.json({ off: true })
    const s = await db.tx(async t => {
      await t.q('DELETE FROM push_subs WHERE (endpoint=$1 AND (user_id<>$2 OR session_hash<>$3)) OR (session_hash=$3 AND endpoint<>$1)', [b.endpoint, u.id, sid(c)])
      if (b.hello) await t.q(`UPDATE users SET push='important' WHERE id=$1 AND push='off'`, [u.id])
      return (await t.q(`INSERT INTO push_subs(session_hash,user_id,endpoint,p256dh,auth,device) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,device=excluded.device RETURNING *`, [sid(c), u.id, b.endpoint, b.keys.p256dh, b.keys.auth, b.device]))[0]
    })
    if (b.hello) sent(await hello(u, s as Sub)); return c.json({ id: s.id })
  })
  app.post('/api/push/test', async c => { const u = c.get('user'); limit('push:' + u.id, 20); const [s] = await db.q('SELECT * FROM push_subs WHERE session_hash=$1 AND user_id=$2', [sid(c), u.id]); if (!s) fail(404, 'Hidupkan alert pada peranti ini dahulu'); sent(await hello(u, s as Sub)); return c.json({ ok: true }) })
  app.patch('/api/push', async c => { const b = await body(c, z.object({ level: z.enum(['important', 'all', 'off']) })); await db.q('UPDATE users SET push=$1 WHERE id=$2', [b.level, c.get('user').id]); return c.json({ ok: true }) })
  app.delete('/api/push/:id', async c => { const [s] = await db.q('DELETE FROM push_subs WHERE id=$1 AND user_id=$2 RETURNING session_hash', [num(c), c.get('user').id]); if (!s) fail(404, 'Tidak dijumpai'); await db.q('UPDATE sessions SET push_off=true WHERE token_hash=$1', [s.session_hash]); return c.json({ ok: true }) })
}
