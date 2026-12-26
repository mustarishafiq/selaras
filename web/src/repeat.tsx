import { useState, type CSSProperties } from 'react'
import { AlertTriangle, CalendarDays, ClipboardList, Landmark, ListTree, Megaphone, Minus, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2, Wallet } from 'lucide-react'
import { PRIORITIES } from '../../shared/templates.ts'
import { fillTitle, upcoming, type Rule } from '../../shared/repeat.ts'
import { lang, T, TS } from './i18n.ts'
import { act, addDays, DAYS, diff, dow, me, MONTHS, short, useGet } from './lib.ts'
import { ask, DatePick, Menu, SheetFoot } from './controls.tsx'
import { Loom } from './art.tsx'
import { Face, FieldInput, Loading, Problem, Row, Sheet } from './ui.tsx'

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
const Leaf = ({ d, k = 0, yr }: { d: string; k?: number; yr?: boolean }) => <span className="leaf" style={{ animationDelay: `${k * 50}ms` }}><i>{short(d).split(' ')[1]}</i><b>{+d.slice(8)}</b><small>{yr ? d.slice(0, 4) : DAYS[dow(d)].slice(0, 3)}</small></span>
const Seg = ({ label, value, opts, on }: { label: string; value: any; opts: readonly (readonly [any, string])[]; on: (v: any) => void }) => <div className="rp-seg" role="group" aria-label={label}>{opts.map(([k, l]) => <button type="button" key={k} aria-pressed={value === k} onClick={() => on(k)}>{l}</button>)}</div>
const Step = ({ label, value, unit, min, max, on }: { label: string; value: number; unit: string; min: number; max: number; on: (n: number) => void }) => <div className="rp-step" role="group" aria-label={label}><button type="button" aria-label={T('Kurangkan')} disabled={value <= min} onClick={() => on(value - 1)}><Minus size={17} /></button><span aria-live="polite"><b>{value}</b> {lang === 'en' && value === 1 ? unit.replace(/s\b/, '') : unit}</span><button type="button" aria-label={T('Tambah')} disabled={value >= max} onClick={() => on(value + 1)}><Plus size={17} /></button></div>

