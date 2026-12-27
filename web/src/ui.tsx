import { lang, setLang, chosen, T, TS, TT } from './i18n.ts'
import { createContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { X, CalendarDays, ChevronDown, Lock, Ban, Clock3, Link2 } from 'lucide-react'
import { PRIORITIES } from '../../shared/templates.ts'
import { act, due, short, me, patchItem, setToast } from './lib.ts'
import { DatePick } from './controls.tsx'
import { leave, swapped } from './motion.ts'

export const CloseCtx = createContext<() => void>(() => {})

// Setiap project dapat corak anyaman sendiri, dijana daripada kodnya.
export function Weave({ seed, color, size = 44 }: { seed: string; color: string; size?: number }) {
  let h = 7; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const n = 4, s = 44 / n
  return <svg className="weave" width={size} height={size} viewBox="0 0 44 44" aria-hidden style={{ '--c': color } as CSSProperties}>
    <rect width="44" height="44" rx="9" fill="var(--c)" />
    {Array.from({ length: n * n }, (_, k) => {
      const x = k % n, y = Math.floor(k / n), over = ((x + y) % 2 === 0) !== (((h >> (k % 16)) & 3) === 0)
      return over ? <rect key={k} x={x * s + 1} y={y * s + 3} width={s - 2} height={s - 6} rx="2.500" fill="#fff" opacity=".88" /> : <rect key={k} x={x * s + 3} y={y * s + 1} width={s - 6} height={s - 2} rx="2.500" fill="#fff" opacity=".34" />
    })}
  </svg>
}
const FACE = ['#007F6D', '#5347D9', '#B4550A', '#C8371A', '#8436B8', '#0B739C']
export function Face({ name, id = 0, size = 28 }: { name?: string | null; id?: number | null; size?: number }) {
  return name ? <span className="face" title={name} style={{ width: size, height: size, fontSize: size * .4, background: FACE[(id ?? 0) % FACE.length] }}>{name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</span>
    : <span className="face none" title={T('Belum ditugaskan')} style={{ width: size, height: size }} />
}
export function Sheet({ title, onClose, children, wide, small, foot }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; small?: boolean; foot?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), hid = useId()
  useLayoutEffect(() => { const d = ref.current!, was = document.activeElement as HTMLElement; if (swapped()) d.classList.add('swap'); if (!d.open) d.showModal(); (d.contains(was) ? was : d).focus(); const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o } }, [])
  useLayoutEffect(() => { const d = ref.current; return () => leave(d) }, [])
  return <dialog ref={ref} tabIndex={-1} className={'sheet' + (wide ? ' wide' : small ? ' small' : '')} aria-labelledby={hid} onCancel={e => { e.preventDefault(); onClose() }} onMouseDown={e => { if (e.target === ref.current) onClose() }}>
    <div className="sheet-in"><header><h2 id={hid}>{title}</h2><button className="icon" onClick={onClose} aria-label={T('Tutup')}><X /></button></header><div className="sheet-body"><CloseCtx.Provider value={onClose}>{children}</CloseCtx.Provider></div>{foot && <footer>{foot}</footer>}</div>
  </dialog>
}
export function Toasts() {
  const [t, set] = useState<{ text: string; bad?: boolean; undo?: () => void; k: number } | null>(null)
  useEffect(() => { setToast((text, bad, undo) => set({ text, bad, undo, k: Date.now() })) }, [])
  useEffect(() => { if (t) { const x = setTimeout(() => set(null), t.undo ? 9000 : t.bad ? 6000 : 3000); return () => clearTimeout(x) } }, [t])
  const el = useRef<HTMLDivElement>(null), was = useRef(t), s = t ?? was.current; if (t) was.current = t
  // popover supaya mesej kekal di atas dialog yang terbuka
  useEffect(() => { const e = el.current as any; if (!e?.showPopover) return; if (e.matches(':popover-open')) e.hidePopover(); if (t) e.showPopover() }, [t])
  return <div ref={el} popover="manual" className={'toast' + (s?.bad ? ' bad' : '')} role="status">{s?.text}{s?.undo && <button disabled={!t} onClick={() => { s.undo!(); set(null) }}>{T('Undo')}</button>}</div>
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><Weave seed={title} color="#9FD9CE" size={64} /><h3>{title}</h3>{children}</div>
export const Loading = ({ full }: { full?: boolean }) => <div className={full ? 'loading full' : 'loading'} role="status" aria-label={T('Memuatkan')}><i /><i /><i /><i /></div>
export const Problem = ({ e }: { e: any }) => <Empty title={e.status === 404 ? T('Tidak dijumpai') : T('Tak dapat dimuatkan')}><p>{TS(e.message)}</p></Empty>

type P = { statuses: any[]; people: any[]; can_write: boolean }
// Kawalan update pantas: select native, jadi di phone ia terus buka pemilih yang biasa digunakan.
export function StatusPill({ item, p }: { item: any; p: P }) {
  const cur = p.statuses.find(s => s.id === item.status_id), ok = p.statuses.filter(s => s.id === item.status_id || !cur?.next_ids || cur.next_ids.includes(s.id))
  return <label className={`pill st-${item.category}`} onClick={e => e.stopPropagation()}><span>{item.status_name}</span>{p.can_write && <><ChevronDown size={14} /><select aria-label={T('Status {0}', item.code)} value={item.status_id} onChange={e => patchItem(item.id, { status_id: +e.target.value })}>{ok.map(s => <option key={s.id} value={s.id} className={'o-' + s.category}>{s.name}{s.needs_approval && s.id !== item.status_id ? (' ' + T('(perlu kelulusan)')) : ''}</option>)}</select></>}</label>
}
export function AssigneePick({ item, p, label }: { item: any; p: P; label?: boolean }) {
  return <label className="pick" onClick={e => e.stopPropagation()}><Face name={item.assignee_name} id={item.assignee_id} />{label && <span>{item.assignee_name ?? T('Belum ditugaskan')}</span>}{p.can_write && <select aria-label={T('Penerima tugas {0}', item.code)} value={item.assignee_id ?? ''} onChange={e => patchItem(item.id, { assignee_id: +e.target.value || null })}><option value="">{T('Belum ditugaskan')}</option>{p.people.filter(x => x.role !== 'viewer').map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</label>
}
export function DuePick({ item, write, field = 'due_date' }: { item: any; write: boolean; field?: string }) {
  const t = me().today, v = item[field], late = field === 'due_date' && v && v < t && item.category !== 'done', soon = field === 'due_date' && v === t && item.category !== 'done'
  const text = v ? (item.category === 'done' || field !== 'due_date' ? short(v) : due(v, t)) : T('Tarikh')
  const cls = 'date' + (late ? ' late' : soon ? ' soon' : '') + (v ? '' : ' blank'), body = <><CalendarDays size={14} /><span>{text}</span></>
  return <span className="date-w" onClick={e => e.stopPropagation()}>{write ? <DatePick className={cls} label={`${field === 'due_date' ? T('Tarikh siap') : T('Tarikh mula')} ${item.code}`} value={v ?? null} onChange={d => patchItem(item.id, { [field]: d })}>{body}</DatePick> : <span className={cls}>{body}</span>}</span>
}
export const Prio = ({ n }: { n: number }) => <span className={`prio p${n}`} title={T('Keutamaan: {0}', T(PRIORITIES[n]))}><i /><i /><i /><b className="sr">{T(PRIORITIES[n])}</b></span>
export const Flags = ({ i }: { i: any }) => <>{i.blocked && <span className="flag red" title={i.blocked}><Ban size={13} />{T('Tersekat')}</span>}{i.pending && <span className="flag amber"><Clock3 size={13} />{T('Menunggu kelulusan')}</span>}<Waiting i={i} /></>
export const Waiting = ({ i }: { i: any }) => i.waiting && i.category !== 'done' ? <span className="flag wait"><Link2 size={13} />{T('Menunggu {0}', i.waiting)}</span> : null
export const Private = () => <span className="lock" title={T('Project private')}><Lock size={13} /><b className="sr">Private</b></span>
// Kunci project private melekat pada perkataan terakhir, tidak turun ke baris sendiri.
export const Named = ({ p }: { p: any }) => { if (p.visibility !== 'private') return p.name; const n = p.name.lastIndexOf(' ') + 1; return <>{p.name.slice(0, n)}<span className="nb">{p.name.slice(n)} <Private /></span></> }
const HEALTH: Record<string, string> = { green: T('Terkawal'), yellow: T('Perlu perhatian'), red: T('Bermasalah') }
export const Health = ({ h }: { h: string }) => <span className={`health ${h}`}>{HEALTH[h]}</span>

export function FieldInput({ f, value, onChange, disabled }: { f: any; value: any; onChange: (v: any) => void; disabled?: boolean }) {
  const [v, set] = useState(value ?? ''); useEffect(() => set(value ?? ''), [value])
  const common = { disabled, 'aria-label': f.name }
  if (f.kind === 'select') return <select {...common} value={v} onChange={e => { set(e.target.value); onChange(e.target.value || null) }}><option value="">{disabled ? T('Kosong') : T('Pilih')}</option>{f.options.map((o: string) => <option key={o}>{o}</option>)}</select>
  if (f.kind === 'checkbox') return <input {...common} type="checkbox" checked={!!v} onChange={e => { set(e.target.checked); onChange(e.target.checked) }} />
  if (f.kind === 'date') return <DatePick label={f.name} disabled={disabled} value={v || null} onChange={d => { set(d ?? ''); onChange(d) }} />
  const n = f.kind === 'number' || f.kind === 'money'
  return <span className={f.kind === 'money' ? 'money' : undefined}>{f.kind === 'money' && <i>RM</i>}<input {...common} placeholder={f.hint} type={n ? 'number' : 'text'} step={f.kind === 'money' ? '0.01' : 'any'} value={v} onChange={e => set(e.target.value)} onBlur={() => { const out = v === '' ? null : n ? Number(v) : v; if (out !== (value ?? null)) onChange(out) }} /></span>
}
export const Row = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <label className="row"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>

export const LangPick = ({ save }: { save?: boolean }) => <div className="lang" role="group" aria-label={T('Bahasa')}>{(['en', 'ms'] as const).map(l => <button key={l} type="button" aria-pressed={lang === l} lang={l} onClick={async () => { if (l === lang) return; if (save) await act('PATCH', '/me', { lang: l }); setLang(l) }}>{l === 'ms' ? 'BM' : 'EN'}<span className="sr">{l === 'ms' ? 'Bahasa Melayu' : 'English'}</span></button>)}</div>
