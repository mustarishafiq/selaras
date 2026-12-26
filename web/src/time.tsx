import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { MoreHorizontal, Pencil, Play, Plus, Search, Square, Timer, Trash2, TriangleAlert } from 'lucide-react'
import { clock, MAX_DAY, parseTime, span } from '../../shared/time.ts'
import { lang, T } from './i18n.ts'
import { act, me, short, toast, useGet } from './lib.ts'
import { ask, DatePick, Menu, SheetFoot } from './controls.tsx'
import { Empty, Face, Loading, Row, Sheet } from './ui.tsx'
import { can } from './lock.tsx'

export const dur = (m: number) => span(m, lang)
export const timed = (p: any) => !!p?.modules?.includes('time') && can('time')
export const startTimer = async (id: number) => { const r = await act('POST', '/timer', { item_id: id }); if (r) toast(r.saved ? T('Timer bermula. {0} direkod untuk {1}.', dur(r.saved.mins), r.saved.code) : T('Timer bermula')) }
// Saat dikira daripada server supaya jam peranti yang salah tak menjejaskan masa.
export function useTimer() {
  const { data, dataUpdatedAt } = useGet('/timer', 60_000), [, tick] = useState(0)
  useEffect(() => { if (!data) return; const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t) }, [!!data])
  return data ? { ...data, now: data.secs + Math.max(0, Math.floor((Date.now() - dataUpdatedAt) / 1000)) } : null
}
const tickText = (s: number) => `${clock(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`