function RepeatForm({ p, first, id, done, back }: { p: any; first: Form; id?: number; done: () => void; back?: () => void }) {
  const [f, setF] = useState(first), [subs, setSubs] = useState(first.template.subs.map(s => s.title).join('\n')), [busy, setBusy] = useState(false), r = f.rule, t = f.template, u = me()
  const rule = (x: Partial<Form['rule']>) => setF({ ...f, rule: { ...r, ...x } }), tpl = (x: Partial<Form['template']>) => setF({ ...f, template: { ...t, ...x } }), y = addDays(u.today, -1)
  const freq = (x: Rule['freq']) => setF({ ...f, lead: x === 'day' ? f.length - 1 : x === 'week' ? Math.max(2, f.length - 1) : Math.max(3, f.length - 1), rule: { ...r, freq: x, every: 1, shift: x === 'day' ? 'skip' : x === 'week' ? 'none' : 'before' } })
  // Ulangan tahunan ikut bulan tarikh mula.
  const month = (m: number) => { const now = +u.today.slice(5, 7), yr = +u.today.slice(0, 4) + (m < now ? 1 : 0); setF({ ...f, start_date: m === now ? u.today : `${yr}-${String(m).padStart(2, '0')}-01` }) }
  const none = r.freq === 'week' && !r.days.length, full = { ...r, start: f.start_date }, list = none ? [] : upcoming(full, f.item_id && f.start_date > y ? f.start_date : y, cal(), 5, f.until, u.today)
  const who = p.people.filter((x: any) => x.role !== 'viewer'), w = who.find((x: any) => x.id === t.assignee_id), n = subs.split('\n').filter(s => s.trim()).length
  const unit = { day: T('hari'), week: T('minggu'), month: T('bulan'), year: T('tahun') }[r.freq], shows = list[0] && addDays(list[0], -Math.max(f.lead, f.length - 1))
  return <form className="rp" onSubmit={async e => {
    e.preventDefault(); setBusy(true); const old = new Map(t.subs.map(s => [s.title, s.assignee_id]))
    const b = { ...f, lead: Math.max(f.lead, f.length - 1), template: { ...t, subs: subs.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 50).map(s => ({ title: s.slice(0, 300), assignee_id: old.get(s) ?? null })) } }
    if (await act(id ? 'PUT' : 'POST', id ? `/repeats/${id}` : `/projects/${p.id}/repeats`, b, id ? T('Disimpan') : T('Kerja ini akan berulang'))) done(); setBusy(false)
  }}><div className="rp-grid">
    <div className="rp-main"><Row label={T('Tajuk')}><input required maxLength={300} autoFocus={!t.title} value={t.title} onChange={e => tpl({ title: e.target.value })} placeholder={T('Contoh: Closing akaun {bulan}')} /></Row>
      <div className="rp-ins"><span>{T('Tukar sendiri:')}</span>{[['{bulan}', T('Nama bulan')], ['{tahun}', T('Tahun')], ['{tarikh}', T('Tarikh')]].map(([k, l]) => <button type="button" key={k} onClick={() => tpl({ title: `${t.title.trimEnd()} ${k}`.trimStart() })}><Plus size={14} />{l}</button>)}</div>
      <section className="rp-box">
        <Seg label={T('Kekerapan')} value={r.freq} on={freq} opts={[['day', T('Harian')], ['week', T('Mingguan')], ['month', T('Bulanan')], ['year', T('Tahunan')]]} />
        <div className="rp-line"><span>{T('Ulang setiap')}</span><Step label={T('Ulang setiap')} value={r.every} unit={unit} min={1} max={r.freq === 'year' ? 5 : 52} on={every => rule({ every })} /></div>
        {r.freq === 'week' && <div className="rp-days" role="group" aria-label={T('Hari')}>{WEEK.map(d => <button type="button" key={d} aria-pressed={r.days.includes(d)} aria-label={DAYS[d]} onClick={() => rule({ days: r.days.includes(d) ? r.days.filter(x => x !== d) : [...r.days, d] })}>{DAYS[d].slice(0, 3)}</button>)}</div>}
        {r.freq === 'year' && <div className="rp-line"><span>{T('Bulan')}</span><select aria-label={T('Bulan')} value={+f.start_date.slice(5, 7)} onChange={e => month(+e.target.value)}>{MONTHS.map((m, k) => <option key={m} value={k + 1}>{m}</option>)}</select></div>}
        {(r.freq === 'month' || r.freq === 'year') && <><Seg label={T('Pada')} value={r.mode} on={mode => rule({ mode })} opts={[['date', T('Tarikh tetap')], ['weekday', T('Hari tertentu')]]} />
          {r.mode === 'date' ? <div className="rp-dates" role="group" aria-label={T('Tarikh')}>{Array.from({ length: 31 }, (_, k) => <button type="button" key={k} aria-pressed={r.day === k + 1} onClick={() => rule({ day: k + 1 })}>{k + 1}</button>)}<button type="button" className="end" aria-pressed={r.day === 0} onClick={() => rule({ day: 0 })}>{T('Hari terakhir')}</button></div>
            : <><div className="rp-nth" role="group" aria-label={T('Minggu ke')}>{[1, 2, 3, 4, 0].map(k => <button type="button" key={k} aria-pressed={r.nth === k} onClick={() => rule({ nth: k })}>{NTH[k]}</button>)}</div><div className="rp-days" role="group" aria-label={T('Hari')}>{WEEK.map(d => <button type="button" key={d} aria-pressed={r.wday === d} aria-label={DAYS[d]} onClick={() => rule({ wday: d })}>{DAYS[d].slice(0, 3)}</button>)}</div></>}</>}
        <div className="rp-line"><span>{T('Kalau jatuh pada cuti')}</span><select aria-label={T('Kalau jatuh pada cuti')} value={r.shift} onChange={e => rule({ shift: e.target.value as Rule['shift'] })}><option value="none">{T('Kekalkan tarikh')}</option>{r.freq !== 'day' && <><option value="before">{T('Awalkan')}</option><option value="after">{T('Lewatkan')}</option></>}<option value="skip">{T('Langkau')}</option></select></div>
      </section></div>
    <aside className="rp-view" style={{ background: p.color }}><Loom seed={p.key + r.freq} /><h3>{none ? T('Pilih sekurang-kurangnya satu hari') : describe(full)}</h3>
      {!none && (list.length ? <><small>{f.item_id ? T('Lepas kerja ini') : T('Tarikh siap seterusnya')}</small><div className="rp-leaves" key={JSON.stringify([r, f.start_date, f.until])}>{list.map((d, k) => <Leaf key={d + k} d={d} k={k} yr={r.freq === 'year'} />)}</div>
        <div className="rp-card"><b>{fillTitle(t.title, list[0], lang) || T('Tajuk')}</b><p><CalendarDays size={15} />{short(list[0])}{n > 0 && <><ListTree size={15} />{n}</>}<Face name={w?.name} id={w?.id} size={24} /></p></div><small>{shows! <= u.today ? T('Muncul di papan hari ini') : T('Muncul di papan pada {0}', short(shows!))}</small></> : <small>{T('Tiada tarikh akan datang')}</small>)}</aside>
    <div className="rp-main two-up"><Row label={T('Penerima tugas')}><select value={t.assignee_id ?? ''} onChange={e => tpl({ assignee_id: +e.target.value || null })}><option value="">{T('Belum ditugaskan')}</option>{who.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Row>
      <div className="row"><span>{T('Muncul di papan')}</span><Step label={T('Muncul di papan')} value={f.lead} unit={T('hari awal')} min={0} max={90} on={lead => setF({ ...f, lead })} /></div>
      <Row label={T('Subtask, satu setiap baris')}><textarea rows={3} value={subs} onChange={e => setSubs(e.target.value)} /></Row>
      {p.fields.filter((x: any) => x.required || t.vals[x.id] !== undefined).map((x: any) => <div className="row" key={x.id}><span>{x.name}{x.required && ' *'}</span><FieldInput f={x} value={t.vals[x.id]} onChange={v => setF((s: Form) => ({ ...s, template: { ...s.template, vals: { ...s.template.vals, [x.id]: v } } }))} /></div>)}
      <details className="rp-more"><summary>{T('Pilihan lain')}</summary><div className="two-up">
        <Row label={T('Mula dari')}><DatePick must label={T('Mula dari')} value={f.start_date} onChange={d => d && setF({ ...f, start_date: d })} /></Row><Row label={T('Tamat pada')}><DatePick label={T('Tamat pada')} value={f.until} onChange={d => setF({ ...f, until: d })} /></Row>
        <div className="row"><span>{T('Tempoh kerja')}</span><Step label={T('Tempoh kerja')} value={f.length} unit={T('hari')} min={1} max={90} on={length => setF({ ...f, length })} /></div><Row label={T('Keutamaan')}><select value={t.priority} onChange={e => tpl({ priority: +e.target.value })}>{PRIORITIES.map((x, k) => <option key={x} value={k}>{T(x)}</option>)}</select></Row>
        {p.types.length > 1 && <Row label={T('Jenis')}><select value={t.type} onChange={e => tpl({ type: e.target.value })}>{p.types.map((x: string) => <option key={x}>{x}</option>)}</select></Row>}
        <Row label={T('Penerangan')}><textarea rows={3} value={t.description} onChange={e => tpl({ description: e.target.value })} /></Row>
        <label className="check"><input type="checkbox" checked={f.wait} onChange={e => setF({ ...f, wait: e.target.checked })} /><span>{T('Jangan cipta yang baru selagi yang lama belum siap')}</span></label></div></details></div></div>
    <SheetFoot back={back && <button type="button" className="btn ghost back" onClick={back}>{T('Kembali')}</button>}><button className="btn" disabled={busy || !list.length}>{id ? T('Simpan') : T('Mula ulang')}</button></SheetFoot></form>
}
// Contoh sedia guna untuk project yang belum ada ulangan.
const READY: [any, string, string, Partial<Form['rule']>][] = [
  [Landmark, T('Closing bulanan'), T('Closing akaun {bulan}'), { freq: 'month', day: 0 }], [Wallet, T('Gaji'), T('Proses gaji {bulan}'), { freq: 'month', day: 25 }],
  [ClipboardList, T('Laporan mingguan'), T('Laporan mingguan {tarikh}'), { freq: 'week', days: [5] }], [Megaphone, T('Posting media sosial'), T('Posting media sosial {tarikh}'), { freq: 'week', days: [1, 3, 5], shift: 'none' }],
]
const may = (p: any, r: any) => p.can_write && (p.can_manage || r.created_by === me().id)
const actions = (r: any, edit: () => void) => [{ label: T('Ubah'), icon: <Pencil />, on: edit }, r.enabled ? { label: T('Jeda'), icon: <Pause />, on: () => { act('PATCH', `/repeats/${r.id}`, { enabled: false }, T('Kerja berulang dijeda')) } } : { label: T('Sambung semula'), icon: <Play />, on: () => { act('PATCH', `/repeats/${r.id}`, { enabled: true }, T('Kerja berulang disambung')) } },
  { label: T('Henti ulang'), icon: <Trash2 />, red: true, on: async () => { if (await ask(T('Henti ulang?'), T('Henti ulang'), T('Kerja yang sudah dicipta tidak dipadam.'))) act('DELETE', `/repeats/${r.id}`, undefined, T('Ulangan dihentikan')) } }]

