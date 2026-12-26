// Masa disimpan dalam minit. Nombor sahaja bermaksud jam, contohnya 1.5 ialah 1 jam 30 minit.
import type { Lang } from './i18n.ts'
export const MAX_DAY = 1440, MAX_ESTIMATE = 600_000, LONG_TIMER = 720
export function parseTime(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/,/g, '.'); let m = /^(\d{1,5}):([0-5]\d)$/.exec(s); if (m) return +m[1] * 60 + +m[2]
  if (/^(\d+\.?\d*|\.\d+)$/.test(s)) return Math.round(+s * 60)
  m = /^(?:(\d+(?:\.\d+)?)\s*(?:jam|j|hours?|hrs?|h))?\s*(?:(\d+(?:\.\d+)?)\s*(minit|minutes?|mins?|m)?)?$/.exec(s)
  return !m || (!m[1] && !m[2]) || (!m[1] && !m[3]) ? null : Math.round(+(m[1] ?? 0) * 60 + +(m[2] ?? 0))
}
export const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
export const span = (m: number, l: Lang) => { const h = Math.floor(m / 60), r = m % 60, j = l === 'en' ? 'h' : 'j'; return h && r ? `${h}${j} ${r}m` : h ? `${h}${j}` : `${r}m` }
export const hours = (m: number) => Math.round(m / 60 * 100) / 100
