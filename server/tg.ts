// Alert Telegram: setiap syarikat guna bot sendiri. Ahli menyambung akaun dengan menekan Start pada bot itu.
import { createHash, randomBytes } from 'node:crypto'
import type { Hono } from 'hono'
import { z } from 'zod'
import type { DB } from './db.ts'
import { quiet, URGENT } from './mail.ts'
import { ask, lock, noticeRows, unlock, WaError, type Fetch } from './wa.ts'
import { translate, type Lang } from '../shared/i18n.ts'
import { tgText } from '../shared/wa.ts'

const API = 'https://api.telegram.org/bot', WAIT = 3, GAP = 15, sha = (s: string) => createHash('sha256').update(s).digest('hex'), L = (l?: string | null): Lang => l === 'ms' ? 'ms' : 'en'
type Conf = { org_id: number; token: string; bot_id: string; username: string; upd: string; error: string | null }

export function createTg(db: DB, { url: base = process.env.APP_URL ?? '', call = fetch as Fetch } = {}) {
  const url = base.replace(/\/+$/, '')
  const conf = async (org: number) => (await db.q('SELECT * FROM tg_config WHERE org_id=$1', [org]))[0] as Conf | undefined
  // Token bot ada dalam alamat, jadi alamat ini tidak boleh dicatat dalam log.
  async function bot(token: string, method: string, body: unknown = {}) {
    let r; try { r = await ask(call, `${API}${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) } catch (e: any) { throw e?.how === 'later' ? new WaError('later', 'Telegram tidak dapat dihubungi') : new WaError('maybe', 'Telegram tidak menjawab') }
    if (r.status === 200 && r.body?.ok === true) return r.body.result
    const why = String(r.body?.description ?? '')
    if (r.status === 401 || r.status === 404) throw new WaError('off', 'Telegram menolak token bot ini. Salin semula daripada BotFather.')
    if (r.status === 429) throw new WaError('later', 'Had penghantaran Telegram dicapai')
    if (r.status === 409 && /webhook/i.test(why)) throw new WaError('off', 'Bot ini sudah digunakan oleh sistem lain. Buat bot baru untuk Selaras.')
    // Orang itu menyekat bot, atau akaunnya sudah tiada.
    if (r.status === 403 || (r.status === 400 && /chat not found|user is deactivated/i.test(why))) throw new WaError('gone', 'Orang ini telah menyekat bot Telegram')
    throw new WaError(r.status >= 500 || r.status === 200 ? 'maybe' : 'no', 'Telegram menolak mesej ini')
  }
  const say = (token: string, chat: string, text: string) => bot(token, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } })
  const broken = async (org: number, why: string) => { if ((await db.q('UPDATE tg_config SET error=$2 WHERE org_id=$1 AND error IS NULL RETURNING 1', [org, why])).length) await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link) SELECT org_id,user_id,'tg','Alert Telegram terhenti: '||$2::text,'/syarikat/telegram' FROM memberships WHERE org_id=$1 AND role='admin'`, [org, why]) }

  // Mesej kepada bot hanya dibaca semasa ada orang sedang menyambung, jadi tiada webhook diperlukan.
  async function poll() {
    const rows = await db.q(`UPDATE tg_config c SET poll_at=now() WHERE c.error IS NULL AND (c.poll_at IS NULL OR c.poll_at<now()-interval '2 seconds') AND EXISTS(SELECT 1 FROM tg_links l WHERE l.org_id=c.org_id AND l.expires_at>now()) RETURNING c.*`)
    await Promise.all((rows as Conf[]).map(async c => {
      try {
        const token = unlock(c.token), got = await bot(token, 'getUpdates', { offset: Number(c.upd), limit: 100, timeout: 0, allowed_updates: ['message'] }); if (!Array.isArray(got) || !got.length) return
        for (const u of got) {
          const m = u?.message, k = /^\/start(?:@\w+)? ([\w-]{20,64})$/.exec(String(m?.text ?? '').trim()); if (!k || m.chat?.type !== 'private') continue
          const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ').slice(0, 80) || m.from?.username || 'Telegram'
          const done = await db.tx(async t => {
            const [l] = await t.q(`DELETE FROM tg_links WHERE token_hash=$1 AND org_id=$2 AND expires_at>now() RETURNING user_id`, [sha(k[1]), c.org_id]); if (!l) return
            const [p] = await t.q('SELECT u.id,u.name,u.lang,o.name org_name FROM memberships m JOIN users u ON u.id=m.user_id JOIN orgs o ON o.id=m.org_id WHERE m.org_id=$1 AND m.user_id=$2', [c.org_id, l.user_id]); if (!p) return
            await t.q(`INSERT INTO tg_chats(org_id,user_id,chat_id,name) VALUES($1,$2,$3,$4) ON CONFLICT(org_id,user_id) DO UPDATE SET chat_id=excluded.chat_id,name=excluded.name,since=now(),level=CASE WHEN tg_chats.level='off' THEN 'important' ELSE tg_chats.level END`, [c.org_id, p.id, String(m.chat.id), name]); return p
          })
          if (done) { const l = L(done.lang); await say(token, String(m.chat.id), tgText((x, ...a) => translate(l, x, ...a), done.org_name, [{ text: translate(l, 'Akaun {0} sudah disambung. Alert kerja akan sampai di sini.', done.name), href: `${url}/akaun` }], url)).catch(() => {}) }
        }
        await db.q('UPDATE tg_config SET upd=greatest(upd,$2::bigint) WHERE org_id=$1', [c.org_id, Math.max(...got.map((x: any) => Number(x?.update_id) || 0)) + 1])
      } catch (e: any) { if (e instanceof WaError && e.how === 'off') await broken(c.org_id, e.message); else if (!(e instanceof WaError)) console.error('Telegram could not be read:', e?.message) }
    }))
  }
  async function collect(now: Date) {
    if (quiet(now)) return
    const due = `n.tg_at IS NULL AND n.read_at IS NULL AND n.kind<>'tg' AND n.created_at>$1::timestamptz-interval '24 hours' AND n.created_at>h.since AND (h.level='all' OR (h.level='important' AND n.kind=ANY($2::text[])))`
    const groups = await db.q(`SELECT u.id,u.name,u.email,u.lang,m.role,o.id org_id,o.name org_name,h.chat_id FROM notifications n JOIN tg_chats h ON h.org_id=n.org_id AND h.user_id=n.user_id JOIN tg_config c ON c.org_id=n.org_id AND c.error IS NULL JOIN users u ON u.id=n.user_id JOIN orgs o ON o.id=n.org_id JOIN memberships m ON m.org_id=o.id AND m.user_id=u.id
      WHERE has_mod(n.org_id,'chat') AND ${due} AND (h.sent_at IS NULL OR h.sent_at<=$1::timestamptz-interval '${GAP} minutes') GROUP BY u.id,m.role,o.id,h.chat_id HAVING min(n.created_at)<=$1::timestamptz-interval '${WAIT} minutes'`, [now.toISOString(), URGENT])
    for (const u of groups as any[]) await db.tx(async t => {
      const got = await t.q(`UPDATE notifications n SET tg_at=$1::timestamptz FROM tg_chats h WHERE h.org_id=n.org_id AND h.user_id=n.user_id AND n.user_id=$3 AND n.org_id=$4 AND ${due} RETURNING n.id`, [now.toISOString(), URGENT, u.id, u.org_id]), { rows, home } = await noticeRows(t, u, got.map(x => x.id), url); if (!rows.length) return
      await t.q('UPDATE tg_chats SET sent_at=$1 WHERE org_id=$2 AND user_id=$3', [now.toISOString(), u.org_id, u.id])
      await t.q('INSERT INTO tg_outbox(org_id,user_id,chat_id,text) VALUES($1,$2,$3,$4)', [u.org_id, u.id, u.chat_id, tgText((k, ...a) => translate(L(u.lang), k, ...a), u.org_name, rows, home)])
    })
  }
  async function deliver() {
    await db.q(`DELETE FROM tg_outbox WHERE created_at<now()-interval '12 hours' OR attempts>=5`)
    const orgs = await db.q(`SELECT DISTINCT b.org_id FROM tg_outbox b JOIN tg_config c ON c.org_id=b.org_id AND c.error IS NULL WHERE b.next_at<=now()`)
    await Promise.all(orgs.map(async ({ org_id }) => {
      for (let k = 0; k < 30; k++) {
        const c = await conf(org_id); if (!c || c.error) return
        const [m] = await db.q(`UPDATE tg_outbox SET attempts=attempts+1,next_at=now()+make_interval(mins=>(2^attempts)::int) WHERE id=(SELECT b.id FROM tg_outbox b JOIN tg_chats h ON h.org_id=b.org_id AND h.user_id=b.user_id AND h.chat_id=b.chat_id WHERE b.org_id=$1 AND b.next_at<=now() AND b.attempts<5 ORDER BY b.id LIMIT 1 FOR UPDATE OF b SKIP LOCKED) RETURNING *`, [org_id]); if (!m) return
        try { await say(unlock(c.token), m.chat_id, m.text); await db.q('UPDATE tg_config SET sent_at=now() WHERE org_id=$1', [org_id]) } catch (e: any) {
          const w = e instanceof WaError ? e : new WaError('maybe', 'Ralat dalaman'); console.error(`Telegram #${m.id} (company ${org_id}): ${w.message}`)
          if (w.how === 'off') { await broken(org_id, w.message); return }
          if (w.how === 'later') return
          if (w.how === 'gone') await db.q('DELETE FROM tg_chats WHERE org_id=$1 AND user_id=$2 AND chat_id=$3', [org_id, m.user_id, m.chat_id])
        }
        await db.q('DELETE FROM tg_outbox WHERE id=$1', [m.id])
      }
    }))
  }
  let busy = false, polling = false
  return {
    url, conf, bot, say, broken,
    async poll() { if (!url || polling) return; polling = true; try { await poll() } finally { polling = false } },
    async tick(now = new Date()) { if (!url || busy) return; busy = true; try { await collect(now); await deliver() } finally { busy = false } },
  }
}
export type Tg = ReturnType<typeof createTg>

type Kit = { db: DB; tg: Tg; fail: (s: 400 | 403 | 404 | 409, m: string) => never; body: any; limit: (k: string, max?: number) => void }
export function tgRoutes(app: Hono<any>, { db, tg, fail, body, limit }: Kit) {
  const admin = (c: any) => { const u = c.get('user'); if (u.role !== 'admin') fail(403, 'Hanya admin boleh buat ini'); return u }
  const why = (e: any): never => { if (e instanceof WaError) return fail(400, e.message); throw e }
  app.get('/api/telegram', async c => {
    const u = admin(c), [x] = await db.q('SELECT username,error,sent_at FROM tg_config WHERE org_id=$1', [u.org_id])
    return c.json({ url: !!tg.url, conf: x ? { ...x, ready: !x.error } : null, people: await db.q(`SELECT u.id,u.name,h.user_id IS NOT NULL AND h.level<>'off' "on" FROM memberships m JOIN users u ON u.id=m.user_id LEFT JOIN tg_chats h ON h.org_id=m.org_id AND h.user_id=m.user_id WHERE m.org_id=$1 ORDER BY 3 DESC,u.name`, [u.org_id]) })
  })
  app.put('/api/telegram', async c => {
    const u = admin(c), b = await body(c, z.object({ token: z.string().trim().regex(/^\d{5,20}:[\w-]{20,100}$/, 'Token ini tidak lengkap. Salin semuanya daripada BotFather.') })); limit('tg:' + u.org_id, 15)
    if (!tg.url) fail(400, 'Tetapkan APP_URL pada server dahulu supaya link dalam mesej boleh dibuka')
    try {
      const me = await tg.bot(b.token, 'getMe'), hook = await tg.bot(b.token, 'getWebhookInfo'); if (hook?.url) fail(409, 'Bot ini sudah digunakan oleh sistem lain. Buat bot baru untuk Selaras.')
      await db.tx(async t => {
        if ((await t.q('SELECT 1 FROM tg_config WHERE bot_id=$1 AND org_id<>$2', [me.id, u.org_id])).length) fail(409, 'Bot ini sudah digunakan oleh sistem lain. Buat bot baru untuk Selaras.')
        // Bot baru tidak boleh menghantar kepada orang yang belum menekan Start padanya.
        if ((await t.q('SELECT 1 FROM tg_config WHERE org_id=$1 AND bot_id<>$2', [u.org_id, me.id])).length) { await t.q('DELETE FROM tg_config WHERE org_id=$1', [u.org_id]); await t.q('DELETE FROM tg_chats WHERE org_id=$1', [u.org_id]); await t.q('DELETE FROM tg_outbox WHERE org_id=$1', [u.org_id]); await t.q('DELETE FROM tg_links WHERE org_id=$1', [u.org_id]) }
        await t.q('INSERT INTO tg_config(org_id,token,bot_id,username) VALUES($1,$2,$3,$4) ON CONFLICT(org_id) DO UPDATE SET token=excluded.token,username=excluded.username,error=NULL', [u.org_id, lock(b.token), me.id, String(me.username)])
      })
      return c.json({ username: me.username })
    } catch (e) { return why(e) }
  })
  app.delete('/api/telegram', async c => { const u = admin(c); await db.tx(async t => { for (const x of ['tg_config', 'tg_chats', 'tg_outbox', 'tg_links']) await t.q(`DELETE FROM ${x} WHERE org_id=$1`, [u.org_id]) }); return c.json({ ok: true }) })
  app.post('/api/telegram/test', async c => {
    const u = admin(c); limit('tgtest:' + u.id, 5); const x = await tg.conf(u.org_id), [h] = await db.q('SELECT chat_id FROM tg_chats WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]); if (!x || x.error) fail(400, 'Telegram syarikat ini belum sedia. Beritahu admin.'); if (!h) fail(400, 'Sambungkan Telegram anda di halaman Akaun dahulu')
    const tr = (k: string, ...a: unknown[]) => translate(L(u.lang), k, ...a)
    try { await tg.say(unlock(x!.token), h.chat_id, tgText(tr, u.org_name, [{ text: tr('Ini mesej ujian. Alert kerja akan sampai macam ini.'), href: tg.url }], tg.url)) } catch (e: any) { if (e.how === 'off') await tg.broken(u.org_id, e.message); if (e.how === 'gone') await db.q('DELETE FROM tg_chats WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]); if (e.how !== 'maybe') why(e) }
    return c.json({ ok: true })
  })
  app.get('/api/me/telegram', async c => {
    const u = c.get('user'), x = await tg.conf(u.org_id), [h] = await db.q('SELECT name,level FROM tg_chats WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]), [l] = await db.q('SELECT 1 FROM tg_links WHERE org_id=$1 AND user_id=$2 AND expires_at>now()', [u.org_id, u.id])
    return c.json({ on: !!x && !x.error, bot: x?.username ?? null, name: h?.name ?? null, level: h?.level ?? null, pending: !!l })
  })
  app.post('/api/me/telegram', async c => {
    const u = c.get('user'), x = await tg.conf(u.org_id); if (!x || x.error) fail(400, 'Telegram syarikat ini belum sedia. Beritahu admin.'); limit('tglink:' + u.id, 20)
    const token = randomBytes(24).toString('base64url'); await db.q('DELETE FROM tg_links WHERE (org_id=$1 AND user_id=$2) OR expires_at<now()', [u.org_id, u.id]); await db.q(`INSERT INTO tg_links(token_hash,org_id,user_id,expires_at) VALUES($1,$2,$3,now()+interval '30 minutes')`, [sha(token), u.org_id, u.id])
    return c.json({ href: `https://t.me/${x!.username}?start=${token}` })
  })
  app.patch('/api/me/telegram', async c => { const u = c.get('user'), b = await body(c, z.object({ level: z.enum(['important', 'all', 'off']) })); await db.q('UPDATE tg_chats SET level=$3 WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id, b.level]); return c.json({ ok: true }) })
  app.delete('/api/me/telegram', async c => { const u = c.get('user'); for (const x of ['tg_chats', 'tg_outbox', 'tg_links']) await db.q(`DELETE FROM ${x} WHERE org_id=$1 AND user_id=$2`, [u.org_id, u.id]); return c.json({ ok: true }) })
}