export function Repeats({ p, onClose }: { p: any; onClose: () => void }) {
  const { data, error } = useGet(`/projects/${p.id}/repeats`), [form, setForm] = useState<{ f: Form; id?: number } | null>(null), can = p.can_write && !p.archived
  if (form) return <Sheet wide title={form.id ? T('Ubah kerja berulang') : T('Kerja berulang baru')} onClose={onClose}><RepeatForm p={p} first={form.f} id={form.id} done={() => setForm(null)} back={() => setForm(null)} /></Sheet>
  const add = can && <button className="btn" onClick={() => setForm({ f: blank(p) })}><Plus size={18} />{T('Kerja berulang baru')}</button>
  return <Sheet title={T('Kerja berulang')} onClose={onClose} foot={data?.length > 0 && add}>{error ? <Problem e={error} /> : !data ? <Loading /> : !data.length ? <div className="rp-none"><h3>{T('Belum ada kerja berulang')}</h3><p>{T('Kerja yang sama setiap minggu atau bulan akan muncul sendiri bila sampai masa.')}</p>{can && <><ul>{READY.map(([I, name, title, rule]) => { const b = blank(p), x = { ...b, rule: { ...b.rule, ...rule }, template: { ...b.template, title } }; return <li key={name}><button type="button" onClick={() => setForm({ f: x })}><span><I size={20} /></span><b>{name}</b><small>{describe({ ...x.rule, start: x.start_date })}</small></button></li> })}</ul><button className="btn ghost" onClick={() => setForm({ f: blank(p) })}><Plus size={18} />{T('Buat sendiri')}</button></>}</div>
    : <ul className="rp-list" style={{ '--c': p.color } as CSSProperties}>{data.map((r: any) => { const [next, ...more] = r.enabled && r.next_date ? upcoming(ruleOf(r), addDays(r.next_date, -1), cal(), 3, r.until) : [], w = p.people.find((x: any) => x.id === r.template.assignee_id)
      return <li key={r.id} className={next ? '' : 'off'}>{next ? <Leaf d={next} yr={r.rule.freq === 'year'} /> : <span className="leaf none"><Pause size={20} /></span>}<div><b>{next ? fillTitle(r.template.title, next, lang) : r.template.title}</b><small>{describe(ruleOf(r))}</small>{r.error ? <small className="err"><AlertTriangle size={14} />{T('Terhenti: {0}', TS(r.error))}</small> : <p>{w && <><Face name={w.name} id={w.id} size={22} /><em>{w.name.split(' ')[0]}</em></>}{more.length > 0 ? <span>{T('Lepas itu {0}', more.map(d => short(d) + (r.rule.freq === 'year' ? ' ' + d.slice(0, 4) : '')).join(', '))}</span> : !next && <span>{r.enabled ? T('Sudah tamat') : T('Dijeda')}</span>}</p>}</div>{may(p, r) && <Menu className="icon" label={T('Pilihan untuk {0}', r.template.title)} trigger={<MoreHorizontal />} items={actions(r, () => setForm({ f: load(r), id: r.id }))} />}</li> })}</ul>}</Sheet>
}
export function RepeatRow({ i, p }: { i: any; p: any }) {
  const { data } = useGet(i.repeat_id ? `/projects/${p.id}/repeats` : null), r = data?.find((x: any) => x.id === i.repeat_id), [form, setForm] = useState<{ f: Form; id?: number } | null>(null)
  if (!r && (i.repeat_id || !p.can_write || p.archived)) return null
  return <div className="row"><span>{T('Ulang')}</span>{!r ? <button type="button" className="rp-btn blank" onClick={() => setForm({ f: blank(p, i) })}><span>{T('Tidak berulang')}</span></button> : may(p, r) ? <Menu className="rp-btn" label={T('Ulang')} trigger={<span>{describe(ruleOf(r))}{!r.enabled && `, ${T('Dijeda').toLowerCase()}`}</span>} items={actions(r, () => setForm({ f: load(r), id: r.id }))} /> : <span className="rp-btn"><span>{describe(ruleOf(r))}</span></span>}
    {form && <Sheet wide title={form.id ? T('Ubah kerja berulang') : T('Ulang kerja ini')} onClose={() => setForm(null)}><RepeatForm p={p} first={form.f} id={form.id} done={() => setForm(null)} /></Sheet>}</div>
}
