// Log masuk tanpa password: Google, passkey dan PIN email.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import type { Context, Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server'
import { z } from 'zod'
import { seat } from './billing.ts'
import { audit } from './audit.ts'
import { wipeTwo } from './two.ts'
import type { DB } from './db.ts'
import type { Mailer } from './mail.ts'

export type Google = { id: string; secret: string; authUrl?: string; exchange?: (form: URLSearchParams) => Promise<any> }
export const googleEnv = (e = process.env): Google | undefined => {
  if (!e.GOOGLE_CLIENT_ID && !e.GOOGLE_CLIENT_SECRET) return
  if (!e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET || !e.APP_URL) throw new Error('Log masuk Google memerlukan GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET dan APP_URL. Lihat .env.example.')
  return { id: e.GOOGLE_CLIENT_ID, secret: e.GOOGLE_CLIENT_SECRET }
}
type Kit = {
  db: DB; mail?: Mailer; google?: Google; url?: string
  fail: (s: 400 | 401 | 403 | 404 | 409 | 429, m: string) => never; body: <T extends z.ZodType>(c: Context, s: T) => Promise<z.infer<T>>
  limit: (k: string, max?: number) => void; login: (c: Context, uid: number, org: number, extra?: object, strong?: boolean) => Promise<Response>
  invite: (q: DB, token: string) => Promise<any>; name: z.ZodType<string>; email: z.ZodType<string>
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const b64 = (n = 32) => randomBytes(n).toString('base64url')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const lang = z.enum(['ms', 'en']).optional()

// Bukti pertama bahawa pemilik email ini memang dia. Kalau akaun dibuka tanpa pengesahan email, orang lain mungkin
// yang membukanya, jadi semua cara masuk lama dibuang dahulu.
export async function proven(t: DB, uid: number) {
  if (!(await t.q('UPDATE users SET verified_at=now() WHERE id=$1 AND verified_at IS NULL RETURNING id', [uid])).length) return false
  const old = [await t.q('DELETE FROM passkeys WHERE user_id=$1 RETURNING 1', [uid]), await t.q('DELETE FROM identities WHERE user_id=$1 RETURNING 1', [uid]), await t.q('SELECT 1 FROM users WHERE id=$1 AND password_hash IS NOT NULL', [uid])]
  await t.q('DELETE FROM sessions WHERE user_id=$1', [uid]); await t.q('DELETE FROM resets WHERE user_id=$1', [uid]); await t.q('UPDATE users SET password_hash=NULL WHERE id=$1', [uid]); await wipeTwo(t, uid)
  return old.some(x => x.length > 0)
}
export async function settle(t: DB, kit: Pick<Kit, 'invite' | 'fail'>, uid: number, email: string, token?: string | null): Promise<number> {
  if (!token) {
    const [m] = await t.q('SELECT org_id FROM memberships WHERE user_id=$1 ORDER BY org_id LIMIT 1', [uid])
    return m ? m.org_id : kit.fail(403, 'Akaun ini tidak lagi dalam mana-mana syarikat')
  }
  const i = await kit.invite(t, token)
  if (i.email !== email) kit.fail(403, 'Jemputan ini untuk email lain. Guna email yang dijemput.')
  if (!(await t.q('UPDATE invites SET used_at=now() WHERE id=$1 AND used_at IS NULL RETURNING id', [i.id])).length) kit.fail(409, 'Jemputan sudah digunakan')
  if (!i.guest) await seat(t, i.org_id, uid, kit.fail)
  await t.q('INSERT INTO memberships(org_id,user_id,role,guest) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [i.org_id, uid, i.role, i.guest])
  if (i.guest && i.project_id) await t.q('INSERT INTO project_members VALUES($1,$2) ON CONFLICT DO NOTHING', [i.project_id, uid])
  await audit(t, { id: uid, org_id: i.org_id }, 'akses', i.guest ? 'terima jemputan sebagai tetamu' : 'sertai syarikat')
  return i.org_id
}
export type NewUser = { email: string; name: string; workspace?: string; invite?: string | null; hash?: string | null; verified?: boolean; handle?: string }
export async function makeUser(t: DB, kit: Pick<Kit, 'invite' | 'fail'>, b: NewUser) {
  if ((await t.q('SELECT 1 FROM users WHERE email=$1', [b.email])).length) kit.fail(409, 'Email ini sudah ada akaun. Log masuk dahulu.')
  const [u] = await t.q('INSERT INTO users(email,name,password_hash,verified_at,handle) VALUES($1,$2,$3,CASE WHEN $4 THEN now() END,$5) RETURNING id', [b.email, b.name, b.hash ?? null, !!b.verified, b.handle ?? randomUUID()])
  if (b.invite) return { u: u.id as number, o: await settle(t, kit, u.id, b.email, b.invite) }
  const [o] = await t.q('INSERT INTO orgs(name) VALUES($1) RETURNING id', [b.workspace ?? kit.fail(400, 'Nama syarikat wajib diisi')])
  await t.q(`INSERT INTO memberships VALUES($1,$2,'admin')`, [o.id, u.id])
  return { u: u.id as number, o: o.id as number }
}

export function authRoutes(app: Hono<any>, kit: Kit) {
  const { db, mail, google, fail, body, limit, login, name, email } = kit, base = (kit.url ?? '').replace(/\/+$/, '')
  const secure = process.env.COOKIE_SECURE === '1', invite = z.string().max(100).optional()

  // Setiap langkah sementara disimpan sebagai tiket sekali guna, terikat pada browser melalui cookie.
  const open = async (c: Context, kind: string, data: object, mins: number, token = b64()) => {
    await db.q('DELETE FROM tickets WHERE expires_at<now()')
    await db.q('INSERT INTO tickets(hash,kind,data,expires_at) VALUES($1,$2,$3,now()+make_interval(mins=>$4::int))', [sha(token), kind, JSON.stringify(data), mins])
    setCookie(c, 'f_' + kind, token, { httpOnly: true, sameSite: 'Lax', path: '/api', maxAge: mins * 60, secure })
  }
  const LATE = 'Masa sudah tamat. Mula semula.'
  const take = async (q: DB, c: Context, kind: string) => {
    const [t] = await q.q('DELETE FROM tickets WHERE hash=$1 AND kind=$2 AND expires_at>now() RETURNING data', [sha(getCookie(c, 'f_' + kind) ?? ''), kind])
    return t ? (deleteCookie(c, 'f_' + kind, { path: '/api' }), t.data) : fail(400, LATE)
  }

  // ---- Orang yang sudah buktikan email: masuk, sertai, atau teruskan pendaftaran.
  type Who = { email: string; name?: string; sub?: string; sure: boolean }
  const arrive = (who: Who, b: { invite?: string | null; name?: string; workspace?: string }) => db.tx(async t => {
    let [u] = who.sub ? await t.q(`SELECT u.* FROM identities i JOIN users u ON u.id=i.user_id WHERE i.provider='google' AND i.subject=$1`, [who.sub]) : []
    if (u) return { u: u.id as number, o: await settle(t, kit, u.id, u.email, b.invite), cleared: false }
    ;[u] = await t.q('SELECT * FROM users WHERE email=$1', [who.email])
    if (u) {
      if (!who.sure) fail(409, 'google_sambung')
      const cleared = await proven(t, u.id)
      if (who.sub && !(await t.q(`INSERT INTO identities(provider,subject,user_id,email) VALUES('google',$1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1`, [who.sub, u.id, who.email])).length) fail(409, 'google_lain')
      return { u: u.id as number, o: await settle(t, kit, u.id, u.email, b.invite), cleared }
    }
    if (!b.name || (!b.workspace && !b.invite)) return { join: { ...who, invite: b.invite ?? null } }
    const r = await makeUser(t, kit, { email: who.email, name: b.name, workspace: b.workspace, invite: b.invite, verified: who.sure })
    if (who.sub) await t.q(`INSERT INTO identities(provider,subject,user_id,email) VALUES('google',$1,$2,$3)`, [who.sub, r.u, who.email])
    return { ...r, cleared: false }
  })
  app.get('/api/auth/join', async c => {
    const [t] = await db.q(`SELECT data FROM tickets WHERE hash=$1 AND kind='join' AND expires_at>now()`, [sha(getCookie(c, 'f_join') ?? '')]); if (!t) fail(404, LATE)
    return c.json({ email: t.data.email, name: t.data.name ?? '', org_name: t.data.invite ? (await kit.invite(db, t.data.invite)).org_name : null })
  })
  app.post('/api/auth/join', async c => {
    const b = await body(c, z.object({ name, workspace: name.optional() }))
    const r = await db.tx(async t => {
      const d = await take(t, c, 'join'), r = await makeUser(t, kit, { email: d.email, name: b.name, workspace: b.workspace, invite: d.invite, verified: d.sure })
      if (d.sub) await t.q(`INSERT INTO identities(provider,subject,user_id,email) VALUES('google',$1,$2,$3)`, [d.sub, r.u, d.email])
      return r
    })
    return login(c, r.u, r.o)
  })

  // ---- PIN email
  app.post('/api/auth/pin', async c => {
    const b = await body(c, z.object({ email, lang })); if (!mail?.on) fail(400, 'PIN email belum tersedia pada sistem ini.')
    limit('pin:' + b.email, 5)
    const pin = String(randomInt(1e6)).padStart(6, '0'), token = b64(), [u] = await db.q('SELECT lang FROM users WHERE email=$1', [b.email])
    // PIN dicampur dengan token browser, jadi salinan database sahaja tidak cukup untuk meneka PIN.
    await open(c, 'pin', { email: b.email, pin: sha(token + pin) }, 10, token)
    try { await mail!.pin(b.email, u?.lang ?? b.lang ?? null, pin) } catch (e: any) { console.error('PIN not sent:', e.code ?? e.message); fail(400, 'Email tak dapat dihantar. Cuba lagi sebentar.') }
    return c.json({ ok: true }) // Jawapan sama untuk akaun yang wujud atau tidak.
  })
  app.post('/api/auth/pin/verify', async c => {
    const b = await body(c, z.object({ pin: z.string().regex(/^\d{6}$/, 'PIN mesti 6 nombor'), invite, name: name.optional(), workspace: name.optional() })), token = getCookie(c, 'f_pin') ?? ''
    const [t] = await db.q(`UPDATE tickets SET tries=tries+1 WHERE hash=$1 AND kind='pin' AND expires_at>now() AND tries<5 RETURNING data`, [sha(token)])
    if (!t) fail(400, 'PIN tamat tempoh atau terlalu banyak cubaan. Minta PIN baru.')
    if (!same(t.data.pin, sha(token + b.pin))) fail(400, 'PIN salah. Semak semula email anda.')
    const d = await take(db, c, 'pin'), r = await arrive({ email: d.email, sure: true }, b)
    if ('join' in r) { await open(c, 'join', r.join!, 30); return c.json({ join: true }) }
    return login(c, r.u!, r.o!, { cleared: r.cleared })
  })

  // ---- Google (OpenID Connect, authorization code + PKCE)
  const back = base + '/api/auth/google/callback'
  const startGoogle = async (c: Context, d: { user?: number; invite?: string }) => {
    if (!google || !base) return fail(400, 'Log masuk Google belum disediakan pada sistem ini.')
    const state = b64(), nonce = b64(), verifier = b64(48)
    await open(c, 'google', { state: sha(state), nonce, verifier, ...d }, 10)
    return c.json({ url: (google.authUrl ?? 'https://accounts.google.com/o/oauth2/v2/auth') + '?' + new URLSearchParams({ client_id: google.id, redirect_uri: back, response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' }) })
  }
  const exchange = google?.exchange ?? (async (form: URLSearchParams) => {
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: form, signal: AbortSignal.timeout(10_000) })
    if (!r.ok) throw new Error('token ' + r.status); return r.json()
  })
  app.post('/api/auth/google', async c => startGoogle(c, await body(c, z.object({ invite }))))
  app.get('/api/auth/google/callback', async c => {
    let d: any
    try {
      d = await take(db, c, 'google')
      if (!same(d.state, sha(c.req.query('state') ?? ''))) fail(400, 'google_gagal')
      const code = c.req.query('code'); if (!code) return c.redirect((d.user ? '/akaun' : d.invite ? '/jemputan/' + d.invite : '/') + '?ralat=google_batal')
      const tok = await exchange(new URLSearchParams({ client_id: google!.id, client_secret: google!.secret, code, code_verifier: d.verifier, grant_type: 'authorization_code', redirect_uri: back }))
      // Token diterima terus daripada Google melalui TLS, jadi tuntutannya sahaja yang disemak (OpenID Connect Core 3.1.3.7).
      const k = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString())
      if (!['https://accounts.google.com', 'accounts.google.com'].includes(k.iss) || k.aud !== google!.id || !(k.exp * 1000 > Date.now()) || !same(String(k.nonce ?? ''), d.nonce) || !k.sub) fail(400, 'google_gagal')
      const mailbox = z.email().safeParse(String(k.email ?? '').trim().toLowerCase()); if (!mailbox.success || k.email_verified !== true) return fail(400, 'google_email')
      if (d.user) {
        const [s] = await db.q('SELECT u.email,u.lang FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.user_id=$2 AND s.expires_at>now()', [sha(getCookie(c, 'sid') ?? ''), d.user]); if (!s) fail(400, 'google_gagal')
        if (!(await db.q(`INSERT INTO identities(provider,subject,user_id,email) VALUES('google',$1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1`, [k.sub, d.user, mailbox.data])).length) fail(409, 'google_lain')
        await mail?.method(db, s.email, s.lang, 'Google'); return c.redirect('/akaun?ok=google')
      }
      // Google hanya berkuasa atas alamat gmail.com dan domain Workspace. Alamat lain mungkin sudah bertukar tangan.
      const r = await arrive({ email: mailbox.data, name: String(k.name ?? '').trim().slice(0, 80), sub: String(k.sub), sure: mailbox.data.endsWith('@gmail.com') || !!k.hd }, { invite: d.invite })
      if ('join' in r) { await open(c, 'join', r.join!, 30); return c.redirect('/daftar') }
      const j: any = await (await login(c, r.u!, r.o!)).json(); if (j.two) return c.redirect('/dua-langkah'); return c.redirect(r.cleared ? '/akaun?ok=bersih' : '/')
    } catch (e: any) {
      const code = e instanceof HTTPException ? /^google_/.test(e.message) ? e.message : e.status === 403 || e.status === 404 || e.status === 409 ? 'jemputan' : 'google_gagal' : 'google_gagal'
      if (!(e instanceof HTTPException)) console.error('Google sign-in failed:', e.message)
      return c.redirect((d?.user ? '/akaun' : d?.invite ? '/jemputan/' + d.invite : '/') + '?ralat=' + code)
    }
  })

  // ---- Passkey
  const site = (c: Context) => {
    const o = base || c.req.header('origin') || new URL(c.req.url).origin
    try { const u = new URL(o); return base || u.hostname === 'localhost' ? { origin: u.origin, id: u.hostname } : null } catch { return null }
  }
  const need = (c: Context) => site(c) ?? fail(400, 'Passkey memerlukan APP_URL pada server.')
  const newKey = async (c: Context, u: { handle: string; email: string; name: string }, have: string[] = []) => {
    const s = need(c)
    return generateRegistrationOptions({ rpName: 'Selaras', rpID: s.id, userName: u.email, userDisplayName: u.name, userID: new TextEncoder().encode(u.handle), attestationType: 'none', excludeCredentials: have.map(id => ({ id })), authenticatorSelection: { residentKey: 'required', userVerification: 'required' } })
  }
  const BAD = 'Passkey tak dapat disahkan. Cuba sekali lagi.'
  const checkNew = async (c: Context, response: any, challenge: string) => {
    const s = need(c), r = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: s.origin, expectedRPID: s.id, requireUserVerification: true }).catch(() => null)
    return r?.verified ? r.registrationInfo.credential : fail(400, BAD)
  }
  const label = (c: Context) => { const a = c.req.header('user-agent') ?? ''; return /iPhone|iPad/.test(a) ? 'iPhone / iPad' : /Android/.test(a) ? 'Android' : /Mac OS/.test(a) ? 'Mac' : /Windows/.test(a) ? 'Windows' : /Linux/.test(a) ? 'Linux' : 'Passkey' }
  const keep = async (q: DB, c: Context, uid: number, k: any) => {
    if (!(await q.q('INSERT INTO passkeys(id,user_id,public_key,counter,transports,name) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING 1', [k.id, uid, Buffer.from(k.publicKey).toString('base64url'), k.counter, JSON.stringify(k.transports ?? []), label(c)])).length) fail(409, 'Passkey ini sudah didaftarkan')
  }
  const response = z.looseObject({ id: z.string().max(2000), response: z.looseObject({}) })
  app.get('/api/auth/options', c => c.json({ mail: !!mail?.on, google: !!google && !!base, passkey: !!site(c) }))
  app.post('/api/auth/passkey/options', async c => {
    const o = await generateAuthenticationOptions({ rpID: need(c).id, userVerification: 'required' })
    await open(c, 'masuk', { challenge: o.challenge }, 5); return c.json(o)
  })
  app.post('/api/auth/passkey', async c => {
    const b = await body(c, z.object({ response, invite })), d = await take(db, c, 'masuk'), s = need(c)
    const [k] = await db.q('SELECT k.*,u.email FROM passkeys k JOIN users u ON u.id=k.user_id WHERE k.id=$1', [b.response.id]); if (!k) fail(401, 'Passkey ini tidak dikenali. Ia mungkin sudah dibuang.')
    const r = await verifyAuthenticationResponse({ response: b.response as any, expectedChallenge: d.challenge, expectedOrigin: s.origin, expectedRPID: s.id, requireUserVerification: true, credential: { id: k.id, publicKey: new Uint8Array(Buffer.from(k.public_key, 'base64url')), counter: Number(k.counter), transports: k.transports } }).catch(() => null)
    if (!r?.verified) return fail(401, BAD)
    const o = await db.tx(async t => { await t.q('UPDATE passkeys SET counter=$1,used_at=now() WHERE id=$2', [r.authenticationInfo.newCounter, k.id]); return settle(t, kit, k.user_id, k.email, b.invite) })
    return login(c, k.user_id, o, {}, true)
  })
  app.post('/api/auth/passkey/signup/options', async c => {
    const b = await body(c, z.object({ name, email: email.optional(), workspace: name.optional(), invite })), mailbox = b.invite ? (await kit.invite(db, b.invite)).email : b.email ?? fail(400, 'Email tidak sah')
    if (!b.invite && !b.workspace) fail(400, 'Nama syarikat wajib diisi')
    if ((await db.q('SELECT 1 FROM users WHERE email=$1', [mailbox])).length) fail(409, 'Email ini sudah ada akaun. Log masuk dahulu.')
    const handle = randomUUID(), o = await newKey(c, { handle, email: mailbox, name: b.name })
    await open(c, 'daftar', { ...b, email: mailbox, handle, challenge: o.challenge }, 5); return c.json(o)
  })
  app.post('/api/auth/passkey/signup', async c => {
    const b = await body(c, z.object({ response })), d = await take(db, c, 'daftar'), k = await checkNew(c, b.response, d.challenge)
    const r = await db.tx(async t => { const r = await makeUser(t, kit, d); await keep(t, c, r.u, k); return r })
    return login(c, r.u, r.o, {}, true)
  })

  // ---- Selepas log masuk. Didaftarkan selepas semakan sesi.
  return () => {
    // Cara masuk baru kekal walaupun sesi dibuang, jadi ia hanya boleh ditambah sejurus selepas log masuk.
    const recent = async (c: Context) => (await db.q(`SELECT 1 FROM sessions WHERE token_hash=$1 AND created_at>now()-interval '15 minutes'`, [sha(getCookie(c, 'sid') ?? '')])).length > 0
    const fresh = async (c: Context) => { if (!await recent(c)) fail(403, 'Log masuk semula dahulu untuk ubah cara log masuk.') }
    // Sesi yang hanya melepasi satu langkah tidak boleh menukar langkah kedua yang sudah ada, kalau mana-mana syarikat orang ini mewajibkannya.
    const enrol = async (c: Context) => { const u = c.get('user'); if (!u.strong && (await db.q('SELECT 1 FROM memberships m JOIN orgs o ON o.id=m.org_id WHERE m.user_id=$1 AND o.need_two AND NOT m.guest AND EXISTS(SELECT 1 FROM passkeys WHERE user_id=$1)', [u.id])).length) fail(403, 'Log masuk dengan passkey anda dahulu.') }
    const ways = async (q: DB, uid: number) => {
      const [u] = await q.q('SELECT password_hash IS NOT NULL has FROM users WHERE id=$1', [uid]), [g] = await q.q(`SELECT email FROM identities WHERE user_id=$1 AND provider='google'`, [uid])
      const keys = await q.q('SELECT id,name,created_at,used_at FROM passkeys WHERE user_id=$1 ORDER BY created_at', [uid])
      return { password: u.has as boolean, google: g ? g.email as string : null, passkeys: keys, pin: !!mail?.on }
    }
    const guard = async (q: DB, uid: number) => { await q.q('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [uid]); const w = await ways(q, uid); if (+w.password + +!!w.google + w.passkeys.length + +w.pin < 2) fail(400, 'Ini satu-satunya cara anda log masuk. Tambah cara lain dahulu.') }
    app.get('/api/me/ways', async c => c.json({ ...await ways(db, c.get('user').id), fresh: await recent(c) }))
    app.post('/api/me/google', async c => { await fresh(c); return startGoogle(c, { user: c.get('user').id }) })
    app.delete('/api/me/google', async c => { const u = c.get('user'); await fresh(c); await db.tx(async t => { await guard(t, u.id); await t.q(`DELETE FROM identities WHERE user_id=$1 AND provider='google'`, [u.id]) }); return c.json({ ok: true }) })
    app.post('/api/me/passkeys/options', async c => {
      const u = c.get('user'); await fresh(c); await enrol(c)
      const [x] = await db.q('SELECT handle FROM users WHERE id=$1', [u.id]), have = await db.q('SELECT id FROM passkeys WHERE user_id=$1', [u.id]); if (have.length >= 20) fail(400, 'Had 20 passkey. Buang yang lama dahulu.')
      const o = await newKey(c, { handle: x.handle, email: u.email, name: u.name }, have.map(k => k.id))
      await open(c, 'tambah', { challenge: o.challenge, user: u.id }, 5); return c.json(o)
    })
    app.post('/api/me/passkeys', async c => {
      const u = c.get('user'), b = await body(c, z.object({ response })), d = await take(db, c, 'tambah'); if (d.user !== u.id) fail(400, BAD)
      await keep(db, c, u.id, await checkNew(c, b.response, d.challenge)); await db.q('UPDATE sessions SET strong=true WHERE token_hash=$1', [sha(getCookie(c, 'sid') ?? '')]); await mail?.method(db, u.email, u.lang ?? null, 'Passkey'); return c.json({ ok: true })
    })
    app.delete('/api/me/passkeys/:id', async c => {
      const u = c.get('user'); await fresh(c); await enrol(c)
      await db.tx(async t => { await guard(t, u.id); if (!(await t.q('DELETE FROM passkeys WHERE id=$1 AND user_id=$2 RETURNING 1', [c.req.param('id'), u.id])).length) fail(404, 'Tidak dijumpai') }); return c.json({ ok: true })
    })
    return { fresh, recent, enrol }
  }
}
