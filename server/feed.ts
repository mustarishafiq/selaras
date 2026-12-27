import { createHash, randomBytes } from 'node:crypto'
import type { Hono } from 'hono'
import { z } from 'zod'
import { addDays, today, type DB } from './db.ts'
import { visible, type User } from './app.ts'
import { barred } from './billing.ts'
import { PRIORITIES } from '../shared/templates.ts'
import { translate, type Lang } from '../shared/i18n.ts'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const text = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
// Baris iCalendar tidak boleh melebihi 75 byte. Baris sambungan bermula dengan satu ruang.
const fold = (s: string) => { let out = '', n = 0; for (const ch of s) { const b = Buffer.byteLength(ch); if (n + b > 75) { out += '\r\n '; n = 1 } out += ch; n += b } return out }
const day = (d: string) => d.replace(/-/g, ''), stamp = (d: Date | string) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '')
export type Entry = { uid: string; title: string; from: string; to: string; at: Date | string; about?: string; url?: string }
export const ics = (name: string, list: Entry[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Selaras//Kalendar//MS', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + text(name), 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ...list.flatMap(e => ['BEGIN:VEVENT', 'UID:' + e.uid, 'DTSTAMP:' + stamp(e.at), 'LAST-MODIFIED:' + stamp(e.at), 'DTSTART;VALUE=DATE:' + day(e.from), 'DTEND;VALUE=DATE:' + day(addDays(e.to, 1)), 'SUMMARY:' + text(e.title), ...(e.about ? ['DESCRIPTION:' + text(e.about)] : []), ...(e.url ? ['URL:' + e.url] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT']), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'

const COLS = 'f.id,f.scope,f.project_id,f.span,f.done,f.holidays,f.used_at,f.created_at'
// Aplikasi kalendar membaca alamat ini tanpa log masuk, jadi token dalam alamat ialah kuncinya. Akses disemak semula setiap kali.
export function feedPublic(app: Hono<any>, db: DB, url?: string) {
  const rate = new Map<number, { n: number; at: number }>()
  app.get('/kalendar/:file', async c => {
    const none = () => c.text('Tidak dijumpai', 404), t = /^([\w-]{32})\.ics$/.exec(c.req.param('file'))?.[1]; if (!t) return none()
    const [f] = await db.q(`SELECT ${COLS},u.id uid,u.name,u.lang,m.role,o.id org_id,o.name org_name,o.held_at,f.used_at IS NULL OR f.used_at<now()-interval '10 minutes' stale FROM feeds f JOIN users u ON u.id=f.user_id JOIN orgs o ON o.id=f.org_id JOIN memberships m ON m.org_id=o.id AND m.user_id=u.id WHERE f.token_hash=$1`, [sha(t)])
    if (!f || f.held_at || await barred(db, f.org_id, 'GET', '/api/schedule')) return none()
    const now = Date.now(), r = rate.get(f.id); if (rate.size > 5000) rate.clear(); if (!r || now - r.at > 6e4) rate.set(f.id, { n: 1, at: now }); else if (++r.n > 30) return c.text('Terlalu banyak permintaan', 429, { 'Retry-After': '60' })
    if (f.stale) await db.q('UPDATE feeds SET used_at=now() WHERE id=$1', [f.id])
    const lang: Lang = f.lang === 'en' ? 'en' : 'ms', T = (k: string, ...a: unknown[]) => translate(lang, k, ...a), u = { id: f.uid, org_id: f.org_id, role: f.role, name: f.name } as User, base = (url || new URL(c.req.url).origin).replace(/\/+$/, ''), host = new URL(base).hostname, since = addDays(today(), -60)
    const rows = await db.q(`SELECT i.id,i.title,i.start_date,i.due_date,i.updated_at,i.priority,i.done_at,i.project_id,p.key||'-'||i.num code,p.name project,s.name status,a.name who FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id LEFT JOIN users a ON a.id=i.assignee_id
      WHERE ${visible(u)} AND NOT p.archived AND coalesce(i.due_date,i.start_date)>=$1 AND ($2<>'me' OR i.assignee_id=$3) AND ($2<>'project' OR i.project_id=$4) AND ($5 OR i.done_at IS NULL) ORDER BY coalesce(i.due_date,i.start_date) LIMIT 3000`, [since, f.scope, f.uid, f.project_id, f.done])
    const [p] = f.scope === 'project' ? await db.q(`SELECT p.name FROM projects p WHERE p.id=$1 AND ${visible(u)}`, [f.project_id]) : []
    const list: Entry[] = rows.map(i => { const to = i.due_date ?? i.start_date, link = `${base}/p/${i.project_id}?kerja=${i.id}`; return { uid: `kerja-${i.id}@${host}`, title: `${i.done_at ? '✓ ' : ''}${i.title} (${i.code})`, from: f.span && i.start_date && i.start_date <= to ? i.start_date : to, to, at: i.updated_at, url: link, about: [`${i.project}, ${i.status}`, f.scope === 'me' ? '' : i.who ?? T('Belum ditugaskan'), T('Keutamaan: {0}', T(PRIORITIES[i.priority])), link].filter(Boolean).join('\n') } })
    if (f.holidays) for (const h of await db.q('SELECT date,name FROM holidays WHERE org_id=$1 AND date>=$2 ORDER BY date', [f.org_id, since])) list.push({ uid: `cuti-${h.date}-${f.org_id}@${host}`, title: h.name, from: h.date, to: h.date, at: f.created_at })
    const out = ics(f.scope === 'project' ? p?.name ?? 'Selaras' : `${f.org_name}: ${f.scope === 'me' ? T('Kerja saya') : T('Semua kerja')}`, list), tag = `"${sha(out).slice(0, 24)}"`
    const head = { etag: tag, 'cache-control': 'private, max-age=300', 'x-robots-tag': 'noindex' }; if (c.req.header('if-none-match') === tag) return c.body(null, 304, head)
    return c.body(out, 200, { ...head, 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="selaras.ics"' })
  })
}
export function feedRoutes(app: Hono<any>, { db, fail, body, num, url, project }: any) {
  app.get('/api/feeds', async c => { const u = c.get('user'); return c.json(await db.q(`SELECT ${COLS},p.name project FROM feeds f LEFT JOIN projects p ON p.id=f.project_id AND ${visible(u)} WHERE f.user_id=$1 AND f.org_id=$2 ORDER BY f.id DESC`, [u.id, u.org_id])) })
  app.post('/api/feeds', async c => {
    const u = c.get('user'), b = await body(c, z.object({ scope: z.enum(['me', 'project', 'all']), project_id: z.number().int().positive().optional(), span: z.boolean(), done: z.boolean(), holidays: z.boolean() })) as any
    if (b.scope === 'project') await project(db, u, b.project_id ?? fail(400, 'Pilih project dahulu'))
    if ((await db.q('SELECT count(*)::int n FROM feeds WHERE user_id=$1 AND org_id=$2', [u.id, u.org_id]))[0].n >= 10) fail(400, 'Setiap orang boleh ada 10 link kalendar sahaja')
    const t = randomBytes(24).toString('base64url')
    await db.q('INSERT INTO feeds(org_id,user_id,token_hash,scope,project_id,span,done,holidays) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [u.org_id, u.id, sha(t), b.scope, b.scope === 'project' ? b.project_id : null, b.span, b.done, b.holidays])
    return c.json({ url: `${(url || c.req.header('origin') || new URL(c.req.url).origin).replace(/\/+$/, '')}/kalendar/${t}.ics` })
  })
  app.delete('/api/feeds/:id', async c => { const u = c.get('user'); if (!(await db.q('DELETE FROM feeds WHERE id=$1 AND user_id=$2 AND org_id=$3 RETURNING 1', [num(c), u.id, u.org_id])).length) fail(404, 'Tidak dijumpai'); return c.json({ ok: true }) })
}
