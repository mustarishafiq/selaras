// Tapisan kerja. Dikongsi oleh halaman carian, tapisan disimpan dan server.
// Nilai berbilang dipisahkan dengan koma. assignee: id, `me` atau `none`.
export const KEYS = ['q', 'project', 'assignee', 'state', 'when', 'priority', 'due', 'sort'] as const
export type Query = Partial<Record<typeof KEYS[number], string>>
const list = (s: string, ok: RegExp) => [...new Set(s.split(','))].filter(x => ok.test(x)).slice(0, 50).sort().join(',')
const ONE: Record<string, RegExp> = { when: /^(overdue|today|week|month|none)$/, due: /^\d{4}-\d\d-\d\d$/, sort: /^(due|prio)$/ }
const MANY: Record<string, RegExp> = { project: /^\d{1,9}$/, assignee: /^(\d{1,9}|me|none)$/, state: /^(open|blocked|done)$/, priority: /^[0-3]$/ }
// Buang apa yang tidak dikenali supaya dua tapisan yang sama nampak sama.
export function clean(x: Record<string, unknown>): Query {
  const o: Query = {}, s = (k: string) => typeof x[k] === 'string' ? (x[k] as string).trim() : ''
  for (const k of KEYS) { const v = k === 'q' ? s(k).slice(0, 200) : MANY[k] ? list(s(k), MANY[k]) : ONE[k].test(s(k)) ? s(k) : ''; if (v) o[k] = v }
  if (s('state') === 'overdue') o.when = 'overdue' // pautan lama
  return o
}
export const active = (q: Query) => KEYS.some(k => k !== 'sort' && q[k])
export const same = (a: Query, b: Query) => KEYS.every(k => (a[k] ?? '') === (b[k] ?? ''))
// Tapisan pantas yang sentiasa ada.
export const QUICK: Record<string, Query> = { mine: { assignee: 'me', state: 'open', sort: 'due' }, late: { when: 'overdue', sort: 'due' }, week: { when: 'week', sort: 'due' }, free: { assignee: 'none', state: 'open' }, stuck: { state: 'blocked' } }
