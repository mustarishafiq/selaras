// Padankan lajur dan nilai dalam fail orang dengan project Selaras.
import { serial, type Cell } from './sheet.ts'
import { MAX_ESTIMATE, parseTime } from './time.ts'
export const MAX_IMPORT = 2000
export type Target = '' | 'title' | 'description' | 'status' | 'assignee' | 'priority' | 'type' | 'start' | 'due' | 'points' | 'estimate' | 'labels' | 'blocked' | 'code' | 'parent' | 'sprint' | 'release' | 'created' | 'done' | 'new' | `f${number}`
export type Order = 'dmy' | 'mdy'
type P = { types: string[]; statuses: { id: number; name: string; category: string; needs_approval: boolean; next_ids: number[] | null }[]; fields: { id: number; name: string; kind: string; options: string[]; required: boolean }[]; sprints: { id: number; name: string; state: string }[]; releases: { id: number; name: string; released_on: string | null }[]; can_manage: boolean; modules: string[] }
type Person = { id: number; name: string; email?: string }
const norm = (s: unknown) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const WORDS: [Target, string][] = [
  ['title', 'tajuk|title|summary|task name|nama kerja|nama task|nama tugasan|perkara|subject|kerja|task|tasks|tugasan|aktiviti|activity|to do|item|items|butiran kerja'], ['description', 'penerangan|description|keterangan|details|detail|butiran|nota|notes|note|catatan|remark|remarks|perincian'],
  ['status', 'status|state|column|list|keadaan|progress|peringkat|stage|list name'], ['assignee', 'penerima tugas|assignee|assigned to|assign to|owner|pic|person in charge|penanggungjawab|pegawai|staff|assignees|responsible|ditugaskan kepada|orang|assignee name|assignee email'],
  ['priority', 'keutamaan|priority|urgency|prioriti'], ['type', 'jenis|issue type|type|kategori kerja|jenis kerja'], ['start', 'tarikh mula|start date|start|mula|planned start|bermula'],
  ['due', 'tarikh siap|due date|due|deadline|tarikh akhir|end date|end|target date|tarikh tamat|tarikh target|due on|planned end|tamat'], ['points', 'point|points|story points|story point estimate|custom field story points|estimate|anggaran|mata'], ['estimate', 'anggaran jam|anggaran masa|estimate hours|estimate h|estimated hours|time estimate|jam anggaran'],
  ['labels', 'label|labels|tag|tags'], ['blocked', 'tersekat|blocked|sebab tersekat|blocked reason'], ['code', 'kod|code|issue key|key|id|task id|issue id|no|bil|no rujukan'], ['parent', 'induk|parent|parent key|parent id|parent task|epic link|kerja utama'], ['sprint', 'sprint'], ['release', 'versi|version|release|fix version|fix versions|fix version s|versi release|keluaran|milestone'],
  ['created', 'dibuat|created|created at|created date|tarikh dibuat|date created|tarikh terima'], ['done', 'disiapkan|resolved|completed at|completed date|completed|tarikh disiapkan|date closed|closed date|resolution date'],
]
const word = new Map(WORDS.flatMap(([t, s]) => s.split('|').map((w): [string, Target] => [w, t])))
export const isId = (h: string) => word.get(norm(h)) === 'code'
// Baris tajuk lajur tak semestinya baris pertama. -1 = tiada tajuk, senarai sahaja.
export function findHeader(rows: Cell[][]) {
  let best = -1, top = 0
  rows.slice(0, 15).forEach((r, y) => { const n = new Set(r.map(c => word.get(norm(c))).filter(Boolean)).size, full = r.filter(c => String(c ?? '').trim()).length; const s = full ? n + n / full : 0; if (n && s > top) { top = s; best = y } })
  if (best >= 0) return best
  const w = Math.max(0, ...rows.slice(0, 15).map(r => r.length)); return w > 1 ? Math.max(0, rows.findIndex(r => r.filter(c => String(c ?? '').trim()).length > 1)) : -1
}
export const headers = (rows: Cell[][], at: number) => { const w = Math.max(0, ...rows.slice(0, 500).map(r => r.length)); return Array.from({ length: w }, (_, c) => at < 0 ? '' : String(rows[at][c] ?? '').trim()) }
export function guess(head: string[], body: Cell[][], p: P): Target[] {
  const used = new Set<Target>(), out: Target[] = head.map(() => ''), put = (c: number, t: Target) => { if (used.has(t) && !['labels', 'sprint'].includes(t)) return; if ((t === 'sprint' || t === 'release') && !p.modules.includes(t)) return; used.add(t); out[c] = t }
  head.forEach((h, c) => { const f = p.fields.find(f => norm(f.name) === norm(h)); if (h && f) put(c, `f${f.id}`) })
  head.forEach((h, c) => { const t = word.get(norm(h)); if (t && !out[c]) put(c, t) })
  if (!used.has('title')) { // lajur teks yang paling panjang dan pelbagai
    let best = -1, top = 0; head.forEach((_, c) => { if (out[c]) return; const v = body.slice(0, 200).map(r => r[c]).filter((x): x is string => typeof x === 'string' && x.trim() !== '' && !date(x)), s = new Set(v).size * Math.min(40, v.reduce((n, x) => n + x.length, 0) / (v.length || 1)); if (s > top) { top = s; best = c } }); if (best >= 0) out[best] = 'title'
  }
  return out
}
const MON = ['jan', 'feb|peb', 'mar|mac', 'apr', 'may|mei', 'jun', 'jul', 'aug|ogo|ogos', 'sep|sept', 'oct|okt', 'nov', 'dec|dis'].flatMap((s, m) => s.split('|').map((x): [string, number] => [x, m + 1])), mon = (s: string) => MON.find(([x]) => s.toLowerCase().startsWith(x))?.[1]
export function date(v: Cell | undefined, order: Order = 'dmy'): string | null {
  if (typeof v === 'number' && v > 25000 && v < 80000) return serial(v)
  if (typeof v !== 'string') return null
  const s = v.trim(), mk = (y: number, m = 0, d = 0) => { if (y < 100) y += 2000; const x = new Date(Date.UTC(y, m - 1, d)); return y > 1970 && y < 2200 && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null }
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T ,])/.exec(s); if (m) return mk(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:$|[ ,])/.exec(s); if (m) return order === 'dmy' ? mk(+m[3], +m[2], +m[1]) : mk(+m[3], +m[1], +m[2])
  m = /^(?:[a-z]+,? )?(\d{1,2})[-/. ]([a-z]{3,9})[-/., ]+(\d{4}|\d{2})(?:$|[ ,])/i.exec(s); if (m) return mk(+m[3], mon(m[2]), +m[1])
  m = /^(?:[a-z]+, )?([a-z]{3,9})\.? (\d{1,2}),? (\d{4})(?:$|[ ,])/i.exec(s); return m ? mk(+m[3], mon(m[1]), +m[2]) : null
}
export function dateOrder(values: Cell[]): { order: Order; unsure: boolean } {
  let d = 0, m = 0, n = 0; for (const v of values) { const x = typeof v === 'string' && /^\s*(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(v); if (x) { n++; if (+x[1] > 12) d++; if (+x[2] > 12) m++ } }
  return { order: m > d ? 'mdy' : 'dmy', unsure: n > 0 && !d && !m }
}
export const number = (v: Cell | undefined) => { if (typeof v === 'number') return v; let s = String(v ?? '').replace(/rm|myr|\s|\$/gi, ''); if (/^\(.+\)$/.test(s)) s = '-' + s.slice(1, -1); if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replaceAll(',', ''); return /^-?\d+(\.\d+)?$/.test(s) ? +s : null }
const YES = new Set(['ya', 'yes', 'y', 'true', '1', 'x', 'betul', 'siap', 'done']), NO = new Set(['tidak', 'no', 'n', 'false', '0', 'tak', ''])
const bool = (v: Cell | undefined) => { if (typeof v === 'boolean') return v; if (/^[✓✔☑]/.test(String(v ?? ''))) return true; const s = norm(v); return YES.has(s) ? true : NO.has(s) ? false : null }
export const kindOf = (v: Cell[]): 'text' | 'number' | 'date' => { const f = v.filter(x => String(x ?? '').trim()); return !f.length ? 'text' : f.every(x => number(x) !== null) && !f.some(x => typeof x === 'string' && /^0\d/.test(x)) ? 'number' : f.every(x => date(x)) ? 'date' : 'text' }
export const key = (v: Cell | undefined) => norm(v) || String(v ?? '').trim()
const PRIO: [RegExp, number][] = [[/^(segera|urgent|highest|critical|blocker|kritikal|sangat tinggi|p0|p1)$/, 3], [/^(tinggi|high|major|p2)$/, 2], [/^(biasa|medium|normal|sederhana|p3)$/, 1], [/^(rendah|low|lowest|minor|trivial|p4|p5)$/, 0]]
const DONE = /^(siap|done|completed?|selesai|closed?|resolved|finish(ed)?|tutup|dah siap|sudah siap|100)$/, DOING = /^(in progress|doing|sedang.*|dalam proses|wip|on ?going|in review|review|testing|started|dalam tindakan|berjalan|separuh.*)$/
export const locked = (p: P) => !p.can_manage && p.statuses.some(s => s.needs_approval || s.next_ids)
export function guessStatus(v: string, p: P, cat?: string): number {
  const s = norm(v), hit = p.statuses.find(x => norm(x.name) === s); if (locked(p)) return p.statuses[0].id; if (hit) return hit.id
  const by = (c: string, last?: boolean) => { const l = p.statuses.filter(x => x.category === c); return (last ? l.at(-1) : l[0])?.id }
  return (cat === 'done' ? by('done', true) : cat === 'doing' ? by('doing') : undefined) ?? (DONE.test(s) ? by('done', true) : DOING.test(s) ? by('doing') : undefined) ?? p.statuses[0].id
}
export function guessPerson(v: string, people: Person[]): number | null {
  const raw = v.trim().toLowerCase(), s = norm(v); if (!s) return null
  const one = (l: Person[]) => l.length === 1 ? l[0].id : null
  return people.find(x => x.email?.toLowerCase() === raw)?.id ?? one(people.filter(x => norm(x.name) === s)) ?? (raw.includes('@') ? null : one(people.filter(x => { const n = norm(x.name).split(' '); return s.split(' ').every(w => n.includes(w)) })))
}
export type Setup = { map: Target[]; order: Record<number, Order>; status: Record<string, number>; person: Record<string, number | null>; skipSame: boolean }
export type Note = { k: string; n: number; a?: string }
export const doneish = (v: string) => DONE.test(norm(v)) ? 'done' : DOING.test(norm(v)) ? 'doing' : 'todo'
export type Row = { title: string; line: number; description?: string; type?: string; status_id?: number; priority?: number; assignee_id?: number | null; start_date?: string | null; due_date?: string | null; points?: number; estimate?: number; labels?: string[]; blocked?: string; sprint_id?: number; release_id?: number; created?: string; done?: string; parent?: number; vals: Record<string, any> }
export function build(head: string[], body: Cell[][], p: P, s: Setup, have: Set<string>, prios: readonly string[], today: string) {
  const notes = new Map<string, Note>(), note = (k: string, a?: string, n = 1) => { const id = k + '|' + (a ?? ''), x = notes.get(id); if (x) x.n += n; else notes.set(id, { k, n, a }) }
  const rows: Row[] = [], ids = new Map<string, number>(), asks: [Row, string][] = [], options = new Map<number, Set<string>>(), type = new Map(p.types.map(t => [norm(t), t])), spr = new Map(p.sprints.filter(x => x.state !== 'closed').map(x => [norm(x.name), x.id])), ver = new Map(p.releases.filter(x => !x.released_on).map(x => [norm(x.name), x.id])), made = s.map.flatMap((t, c) => t === 'new' ? [c] : [])
  let same = 0
  body.forEach((r, y) => {
    const cell = (c: number) => { const v = r[c] ?? null; return typeof v === 'string' ? v.trim().replace(/^'(?=[=+\-@])/, '') : v }, o: Row = { title: '', line: y, vals: {} }; let up = ''
    s.map.forEach((t, c) => {
      const v = cell(c), txt = v === null ? '' : typeof v === 'boolean' ? v ? 'Ya' : 'Tidak' : String(v), day = () => { const d = date(v, s.order[c]); if (!d) note('date', head[c]); return d ?? undefined }
      if (!t || !txt) return
      if (t === 'title') { o.title = txt.replace(/\s+/g, ' ').slice(0, 300); if (txt.length > 300) note('long') }
      else if (t === 'description') o.description = (o.description ? o.description + '\n\n' : '') + txt.slice(0, 20000)
      else if (t === 'status') o.status_id = s.status[key(v)] ?? guessStatus(txt, p)
      else if (t === 'assignee') { const w = s.person[key(v)]; if (w) o.assignee_id = w; else note('person', txt) }
      else if (t === 'priority') { const n = prios.findIndex(x => norm(x) === norm(v)), q = n >= 0 ? n : PRIO.find(([re]) => re.test(norm(v)))?.[1]; if (q === undefined) note('priority', txt); else o.priority = q }
      else if (t === 'type') { const x = type.get(norm(v)); if (x) o.type = x; else note('type', txt) }
      else if (t === 'start') o.start_date = day(); else if (t === 'due') o.due_date = day(); else if (t === 'created') o.created = day(); else if (t === 'done') o.done = day()
      else if (t === 'estimate') { const n = typeof v === 'number' ? Math.round(v * 60) : parseTime(String(v)); if (n === null || n < 0 || n > MAX_ESTIMATE) note('number', head[c]); else if (n) o.estimate = n }
      else if (t === 'points') { const n = number(v); if (n === null || n < 0 || n > 1000) note('number', head[c]); else o.points = n }
      else if (t === 'labels') o.labels = [...new Set([...o.labels ?? [], ...txt.split(/[,;\n]/).map(x => x.trim().slice(0, 40)).filter(Boolean)])].slice(0, 20)
      else if (t === 'blocked') { if (bool(v) !== false) o.blocked = txt.slice(0, 300) }
      else if (t === 'sprint') { const x = spr.get(norm(v)); if (x) o.sprint_id = x; else note('sprint', txt) }
      else if (t === 'release') { const x = ver.get(norm(txt)); if (x) o.release_id = x; else note('release', txt) }
      else if (t === 'parent') up = key(v)
      else if (t === 'new') { const k = kindOf(body.map(b => b[c] ?? null)), x = k === 'number' ? number(v) : k === 'date' ? date(v, s.order[c]) : txt.slice(0, 2000); if (x !== null) o.vals['n' + made.indexOf(c)] = x }
      else if (t !== 'code') {
        const f = p.fields.find(f => 'f' + f.id === t); if (!f) return
        let x: any = f.kind === 'number' || f.kind === 'money' ? number(v) : f.kind === 'date' ? date(v, s.order[c]) : f.kind === 'checkbox' ? bool(v) : f.kind === 'select' ? f.options.find(q => norm(q) === norm(v)) ?? null : txt.slice(0, 2000)
        if (x === null && f.kind === 'select' && p.can_manage) { const l = options.get(f.id) ?? new Set<string>(), t60 = txt.slice(0, 60); if (l.has(t60) || l.size + f.options.length < 50) { l.add(t60); options.set(f.id, l); x = t60 } }
        if (x === null) note('field', f.name); else o.vals[f.id] = x
      }
    })
    if (!o.title) { if (r.some(v => String(v ?? '').trim())) note('blank'); return }
    if (have.has(key(o.title))) { same++; if (s.skipSame) return }
    if (o.start_date && o.due_date && o.start_date > o.due_date) { note('swap'); delete o.start_date }
    if (o.created && o.created > today) delete o.created; if (o.done && o.done > today) delete o.done; if (o.created && o.done && o.done < o.created) delete o.created
    o.status_id ??= p.statuses[0].id
    for (const f of p.fields) if (f.required && (o.vals[f.id] === undefined || o.vals[f.id] === '')) note('need', f.name)
    if (rows.length >= MAX_IMPORT) return note('max')
    const n = rows.push(o) - 1; head.forEach((h, c) => { if ((s.map[c] === 'code' || isId(h)) && cell(c) !== null) ids.set(key(cell(c)), n) }); if (!ids.has(key(o.title))) ids.set(key(o.title), n); if (up) asks.push([o, up])
  })
  for (const [o, up] of asks) { const n = ids.get(up); if (n === undefined || rows[n] === o) note('parent'); else o.parent = n }
  for (const o of rows) if (o.parent !== undefined && rows[o.parent].parent !== undefined) { note('deep'); o.parent = undefined }
  return { rows, notes: [...notes.values()], same, fields: made.map(c => ({ name: (head[c] || `Lajur ${c + 1}`).slice(0, 80), kind: kindOf(body.map(b => b[c] ?? null)) })), options: [...options].map(([field_id, v]) => ({ field_id, values: [...v] })) }
}
