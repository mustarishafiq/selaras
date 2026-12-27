// Pengesahan dua langkah: app authenticator (TOTP, RFC 6238) dan kod pemulihan. Passkey sudah dua langkah dengan sendirinya.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Context, Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { z } from 'zod'
import type { DB } from './db.ts'
import type { User } from './app.ts'
import { lock, unlock } from './wa.ts'

const sha = (s: string) => createHash('sha256').update(s).digest('hex'), ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const base32 = (b: Buffer) => { let o = '', v = 0, n = 0; for (const x of b) { v = v << 8 | x; n += 8; while (n >= 5) { n -= 5; o += ABC[v >>> n & 31]; v &= (1 << n) - 1 } } return n ? o + ABC[v << 5 - n & 31] : o }
const raw = (s: string) => { const o: number[] = []; let v = 0, n = 0; for (const c of s) { v = v << 5 | ABC.indexOf(c); n += 5; if (n >= 8) { n -= 8; o.push(v >>> n & 255); v &= (1 << n) - 1 } } return Buffer.from(o) }
export function totp(secret: string, step: number) { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step)); const h = createHmac('sha1', raw(secret)).update(m).digest(), k = h[19] & 15; return String((h.readUInt32BE(k) & 0x7fffffff) % 1e6).padStart(6, '0') }
// Langkah yang padan, selepas langkah terakhir yang diguna supaya kod yang sama tidak boleh dipakai dua kali.
const match = (secret: string, code: string, after: number) => { const now = Math.floor(Date.now() / 30_000); for (const s of [now, now - 1, now + 1]) if (s > after && timingSafeEqual(Buffer.from(totp(secret, s)), Buffer.from(code))) return s; return null }
const fresh10 = () => Array.from({ length: 10 }, () => { const s = base32(randomBytes(7)).slice(0, 10).toLowerCase(); return s.slice(0, 5) + '-' + s.slice(5) })

export const NEED = 'Syarikat ini mewajibkan 2FA. Sediakan dahulu untuk teruskan.'
export const setupPath = (path: string) => /^\/api\/(auth\/.*|me|me\/(ways|two(\/.*)?|passkeys(\/.*)?|password))$/.test(path)
export const twoOn = async (db: DB, uid: number) => !!(await db.q('SELECT 1 FROM users WHERE id=$1 AND two_on IS NOT NULL', [uid])).length
export async function wipeTwo(t: DB, uid: number) { await t.q('UPDATE users SET two_on=NULL,two_secret=NULL,two_new=NULL,two_step=0 WHERE id=$1', [uid]); await t.q('DELETE FROM recovery WHERE user_id=$1', [uid]) }

async function check(db: DB, uid: number, input: string): Promise<'app' | 'code' | null> {
  const code = input.toLowerCase().replace(/[\s-]/g, '')
  return db.tx(async t => {
    const [u] = await t.q('SELECT two_secret,two_step FROM users WHERE id=$1 AND two_on IS NOT NULL FOR UPDATE', [uid]); if (!u) return null
    if (/^\d{6}$/.test(code)) { const s = match(unlock(u.two_secret), code, Number(u.two_step)); if (!s) return null; await t.q('UPDATE users SET two_step=$1 WHERE id=$2', [s, uid]); return 'app' }
    return (await t.q('DELETE FROM recovery WHERE user_id=$1 AND hash=$2 RETURNING 1', [uid, sha(uid + ':' + code)])).length ? 'code' : null
  })
}
const WRONG = 'Kod salah. Semak kod semasa dalam app anda.', codeIn = z.object({ code: z.string().trim().min(6, 'Masukkan kod').max(20) })

