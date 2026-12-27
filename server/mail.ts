import { createTransport } from 'nodemailer'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import type { Hono } from 'hono'
import { z } from 'zod'
import { TZ, type DB } from './db.ts'
import { noticeAccess, type User } from './app.ts'
import { lock, unlock, WaError } from './wa.ts'
import { serverText, translate, type Lang } from '../shared/i18n.ts'

export type Mail = { to: string; subject: string; text: string; html: string }
export type Sender = (m: Mail) => Promise<unknown>
// Alert yang perlu tindakan. Yang lain (komen, siap, ringkasan) hanya dihantar kalau orang itu pilih "semua".
export const URGENT = ['assigned', 'mention', 'approval', 'decision', 'blocked', 'auto', 'ready', 'request', 'due_soon', 'overdue', 'escalate', 'security', 'wa', 'tg', 'mail', 'hook', 'key', 'bill']
const WAIT = 3, GAP = 15, OPEN = 7, CLOSE = 22 // minit, minit, jam

// Tiada email atau WhatsApp pada waktu malam.
export const quiet = (now: Date) => { const h = +new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(now); return h < OPEN || h >= CLOSE }

export function smtp(): { send: Sender; url: string } | null {
  const { SMTP_URL, MAIL_FROM, APP_URL } = process.env
  if (!SMTP_URL) return null
  if (!MAIL_FROM || !APP_URL) throw new Error('SMTP_URL memerlukan MAIL_FROM dan APP_URL. Lihat .env.example.')
  const t = createTransport({ url: SMTP_URL, connectionTimeout: 15_000, socketTimeout: 30_000 } as any)
  return { send: m => t.sendMail({ from: MAIL_FROM, ...m }), url: APP_URL }
}
// SMTP milik syarikat. Alamat dalaman ditolak supaya borang ini tidak boleh digunakan untuk mengintai rangkaian server.
export type Smtp = { host: string; port: number; login: string; secret: string; sender: string; sender_name: string }
export type Dial = (c: Smtp) => Promise<{ verify: () => Promise<unknown>; send: Sender }>
const inside = new BlockList(); for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) inside.addSubnet(a, n, 'ipv4')
export const isPublic = (ip: string): boolean => { const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip; return isIP(v4) === 4 ? !inside.check(v4, 'ipv4') : /^[23]/.test(ip) && !/^(2002|2001:0{0,4}:|64:ff9b)/i.test(ip) }
export const dial: Dial = async c => {
  const all = await lookup(c.host, { all: true }).catch(() => []); if (!all.length) throw new WaError('later', 'Server email ini tidak dijumpai')
  if (process.env.ALLOW_PRIVATE_SMTP !== '1' && !all.every(a => isPublic(a.address))) throw new WaError('off', 'Server email ini berada dalam rangkaian dalaman dan tidak dibenarkan')
  // Sambung ke alamat yang sudah disemak, tetapi sijil tetap disahkan dengan nama asal.
  const ip = (all.find(a => a.family === 4) ?? all[0]).address, t = createTransport({ host: ip, port: c.port, secure: c.port === 465, requireTLS: c.port !== 465, auth: { user: c.login, pass: c.secret }, tls: { servername: isIP(c.host) ? undefined : c.host }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 } as any)
  return { verify: () => t.verify(), send: m => t.sendMail({ from: { name: c.sender_name, address: c.sender }, ...m }) }
}
export const mailError = (e: any) => e instanceof WaError ? e : e?.code === 'EAUTH' || e?.responseCode === 535 ? new WaError('off', 'Server email menolak nama pengguna atau password.') : e?.code === 'ETLS' || /certificate|self.signed/i.test(String(e?.message)) ? new WaError('off', 'Sambungan selamat ke server email gagal. Semak alamat dan port.') : e?.responseCode === 550 && e?.command === 'MAIL FROM' || e?.responseCode === 553 ? new WaError('off', 'Server email tidak benarkan alamat penghantar ini.') : e?.responseCode >= 500 ? new WaError('no', 'Server email menolak mesej ini') : new WaError('later', 'Server email tidak dapat dihubungi. Semak alamat dan port.')

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const line = (s: string) => s.replace(/\s+/g, ' ').trim()

