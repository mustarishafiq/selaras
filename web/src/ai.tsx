// Pembantu AI: tulis rancangan atau tampal minit mesyuarat, semak draf kerja, kemudian tambah. Juga halaman tetapannya.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, CalendarRange, Check, CircleHelp, Gavel, KeyRound, MoreHorizontal, NotebookPen, Pencil, Power, RotateCcw, Sparkles, Unplug } from 'lucide-react'
import { Link } from 'wouter'
import { MAX_TEXT, MODEL_KEYS, MODELS, usd, type AiDraft, type AiTask, type Model } from '../../shared/ai.ts'
import { T, TS } from './i18n.ts'
import { act, addDays, api, DAYS, diff, dow, me, qc, short, toast, useGet } from './lib.ts'
import { ask, DatePick, Menu, SheetFoot } from './controls.tsx'
import { can, Locked } from './lock.tsx'
import { Empty, Face, Loading, Problem, Row, Sheet } from './ui.tsx'
import { seen, State } from './channels.tsx'

export const AiIcon = ({ size = 24 }: { size?: number }) => <Sparkles size={size} className="ch-mail" aria-hidden />
// Butang dipaparkan kepada orang yang boleh menggunakannya, dan kepada admin yang boleh menghidupkannya.
export const aiSeen = () => { const u = me(); return !u.guest && u.role !== 'viewer' && (!can('ai') || u.ai || u.role === 'admin') }

type Edit = AiTask & { on: boolean; k: number }
type Doc = { id: number; title: string }
export function AiSheet({ p, doc, onClose }: { p: any; doc?: Doc; onClose: () => void }) {
  const { data: old, isFetching } = useGet(can('ai') && me().ai ? `/projects/${p.id}/ai` : null), [run, setRun] = useState<number | null>(null), [fresh, setFresh] = useState(!!doc), [mode, setMode] = useState<'plan' | 'notes'>(doc ? 'notes' : 'plan'), [text, setText] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const id = run ?? (fresh ? null : old?.run ?? null), title = T('Pembantu AI')
  if (!can('ai')) return <Sheet title={T('Modul berkunci')} onClose={onClose}><Locked m="ai" /></Sheet>
  if (!me().ai) return <Sheet title={title} onClose={onClose}><div className="ai-off"><Sample /><h3>{T('Tulis rancangan, dapat senarai kerja')}</h3><p className="muted">{T('Pembantu AI belum dihidupkan. Sambung kunci AI syarikat di Tetapan, kemudian semua orang boleh menggunakannya.')}</p></div><SheetFoot><Link className="btn" href="/syarikat/ai" onClick={onClose}>{T('Hidupkan')}</Link></SheetFoot></Sheet>
  const go = async (body: object) => { setBusy(true); setErr(''); try { const r = await api('POST', `/projects/${p.id}/ai`, body); setRun(r.id); qc.setQueryData([`/projects/${p.id}/ai`], { run: r.id }) } catch (e: any) { setErr(TS(e.message)) } setBusy(false) }
  const again = (t?: string, m?: 'plan' | 'notes') => { setRun(null); setFresh(true); if (t !== undefined) setText(t); if (m) setMode(m) }
  if (id) return <Draft key={id} id={id} p={p} onClose={onClose} again={again} redo={(m, t) => go({ mode: m, text: t })} err={err} busy={busy} />
  if (!old && isFetching) return <Sheet title={title} onClose={onClose}><Loading /></Sheet>
  const ideas = [T('Sediakan majlis makan malam syarikat bulan depan untuk 80 orang'), T('Ambil dua staff baru sebelum hujung bulan depan'), T('Lancarkan kempen media sosial selama dua minggu')], from = doc && !text
  return <Sheet title={title} onClose={onClose}><form className="stack ai-ask" onSubmit={e => { e.preventDefault(); go(from ? { mode, doc_id: doc.id } : { mode, text }) }}>
    {!from && <div className="seg-btn ch-seg"><button type="button" aria-pressed={mode === 'plan'} onClick={() => setMode('plan')}><CalendarRange size={17} />{T('Rancang kerja')}</button><button type="button" aria-pressed={mode === 'notes'} onClick={() => setMode('notes')}><NotebookPen size={17} />{T('Minit mesyuarat')}</button></div>}
    {from ? <div className="ai-doc"><NotebookPen /><span><b>{doc.title}</b><small>{T('Kerja yang dipersetujui dalam dokumen ini akan disenaraikan untuk anda semak.')}</small></span></div>
      : <Row label={mode === 'plan' ? T('Apa yang perlu disiapkan?') : T('Tampal minit atau nota')} hint={text.length > MAX_TEXT ? T('Teks terlalu panjang. Hadnya 30,000 aksara.') : mode === 'plan' ? T('Tarikh, bilangan orang dan siapa buat apa membantu draf jadi tepat.') : T('Tulis cara biasa. Siapa buat apa dan bila akan dicari sendiri.')}><textarea autoFocus rows={mode === 'plan' ? 4 : 9} value={text} onChange={e => setText(e.target.value)} /></Row>}
    {mode === 'plan' && !from && !text && <ul className="ai-ideas" aria-label={T('Contoh')}>{ideas.map(t => <li key={t}><button type="button" onClick={() => setText(t)}>{t}</button></li>)}</ul>}
    <p className="muted ai-to">{T('Teks ini, nama ahli dan tajuk kerja project dihantar kepada Claude untuk membuat draf. Tiada apa ditambah sebelum anda semak.')}</p>
    {err && <p className="err" role="alert" ref={seen}>{err}</p>}
    <SheetFoot><button className="btn" disabled={busy || !from && (text.trim().length < 8 || text.length > MAX_TEXT)}><Sparkles size={17} />{T('Buat draf')}</button></SheetFoot></form></Sheet>
}