export function DurInput({ value, onChange, label, focus, id }: { value: number | null; onChange: (n: number | null, ok: boolean) => void; label: string; focus?: boolean; id?: string }) {
  const [t, setT] = useState(value ? dur(value) : ''), n = parseTime(t), bad = !!t.trim() && (n === null || n > MAX_DAY)
  const set = (s: string) => { setT(s); const x = parseTime(s); onChange(x, x !== null && x > 0 && x <= MAX_DAY) }
  return <div className="dur"><input id={id} aria-label={label} autoFocus={focus} value={t} inputMode="text" autoComplete="off" placeholder={T('Contoh: 1j 30m')} aria-invalid={bad} onChange={e => set(e.target.value)} onFocus={e => e.target.select()} />
    <div className="dur-q" role="group" aria-label={T('Pilihan pantas')}>{[15, 30, 60, 120, 240].map(m => <button type="button" key={m} aria-pressed={n === m} onClick={() => set(dur(m))}>{dur(m)}</button>)}</div>
    <small className={bad ? 'err' : undefined} role="status">{bad ? n === null ? T('Tulis seperti 1j 30m, 45m atau 1:30') : T('Paling banyak 24 jam') : n ? T('Direkod sebagai {0}', dur(n)) : T('Nombor sahaja dikira sebagai jam')}</small></div>
}
export function LogSheet({ item, log, onClose }: { item: any; log?: any; onClose: () => void }) {
  const [m, setM] = useState<number | null>(log?.mins ?? null), [ok, setOk] = useState(!!log), [day, setDay] = useState<string>(log?.day ?? me().today), [note, setNote] = useState(log?.note ?? ''), [busy, setBusy] = useState(false)
  return <Sheet small title={log ? T('Ubah rekod masa') : T('Catat masa')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); const r = await act(log ? 'PATCH' : 'POST', log ? `/time/${log.id}` : `/items/${item.id}/time`, { mins: m, day, note }, T('{0} direkod', dur(m!))); setBusy(false); if (r) onClose() }}>
    <p className="log-on"><b style={{ color: item.color }}>{item.code}</b> {item.title}</p>
    <div className="row"><span>{T('Masa')}</span><DurInput focus label={T('Masa')} value={m} onChange={(n, k) => { setM(n); setOk(k) }} /></div>
    <div className="row"><span>{T('Tarikh')}</span><DatePick must label={T('Tarikh')} value={day} onChange={d => d && setDay(d)} />{day > me().today && <small className="err">{T('Tarikh ini belum tiba')}</small>}</div>
    <Row label={T('Nota')}><input maxLength={300} value={note} placeholder={T('Apa yang dibuat? Boleh dibiarkan kosong')} onChange={e => setNote(e.target.value)} /></Row>
    <SheetFoot><button className="btn" disabled={!ok || busy || day > me().today}>{T('Simpan')}</button></SheetFoot></form></Sheet>
}
function StopSheet({ t, onClose }: { t: any; onClose: () => void }) {
  const [now] = useState(Math.min(MAX_DAY, Math.max(1, Math.round(t.now / 60)))), [m, setM] = useState<number | null>(now), [ok, setOk] = useState(true), [day, setDay] = useState<string>(t.day), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const drop = async () => { if (await ask(T('Buang timer ini?'), T('Buang timer'), T('{0} tidak akan direkod.', dur(now))) && await act('DELETE', '/timer', undefined, T('Timer dibuang'))) onClose() }
  if (t.gone) return <Sheet small title={T('Hentikan timer')} onClose={onClose}><div className="stack"><p>{T('Anda tidak lagi ada akses kepada kerja ini, jadi masanya tidak boleh direkod.')}</p><SheetFoot><button className="btn danger" onClick={async () => { if (await act('DELETE', '/timer')) onClose() }}>{T('Buang timer')}</button></SheetFoot></div></Sheet>
  return <Sheet small title={T('Hentikan timer')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); const r = await act('POST', '/timer/stop', { item_id: t.item_id, mins: m, day, note }, T('{0} direkod', dur(m!))); setBusy(false); if (r) onClose() }}>
    <p className="log-on"><b style={{ color: t.color }}>{t.code}</b> {t.title}</p>{t.now > 36000 && <p className="note"><TriangleAlert size={18} />{T('Timer ini berjalan lama. Betulkan masanya kalau anda terlupa hentikan.')}</p>}
    <div className="row"><span>{T('Masa')}</span><DurInput focus label={T('Masa')} value={now} onChange={(n, k) => { setM(n); setOk(k) }} /></div>
    <Row label={T('Nota')}><input maxLength={300} value={note} placeholder={T('Apa yang dibuat? Boleh dibiarkan kosong')} onChange={e => setNote(e.target.value)} /></Row>
    <div className="row"><span>{T('Tarikh')}</span><DatePick must label={T('Tarikh')} value={day} onChange={d => d && setDay(d)} /></div>
    <SheetFoot back={<button type="button" className="btn ghost red" onClick={drop}>{T('Buang timer')}</button>}><button className="btn" disabled={!ok || busy || day > me().today}>{T('Simpan masa')}</button></SheetFoot></form></Sheet>
}
export const Beat = () => <i className="beat" aria-hidden><s /><s /><s /><s /></i>
export function TimerBar({ open }: { open: (id: number) => void }) {
  const t = useTimer(), [stop, setStop] = useState(false); if (!t) return null
  return <><section className="run" aria-label={T('Timer sedang berjalan')}><Beat /><button className="run-t" title={t.title} onClick={() => !t.gone && open(t.item_id)}><b role="timer">{tickText(t.now)}</b><span>{t.gone ? T('Kerja tidak boleh dibuka') : t.title}</span></button><button className="run-x" aria-label={T('Hentikan timer')} title={T('Hentikan timer')} onClick={() => setStop(true)}><Square /></button></section>
    {stop && createPortal(<StopSheet t={t} onClose={() => setStop(false)} />, document.body)}</>
}
// Bar masa: penuh = anggaran. Lebihan ditunjuk sebagai bahagian merah dengan teks, bukan warna sahaja.
export function Meter({ spent, estimate }: { spent: number; estimate: number | null }) {
  if (!estimate) return <div className="tm none" aria-hidden><i style={{ width: spent ? '100%' : 0 }} /></div>
  const top = Math.max(spent, estimate), title = T('{0} direkod daripada anggaran {1}', dur(spent), dur(estimate))
  return <div className="tm" role="img" aria-label={title} title={title}>{spent > 0 && <i style={{ width: `${Math.min(spent, estimate) / top * 100}%` }} />}{spent > estimate && <i className="over" style={{ width: `${(spent - estimate) / top * 100}%` }} />}</div>
}
export const Left = ({ spent, estimate }: { spent: number; estimate: number | null }) => !estimate ? null : spent > estimate ? <span className="t-over"><TriangleAlert size={15} />{T('Lebih {0}', dur(spent - estimate))}</span> : <span className="t-left">{T('Baki {0}', dur(estimate - spent))}</span>
export function EstimateInput({ value, disabled, onChange }: { value: number | null; disabled?: boolean; onChange: (n: number | null) => void }) {
  const [t, setT] = useState(value ? dur(value) : ''); useEffect(() => setT(value ? dur(value) : ''), [value])
  return <input aria-label={T('Anggaran masa')} disabled={disabled} value={t} placeholder={disabled ? T('Kosong') : T('Contoh: 4j')} autoComplete="off" onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
    onBlur={() => { const n = t.trim() ? parseTime(t) : 0; if (n === null || n > 600_000) { toast(T('Tulis seperti 1j 30m, 45m atau 1:30'), true); return setT(value ? dur(value) : '') } setT(n ? dur(n) : ''); if ((n || null) !== (value ?? null)) onChange(n || null) }} />
}
export function ItemTime({ i, p }: { i: any; p: any }) {
  const t = useTimer(), [log, setLog] = useState<any>(null), [all, setAll] = useState(false), w = p.can_write, run = t?.item_id === i.id, kids = i.children.reduce((n: number, k: any) => n + k.spent, 0), kEst = i.children.reduce((n: number, k: any) => n + (k.estimate ?? 0), 0), list = all ? i.times : i.times.slice(0, 3)
  const [stop, setStop] = useState(false); if (!w && !i.spent && !i.estimate) return null
  return <section className="it"><h3>{T('Masa')}</h3><div className="it-box"><div className="it-top"><p><b>{dur(i.spent)}</b> {i.estimate ? T('daripada {0}', dur(i.estimate)) : T('direkod')}</p><Left spent={i.spent} estimate={i.estimate} /></div><Meter spent={i.spent} estimate={i.estimate} />
      {kids > 0 && <p className="muted">{kEst + (i.estimate ?? 0) ? T('Dengan subtask: {0} daripada {1}', dur(i.spent + kids), dur(kEst + (i.estimate ?? 0))) : T('Dengan subtask: {0}', dur(i.spent + kids))}</p>}
      {w && <div className="it-acts"><button className="btn ghost" onClick={() => setLog({})}><Plus size={17} />{T('Catat masa')}</button>{run ? <button className="btn danger" onClick={() => setStop(true)}><Square size={15} fill="currentColor" />{T('Henti')} {tickText(t.now)}</button> : <button className="btn" onClick={() => startTimer(i.id)}><Play size={16} fill="currentColor" />{T('Mula timer')}</button>}</div>}</div>
    {i.times.length > 0 && <ul className="it-log">{list.map((x: any) => <li key={x.id}><Face name={x.name ?? T('Ahli lama')} id={x.user_id} size={30} /><span><b>{x.name ?? T('Ahli lama')}</b><small>{x.day === me().today ? T('Hari ini') : short(x.day)}{x.note && `, ${x.note}`}</small></span><b>{dur(x.mins)}</b>
      {w && (x.user_id === me().id || p.can_manage) && <Menu className="icon" label={T('Pilihan rekod {0}', dur(x.mins))} trigger={<MoreHorizontal />} items={[...(x.user_id === me().id ? [{ label: T('Ubah'), icon: <Pencil />, on: () => setLog(x) }] : []), { label: T('Padam'), icon: <Trash2 />, red: true, on: async () => { if (await ask(T('Padam rekod {0}?', dur(x.mins)), T('Padam'))) act('DELETE', `/time/${x.id}`, undefined, T('Rekod masa dipadam')) } }]} />}</li>)}</ul>}
    {i.times.length > 3 && !all && <button className="link" onClick={() => setAll(true)}>{T('Lihat semua {0} rekod', i.times.length)}</button>}
    {log && <LogSheet item={i} log={log.id ? log : undefined} onClose={() => setLog(null)} />}{stop && run && <StopSheet t={t} onClose={() => setStop(false)} />}</section>
}
export function PickItem({ title, onPick, onClose, has = [] }: { title: string; onPick: (i: any) => void; onClose: () => void; has?: number[] }) {
  const [q, setQ] = useState(''), [s, setS] = useState(''), { data } = useGet(`/time/pick?q=${encodeURIComponent(s)}`); useEffect(() => { const t = setTimeout(() => setS(q.trim()), 250); return () => clearTimeout(t) }, [q])
  const l = data?.filter((x: any) => !has.includes(x.id))
  return <Sheet small title={title} onClose={onClose}><div className="stack pk"><label className="find"><Search size={17} /><input type="search" autoFocus aria-label={T('Cari kerja')} placeholder={T('Tajuk atau kod')} value={q} onChange={e => setQ(e.target.value)} /></label>
    {!l ? <Loading /> : l.length ? <><small>{s ? T('Hasil carian') : T('Kerja anda')}</small><ul>{l.map((x: any) => <li key={x.id}><button onClick={() => onPick(x)}><i className="sq" style={{ background: x.color }} /><span><b>{x.title}</b><small>{x.code} {x.project_name}</small></span></button></li>)}</ul></> : <Empty title={s ? T('Tiada kerja yang sepadan') : T('Cari kerja untuk mula')} />}</div></Sheet>
}
export const TimeTag = ({ i }: { i: any }) => i.spent || i.estimate ? <span className={i.estimate && i.spent > i.estimate ? 'over' : undefined} title={i.estimate ? T('{0} direkod daripada anggaran {1}', dur(i.spent), dur(i.estimate)) : T('{0} direkod', dur(i.spent))}><Timer size={14} />{i.estimate ? `${clock(i.spent)}/${clock(i.estimate)}` : clock(i.spent)}</span> : null
