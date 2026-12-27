// Backup syarikat: satu fail ZIP dengan Excel, dokumen, lampiran dan data penuh. Dihantar sedikit demi sedikit supaya server tidak perlu menyimpan semuanya dalam memori.
import { createHash, randomBytes } from 'node:crypto'
import { crc32, deflateRawSync } from 'node:zlib'
import type { Context, Hono } from 'hono'
import { z } from 'zod'
import type { DB } from './db.ts'
import { ITEM, type User } from './app.ts'
import type { Store } from './files.ts'
import { docHtml, esc } from '../shared/doc.ts'
import { serverText, translate, type Lang } from '../shared/i18n.ts'
import { writeXlsx, type Out } from '../shared/sheet.ts'
import { PRIORITIES } from '../shared/templates.ts'
import { hours } from '../shared/time.ts'

export type Entry = { name: string; data: Uint8Array | string; raw?: boolean }
const BIG = 0xffffffff
// ZIP yang ditulis terus. Bila melebihi 4 GB atau 65,535 fail, bahagian ZIP64 ditambah.
export async function* zipStream(list: AsyncIterable<Entry>, big = BIG): AsyncGenerator<Uint8Array> {
  const dir: Buffer[] = [], now = new Date(Date.now() + 8 * 3600_000), date = now.getUTCFullYear() - 1980 << 9 | now.getUTCMonth() + 1 << 5 | now.getUTCDate(), time = now.getUTCHours() << 11 | now.getUTCMinutes() << 5 | now.getUTCSeconds() >> 1
  let at = 0, count = 0
  for await (const e of list) {
    const b = typeof e.data === 'string' ? Buffer.from(e.data) : e.data, c = e.raw ? b : deflateRawSync(b), n = Buffer.from(e.name), h = Buffer.alloc(30), wide = at >= big
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(e.raw ? 0 : 8, 8); h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc32(b), 14); h.writeUInt32LE(c.length, 18); h.writeUInt32LE(b.length, 22); h.writeUInt16LE(n.length, 26)
    const d = Buffer.alloc(46), x = Buffer.alloc(wide ? 12 : 0); d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(wide ? 45 : 20, 4); h.copy(d, 6, 4, 28); d.writeUInt16LE(x.length, 30); d.writeUInt32LE(wide ? BIG : at, 42)
    if (wide) { x.writeUInt16LE(1, 0); x.writeUInt16LE(8, 2); x.writeBigUInt64LE(BigInt(at), 4) }
    dir.push(d, n, x); count++; at += 30 + n.length + c.length; yield h; yield n; yield c
  }
  const all = Buffer.concat(dir), end = Buffer.alloc(22), wide = at >= big || count >= 0xffff; yield all
  if (wide) {
    const z = Buffer.alloc(76); z.writeUInt32LE(0x06064b50, 0); z.writeBigUInt64LE(44n, 4); z.writeUInt16LE(45, 12); z.writeUInt16LE(45, 14); z.writeBigUInt64LE(BigInt(count), 24); z.writeBigUInt64LE(BigInt(count), 32); z.writeBigUInt64LE(BigInt(all.length), 40); z.writeBigUInt64LE(BigInt(at), 48)
    z.writeUInt32LE(0x07064b50, 56); z.writeBigUInt64LE(BigInt(at + all.length), 64); z.writeUInt32LE(1, 72); yield z
  }
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Math.min(count, 0xffff), 8); end.writeUInt16LE(Math.min(count, 0xffff), 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(wide ? BIG : at, 16); yield end
}

