import { useState } from 'react'
import { AlertTriangle, MoreHorizontal, Pause, Pencil, Play, Plus, Repeat, Trash2 } from 'lucide-react'
import { PRIORITIES } from '../../shared/templates.ts'
import { fillTitle, upcoming, type Rule } from '../../shared/repeat.ts'
import { lang, T, TS } from './i18n.ts'
import { act, addDays, DAYS, diff, dow, me, MONTHS, short, useGet } from './lib.ts'
import { ask, DatePick, Menu, SheetFoot } from './controls.tsx'
import { Empty, Face, FieldInput, Loading, Problem, Row, Sheet } from './ui.tsx'

const NTH = [T('terakhir'), T('pertama'), T('kedua'), T('ketiga'), T('keempat')], WEEK = [1, 2, 3, 4, 5, 6, 0]
const cal = () => ({ weekend: me().weekend, holidays: me().holidays })
export function describe(r: Rule) {
  const n = r.every, on = r.mode === 'weekday' ? (lang === 'en' ? `${NTH[r.nth]} ${DAYS[r.wday]}` : `${DAYS[r.wday]} ${NTH[r.nth]}`) : r.day ? T('{0} hari bulan', r.day) : T('hari terakhir')
  if (r.freq === 'day') return n === 1 ? T('Setiap hari') : T('Setiap {0} hari', n)
  if (r.freq === 'week') return `${n === 1 ? T('Setiap minggu') : T('Setiap {0} minggu', n)}: ${r.days.length === 7 ? T('semua hari') : WEEK.filter(d => r.days.includes(d)).map(d => DAYS[d]).join(', ')}`
  if (r.freq === 'month') return `${n === 1 ? T('Setiap bulan') : T('Setiap {0} bulan', n)}: ${on}`
  return `${n === 1 ? T('Setiap tahun') : T('Setiap {0} tahun', n)}: ${on}, ${MONTHS[+r.start.slice(5, 7) - 1]}`
}
const ruleOf = (r: any): Rule => ({ ...r.rule, start: r.start_date })
const blank = (p: any, i?: any) => {
  const d = i?.due_date ?? me().today, len = i?.start_date && i?.due_date ? diff(i.due_date, i.start_date) + 1 : 1
  return { item_id: i?.id as number | undefined, start_date: d as string, until: null as string | null, lead: Math.max(3, len - 1), length: len, wait: false, rule: { freq: 'month' as Rule['freq'], every: 1, days: [dow(d)], mode: 'date' as Rule['mode'], day: +d.slice(8), nth: Math.min(4, Math.ceil(+d.slice(8) / 7)), wday: dow(d), shift: 'before' as Rule['shift'] },
    template: { title: i?.title ?? '', description: i?.description ?? '', type: i?.type ?? p.types[0], priority: i?.priority ?? 1, assignee_id: (i?.assignee_id ?? null) as number | null, labels: i?.labels ?? [], vals: { ...i?.vals }, subs: (i?.children ?? []).map((k: any) => ({ title: k.title, assignee_id: k.assignee_id })) as { title: string; assignee_id: number | null }[] } }
}
type Form = ReturnType<typeof blank>
const load = (r: any): Form => ({ item_id: undefined, start_date: r.start_date, until: r.until, lead: r.lead, length: r.length, wait: r.wait, rule: r.rule, template: r.template })

// Helaian kalendar kecil bagi giliran akan datang.
const Leaf = ({ d, k = 0 }: { d: string; k?: number }) => <span className="leaf" style={{ animationDelay: `${k * 50}ms` }}><i>{short(d).split(' ')[1]}</i><b>{+d.slice(8)}</b><small>{DAYS[dow(d)].slice(0, 3)}</small></span>

