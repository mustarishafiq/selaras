// Alert WhatsApp: setiap syarikat sambung akaun Wabot atau WhatsApp Cloud API (Meta) sendiri.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { Hono } from 'hono'
import { z } from 'zod'
import type { DB } from './db.ts'
import { noticeAccess, type User } from './app.ts'
import { quiet, URGENT } from './mail.ts'
import { serverText, translate, type Lang } from '../shared/i18n.ts'
import { alertText, onePiece, phoneOf } from '../shared/wa.ts'

type Kind = 'wabot' | 'meta'
type Conf = { org_id: number; kind: Kind; ident: string; token: string; mode: 'text' | 'template'; template: string | null; langs: Lang[]; error: string | null }
export type Msg = { name: string; org: string; what: string; href: string; body: string }
export type Fetch = (url: string, init: RequestInit) => Promise<Response>
const GRAPH = `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || 'v26.0'}/`, WABOT = 'https://app.wabot.io/api/', SPARE = 'https://app.wabot.my/api/', GAP = 15, WAIT = 3
const sha = (s: string) => createHash('sha256').update(s).digest('hex'), low = (x: unknown) => typeof x === 'string' ? x.toLowerCase().trim() : '', obj = (x: any): any => x && typeof x === 'object' && !Array.isArray(x) ? x : {}
const L = (l?: string | null): Lang => l === 'en' ? 'en' : 'ms'

