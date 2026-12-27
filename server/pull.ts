// Ambil kerja terus dari Jira, Trello atau Asana. Token hanya digunakan untuk permintaan itu: tidak disimpan dan tidak dilog.
import type { Hono } from 'hono'
import { z } from 'zod'
import { MAX_IMPORT } from '../shared/import.ts'
import { asana, jira, trello } from '../shared/pull.ts'
import type { DB } from './db.ts'

export type Pull = (url: string, init: RequestInit) => Promise<Response>
type Kit = { db: DB; fail: (s: 400 | 403 | 404 | 409 | 413 | 429, m: string) => never; body: any; num: any; project: any; people: any; limit: (k: string, max?: number) => void; call?: Pull }
const token = z.string().trim().min(8, 'Token tidak lengkap').max(2000).regex(/^[\x21-\x7e]+$/, 'Token tidak lengkap')
const Ask = z.discriminatedUnion('source', [
  // Hanya alamat Atlassian diterima, supaya borang ini tidak boleh digunakan untuk mencapai server lain.
  z.object({ source: z.literal('jira'), site: z.string().trim().toLowerCase().transform(s => s.replace(/^https?:\/\//, '').replace(/\/.*$/, '')).pipe(z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/, 'Alamat Jira mesti seperti syarikat.atlassian.net')), email: z.email('Email tidak sah').max(200), token, board: z.string().regex(/^[A-Z][A-Z0-9_]{0,60}$/i).optional() }),
  z.object({ source: z.literal('trello'), key: token, token, board: z.string().regex(/^[a-f0-9]{24}$/).optional() }),
  z.object({ source: z.literal('asana'), token, board: z.string().regex(/^\d{1,30}$/).optional() }),
])
export function pullRoutes(app: Hono<any>, { db, fail, body, num, project, people, limit, call = fetch }: Kit) {
  const NAME = { jira: 'Jira', trello: 'Trello', asana: 'Asana' }
  app.post('/api/projects/:id/pull', async c => {
    const u = c.get('user'), p = await project(db, u, num(c), 'write'); limit('pull:' + u.id, 40); if (p.archived) fail(400, 'Project ini sudah diarkibkan'); const b: z.infer<typeof Ask> = await body(c, Ask), nm = NAME[b.source], stop = Date.now() + 100_000
    const head: Record<string, string> = { accept: 'application/json', authorization: b.source === 'jira' ? 'Basic ' + Buffer.from(`${b.email}:${b.token}`).toString('base64') : b.source === 'asana' ? `Bearer ${b.token}` : `OAuth oauth_consumer_key="${encodeURIComponent(b.key)}", oauth_token="${encodeURIComponent(b.token)}"` }
    const base = b.source === 'jira' ? `https://${b.site}/rest/api/3` : b.source === 'trello' ? 'https://api.trello.com/1' : 'https://app.asana.com/api/1.0'
    const get = async (path: string, q: Record<string, string | number> = {}): Promise<any> => {
      for (let n = 0; ; n++) {
        if (Date.now() > stop) fail(400, `${nm} mengambil masa terlalu lama. Cuba guna fail export.`)
        const r = await call(`${base}${path}?${new URLSearchParams(q as any)}`, { headers: head, redirect: 'error', signal: AbortSignal.timeout(30_000) }).catch(() => fail(400, `${nm} tak dapat dihubungi. Semak alamat dan cuba lagi.`))
        // Had permintaan: tunggu seperti yang diminta, kemudian cuba lagi.
        if (r.status === 429 && n < 5) { const w = Math.min(60, Math.max(1, Number(r.headers.get('retry-after')) || 5)); if (Date.now() + w * 1000 > stop) fail(400, `${nm} sedang menghadkan permintaan. Cuba lagi sebentar lagi.`); await new Promise(f => setTimeout(f, w * 1000)); continue }
        if (r.status === 401) fail(400, `${nm} menolak token ini. Pastikan ia betul dan belum tamat.`); if (r.status === 403) fail(400, `Akaun ini tiada akses kepada data itu dalam ${nm}`); if (r.status === 404) fail(400, b.source === 'jira' ? 'Alamat atau project Jira ini tidak dijumpai' : `Project ini tidak dijumpai dalam ${nm}`); if (!r.ok) fail(400, `${nm} membalas dengan ralat ${r.status}. Cuba lagi sebentar lagi.`)
        return await r.json().catch(() => fail(400, `${nm} memberi jawapan yang tidak dapat dibaca`))
      }
    }
    // Email yang sama dengan ahli project ditukar kepada nama ahli itu, supaya padanan orang tepat.
    const mine = new Map<string, string>((await db.q('SELECT lower(email) email,name FROM users WHERE id=ANY($1::int[])', [(await people(db, p)).map((x: any) => x.id)])).map(x => [x.email, x.name]))
    const who = (x: any) => x ? mine.get(String(x.emailAddress ?? x.email ?? '').toLowerCase()) ?? x.displayName ?? x.fullName ?? x.name : undefined
    if (b.source === 'jira') {
      if (!b.board) { const l: any[] = []; for (let at = 0; at < 1000;) { const r = await get('/project/search', { startAt: at, maxResults: 50, orderBy: 'name' }); l.push(...r.values ?? []); at += r.values?.length ?? 0; if (r.isLast !== false || !r.values?.length) break } return c.json(l.map(x => ({ id: x.key, name: x.name, sub: x.key }))) }
      const fs: any[] = await get('/field'), named = (re: RegExp) => fs.filter(f => f.custom && re.test(f.name)).map(f => f.id), ids = { sprint: fs.find(f => f.schema?.custom?.endsWith(':gh-sprint'))?.id, points: named(/^story points?( estimate)?$/i), start: named(/^start date$/i)[0] }
      const fields = ['summary', 'description', 'status', 'assignee', 'priority', 'issuetype', 'duedate', 'labels', 'parent', 'created', 'resolutiondate', 'fixVersions', 'timeoriginalestimate', 'comment', ids.sprint, ids.start, ...ids.points].filter(Boolean).join(','), all: any[] = [], seen = new Set<string>()
      for (let next: string | undefined; all.length <= MAX_IMPORT;) { const r = await get('/search/jql', { jql: `project = "${b.board}" ORDER BY created ASC`, maxResults: 100, fields, ...(next && { nextPageToken: next }) }); all.push(...r.issues ?? []); next = r.nextPageToken; if (!next || r.isLast === true || seen.has(next)) break; seen.add(next) }
      const uniq = [...new Map(all.map(i => [i.key, i])).values()]; return c.json(jira(b.site, b.board, uniq, ids, MAX_IMPORT, who))
    }
    if (b.source === 'trello') {
      if (!b.board) return c.json((await get('/members/me/boards', { filter: 'open', fields: 'name' })).map((x: any) => ({ id: x.id, name: x.name })))
      const at = `/boards/${b.board}`, [me, lists, cards, checklists, members, actions, customFields] = await Promise.all([get(at, { fields: 'name' }), get(at + '/lists', { filter: 'open', fields: 'name,closed' }), get(at + '/cards', { filter: 'open', fields: 'name,desc,idList,idMembers,labels,due,start,closed,shortUrl', customFieldItems: 'true' }), get(at + '/checklists', { fields: 'name,idCard', checkItem_fields: 'name,state,due,idMember' }), get(at + '/members', { fields: 'fullName,username' }), get(at + '/actions', { filter: 'commentCard', limit: 1000 }), get(at + '/customFields')])
      return c.json(trello({ name: me.name, lists, cards, checklists, members, actions, customFields }, MAX_IMPORT, who))
    }
    const pages = async (path: string, q: Record<string, string | number>, max: number) => { const l: any[] = []; for (let offset: string | undefined; l.length <= max;) { const r = await get(path, { ...q, limit: 100, ...(offset && { offset }) }); l.push(...r.data ?? []); offset = r.next_page?.offset; if (!offset) break } return l }
    if (!b.board) { const me = (await get('/users/me', { opt_fields: 'workspaces.name' })).data, l: any[] = []; for (const w of me.workspaces ?? []) l.push(...(await pages('/projects', { workspace: w.gid, archived: 'false', opt_fields: 'name' }, 500)).map(x => ({ id: x.gid, name: x.name, sub: w.name }))); return c.json(l) }
    const opt = { opt_fields: 'name,notes,completed,completed_at,created_at,due_on,start_on,assignee.name,assignee.email,memberships.section.name,memberships.project.gid,tags.name,parent.gid,num_subtasks,permalink_url,custom_fields.name,custom_fields.display_value,custom_fields.number_value,custom_fields.resource_subtype' }
    const me = (await get(`/projects/${b.board}`, { opt_fields: 'name' })).data, tasks = await pages(`/projects/${b.board}/tasks`, opt, MAX_IMPORT), have = new Set(tasks.map(t => t.gid)), big = tasks.filter(t => t.num_subtasks > 0), subs: any[][] = Array(big.length); let k = 0
    await Promise.all(Array.from({ length: 4 }, async () => { while (k < big.length) { const n = k++; subs[n] = (await pages(`/tasks/${big[n].gid}/subtasks`, opt, 200)).map(s => ({ ...s, parent: { gid: big[n].gid }, memberships: s.memberships?.length ? s.memberships : big[n].memberships })) } }))
    return c.json(asana(me.name, b.board, [...tasks, ...subs.flat().filter(s => !have.has(s.gid))], MAX_IMPORT, who))
  })
}