function RepeatForm({ p, first, id, done, back }: { p: any; first: Form; id?: number; done: () => void; back?: () => void }) {
  const [f, setF] = useState(first), [subs, setSubs] = useState(first.template.subs.map(s => s.title).join('\n')), [busy, setBusy] = useState(false), r = f.rule, t = f.template, u = me()
  const rule = (x: Partial<Form['rule']>) => setF({ ...f, rule: { ...r, ...x } }), tpl = (x: Partial<Form['template']>) => setF({ ...f, template: { ...t, ...x } }), y = addDays(u.today, -1)
  const freq = (x: Rule['freq']) => setF({ ...f, lead: x === 'day' ? f.length - 1 : x === 'week' ? Math.max(2, f.length - 1) : Math.max(3, f.length - 1), rule: { ...r, freq: x, every: 1, shift: x === 'day' ? 'skip' : x === 'week' ? 'none' : 'before' } })
  const list = r.freq === 'week' && !r.days.length ? [] : upcoming({ ...r, every: r.every || 1, start: f.start_date }, f.item_id && f.start_date > y ? f.start_date : y, cal(), 5, f.until, u.today), who = p.people.filter((x: any) => x.role !== 'viewer')
  const unit = { day: T('hari'), week: T('minggu'), month: T('bulan'), year: T('tahun') }[r.freq], num = (v: string, max: number, min = 0) => Math.max(min, Math.min(max, Math.floor(+v) || 0))
  return <form className="stack rp" onSubmit={async e => {
    e.preventDefault(); setBusy(true); const old = new Map(t.subs.map(s => [s.title, s.assignee_id]))
    const b = { ...f, lead: Math.max(f.lead, f.length - 1), template: { ...t, subs: subs.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 50).map(s => ({ title: s.slice(0, 300), assignee_id: old.get(s) ?? null })) } }
    if (await act(id ? 'PUT' : 'POST', id ? `/repeats/${id}` : `/projects/${p.id}/repeats`, b, id ? T('Disimpan') : T('Kerja ini akan berulang'))) done(); setBusy(false)
  }}>
    <Row label={T('Tajuk')}><input required maxLength={300} autoFocus={!t.title} value={t.title} onChange={e => tpl({ title: e.target.value })} placeholder={T('Contoh: Closing akaun {bulan}')} /></Row>
    <div className="rp-ins">{[['{bulan}', T('Nama bulan')], ['{tahun}', T('Tahun')], ['{tarikh}', T('Tarikh')]].map(([k, l]) => <button type="button" key={k} onClick={() => tpl({ title: `${t.title.trimEnd()} ${k}`.trimStart() })}><Plus size={14} />{l}</button>)}{/\{\w+\}/.test(t.title) && list[0] && <small>{T('Jadi: {0}', fillTitle(t.title, list[0], lang))}</small>}</div>
    <div className="row"><span>{T('Ulang setiap')}</span><div className="seg-btn rp-freq" role="group" aria-label={T('Ulang setiap')}>{([['day', T('Hari')], ['week', T('Minggu')], ['month', T('Bulan')], ['year', T('Tahun')]] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={r.freq === k} onClick={() => freq(k)}>{l}</button>)}</div></div>
    <section className="rp-box">
      {r.freq === 'week' && <div className="rp-days" role="group" aria-label={T('Hari')}>{WEEK.map(d => <button type="button" key={d} aria-pressed={r.days.includes(d)} aria-label={DAYS[d]} onClick={() => rule({ days: r.days.includes(d) ? r.days.filter(x => x !== d) : [...r.days, d] })}>{DAYS[d].slice(0, 3)}</button>)}</div>}
      {(r.freq === 'month' || r.freq === 'year') && <div className="two"><Row label={T('Pada')}><select value={r.mode} onChange={e => rule({ mode: e.target.value as Rule['mode'] })}><option value="date">{T('Tarikh tetap')}</option><option value="weekday">{T('Hari tertentu')}</option></select></Row>
        {r.mode === 'date' ? <Row label={T('Tarikh')}><select value={r.day} onChange={e => rule({ day: +e.target.value })}>{Array.from({ length: 31 }, (_, n) => <option key={n} value={n + 1}>{n + 1}</option>)}<option value={0}>{T('Hari terakhir')}</option></select></Row>
          : <div className="row"><span>{T('Hari')}</span><div className="rp-nth"><select aria-label={T('Minggu ke')} value={r.nth} onChange={e => rule({ nth: +e.target.value })}>{[1, 2, 3, 4, 0].map(n => <option key={n} value={n}>{NTH[n]}</option>)}</select><select aria-label={T('Hari')} value={r.wday} onChange={e => rule({ wday: +e.target.value })}>{WEEK.map(d => <option key={d} value={d}>{DAYS[d]}</option>)}</select></div></div>}</div>}
      <div className="two"><Row label={T('Selang')}><span className="rp-n"><input type="number" required min={1} max={r.freq === 'year' ? 5 : 52} value={r.every || ''} onChange={e => rule({ every: num(e.target.value, 52) })} />{unit}</span></Row>
        <Row label={T('Kalau jatuh pada cuti')}><select value={r.shift} onChange={e => rule({ shift: e.target.value as Rule['shift'] })}><option value="none">{T('Kekalkan tarikh')}</option>{r.freq !== 'day' && <><option value="before">{T('Awalkan')}</option><option value="after">{T('Lewatkan')}</option></>}<option value="skip">{T('Langkau')}</option></select></Row></div>
      <div className="rp-next"><b>{f.item_id ? T('Lepas kerja ini') : T('Tarikh siap seterusnya')}</b><div key={JSON.stringify([r, f.start_date, f.until])}>{list.map((d, k) => <Leaf key={d + k} d={d} k={k} />)}{!list.length && <span className="err">{r.freq === 'week' && !r.days.length ? T('Pilih sekurang-kurangnya satu hari') : T('Tiada tarikh akan datang')}</span>}</div></div>
    </section>
    <div className="two"><Row label={T('Penerima tugas')}><select value={t.assignee_id ?? ''} onChange={e => tpl({ assignee_id: +e.target.value || null })}><option value="">{T('Belum ditugaskan')}</option>{who.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Row>
      <Row label={T('Muncul di papan')}><span className="rp-n"><input type="number" required min={0} max={90} value={f.lead} onChange={e => setF({ ...f, lead: num(e.target.value, 90) })} />{T('hari sebelum')}</span></Row></div>
    <Row label={T('Subtask, satu setiap baris')}><textarea rows={3} value={subs} onChange={e => setSubs(e.target.value)} /></Row>
    {p.fields.filter((x: any) => x.required || t.vals[x.id] !== undefined).map((x: any) => <div className="row" key={x.id}><span>{x.name}{x.required && ' *'}</span><FieldInput f={x} value={t.vals[x.id]} onChange={v => setF((s: Form) => ({ ...s, template: { ...s.template, vals: { ...s.template.vals, [x.id]: v } } }))} /></div>)}
    <details className="rp-more"><summary>{T('Pilihan lain')}</summary><div className="stack">
      <div className="two"><Row label={T('Mula dari')}><DatePick must label={T('Mula dari')} value={f.start_date} onChange={d => d && setF({ ...f, start_date: d })} /></Row><Row label={T('Tamat pada')}><DatePick label={T('Tamat pada')} value={f.until} onChange={d => setF({ ...f, until: d })} /></Row></div>
      <div className="two"><Row label={T('Tempoh kerja')}><span className="rp-n"><input type="number" required min={1} max={90} value={f.length || ''} onChange={e => setF({ ...f, length: num(e.target.value, 90) })} />{T('hari')}</span></Row><Row label={T('Keutamaan')}><select value={t.priority} onChange={e => tpl({ priority: +e.target.value })}>{PRIORITIES.map((x, n) => <option key={x} value={n}>{T(x)}</option>)}</select></Row></div>
      {p.types.length > 1 && <Row label={T('Jenis')}><select value={t.type} onChange={e => tpl({ type: e.target.value })}>{p.types.map((x: string) => <option key={x}>{x}</option>)}</select></Row>}
      <Row label={T('Penerangan')}><textarea rows={3} value={t.description} onChange={e => tpl({ description: e.target.value })} /></Row>
      <label className="check"><input type="checkbox" checked={f.wait} onChange={e => setF({ ...f, wait: e.target.checked })} /><span>{T('Jangan cipta yang baru selagi yang lama belum siap')}</span></label></div></details>
    <SheetFoot back={back && <button type="button" className="btn ghost back" onClick={back}>{T('Kembali')}</button>}><button className="btn" disabled={busy || !list.length}>{id ? T('Simpan') : T('Mula ulang')}</button></SheetFoot></form>
}
const may = (p: any, r: any) => p.can_write && (p.can_manage || r.created_by === me().id)
const actions = (r: any, edit: () => void) => [{ label: T('Ubah'), icon: <Pencil />, on: edit }, r.enabled ? { label: T('Jeda'), icon: <Pause />, on: () => { act('PATCH', `/repeats/${r.id}`, { enabled: false }, T('Kerja berulang dijeda')) } } : { label: T('Sambung semula'), icon: <Play />, on: () => { act('PATCH', `/repeats/${r.id}`, { enabled: true }, T('Kerja berulang disambung')) } },
  { label: T('Henti ulang'), icon: <Trash2 />, red: true, on: async () => { if (await ask(T('Henti ulang?'), T('Henti ulang'), T('Kerja yang sudah dicipta tidak dipadam.'))) act('DELETE', `/repeats/${r.id}`, undefined, T('Ulangan dihentikan')) } }]