// Token penyedia dikunci dengan SECRET_KEY kalau ia ditetapkan.
const key = () => process.env.SECRET_KEY ? createHash('sha256').update(process.env.SECRET_KEY).digest() : null
export function lock(s: string) { const k = key(); if (!k) return s; const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', k, iv), d = Buffer.concat([c.update(s, 'utf8'), c.final()]); return 'k1:' + Buffer.concat([iv, c.getAuthTag(), d]).toString('base64') }
export function unlock(s: string) { if (!s.startsWith('k1:')) return s; const k = key(); if (!k) throw new WaError('off', 'Token tidak dapat dibuka. SECRET_KEY pada server telah berubah.'); try { const b = Buffer.from(s.slice(3), 'base64'), d = createDecipheriv('aes-256-gcm', k, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return d.update(b.subarray(28), undefined, 'utf8') + d.final('utf8') } catch { throw new WaError('off', 'Token tidak dapat dibuka. SECRET_KEY pada server telah berubah.') } }

// off: sambungan perlu dibaiki admin. later: pasti belum dihantar, cuba lagi. no: ditolak untuk mesej ini. maybe: tak pasti, jangan ulang. gone: orang itu sudah memutuskan sambungan.
export class WaError extends Error { how: 'off' | 'later' | 'no' | 'maybe' | 'gone'; constructor(how: WaError['how'], m: string) { super(m); this.how = how } }
const UNSENT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'])
export async function ask(call: Fetch, url: string, init: RequestInit): Promise<{ status: number; body: any }> {
  let r: Response
  try { r = await call(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(15_000) }) } catch (e: any) { throw UNSENT.has(e?.cause?.code ?? e?.code) ? new WaError('later', 'Penyedia WhatsApp tidak dapat dihubungi') : new WaError('maybe', 'Penyedia WhatsApp tidak menjawab') }
  const t = await r.text().catch(() => ''); let body: any = null; try { body = JSON.parse(t) } catch {}
  return { status: r.status, body }
}
// Wabot ada alamat sandaran. Ia hanya dicuba bila alamat utama langsung tidak dapat dicapai.
const wabot = async (call: Fetch, path: string, init: RequestInit) => { try { return await ask(call, WABOT + path, init) } catch (e) { if (e instanceof WaError && e.how === 'later') return ask(call, SPARE + path, init); throw e } }
const words = (b: any) => { const v = obj(b), d = obj(v.data), m = obj(v.message), x = obj(v.details), f = obj(Array.isArray(v.messages) ? v.messages[0] : null); return [v.status, d.status, v.state, d.state, v.connection_status, d.connection_status, x.message_status, m.message_status, f.message_status, f.status].map(low).filter(Boolean) }
const yes = (x: unknown) => x === true || x === 1 || ['1', 'true', 'yes'].includes(low(x)), no = (x: unknown) => x === false || x === 0 || ['0', 'false', 'no'].includes(low(x))
const refused = (b: any) => { const v = obj(b), d = obj(v.data); return !!(v.error || d.error) || no(v.success) || no(d.success) || words(b).some(w => ['error', 'failed', 'fail', 'rejected', 'invalid', 'unauthorized'].includes(w)) }
const post = (body: unknown, head: Record<string, string> = {}): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', ...head }, body: JSON.stringify(body) })
function metaError(status: number, b: any): never {
  const e = obj(obj(b).error), c = +e.code || 0
  if (c === 190 || c === 10 || (c >= 200 && c < 300) || status === 401) throw new WaError('off', 'Meta menolak token. Ia mungkin tamat tempoh atau tiada kebenaran whatsapp_business_messaging.')
  if (c === 131042) throw new WaError('off', 'Meta menahan penghantaran kerana masalah pembayaran pada akaun WhatsApp.')
  if ([368, 131005, 131031, 133010].includes(c)) throw new WaError('off', 'Akaun WhatsApp ini disekat atau belum didaftarkan di Meta.')
  if (c === 132000 || c === 132001 || c === 132012 || c === 132015 || c === 132016) throw new WaError('off', 'Meta menolak template. Semak nama, bahasa, teks dan status kelulusannya.')
  if (c === 131026 || c === 131030) throw new WaError('no', 'Nombor ini tidak boleh menerima mesej WhatsApp daripada akaun ini')
  if (c === 100 && status !== 200) throw new WaError('off', 'Meta tidak mengenali Phone number ID ini, atau token tiada akses kepadanya.')
  if (e.is_transient === true || [4, 80007, 130429, 131056].includes(c)) throw new WaError('later', 'Had penghantaran Meta dicapai')
  throw new WaError(status >= 500 || !c ? 'maybe' : 'no', 'Meta menolak mesej ini')
}
// Sahkan akaun tanpa menghantar apa-apa mesej.
export async function check(call: Fetch, kind: Kind, ident: string, token: string): Promise<{ mode: Conf['mode']; name: string | null }> {
  if (kind === 'meta') {
    const r = await ask(call, `${GRAPH}${encodeURIComponent(ident)}?fields=display_phone_number,verified_name`, { headers: { authorization: `Bearer ${token}` } }); if (r.status !== 200 || !r.body?.display_phone_number) metaError(r.status, r.body)
    return { mode: 'template', name: [r.body.verified_name, r.body.display_phone_number].filter(x => typeof x === 'string').join(', ').slice(0, 120) }
  }
  const r = await wabot(call, 'check_instance?' + new URLSearchParams({ instance_id: ident, access_token: token }), {}), w = words(r.body), v = obj(r.body), d = obj(v.data)
  if (r.status === 429 || r.status >= 500) throw new WaError('later', 'Wabot sedang sibuk. Cuba sebentar lagi.')
  if (r.status !== 200 || refused(r.body)) throw new WaError('off', 'Wabot tidak menerima Instance ID atau Access Token ini.')
  if (w.some(x => ['disconnected', 'expired', 'logged_out', 'reconnect_required', 'closed'].includes(x)) || !(yes(v.success) || yes(d.success) || w.some(x => ['connected', 'authenticated', 'ready', 'online', 'active', 'open', 'success'].includes(x)))) throw new WaError('off', 'Nombor ini terputus di Wabot. Sambungkan semula di sana dahulu.')
  const flags = [v, d].flatMap(o => ['official_api', 'is_official_api'].flatMap(k => [o[k], ...['is_official_api', 'enabled', 'is_official', 'official', 'active'].map(f => obj(o[k])[f])])), on = flags.some(yes), off = flags.some(no)
  if (on === off) throw new WaError('off', 'Wabot tidak memberitahu jenis nombor ini. Semak akaun di Wabot.')
  return { mode: on ? 'template' : 'text', name: null }
}
async function send(call: Fetch, c: Conf, to: string, lang: Lang, m: Msg) {
  const token = unlock(c.token), l = c.langs.includes(lang) ? lang : c.langs[0] ?? 'ms', vars = [m.name, m.org, m.what, m.href].map(onePiece)
  if (c.kind === 'meta') {
    const r = await ask(call, `${GRAPH}${encodeURIComponent(c.ident)}/messages`, post({ messaging_product: 'whatsapp', to, type: 'template', template: { name: c.template, language: { code: l }, components: [{ type: 'body', parameters: vars.map(text => ({ type: 'text', text })) }] } }, { authorization: `Bearer ${token}` }))
    if (r.status !== 200 || !r.body?.messages?.[0]?.id) metaError(r.status, r.body); return
  }
  const r = await wabot(call, 'send', post({ instance_id: c.ident, access_token: token, number: to, ...(c.mode === 'text' ? { type: 'text', message: m.body } : { type: 'template', template: c.template, language: l, variables: { body: vars } }) })), v = obj(r.body), f = obj(Array.isArray(v.messages) ? v.messages[0] : null), x = obj(v.details)
  if (r.status === 429 || r.status >= 500) throw new WaError('maybe', 'Wabot tidak mengesahkan penghantaran')
  if (r.status === 401 || r.status === 403) throw new WaError('off', 'Wabot tidak menerima Instance ID atau Access Token ini.')
  if (r.status >= 400 || refused(r.body)) throw new WaError('no', 'Wabot menolak mesej ini')
  if (r.status !== 200 || !(f.id || f.queue_id || v.message_id || v.queue_id || x.message_id || x.queue_id || obj(v.message).queue_id || words(r.body).some(s => ['success', 'sent', 'queued', 'accepted'].includes(s)))) throw new WaError('maybe', 'Wabot tidak mengesahkan penghantaran')
}

// Baris alert yang orang ini masih boleh lihat, dalam bahasanya, dengan link terus.
export async function noticeRows(t: DB, u: User, ids: number[], url: string) {
  const { sql, open } = noticeAccess(u, '$1'), l = L(u.lang), home = `${url}/?org=${u.org_id}`
  const ns = await t.q(`SELECT n.id,n.text,n.item_id,n.link,${open} openable FROM notifications n LEFT JOIN items i ON i.id=n.item_id LEFT JOIN projects p ON p.id=i.project_id WHERE n.user_id=$1 AND n.id=ANY($2::int[]) AND ${sql} ORDER BY n.id`, [u.id, ids])
  return { home, rows: ns.map(n => ({ text: serverText(l, n.text), href: n.openable ? `${home}&kerja=${n.item_id}` : n.item_id ? `${url}/permohonan?org=${u.org_id}` : n.link ? `${url}${n.link}${n.link.includes('?') ? '&' : '?'}org=${u.org_id}` : home })) }
}
export function createWa(db: DB, { url: base = process.env.APP_URL ?? '', call = fetch as Fetch } = {}) {
  const url = base.replace(/\/+$/, ''), ready = `c.error IS NULL AND (c.mode='text' OR c.template IS NOT NULL)`
  const conf = async (org: number) => (await db.q('SELECT * FROM wa_config WHERE org_id=$1', [org]))[0] as Conf | undefined
  // Beritahu admin sekali sahaja setiap kali sambungan rosak.
  const broken = async (org: number, why: string) => { if ((await db.q('UPDATE wa_config SET error=$2 WHERE org_id=$1 AND error IS NULL RETURNING 1', [org, why])).length) await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link) SELECT org_id,user_id,'wa','Alert WhatsApp terhenti: '||$2::text,'/syarikat/whatsapp' FROM memberships WHERE org_id=$1 AND role='admin'`, [org, why]) }

  async function collect(now: Date) {
    if (quiet(now)) return
    const due = `n.wa_at IS NULL AND n.read_at IS NULL AND n.kind<>'wa' AND n.created_at>$1::timestamptz-interval '24 hours' AND n.created_at>u.phone_at AND u.phone IS NOT NULL AND (u.wa='all' OR (u.wa='important' AND n.kind=ANY($2::text[])))`
    const groups = await db.q(`SELECT u.id,u.name,u.email,u.lang,u.phone,m.role,o.id org_id,o.name org_name FROM notifications n JOIN users u ON u.id=n.user_id JOIN orgs o ON o.id=n.org_id JOIN wa_config c ON c.org_id=o.id AND ${ready} JOIN memberships m ON m.org_id=o.id AND m.user_id=u.id
      WHERE has_mod(n.org_id,'chat') AND ${due} AND (u.wa_at IS NULL OR u.wa_at<=$1::timestamptz-interval '${GAP} minutes') GROUP BY u.id,m.role,o.id HAVING min(n.created_at)<=$1::timestamptz-interval '${WAIT} minutes'`, [now.toISOString(), URGENT])
    for (const u of groups as (User & { phone: string })[]) await db.tx(async t => {
      const got = await t.q(`UPDATE notifications n SET wa_at=$1::timestamptz FROM users u WHERE u.id=n.user_id AND n.user_id=$3 AND n.org_id=$4 AND ${due} RETURNING n.id`, [now.toISOString(), URGENT, u.id, u.org_id]), { rows, home } = await noticeRows(t, u, got.map(x => x.id), url); if (!rows.length) return
      await t.q('UPDATE users SET wa_at=$1 WHERE id=$2', [now.toISOString(), u.id])
      const l = L(u.lang)
      await t.q('INSERT INTO wa_outbox(org_id,user_id,phone,lang,msg) VALUES($1,$2,$3,$4,$5)', [u.org_id, u.id, u.phone, l, JSON.stringify(alertText((k, ...a) => translate(l, k, ...a), u.name, u.org_name, rows, home))])
    })
  }
  // Setiap syarikat dihantar berasingan supaya satu penyedia yang lambat tidak menahan syarikat lain.
  async function deliver() {
    await db.q(`DELETE FROM wa_outbox WHERE created_at<now()-interval '12 hours' OR attempts>=5`)
    const orgs = await db.q(`SELECT DISTINCT b.org_id FROM wa_outbox b JOIN wa_config c ON c.org_id=b.org_id AND ${ready} WHERE b.next_at<=now()`)
    await Promise.all(orgs.map(async ({ org_id }) => {
      for (let k = 0; k < 15; k++) {
        const c = await conf(org_id); if (!c || c.error) return
        const [m] = await db.q(`UPDATE wa_outbox SET attempts=attempts+1,next_at=now()+make_interval(mins=>(2^attempts)::int) WHERE id=(SELECT b.id FROM wa_outbox b JOIN users u ON u.id=b.user_id AND u.phone=b.phone WHERE b.org_id=$1 AND b.next_at<=now() AND b.attempts<5 ORDER BY b.id LIMIT 1 FOR UPDATE OF b SKIP LOCKED) RETURNING *`, [org_id]); if (!m) return
        try { await send(call, c, m.phone, m.lang, m.msg); await db.q('UPDATE wa_config SET sent_at=now() WHERE org_id=$1', [org_id]) } catch (e: any) {
          const w = e instanceof WaError ? e : new WaError('maybe', 'Ralat dalaman'); console.error(`WhatsApp #${m.id} (syarikat ${org_id}): ${w.message}`)
          if (w.how === 'off') { await broken(org_id, w.message); return } // mesej kekal dalam barisan sehingga dibaiki
          if (w.how === 'later') return
        }
        await db.q('DELETE FROM wa_outbox WHERE id=$1', [m.id])
      }
    }))
  }
  let busy = false
  return {
    url, conf, broken, ready: (c?: Conf | null) => !!c && !c.error && (c.mode === 'text' || !!c.template),
    check: (k: Kind, i: string, t: string) => check(call, k, i, t),
    send: (c: Conf, to: string, l: Lang, m: Msg) => send(call, c, to, l, m),
    async tick(now = new Date()) { if (!url || busy) return; busy = true; try { await collect(now); await deliver() } finally { busy = false } },
  }
}
export type Wa = ReturnType<typeof createWa>