export function createMail(db: DB, send: Sender | null, base = '', call: Dial = dial) {
  const url = base.replace(/\/+$/, '')
  type Body = { subject: string; intro: string; rows?: { text: string; href: string }[]; button?: { text: string; href: string }; foot: string; link?: { text: string; href: string } }
  const render = (lang: Lang, to: string, b: Body): Mail => ({
    to, subject: line(b.subject).slice(0, 180),
    text: [b.intro, ...(b.rows ?? []).map(r => `- ${line(r.text)}\n  ${r.href}`), b.button && `${b.button.text}: ${b.button.href}`, b.foot, b.link && `${b.link.text}: ${b.link.href}`].filter(Boolean).join('\n\n'),
    html: `<!doctype html><html lang="${lang}"><meta name="viewport" content="width=device-width"><body style="margin:0;background:#F3F7FB;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#12213A"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:#00695C;color:#fff;padding:18px 24px;font-size:20px;font-weight:700">Selaras<div style="margin-top:12px;font-size:0;line-height:0">${['#FFC21A', '#4DA79C', '#4DA79C', '#FF8A6B', '#4DA79C', '#FFC21A', '#4DA79C'].map(c => `<span style="display:inline-block;width:26px;height:8px;border-radius:3px;margin-right:6px;background:${c}"></span>`).join('')}</div></td></tr>
<tr><td style="padding:24px;font-size:16px;line-height:1.5"><p style="margin:0 0 16px">${esc(b.intro)}</p>${(b.rows ?? []).map(r => `<a href="${esc(r.href)}" style="display:block;padding:12px 14px;margin:0 0 8px;background:#F3F7FB;border-radius:8px;color:#12213A;text-decoration:none">${esc(r.text)}</a>`).join('')}${b.button ? `<p style="margin:20px 0 0"><a href="${esc(b.button.href)}" style="display:inline-block;background:#007F6D;color:#fff;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:9px">${esc(b.button.text)}</a></p>` : ''}</td></tr>
<tr><td style="padding:16px 24px 22px;border-top:1px solid #D5DFEA;font-size:13px;color:#54637A">${esc(b.foot)}${b.link ? ` <a href="${esc(b.link.href)}" style="color:#007F6D">${esc(b.link.text)}</a>` : ''}</td></tr></table></td></tr></table></body></html>`,
  })
  const queue = (q: DB, m: Mail, hours = 24, org: number | null = null) => q.q(`INSERT INTO outbox(recipient,subject,body,html,expires_at,org_id) VALUES($1,$2,$3,$4,now()+make_interval(hours=>$5::int),$6)`, [m.to, m.subject, m.text, m.html, hours, org])
  // Alert dan jemputan guna email syarikat kalau ada. PIN, reset dan keselamatan akaun sentiasa guna email server.
  const own = async (org: number) => (await db.q('SELECT * FROM mail_config WHERE org_id=$1 AND error IS NULL', [org]))[0] as Smtp | undefined
  const open = async (c: Smtp) => call({ ...c, secret: unlock(c.secret) })
  const broken = async (org: number, why: string) => { if ((await db.q('UPDATE mail_config SET error=$2 WHERE org_id=$1 AND error IS NULL RETURNING 1', [org, why])).length) await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link) SELECT org_id,user_id,'mail','Alert email terhenti: '||$2::text,'/syarikat/email' FROM memberships WHERE org_id=$1 AND role='admin'`, [org, why]) }
  const L = (l?: string | null): Lang => l === 'ms' ? 'ms' : 'en'

  // Gabungkan alert setiap orang menjadi satu email. Yang sudah dibaca dalam sistem tidak dihantar.
  async function collect(now: Date) {
    if (quiet(now)) return
    const due = `n.mailed_at IS NULL AND (n.kind='bill' OR EXISTS(SELECT 1 FROM orgs h WHERE h.id=n.org_id AND h.held_at IS NULL)) AND n.read_at IS NULL AND n.created_at>$1::timestamptz-interval '24 hours' AND (${!!send} OR EXISTS(SELECT 1 FROM mail_config c WHERE c.org_id=n.org_id AND c.error IS NULL)) AND (u.mail='all' OR (u.mail='important' AND n.kind=ANY($2::text[])))`
    const groups = await db.q(`SELECT u.id,u.name,u.email,u.lang,m.role,o.id org_id,o.name org_name FROM notifications n JOIN users u ON u.id=n.user_id JOIN orgs o ON o.id=n.org_id JOIN memberships m ON m.org_id=o.id AND m.user_id=u.id
      WHERE ${due} AND (u.mailed_at IS NULL OR u.mailed_at<=$1::timestamptz-interval '${GAP} minutes') GROUP BY u.id,m.role,o.id HAVING min(n.created_at)<=$1::timestamptz-interval '${WAIT} minutes'`, [now.toISOString(), URGENT])
    for (const u of groups as (User & { lang: string | null })[]) await db.tx(async t => {
      const got = await t.q(`UPDATE notifications n SET mailed_at=$1::timestamptz FROM users u WHERE u.id=n.user_id AND n.user_id=$3 AND n.org_id=$4 AND ${due} RETURNING n.id`, [now.toISOString(), URGENT, u.id, u.org_id])
      const { sql, open } = noticeAccess(u, '$1')
      const ns = await t.q(`SELECT n.id,n.text,n.item_id,${open} openable FROM notifications n LEFT JOIN items i ON i.id=n.item_id LEFT JOIN projects p ON p.id=i.project_id WHERE n.user_id=$1 AND n.id=ANY($2::int[]) AND ${sql} ORDER BY n.id`, [u.id, got.map(x => x.id)])
      if (!ns.length) return
      await t.q('UPDATE users SET mailed_at=$1 WHERE id=$2', [now.toISOString(), u.id])
      const l = L(u.lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a), text = (n: any) => serverText(l, n.text), home = `${url}/?org=${u.org_id}`
      await queue(t, render(l, u.email, {
        subject: ns.length === 1 ? text(ns[0]) : tr('{0} alert baru di Selaras', ns.length), intro: ns.length === 1 ? tr('Ada satu alert untuk anda di {0}.', u.org_name) : tr('Ada {0} alert untuk anda di {1}.', ns.length, u.org_name),
        rows: ns.slice(0, 10).map(n => ({ text: text(n), href: n.openable ? `${home}&kerja=${n.item_id}` : n.item_id ? `${url}/permohonan?org=${u.org_id}` : home })),
        button: ns.length > 10 ? { text: tr('Lihat {0} lagi', ns.length - 10), href: home } : undefined, foot: tr('Anda terima email ini kerana alert email dihidupkan.'), link: { text: tr('Ubah tetapan email'), href: `${url}/akaun` },
      }), 24, u.org_id)
    })
  }
  async function deliver() {
    await db.q('DELETE FROM outbox WHERE expires_at<now() OR attempts>=6')
    for (let k = 0; k < 50; k++) {
      // Tuntut satu baris dahulu supaya dua server tak hantar email yang sama.
      const [m] = await db.q(`UPDATE outbox SET attempts=attempts+1,next_at=now()+make_interval(mins=>(2^attempts)::int) WHERE id=(SELECT b.id FROM outbox b WHERE b.next_at<=now() AND b.attempts<6 AND (${!!send} OR EXISTS(SELECT 1 FROM mail_config c WHERE c.org_id=b.org_id AND c.error IS NULL)) ORDER BY b.id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`)
      if (!m) return
      const c = m.org_id ? await own(m.org_id) : undefined, x = { to: m.recipient, subject: m.subject, text: m.body, html: m.html }
      try { if (c) { await (await open(c)).send(x); await db.q('UPDATE mail_config SET sent_at=now() WHERE org_id=$1', [m.org_id]) } else await send!(x) } catch (e: any) {
        console.error(`Email #${m.id} failed (attempt ${m.attempts}): ${e.code ?? e.message}`)
        // Email syarikat rosak: beritahu admin, dan cuba semula melalui email server kalau ada.
        if (c) { const w = mailError(e); if (w.how === 'off') { await broken(m.org_id, w.message); await db.q('UPDATE outbox SET next_at=now(),attempts=0 WHERE id=$1', [m.id]) } }
        continue
      }
      await db.q('DELETE FROM outbox WHERE id=$1', [m.id])
    }
  }
  let busy = false
  return {
    on: !!send, url, own, open, broken,
    async tick(now = new Date()) { if (!url || busy) return; if (!send && !(await db.q('SELECT 1 FROM mail_config WHERE error IS NULL LIMIT 1')).length) return; busy = true; try { await collect(now); await deliver() } finally { busy = false } },
    async reset(to: string, lang: string | null, token: string) {
      const l = L(lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a)
      if (send) await queue(db, render(l, to, { subject: tr('Tukar password Selaras'), intro: tr('Ada permintaan untuk tukar password akaun ini. Link di bawah sah selama 1 jam dan hanya boleh diguna sekali.'), button: { text: tr('Tukar password'), href: `${url}/reset/${token}` }, foot: tr('Bukan anda yang minta? Abaikan email ini. Password anda tidak berubah.') }), 1)
    },
    async changed(q: DB, to: string, lang: string | null) {
      const l = L(lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a)
      if (send) await queue(q, render(l, to, { subject: tr('Password Selaras anda telah ditukar'), intro: tr('Password akaun anda baru sahaja ditukar dan semua peranti lain telah dilog keluar.'), foot: tr('Bukan anda yang tukar? Guna Lupa password di halaman log masuk sekarang.'), link: { text: tr('Log masuk'), href: url } }))
    },
    // PIN dihantar terus dan tidak disimpan dalam barisan email.
    async pin(to: string, lang: string | null, pin: string) {
      const l = L(lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a)
      await send!(render(l, to, { subject: tr('{0} ialah PIN Selaras anda', pin), intro: tr('Masukkan PIN {0} untuk log masuk. Ia sah selama 10 minit dan hanya berfungsi pada peranti yang memintanya.', pin), foot: tr('Bukan anda yang minta? Abaikan email ini. Jangan beri PIN ini kepada sesiapa.') }))
    },
    async method(q: DB, to: string, lang: string | null, way: string) {
      const l = L(lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a)
      if (send) await queue(q, render(l, to, { subject: tr('Cara log masuk baru ditambah'), intro: tr('{0} kini boleh digunakan untuk log masuk ke akaun Selaras anda.', way), foot: tr('Bukan anda yang tambah? Buang cara itu di halaman Akaun dan tukar password sekarang.'), link: { text: tr('Buka Akaun'), href: `${url}/akaun` } }))
    },
    async invite(to: string, lang: string | null, by: string, org: string, token: string, id: number, project?: string) {
      const l = L(lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a)
      if (project) return void await queue(db, render(l, to, { subject: tr('{0} jemput anda ke project {1}', by, project), intro: tr('{0} dari {1} jemput anda melihat perkembangan project {2} dan memberi komen.', by, org, project), button: { text: tr('Buka project'), href: `${url}/jemputan/${token}` }, foot: tr('Link ini sah 7 hari dan hanya boleh diguna sekali.') }), 72, id)
      await queue(db, render(l, to, { subject: tr('{0} jemput anda ke {1}', by, org), intro: tr('{0} jemput anda sertai {1} di Selaras, tempat team urus kerja bersama.', by, org), button: { text: tr('Sertai {0}', org), href: `${url}/jemputan/${token}` }, foot: tr('Link ini sah 7 hari dan hanya boleh diguna sekali.') }), 72, id)
    },
    async test(to: string, lang: string | null, via: Sender = send!) {
      const l = L(lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a)
      await via(render(l, to, { subject: tr('Email ujian Selaras'), intro: tr('Email berfungsi. Alert team akan sampai macam ini.'), button: { text: tr('Buka Selaras'), href: url }, foot: tr('Dihantar daripada halaman Tetapan.') }))
    },
  }
}
export type Mailer = ReturnType<typeof createMail>

