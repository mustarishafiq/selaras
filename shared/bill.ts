// Kiraan pelan dan bayaran. Semua harga dalam sen, dan masa dalam milisaat UTC.
export type Plan = { id: number; name: string; month: number; year: number; people: number; gb: number; free: boolean; active: boolean }
export type Cycle = 'month' | 'year'
export type Sub = { plan_id: number | null; until: number | null; rate: number }
export const DAY = 864e5, GRACE = 7
export const price = (p: Pick<Plan, 'month' | 'year'>, c: Cycle) => c === 'year' ? p.year : p.month
export const rm = (sen: number) => 'RM' + (sen / 100).toLocaleString('en-MY', { minimumFractionDigits: sen % 100 ? 2 : 0, maximumFractionDigits: 2 })
// 31 Jan tambah sebulan ialah hari terakhir Februari, bukan 3 Mac.
export function addMonths(at: number, n: number) {
  const d = new Date(at), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n)
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.getTime()
}
export const stateOf = (until: number | null, now: number): 'free' | 'ok' | 'grace' | 'ended' => until === null ? 'free' : now < until ? 'ok' : now < until + GRACE * DAY ? 'grace' : 'ended'
// Sambung pelan yang sama: tarikh lama diteruskan. Tukar pelan: bermula sekarang, dan baki lama ditukar menjadi hari tambahan.
export function nextTerm(s: Sub, planId: number, amount: number, cycle: Cycle, now: number) {
  const same = s.plan_id === planId && s.until !== null && now < s.until + GRACE * DAY, left = Math.max(0, (s.until ?? 0) - now) / DAY
  const from = same ? s.until! : now, end = addMonths(from, cycle === 'year' ? 12 : 1), credit = left * s.rate, extra = same ? 0 : Math.floor(credit / (amount / ((end - from) / DAY)))
  const until = end + extra * DAY
  return { from, until, extra, rate: (credit + amount) / Math.max(1, (until - now) / DAY) }
}
