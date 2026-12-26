// Kiraan tarikh untuk kerja berulang. Dikongsi oleh server dan pratonton dalam borang.
export type Rule = {
  freq: 'day' | 'week' | 'month' | 'year'; every: number
  days: number[]                      // minggu: 0 Ahad hingga 6 Sabtu
  mode: 'date' | 'weekday'            // bulan/tahun: tarikh tetap, atau contohnya Isnin pertama
  day: number                         // 1-31, 0 = hari terakhir
  nth: number; wday: number           // nth 1-4, 0 = terakhir
  shift: 'none' | 'before' | 'after' | 'skip' // jika jatuh pada cuti
  start: string
}
type Cal = { weekend: number[]; holidays: { date: string }[] }
const DAY = 864e5, at = (d: string) => Date.parse(d + 'T00:00:00Z'), iso = (n: number) => new Date(n).toISOString().slice(0, 10)
const month = (d: string) => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1
const last = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate()
const monday = (n: number) => n - ((new Date(n).getUTCDay() + 6) % 7) * DAY
export const isRest = (d: string, c: Cal) => c.weekend.includes(new Date(at(d)).getUTCDay()) || c.holidays.some(h => h.date === d)
export function matches(r: Rule, d: string) {
  const n = at(d), s = at(r.start), w = new Date(n).getUTCDay(), dom = +d.slice(8); if (n < s) return false
  if (r.freq === 'day') return (n - s) / DAY % r.every === 0
  if (r.freq === 'week') return r.days.includes(w) && (monday(n) - monday(s)) / (7 * DAY) % r.every === 0
  if ((month(d) - month(r.start)) % (r.freq === 'year' ? r.every * 12 : r.every)) return false
  if (r.mode === 'weekday') return w === r.wday && (r.nth ? Math.ceil(dom / 7) === r.nth : dom + 7 > last(d))
  return dom === Math.min(r.day || 31, last(d))
}
export function shifted(r: Rule, d: string, c: Cal) {
  if (r.shift !== 'before' && r.shift !== 'after') return d
  let n = at(d); for (let k = 0; k < 60 && isRest(iso(n), c); k++) n += r.shift === 'before' ? -DAY : DAY
  return isRest(iso(n), c) ? d : iso(n)
}
// Tarikh asal seterusnya selepas `after`. null kalau tiada.
export function nextDate(r: Rule, after: string, c: Cal) {
  for (let n = Math.max(at(after) + DAY, at(r.start)), k = 0; k < 9000; k++, n += DAY) { const d = iso(n); if (matches(r, d) && !(r.shift === 'skip' && isRest(d, c))) return d }
  return null
}
// Giliran pertama yang tarikh siapnya (selepas dianjak) belum berlalu.
export function firstDate(r: Rule, after: string, c: Cal, today: string) {
  let d = nextDate(r, after, c); for (let k = 0; d && shifted(r, d, c) < today && k < 60; k++) d = nextDate(r, d, c)
  return d
}
export function upcoming(r: Rule, after: string, c: Cal, count: number, until?: string | null, today = '') {
  const out: string[] = []; let d = firstDate(r, after, c, today)
  while (d && out.length < count && !(until && d > until)) { out.push(shifted(r, d, c)); d = nextDate(r, d, c) }
  return out
}
const MS = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'], EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// {bulan}, {tahun} dan {tarikh} dalam tajuk diganti ikut tarikh giliran itu.
export const fillTitle = (s: string, d: string, lang: string) => s.replace(/\{(bulan|month|tahun|year|tarikh|date)\}/gi, (_, k) => /bulan|month/i.test(k) ? (lang === 'en' ? EN : MS)[+d.slice(5, 7) - 1] : /tahun|year/i.test(k) ? d.slice(0, 4) : `${+d.slice(8)}/${+d.slice(5, 7)}/${d.slice(0, 4)}`).slice(0, 300)