const SMTP = z.object({ host: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]{3,200}$/, 'Alamat server email tidak sah'), port: z.union([z.literal(465), z.literal(587), z.literal(2525)]), login: z.string().trim().min(1).max(200), secret: z.string().max(1000).optional(), sender: z.string().trim().toLowerCase().pipe(z.email('Email tidak sah')), sender_name: z.string().trim().min(1).max(80).regex(/^[^\r\n<>"]*$/, 'Nama ini tidak sah') })
type Kit = { db: DB; mail?: Mailer; fail: (s: 400 | 403 | 404, m: string) => never; body: any; limit: (k: string, max?: number) => void }
export function mailRoutes(app: Hono<any>, { db, mail, fail, body, limit }: Kit) {
  const admin = (c: any) => { const u = c.get('user'); if (u.role !== 'admin') fail(403, 'Hanya admin boleh buat ini'); return u }
  app.get('/api/channels', async c => {
    const o = admin(c).org_id, [r] = await db.q(`SELECT (SELECT CASE WHEN error IS NOT NULL THEN 'bad' WHEN mode='text' OR template IS NOT NULL THEN 'ok' ELSE 'wait' END FROM wa_config WHERE org_id=$1) whatsapp,(SELECT CASE WHEN error IS NOT NULL THEN 'bad' ELSE 'ok' END FROM tg_config WHERE org_id=$1) telegram,(SELECT CASE WHEN error IS NOT NULL THEN 'bad' ELSE 'ok' END FROM mail_config WHERE org_id=$1) email,(SELECT CASE WHEN count(*)=0 THEN NULL WHEN bool_or(error IS NOT NULL) OR NOT bool_or(enabled) THEN 'bad' ELSE 'ok' END FROM webhooks WHERE org_id=$1) webhook,(SELECT CASE WHEN o.api_who='off' THEN 'shut' WHEN EXISTS(SELECT 1 FROM api_keys k WHERE k.org_id=o.id) THEN 'some' END FROM orgs o WHERE o.id=$1) api,(SELECT CASE WHEN error IS NOT NULL THEN 'bad' WHEN off THEN 'shut' END FROM ai_config WHERE org_id=$1) ai`, [o])
    return c.json({ ...r, email: r.email ?? (mail?.on ? 'ok' : null) })
  })
  app.get('/api/mail', async c => { const u = admin(c), [x] = await db.q('SELECT host,port,login,sender,sender_name,error,sent_at FROM mail_config WHERE org_id=$1', [u.org_id]); return c.json({ server: !!mail?.on, url: !!mail?.url, conf: x ?? null }) })
  app.put('/api/mail', async c => {
    const u = admin(c), b = await body(c, SMTP); limit('smtp:' + u.org_id, 15); if (!mail?.url) fail(400, 'Tetapkan APP_URL pada server dahulu supaya link dalam mesej boleh dibuka')
    try {
      const [old] = await db.q('SELECT host,login,secret FROM mail_config WHERE org_id=$1', [u.org_id]), secret = b.secret || (old && old.host === b.host && old.login === b.login ? unlock(old.secret) : fail(400, 'Password wajib diisi')), x = { ...b, secret: lock(secret) }
      await (await mail!.open(x)).verify()
      await db.q('INSERT INTO mail_config(org_id,host,port,login,secret,sender,sender_name) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(org_id) DO UPDATE SET host=excluded.host,port=excluded.port,login=excluded.login,secret=excluded.secret,sender=excluded.sender,sender_name=excluded.sender_name,error=NULL', [u.org_id, x.host, x.port, x.login, x.secret, x.sender, x.sender_name]); return c.json({ ok: true })
    } catch (e: any) { if (e?.status) throw e; return fail(400, mailError(e).message) }
  })
  app.delete('/api/mail', async c => { await db.q('DELETE FROM mail_config WHERE org_id=$1', [admin(c).org_id]); return c.json({ ok: true }) })
  app.post('/api/mail/test', async c => {
    const u = admin(c); limit('mailtest:' + u.id, 5); const x = await mail?.own(u.org_id); if (!x && !mail?.on) fail(400, 'Email belum disediakan')
    try { await mail!.test(u.email, u.lang ?? null, x ? (await mail!.open(x)).send : undefined); if (x) await db.q('UPDATE mail_config SET sent_at=now() WHERE org_id=$1', [u.org_id]) } catch (e: any) { console.error('Test email failed:', e.code ?? e.message); if (!x) fail(400, 'Email tak dapat dihantar. Semak SMTP_URL dan log server.'); const w = mailError(e); if (w.how === 'off') await mail!.broken(u.org_id, w.message); fail(400, w.message) }
    return c.json({ ok: true })
  })
}
