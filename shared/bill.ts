// Modul yang boleh dikunci. Papan, senarai, jadual, kalendar, carian, import dan export sentiasa terbuka, jadi data tidak pernah tersangkut.
export const MODS = ['time', 'report', 'release', 'repeat', 'chat', 'repo', 'api', 'ai'] as const
export type Mod = typeof MODS[number]
export const MOD_NAME: Record<Mod, string> = { time: 'Jejak masa', report: 'Laporan sprint', release: 'Versi', repeat: 'Kerja berulang', chat: 'WhatsApp dan Telegram', repo: 'GitHub dan GitLab', api: 'API dan webhook', ai: 'Pembantu AI' }
// Kiraan pelan dan bayaran. Semua harga dalam sen, dan masa dalam milisaat UTC.
export type Plan = { id: number; name: string; month: number; year: number; people: number; gb: number; free: boolean; active: boolean; mods: Mod[] }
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
// Hari percuma daripada pemilik platform. Nilai yang sudah dibayar kekal sama, cuma tersebar pada lebih banyak hari.
export const extend = (s: { until: number | null; rate: number }, days: number, now: number) => { const old = Math.max(now, s.until ?? now), until = old + days * DAY; return { until, rate: until > now ? (old - now) * s.rate / (until - now) : 0 } }
// Bila langganan modul bermula: terus, selepas tempoh percuma tamat, atau null kalau pelan berbayar sudah merangkuminya.
export const modStart = (p: { mods: string[]; state: string; until: number | null; rate: number }, m: string, now: number) => !p.mods.includes(m) || p.state === 'grace' ? now : p.state === 'ok' && p.rate === 0 ? p.until! : null
// `credit` ialah baki modul yang kini termasuk dalam pelan baru.
// Sambung pelan yang sama: tarikh lama diteruskan. Tukar pelan: bermula sekarang, dan baki lama ditukar menjadi hari tambahan.
export function nextTerm(s: Sub, planId: number, amount: number, cycle: Cycle, now: number, credit = 0, start = now) {
  const same = s.plan_id === planId && s.until !== null && now < s.until + GRACE * DAY, left = Math.max(0, (s.until ?? 0) - now) / DAY
  const from = same ? s.until!  : start, end = addMonths(from, cycle === 'year' ? 12 : 1), worth = left * s.rate, extra = Math.floor(((same ? 0 : worth) + credit) / (amount / ((end - from) / DAY)))
  const until = end + extra * DAY
  return { from, until, extra, rate: (worth + credit + amount) / Math.max(1, (until - now) / DAY) }
}
