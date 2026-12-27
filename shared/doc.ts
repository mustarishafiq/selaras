// Isi dokumen disimpan sebagai JSON editor. Hanya nod dan tanda dalam senarai ini diterima, jadi tiada HTML mentah yang boleh masuk.
export type N = { type: string; attrs?: Record<string, any>; content?: N[]; text?: string; marks?: { type: string; attrs?: any }[] }
const NODES = new Set('doc paragraph text heading bulletList orderedList listItem taskList taskItem blockquote codeBlock horizontalRule hardBreak table tableRow tableCell tableHeader image kerja'.split(' '))
const MARKS = new Set('bold italic underline strike code link'.split(' '))
export const safeHref = (h: unknown) => typeof h === 'string' && h.length < 2000 && (/^(https?:\/\/|mailto:|tel:)/i.test(h) || /^\/(?![/\\])/.test(h) || /^#/.test(h))
const ATTRS: Record<string, Record<string, (v: any) => boolean>> = {
  heading: { level: v => [1, 2, 3].includes(v) }, orderedList: { start: v => Number.isInteger(v), type: v => v === null }, taskItem: { checked: v => typeof v === 'boolean' }, codeBlock: { language: v => v === null || /^[\w+-]{1,20}$/.test(v) },
  image: { src: v => /^\/api\/files\/\d{1,9}$/.test(v), alt: v => v === null || typeof v === 'string' && v.length < 300, title: v => v === null, width: v => v === null, height: v => v === null }, kerja: { id: v => Number.isInteger(v) && v > 0, code: v => typeof v === 'string' && v.length < 30, title: v => typeof v === 'string' && v.length <= 300 },
}
const cell = { colspan: (v: any) => Number.isInteger(v) && v > 0 && v < 50, rowspan: (v: any) => Number.isInteger(v) && v > 0 && v < 200, colwidth: (v: any) => v === null || Array.isArray(v) && v.every(x => typeof x === 'number'), align: (v: any) => v === null }
ATTRS.tableCell = ATTRS.tableHeader = cell
export const EMPTY: N = { type: 'doc', content: [{ type: 'paragraph' }] }
// Pulangkan salinan bersih bersama teks dan kerja yang disebut, atau null kalau isinya tidak sah.
export function cleanDoc(x: unknown): { body: N; text: string; items: number[]; files: number[] } | null {
  const items = new Set<number>(), files = new Set<number>(); let text = '', count = 0
  const go = (n: any, deep: number): N | null => {
    if (!n || typeof n !== 'object' || !NODES.has(n.type) || deep > 30 || ++count > 20000) return null
    const o: N = { type: n.type }, rule = ATTRS[n.type]
    if (rule && n.attrs) { o.attrs = {}; for (const [k, ok] of Object.entries(rule)) if (Object.hasOwn(n.attrs, k)) { if (!ok(n.attrs[k])) return null; o.attrs[k] = n.attrs[k] } }
    if (n.type === 'text') { if (typeof n.text !== 'string' || !n.text) return null; o.text = n.text; text += n.text }
    if (n.type === 'image') { if (!o.attrs?.src) return null; files.add(+o.attrs.src.split('/').pop()) }
    if (n.type === 'kerja') { if (!o.attrs?.id) return null; items.add(o.attrs.id); text += `${o.attrs.code} ${o.attrs.title}` }
    if (n.marks) { if (!Array.isArray(n.marks)) return null; o.marks = []; for (const m of n.marks) { if (!MARKS.has(m?.type)) return null; if (m.type === 'link') { if (!safeHref(m.attrs?.href)) continue; o.marks.push({ type: 'link', attrs: { href: m.attrs.href } }) } else o.marks.push({ type: m.type }) } }
    if (n.content) { if (!Array.isArray(n.content)) return null; o.content = []; for (const c of n.content) { const y = go(c, deep + 1); if (!y) return null; o.content.push(y) } }
    if (['paragraph', 'heading', 'codeBlock', 'hardBreak', 'tableCell', 'tableHeader'].includes(n.type)) text += '\n'
    return o
  }
  const body = go(x, 0); return body?.type === 'doc' ? { body, text: text.replace(/\n{2,}/g, '\n').trim(), items: [...items], files: [...files] } : null
}
const t = (s: string): N[] => s ? [{ type: 'text', text: s }] : [], p = (s = ''): N => ({ type: 'paragraph', content: t(s) }), h = (s: string): N => ({ type: 'heading', attrs: { level: 2 }, content: t(s) })
const li = (kind: 'bulletList' | 'orderedList' | 'taskList', l: string[]): N => ({ type: kind, content: l.map(s => kind === 'taskList' ? { type: 'taskItem', attrs: { checked: false }, content: [p(s)] } : { type: 'listItem', content: [p(s)] }) })
const tb = (rows: string[][]): N => ({ type: 'table', content: rows.map((r, n) => ({ type: 'tableRow', content: r.map(s => ({ type: n ? 'tableCell' : 'tableHeader', content: [p(s)] })) })) })
export const KITS = ['minit', 'sop', 'plan', 'putus', 'baru'] as const
export type Kit = typeof KITS[number]
// Contoh halaman. `d` ialah tarikh yang sudah ditulis dalam bahasa orang itu.
export function kit(k: Kit, en: boolean, d: string): { title: string; body: N } {
  const x = (ms: string, e: string) => en ? e : ms, doc = (...content: N[]): N => ({ type: 'doc', content })
  if (k === 'minit') return { title: x(`Mesyuarat ${d}`, `Meeting ${d}`), body: doc(h(x('Hadir', 'Present')), p(), h(x('Perkara dibincang', 'Discussion')), li('bulletList', ['']), h(x('Keputusan', 'Decisions')), li('bulletList', ['']), h(x('Tindakan', 'Actions')), li('taskList', ['', ''])) }
  if (k === 'sop') return { title: x('SOP: ', 'SOP: '), body: doc(h(x('Tujuan', 'Purpose')), p(), h(x('Siapa bertanggungjawab', 'Who is responsible')), tb([[x('Peranan', 'Role'), x('Tanggungjawab', 'Responsibility')], ['', ''], ['', '']]), h(x('Langkah', 'Steps')), li('orderedList', ['', '', '']), h(x('Kalau ada masalah', 'If something goes wrong')), p()) }
  if (k === 'plan') return { title: x('Rancangan: ', 'Plan: '), body: doc(h(x('Matlamat', 'Goal')), p(), h(x('Apa yang termasuk', 'What is included')), li('bulletList', ['']), h(x('Apa yang tidak termasuk', 'What is not included')), li('bulletList', ['']), h(x('Tarikh penting', 'Key dates')), tb([[x('Perkara', 'Item'), x('Tarikh', 'Date'), x('Siapa', 'Who')], ['', '', ''], ['', '', '']]), h(x('Risiko', 'Risks')), li('bulletList', [''])) }
  if (k === 'putus') return { title: x('Keputusan: ', 'Decision: '), body: doc(h(x('Soalan', 'Question')), p(), h(x('Pilihan', 'Options')), tb([[x('Pilihan', 'Option'), x('Kelebihan', 'Pros'), x('Kekurangan', 'Cons')], ['A', '', ''], ['B', '', '']]), h(x('Keputusan dan sebab', 'Decision and reason')), p()) }
  return { title: x('Panduan ahli baru', 'New member guide'), body: doc(p(x('Selamat datang! Ini perkara yang perlu diselesaikan pada minggu pertama.', 'Welcome! Here is what to finish in your first week.')), h(x('Hari pertama', 'First day')), li('taskList', [x('Dapatkan akses ke sistem', 'Get access to the systems'), x('Kenal ahli team', 'Meet the team')]), h(x('Minggu pertama', 'First week')), li('taskList', ['', '']), h(x('Orang untuk dihubungi', 'People to contact')), tb([[x('Nama', 'Name'), x('Untuk apa', 'For what')], ['', '']])) }
}
// HTML untuk dibuka di luar Selaras. Semua teks dilepaskan (escape), dan hanya nod dalam NODES yang dikenali.
export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
export function docHtml(n: N, img: (id: number, alt: string) => string): string {
  const a = n.attrs ?? {}, kids = () => (n.content ?? []).map(c => docHtml(c, img)).join(''), wrap = (t: string, x = '') => `<${t}${x}>${kids()}</${t}>`
  switch (n.type) {
    case 'text': return (n.marks ?? []).reduce((s, m) => m.type === 'link' ? safeHref(m.attrs?.href) ? `<a href="${esc(m.attrs.href)}">${s}</a>` : s : ({ bold: `<strong>${s}</strong>`, italic: `<em>${s}</em>`, underline: `<u>${s}</u>`, strike: `<s>${s}</s>`, code: `<code>${s}</code>` } as Record<string, string>)[m.type] ?? s, esc(n.text ?? ''))
    case 'paragraph': return wrap('p')
    case 'heading': return wrap('h' + (1 + (+a.level || 1)))
    case 'bulletList': return wrap('ul')
    case 'orderedList': return wrap('ol', a.start > 1 ? ` start="${+a.start}"` : '')
    case 'taskList': return wrap('ul', ' class="task"')
    case 'listItem': return wrap('li')
    case 'taskItem': return `<li>${a.checked ? '☑' : '☐'} <div>${kids()}</div></li>`
    case 'blockquote': return wrap('blockquote')
    case 'codeBlock': return `<pre><code>${kids()}</code></pre>`
    case 'horizontalRule': return '<hr>'
    case 'hardBreak': return '<br>'
    case 'table': return wrap('table')
    case 'tableRow': return wrap('tr')
    case 'tableCell': case 'tableHeader': return wrap(n.type === 'tableCell' ? 'td' : 'th', (a.colspan > 1 ? ` colspan="${+a.colspan}"` : '') + (a.rowspan > 1 ? ` rowspan="${+a.rowspan}"` : ''))
    case 'image': return img(+String(a.src).split('/').pop()!, String(a.alt ?? ''))
    case 'kerja': return `<b>${esc(`${a.code} ${a.title}`)}</b>`
    default: return kids()
  }
}
