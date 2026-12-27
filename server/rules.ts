import type { Hono } from 'hono'
import { z } from 'zod'
import { addDays, today, type DB } from './db.ts'
import { changeStatus, createItem, follow, ITEM, log, notify, people, project, type User } from './app.ts'
import { EVENTS, fill, matches, ROLES, type Act, type Event, type Who } from '../shared/rules.ts'
import { PRIORITIES } from '../shared/templates.ts'

// Rantaian: satu peraturan hanya jalan sekali bagi setiap perubahan asal, jadi dua peraturan tidak boleh memanggil satu sama lain tanpa henti.
export type Chain = { ran: Set<string>; made: number }
const MAX_MADE = 10
const stop = (m: string): never => { throw Object.assign(new Error(m), { status: 400 }) }
type More = { status?: number | null; quiet?: Map<number, any[]>; note?: string; key?: string }

export async function runRules(db: DB, u: User, p: any, iid: number, event: Event, more: More = {}) {
  const rules = await db.q(`SELECT * FROM rules WHERE project_id=$1 AND enabled AND event=$2 AND ($2<>'status' OR status_id=$3) ORDER BY id`, [p.id, event, more.status ?? null])
  const chain = u.chain ?? { ran: new Set<string>(), made: 0 }
  for (const r of rules) await one(db, { ...u, chain }, p, iid, r, more)
}
async function one(db: DB, u: User, p: any, iid: number, r: any, more: More) {
  const chain = u.chain!, makes = r.acts.some((a: Act) => a.kind === 'create'), tag = makes ? `${r.id}` : `${r.id}:${iid}`
  if (chain.ran.has(tag)) return
  const get = async () => (await db.q(`${ITEM} WHERE i.id=$1`, [iid]))[0]
  if (!matches(r.conds, await get())) return
  chain.ran.add(tag)
  const [run] = await db.q('INSERT INTO rule_runs(rule_id,item_id,key) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id', [r.id, iid, more.key ?? null]); if (!run) return
  const bad: string[] = []
  for (const a of r.acts as Act[]) {
    // Satu tindakan yang gagal tidak membatalkan perubahan orang itu, atau tindakan lain.
    await db.q('SAVEPOINT auto')
    try { await act(db, u, p, await get(), r, a, more) } catch (e: any) {
      await db.q('ROLLBACK TO SAVEPOINT auto'); if (!e?.status) console.error('Automation failed:', e); bad.push(e?.status ? e.message : 'Ralat server')
    }
    await db.q('RELEASE SAVEPOINT auto')
  }
  if (bad.length) await db.q('UPDATE rule_runs SET note=$1 WHERE id=$2', [[...new Set(bad)].join('\n'), run.id])
}
async function act(db: DB, u: User, p: any, i: any, r: any, a: Act, more: More) {
  const teller = more.key ? { ...u, id: 0 } : u // pencetus masa: penulis automation pun perlu diberitahu
  const who = (w: Who): number | null => w === 'assignee' ? i.assignee_id : w === 'reporter' ? i.reporter_id : w === 'lead' ? p.lead_id : w
  if (a.kind === 'assign') {
    const x = who(a.who), y = (await people(db, p)).find(y => y.id === x && y.role !== 'viewer') ?? stop('Orang ini tiada akses ke project'); if (y.id === i.assignee_id) return
    await db.q('UPDATE items SET assignee_id=$1,updated_at=now() WHERE id=$2', [y.id, i.id]); await follow(db, i.id, y.id); await log(db, i.id, null, `automation: tugaskan kepada ${y.name}`)
    const job = { id: i.id, text: `Ditugaskan kepada anda: ${i.code} ${i.title}` }
    if (more.quiet) more.quiet.set(y.id, [...more.quiet.get(y.id) ?? [], job]); else await notify(db, u, [y.id], i.id, 'assigned', job.text)
  } else if (a.kind === 'notify') {
    const all = (await people(db, p)).filter(x => !x.guest), to = [...new Set(a.who.map(who))].map(x => all.find(y => y.id === x)).filter(Boolean); if (!to.length) stop('Tiada siapa untuk diberitahu')
    const text = `${a.text ? fill(a.text, i) : more.note}: ${i.code} ${i.title}`
    for (const x of to) if (x.id !== teller.id) {
      // Tindakan pukal: tiga alert pertama penuh, selebihnya satu baris kiraan.
      const [{ n }] = await db.q(`SELECT count(*)::int n FROM notifications WHERE user_id=$1 AND kind='auto' AND created_at=now() AND item_id IS NOT NULL`, [x.id])
      if (n < 3) await notify(db, teller, [x.id], i.id, 'auto', text)
      else await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link,dedupe) VALUES($1,$2,'auto','1 lagi kerja daripada automation',$3,'auto:'||$2::int||':'||txid_current()) ON CONFLICT(dedupe) DO UPDATE SET text=(split_part(notifications.text,' ',1)::int+1)||' lagi kerja daripada automation'`, [p.org_id, x.id, `/p/${p.id}`])
    }
    await log(db, i.id, null, `automation: beritahu ${to.map(x => x.name).join(', ')}`)
  } else if (a.kind === 'status') {
    if (i.status_id === a.status_id) return
    if (!(await db.q('SELECT 1 FROM statuses WHERE id=$1 AND project_id=$2', [a.status_id, p.id])).length) stop('Status dalam automation ini sudah dipadam')
    await log(db, i.id, null, `automation: ${r.name || 'tukar status'}`); await changeStatus(db, u, p, i, a.status_id)
  } else if (a.kind === 'priority') {
    if (i.priority === a.value) return
    await db.q('UPDATE items SET priority=$1,updated_at=now() WHERE id=$2', [a.value, i.id]); await log(db, i.id, null, `automation: keutamaan ${PRIORITIES[a.value]}`)
  } else if (a.kind === 'due_in') {
    const d = addDays(today(), a.days); await db.q('UPDATE items SET due_date=$1,start_date=least(start_date,$1),updated_at=now() WHERE id=$2', [d, i.id]); await log(db, i.id, null, `automation: tarikh siap ${d}`)
  } else if (a.kind === 'comment') await db.q('INSERT INTO comments(item_id,body) VALUES($1,$2)', [i.id, fill(a.text, i)])
  else {
    const sub = a.to === 'sub'; if (sub && i.parent_id) return
    if (u.chain!.made >= MAX_MADE) stop('Terlalu banyak kerja dibuat sekali gus'); u.chain!.made++
    let to = p
    if (!sub && a.to !== p.id) {
      // Hak ke project lain datang daripada orang yang menulis automation, dan disemak setiap kali.
      const [by] = await db.q('SELECT u.id,u.name,u.email,m.role,m.org_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND u.id=$2', [p.org_id, r.by_id]) as User[]
      to = by ? await project(db, by, a.to as number, 'write').catch(() => null) : null; if (!to || to.archived) stop('Project tujuan tidak boleh dicapai')
    }
    const x = a.who === null ? null : who(a.who), ok = x && (await people(db, to)).some(y => y.id === x && y.role !== 'viewer') ? x : null
    const nid = await createItem(db, u, to, { title: fill(a.title, i).slice(0, 300), description: sub ? '' : `${i.code} ${i.title}`, assignee_id: ok, due_date: a.days === null ? null : addDays(today(), a.days), ...(sub ? { parent_id: i.id } : {}) }, more.quiet)
    const [n] = await db.q(`SELECT p.key||'-'||i.num code FROM items i JOIN projects p ON p.id=i.project_id WHERE i.id=$1`, [nid])
    await db.q(`UPDATE activity SET user_id=NULL,text=$2 WHERE item_id=$1 AND text='cipta kerja ini'`, [nid, `dibuat oleh automation daripada ${i.code}`]); await log(db, i.id, null, `automation: buat ${n.code}`)
  }
}

// Pencetus masa. Kunci tarikh memastikan setiap kerja hanya kena sekali bagi setiap tarikh siap.
export async function runTimed(db: DB, now = new Date()) {
  const d = today(now)
  const list = await db.q(`SELECT r.id rid,i.id iid,i.due_date due FROM rules r JOIN projects p ON p.id=r.project_id JOIN items i ON i.project_id=p.id WHERE r.enabled AND NOT p.archived AND i.done_at IS NULL
    AND ((r.event='soon' AND i.due_date BETWEEN $1::date AND $1::date+r.days) OR (r.event='late' AND i.due_date BETWEEN $1::date-r.days-3 AND $1::date-r.days))
    AND NOT EXISTS(SELECT 1 FROM rule_runs x WHERE x.rule_id=r.id AND x.item_id=i.id AND x.key=i.due_date::text) ORDER BY r.id,i.id LIMIT 2000`, [d])
  for (const x of list) try {
    await db.tx(async t => {
      const [r] = await t.q('SELECT * FROM rules WHERE id=$1 AND enabled', [x.rid]), [i] = await t.q('SELECT due_date,project_id FROM items WHERE id=$1 AND done_at IS NULL FOR UPDATE', [x.iid]); if (!r || i?.due_date !== x.due) return
      const [p] = await t.q('SELECT * FROM projects WHERE id=$1', [i.project_id])
      const [u] = await t.q(`SELECT u.id,u.name,u.email,u.lang,m.role,m.org_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY (u.id=$2) DESC,(u.id=$3) DESC,(m.role='admin') DESC,u.id LIMIT 1`, [p.org_id, r.by_id, p.lead_id]) as User[]
      const quiet = new Map<number, any[]>()
      await one(t, { ...u, chain: { ran: new Set(), made: 0 } }, p, x.iid, r, { key: x.due, quiet, note: r.event === 'late' ? `Lewat ${r.days} hari` : r.days ? `Perlu siap dalam ${r.days} hari` : 'Perlu siap hari ini' })
      for (const [w, l] of quiet) for (const j of l) await notify(t, { ...u, id: 0 }, [w], j.id, 'assigned', j.text)
    })
  } catch (e) { console.error('Automation failed:', e) }
  await db.q(`DELETE FROM rule_runs WHERE at<now()-interval '180 days'`)
}

type Kit = { db: DB; fail: (s: 400 | 403 | 404, m: string) => never; body: any; num: any }
export function ruleRoutes(app: Hono<any>, { db, fail, body, num }: Kit) {
  const id = z.number().int().positive(), who = z.union([id, z.enum(ROLES)]), days = z.number().int().min(0, 'Isi bilangan hari antara 0 dan 365').max(365, 'Isi bilangan hari antara 0 dan 365'), text = (n: number) => z.string().trim().max(n)
  const deed = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('assign'), who }), z.object({ kind: z.literal('notify'), who: z.array(who).min(1, 'Pilih siapa yang perlu diberitahu').max(30), text: text(200) }),
    z.object({ kind: z.literal('status'), status_id: id }), z.object({ kind: z.literal('priority'), value: z.number().int().min(0).max(3) }), z.object({ kind: z.literal('due_in'), days }),
    z.object({ kind: z.literal('comment'), text: text(2000).min(1, 'Tulis komen dahulu') }),
    z.object({ kind: z.literal('create'), to: z.union([id, z.literal('sub')]), title: text(300).min(1, 'Tajuk wajib diisi'), who: who.nullable(), days: days.nullable() }),
  ])
  const cond = z.discriminatedUnion('k', [
    z.object({ k: z.literal('type'), v: z.array(z.string().max(80)).min(1, 'Lengkapkan syarat').max(50) }), z.object({ k: z.literal('priority'), v: z.array(z.number().int().min(0).max(3)).min(1, 'Lengkapkan syarat') }),
    z.object({ k: z.literal('assignee'), v: z.array(z.union([id, z.literal('none')])).min(1, 'Lengkapkan syarat').max(50) }),
    z.object({ k: z.literal('field'), id: z.string().max(20), op: z.enum(['is', 'gt', 'lt', 'set', 'empty']), v: z.union([z.string().max(500), z.number(), z.boolean(), z.null()]) }),
  ])
  const shape = z.object({ name: text(80), event: z.enum(EVENTS), status_id: id.nullable(), days, conds: z.array(cond).max(5), acts: z.array(deed).min(1, 'Tambah sekurang-kurangnya satu tindakan').max(5, 'Satu automation boleh ada 5 tindakan sahaja') })
  const check = async (u: User, p: any, b: z.infer<typeof shape>) => {
    const st = (await db.q('SELECT id FROM statuses WHERE project_id=$1', [p.id])).map(x => x.id), all = (await people(db, p)).filter(x => !x.guest), fields = await db.q('SELECT id,kind FROM fields WHERE project_id=$1', [p.id])
    if (b.event === 'status' && !st.includes(b.status_id)) fail(400, 'Pilih status')
    for (const c of b.conds) if (c.k === 'field') { const f = fields.find(f => String(f.id) === c.id) ?? fail(400, 'Field tidak sah'); if (!['set', 'empty'].includes(c.op) && (c.v === null || c.v === '' || (['number', 'money'].includes(f.kind) ? typeof c.v !== 'number' : f.kind === 'checkbox' ? typeof c.v !== 'boolean' : typeof c.v !== 'string'))) fail(400, 'Lengkapkan syarat'); if (['gt', 'lt'].includes(c.op) && !['number', 'money', 'date'].includes(f.kind)) fail(400, 'Lengkapkan syarat') }
    const okay = (l: any[], w: any, edit: boolean) => typeof w !== 'number' || l.some(x => x.id === w && (!edit || x.role !== 'viewer'))
    for (const a of b.acts) {
      if (a.kind === 'assign' && !okay(all, a.who, true) || a.kind === 'notify' && !a.who.every(w => okay(all, w, false))) fail(400, 'Pilih orang yang ada akses')
      if (a.kind === 'status' && (!st.includes(a.status_id) || b.event === 'status' && a.status_id === b.status_id)) fail(400, 'Pilih status lain')
      if (a.kind === 'create') { const to = a.to === 'sub' || a.to === p.id ? p : await project(db, u, a.to, 'write'); if (!okay(await people(db, to), a.who, true)) fail(400, 'Pilih orang yang ada akses') }
    }
    return [p.id, b.name, b.event, b.event === 'status' ? b.status_id : null, b.event === 'soon' || b.event === 'late' ? b.event === 'late' ? Math.max(1, b.days) : b.days : 0, JSON.stringify(b.conds), JSON.stringify(b.acts), u.id]
  }
  const own = (c: any) => project(db, c.get('user'), num(c), 'manage')
  app.get('/api/projects/:id/rules', async c => { const p = await own(c); return c.json(await db.q(`SELECT r.*,(SELECT count(*)::int FROM rule_runs x WHERE x.rule_id=r.id) runs,l.at last_at,l.note last_note FROM rules r LEFT JOIN LATERAL(SELECT at,note FROM rule_runs x WHERE x.rule_id=r.id ORDER BY x.id DESC LIMIT 1) l ON true WHERE r.project_id=$1 ORDER BY r.id`, [p.id])) })
  app.post('/api/projects/:id/rules', async c => {
    const u = c.get('user'), p = await own(c), v = await check(u, p, await body(c, shape)); if ((await db.q('SELECT count(*)::int n FROM rules WHERE project_id=$1', [p.id]))[0].n >= 50) fail(400, 'Satu project boleh ada 50 automation sahaja')
    return c.json((await db.q('INSERT INTO rules(project_id,name,event,status_id,days,conds,acts,by_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', v))[0])
  })
  app.patch('/api/projects/:id/rules/:rid', async c => {
    const u = c.get('user'), p = await own(c), rid = num(c, 'rid'), b = await body(c, z.union([z.strictObject({ enabled: z.boolean() }), shape])), l = 'enabled' in b ? await db.q('UPDATE rules SET enabled=$3 WHERE id=$1 AND project_id=$2 RETURNING id', [rid, p.id, b.enabled])
      : await db.q('UPDATE rules SET name=$2,event=$3,status_id=$4,days=$5,conds=$6,acts=$7,by_id=$8 WHERE project_id=$1 AND id=$9 RETURNING id', [...await check(u, p, b), rid])
    if (!l.length) fail(404, 'Automation tidak dijumpai'); return c.json({ ok: true })
  })
  app.delete('/api/projects/:id/rules/:rid', async c => { const p = await own(c); await db.q('DELETE FROM rules WHERE id=$1 AND project_id=$2', [num(c, 'rid'), p.id]); return c.json({ ok: true }) })
  app.get('/api/projects/:id/rules/:rid/runs', async c => { const p = await own(c); return c.json(await db.q(`SELECT x.id,x.at,x.note,i.id item_id,i.title,p.key||'-'||i.num code FROM rule_runs x JOIN rules r ON r.id=x.rule_id JOIN items i ON i.id=x.item_id JOIN projects p ON p.id=i.project_id WHERE r.id=$1 AND r.project_id=$2 ORDER BY x.id DESC LIMIT 30`, [num(c, 'rid'), p.id])) })
}
