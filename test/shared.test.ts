import { isPublic } from '../server/mail.ts'
import { alertText, phoneOf, showPhone, tgText } from '../shared/wa.ts'
import { lock, unlock } from '../server/wa.ts'
import { draft, next, parse, plain } from '../shared/release.ts'
import { pace, sprintReport, type Log } from '../shared/sprint.ts'
import { clock, hours, parseTime, span } from '../shared/time.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { codes, sign } from '../server/hooks.ts'
import { readdirSync, readFileSync } from 'node:fs'
import { API, EVENT_NAMES } from '../shared/api.ts'
import { plan, push } from '../shared/plan.ts'
import { EN, serverText, SERVER, TPL, translate } from '../shared/i18n.ts'
import { contrast, palette } from '../web/src/theme.ts'
import { codeOf, STARTERS } from '../shared/starters.ts'
import { TEMPLATES, VIEWS, PRIORITIES } from '../shared/templates.ts'
const same = new Set(['Task', 'Feature', 'Bug', 'Epic', 'Backlog', 'Review', 'Testing', 'Environment', 'Production', 'Staging', 'Development', 'IT & software', 'Marketing', 'Finance', 'HR', 'Support', 'Operations', 'Content', 'Design', 'Event', 'Facebook', 'Instagram', 'TikTok', 'Website', 'Onboarding', 'Ticket', 'Vendor', 'Sprint'])
test('semua teks antara muka ada terjemahan Inggeris', () => {
  const miss = new Set<string>()
  for (const f of readdirSync('web/src').filter(f => /\.tsx?$/.test(f))) for (const m of readFileSync('web/src/' + f, 'utf8').matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) { const k = m[1].replace(/\\'/g, "'"); if (!Object.hasOwn(EN, k)) miss.add(k) }
  for (const m of (readFileSync('server/mail.ts', 'utf8') + readFileSync('server/wa.ts', 'utf8') + readFileSync('shared/wa.ts', 'utf8')).matchAll(/\btr\('([^']*)'/g)) if (!Object.hasOwn(EN, m[1])) miss.add(m[1])
  for (const s of ['Ralat', 'Alert sudah hidup pada peranti ini.', ...Object.values(EVENT_NAMES), ...API.flatMap(e => [e.title, e.about, ...[...e.query ?? [], ...e.body ?? []].map(p => p.about)])]) if (s && !Object.hasOwn(EN, s)) miss.add(s)
  for (const s of [...VIEWS.map(v => v[1]), ...PRIORITIES]) if (!Object.hasOwn(EN, s) && !same.has(s)) miss.add(s)
  for (const l of Object.values(STARTERS)) for (const s of l) if (!Object.hasOwn(TPL, s)) miss.add(s)
  for (const t of TEMPLATES) for (const s of [t.name, t.about, t.itemName, ...t.types, ...t.statuses.map(x => x.name), ...t.fields.flatMap(f => [f.name, ...f.options ?? []])]) if (!Object.hasOwn(TPL, s) && !same.has(s)) miss.add(s)
  assert.deepEqual([...miss], [])
})
test('semua mesej server ada terjemahan Inggeris', () => {
  const src = readFileSync('server/app.ts', 'utf8') + readFileSync('server/auth.ts', 'utf8') + readFileSync('server/files.ts', 'utf8') + readFileSync('server/repeats.ts', 'utf8') + readFileSync('server/views.ts', 'utf8') + readFileSync('server/time.ts', 'utf8') + readFileSync('server/repos.ts', 'utf8') + (readFileSync('server/billing.ts', 'utf8') + readFileSync('server/gateways.ts', 'utf8') + readFileSync('server/wa.ts', 'utf8') + readFileSync('server/tg.ts', 'utf8') + readFileSync('server/mail.ts', 'utf8')).replace(/new WaError\('\w+', /g, 'fail(400, ') + (readFileSync('server/api.ts', 'utf8') + readFileSync('server/webhooks.ts', 'utf8') + readFileSync('server/push.ts', 'utf8')).replace(/new WaError\('\w+', /g, 'fail(400, ') + readFileSync('server/sprints.ts', 'utf8') + readFileSync('server/releases.ts', 'utf8'), miss: string[] = [], known = SERVER.map(s => s[0])
  for (const m of src.matchAll(/(?:fail\(\d+, |(?:LATE|BAD) = )'([^']+)'/g)) if (!/^google_/.test(m[1]) && !known.includes(m[1])) miss.push(m[1])
  assert.deepEqual(miss, [])
  assert.equal(serverText('en', 'tukar status dari Baru ke Siap'), 'changed status from Baru to Siap')
  assert.equal(serverText('en', 'tukar keutamaan ke Segera'), 'changed priority to Urgent')
  assert.equal(serverText('en', 'Sudah lewat: WEB-2 Checkout: gagal'), 'Now late: WEB-2 Checkout: gagal')
  assert.equal(translate('en', '{0} kerja dah lewat', 1), '1 task is late'); assert.equal(translate('en', '{0} kerja dah lewat', 2), '2 tasks are late')
})
const cal = { weekend: [0, 6], holidays: [] as { date: string }[] }
const it = (id: number, a: number | null = null, s: string | null = null, d: string | null = null) => ({ id, assignee_id: a, start_date: s, due_date: d }), o = { start: '2027-01-08', days: 2, mode: 'chain' as const, skip: true, keep: false }
test('auto jadual', () => {
  // 8 Jan 2027 ialah Jumaat
  assert.deepEqual(plan([it(1), it(2)], o, cal).map(r => [r.start_date, r.due_date]), [['2027-01-08', '2027-01-11'], ['2027-01-12', '2027-01-13']])
  assert.deepEqual(plan([it(1), it(2)], { ...o, skip: false }, cal).map(r => r.start_date), ['2027-01-08', '2027-01-10'])
  assert.deepEqual(plan([it(1, 5), it(2, 6), it(3, 5)], { ...o, mode: 'person' }, cal).map(r => r.start_date), ['2027-01-08', '2027-01-08', '2027-01-12'])
  assert.deepEqual(plan([it(1), it(2)], { ...o, mode: 'together' }, cal).map(r => r.start_date), ['2027-01-08', '2027-01-08'])
  assert.equal(plan([it(1, null, '2027-02-01', '2027-02-03')], { ...o, start: '2027-01-11', keep: true }, cal)[0].due_date, '2027-01-13')
})
test('cuti umum dan hari rehat ikut negeri dilangkau', () => {
  const h = { weekend: [0, 6], holidays: [{ date: '2027-01-11' }] }
  assert.deepEqual(plan([it(1), it(2)], o, h).map(r => [r.start_date, r.due_date]), [['2027-01-08', '2027-01-12'], ['2027-01-13', '2027-01-14']])
  assert.equal(plan([it(1)], o, { weekend: [5, 6], holidays: [] })[0].start_date, '2027-01-10')
})
test('auto jadual ikut pautan walaupun susunan terbalik', () => {
  const r = plan([it(2, 6), it(1, 5)], { ...o, mode: 'person' }, cal, [{ from_id: 1, to_id: 2 }])
  assert.deepEqual(r.map(x => [x.id, x.start_date]), [[2, '2027-01-12'], [1, '2027-01-08']])
  assert.equal(plan([it(2)], o, cal, [{ from_id: 9, to_id: 2 }], [it(9, null, '2027-01-18', '2027-01-20')])[0].start_date, '2027-01-21')
})
test('anjak berantai: ke hadapan sahaja, kekal tempoh, abaikan yang siap', () => {
  const L = [{ from_id: 1, to_id: 2 }, { from_id: 2, to_id: 3 }], a = [it(1, null, '2027-01-11', '2027-01-14'), it(2, null, '2027-01-13', '2027-01-14'), it(3, null, '2027-01-15', '2027-01-15')]
  assert.deepEqual(push(a, L, [1], cal), [{ id: 2, start_date: '2027-01-15', due_date: '2027-01-18' }, { id: 3, start_date: '2027-01-19', due_date: '2027-01-19' }])
  assert.deepEqual(push([a[0], it(2, null, '2027-02-01', '2027-02-02'), a[2]], L, [1], cal), [])
  assert.deepEqual(push([a[0], { ...a[1], done: true }, a[2]], L, [1], cal), [])
})

test('warna pilihan sentiasa cukup kontras', () => {
  const some = ['#ffffff', '#000000', '#ffff00', '#00ff00', '#ff0000', '#0000ff', '#ff69b4', '#808080']
  for (let k = 0; k < 400; k++) some.push('#' + ((k * 41893) % 0xffffff).toString(16).padStart(6, '0'))
  for (const c of some) { const p = palette(c); for (const [a, b] of [['#ffffff', p['--pandan']], ['#ffffff', p['--pandan-h']], ['#E6EDF5', p['--pandan']], ['#ffffff', p['--side-bg']], [p['--side-mute'], p['--side-bg']], [p['--deep'], p['--tint2']], ['#12213A', p['--tint3']], ['#54637A', p['--tint1']]]) assert.ok(contrast(a, b) >= 4.5, `${c}: ${a} atas ${b} = ${contrast(a, b).toFixed(2)}`) }
})
import { parseCsv, readBook, writeCsv, writeXlsx } from '../shared/sheet.ts'
import { build, date, dateOrder, findHeader, guess, guessPerson, headers, key, locked, number } from '../shared/import.ts'
const proj = { types: ['Task', 'Bug'], modules: ['sprint'], can_manage: true, releases: [{ id: 7, name: '1.4', released_on: null }, { id: 8, name: '1.3', released_on: '2026-12-01' }], sprints: [{ id: 5, name: 'Sprint 1', state: 'active' }], fields: [{ id: 9, name: 'Jumlah', kind: 'money', options: [], required: true }, { id: 8, name: 'Vendor', kind: 'select', options: ['ABC'], required: false }], statuses: [{ id: 1, name: 'Belum mula', category: 'todo', needs_approval: false, next_ids: null }, { id: 2, name: 'Sedang buat', category: 'doing', needs_approval: false, next_ids: null }, { id: 3, name: 'Siap', category: 'done', needs_approval: false, next_ids: null }] }
test('fail: CSV dan Excel ditulis lalu dibaca semula tanpa berubah', async () => {
  assert.deepEqual(parseCsv('a;b\r\n"x;1";"kata ""petik""\nbaris 2"\r\n\r\n'), [['a', 'b'], ['x;1', 'kata "petik"\nbaris 2']])
  assert.deepEqual(parseCsv('Tajuk\tOrang\nBeli\tAina'), [['Tajuk', 'Orang'], ['Beli', 'Aina']])
  const rows = [['Tajuk', 'Tarikh', 'RM', 'Ok'], ['<Beli> & "simpan"\n=1+1 🎉', { date: '2026-02-28' }, { money: 1250.5 }, true], ['', null, 3, 'x']]
  const [s, t] = await readBook(writeXlsx([{ name: 'Kerja: 1/2', rows }, { name: 'Kerja: 1/2', rows: [['a']] }]))
  assert.deepEqual(s.rows, [['Tajuk', 'Tarikh', 'RM', 'Ok'], ['<Beli> & "simpan"\n=1+1 🎉', '2026-02-28', 1250.5, true], [null, null, 3, 'x']]); assert.equal(t.name, 'Kerja  1 2 2')
  assert.match(writeCsv([['=HYPERLINK("x")', -5, '+60']]), /^\uFEFF"'=HYPERLINK\(""x""\)",-5,'\+60$/)
  const w = Uint8Array.from([0xe9, 0x2c, 0x62]); assert.deepEqual((await readBook(w))[0].rows, [['é', 'b']])
  await assert.rejects(readBook(Uint8Array.from([0xd0, 0xcf, 1])), /xlsx/); await assert.rejects(readBook(Uint8Array.from([0x50, 0x4b, 3, 4])), /rosak/)
})
test('import: tarikh, nombor dan orang difahami', () => {
  assert.deepEqual(['31/12/2026', '2026-01-05T10:00', '26/Dec/26 2:41 PM', '5 Ogos 2026', 'Jan 7, 2026', '31/2/2026', 'x'].map(x => date(x)), ['2026-12-31', '2026-01-05', '2026-12-26', '2026-08-05', '2026-01-07', null, null])
  assert.equal(date('12/31/2026', dateOrder(['12/31/2026', '1/2/2026']).order), '2026-12-31'); assert.equal(dateOrder(['1/2/2026']).unsure, true)
  assert.deepEqual(['RM 1,250.50', '(20)', '1,5', '12'].map(number), [1250.5, -20, null, 12])
  const p = [{ id: 1, name: 'Aina Zulkifli', email: 'aina@x.test' }, { id: 2, name: 'Mei Ling Tan' }, { id: 3, name: 'Aina Omar' }]
  assert.deepEqual(['AINA@x.test', 'mei ling', 'Aina', 'aina omar', 'z@x.test'].map(x => guessPerson(x, p)), [1, 2, null, 3, null])
})
test('import: fail Excel biasa dan export Jira dipadankan sendiri', () => {
  const raw = [['Senarai kerja 2026'], ['No', 'Nama Kerja', 'PIC', 'Deadline', 'Status', 'Jumlah', 'Vendor', 'Bangunan'], [1, 'Beli kerusi', 'Aina', '5/1/2027', 'Selesai', 'RM 1,200', 'XYZ', 'A'], [2, 'Cat dinding', '', 'nanti', 'Dalam proses', '', 'abc', 'B'], [3, '', '', '', '', '', '', 'C']]
  const at = findHeader(raw); assert.equal(at, 1); const h = headers(raw, at), body = raw.slice(at + 1), map = guess(h, body, proj)
  assert.deepEqual(map, ['code', 'title', 'assignee', 'due', 'status', 'f9', 'f8', '']); map[7] = 'new'
  const set = { map, order: {}, status: {}, person: { aina: 7 }, skipSame: true }, r = build(h, body, proj, set, new Set(), PRIORITIES, '2026-12-26')
  assert.deepEqual(r.rows.map(x => [x.title, x.assignee_id, x.due_date, x.status_id, x.vals]), [['Beli kerusi', 7, '2027-01-05', 3, { 9: 1200, 8: 'XYZ', n0: 'A' }], ['Cat dinding', undefined, undefined, 2, { 8: 'ABC', n0: 'B' }]])
  assert.deepEqual(r.options, [{ field_id: 8, values: ['XYZ'] }]); assert.deepEqual(r.fields, [{ name: 'Bangunan', kind: 'text' }]); assert.deepEqual(r.notes.map(n => n.k).sort(), ['blank', 'date', 'need'])
  assert.equal(build(h, body, proj, set, new Set([key('beli  KERUSI')]), PRIORITIES, '2026-12-26').rows.length, 1)
  const jira = parseCsv('Issue Type,Issue key,Issue id,Summary,Parent id,Assignee,Priority,Status,Labels,Labels,Due date,Created,Resolved\nEpic,A-1,100,Induk,,,Highest,To Do,x,y,,01/Dec/26 9:00 AM,\nBug,A-2,101,Anak,100,mei,Medium,Done,,,26/Dec/26 12:00 AM,02/Dec/26 9:00 AM,20/Dec/26 1:00 PM\nTask,A-3,102,Cucu,A-2,,Low,In Progress,,,,,'), jh = headers(jira, 0), jr = build(jh, jira.slice(1), proj, { ...set, map: guess(jh, jira.slice(1), proj) }, new Set(), PRIORITIES, '2026-12-26')
  assert.deepEqual(jr.rows.map(x => [x.title, x.parent, x.priority, x.status_id, x.done]), [['Induk', undefined, 3, 1, undefined], ['Anak', 0, 1, 3, '2026-12-20'], ['Cucu', undefined, 0, 2, undefined]]); assert.deepEqual(jr.rows[0].labels, ['x', 'y'])
  assert.equal(findHeader([['Beli kertas'], ['Hantar laporan']]), -1)
  assert.equal(locked({ ...proj, can_manage: false, statuses: [{ ...proj.statuses[0], next_ids: [2] }] }), true)
})
test('ralat baris import diterjemah sepenuhnya', () => { assert.equal(serverText('en', 'Baris 3: Vendor wajib diisi'), 'Row 3: Vendor is required') })
import { fillTitle, nextDate, upcoming, type Rule } from '../shared/repeat.ts'
test('kerja berulang: tarikh harian, mingguan, bulanan dan tahunan', () => {
  const cal = { weekend: [0, 6], holidays: [{ date: '2027-02-08' }] }, r: Rule = { freq: 'month', every: 1, days: [], mode: 'date', day: 31, nth: 1, wday: 1, shift: 'none', start: '2027-01-31' }, up = (x: Partial<Rule>, n = 3, after = '2026-12-31') => upcoming({ ...r, ...x }, after, cal, n)
  assert.deepEqual(up({}), ['2027-01-31', '2027-02-28', '2027-03-31']); assert.deepEqual(up({ day: 0, shift: 'before' }, 2), ['2027-01-29', '2027-02-26'])
  assert.deepEqual(up({ day: 6, start: '2027-01-01', shift: 'after' }, 3), ['2027-01-06', '2027-02-09', '2027-03-08'])
  assert.deepEqual(up({ mode: 'weekday', start: '2027-01-01' }), ['2027-01-04', '2027-02-01', '2027-03-01']); assert.deepEqual(up({ mode: 'weekday', nth: 0, wday: 5, start: '2027-01-01', every: 3 }, 2), ['2027-01-29', '2027-04-30'])
  assert.deepEqual(up({ freq: 'week', every: 2, days: [1, 5], start: '2027-01-06' }, 4), ['2027-01-08', '2027-01-18', '2027-01-22', '2027-02-01'])
  assert.deepEqual(up({ freq: 'day', start: '2027-02-05', shift: 'skip' }, 3), ['2027-02-05', '2027-02-09', '2027-02-10'])
  assert.deepEqual(up({ freq: 'year', day: 29, start: '2027-02-01' }, 2), ['2027-02-28', '2028-02-29']); assert.equal(nextDate({ ...r, freq: 'week', days: [0], shift: 'skip' }, '2027-01-01', cal), null)
  assert.deepEqual(upcoming({ ...r, day: 6, start: '2027-01-01', shift: 'before' }, '2027-02-05', cal, 1, null, '2027-02-06'), ['2027-03-05']); assert.equal(fillTitle('Closing {bulan} {tahun}', '2027-03-31', 'ms'), 'Closing Mac 2027'); assert.equal(fillTitle('{Month} {x}', '2027-03-31', 'en'), 'March {x}')
})
test('masa: baca cara orang menulis', () => {
  for (const [t, n] of [['1.5', 90], ['1,5', 90], ['2', 120], ['1:30', 90], ['1j 30m', 90], ['1h30', 90], ['45m', 45], ['90 minit', 90], ['2 hours', 120], ['1 jam 5 minit', 65], ['.25', 15], ['0', 0], ['', null], ['abc', null], ['1:75', null], ['-1', null], ['5 hari', null]] as const) assert.equal(parseTime(t), n, t)
  assert.deepEqual([span(90, 'ms'), span(120, 'en'), span(5, 'ms'), span(0, 'ms'), clock(65), hours(100)], ['1j 30m', '2h', '5m', '0m', '1:05', 1.67])
})
test('sprint: burndown, janji, tambah, keluar dan rentak', () => {
  // Isnin 4 Jan hingga Jumaat 15 Jan 2027, Sabtu dan Ahad rehat.
  const l = (item_id: number, day: string, o: Partial<Log> = {}): Log => ({ item_id, day, here: true, done: false, points: 2, estimate: null, early: false, ...o }), e = { early: true }
  const logs = [l(1, '2027-01-03', e), l(2, '2027-01-03', { ...e, points: 5 }), l(3, '2027-01-03', e), l(4, '2027-01-03', { ...e, done: true }), l(5, '2027-01-02', e), l(5, '2027-01-03', { ...e, here: false }), l(1, '2027-01-05', { done: true }), l(6, '2027-01-06', { points: 3 }), l(3, '2027-01-07', { here: false }), l(2, '2027-01-07', { points: 4 })]
  const r = sprintReport(logs, { start: '2027-01-04', end: '2027-01-15', closed: null }, '2027-01-08', { weekend: [0, 6], holidays: [] }), u = r.units
  assert.deepEqual(u.points.remain, [9, 9, 7, 10, 7, 7]); assert.deepEqual([u.points.committed, u.points.done, u.points.left, u.points.added, u.points.removed], [9, 2, 7, 3, 2]); assert.deepEqual([u.n.committed, u.n.done, u.n.left], [3, 1, 2])
  assert.equal(r.days.length, 12); assert.deepEqual([u.points.ideal![0], u.points.ideal![5], u.points.ideal![7], u.points.ideal![12]], [9, 4.5, 4.5, 0]); assert.equal(pace(u.points), 1.6)
  assert.deepEqual(r.items.map(i => [i.id, i.state, i.added]), [[1, 'done', false], [2, 'left', false], [3, 'removed', false], [6, 'left', true]])
  const c = sprintReport(logs, { start: '2027-01-04', end: null, closed: '2027-01-06' }, '2027-02-01', { weekend: [], holidays: [] }); assert.deepEqual([c.days.length, c.units.n.ideal, pace(c.units.n)], [3, null, null])
})
test('nota keluaran: jana, baca dan nama seterusnya', () => {
  const i = (num: number, type: string, category = 'done', parent_id: number | null = null) => ({ id: num, num, code: `W-${num}`, title: `K${num}`, type, category, parent_id }), l = [i(3, 'Bug'), i(1, 'Task'), i(2, 'Task', 'doing'), i(4, 'Task', 'done', 1), i(5, 'Task', 'done', 2)]
  const s = draft(l, ['Task', 'Bug']); assert.equal(s, '## Task\n- K1 (W-1)\n- K5 (W-5)\n\n## Bug\n- K3 (W-3)'); assert.equal(draft([l[0]], ['Task', 'Bug'], false), '- K3')
  assert.deepEqual(parse('# A\nteks\n* x\n- y'), [{ h: 'A' }, { p: 'teks' }, { li: ['x', 'y'] }]); assert.equal(plain('Web 1.4', s), 'Web 1.4\n\nTask\n• K1 (W-1)\n• K5 (W-5)\n\nBug\n• K3 (W-3)')
  assert.deepEqual([next([]), next(['1.9']), next(['v2.3-beta']), next(['Raya']), next(['1.5', '1.4'])], ['1.0', '1.10', 'v2.4-beta', '', ''])
})

test('kod kerja dalam teks repo', () => {
  assert.deepEqual(codes('WEB', 'feature/web-12-login', 'WEB-3: x, WEB-12', 'XWEB-4 WEB-0 WEB5'), [12, 3])
  // Contoh rasmi GitHub untuk tandatangan webhook.
  assert.equal(sign("It's a Secret to Everybody", 'Hello, World!'), 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17')
})
test('nombor telefon dan token WhatsApp', () => {
  for (const [a, b] of [['012-345 6789', '60123456789'], ['+60 12 345 6789', '60123456789'], ['0060123456789', '60123456789'], ['60123456789', '60123456789'], ['+65 9123 4567', '6591234567'], ['abc', null], ['', null], ['012', null], ['+0123456789', null]] as const) assert.equal(phoneOf(a), b, a)
  assert.equal(showPhone('60123456789'), '+60 12-345 6789')
  const many = alertText((k, ...a) => k.replace('{0}', String(a[0])), 'A', 'B', Array.from({ length: 8 }, (_, n) => ({ text: 'Kerja ' + n, href: '/' + n })), '/semua'); assert.equal(many.href, '/semua'); assert.match(many.body, /Lihat 3 lagi/); assert.ok(!many.body.includes('Kerja 5'))
  const old = process.env.SECRET_KEY; process.env.SECRET_KEY = 'satu'; const x = lock('token'); assert.ok(!x.includes('token')); assert.equal(unlock(x), 'token'); process.env.SECRET_KEY = 'dua'; assert.throws(() => unlock(x), /SECRET_KEY/); if (old === undefined) delete process.env.SECRET_KEY; else process.env.SECRET_KEY = old
})
test('alamat SMTP dalaman ditolak, teks Telegram selamat', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::']) assert.equal(isPublic(ip), false, ip)
  for (const ip of ['142.250.4.108', '2404:6800:4003:c00::6c']) assert.equal(isPublic(ip), true, ip)
  assert.equal(tgText(k => k, 'A & B', [{ text: 'Kerja <b>', href: 'https://x/?a=1&b="2"' }], '/'), '<b>Selaras, A &amp; B</b>\n\n<a href="https://x/?a=1&amp;b=&quot;2&quot;">Kerja &lt;b&gt;</a>')
})

test('panduan mula: cadangan ada bagi setiap template yang boleh terima, dan kod daripada nama', () => {
  for (const t of TEMPLATES) assert.equal(!!STARTERS[t.id], !t.fields.some(f => f.required), t.id)
  assert.deepEqual(['Website Baru', 'Finance', '7 Kedai', 'IT & software', '!!'].map(codeOf), ['WB', 'FINA', 'K', 'IS', ''])
})
