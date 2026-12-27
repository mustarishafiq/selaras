// Panduan mula: syarikat baru memilih team dan kerja pertama, kemudian senarai langkah di halaman Kerja saya.
import type { Hono } from 'hono'
import { z } from 'zod'
import type { DB } from './db.ts'
import { TEMPLATES } from '../shared/templates.ts'
import { codeOf } from '../shared/starters.ts'
import type { User } from './app.ts'

type Kit = { db: DB; fail: (s: any, m: string) => never; body: (c: any, s: any) => Promise<any>; admin: (c: any) => User; name: z.ZodType; create: (t: DB, u: User, b: any) => Promise<any>; item: (t: DB, u: User, p: any, b: any) => Promise<number> }
// Baru: admin syarikat yang belum ada project. Dia terus dibawa ke panduan.
export const isNew = async (db: DB, u: User) => u.role === 'admin' && (await db.q(`SELECT 1 FROM memberships m WHERE m.org_id=$1 AND m.user_id=$2 AND m.guide='new' AND NOT EXISTS(SELECT 1 FROM projects p WHERE p.org_id=$1)`, [u.org_id, u.id])).length > 0

export function guideRoutes(app: Hono<any>, { db, fail, body, admin, name, create, item }: Kit) {
  app.get('/api/guide', async c => {
    const u: User = c.get('user'), [m] = await db.q('SELECT guide FROM memberships WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id]); if (m.guide === 'off') return c.json({ on: false, steps: [] })
    const [s] = await db.q(`SELECT EXISTS(SELECT 1 FROM projects WHERE org_id=$1) project,
      EXISTS(SELECT 1 FROM items i JOIN projects p ON p.id=i.project_id WHERE p.org_id=$1) task,
      EXISTS(SELECT 1 FROM items i JOIN projects p ON p.id=i.project_id WHERE p.org_id=$1 AND i.due_date IS NOT NULL) due,
      (SELECT count(*)>1 FROM memberships WHERE org_id=$1) OR EXISTS(SELECT 1 FROM invites WHERE org_id=$1) invite,
      EXISTS(SELECT 1 FROM activity a JOIN items i ON i.id=a.item_id JOIN projects p ON p.id=i.project_id WHERE p.org_id=$1 AND a.user_id=$2) work,
      (SELECT theme IS NOT NULL FROM users WHERE id=$2) theme,
      EXISTS(SELECT 1 FROM push_subs WHERE user_id=$2) OR EXISTS(SELECT 1 FROM tg_chats WHERE org_id=$1 AND user_id=$2) OR EXISTS(SELECT 1 FROM users WHERE id=$2 AND phone_at IS NOT NULL) alert,
      (SELECT id FROM projects WHERE org_id=$1 AND NOT archived ORDER BY id LIMIT 1) first`, [u.org_id, u.id])
    const keys = u.role === 'admin' ? ['project', 'task', 'due', 'invite', 'alert'] : u.role === 'member' ? ['work', 'alert', 'theme'] : ['alert', 'theme']
    return c.json({ on: true, first: u.role === 'admin' ? s.first : null, steps: keys.map(key => ({ key, done: s[key] })) })
  })
  app.patch('/api/guide', async c => { const u: User = c.get('user'), b = await body(c, z.object({ state: z.enum(['list', 'off']) })); await db.q('UPDATE memberships SET guide=$3 WHERE org_id=$1 AND user_id=$2', [u.org_id, u.id, b.state]); return c.json({ ok: true }) })
  app.post('/api/guide/start', async c => {
    const u = admin(c), b = await body(c, z.object({ lang: z.enum(['ms', 'en']), teams: z.array(z.object({ template: z.enum(TEMPLATES.map(t => t.id) as [string, ...string[]]), name, tasks: z.array(z.object({ title: z.string().trim().min(1).max(300), due_date: z.iso.date().nullable().default(null) })).max(20).default([]) })).min(1, 'Pilih sekurang-kurangnya satu team').max(TEMPLATES.length) }))
    // Baris syarikat dikunci supaya tekan dua kali tidak membuat project dua kali.
    return c.json(await db.tx(async t => {
      await t.q('SELECT 1 FROM orgs WHERE id=$1 FOR UPDATE', [u.org_id]); if ((await t.q('SELECT 1 FROM projects WHERE org_id=$1 LIMIT 1', [u.org_id])).length) fail(409, 'Syarikat ini sudah ada project')
      const used = new Set<string>(), out = []
      for (const x of b.teams) {
        const raw = codeOf(x.name), stem = raw.length > 1 ? raw : codeOf(x.template); let key = stem; for (let n = 2; used.has(key); n++) key = stem + n; used.add(key)
        const p = await create(t, u, { name: x.name, key, template: x.template, lang: b.lang })
        for (const k of x.tasks) await item(t, u, p, { title: k.title, due_date: k.due_date, assignee_id: u.id })
        out.push({ id: p.id, name: p.name, key, color: p.color, template: x.template })
      }
      await t.q(`UPDATE memberships SET guide='list' WHERE org_id=$1 AND user_id=$2`, [u.org_id, u.id]); return out
    }))
  })
}