type Kit = { db: DB; wa: Wa; fail: (s: 400 | 403 | 404 | 409, m: string) => never; body: any; limit: (k: string, max?: number) => void }
const LINK = `SELECT w.*,u.name,o.name org_name FROM wa_links w JOIN users u ON u.id=w.user_id JOIN orgs o ON o.id=w.org_id JOIN memberships m ON m.org_id=w.org_id AND m.user_id=w.user_id WHERE w.token_hash=$1 AND w.expires_at>now()`
// Dibuka dari telefon yang mungkin tidak log masuk, jadi link itu sendiri ialah bukti.
export function waPublic(app: Hono<any>, { db, fail }: Kit) {
  const get = async (t: DB, token: string) => (await t.q(LINK, [sha(token)]))[0] ?? fail(404, 'Link ini tidak sah atau sudah tamat tempoh')
  app.get('/api/auth/phone/:token', async c => { const w = await get(db, c.req.param('token')); return c.json({ name: w.name, org_name: w.org_name, phone: w.phone }) })
  app.post('/api/auth/phone/:token', async c => {
    await db.tx(async t => { const w = await get(t, c.req.param('token')); await t.q(`UPDATE users SET phone=$2,phone_at=now(),wa=CASE WHEN wa='off' THEN 'important' ELSE wa END WHERE id=$1`, [w.user_id, w.phone]); await t.q('DELETE FROM wa_links WHERE user_id=$1', [w.user_id]) }); return c.json({ ok: true })
  })
}
export function waRoutes(app: Hono<any>, { db, wa, fail, body, limit }: Kit) {
  const admin = (c: any) => { const u = c.get('user'); if (u.role !== 'admin') fail(403, 'Hanya admin boleh buat ini'); return u }
  const say = (e: any): never => { if (e instanceof WaError) return fail(400, e.message); throw e }
  app.get('/api/wa', async c => {
    const u = admin(c), x = await wa.conf(u.org_id), [row] = await db.q('SELECT name,sent_at FROM wa_config WHERE org_id=$1', [u.org_id])
    return c.json({ url: !!wa.url, conf: x ? { kind: x.kind, ident: x.ident, mode: x.mode, template: x.template, langs: x.langs, error: x.error, ready: wa.ready(x), ...row } : null, people: await db.q(`SELECT u.id,u.name,u.phone IS NOT NULL AND u.wa<>'off' "on" FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY 3 DESC,u.name`, [u.org_id]) })
  })
  app.put('/api/wa', async c => {
    const u = admin(c), b = await body(c, z.object({ kind: z.enum(['wabot', 'meta']), ident: z.string().trim().regex(/^[\w-]{4,100}$/, 'ID ini tidak sah'), token: z.string().trim().max(2000).optional() })); limit('wa:' + u.org_id, 15)
    if (!wa.url) fail(400, 'Tetapkan APP_URL pada server dahulu supaya link dalam mesej boleh dibuka')
    const old = await wa.conf(u.org_id), same = !!old && old.kind === b.kind && old.ident === b.ident
    try {
      const token = b.token || (same && old ? unlock(old.token) : fail(400, 'Token wajib diisi')), r = await wa.check(b.kind, b.ident, token)
      await db.q(`INSERT INTO wa_config(org_id,kind,ident,token,mode,name) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(org_id) DO UPDATE SET kind=excluded.kind,ident=excluded.ident,token=excluded.token,mode=excluded.mode,name=excluded.name,error=NULL,template=CASE WHEN $7 THEN wa_config.template END`, [u.org_id, b.kind, b.ident, lock(token), r.mode, r.name, same])
      return c.json({ mode: r.mode })
    } catch (e) { return say(e) }
  })
  app.patch('/api/wa', async c => {
    const u = admin(c), b = await body(c, z.object({ template: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'Nama template hanya boleh guna huruf kecil, nombor dan _'), langs: z.array(z.enum(['ms', 'en'])).min(1, 'Pilih sekurang-kurangnya satu bahasa').max(2) }))
    if (!(await db.q('UPDATE wa_config SET template=$2,langs=$3,error=NULL WHERE org_id=$1 RETURNING 1', [u.org_id, b.template, JSON.stringify([...new Set(b.langs)])])).length) fail(404, 'WhatsApp belum disambung'); return c.json({ ok: true })
  })
  app.delete('/api/wa', async c => { const u = admin(c); await db.tx(async t => { await t.q('DELETE FROM wa_config WHERE org_id=$1', [u.org_id]); await t.q('DELETE FROM wa_outbox WHERE org_id=$1', [u.org_id]) }); return c.json({ ok: true }) })
  const straight = async (u: any, to: string, m: Msg) => {
    const x = await wa.conf(u.org_id); if (!wa.ready(x)) fail(400, 'WhatsApp syarikat ini belum sedia. Beritahu admin.')
    try { await wa.send(x!, to, L(u.lang), m) } catch (e) { if (e instanceof WaError && e.how === 'off') await wa.broken(u.org_id, e.message); if (e instanceof WaError && e.how === 'maybe') return; say(e) }
  }
  app.post('/api/wa/test', async c => {
    const u = admin(c); limit('watest:' + u.id, 5); const [x] = await db.q('SELECT phone FROM users WHERE id=$1', [u.id]); if (!x.phone) fail(400, 'Sambungkan nombor anda di halaman Akaun dahulu')
    const tr = (k: string, ...a: unknown[]) => translate(L(u.lang), k, ...a); await straight(u, x.phone, alertText(tr, u.name, u.org_name, [{ text: tr('Ini mesej ujian. Alert kerja akan sampai macam ini.'), href: wa.url }], wa.url)); return c.json({ ok: true })
  })
  app.get('/api/me/phone', async c => { const u = c.get('user'), x = await wa.conf(u.org_id), [w] = await db.q('SELECT phone FROM wa_links WHERE user_id=$1 AND expires_at>now() ORDER BY expires_at DESC LIMIT 1', [u.id]), [me] = await db.q('SELECT phone,wa FROM users WHERE id=$1', [u.id]); return c.json({ on: wa.ready(x), phone: me.phone, level: me.wa, pending: w?.phone ?? null }) })
  app.post('/api/me/phone', async c => {
    const u = c.get('user'), b = await body(c, z.object({ phone: z.string().max(40) })), to = phoneOf(b.phone) ?? fail(400, 'Nombor telefon tidak sah'); limit('phone:' + u.id, 5); limit('phone:' + to, 4)
    const token = randomBytes(24).toString('base64url'), tr = (k: string, ...a: unknown[]) => translate(L(u.lang), k, ...a), href = `${wa.url}/nombor/${token}`
    await db.q('DELETE FROM wa_links WHERE user_id=$1 OR expires_at<now()', [u.id]); await db.q(`INSERT INTO wa_links(token_hash,user_id,org_id,phone,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 day')`, [sha(token), u.id, u.org_id, to])
    try { await straight(u, to, alertText(tr, u.name, u.org_name, [{ text: tr('Tekan link ini untuk terima alert kerja pada nombor ini'), href }], href)) } catch (e) { await db.q('DELETE FROM wa_links WHERE user_id=$1', [u.id]); throw e }
    return c.json({ phone: to })
  })
  app.delete('/api/me/phone/pending', async c => { await db.q('DELETE FROM wa_links WHERE user_id=$1', [c.get('user').id]); return c.json({ ok: true }) })
  app.delete('/api/me/phone', async c => { const u = c.get('user'); await db.q('UPDATE users SET phone=NULL,phone_at=NULL WHERE id=$1', [u.id]); await db.q('DELETE FROM wa_links WHERE user_id=$1', [u.id]); await db.q('DELETE FROM wa_outbox WHERE user_id=$1', [u.id]); return c.json({ ok: true }) })
}
