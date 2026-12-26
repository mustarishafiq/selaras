// Kira burndown dan hasil sprint daripada sejarah kerja. Setiap rekod ialah keadaan kerja selepas satu perubahan, ikut turutan masa.
import type { Cal } from './plan.ts'
export type Unit = 'n' | 'points' | 'estimate'
export const UNITS: Unit[] = ['n', 'points', 'estimate']
export type Log = { item_id: number; day: string; here: boolean; done: boolean; points: number | null; estimate: number | null; early: boolean }
export type Sum = { committed: number; done: number; left: number; added: number; removed: number; remain: number[]; ideal: number[] | null }
const next = (d: string, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const val = (l: Log, u: Unit) => u === 'n' ? 1 : l[u] ?? 0, tidy = (n: number) => Math.round(n * 100) / 100
export function sprintReport(logs: Log[], s: { start: string; end: string | null; closed: string | null }, today: string, cal: Cal) {
  const now = s.closed ?? today, last = [s.end ?? now, now, s.start].sort().at(-1)!, days: string[] = []
  for (let d = s.start; d <= last && days.length < 120; d = next(d)) days.push(d)
  const first = new Map<number, Log>(), cur = new Map<number, Log>(), after = new Set<number>()
  for (const l of logs) if (l.early) { first.set(l.item_id, l); cur.set(l.item_id, l) }
  // Kerja yang sudah siap sebelum sprint bermula bukan sebahagian daripada janji atau hasilnya.
  const begun = (id: number) => { const f = first.get(id); return !!f?.here && !f.done }
  const total = (u: Unit) => tidy([...cur.values()].reduce((n, l) => n + (l.here && !l.done ? val(l, u) : 0), 0)), remain: Record<Unit, number[]> = { n: [total('n')], points: [total('points')], estimate: [total('estimate')] }
  const rest = logs.filter(l => !l.early); let k = 0
  for (const d of days) { if (d > now) break; while (k < rest.length && rest[k].day <= d) { const l = rest[k++]; cur.set(l.item_id, l); if (l.here && !l.done) after.add(l.item_id) } for (const u of UNITS) remain[u].push(total(u)) }
  for (; k < rest.length; k++) { cur.set(rest[k].item_id, rest[k]); if (rest[k].here && !rest[k].done) after.add(rest[k].item_id) }
  const items = [...cur.values()].filter(l => begun(l.item_id) || after.has(l.item_id) || (l.here && !first.get(l.item_id)?.here)).map(l => ({ id: l.item_id, points: l.points, estimate: l.estimate, state: !l.here ? 'removed' : l.done ? 'done' : 'left', added: !first.get(l.item_id)?.here, log: l }))
  const off = new Set(cal.holidays.map(h => h.date)), rests = days.map(d => off.has(d) || cal.weekend.includes(new Date(d).getUTCDay())), span = s.end ? days.filter(d => d <= s.end!).length : 0, work = rests.slice(0, span).filter(r => !r).length
  const ideal = (c: number) => { if (!s.end || !span) return null; let w = 0; return [c, ...days.map((d, n) => { if (n < span && (work ? !rests[n] : true)) w++; return tidy(c * (1 - w / (work || span))) })] }
  const units = Object.fromEntries(UNITS.map(u => { const sum = (f: (i: (typeof items)[number]) => boolean) => tidy(items.reduce((n, i) => n + (f(i) ? val(i.log, u) : 0), 0)), committed = remain[u][0]; return [u, { committed, done: sum(i => i.state === 'done'), left: sum(i => i.state === 'left'), added: sum(i => i.added && i.state !== 'removed'), removed: sum(i => !i.added && i.state === 'removed'), remain: remain[u], ideal: ideal(committed) }] })) as Record<Unit, Sum>
  return { days, rests, units, items: items.map(({ log: _, ...i }) => i) }
}
// Beza dengan rancangan pada penghujung hari semalam, supaya hari ini tak dikira lambat sebelum ia habis.
export const pace = (s: Sum) => { const n = s.remain.length - 1; return s.ideal && n > 0 ? tidy(s.remain[n] - s.ideal[n - 1]) : null }
