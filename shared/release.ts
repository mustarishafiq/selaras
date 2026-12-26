// Nota keluaran: teks ringkas dengan "## tajuk" dan "- butiran", dijana daripada kerja yang siap.
export type Rel = { id: number; name: string; about: string; due_date: string | null; released_on: string | null; notes: string }
type It = { id: number; code: string; title: string; type: string; category: string; parent_id: number | null; num: number }
export function draft(items: It[], types: string[], codes = true) {
  const done = items.filter(i => i.category === 'done'), ids = new Set(done.map(i => i.id)), top = done.filter(i => !i.parent_id || !ids.has(i.parent_id)).sort((a, b) => a.num - b.num)
  const kinds = [...new Set([...types, ...top.map(i => i.type)])].filter(t => top.some(i => i.type === t)), line = (i: It) => `- ${i.title}${codes ? ` (${i.code})` : ''}`
  return kinds.length < 2 ? top.map(line).join('\n') : kinds.map(t => [`## ${t}`, ...top.filter(i => i.type === t).map(line)].join('\n')).join('\n\n')
}
export type Bit = { h: string } | { p: string } | { li: string[] }
export function parse(s: string): Bit[] {
  const out: Bit[] = []
  for (const l of s.split(/\r?\n/)) {
    const t = l.trim(), h = /^#{1,3}\s+(.+)$/.exec(t), i = /^[-*•]\s+(.+)$/.exec(t), last = out.at(-1); if (!t) continue
    if (h) out.push({ h: h[1] }); else if (i) { if (last && 'li' in last) last.li.push(i[1]); else out.push({ li: [i[1]] }) } else out.push({ p: t })
  }
  return out
}
// Untuk ditampal dalam WhatsApp atau email.
export const plain = (title: string, s: string) => [title, ...parse(s).map(b => 'h' in b ? b.h : 'p' in b ? b.p : b.li.map(x => `• ${x}`).join('\n'))].reduce((a, x, n, all) => a + (n ? (n > 1 && x.startsWith('•') && !all[n - 1].startsWith('•') ? '\n' : '\n\n') : '') + x, '')
// Nama seterusnya: naikkan nombor terakhir, "1.4" ke "1.5".
export const next = (names: string[], first = '1.0') => { const m = /^(.*?)(\d+)(\D*)$/.exec(names.at(-1) ?? ''); if (!m) return names.length ? '' : first; const s = m[1] + (+m[2] + 1) + m[3]; return names.includes(s) ? '' : s }
