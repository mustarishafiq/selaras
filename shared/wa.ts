// Nombor telefon dan teks alert WhatsApp. Diguna oleh server dan pratonton dalam browser.
// "012-345 6789" dianggap nombor Malaysia. Negara lain perlu bermula dengan + atau 00.
export function phoneOf(s: string): string | null {
  const t = s.trim(), d = t.replace(/[\s().-]/g, '').replace(/^\+/, ''); if (!/^\d+$/.test(d)) return null
  const n = t.startsWith('+') ? d : d.startsWith('00') ? d.slice(2) : d.startsWith('0') ? '6' + d : d
  if (n.startsWith('60')) return /^60[1-9]\d{7,9}$/.test(n) ? n : null
  return /^[1-9]\d{7,14}$/.test(n) ? n : null
}
export const showPhone = (n: string) => n.startsWith('60') ? `+60 ${n.slice(2, 4)}-${n.slice(4, -4)} ${n.slice(-4)}` : '+' + n
// Meta menolak baris baru, tab dan ruang berturutan dalam nilai template.
export const onePiece = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 600) || '-'
const cut = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t }
export function alertText(tr: (k: string, ...a: unknown[]) => string, name: string, org: string, rows: { text: string; href: string }[], home: string) {
  const one = rows.length === 1, top = rows.slice(0, 5)
  return {
    name: cut(name, 60), org: cut(org, 80), href: one ? rows[0].href : home,
    what: one ? cut(rows[0].text, 400) : tr('{0} alert baru', rows.length) + ', ' + cut(rows.slice(0, 3).map(r => cut(r.text, 110)).join('; '), 360),
    body: [`*Selaras, ${cut(org, 80).replace(/\*/g, '')}*`, ...(one ? [] : [tr('{0} alert baru', rows.length)]), ...top.map(r => `${cut(r.text, 300)}\n${r.href}`), ...(rows.length > 5 ? [`${tr('Lihat {0} lagi', rows.length - 5)}\n${home}`] : [])].join('\n\n'),
  }
}
// Telegram terima HTML ringkas, jadi teks alert itu sendiri menjadi link.
const safe = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export function tgText(tr: (k: string, ...a: unknown[]) => string, org: string, rows: { text: string; href: string }[], home: string) {
  const a = (text: string, href: string) => `<a href="${safe(href)}">${safe(cut(text, 300))}</a>`
  return [`<b>Selaras, ${safe(cut(org, 80))}</b>`, ...(rows.length > 1 ? [tr('{0} alert baru', rows.length)] : []), ...rows.slice(0, 8).map(r => a(r.text, r.href)), ...(rows.length > 8 ? [a(tr('Lihat {0} lagi', rows.length - 8), home)] : [])].join('\n\n')
}
// Teks yang admin hantar kepada Meta untuk kelulusan.
export const TEMPLATE = { ms: 'Hai {{1}}, ada alert kerja untuk anda di {{2}}: {{3}}. Buka {{4}} untuk lihat dan kemas kini.', en: 'Hi {{1}}, you have a work alert in {{2}}: {{3}}. Open {{4}} to view and update it.' }
export const fillTemplate = (l: 'ms' | 'en', v: string[]) => TEMPLATE[l].replace(/\{\{(\d)\}\}/g, (_, n) => v[+n - 1])