export function Repeats({ p, onClose }: { p: any; onClose: () => void }) {
  const { data, error } = useGet(`/projects/${p.id}/repeats`), [form, setForm] = useState<{ f: Form; id?: number } | null>(null), can = p.can_write && !p.archived
  if (form) return <Sheet title={form.id ? T('Ubah kerja berulang') : T('Kerja berulang baru')} onClose={onClose}><RepeatForm p={p} first={form.f} id={form.id} done={() => setForm(null)} back={() => setForm(null)} /></Sheet>
  const add = can && <button className="btn" onClick={() => setForm({ f: blank(p) })}><Plus size={18} />{T('Kerja berulang baru')}</button>
  return <Sheet title={T('Kerja berulang')} onClose={onClose} foot={data?.length > 0 && add}>{error ? <Problem e={error} /> : !data ? <Loading /> : !data.length ? <Empty title={T('Belum ada kerja berulang')}><p>{T('Sesuai untuk closing bulanan, gaji, laporan mingguan atau posting media sosial. Kerja muncul sendiri bila sampai masa.')}</p>{add}</Empty>
    : <ul className="rp-list">{data.map((r: any) => { const next = r.enabled && r.next_date ? upcoming(ruleOf(r), addDays(r.next_date, -1), cal(), 1)[0] : null, w = p.people.find((x: any) => x.id === r.template.assignee_id)
      return <li key={r.id} className={next ? '' : 'off'}>{next ? <Leaf d={next} /> : <span className="leaf none"><Pause size={20} /></span>}<div><b>{next ? fillTitle(r.template.title, next, lang) : r.template.title}</b><small>{describe(ruleOf(r))}</small>{r.error ? <small className="err"><AlertTriangle size={14} />{T('Terhenti: {0}', TS(r.error))}</small> : !r.enabled ? <small>{T('Dijeda')}</small> : !r.next_date && <small>{T('Sudah tamat')}</small>}</div><Face name={w?.name} id={w?.id} />{may(p, r) && <Menu className="icon" label={T('Pilihan untuk {0}', r.template.title)} trigger={<MoreHorizontal />} items={actions(r, () => setForm({ f: load(r), id: r.id }))} />}</li> })}</ul>}</Sheet>
}
export function RepeatRow({ i, p }: { i: any; p: any }) {
  const { data } = useGet(i.repeat_id ? `/projects/${p.id}/repeats` : null), r = data?.find((x: any) => x.id === i.repeat_id), [form, setForm] = useState<{ f: Form; id?: number } | null>(null)
  if (!r && (i.repeat_id || !p.can_write || p.archived)) return null
  return <div className="row"><span>{T('Ulang')}</span>{!r ? <button type="button" className="rp-btn blank" onClick={() => setForm({ f: blank(p, i) })}><Repeat size={16} /><span>{T('Tidak berulang')}</span></button> : may(p, r) ? <Menu className="rp-btn" label={T('Ulang')} trigger={<><Repeat size={16} /><span>{describe(ruleOf(r))}{!r.enabled && `, ${T('Dijeda').toLowerCase()}`}</span></>} items={actions(r, () => setForm({ f: load(r), id: r.id }))} /> : <span className="rp-btn"><Repeat size={16} /><span>{describe(ruleOf(r))}</span></span>}
    {form && <Sheet title={form.id ? T('Ubah kerja berulang') : T('Ulang kerja ini')} onClose={() => setForm(null)}><RepeatForm p={p} first={form.f} id={form.id} done={() => setForm(null)} /></Sheet>}</div>
}
