export type PlanItem = { id: number; assignee_id: number | null; start_date: string | null; due_date: string | null }
export type PlanOptions = { start: string; days: number; mode: 'person' | 'chain' | 'together'; skip: boolean; keep: boolean }
const day = 864e5, at = (d: string) => Date.parse(d + 'T00:00:00Z'), iso = (n: number) => new Date(n).toISOString().slice(0, 10)
const rest = (n: number) => new Date(n).getUTCDay() % 6 === 0
// Susun banyak kerja sekali gus. Pulangkan tarikh mula dan siap (kedua-duanya termasuk).
export function plan(items: PlanItem[], o: PlanOptions) {
  const work = (n: number) => { while (o.skip && rest(n)) n += day; return n }
  const next = new Map<string | number, number>()
  return items.map(i => {
    let len = Math.max(1, Math.floor(o.days) || 1)
    if (o.keep && i.start_date && i.due_date) { len = 0; for (let n = at(i.start_date); n <= at(i.due_date); n += day) if (!o.skip || !rest(n)) len++; len = Math.max(1, len) }
    const lane = o.mode === 'chain' ? 'all' : o.mode === 'person' ? i.assignee_id ?? 'none' : `solo${i.id}`
    const s = work(next.get(lane) ?? at(o.start)); let e = s
    for (let k = 1; k < len; k++) e = work(e + day)
    next.set(lane, e + day)
    return { id: i.id, start_date: iso(s), due_date: iso(e) }
  })
}
