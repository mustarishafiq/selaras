import { createTransport } from 'nodemailer'
import { TZ, type DB } from './db.ts'
import { noticeAccess, type User } from './app.ts'
import { serverText, translate, type Lang } from '../shared/i18n.ts'

export type Mail = { to: string; subject: string; text: string; html: string }
export type Sender = (m: Mail) => Promise<unknown>
// Alert yang perlu tindakan. Yang lain (komen, siap, ringkasan) hanya dihantar kalau orang itu pilih "semua".
export const URGENT = ['assigned', 'mention', 'approval', 'decision', 'blocked', 'ready', 'request', 'due_soon', 'overdue', 'escalate', 'security', 'wa']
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
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const line = (s: string) => s.replace(/\s+/g, ' ').trim()

export function createMail(db: DB, send: Sender | null, base = '') {
  const url = base.replace(/\/+$/, '')
  type Body = { subject: string; intro: string; rows?: { text: string; href: string }[]; button?: { text: string; href: string }; foot: string; link?: { text: string; href: string } }
  const render = (lang: Lang, to: string, b: Body): Mail => ({
    to, subject: line(b.subject).slice(0, 180),
    text: [b.intro, ...(b.rows ?? []).map(r => `- ${line(r.text)}\n  ${r.href}`), b.button && `${b.button.text}: ${b.button.href}`, b.foot, b.link && `${b.link.text}: ${b.link.href}`].filter(Boolean).join('\n\n'),
    html: `<!doctype html><html lang="${lang}"><meta name="viewport" content="width=device-width"><body style="margin:0;background:#F3F7FB;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#12213A"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:#00695C;color:#fff;padding:18px 24px;font-size:20px;font-weight:700">Selaras<div style="margin-top:12px;font-size:0;line-height:0">${['#FFC21A', '#4DA79C', '#4DA79C', '#FF8A6B', '#4DA79C', '#FFC21A', '#4DA79C'].map(c => `<span style="display:inline-block;width:26px;height:8px;border-radius:3px;margin-right:6px;background:${c}"></span>`).join('')}</div></td></tr>
<tr><td style="padding:24px;font-size:16px;line-height:1.5"><p style="margin:0 0 16px">${esc(b.intro)}</p>${(b.rows ?? []).map(r => `<a href="${esc(r.href)}" style="display:block;padding:12px 14px;margin:0 0 8px;background:#F3F7FB;border-left:5px solid #007F6D;border-radius:8px;color:#12213A;text-decoration:none">${esc(r.text)}</a>`).join('')}${b.button ? `<p style="margin:20px 0 0"><a href="${esc(b.button.href)}" style="display:inline-block;background:#007F6D;color:#fff;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:9px">${esc(b.button.text)}</a></p>` : ''}</td></tr>
<tr><td style="padding:16px 24px 22px;border-top:1px solid #D5DFEA;font-size:13px;color:#54637A">${esc(b.foot)}${b.link ? ` <a href="${esc(b.link.href)}" style="color:#007F6D">${esc(b.link.text)}</a>` : ''}</td></tr></table></td></tr></table></body></html>`,
  })
  const queue = (q: DB, m: Mail, hours = 24) => q.q(`INSERT INTO outbox(recipient,subject,body,html,expires_at) VALUES($1,$2,$3,$4,now()+make_interval(hours=>$5::int))`, [m.to, m.subject, m.text, m.html, hours])
  const L = (l?: string | null): Lang => l === 'en' ? 'en' : 'ms'

  // Gabungkan alert setiap orang menjadi satu email. Yang sudah dibaca dalam sistem tidak dihantar.
  async function collect(now: Date) {
    if (quiet(now)) return
    const due = `n.mailed_at IS NULL AND n.read_at IS NULL AND n.created_at>$1::timestamptz-interval '24 hours' AND (u.mail='all' OR (u.mail='important' AND n.kind=ANY($2::text[])))`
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
      }))
    })
  }
  async function deliver() {
    await db.q('DELETE FROM outbox WHERE expires_at<now() OR attempts>=6')
    for (let k = 0; k < 50; k++) {
      // Tuntut satu baris dahulu supaya dua server tak hantar email yang sama.
      const [m] = await db.q(`UPDATE outbox SET attempts=attempts+1,next_at=now()+make_interval(mins=>(2^attempts)::int) WHERE id=(SELECT id FROM outbox WHERE next_at<=now() AND attempts<6 ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`)
      if (!m) return
      try { await send!({ to: m.recipient, subject: m.subject, text: m.body, html: m.html }) } catch (e: any) { console.error(`Email #${m.id} gagal (cubaan ${m.attempts}): ${e.code ?? e.message}`); continue }
      await db.q('DELETE FROM outbox WHERE id=$1', [m.id])
    }
  }
  let busy = false
  return {
    on: !!send,
    async tick(now = new Date()) { if (!send || busy) return; busy = true; try { await collect(now); await deliver() } finally { busy = false } },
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
    async invite(to: string, lang: string | null, by: string, org: string, token: string) {
      const l = L(lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a)
      if (send) await queue(db, render(l, to, { subject: tr('{0} jemput anda ke {1}', by, org), intro: tr('{0} jemput anda sertai {1} di Selaras, tempat team urus kerja bersama.', by, org), button: { text: tr('Sertai {0}', org), href: `${url}/jemputan/${token}` }, foot: tr('Link ini sah 7 hari dan hanya boleh diguna sekali.') }), 72)
    },
    async test(to: string, lang: string | null) {
      const l = L(lang), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a)
      await send!(render(l, to, { subject: tr('Email ujian Selaras'), intro: tr('Email berfungsi. Alert team akan sampai macam ini.'), button: { text: tr('Buka Selaras'), href: url }, foot: tr('Dihantar daripada halaman Akaun.') }))
    },
  }
}
export type Mailer = ReturnType<typeof createMail>