export function twoPublic(app: Hono<any>, { db, fail, body, limit, session }: any) {
  app.post('/api/auth/two', async c => {
    const b = await body(c, codeIn), h = sha(getCookie(c, 'f_dua') ?? '')
    const [t] = await db.q(`UPDATE tickets SET tries=tries+1 WHERE hash=$1 AND kind='dua' AND expires_at>now() AND tries<6 RETURNING data`, [h]); if (!t) fail(401, 'Masa sudah tamat atau terlalu banyak cubaan. Log masuk semula.')
    const { user, org, extra } = t.data; limit('dua:' + user, 20); const how = await check(db, user, b.code); if (!how) fail(400, WRONG)
    if (!(await db.q('DELETE FROM tickets WHERE hash=$1 RETURNING 1', [h])).length) fail(401, 'Masa sudah tamat atau terlalu banyak cubaan. Log masuk semula.'); deleteCookie(c, 'f_dua', { path: '/api' })
    if (how === 'code') await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link) SELECT $1,$2,'security','Kod pemulihan 2FA digunakan untuk log masuk. Baki: '||count(*),'/akaun' FROM recovery WHERE user_id=$2`, [org, user])
    return session(c, user, org, extra, true)
  })
}
export async function askTwo(db: DB, c: Context, user: number, org: number, extra: object) {
  const k = randomBytes(32).toString('base64url'); await db.q('DELETE FROM tickets WHERE expires_at<now()'); await db.q(`INSERT INTO tickets(hash,kind,data,expires_at) VALUES($1,'dua',$2,now()+interval '10 minutes')`, [sha(k), JSON.stringify({ user, org, extra })])
  setCookie(c, 'f_dua', k, { httpOnly: true, sameSite: 'Lax', path: '/api', maxAge: 600, secure: process.env.COOKIE_SECURE === '1' }); return c.json({ two: true })
}
export function twoRoutes(app: Hono<any>, { db, fail, body, num, admin, limit, fresh, recent, enrol }: any) {
  const me = (c: Context): User => c.get('user'), sid = (c: Context) => sha(getCookie(c, 'sid') ?? '')
  const codes = async (t: DB, uid: number) => { const l = fresh10(); await t.q('DELETE FROM recovery WHERE user_id=$1', [uid]); await t.q('INSERT INTO recovery(user_id,hash) SELECT $1,x FROM unnest($2::text[]) x', [uid, l.map(x => sha(uid + ':' + x.replace('-', '')))]); return l }
  app.get('/api/me/two', async c => { const u = me(c), [x] = await db.q('SELECT two_on,(SELECT count(*)::int FROM recovery WHERE user_id=$1) "left",(SELECT count(*)::int FROM passkeys WHERE user_id=$1) keys FROM users WHERE id=$1', [u.id]); return c.json({ on: x.two_on, left: x.left, keys: x.keys, fresh: await recent(c) }) })
  app.post('/api/me/two/setup', async c => {
    const u = me(c); await fresh(c); await enrol(c); const s = base32(randomBytes(20))
    if (!(await db.q('UPDATE users SET two_new=$1 WHERE id=$2 AND two_on IS NULL RETURNING 1', [lock(s), u.id])).length) fail(409, '2FA sudah hidup')
    return c.json({ secret: s, uri: `otpauth://totp/${encodeURIComponent('Selaras:' + u.email)}?secret=${s}&issuer=Selaras&algorithm=SHA1&digits=6&period=30` })
  })
  app.post('/api/me/two', async c => {
    const u = me(c), b = await body(c, z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Kod mesti 6 nombor') })); await fresh(c); await enrol(c); limit('dua:' + u.id, 20)
    return c.json({ codes: await db.tx(async (t: DB) => {
      const [x] = await t.q('SELECT two_new FROM users WHERE id=$1 AND two_on IS NULL FOR UPDATE', [u.id]), s = x?.two_new ? match(unlock(x.two_new), b.code, 0) : null; if (!s) fail(400, WRONG)
      await t.q('UPDATE users SET two_secret=two_new,two_new=NULL,two_on=now(),two_step=$1 WHERE id=$2', [s, u.id]); await t.q('UPDATE sessions SET strong=true WHERE token_hash=$1', [sid(c)]); await t.q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [u.id, sid(c)]); return codes(t, u.id)
    }) })
  })
  const prove = async (c: Context) => { const u = me(c), b = await body(c, codeIn); limit('dua:' + u.id, 20); if (!await check(db, u.id, b.code)) fail(400, WRONG); return u }
  app.post('/api/me/two/off', async c => { const u = await prove(c); await db.tx(async (t: DB) => { await wipeTwo(t, u.id); await t.q('UPDATE sessions SET strong=false WHERE user_id=$1', [u.id]) }); return c.json({ ok: true }) })
  app.post('/api/me/two/codes', async c => { const u = await prove(c); return c.json({ codes: await db.tx((t: DB) => codes(t, u.id)) }) })

  app.get('/api/org/security', async c => { const u = admin(c); return c.json({ need_two: (await db.q('SELECT need_two FROM orgs WHERE id=$1', [u.org_id]))[0].need_two, strong: u.strong, staff: await db.q('SELECT x.id,x.name,x.two_on IS NOT NULL app,EXISTS(SELECT 1 FROM passkeys k WHERE k.user_id=x.id) key FROM memberships m JOIN users x ON x.id=m.user_id WHERE m.org_id=$1 AND NOT m.guest ORDER BY x.name', [u.org_id]) }) })
  app.put('/api/org/security', async c => {
    const u = admin(c), b = await body(c, z.object({ need_two: z.boolean() })); if (b.need_two && !u.strong) fail(400, 'Hidupkan 2FA atau log masuk dengan passkey pada akaun anda dahulu.')
    await db.q('UPDATE orgs SET need_two=$1 WHERE id=$2', [b.need_two, u.org_id]); return c.json({ ok: true })
  })
  // Phone hilang: admin buang langkah kedua, dan orang itu sediakan semula selepas log masuk.
  app.delete('/api/members/:id/two', async c => {
    const u = admin(c), uid = num(c), ms = await db.q('SELECT org_id FROM memberships WHERE user_id=$1', [uid]); if (!ms.some((m: any) => m.org_id === u.org_id)) fail(404, 'Tidak dijumpai')
    if (uid === u.id) fail(400, 'Matikan 2FA anda sendiri di halaman Akaun.'); if (ms.length > 1) fail(409, 'Orang ini juga ahli syarikat lain, jadi dia perlu guna kod pemulihan sendiri.')
    await db.tx(async (t: DB) => { await wipeTwo(t, uid); await t.q('DELETE FROM passkeys WHERE user_id=$1', [uid]); await t.q('DELETE FROM sessions WHERE user_id=$1', [uid]); await t.q(`INSERT INTO notifications(org_id,user_id,kind,text,link) VALUES($1,$2,'security',$3,'/akaun')`, [u.org_id, uid, `${u.name} buang 2FA dan passkey akaun anda. Sediakan semula di halaman Akaun.`]) }); return c.json({ ok: true })
  })
}