function Draft({ id, p, onClose, again, redo, err, busy }: { id: number; p: any; onClose: () => void; again: (t?: string, m?: any) => void; redo: (m: string, t: string) => void; err: string; busy: boolean }) {
  const [on, setOn] = useState(true), { data: r, error } = useGet(`/ai/runs/${id}`, on ? 900 : undefined), d: (AiDraft & { text: string }) | null = r?.result ?? null
  const [l, setL] = useState<Edit[] | null>(null), [tie, setTie] = useState(true), [more, setMore] = useState(''), [saving, setSaving] = useState(false)
  useEffect(() => { if (r && r.state !== 'run') setOn(false); if (d && !l) setL(d.tasks.map((t, k) => ({ ...t, on: true, k }))) }, [r])
  const title = T('Pembantu AI')
  if (error) return <Sheet title={title} onClose={onClose}><Problem e={error} /></Sheet>
  if (!r || r.state === 'run' || busy) return <Sheet title={title} onClose={onClose}><Writing l={r?.so_far ?? []} mode={r?.mode} /></Sheet>
  if (r.state === 'failed' || !d) return <Sheet title={title} onClose={onClose}><Empty title={r.state === 'failed' ? T('Draf tidak siap') : T('Draf ini sudah ditambah')}>{r.error && <p>{TS(r.error)}</p>}<button className="btn" onClick={() => again()}><RotateCcw size={17} />{T('Mula semula')}</button></Empty></Sheet>
  if (!l) return null
  const set = (k: number, x: Partial<Edit>) => setL(l.map(t => t.k === k ? { ...t, ...x } : t)), pick = l.filter(t => t.on), ends = pick.flatMap(t => [t.start, t.due]).filter(Boolean).sort() as string[], lo = ends[0], span = lo ? diff(ends.at(-1)!, lo) + 1 : 0, ties = pick.some(t => t.after.some(a => l[a].on)), staff = p.people.filter((x: any) => x.role !== 'viewer')
  const add = async () => { setSaving(true); const pos = new Map(pick.map((t, n) => [t.k, n])), n = pick.length
    const ok = await act('POST', `/projects/${p.id}/items/bulk`, { run: id, items: pick.map(t => ({ title: t.title.trim(), description: t.description, priority: t.priority, assignee_id: t.who, start_date: t.start, due_date: t.due, after: tie ? t.after.filter(a => pos.has(a)).map(a => pos.get(a)) : [] })) }, T('{0} kerja ditambah', n)); setSaving(false); if (ok) onClose() }
  const drop = async () => { await act('DELETE', `/ai/runs/${id}`); again(d.text, r.mode) }
  return <Sheet title={title} onClose={onClose} wide foot={<><button type="button" className="btn ghost" onClick={drop}>{T('Mula semula')}</button><button className="btn" disabled={saving || !pick.length || pick.some(t => !t.title.trim())} onClick={add}>{T('Tambah {0} kerja', pick.length)}</button></>}>
    <div className="ai-out"><p className="ai-note"><Sparkles size={20} />{d.note}</p>
      {d.decisions.length > 0 && <section className="ai-say"><h3><Gavel size={18} />{T('Keputusan mesyuarat')}</h3><ul>{d.decisions.map(x => <li key={x}>{x}</li>)}</ul></section>}
      {l.length ? <ul className="ai-list">{l.map((t, n) => <li key={t.k} className={t.on ? '' : 'no'} style={{ animationDelay: `${Math.min(n, 12) * 35}ms` }}>
        <label className="ai-tick"><input type="checkbox" checked={t.on} onChange={e => set(t.k, { on: e.target.checked })} aria-label={T('Ambil {0}', t.title)} /></label>
        <div className="ai-t"><Grow value={t.title} label={T('Tajuk')} on={v => set(t.k, { title: v })} />{(t.description || t.quote) && <p>{t.description}{t.quote && <q>{t.quote}</q>}</p>}
          <div className="ai-set"><span className="ai-who"><Face name={staff.find((x: any) => x.id === t.who)?.name} id={t.who} size={26} /><select aria-label={T('Tugaskan kepada')} value={t.who ?? ''} onChange={e => set(t.k, { who: +e.target.value || null })}><option value="">{T('Belum pasti')}</option>{staff.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></span>
            <span className="ai-dates"><DatePick label={T('Tarikh mula')} value={t.start} onChange={v => set(t.k, { start: v, due: v && t.due && v > t.due ? v : t.due })}><Day d={t.start} none={T('Mula')} /></DatePick><i>–</i><DatePick label={T('Tarikh akhir')} value={t.due} onChange={v => set(t.k, { due: v, start: v && t.start && v < t.start ? v : t.start })}><Day d={t.due} none={T('Akhir')} /></DatePick></span></div>
          {t.on && span > 1 && (t.start || t.due) && <div className="ai-bar" aria-hidden><i style={{ left: `${diff((t.start ?? t.due)!, lo) / span * 100}%`, width: `${(diff((t.due ?? t.start)!, (t.start ?? t.due)!) + 1) / span * 100}%` }} /></div>}</div></li>)}</ul> : <Empty title={T('Tiada kerja ditemui dalam teks ini')} />}
      {ties && <label className="check"><input type="checkbox" checked={tie} onChange={e => setTie(e.target.checked)} /><span>{T('Pautkan kerja yang bergantung')}<small className="block-hint">{T('Bila satu kerja lewat, kerja selepasnya ikut bergerak')}</small></span></label>}
      <form className="ai-fix" onSubmit={e => { e.preventDefault(); redo(r.mode, `${d.text}\n\n${T('Tambahan')}: ${more.trim()}`) }}>{d.questions.length > 0 && <><h3><CircleHelp size={18} />{T('Perlu dipastikan')}</h3><ul>{d.questions.map(x => <li key={x}>{x}</li>)}</ul></>}
        <Row label={d.questions.length ? T('Jawab atau betulkan') : T('Ada yang perlu dibetulkan?')}><textarea rows={2} maxLength={2000} placeholder={T('Contoh: Tarikhnya 15 Februari, di pejabat')} value={more} onChange={e => setMore(e.target.value)} /></Row>{err && <p className="err" role="alert" ref={seen}>{err}</p>}<button className="btn ghost" disabled={more.trim().length < 3}><RotateCcw size={17} />{T('Buat semula draf')}</button></form></div></Sheet>
}
// Tarikh dengan hari, dan ditanda bila jatuh pada hari cuti.
function Day({ d, none }: { d: string | null; none: string }) {
  if (!d) return <span>{none}</span>
  const u = me(), h = u.holidays.find((x: any) => x.date === d), off = h || u.weekend.includes(dow(d))
  return <span className={off ? 'off' : ''} title={h?.name}><small>{DAYS[dow(d)].slice(0, 3)}</small>{short(d)}</span>
}
function Grow({ value, on, label }: { value: string; on: (v: string) => void; label: string }) {
  const r = useRef<HTMLTextAreaElement>(null), fit = () => { const e = r.current!; e.style.height = '0'; e.style.height = e.scrollHeight + 'px' }
  useEffect(() => { fit(); const o = new ResizeObserver(fit); o.observe(r.current!.parentElement!); return () => o.disconnect() }, [value])
  return <textarea ref={r} className="ai-title" rows={1} maxLength={300} aria-label={label} value={value} onChange={e => on(e.target.value.replace(/\n/g, ' '))} />
}
function Writing({ l, mode }: { l: string[]; mode?: string }) {
  const end = useRef<HTMLLIElement>(null); useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [l.length])
  return <div className="ai-wait"><p role="status"><span className="ai-orb"><Sparkles /></span><b>{l.length ? T('Menulis kerja {0}', l.length + 1) : mode === 'notes' ? T('Membaca minit') : T('Menyusun rancangan')}</b><small>{T('Biasanya 10 hingga 30 saat. Anda boleh tutup dan buka semula, draf ini tidak hilang.')}</small></p>
    <ul>{l.map((t, n) => <li key={n}><Check size={17} />{t}</li>)}{[0, 1, 2].slice(0, l.length ? 1 : 3).map(n => <li key={'w' + n} className="wait" ref={n ? undefined : end}><i style={{ width: `${72 - n * 14}%`, animationDelay: `${n * .18}s` }} /></li>)}</ul></div>
}
// Contoh kecil: satu ayat menjadi tiga kerja bertarikh.
function Sample() {
  const t = addDays(me().today, 10), rows: [string, number][] = [[T('Tempah dewan'), 0], [T('Hantar jemputan'), 4], [T('Sahkan katering'), 9]]
  return <figure className="ai-eg" aria-label={T('Contoh')}><p>{T('Sediakan majlis makan malam bulan depan untuk 80 orang')}</p><ArrowDown size={20} /><ul>{rows.map(([x, n]) => <li key={x}><i /><b>{x}</b><time>{short(addDays(t, n))}</time></li>)}</ul></figure>
}