// Lajur dalam data/*.json, ditulis satu per satu. Password, token, kunci dan nombor phone tidak pernah termasuk.
const P = 'project_id IN(SELECT id FROM projects WHERE org_id=$1)', I = `item_id IN(SELECT id FROM items WHERE ${P})`, MINE = 'org_id=$1 AND (shared OR user_id=$2)'
export const DATA: Record<string, [string, string]> = {
  projects: ['id,key,name,about,color,item_name,types,modules,default_view,visibility,intake,alerts,lead_id,archived,created_at', 'org_id=$1'],
  project_members: ['project_id,user_id', P], statuses: ['id,project_id,name,category,position,needs_approval,block_self,approver_id,next_ids', P], fields: ['id,project_id,name,kind,options,required,position,shared', P],
  sprints: ['id,project_id,name,goal,start_date,end_date,state,started_at,closed_at', P], sprint_log: ['sprint_id,item_id,at,here,done,points,estimate', `sprint_id IN(SELECT id FROM sprints WHERE ${P})`], releases: ['id,project_id,name,about,due_date,released_on,notes,created_at', P],
  items: ['id,project_id,num,title,description,type,status_id,priority,assignee_id,reporter_id,parent_id,sprint_id,release_id,start_date,due_date,points,estimate,labels,vals,blocked,rank,created_at,updated_at,done_at', P],
  links: ['from_id,to_id', `from_id IN(SELECT id FROM items WHERE ${P})`], followers: ['item_id,user_id', I], comments: ['id,item_id,user_id,author,body,shared,created_at', I], activity: ['id,item_id,user_id,text,created_at', I],
  approvals: ['id,item_id,status_id,requested_by,state,decided_by,note,created_at,decided_at', I], worklogs: ['id,item_id,user_id,day,mins,note,created_at', I], code_refs: ['item_id,kind,ref,title,url,state,author,at', I],
  files: ['id,item_id,doc_id,user_id,name,mime,size,shared,created_at', `(${I} OR doc_id IN(SELECT id FROM docs WHERE ${P}))`],
  docs: ['id,project_id,parent_id,title,body,position,created_by,updated_by,created_at,updated_at,gone_at', P], doc_versions: ['id,doc_id,user_id,title,body,at', `doc_id IN(SELECT id FROM docs WHERE ${P})`],
  repeats: ['id,project_id,created_by,rule,start_date,until,lead,length,wait,template,next_date,enabled,created_at', P], rules: ['id,project_id,name,event,status_id,days,conds,acts,enabled', P],
  holidays: ['date,name', 'org_id=$1'], views: ['id,user_id,name,color,query,shared,created_at', MINE], boards: ['id,user_id,name,cards,shared,created_at', MINE],
  audit: ['id,user_id,who,kind,text,project_id,created_at', 'org_id=$1'], bills: ['ref,title,cycle,amount,state,created_at,paid_at,from_at,until_at', 'org_id=$1'],
}
// Jadual yang sengaja ditinggalkan: rahsia, sesi, barisan mesej, atau milik platform. Ujian gagal kalau jadual baru tiada dalam mana-mana senarai.
export const LEFT = 'ai_config ai_runs orgs users memberships api_keys billing feeds gateways hook_events hook_sends identities imports invites mail_config mods notifications org_log org_mods outbox passkeys plans push_keys push_outbox push_subs recovery repos resets rule_runs sessions tg_chats tg_config tg_links tg_outbox tickets timers trash view_pins wa_config wa_links wa_outbox webhooks'.split(' ')

// Nama fail yang selamat di Windows, Mac dan Linux.
const safe = (s: string, max = 80) => { const x = [...s.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ')].slice(0, max).join('').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, ''); return !x ? '_' : /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(x) ? '_' + x : x }
const withExt = (s: string, max = 80) => { const m = /\.[A-Za-z0-9]{1,8}$/.exec(s); return m ? safe(s.slice(0, m.index), max - m[0].length) + m[0] : safe(s, max) }
const day = (d: any): Out => d ? { date: new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }) } : null, plain = (d: any): Out => d ? { date: d } : null
const when = (d: any) => new Date(d).toLocaleString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 16)
const CSS = 'body{font:17px/1.6 system-ui,sans-serif;max-width:46rem;margin:3rem auto;padding:0 1.2rem;color:#12213a}h1{line-height:1.2}table{border-collapse:collapse;width:100%}td,th{border:1px solid #c9d3e0;padding:.4rem .6rem;text-align:left;vertical-align:top}img{max-width:100%;height:auto}pre{background:#eef2f7;padding:1rem;overflow:auto;border-radius:8px}blockquote{margin:1rem 0;padding:.2rem 1.2rem;background:#eef2f7;border-radius:8px}.task{list-style:none;padding-left:0}.task li{display:flex;gap:.5rem}.task p{margin:.2rem 0}.by{color:#54637a}'

