import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'wouter'
import { CalendarDays, Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { T } from './i18n.ts'
import { addDays, DAYS, dow, me, MONTHS, short } from './lib.ts'
import { CloseCtx, Sheet } from './ui.tsx'
import { leave } from './motion.ts'

// Kotak terapung: di sebelah butang pada desktop, panel bawah pada phone.
export function Pop({ at, onClose, label, className = '', children }: { at: HTMLElement; onClose: () => void; label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), gone = useRef(false), bye = () => { if (!gone.current) leave(ref.current); gone.current = true }
  useLayoutEffect(() => bye, [])
  useLayoutEffect(() => {
    const e = ref.current!; e.showPopover()
    if (innerWidth > 700) { const r = at.getBoundingClientRect(), w = e.offsetWidth, h = e.offsetHeight; e.style.left = `${Math.max(8, r.left + w > innerWidth - 24 ? r.right - w : r.left)}px`; e.style.top = `${r.bottom + h + 14 > innerHeight && r.top > h + 14 ? r.top - h - 6 : Math.max(8, Math.min(r.bottom + 6, innerHeight - h - 8))}px` }
    e.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true })
    // Tutup hanya kalau butangnya betul-betul bergerak, bukan kerana event scroll yang lewat sampai.
    const y = at.getBoundingClientRect().top, off = (x: Event) => { if (!(x.target instanceof Node && e.contains(x.target)) && Math.abs(at.getBoundingClientRect().top - y) > 2) onClose() }
    addEventListener('resize', onClose); if (innerWidth > 700) addEventListener('scroll', off, true)
    return () => { removeEventListener('resize', onClose); removeEventListener('scroll', off, true) }
  }, [])
  return createPortal(<div ref={ref} popover="auto" role="dialog" aria-label={label} className={'pop ' + className} onBeforeToggle={e => { if ((e.nativeEvent as ToggleEvent).newState === 'closed') bye() }} onToggle={e => { if ((e.nativeEvent as ToggleEvent).newState === 'closed') onClose() }}>{children}</div>, at.closest('dialog') ?? document.body)
}
// Klik luar menutup kotak dahulu, jadi klik pada butang yang sama tidak patut membukanya semula.
export function usePop() {
  const [at, setAt] = useState<HTMLElement | null>(null), btn = useRef<HTMLButtonElement>(null), was = useRef(false)
  return { at, btn, down: () => { was.current = !!at }, open: () => { if (!was.current) setAt(btn.current); was.current = false }, close: () => setAt(null), pick: () => { setAt(null); btn.current?.focus({ preventScroll: true }) } }
}
export type MenuItem = { label: string; icon?: ReactNode; href?: string; on?: () => void; red?: boolean; now?: boolean }
export function Menu({ label, trigger, className, items, head }: { label: string; trigger: ReactNode; className?: string; items: MenuItem[]; head?: ReactNode }) {
  const p = usePop()
  const keys = (e: any) => { const l = [...e.currentTarget.querySelectorAll('[role=menuitem]')] as HTMLElement[], n = l.indexOf(document.activeElement as HTMLElement), to = e.key === 'ArrowDown' ? n + 1 : e.key === 'ArrowUp' ? n - 1 : null; if (to !== null) { e.preventDefault(); l.at(to % l.length)?.focus() } }
  return <><button ref={p.btn} type="button" className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!p.at} onPointerDown={p.down} onClick={p.open}>{trigger}</button>
    {p.at && <Pop at={p.at} onClose={p.close} label={label} className="menu">{head}<div role="menu" onKeyDown={keys}>{items.map((m, n) => { const c = { role: 'menuitem', 'data-first': n ? undefined : '', className: m.red ? 'red' : undefined }, body = <>{m.icon}<span>{m.label}</span>{m.now && <Check className="now" />}</>
      return m.href ? <Link key={m.label} href={m.href} {...c} onClick={p.pick}>{body}</Link> : <button key={m.label} type="button" {...c} onClick={() => { p.pick(); m.on?.() }}>{body}</button> })}</div></Pop>}</>
}
export function DatePick({ value, onChange, label, disabled, must, className = 'datebox', children }: { value: string | null; onChange: (v: string | null) => void; label: string; disabled?: boolean; must?: boolean; className?: string; children?: ReactNode }) {
  const p = usePop(), text = value ? `${+value.slice(8)} ${short(value).split(' ')[1]} ${value.slice(0, 4)}` : T('Pilih tarikh')
  return <><button ref={p.btn} type="button" className={className + (value ? '' : ' blank')} disabled={disabled} aria-label={`${label}: ${text}`} aria-haspopup="dialog" onPointerDown={p.down} onClick={p.open}>{children ?? <><CalendarDays size={17} /><span>{text}</span></>}</button>
    {p.at && <Pop at={p.at} onClose={p.close} label={label} className="cal-pop"><Month value={value} must={must} label={label} pick={v => { p.pick(); if (v !== value) onChange(v) }} /></Pop>}</>
}
function Month({ value, pick, must, label }: { value: string | null; pick: (v: string | null) => void; must?: boolean; label: string }) {
  const u = me(), t = u.today, [cur, setCur] = useState<string>(value ?? t), grid = useRef<HTMLDivElement>(null), moved = useRef(false)
  useEffect(() => { if (moved.current) grid.current?.querySelector<HTMLElement>(`[data-d="${cur}"]`)?.focus({ preventScroll: true }) }, [cur])
  const m = cur.slice(0, 7), first = m + '-01', from = addDays(first, -((dow(first) + 6) % 7)), days = Array.from({ length: 42 }, (_, n) => addDays(from, n)), hol = new Map<string, string>(u.holidays.map((h: any) => [h.date, h.name]))
  const jump = (n: number, key?: boolean) => { moved.current = !!key; const a = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).toISOString().slice(0, 7), last = +addDays(new Date(Date.UTC(+a.slice(0, 4), +a.slice(5), 1)).toISOString().slice(0, 10), -1).slice(8); setCur(`${a}-${String(Math.min(last, +cur.slice(8))).padStart(2, '0')}`) }
  const names = days.filter(d => d.startsWith(m) && hol.has(d)), mon = addDays(t, (8 - dow(t)) % 7 || 7)
  return <><header><b>{MONTHS[+m.slice(5) - 1]} {m.slice(0, 4)}</b><button type="button" className="icon" aria-label={T('Bulan sebelum')} onClick={() => jump(-1)}><ChevronLeft /></button><button type="button" className="icon" aria-label={T('Bulan depan')} onClick={() => jump(1)}><ChevronRight /></button></header>
    <div className="cal-grid" ref={grid} role="group" aria-label={label} onKeyDown={e => { const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; if (n) { e.preventDefault(); moved.current = true; setCur(addDays(cur, n)) } else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); jump(e.key === 'PageUp' ? -1 : 1, true) } }}>
      {[1, 2, 3, 4, 5, 6, 0].map(d => <abbr key={d} title={DAYS[d]}>{DAYS[d].slice(0, 2)}</abbr>)}
      {days.map(d => <button type="button" key={d} data-d={d} data-first={d === cur ? '' : undefined} tabIndex={d === cur ? 0 : -1} aria-pressed={d === value} aria-label={`${DAYS[dow(d)]}, ${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}${hol.has(d) ? ', ' + hol.get(d) : ''}`} title={hol.get(d)} className={[d.startsWith(m) ? '' : 'out', d === t ? 'today' : '', hol.has(d) ? 'hol' : u.weekend.includes(dow(d)) ? 'rest' : ''].join(' ')} onClick={() => pick(d)}>{+d.slice(8)}</button>)}</div>
    {names.length > 0 && <p className="cal-hol">{names.map(d => `${+d.slice(8)}: ${hol.get(d)}`).join(', ')}</p>}
    <footer><button type="button" onClick={() => pick(t)}>{T('Hari ini')}</button><button type="button" onClick={() => pick(addDays(t, 1))}>{T('Esok')}</button><button type="button" onClick={() => pick(mon)}>{T('Isnin depan')}</button>{value && !must && <button type="button" className="red" onClick={() => pick(null)}>{T('Buang tarikh')}</button>}</footer></>
}
// Baris butang di bawah borang: sentiasa nampak, tindakan utama di kanan.
export function SheetFoot({ children, back }: { children: ReactNode; back?: ReactNode }) {
  const close = useContext(CloseCtx)
  return <div className="sheet-foot">{back ?? <button type="button" className="btn ghost" onClick={close}>{T('Batal')}</button>}{children}</div>
}
type Ask = { title: string; text?: string; ok: string; calm?: boolean; done: (v: boolean) => void }
let show: (a: Ask) => void = () => {}
export const ask = (title: string, ok: string, text?: string, calm?: boolean) => new Promise<boolean>(done => show({ title, text, ok, calm, done }))
export function Asker() {
  const [a, set] = useState<Ask | null>(null); useEffect(() => { show = set }, [])
  const end = (v: boolean) => { a!.done(v); set(null) }
  return a && <Sheet title={a.title} onClose={() => end(false)} small foot={<><button autoFocus className="btn ghost" onClick={() => end(false)}>{T('Batal')}</button><button className={a.calm ? 'btn' : 'btn danger'} onClick={() => end(true)}>{a.ok}</button></>}>{a.text && <p>{a.text}</p>}</Sheet>
}