// ---- Tetapan > Pembantu AI
const ABOUT: Record<Model, { say: string; each: number }> = { opus: { say: T('Paling teliti'), each: .05 }, sonnet: { say: T('Seimbang'), each: .025 }, haiku: { say: T('Paling jimat, kurang teliti'), each: .0015 } }
const each = (m: Model) => T('Kira-kira {0} satu draf', usd(ABOUT[m].each))
export function AiPage() {
  const { data: d, error } = useGet('/ai'), [form, setForm] = useState(false); if (error) return <Problem e={error} />; if (!d) return <Loading />
  const turn = (off: boolean) => act('PUT', '/ai', { off }, off ? T('Pembantu AI dimatikan') : T('Pembantu AI dihidupkan')), ready = d.own || d.server, part = Math.min(100, d.spent / d.limit * 100), top = Math.max(...d.people.map((x: any) => x.cost), 0)
  const items = [...(d.own ? [{ label: T('Ubah tetapan AI'), icon: <Pencil />, on: () => setForm(true) }] : []), ...(!d.off && ready ? [{ label: T('Matikan Pembantu AI'), icon: <Power />, on: () => turn(true) }] : []), ...(d.own ? [{ label: T('Buang kunci AI'), icon: <Unplug />, red: true, on: async () => { if (await ask(T('Buang kunci AI?'), T('Buang'), d.server ? T('Pembantu AI akan menggunakan kunci Selaras semula.') : T('Pembantu AI berhenti untuk semua orang.'))) act('DELETE', '/ai', undefined, T('Kunci AI dibuang')) } }] : [])]
  return <><div className="wa-page"><section className="wa-main"><header className="wa-h"><AiIcon size={28} /><h2>{T('Pembantu AI')}</h2>{items.length > 0 && <Menu label={T('Pilihan Pembantu AI')} className="icon" trigger={<MoreHorizontal />} items={items} />}</header>
      {!ready ? <><p>{T('Tulis rancangan atau tampal minit mesyuarat, dan dapatkan draf kerja dengan tarikh serta orangnya. Setiap draf disemak orang sebelum ditambah.')}</p><ul className="wa-why"><li><Check />{T('Faham Bahasa Melayu, Inggeris dan campuran')}</li><li><Check />{T('Elak hujung minggu dan cuti umum')}</li><li><Check />{T('Had kos bulanan yang anda tetapkan')}</li></ul><button className="btn" onClick={() => setForm(true)}><KeyRound size={17} />{T('Sambung kunci AI')}</button></>
        : d.off ? <><State s="wait" title={T('Dimatikan')}>{T('Tiada sesiapa boleh menggunakannya sekarang.')}</State><button className="btn" onClick={() => turn(false)}>{T('Hidupkan semula')}</button></>
        : <><State s={d.error ? 'bad' : d.spent >= d.limit ? 'wait' : 'ok'} title={d.error ? T('Pembantu AI terhenti') : d.spent >= d.limit ? T('Had bulan ini sudah dicapai') : T('Sedia digunakan')}>{d.error ? TS(d.error) : d.spent >= d.limit ? d.own ? T('Naikkan had, atau tunggu bulan depan.') : T('Ia bermula semula awal bulan depan.') : T('Buka mana-mana project dan tekan Pembantu AI.')}</State>
          <dl className="wa-dl"><div><dt>Model</dt><dd>{MODELS[d.model as Model].name}<small className="block-hint">{each(d.model)}</small></dd></div><div><dt>{T('Kunci')}</dt><dd>{d.own ? `•••• ${d.tail}` : T('Disediakan oleh Selaras')}</dd></div></dl>
          {d.own ? <button className={d.error || d.spent >= d.limit ? 'btn' : 'btn ghost'} onClick={() => setForm(true)}>{d.error ? T('Baiki sambungan') : d.spent >= d.limit ? T('Naikkan had') : T('Ubah tetapan AI')}</button> : <button className="btn ghost" onClick={() => setForm(true)}>{T('Guna kunci syarikat')}</button>}</>}
      <p className="muted ai-to">{T('Bila digunakan, teks yang ditulis, nama ahli dan tajuk kerja project itu dihantar kepada Claude. Komen, fail dan project lain tidak dihantar.')}</p></section><Sample /></div>
    {ready && <section className="panel ai-use"><header><h2>{T('Penggunaan bulan ini')}</h2><p><strong>{usd(d.spent)}</strong> {T('daripada {0}', usd(d.limit))}</p></header><div className={'ai-meter' + (part >= 90 ? ' hot' : '')} role="img" aria-label={T('{0}% daripada had', Math.round(part))}><i style={{ width: `${part}%` }} /></div>
      {d.people.length ? <><p className="muted">{T('{0} draf, {1} kerja ditambah. Kos ialah anggaran daripada harga penyedia.', d.runs, d.made)}</p><ul>{d.people.map((x: any) => <li key={x.id ?? 0}><Face name={x.name} id={x.id} size={34} /><span><b>{x.name ?? T('Akaun dipadam')}</b><small>{T('{0} draf', x.runs)}, {T('{0} kerja ditambah', x.made)}</small></span><i className="ai-hb" aria-hidden><i style={{ width: `${top ? Math.max(3, x.cost / top * 100) : 3}%` }} /></i><b className="ai-c">{usd(x.cost)}</b></li>)}</ul></> : <p className="muted">{T('Belum ada draf bulan ini.')}</p>}</section>}
    {form && <AiForm d={d} onClose={() => setForm(false)} />}</>
}
function AiForm({ d, onClose }: { d: any; onClose: () => void }) {
  const [f, setF] = useState({ secret: '', model: (d.own ? d.model : 'opus') as Model, cap: String(d.own ? d.limit : 20) }), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  return <Sheet title={d.own ? T('Tetapan AI') : T('Sambung kunci AI')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await api('PUT', '/ai', { secret: f.secret.trim() || undefined, model: f.model, cap: +f.cap }); await qc.invalidateQueries(); toast(T('Tetapan AI disimpan')); onClose() } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}>
    <Row label={T('Kunci AI')} hint={d.own ? T('Biarkan kosong untuk kekalkan kunci sekarang.') : T('Daripada Claude Console (sk-ant-) atau OpenRouter (sk-or-). Bil datang terus dari sana.')}><input type="password" required={!d.own} autoComplete="off" spellCheck={false} placeholder={d.own ? `•••• ${d.tail}` : 'sk-ant-'} value={f.secret} onChange={e => setF({ ...f, secret: e.target.value })} /></Row>
    <fieldset className="choices ai-models"><legend>Model</legend>{MODEL_KEYS.map(m => <label key={m}><input type="radio" name="model" checked={f.model === m} onChange={() => setF({ ...f, model: m })} /><span><b>{MODELS[m].name}</b><small>{ABOUT[m].say}. {each(m)}</small></span></label>)}</fieldset>
    <Row label={T('Had sebulan (US$)')} hint={T('Draf baru berhenti bila jumlah ini dicapai.')}><input required type="number" inputMode="numeric" min={1} max={10000} step={1} value={f.cap} onChange={e => setF({ ...f, cap: e.target.value })} /></Row>
    {err && <p className="err" role="alert" ref={seen}>{err}</p>}<SheetFoot><button className="btn" disabled={busy}>{busy ? T('Menyemak') : T('Semak dan simpan')}</button></SheetFoot></form></Sheet>
}