async function* entries(db: DB, files: Store, u: User, withFiles: boolean): AsyncGenerator<Entry> {
  const L = (u.lang ?? 'en') as Lang, tr = (k: string, ...a: unknown[]) => translate(L, k, ...a), st = (s: string) => serverText(L, s), book = (sheets: { name: string; rows: Out[][] }[]): Uint8Array => writeXlsx(sheets), lost: string[] = []
  const one = (seen: Set<string>, name: string, ext = '') => { let n = name + ext, k = 2; while (seen.has(n.toLowerCase())) n = `${name} (${k++})${ext}`; seen.add(n.toLowerCase()); return n }
  const roles: Record<string, string> = { admin: 'Admin', member: 'Staff', viewer: tr('Lihat sahaja') }
  yield { name: tr('Baca saya') + '.txt', data: [tr('Backup {0} dari Selaras', u.org_name), tr('Diambil pada {0} oleh {1}', when(new Date()), u.name), '', tr('Project: satu folder untuk setiap project, dengan kerja dalam Excel, dokumen dan lampiran.'), tr('Syarikat.xlsx: ahli, cuti dan log audit.'), tr('data: semua data dalam JSON, untuk dipindahkan ke sistem lain.'), '', tr('Password, kunci API dan token sambungan tidak disertakan.'), withFiles ? '' : tr('Lampiran tidak disertakan. Senarainya ada dalam data/files.json.')].join('\r\n') }
  const people = await db.q('SELECT u.id,u.name,u.email,m.role,m.guest FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY m.guest,u.name', [u.org_id])
  yield { name: 'data/people.json', data: JSON.stringify(people, null, 1) }
  yield { name: tr('Syarikat') + '.xlsx', raw: true, data: book([
    { name: tr('Ahli'), rows: [[tr('Nama'), 'Email', tr('Peranan')], ...people.map((x: any) => [x.name, x.email, x.guest ? tr('Tetamu') : roles[x.role]])] },
    { name: tr('Cuti'), rows: [[tr('Tarikh'), tr('Nama')], ...(await db.q('SELECT date::text d,name FROM holidays WHERE org_id=$1 ORDER BY date', [u.org_id])).map((x: any) => [plain(x.d), x.name])] },
    { name: tr('Log audit'), rows: [[tr('Tarikh'), tr('Siapa'), tr('Apa yang berlaku')], ...(await db.q('SELECT created_at,who,text FROM audit WHERE org_id=$1 ORDER BY id DESC LIMIT 100000', [u.org_id])).map((x: any) => [when(x.created_at), x.who, st(x.text)])] },
  ]) }
  const dirs = new Set<string>()
  for (const p of await db.q('SELECT id,key,name FROM projects WHERE org_id=$1 ORDER BY name,id', [u.org_id])) {
    const root = `Project/${one(dirs, `${safe(p.name, 60)} (${p.key})`)}`, f = await db.q('SELECT id,name,kind FROM fields WHERE project_id=$1 ORDER BY position,id', [p.id]), spr = new Map((await db.q('SELECT id,name FROM sprints WHERE project_id=$1', [p.id])).map((s: any) => [s.id, s.name]))
    const items = await db.q(`${ITEM} WHERE i.project_id=$1 ORDER BY i.num`, [p.id]), code = new Map(items.map((i: any) => [i.id, i.code]))
    const val = (x: any, v: any): Out => v === null || v === undefined ? null : x.kind === 'date' ? plain(v) : x.kind === 'money' ? { money: v } : x.kind === 'checkbox' ? v ? tr('Ya') : tr('Tidak') : v
    const rows = async (t: string, cols: string, order: string) => db.q(`SELECT ${cols},u.name by_name,p.key||'-'||i.num code FROM ${t} x JOIN items i ON i.id=x.item_id JOIN projects p ON p.id=i.project_id LEFT JOIN users u ON u.id=x.user_id WHERE i.project_id=$1 ORDER BY ${order}`, [p.id])
    yield { name: `${root}/${tr('Kerja')}.xlsx`, raw: true, data: book([
      { name: tr('Kerja'), rows: [[tr('Kod'), tr('Tajuk'), tr('Jenis'), tr('Status'), tr('Keutamaan'), tr('Penerima tugas'), tr('Pemohon'), tr('Tarikh mula'), tr('Tarikh siap'), tr('Point'), tr('Anggaran (jam)'), tr('Masa direkod (jam)'), tr('Label'), 'Sprint', tr('Versi'), tr('Induk'), tr('Tersekat'), ...f.map((x: any) => x.name), tr('Penerangan'), tr('Dibuat'), tr('Disiapkan')],
        ...items.map((i: any): Out[] => [i.code, i.title, i.type, i.status_name, tr(PRIORITIES[i.priority]), i.assignee_name, i.reporter_name, plain(i.start_date), plain(i.due_date), i.points, i.estimate ? hours(i.estimate) : null, i.spent ? hours(i.spent) : null, i.labels.join(', '), spr.get(i.sprint_id) ?? null, i.release_name, code.get(i.parent_id) ?? null, i.blocked, ...f.map((x: any) => val(x, i.vals[x.id])), i.description, day(i.created_at), day(i.done_at)])] },
      { name: tr('Komen'), rows: [[tr('Kod'), tr('Tarikh'), tr('Siapa'), tr('Komen')], ...(await rows('comments', 'x.body,x.author,x.created_at', 'x.id')).map((x: any) => [x.code, when(x.created_at), x.by_name ?? x.author, x.body])] },
      { name: tr('Masa'), rows: [[tr('Kod'), tr('Tarikh'), tr('Siapa'), tr('Jam'), tr('Nota')], ...(await rows('worklogs', 'x.day::text d,x.mins,x.note', 'x.day,x.id')).map((x: any) => [x.code, plain(x.d), x.by_name, hours(x.mins), x.note])] },
      { name: tr('Sejarah'), rows: [[tr('Kod'), tr('Tarikh'), tr('Siapa'), tr('Apa yang berlaku')], ...(await rows('activity', 'x.text,x.created_at', 'x.id')).map((x: any) => [x.code, when(x.created_at), x.by_name, st(x.text)])] },
    ]) }
    const att = await db.q(`SELECT f.id,f.name,f.key,f.size,f.scan,f.doc_id,f.item_id FROM files f LEFT JOIN docs d ON d.id=f.doc_id LEFT JOIN items i ON i.id=f.item_id WHERE coalesce(i.project_id,d.project_id)=$1 ORDER BY f.id`, [p.id]), pic = new Map<number, string>(), used = new Set<string>(), save: { path: string; key: string; label: string }[] = []
    for (const x of att) {
      const path = x.doc_id ? `${tr('Dokumen')}/${tr('gambar')}/${x.id} ${withExt(x.name, 60)}` : `${tr('Lampiran')}/${code.get(x.item_id)}/${withExt(x.name)}`
      if (x.scan === 'bad') { lost.push(`${root}/${path}: ${tr('mengandungi virus')}`); continue }
      const m = /^(.*?)(\.[^./]*)?$/s.exec(path)!, name = one(used, m[1], m[2] ?? ''); if (x.doc_id) pic.set(x.id, name.split('/').slice(1).join('/')); if (withFiles) save.push({ path: `${root}/${name}`, key: x.key, label: `${root}/${name}` })
    }
    const names = new Set<string>()
    for (const d of await db.q('SELECT d.title,d.body,d.updated_at,u.name by_name FROM docs d LEFT JOIN users u ON u.id=d.updated_by WHERE d.project_id=$1 AND d.gone_at IS NULL ORDER BY d.position,d.id', [p.id]))
      yield { name: `${root}/${tr('Dokumen')}/${one(names, safe(d.title || tr('Tanpa tajuk')), '.html')}`, data: `<!DOCTYPE html><html lang="${L}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(d.title)}</title><style>${CSS}</style><h1>${esc(d.title)}</h1><p class="by">${esc(tr('Dikemas kini {0} oleh {1}', when(d.updated_at), d.by_name ?? '-'))}</p>${docHtml(d.body, (id, alt) => withFiles && pic.has(id) ? `<img src="${esc(pic.get(id)!.split('/').map(encodeURIComponent).join('/'))}" alt="${esc(alt)}">` : `<p>[${esc(alt || tr('gambar'))}]</p>`)}</html>` }
    for (const x of save) {
      const parts: Uint8Array[] = []; try { for await (const b of await files.open(x.key) as any) parts.push(b) } catch { lost.push(`${x.label}: ${tr('tiada pada server')}`); continue }
      yield { name: x.path, data: Buffer.concat(parts), raw: true }
    }
  }
  for (const [t, [cols, where]] of Object.entries(DATA)) yield { name: `data/${t}.json`, data: JSON.stringify(await db.q(`SELECT ${cols} FROM ${t} WHERE ${where}`, where.includes('$2') ? [u.org_id, u.id] : [u.org_id]), null, 1) }
  if (lost.length) yield { name: tr('Fail yang tertinggal') + '.txt', data: lost.join('\r\n') }
}

