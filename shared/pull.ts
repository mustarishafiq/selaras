// Tukar data Jira, Trello dan Asana kepada jadual yang difahami oleh langkah import biasa.
import type { Cell } from './sheet.ts'
export const SOURCES = ['jira', 'trello', 'asana'] as const
export type Source = typeof SOURCES[number]
export type Said = { who: string; at: string; text: string }
export type Cat = 'todo' | 'doing' | 'done'
// `said` ikut nombor baris selepas tajuk lajur. `cats` memberitahu status asal itu belum mula, sedang jalan atau siap.
export type Pulled = { name: string; source: Source; rows: Cell[][]; said: Record<number, Said[]>; cats: Record<string, Cat>; cut: boolean }
type Line = { code: string; title: string; about?: string; status?: string; who?: string; prio?: string; type?: string; start?: string; due?: string; points?: number; hours?: number; labels?: string[]; parent?: string; sprint?: string; release?: string; made?: string; done?: string; url?: string; said?: Said[]; more?: Record<string, Cell> }
const HEAD = ['Kod', 'Tajuk', 'Penerangan', 'Status', 'Penerima tugas', 'Keutamaan', 'Jenis', 'Tarikh mula', 'Tarikh siap', 'Point', 'Anggaran jam', 'Label', 'Induk', 'Sprint', 'Versi', 'Dibuat', 'Disiapkan']
const day = (s: any) => typeof s === 'string' && /^\d{4}-\d\d-\d\d/.test(s) ? s.length > 10 ? new Date(Date.parse(s) + 8 * 3600_000).toISOString().slice(0, 10) : s : undefined
const said = (l: Said[]) => l.filter(x => x.text.trim() && !Number.isNaN(Date.parse(x.at))).sort((a, b) => a.at < b.at ? -1 : 1).slice(-100).map(x => ({ who: x.who.slice(0, 80) || 'Tanpa nama', at: new Date(x.at).toISOString(), text: x.text.trim().slice(0, 10000) }))
export function table(source: Source, name: string, lines: Line[], cats: Record<string, Cat>, max: number): Pulled {
  const cut = lines.length > max, l = lines.slice(0, max), more = [...new Set(l.flatMap(x => Object.keys(x.more ?? {})))].slice(0, 20), out: Pulled = { name, source, cats, cut, said: {}, rows: [[...HEAD, ...more]] }
  l.forEach((x, n) => {
    out.rows.push([x.code, x.title || 'Tanpa tajuk', [x.about?.trim(), x.url].filter(Boolean).join('\n\n') || null, x.status ?? null, x.who ?? null, x.prio ?? null, x.type ?? null, x.start ?? null, x.due ?? null, x.points ?? null, x.hours ?? null, x.labels?.map(s => s.replace(/,/g, ' ')).join(', ') || null, x.parent ?? null, x.sprint ?? null, x.release ?? null, x.made ?? null, x.done ?? null, ...more.map(k => x.more?.[k] ?? null)])
    const s = said(x.said ?? []); if (s.length) out.said[n] = s
  }); return out
}
// Penerangan Jira ialah pokok nod. Ambil teksnya, dan kekalkan senarai serta perenggan.
export function adf(n: any, deep = 0): string {
  if (!n || typeof n !== 'object' || deep > 40) return ''
  const kids = (sep = '') => (Array.isArray(n.content) ? n.content : []).map((x: any) => adf(x, deep + 1)).join(sep), a = n.attrs ?? {}
  switch (n.type) {
    case 'text': { const h = n.marks?.find((m: any) => m.type === 'link')?.attrs?.href; return h && h !== n.text ? `${n.text} (${h})` : n.text ?? '' }
    case 'hardBreak': return '\n'; case 'mention': case 'emoji': case 'status': return a.text ?? a.shortName ?? ''; case 'date': return day(new Date(+a.timestamp || 0).toISOString()) ?? ''; case 'inlineCard': case 'blockCard': case 'embedCard': return a.url ?? ''; case 'rule': return '---\n'
    case 'bulletList': case 'orderedList': case 'taskList': return (n.content ?? []).map((x: any, k: number) => (n.type === 'orderedList' ? `${k + 1}. ` : x.attrs?.state === 'DONE' ? '[x] ' : n.type === 'taskList' ? '[ ] ' : '- ') + adf(x, deep + 1).trim().replace(/\n/g, '\n  ')).join('\n') + '\n\n'
    case 'tableRow': return (n.content ?? []).map((x: any) => adf(x, deep + 1).trim()).join(' | ') + '\n'; case 'table': return kids() + '\n'
    case 'paragraph': case 'heading': case 'codeBlock': return kids() + '\n\n'
    default: return kids()
  }
}
const CAT: Record<string, Cat> = { new: 'todo', undefined: 'todo', indeterminate: 'doing', done: 'done' }
export function jira(site: string, key: string, issues: any[], ids: { sprint?: string; points?: string[]; start?: string }, max: number, email: (u: any) => string | undefined): Pulled {
  const cats: Record<string, Cat> = {}
  return table('jira', key, issues.map((i): Line => {
    const f = i.fields ?? {}, s = f.status?.name, sp = ids.sprint && Array.isArray(f[ids.sprint]) ? f[ids.sprint].at(-1)?.name : undefined; if (s) cats[s] = CAT[f.status.statusCategory?.key] ?? 'todo'
    return { code: i.key, title: f.summary, about: adf(f.description).trim(), status: s, who: email(f.assignee), prio: f.priority?.name, type: f.issuetype?.name, start: ids.start && day(f[ids.start]), due: day(f.duedate), points: ids.points?.map(k => f[k]).find(x => typeof x === 'number'), hours: f.timeoriginalestimate ? Math.round(f.timeoriginalestimate / 36) / 100 : undefined, labels: f.labels, parent: f.parent?.key, sprint: sp, release: f.fixVersions?.[0]?.name, made: day(f.created), done: day(f.resolutiondate), url: `https://${site}/browse/${i.key}`, said: (f.comment?.comments ?? []).map((c: any) => ({ who: c.author?.displayName ?? '', at: c.created, text: adf(c.body) })) }
  }), cats, max)
}
const DONE = /^(done|completed?|closed?|siap|selesai|finish(ed)?|tutup)$/i
// Bentuknya sama untuk fail JSON yang dieksport dari menu Trello dan untuk API.
export function trello(b: any, max: number, email: (u: any) => string | undefined = u => u?.fullName): Pulled {
  const list = new Map<string, any>((b.lists ?? []).map((l: any) => [l.id, l])), who = new Map<string, any>((b.members ?? []).map((m: any) => [m.id, m])), fields = new Map<string, any>((b.customFields ?? []).map((f: any) => [f.id, f])), cats: Record<string, Cat> = {}, lines: Line[] = [], checks = new Map<string, any[]>(), talk = new Map<string, Said[]>()
  for (const c of [...b.checklists ?? [], ...(b.cards ?? []).flatMap((c: any) => c.checklists ?? [])]) if (!checks.get(c.idCard)?.some(x => x.id === c.id)) checks.set(c.idCard, [...checks.get(c.idCard) ?? [], c])
  for (const a of b.actions ?? []) if (a.type === 'commentCard' && a.data?.card?.id) talk.set(a.data.card.id, [...talk.get(a.data.card.id) ?? [], { who: a.memberCreator?.fullName ?? '', at: a.date, text: a.data.text ?? '' }])
  const made = (id: string) => day(new Date(parseInt(String(id).slice(0, 8), 16) * 1000).toISOString())
  for (const l of b.lists ?? []) if (!l.closed) cats[l.name] = DONE.test(l.name.trim()) ? 'done' : 'todo'
  for (const c of b.cards ?? []) {
    const l = list.get(c.idList); if (c.closed || !l || l.closed) continue; const more: Record<string, Cell> = {}, sub = checks.get(c.id) ?? []
    for (const v of c.customFieldItems ?? []) { const f = fields.get(v.idCustomField), x = v.idValue ? f?.options?.find((o: any) => (o.id ?? o._id) === v.idValue)?.value?.text : v.value?.text ?? v.value?.number ?? day(v.value?.date) ?? (v.value?.checked === undefined ? null : v.value.checked === 'true'); if (f?.name && x !== null && x !== undefined) more[f.name] = x }
    lines.push({ code: c.id, title: c.name, about: c.desc, status: l.name, who: email(who.get(c.idMembers?.[0])), start: day(c.start), due: day(c.due), labels: (c.labels ?? []).map((x: any) => x.name || x.color).filter(Boolean), made: made(c.id), url: c.shortUrl ?? c.url, said: talk.get(c.id), more })
    for (const k of sub) for (const x of k.checkItems ?? []) { const s = x.state === 'complete' ? 'Done' : l.name; if (s === 'Done') cats.Done = 'done'; lines.push({ code: x.id, title: x.name, status: s, who: x.idMember ? email(who.get(x.idMember)) : undefined, due: day(x.due), parent: c.id }) }
  }
  return table('trello', String(b.name ?? 'Trello'), lines, cats, max)
}
export const isTrello = (b: any) => !!b && Array.isArray(b.cards) && Array.isArray(b.lists)
export function asana(name: string, gid: string, tasks: any[], max: number, email: (u: any) => string | undefined): Pulled {
  const cats: Record<string, Cat> = {}, place = (t: any) => t.memberships?.find((m: any) => m.project?.gid === gid)?.section?.name as string | undefined
  return table('asana', name, tasks.map((t): Line => {
    const sec = place(t), none = !sec || /^(untitled section|\(no section\))$/i.test(sec), s = t.completed ? 'Done' : none ? 'To do' : sec; cats[s] = t.completed || DONE.test(s) ? 'done' : 'todo'
    const more: Record<string, Cell> = {}; for (const f of t.custom_fields ?? []) if (f.name && f.display_value) more[f.name] = f.resource_subtype === 'number' && typeof f.number_value === 'number' ? f.number_value : f.display_value
    return { code: t.gid, title: t.name, about: t.notes, status: s, who: email(t.assignee), start: day(t.start_on), due: day(t.due_on), labels: (t.tags ?? []).map((x: any) => x.name), parent: t.parent?.gid, made: day(t.created_at), done: day(t.completed_at), url: t.permalink_url, more }
  }), cats, max)
}
