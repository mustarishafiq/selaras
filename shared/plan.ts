export type PlanItem = { id: number; assignee_id: number | null; start_date: string | null; due_date: string | null }
export type PlanOptions = { start: string; days: number; mode: 'person' | 'chain' | 'together'; skip: boolean; keep: boolean }
export type Cal = { weekend: number[]; holidays: { date: string }[] }
export type Link = { from_id: number; to_id: number }
const day = 864e5, at = (d: string) => Date.parse(d + 'T00:00:00Z'), iso = (n: number) => new Date(n).toISOString().slice(0, 10)
export const span = (i: { start_date: string | null; due_date: string | null }) => { const a = i.start_date ?? i.due_date, b = i.due_date ?? i.start_date; return a && b ? { a, b } : null }

function clock(cal: Cal, skip = true) {
  const off = new Set(cal.holidays.map(h => h.date)), rest = (n: number) => skip && (cal.weekend.includes(new Date(n).getUTCDay()) || off.has(iso(n)))
  // Had 400 hari: elak gelung tanpa henti kalau kalendar penuh dengan cuti.
  const work = (n: number) => { for (let k = 0; k < 400 && rest(n); k++) n += day; return n }
  const length = (a: number, b: number) => { let c = 0; for (let n = a; n <= b; n += day) if (!rest(n)) c++; return Math.max(1, c) }
  const end = (s: number, len: number) => { let e = s; for (let k = 1; k < len; k++) e = work(e + day); return e }
  return { work, length, end }
}
// Susun ikut pautan: pendahulu dahulu, selain itu kekalkan susunan asal.
function ordered<X extends { id: number }>(items: X[], links: Link[]) {
  const ids = new Set(items.map(i => i.id)), left = new Map(items.map(i => [i.id, 0])), after = new Map<number, number[]>()
  for (const l of links) if (ids.has(l.from_id) && ids.has(l.to_id)) { left.set(l.to_id, left.get(l.to_id)! + 1); after.set(l.from_id, [...after.get(l.from_id) ?? [], l.to_id]) }
  const out: X[] = [], todo = [...items]
  while (todo.length) { const k = Math.max(0, todo.findIndex(i => !left.get(i.id))), [i] = todo.splice(k, 1); out.push(i); for (const n of after.get(i.id) ?? []) left.set(n, left.get(n)! - 1) }
  return out
}
// Susun banyak kerja sekali gus. `others` ialah kerja lain yang mungkin menjadi pendahulu.
export function plan(items: PlanItem[], o: PlanOptions, cal: Cal, links: Link[] = [], others: PlanItem[] = []) {
  const c = clock(cal, o.skip), next = new Map<string | number, number>(), ends = new Map<number, number>()
  for (const i of others) { const s = span(i); if (s) ends.set(i.id, at(s.b)) }
  for (const i of items) ends.delete(i.id)
  const done = new Map(ordered(items, links).map(i => {
    const s = span(i), len = o.keep && i.start_date && i.due_date ? c.length(at(s!.a), at(s!.b)) : Math.max(1, Math.floor(o.days) || 1)
    const lane = o.mode === 'chain' ? 'all' : o.mode === 'person' ? i.assignee_id ?? 'none' : `solo${i.id}`
    let from = next.get(lane) ?? at(o.start)
    for (const l of links) if (l.to_id === i.id && ends.has(l.from_id)) from = Math.max(from, ends.get(l.from_id)! + day)
    const a = c.work(from), b = c.end(a, len)
    next.set(lane, b + day); ends.set(i.id, b)
    return [i.id, { id: i.id, start_date: iso(a), due_date: iso(b) }] as const
  }))
  return items.map(i => done.get(i.id)!)
}
// Bila kerja bergerak, tolak kerja selepasnya yang kini bertindih. Hanya ke hadapan, tempoh hari bekerja dikekalkan.
export function push<X extends PlanItem & { done?: boolean }>(all: X[], links: Link[], changed: number[], cal: Cal) {
  const c = clock(cal), map = new Map(all.map(i => [i.id, { ...i }])), hot = new Set(changed), out = new Map<number, { id: number; start_date: string | null; due_date: string | null }>()
  for (const { id } of ordered(all, links)) {
    const i = map.get(id)!, s = span(i); if (!s || i.done) continue
    let from = 0
    for (const l of links) if (l.to_id === id && (hot.has(l.from_id) || hot.has(id))) { const p = map.get(l.from_id), q = p && !p.done && span(p); if (q && q.b >= s.a) from = Math.max(from, at(q.b) + day) }
    if (!from) continue
    const a = c.work(from), b = c.end(a, c.length(at(s.a), at(s.b)))
    if (i.start_date && i.due_date) { i.start_date = iso(a); i.due_date = iso(b) } else if (i.due_date) i.due_date = iso(a); else i.start_date = iso(a)
    hot.add(id); out.set(id, { id, start_date: i.start_date, due_date: i.due_date })
  }
  return [...out.values()]
}