export function backupRoutes(app: Hono<any>, { db, fail, body, admin, limit, files }: { db: DB; fail: any; body: any; admin: (c: Context) => User; limit: any; files: Store }) {
  const sha = (s: string) => createHash('sha256').update(s).digest('hex')
  app.get('/api/org/backup', async c => {
    const u = admin(c), n = (sql: string) => `(SELECT count(*)::int FROM ${sql})`
    const [x] = await db.q(`SELECT ${n('projects WHERE org_id=$1')} projects,${n(`items WHERE ${P}`)} items,${n(`docs WHERE gone_at IS NULL AND ${P}`)} docs,${n(`files WHERE ${DATA.files[1]}`)} files,(SELECT coalesce(sum(size),0)::float8 FROM files WHERE ${DATA.files[1]}) bytes`, [u.org_id])
    return c.json({ ...x, past: await db.q(`SELECT a.id,coalesce(x.name,a.who) name,a.user_id,a.text,a.created_at FROM audit a LEFT JOIN users x ON x.id=a.user_id WHERE a.org_id=$1 AND a.text LIKE 'muat turun backup%' ORDER BY a.id DESC LIMIT 5`, [u.org_id]) })
  })
  // Klik butang membuat link sekali guna, kemudian browser memuat turun fail itu sendiri.
  app.post('/api/org/backup', async c => {
    const u = admin(c), b = await body(c, z.object({ files: z.boolean() })); limit('backup:' + u.org_id, 6); const k = randomBytes(24).toString('base64url')
    await db.q('DELETE FROM tickets WHERE expires_at<now()'); await db.q(`INSERT INTO tickets(hash,kind,data,expires_at) VALUES($1,'backup',$2,now()+interval '5 minutes')`, [sha(k), JSON.stringify({ user: u.id, org: u.org_id, files: b.files })])
    await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link) SELECT $1,user_id,'security',$3,'/syarikat/keselamatan' FROM memberships WHERE org_id=$1 AND role='admin' AND user_id<>$2`, [u.org_id, u.id, `${u.name} muat turun backup syarikat.`])
    return c.json({ url: `/api/org/backup/${k}` })
  })
  app.get('/api/org/backup/:key', async c => {
    const u = admin(c), [t] = await db.q(`DELETE FROM tickets WHERE hash=$1 AND kind='backup' AND expires_at>now() AND (data->>'user')::int=$2 AND (data->>'org')::int=$3 RETURNING data`, [sha(c.req.param('key')), u.id, u.org_id]); if (!t) fail(404, 'Link muat turun ini sudah digunakan. Tekan butang sekali lagi.')
    const it = zipStream(entries(db, files, u, t.data.files)), name = `Selaras ${safe(u.org_name, 60)} ${when(new Date()).slice(0, 10)}.zip`
    const s = new ReadableStream<Uint8Array>({ async pull(k) { try { const { done, value } = await it.next(); done ? k.close() : k.enqueue(value) } catch (e) { console.error('Backup failed:', e); k.error(e) } }, async cancel() { await it.return(undefined) } })
    return c.body(s, 200, { 'content-type': 'application/zip', 'cache-control': 'no-store', 'x-accel-buffering': 'no', 'content-disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, x => '%' + x.charCodeAt(0).toString(16))}` })
  })
}
