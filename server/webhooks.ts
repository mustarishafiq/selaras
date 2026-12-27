// Webhook keluar. Trigger dalam db.ts mencatat setiap perubahan, tick() menukarnya kepada mesej dan menghantarnya.
// Tandatangan ikut Standard Webhooks (standardwebhooks.com).
import { createHmac, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { request as http } from 'node:http'
import { request as https } from 'node:https'
import { isIP } from 'node:net'
import type { Hono } from 'hono'
import { z } from 'zod'
import { EVENTS, HOOK, PRIO } from '../shared/api.ts'
import { shaped } from './api.ts'
import type { User } from './app.ts'
import type { DB } from './db.ts'
import { isPublic } from './mail.ts'
import { lock, unlock, WaError } from './wa.ts'

export type Post = (url: string, headers: Record<string, string>, body: string | Buffer) => Promise<{ status: number; reply: string }>
const inHouse = () => process.env.ALLOW_PRIVATE_WEBHOOKS === '1'
export const goodUrl = (s: string) => { try { const u = new URL(s); return u.protocol === 'https:' || (inHouse() && u.protocol === 'http:') } catch { return false } }
// Sambung hanya ke alamat yang sudah disemak, dan jangan ikut redirect, supaya webhook tidak boleh mencapai rangkaian dalaman.
export const post: Post = async (url, headers, body) => {
  if (!goodUrl(url)) throw new WaError('no', 'Alamat webhook mesti bermula dengan https://')
  const u = new URL(url), host = u.hostname.replace(/^\[|\]$/g, ''), v = isIP(host), all = v ? [{ address: host, family: v }] : await lookup(host, { all: true }).catch(() => [])
  if (!all.length) throw new WaError('later', 'Alamat webhook ini tidak dijumpai')
  if (!inHouse() && !all.every(a => isPublic(a.address))) throw new WaError('no', 'Alamat webhook ini berada dalam rangkaian dalaman dan tidak dibenarkan')
  return new Promise((ok, no) => {
    const q = (u.protocol === 'http:' ? http : https)(u, { method: 'POST', headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) }, agent: false, signal: AbortSignal.timeout(10_000), lookup: (_h: string, o: any, cb: any) => o?.all ? cb(null, all) : cb(null, all[0].address, all[0].family) } as any, r => {
      let s = ''; const end = () => ok({ status: r.statusCode ?? 0, reply: s.slice(0, 1000) }); r.setEncoding('utf8'); r.on('data', d => { if (s.length < 4000) s += d; else { r.destroy(); end() } }); r.on('end', end); r.on('error', no)
    }); q.on('error', no); q.end(body)
  })
}
const why = (e: any) => e instanceof WaError ? e.message : e?.name === 'AbortError' || e?.name === 'TimeoutError' || e?.code === 'ABORT_ERR' ? 'Tiada jawapan dalam 10 saat' : /CERT|SSL|TLS|self.signed/i.test(`${e?.code} ${e?.message}`) ? 'Sijil keselamatan alamat ini tidak sah' : 'Alamat ini tidak dapat dihubungi'
export const newSecret = () => 'whsec_' + randomBytes(32).toString('base64')
export const signed = (secret: string, id: string, at: number, body: string) => 'v1,' + createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${at}.${body}`).digest('base64')
// Cuba semula selepas 1 minit, 5 minit, 30 minit, 2 jam, 6 jam dan 12 jam.
const WAIT = [1, 5, 30, 120, 360, 720]

export function createHooks(db: DB, { url: base = process.env.APP_URL ?? '', call = post as Post } = {}) {
  const url = base.replace(/\/+$/, ''), busy = new Set<number>(); let swept = 0
  const send = async (h: any, s: { id: string; body: string }) => {
    const at = Math.floor(Date.now() / 1000), t = Date.now()
    try { const r = await call(h.url, { 'content-type': 'application/json', 'user-agent': 'Selaras-Webhook/1', 'webhook-id': s.id, 'webhook-timestamp': String(at), 'webhook-signature': signed(unlock(h.secret), s.id, at, s.body) }, s.body); return { ok: r.status >= 200 && r.status < 300, status: r.status as number | null, reply: r.reply, ms: Date.now() - t, error: r.status >= 200 && r.status < 300 ? null : `Alamat itu menjawab ${r.status}` } }
    catch (e) { return { ok: false, status: null, reply: '', ms: Date.now() - t, error: why(e) } }
  }
  // Satu tx boleh mengubah satu kerja beberapa kali (cipta, tugaskan, automation). Ia digabung menjadi satu mesej.
  const fan = () => db.tx(async t => {
    if (!(await t.q('SELECT pg_try_advisory_xact_lock(7352712) ok'))[0].ok) return
    const ev = await t.q(`DELETE FROM hook_events WHERE at IN(SELECT at FROM hook_events ORDER BY id LIMIT 500) RETURNING *,at::text stamp,coalesce(actor,CASE WHEN kind<>'comment' THEN (SELECT a.user_id FROM activity a WHERE a.item_id=hook_events.item_id AND a.created_at=hook_events.at AND a.user_id IS NOT NULL ORDER BY a.id LIMIT 1) END) by_id`)
    if (!ev.length) return
    ev.sort((a, b) => Number(a.id) - Number(b.id))
    const hooks = await t.q('SELECT w.*,o.name org_name FROM webhooks w JOIN orgs o ON o.id=w.org_id WHERE w.enabled AND w.org_id=ANY($1::int[]) AND has_mod(w.org_id,\'api\')', [[...new Set(ev.map(e => e.org_id))]]); if (!hooks.length) return
    const jobs = new Map<string, any>()
    for (const e of ev) {
      const k = ['comment', 'asked', 'decided'].includes(e.kind) ? 'e' + e.id : e.item_id + '@' + e.stamp, j = jobs.get(k)
      if (!j) jobs.set(k, { ...e, diff: e.kind === 'updated' ? { ...e.data } : {} })
      else if (e.kind === 'deleted') Object.assign(j, { kind: 'deleted', data: e.data })
      else if (j.kind === 'updated') for (const [f, [a, b]] of Object.entries<any>(e.data)) j.diff[f] = [f in j.diff ? j.diff[f][0] : a, b]
    }
    const ids = (f: string) => [...new Set([...jobs.values()].flatMap(j => (j.diff[f] ?? []) as (number | null)[]).filter(x => x !== null))]
    const map = async (sql: string, list: unknown[]) => new Map<number, any>(list.length ? (await t.q(sql, [list])).map(x => [x.id, x]) : [])
    const items = new Map((await shaped(t, url, 'i.id=ANY($1::int[])', [[...new Set(ev.map(e => e.item_id))]])).map(x => [x.id, x]))
    const st = await map('SELECT id,name,category FROM statuses WHERE id=ANY($1::int[])', ids('status_id')), sp = await map('SELECT id,name FROM sprints WHERE id=ANY($1::int[])', ids('sprint_id')), rl = await map('SELECT id,name FROM releases WHERE id=ANY($1::int[])', ids('release_id')), us = await map('SELECT id,name,email FROM users WHERE id=ANY($1::int[])', [...ids('assignee_id'), ...[...jobs.values()].map(j => j.by_id).filter(Boolean)])
    const up = await map(`SELECT i.id,p.key||'-'||i.num code FROM items i JOIN projects p ON p.id=i.project_id WHERE i.id=ANY($1::int[])`, ids('parent_id')), fs = await map('SELECT id,name FROM fields WHERE project_id=ANY($1::int[])', [...new Set(ev.map(e => e.project_id))])
    const AS: Record<string, [string, (x: any) => any]> = { status_id: ['status', x => st.get(x)], assignee_id: ['assignee', x => us.get(x)], sprint_id: ['sprint', x => sp.get(x)], release_id: ['release', x => rl.get(x)], parent_id: ['parent', x => up.get(x)?.code], priority: ['priority', x => PRIO[x]], estimate: ['estimate_minutes', x => x] }
    for (const j of jobs.values()) {
      const item = j.kind === 'deleted' ? { id: j.item_id, ...j.data } : items.get(j.item_id); if (!item) continue
      const changes: any = {}
      for (const [f, [a, b]] of Object.entries<any>(j.diff)) {
        if (JSON.stringify(a) === JSON.stringify(b)) continue
        if (f === 'vals') { for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) if (fs.has(+k) && JSON.stringify(a?.[k] ?? null) !== JSON.stringify(b?.[k] ?? null)) (changes.fields ??= {})[fs.get(+k).name] = { from: a?.[k] ?? null, to: b?.[k] ?? null } }
        else { const [n, g] = AS[f] ?? [f, (x: any) => x]; changes[n] = { from: a === null ? null : g(a) ?? null, to: b === null ? null : g(b) ?? null } }
      }
      if (j.kind === 'updated' && !Object.keys(changes).length) continue
      const names = j.kind === 'updated' ? changes.status ? ['item.status_changed', 'item.updated'] : ['item.updated'] : [{ created: 'item.created', deleted: 'item.deleted', comment: 'comment.created', asked: 'approval.requested', decided: 'approval.decided' }[j.kind as string]!]
      let more: any = {}
      if (j.kind === 'updated') more = { changes }
      if (j.kind === 'comment') { const [k] = await t.q('SELECT id,body AS text,shared,created_at FROM comments WHERE id=$1', [j.data.id]); if (!k) continue; more = { comment: k } }
      if (j.kind === 'asked' || j.kind === 'decided') { const [a] = await t.q(`SELECT a.id,a.state,a.note,json_build_object('id',s.id,'name',s.name,'category',s.category) status FROM approvals a JOIN statuses s ON s.id=a.status_id WHERE a.id=$1`, [j.data.id]); if (!a) continue; more = { approval: { ...a, state: j.kind === 'asked' ? 'pending' : a.state } } }
      for (const h of hooks) {
        // Setiap webhook menerima satu mesej sahaja bagi satu perubahan, dengan nama yang paling tepat.
        const event = names.find(n => h.events.includes(n)); if (!event || h.org_id !== j.org_id || (h.project_ids && !h.project_ids.includes(j.project_id))) continue
        await t.q('INSERT INTO hook_sends(webhook_id,event,code,body) VALUES($1,$2,$3,$4)', [h.id, event, item.code, JSON.stringify({ id: 'evt_' + j.id, event, at: j.at, company: { id: h.org_id, name: h.org_name }, actor: us.get(j.by_id) ?? null, item, ...more })])
      }
    }
  })
  const stop = async (h: any, error: string) => {
    await db.tx(async t => {
      if (!(await t.q('UPDATE webhooks SET enabled=false,error=$2 WHERE id=$1 AND enabled RETURNING 1', [h.id, error])).length) return
      await t.q(`UPDATE hook_sends SET state='bad' WHERE webhook_id=$1 AND state='wait'`, [h.id])
      await t.q(`INSERT INTO notifications(org_id,user_id,kind,text,link) SELECT $1,user_id,'hook',$2,'/syarikat/webhook' FROM memberships WHERE org_id=$1 AND role='admin'`, [h.org_id, `Webhook dimatikan kerana gagal: ${h.name}`])
    })
  }
  const deliver = async (h: any) => {
    const end = Date.now() + 25_000
    while (Date.now() < end) {
      const [s] = await db.q(`UPDATE hook_sends SET attempts=attempts+1,next_at=now()+interval '2 minutes' WHERE id=(SELECT s.id FROM hook_sends s JOIN webhooks w ON w.id=s.webhook_id AND w.enabled WHERE s.webhook_id=$1 AND s.state='wait' AND s.next_at<=now() ORDER BY s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED) RETURNING *`, [h.id]); if (!s) return
      const r = await send(h, { id: 'msg_' + s.id, body: s.body }), again = !r.ok && r.status !== 410 && s.attempts <= WAIT.length
      await db.q(`UPDATE hook_sends SET state=$2,status=$3,reply=$4,ms=$5,tried_at=now(),next_at=now()+make_interval(mins=>$6::int) WHERE id=$1`, [s.id, r.ok ? 'ok' : again ? 'wait' : 'bad', r.status, clean(r.error && !r.status ? r.error : r.reply), r.ms, WAIT[s.attempts - 1] ?? 0])
      if (r.ok) { await db.q('UPDATE webhooks SET sent_at=now(),error=NULL,bad_since=NULL WHERE id=$1', [h.id]); continue }
      const [w] = await db.q(`UPDATE webhooks SET error=$2,bad_since=coalesce(bad_since,now()) WHERE id=$1 RETURNING bad_since<now()-interval '3 days' old`, [h.id, r.error])
      if (r.status === 410 || w?.old) await stop(h, r.error!)
      return
    }
  }
  return {
    send,
    tick: async () => {
      await fan()
      if (Date.now() - swept > 36e5) { swept = Date.now(); await db.q(`DELETE FROM hook_sends WHERE created_at<now()-interval '7 days' AND state<>'wait'`) }
      const due = await db.q(`SELECT w.* FROM webhooks w WHERE w.enabled AND has_mod(w.org_id,'api') AND EXISTS(SELECT 1 FROM hook_sends s WHERE s.webhook_id=w.id AND s.state='wait' AND s.next_at<=now())`)
      await Promise.all(due.filter(h => !busy.has(h.id)).slice(0, 20).map(async h => { busy.add(h.id); try { await deliver(h) } finally { busy.delete(h.id) } }))
    },
  }
}
const clean = (s: string) => s.replaceAll('\0', '').slice(0, 1000)
export type Hooks = ReturnType<typeof createHooks>

export function hookRoutes(app: Hono<any>, { db, hooks, fail, body, num, admin }: { db: DB; hooks: Hooks; fail: any; body: any; num: any; admin: (c: any) => User }) {
  const shape = z.object({ name: z.string().trim().min(1, 'Wajib diisi').max(80), url: z.string().trim().max(2000).refine(goodUrl, 'Alamat webhook mesti bermula dengan https://'), events: z.array(z.enum(EVENTS)).min(1, 'Pilih sekurang-kurangnya satu peristiwa'), project_ids: z.array(z.number().int().positive()).min(1, 'Pilih sekurang-kurangnya satu project').max(200).nullable() })
  const mine = async (c: any) => { const u = admin(c), [h] = await db.q('SELECT * FROM webhooks WHERE id=$1 AND org_id=$2', [num(c), u.org_id]); return h ?? fail(404, 'Webhook tidak dijumpai') }
  const ours = async (u: User, ids: number[] | null) => { if (ids && (await db.q('SELECT count(*)::int n FROM projects WHERE org_id=$1 AND id=ANY($2::int[])', [u.org_id, ids]))[0].n !== new Set(ids).size) fail(400, 'Project tidak dijumpai') }
  app.get('/api/webhooks', async c => c.json(await db.q(`SELECT w.id,w.name,w.url,w.events,w.project_ids,w.enabled,w.error,w.sent_at,w.created_at,(SELECT coalesce(json_agg(x.state ORDER BY x.id),'[]') FROM (SELECT s.id,s.state FROM hook_sends s WHERE s.webhook_id=w.id ORDER BY s.id DESC LIMIT 24) x) recent FROM webhooks w WHERE w.org_id=$1 ORDER BY w.id`, [admin(c).org_id])))
  app.post('/api/webhooks', async c => {
    const u = admin(c), b = await body(c, shape); await ours(u, b.project_ids); if ((await db.q('SELECT count(*)::int n FROM webhooks WHERE org_id=$1', [u.org_id]))[0].n >= 20) fail(400, 'Setiap syarikat boleh ada 20 webhook sahaja')
    const secret = newSecret(), [h] = await db.q('INSERT INTO webhooks(org_id,name,url,secret,events,project_ids) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [u.org_id, b.name, b.url, lock(secret), JSON.stringify(b.events), b.project_ids && JSON.stringify(b.project_ids)])
    return c.json({ id: h.id, secret })
  })
  app.patch('/api/webhooks/:id', async c => {
    const h = await mine(c), b: any = await body(c, shape.extend({ enabled: z.boolean() }).partial()); await ours(c.get('user'), b.project_ids ?? null)
    const set: any = { ...b, ...(b.events ? { events: JSON.stringify(b.events) } : {}), ...(b.project_ids ? { project_ids: JSON.stringify(b.project_ids) } : {}) }; if (b.enabled !== undefined || b.url) Object.assign(set, { error: null, bad_since: null })
    const ks = Object.keys(set); if (ks.length) await db.q(`UPDATE webhooks SET ${ks.map((k, n) => `${k}=$${n + 2}`).join(',')} WHERE id=$1`, [h.id, ...ks.map(k => set[k])])
    if (b.enabled === false) await db.q(`UPDATE hook_sends SET state='bad' WHERE webhook_id=$1 AND state='wait'`, [h.id]); return c.json({ ok: true })
  })
  app.delete('/api/webhooks/:id', async c => { const h = await mine(c); await db.q('DELETE FROM webhooks WHERE id=$1', [h.id]); return c.json({ ok: true }) })
  app.get('/api/webhooks/:id/secret', async c => { c.header('cache-control', 'no-store'); const h = await mine(c); try { return c.json({ secret: unlock(h.secret) }) } catch { return fail(400, 'Rahsia ini tidak dapat dibuka. Buat rahsia baru.') } })
  app.post('/api/webhooks/:id/secret', async c => { const h = await mine(c), secret = newSecret(); await db.q('UPDATE webhooks SET secret=$2 WHERE id=$1', [h.id, lock(secret)]); return c.json({ secret }) })
  app.post('/api/webhooks/:id/test', async c => {
    const u = admin(c), h = await mine(c); if ((await db.q(`SELECT count(*)::int n FROM hook_sends WHERE webhook_id=$1 AND event='test' AND created_at>now()-interval '10 minutes'`, [h.id]))[0].n >= 20) fail(429, 'Terlalu banyak cubaan. Cuba semula dalam 15 minit.')
    const text = JSON.stringify({ ...HOOK, id: 'evt_test', event: 'test', at: new Date().toISOString(), company: { id: u.org_id, name: u.org_name }, actor: { id: u.id, name: u.name, email: u.email } })
    const [s] = await db.q(`INSERT INTO hook_sends(webhook_id,event,body,state,attempts,tried_at) VALUES($1,'test',$2,'bad',1,now()) RETURNING id`, [h.id, text]), r = await hooks.send(h, { id: 'msg_' + s.id, body: text })
    await db.q('UPDATE hook_sends SET state=$2,status=$3,reply=$4,ms=$5 WHERE id=$1', [s.id, r.ok ? 'ok' : 'bad', r.status, clean(r.error && !r.status ? r.error : r.reply), r.ms])
    if (r.ok) await db.q('UPDATE webhooks SET sent_at=now(),error=NULL,bad_since=NULL WHERE id=$1', [h.id]); return c.json({ ok: r.ok, status: r.status, ms: r.ms, error: r.error })
  })
  app.get('/api/webhooks/:id/sends', async c => { const h = await mine(c); return c.json(await db.q('SELECT id,event,code,state,attempts,status,ms,created_at,tried_at,next_at FROM hook_sends WHERE webhook_id=$1 ORDER BY id DESC LIMIT 50', [h.id])) })
  app.get('/api/webhooks/:id/sends/:sid', async c => { const h = await mine(c), [s] = await db.q('SELECT * FROM hook_sends WHERE id=$1 AND webhook_id=$2', [num(c, 'sid'), h.id]); return c.json(s ?? fail(404, 'Tidak dijumpai')) })
  app.post('/api/webhooks/:id/sends/:sid/again', async c => {
    const h = await mine(c); if (!h.enabled) fail(400, 'Hidupkan webhook ini dahulu')
    if (!(await db.q(`UPDATE hook_sends SET state='wait',attempts=0,next_at=now() WHERE id=$1 AND webhook_id=$2 AND event<>'test' RETURNING 1`, [num(c, 'sid'), h.id])).length) fail(404, 'Tidak dijumpai'); return c.json({ ok: true })
  })
}
