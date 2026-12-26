import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { plan, push } from '../shared/plan.ts'
import { EN, serverText, SERVER, TPL, translate } from '../shared/i18n.ts'
import { contrast, palette } from '../web/src/theme.ts'
import { TEMPLATES, VIEWS, PRIORITIES } from '../shared/templates.ts'
const same = new Set(['Task', 'Feature', 'Bug', 'Epic', 'Backlog', 'Review', 'Testing', 'Environment', 'Production', 'Staging', 'Development', 'IT & software', 'Marketing', 'Finance', 'HR', 'Support', 'Operations', 'Content', 'Design', 'Event', 'Facebook', 'Instagram', 'TikTok', 'Website', 'Onboarding', 'Ticket', 'Vendor', 'Sprint'])
test('semua teks antara muka ada terjemahan Inggeris', () => {
  const miss = new Set<string>()
  for (const f of readdirSync('web/src').filter(f => /\.tsx?$/.test(f))) for (const m of readFileSync('web/src/' + f, 'utf8').matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) { const k = m[1].replace(/\\'/g, "'"); if (!Object.hasOwn(EN, k)) miss.add(k) }
  for (const m of readFileSync('server/mail.ts', 'utf8').matchAll(/\btr\('([^']*)'/g)) if (!Object.hasOwn(EN, m[1])) miss.add(m[1])
  for (const s of [...VIEWS.map(v => v[1]), ...PRIORITIES]) if (!Object.hasOwn(EN, s) && !same.has(s)) miss.add(s)
  for (const t of TEMPLATES) for (const s of [t.name, t.about, t.itemName, ...t.types, ...t.statuses.map(x => x.name), ...t.fields.flatMap(f => [f.name, ...f.options ?? []])]) if (!Object.hasOwn(TPL, s) && !same.has(s)) miss.add(s)
  assert.deepEqual([...miss], [])
})
test('semua mesej server ada terjemahan Inggeris', () => {
  const src = readFileSync('server/app.ts', 'utf8') + readFileSync('server/auth.ts', 'utf8') + readFileSync('server/files.ts', 'utf8'), miss: string[] = [], known = SERVER.map(s => s[0])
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
