import { randomBytes } from 'node:crypto'
// Data contoh. Semua nama rekaan. Hanya berjalan pada database kosong.
import { cleanDoc } from '../shared/doc.ts'
import { COLORS } from '../shared/templates.ts'
import { addDays, openDb, today, type DB } from './db.ts'
import { createItem, createProject, hashPassword, type User } from './app.ts'
import { EN, SAME } from './seed.en.ts'
const L = process.env.SEED_LANG === 'ms' ? 'ms' : 'en', site = L === 'ms' ? 'contoh.test' : 'example.test'
const E = (s: string) => L === 'ms' || SAME.has(s) ? s : EN[s] ?? (() => { throw new Error(`Tiada terjemahan data contoh: ${s}`) })()
const db = await openDb()
if ((await db.q('SELECT 1 FROM users LIMIT 1')).length) { console.log('The database already has data. Seed cancelled.'); process.exit(1) }
const pw = await hashPassword('demo12345'), d = today()
await db.tx(async t => {
  const [o] = await t.q(`INSERT INTO orgs(name) VALUES($1) RETURNING id`, [E('Syarikat Contoh')])
  const us: User[] = []
  for (const [n, e, role] of [['Aina Zulkifli', 'aina', 'admin'], ['Danial Hakim', 'danial', 'member'], ['Mei Ling Tan', 'meiling', 'member'], ['Ravi Kumar', 'ravi', 'member'], ['Sofea Rahman', 'sofea', 'member'], ['Hafiz Osman', 'hafiz', 'viewer']] as const) {
    const [u] = await t.q('INSERT INTO users(email,name,password_hash,lang,verified_at) VALUES($1,$2,$3,$4,now()) RETURNING id', [`${e}@${site}`, n, pw, L])
    await t.q('INSERT INTO memberships(org_id,user_id,role,guide) VALUES($1,$2,$3,\'off\')', [o.id, u.id, role]); us.push({ id: u.id, name: n, email: '', role, org_id: o.id, org_name: '' })
  }
  const [aina, danial, mei, ravi, sofea] = us
  const plan: [string, string, string, User, [string, User | null, number, number | null, number, string?][]][] = [
    ['Website Baru', 'WEB', 'it', danial, [['Susun semula halaman utama', danial, 1, 2, 2], ['Checkout gagal pada Safari', ravi, 1, -3, 3, 'Menunggu log daripada payment gateway'], ['Halaman status pesanan', danial, 2, 1, 2], ['Percepatkan muat gambar', ravi, 0, 6, 1], ['Login dengan nombor telefon', aina, 0, 9, 1], ['Betulkan email resit', ravi, 4, -1, 1], ['Ujian pada phone kecil', danial, 3, 3, 1]]],
    ['Kempen Tahun Baru', 'MKT', 'marketing', mei, [['Video pembukaan kempen', mei, 1, 1, 3], ['Poster tawaran minggu pertama', sofea, 1, 0, 2], ['Skrip untuk live TikTok', aina, 1, 0, 2], ['Landing page kempen', mei, 0, 5, 2], ['Carousel tip penggunaan', sofea, 0, 8, 1], ['Kalendar posting Januari', mei, 3, -2, 1]]],
    ['Tuntutan Staff', 'FIN', 'finance', sofea, [['Tol dan parking ke Ipoh', sofea, 1, 2, 1], ['Kerusi pejabat baru', sofea, 1, 4, 1], ['Makan tengah hari dengan klien', null, 0, 7, 1], ['Lesen software tahunan', aina, 0, -4, 2]]],
    ['HR & Pengambilan', 'HR', 'hr', ravi, [['Temu duga pereka grafik', ravi, 1, 1, 2], ['Onboarding staff gudang', ravi, 1, 4, 1], ['Kemas kini polisi cuti', aina, 0, 11, 1]]],
    ['Operasi Gudang', 'OPS', 'ops', aina, [['Servis forklift', aina, 1, -1, 2], ['Kiraan stok akhir tahun', danial, 1, 4, 3], ['Tukar vendor kotak', ravi, 0, 10, 1], ['Label rak bahagian B', danial, 3, -3, 0]]],
  ]
  for (const [name, key, template, lead, items] of plan) {
    const p = await createProject(t, aina, { name: E(name), key, template, lead_id: lead.id, lang: L })
    if (p.visibility === 'private') await t.q('INSERT INTO project_members VALUES($1,$2) ON CONFLICT DO NOTHING', [p.id, lead.id])
    const st = await t.q('SELECT * FROM statuses WHERE project_id=$1 ORDER BY position', [p.id]), fs = await t.q('SELECT * FROM fields WHERE project_id=$1', [p.id])
    const vals = Object.fromEntries(fs.filter(f => f.required).map(f => [f.id, 240]))
    for (const [title, who, s, due, priority, blocked] of items) {
      const iid = await createItem(t, danial, p, { title: E(title), priority, vals, due_date: due === null ? null : addDays(d, due), start_date: due === null ? null : addDays(d, Math.min(due, 0) - 4), blocked: blocked ? E(blocked) : null, type: p.types[key === 'WEB' && /gagal|Betulkan/.test(title) ? 2 : 0] })
      await t.q(`UPDATE items SET assignee_id=$1,status_id=$2,done_at=CASE WHEN $3='done' THEN now()-interval '2 days' END,created_at=now()-make_interval(days=>$4::int) WHERE id=$5`, [who?.id ?? null, st[s].id, st[s].category, 6 + iid % 9, iid])
    }
    if (key === 'WEB') {
      await t.q('UPDATE items SET points=(ARRAY[5,3,5,2,3,2,3])[num] WHERE project_id=$1', [p.id])
      // Tiga sprint lama dan satu yang sedang berjalan, dengan sejarah supaya burndown dan velocity ada data.
      const old = [['Sprint 1', 'Asas laman baru', ['Pilih jenis tulisan', 'Susun menu utama', 'Halaman hubungi kami', 'Borang langganan'], [3, 3, 2, 5], 3], ['Sprint 2', 'Katalog produk', ['Senarai produk', 'Tapis ikut harga', 'Gambar produk besar', 'Halaman saiz'], [5, 3, 3, 2], 4], ['Sprint 3', 'Troli dan bayaran', ['Troli belanja', 'Kod diskaun', 'Pilihan kurier', 'Ringkasan pesanan', 'Resit PDF'], [5, 3, 5, 2, 3], 4]] as const
      const put = (sid: number, iid: number, n: number, done: boolean, pts: number, here = true) => t.q(`INSERT INTO sprint_log(sprint_id,item_id,at,here,done,points) VALUES($1,$2,now()+make_interval(days=>$3::int),$4,$5,$6)`, [sid, iid, n, here, done, pts])
      for (const [k, [name, goal, titles, pts, ok]] of old.entries()) {
        const from = -47 + k * 14, [o] = await t.q(`INSERT INTO sprints(project_id,name,goal,start_date,end_date,state,started_at,closed_at) VALUES($1,$2,$3,$4,$5,'closed',now()+make_interval(days=>$6::int)+interval '1 minute',now()+make_interval(days=>$6::int+12)) RETURNING id`, [p.id, name, E(goal), addDays(d, from), addDays(d, from + 11), from])
        for (const [n, title] of titles.entries()) {
          const iid = await createItem(t, danial, p, { title: E(title), points: pts[n] }), done = n < ok, at = from + 2 + n * 2
          await t.q(`UPDATE items SET assignee_id=$1,status_id=$2,sprint_id=$3,created_at=now()+make_interval(days=>$4::int),done_at=now()+make_interval(days=>$5::int) WHERE id=$6`, [[danial, ravi, aina][n % 3].id, st.at(-1).id, o.id, from - 2, done ? at : from + 15, iid])
          await t.q('DELETE FROM sprint_log WHERE item_id=$1', [iid]); await put(o.id, iid, from, false, pts[n]); if (done) await put(o.id, iid, at, true, pts[n])
        }
      }
      const [sp] = await t.q(`INSERT INTO sprints(project_id,name,goal,start_date,end_date,state,started_at) VALUES($1,'Sprint 4',$4,$2,$3,'active',now()-interval '5 days'+interval '1 minute') RETURNING id`, [p.id, addDays(d, -5), addDays(d, 8), E('Checkout stabil sebelum kempen')])
      const cur = await t.q('UPDATE items SET sprint_id=$1 WHERE project_id=$2 AND num IN(1,2,3,6,7) RETURNING id,num,points,done_at IS NOT NULL done', [sp.id, p.id]); await t.q('DELETE FROM sprint_log WHERE sprint_id=$1', [sp.id])
      for (const i of cur) { await put(sp.id, i.id, i.num === 2 ? -3 : -5, false, i.points); if (i.done) await put(sp.id, i.id, -2, true, i.points) }
    }
    if (key === 'MKT' || key === 'FIN') {
      const [i] = await t.q('SELECT id FROM items WHERE project_id=$1 AND num=$2', [p.id, key === 'MKT' ? 2 : 1])
      await t.q('INSERT INTO approvals(item_id,status_id,requested_by) VALUES($1,$2,$3)', [i.id, st[2].id, danial.id])
      await t.q('UPDATE statuses SET approver_id=$1 WHERE id=$2', [aina.id, st[2].id])
    }
  }
  // Contoh pautan dalam Website Baru: halaman status, kemudian muat gambar, kemudian login telefon.
  for (const [x, y] of [[3, 4], [4, 5]]) await t.q(`INSERT INTO links SELECT a.id,b.id FROM items a JOIN items b ON b.project_id=a.project_id JOIN projects p ON p.id=a.project_id WHERE p.key='WEB' AND a.num=$1 AND b.num=$2`, [x, y])
  await t.q(`UPDATE items SET start_date=$1,due_date=$2 WHERE num=4 AND project_id=(SELECT id FROM projects WHERE key='WEB')`, [addDays(d, 3), addDays(d, 6)])
  await t.q(`UPDATE items SET start_date=$1,due_date=$2 WHERE num=5 AND project_id=(SELECT id FROM projects WHERE key='WEB')`, [addDays(d, 9), addDays(d, 12)])
  // Masa contoh: anggaran pada kebanyakan kerja, dan rekod dua minggu lepas pada hari bekerja.
  const timed = await t.q(`SELECT i.id,i.assignee_id,i.num,s.category FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id WHERE p.modules ? 'time' AND i.assignee_id IS NOT NULL ORDER BY i.id`)
  for (const [k, i] of timed.entries()) {
    if (k % 6 !== 5) await t.q('UPDATE items SET estimate=$2 WHERE id=$1', [i.id, [480, 960, 240, 360, 720][k % 5]])
    if (i.category !== 'todo') for (let n = 0; n < 14; n++) { const day = addDays(d, -n), w = new Date(day).getUTCDay(); if (w && w < 6 && (n + k) % 3 === 0) await t.q('INSERT INTO worklogs(item_id,user_id,day,mins,note) VALUES($1,$2,$3,$4,$5)', [i.id, i.assignee_id, day, [90, 150, 60, 210, 45][(n + k) % 5], n % 4 ? '' : E('Semak dengan team')]) }
  }
  const pid = async (key: string) => (await t.q('SELECT id,org_id FROM projects WHERE key=$1', [key]))[0]
  await docs(t, (await pid('WEB')).id, aina.id, danial.id)
  // Versi contoh: dua sudah keluar, satu hampir siap, satu dirancang.
  const web = await pid('WEB'), ver = async (name: string, about: string, due: number, out: number | null, w: string, notes = '') => { const [r] = await t.q('INSERT INTO releases(project_id,name,about,due_date,released_on,notes) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [web.id, name, E(about), addDays(d, due), out === null ? null : addDays(d, out), notes]); await t.q(`UPDATE items SET release_id=$1 WHERE project_id=$2 AND ${w}`, [r.id, web.id]); return r.id }
  for (const [name, about, sp, out] of [['1.0', 'Laman baru yang pertama', 1, -35], ['1.1', 'Katalog produk', 2, -21]] as const) { const l = await t.q(`SELECT i.title,p.key||'-'||i.num code FROM items i JOIN projects p ON p.id=i.project_id JOIN sprints s ON s.id=i.sprint_id WHERE s.project_id=$1 AND s.name=$2 AND i.done_at IS NOT NULL ORDER BY i.num`, [web.id, `Sprint ${sp}`]); await ver(name, about, out, out, `done_at<now() AND sprint_id=(SELECT id FROM sprints WHERE project_id=$2 AND name='Sprint ${sp}')`, l.map(x => `- ${x.title} (${x.code})`).join('\n')) }
  await ver('1.2', 'Troli, bayaran dan checkout stabil', 9, null, `(num IN(2,3,6) OR sprint_id=(SELECT id FROM sprints WHERE project_id=$2 AND name='Sprint 3'))`); await ver('1.3', 'Login lebih mudah', 30, null, 'num IN(4,5)')
  // Contoh repo: alamat contoh sahaja, tiada repo sebenar.
  const [repo] = await t.q(`INSERT INTO repos(project_id,kind,key,secret,name,seen_at,user_id) VALUES($1,'github',$2,$3,$5,now()-interval '12 minutes',$4) RETURNING id`, [web.id, randomBytes(24).toString('hex'), randomBytes(24).toString('hex'), aina.id, E('contoh/website-baru')])
  const ref = (num: number, kind: string, name: string, title: string, state: string | null, hours: number) => t.q(`INSERT INTO code_refs(repo_id,item_id,kind,ref,title,state,author,at) SELECT $1,id,$2,$3,$4,$5,'Ravi',now()-$6*interval '1 hour' FROM items WHERE project_id=$7 AND num=$8`, [repo.id, kind, kind === 'branch' ? E(name) : name, kind === 'commit' ? title : E(title), state, hours, web.id, num])
  await ref(3, 'branch', 'WEB-3-status-pesanan', 'WEB-3-status-pesanan', null, 50); await ref(3, 'pr', '18', 'WEB-3 Halaman status pesanan', 'open', 3)
  for (const [k, x] of ['Paparkan nombor penghantaran', 'Tambah garis masa pesanan', 'Betulkan teks status', 'Rangka halaman status'].entries()) await ref(3, 'commit', randomBytes(20).toString('hex'), `${E(x)} (WEB-3)`, null, 4 + k * 9)
  await ref(6, 'pr', '15', 'WEB-6 Betulkan email resit', 'merged', 70); await ref(6, 'branch', 'WEB-6-email-resit', 'WEB-6-email-resit', null, 90)
  // Contoh tapisan: satu dikongsi, satu milik Aina.
  const hr = await pid('HR'), fin = await pid('FIN')
  for (const [name, color, query, shared] of [['Admin & kewangan', COLORS[4], { project: [hr.id, fin.id].sort().join(','), state: 'open', sort: 'due' }, true], ['Team gudang lewat', COLORS[3], { assignee: [aina.id, danial.id].sort().join(','), when: 'overdue', sort: 'due' }, false]] as const) {
    const [v] = await t.q('INSERT INTO views(org_id,user_id,name,color,query,shared) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [hr.org_id, aina.id, E(name), color, JSON.stringify(query), shared]); await t.q('INSERT INTO view_pins VALUES($1,$2)', [v.id, aina.id])
  }
  await t.q('DELETE FROM notifications')
})
console.log(`Done. Sign in: aina@${site} (admin) or danial@${site} (staff), password demo12345`)
await db.close()
// Dokumen contoh dalam Website Baru: minit yang menyebut kerja, SOP dengan halaman di bawahnya, dan keputusan.
async function docs(t: DB, pid: number, a: number, b: number) {
  const x = (text: string, bold = false) => ({ type: 'text', text: E(text), ...(bold && { marks: [{ type: 'bold' }] }) }), p = (...c: any[]) => ({ type: 'paragraph', content: c.map(y => typeof y === 'string' ? x(y) : y) }), h = (s: string) => ({ type: 'heading', attrs: { level: 2 }, content: [x(s)] })
  const li = (type: string, l: any[][]) => ({ type, content: l.map(c => ({ type: 'listItem', content: [p(...c)] })) }), tick = (l: [boolean, any[]][]) => ({ type: 'taskList', content: l.map(([checked, c]) => ({ type: 'taskItem', attrs: { checked }, content: [p(...c)] })) }), tb = (rows: string[][]) => ({ type: 'table', content: rows.map((r, n) => ({ type: 'tableRow', content: r.map(s => ({ type: n ? 'tableCell' : 'tableHeader', content: [p(s)] })) })) })
  const k = Object.fromEntries((await t.q(`SELECT i.num,i.id,i.title,p.key||'-'||i.num code FROM items i JOIN projects p ON p.id=i.project_id WHERE p.id=$1 AND i.num<8`, [pid])).map(i => [i.num, { type: 'kerja', attrs: { id: i.id, code: i.code, title: i.title } }]))
  const add = async (title: string, parent: number | null, who: number, hours: number, ...content: any[]) => { const d = cleanDoc({ type: 'doc', content })!, [r] = await t.q(`INSERT INTO docs(project_id,parent_id,title,body,text,items,created_by,updated_by,updated_at,position) VALUES($1,$2,$3,$4,$5,$6,$7,$7,now()-$8*interval '1 hour',(SELECT count(*) FROM docs)) RETURNING id`, [pid, parent, E(title), JSON.stringify(d.body), d.text, d.items, who, hours]); await t.q(`INSERT INTO doc_versions(doc_id,user_id,title,body,started,at) VALUES($1,$2,$3,$4,now()-$5*interval '1 hour',now()-$5*interval '1 hour')`, [r.id, who, E(title), JSON.stringify(d.body), hours]); return r.id }
  await add('Mesyuarat pelancaran', null, a, 3, h('Hadir'), p('Aina, Danial, Mei Ling dan Ravi'), h('Keputusan'), li('bulletList', [['Troli dan bayaran siap dahulu sebelum login telefon.'], ['Tarikh pelancaran kekal, tetapi ', x('gambar produk mesti dimampatkan', true), '.']]), h('Tindakan'), tick([[true, [k[2]]], [false, [k[3]]], [false, [k[4]]], [false, ['Sahkan harga penghantaran dengan gudang']]]))
  const s = await add('SOP: Keluarkan versi baru', null, b, 50, p('Ikut langkah ini setiap kali laman dikemas kini, supaya pelanggan tidak terganggu.'), h('Siapa bertanggungjawab'), tb([['Peranan', 'Tanggungjawab'], ['Developer', 'Sediakan versi dan nota perubahan'], ['QA', 'Uji pada telefon dan komputer'], ['Ketua', 'Beri kelulusan akhir']]), h('Langkah'), li('orderedList', [['Tutup semua kerja dalam versi itu.'], ['Uji laman ujian selama sehari.'], ['Keluarkan sebelum ', x('4 petang', true), ', bukan pada hari Jumaat.']]), { type: 'blockquote', content: [p('Ada masalah? Pulangkan versi lama dahulu, cari puncanya kemudian.')] })
  await add('Senarai semak telefon', s, b, 49, tick([[false, ['Halaman utama dan carian']], [false, ['Troli dan bayaran']], [false, ['Email pengesahan']]]))
  await add('Keputusan: penyedia bayaran', null, a, 200, h('Soalan'), p('Penyedia bayaran mana yang sesuai untuk pelancaran?'), h('Keputusan dan sebab'), p('Mula dengan FPX dahulu kerana kebanyakan pelanggan membayar melalui bank.'))
}
