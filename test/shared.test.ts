import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { plan } from '../shared/plan.ts'
import { EN, serverText, SERVER, TPL, translate } from '../shared/i18n.ts'
import { TEMPLATES, VIEWS, PRIORITIES } from '../shared/templates.ts'
const same = new Set(['Task', 'Feature', 'Bug', 'Epic', 'Backlog', 'Review', 'Testing', 'Environment', 'Production', 'Staging', 'Development', 'IT & software', 'Marketing', 'Finance', 'HR', 'Support', 'Operations', 'Content', 'Design', 'Event', 'Facebook', 'Instagram', 'TikTok', 'Website', 'Onboarding', 'Ticket', 'Vendor', 'Sprint'])
test('semua teks antara muka ada terjemahan Inggeris', () => {
  const miss = new Set<string>()
  for (const f of readdirSync('web/src').filter(f => /\.tsx?$/.test(f))) for (const m of readFileSync('web/src/' + f, 'utf8').matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) { const k = m[1].replace(/\\'/g, "'"); if (!Object.hasOwn(EN, k)) miss.add(k) }
  for (const s of [...VIEWS.map(v => v[1]), ...PRIORITIES]) if (!Object.hasOwn(EN, s) && !same.has(s)) miss.add(s)
  for (const t of TEMPLATES) for (const s of [t.name, t.about, t.itemName, ...t.types, ...t.statuses.map(x => x.name), ...t.fields.flatMap(f => [f.name, ...f.options ?? []])]) if (!Object.hasOwn(TPL, s) && !same.has(s)) miss.add(s)
  assert.deepEqual([...miss], [])
})
test('semua mesej server ada terjemahan Inggeris', () => {
  const src = readFileSync('server/app.ts', 'utf8'), miss: string[] = [], known = SERVER.map(s => s[0])
  for (const m of src.matchAll(/fail\(\d+, '([^']+)'/g)) if (!known.includes(m[1])) miss.push(m[1])
  assert.deepEqual(miss, [])
  assert.equal(serverText('en', 'tukar status dari Baru ke Siap'), 'changed status from Baru to Siap')
  assert.equal(serverText('en', 'tukar keutamaan ke Segera'), 'changed priority to Urgent')
  assert.equal(serverText('en', 'Sudah lewat: WEB-2 Checkout: gagal'), 'Now late: WEB-2 Checkout: gagal')
  assert.equal(translate('en', '{0} kerja dah lewat', 1), '1 task is late'); assert.equal(translate('en', '{0} kerja dah lewat', 2), '2 tasks are late')
})
const it = (id: number, a: number | null = null, s: string | null = null, d: string | null = null) => ({ id, assignee_id: a, start_date: s, due_date: d }), o = { start: '2027-01-08', days: 2, mode: 'chain' as const, skip: true, keep: false }
test('auto jadual', () => {
  // 8 Jan 2027 ialah Jumaat
  assert.deepEqual(plan([it(1), it(2)], o).map(r => [r.start_date, r.due_date]), [['2027-01-08', '2027-01-11'], ['2027-01-12', '2027-01-13']])
  assert.deepEqual(plan([it(1), it(2)], { ...o, skip: false }).map(r => r.start_date), ['2027-01-08', '2027-01-10'])
  assert.deepEqual(plan([it(1, 5), it(2, 6), it(3, 5)], { ...o, mode: 'person' }).map(r => r.start_date), ['2027-01-08', '2027-01-08', '2027-01-12'])
  assert.deepEqual(plan([it(1), it(2)], { ...o, mode: 'together' }).map(r => r.start_date), ['2027-01-08', '2027-01-08'])
  assert.equal(plan([it(1, null, '2027-02-01', '2027-02-03')], { ...o, start: '2027-01-11', keep: true })[0].due_date, '2027-01-13')
})
