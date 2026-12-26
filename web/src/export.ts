import { T } from './i18n.ts'
import { toast } from './lib.ts'
import { PRIORITIES } from '../../shared/templates.ts'
import { writeCsv, writeXlsx, type Out } from '../../shared/sheet.ts'
import { me } from './lib.ts'
import { hours } from '../../shared/time.ts'

const save = (name: string, data: BlobPart, type: string) => { const a = document.createElement('a'), url = URL.createObjectURL(new Blob([data], { type })); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000) }
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const day = (s: string | null): Out => s ? { date: new Date(s).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }) } : null, d = (s: string | null): Out => s ? { date: s } : null
const file = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 80) || 'Selaras'
export const saveXlsx = (name: string, data: BlobPart) => save(`${file(name)}.xlsx`, data, XLSX)
// p = null untuk hasil carian merentas project.
export function exportItems(items: any[], p: any | null, name: string, kind: 'xlsx' | 'csv', cut = false) {
  const code = new Map(items.map(i => [i.id, i.code])), spr = new Map<number, string>(p?.sprints.map((s: any) => [s.id, s.name])), f = p?.fields ?? [], ver = items.some(i => i.release_name)
  const head: Out[] = [T('Kod'), T('Tajuk'), ...(p ? [] : [T('Project')]), T('Jenis'), T('Status'), T('Keutamaan'), T('Penerima tugas'), T('Pemohon'), T('Tarikh mula'), T('Tarikh siap'), T('Point'), T('Anggaran (jam)'), T('Masa direkod (jam)'), T('Label'), ...(spr.size ? ['Sprint'] : []), ...(ver ? [T('Versi')] : []), T('Induk'), T('Tersekat'), ...f.map((x: any) => x.name), T('Penerangan'), T('Dibuat'), T('Disiapkan')]
  const rows: Out[][] = items.map(i => [i.code, i.title, ...(p ? [] : [i.project_name]), i.type, i.status_name, T(PRIORITIES[i.priority]), i.assignee_name, i.reporter_name, d(i.start_date), d(i.due_date), i.points, i.estimate ? hours(i.estimate) : null, i.spent ? hours(i.spent) : null, i.labels.join(', '), ...(spr.size ? [spr.get(i.sprint_id) ?? null] : []), ...(ver ? [i.release_name] : []), code.get(i.parent_id) ?? null, i.blocked, ...f.map((x: any): Out => { const v = i.vals[x.id] ?? null; return v === null ? null : x.kind === 'date' ? { date: v } : x.kind === 'money' ? { money: v } : x.kind === 'checkbox' ? v ? T('Ya') : T('Tidak') : v }), i.description, day(i.created_at), day(i.done_at)])
  const fn = `${file(name)} ${me().today}.${kind}`
  if (kind === 'csv') save(fn, writeCsv([head, ...rows]), 'text/csv;charset=utf-8'); else save(fn, writeXlsx([{ name, rows: [head, ...rows] }]) as BlobPart, XLSX)
  toast(cut ? T('{0} kerja dimuat turun, ikut tapisan', rows.length) : T('{0} kerja dimuat turun', rows.length))
}
export function template(p: any) {
  const who = p.people.filter((x: any) => x.role !== 'viewer'), f = p.fields, t = me().today, eg = (x: any): Out => x.kind === 'select' ? x.options[0] : x.kind === 'date' ? { date: t } : x.kind === 'money' ? { money: 100 } : x.kind === 'number' ? 1 : x.kind === 'checkbox' ? T('Ya') : T('Contoh')
  const list = [[T('Status'), ...p.statuses.map((s: any) => s.name)], [T('Penerima tugas'), ...who.map((x: any) => x.name)], [T('Keutamaan'), ...PRIORITIES.map(x => T(x))], [T('Jenis'), ...p.types], ...f.filter((x: any) => x.kind === 'select').map((x: any) => [x.name, ...x.options])], h = Math.max(...list.map(l => l.length))
  save(`${file(T('Contoh import {0}', p.name))}.xlsx`, writeXlsx([
    { name: T('Kerja'), rows: [[T('Tajuk'), T('Status'), T('Penerima tugas'), T('Keutamaan'), T('Tarikh mula'), T('Tarikh siap'), T('Label'), ...f.map((x: any) => x.name), T('Penerangan')], [T('Contoh: tempah dewan'), p.statuses[0].name, who[0]?.name ?? null, T(PRIORITIES[1]), { date: t }, { date: t }, T('Contoh'), ...f.map(eg), T('Padam baris contoh ini sebelum import')]] },
    { name: T('Pilihan yang sah'), rows: Array.from({ length: h }, (_, y) => list.map(l => l[y] ?? null)) },
  ]) as BlobPart, XLSX)
}
