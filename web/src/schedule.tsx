import { FeedBtn } from './feed.tsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent as FE, type PointerEvent as PE } from 'react'
import { ArrowUpDown, ChevronDown, ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight, ListPlus, Wand2, X, CalendarPlus, Link2 } from 'lucide-react'
import { plan, span, type Link, type PlanOptions } from '../../shared/plan.ts'
import { T } from './i18n.ts'
import { act, addDays, diff, dow, me, MONTHS, short, toast, useGet } from './lib.ts'
import { DatePick, SheetFoot } from './controls.tsx'
import { Empty, Face, Loading, Problem, Row, Sheet } from './ui.tsx'

type Change = { id: number; start_date?: string | null; due_date?: string | null; assignee_id?: number | null }
async function chain(ids: number[]) {
  const r = await act('POST', '/links', { ids }); if (!r) return
  if (!r.added.length) return toast(T('Sudah dipautkan'))
  const text = T('{0} pautan dibuat', r.added.length)
  toast(r.moved.length ? T('{0}, {1} lagi turut bergerak', text, r.moved.length) : text, false, async () => { if (await act('POST', '/links/remove', { pairs: r.added }) && (!r.moved.length || await act('POST', '/schedule', { changes: r.moved, push: false }))) toast(T('Dibatalkan')) })
}
const ZOOM = { day: 46, week: 22, month: 8 } as const
type Zoom = keyof typeof ZOOM
// Lebar tajuk diukur, supaya tajuk yang tidak muat diletakkan di sebelah bar, bukan dipotong.
const wide = new Map<string, number>()
let pen: CanvasRenderingContext2D | null | undefined
const textW = (t: string) => { let w = wide.get(t); if (w === undefined) { pen ??= document.createElement('canvas').getContext('2d'); if (!pen) return 0; pen.font = "600 13.8px 'Anek Latin Variable','Anek Latin',sans-serif"; w = pen.measureText(t).width; wide.set(t, w) } return w }
// Lebar yang diperlukan jika tajuk dipecah kepada dua baris, dengan huruf yang kecil sedikit.
const halfW = (t: string) => { const w = t.split(' '); let best = textW(t); for (let i = 1; i < w.length; i++) best = Math.min(best, Math.max(textW(w.slice(0, i).join(' ')), textW(w.slice(i).join(' ')))); return best * .87 + 3 }
async function commit(changes: Change[], items: any[], text: string) {
  if (!changes.length) return
  const keys = Object.keys(changes[0]).filter(k => k !== 'id'), old = changes.map(c => { const i = items.find(x => x.id === c.id); return { id: c.id, ...Object.fromEntries(keys.map(k => [k, i[k]])) } })
  const r = await act('POST', '/schedule', { changes })
  if (r) toast(r.moved.length ? T('{0}, {1} lagi turut bergerak', text, r.moved.length) : text, false, async () => {
    if (await act('POST', '/schedule', { changes: old, push: false }) && (!r.moved.length || await act('POST', '/schedule', { changes: r.moved.filter((m: any) => !old.some(o => o.id === m.id)), push: false }))) toast(T('Dibatalkan'))
  })
}

export function SchedulePage({ open }: { open: (id: number) => void }) {
  const { data, error } = useGet('/schedule', 60_000), { data: ms = [] } = useGet('/members'), [who, setWho] = useState('')
  if (error) return <Problem e={error} />
  if (!data) return <Loading />
  const items = data.filter((i: any) => !who || (who === 'none' ? !i.assignee_id : i.assignee_id === +who))
  return <><header className="page-head sc-page"><div><h1>{T('Jadual')}</h1><p className="muted">{me().role === 'viewer' ? T('Semua kerja dan tarikhnya di satu tempat.') : T('Jadualkan semua kerja di satu tempat. Tarik bar untuk ubah tarikh.')}</p></div>
    <div className="acts"><FeedBtn /><select aria-label={T('Tapis orang')} value={who} onChange={e => setWho(e.target.value)}><option value="">{T('Semua orang')}</option><option value="none">{T('Belum ditugaskan')}</option>{ms.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div></header>
    <Schedule items={items} open={open} people={ms} /></>
}

export function Schedule({ items, open, project, people = project?.people ?? [] }: { items: any[]; open: (id: number) => void; project?: any; people?: any[] }) {
  const [, fonts] = useState(0); useEffect(() => { let on = true; document.fonts?.ready.then(() => { if (on) { wide.clear(); fonts(1) } }); return () => { on = false } }, [])
  const today = me().today, write = me().role !== 'viewer', [zoom, setZoom] = useState<Zoom>(() => (localStorage.getItem('zoom') as Zoom) in ZOOM ? localStorage.getItem('zoom') as Zoom : 'week'), W = ZOOM[zoom]
  const { data: links = [] } = useGet<Link[]>('/links', 60_000), [pull, setPull] = useState<{ id: number; x: number; y: number; to: number | null } | null>(null)
  const [group, setGroup] = useState(project ? 'person' : 'project'), [sel, setSel] = useState<Set<number>>(new Set()), [shut, setShut] = useState<Set<string>>(new Set()), [loose, setLoose] = useState(false), [auto, setAuto] = useState(false), [many, setMany] = useState(false)
  const box = useRef<HTMLDivElement>(null), drag = useRef<any>(null), [draft, setDraft] = useState<{ ids: any[]; kind: string; d: number; row?: { a: string; b: string } } | null>(null)
  const [from, N] = useMemo(() => {
    const all = items.map(span).filter(Boolean) as { a: string; b: string }[]
    let lo = addDays(today, -21), hi = addDays(today, 120); for (const s of all) { if (s.a < lo) lo = s.a; if (s.b > hi) hi = s.b }
    lo = lo < addDays(today, -180) ? addDays(today, -180) : lo; hi = hi > addDays(today, 540) ? addDays(today, 540) : addDays(hi, 21)
    lo = addDays(lo, -((dow(lo) + 1) % 7)) // mula hari Sabtu, jadi jalur hujung minggu sentiasa selari
    return [lo, diff(hi, lo) + 1] as const
  }, [items, today])
  const toToday = (smooth = true) => box.current?.scrollTo({ left: Math.max(0, (diff(today, from) - Math.min(7, Math.floor(box.current.clientWidth / W / 6))) * W), behavior: smooth ? 'smooth' : 'instant' })
  useLayoutEffect(() => { toToday(false) }, [zoom, from])
  useEffect(() => { localStorage.setItem('zoom', zoom) }, [zoom])
  const none = items.filter(i => !span(i) && i.category !== 'done'), shown = loose ? none : items
  const groups = useMemo(() => {
    const m = new Map<string, { k: string; name: string; color?: string; list: any[] }>()
    for (const i of shown) { const k = String(group === 'person' ? i.assignee_id ?? 0 : group === 'project' ? i.project_id : i.status_id), g = m.get(k) ?? { k, name: group === 'person' ? i.assignee_name ?? T('Belum ditugaskan') : group === 'project' ? i.project_name : i.status_name, color: group === 'project' ? i.color : undefined, list: [] as any[] }; g.list.push(i); m.set(k, g) }
    for (const g of m.values()) g.list.sort((x, y) => (span(x)?.a ?? '9').localeCompare(span(y)?.a ?? '9') || x.rank - y.rank)
    const order = (k: string) => project?.statuses.findIndex((s: any) => String(s.id) === k)
    return [...m.values()].sort((a, b) => group === 'status' && project ? order(a.k) - order(b.k) : group === 'person' && (a.k === '0' || b.k === '0') ? (a.k === '0' ? 1 : -1) : a.name.localeCompare(b.name))
  }, [shown, group])
  const picked = groups.flatMap(g => g.list).filter(i => sel.has(i.id)), toggle = (ids: number[], on: boolean) => setSel(s => { const n = new Set(s); ids.forEach(i => on ? n.add(i) : n.delete(i)); return n })
  const apply = (s: { a: string; b: string }, kind: string, d: number) => kind === 'l' ? { a: addDays(s.a, d) > s.b ? s.b : addDays(s.a, d), b: s.b } : kind === 'r' ? { a: s.a, b: addDays(s.b, d) < s.a ? s.a : addDays(s.b, d) } : { a: addDays(s.a, d), b: addDays(s.b, d) }
  const change = (list: any[], kind: string, d: number) => list.flatMap(i => { const s = span(i); if (!s) return []; const r = apply(s, kind, d); return [{ id: i.id, start_date: r.a, due_date: r.b }] })

  const xDay = (e: { clientX: number }, el: HTMLElement) => Math.min(N - 1, Math.max(0, Math.floor((e.clientX - el.getBoundingClientRect().left) / W)))
  const down = (e: PE<HTMLElement>, i: any, kind: 'move' | 'l' | 'r' | 'draw') => {
    if (!write || e.button || (e.pointerType === 'touch' && kind === 'move' && !sel.has(i.id))) return
    e.stopPropagation(); const track = e.currentTarget.closest<HTMLElement>('.sc-track')!
    if (e.pointerType !== 'touch' || kind !== 'draw') e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { i, kind, track, at: xDay(e, track), d: 0, list: kind === 'move' && sel.has(i.id) ? picked.filter(span) : [i] }
    if (kind === 'draw' && e.pointerType !== 'touch') { const a = addDays(from, drag.current.at); drag.current.row = { a, b: a }; setDraft({ ids: [i.id], kind, d: 0, row: drag.current.row }) }
  }
  const move = (e: PE<HTMLElement>) => {
    const g = drag.current; if (!g) return
    const b = box.current!, r = b.getBoundingClientRect(); if (e.clientX > r.right - 36) b.scrollLeft += 14; else if (e.clientX < r.left + (b.querySelector<HTMLElement>('.sc-name')?.offsetWidth ?? 0) + 24) b.scrollLeft -= 14
    const n = xDay(e, g.track)
    if (g.kind === 'draw') { if (!g.row) return; g.row = { a: addDays(from, Math.min(g.at, n)), b: addDays(from, Math.max(g.at, n)) }; setDraft({ ids: [g.i.id], kind: 'draw', d: 0, row: g.row }) }
    else if (n - g.at !== g.d || g.moved) { g.d = n - g.at; g.moved = true; setDraft({ ids: g.list.map((x: any) => x.id), kind: g.kind, d: g.d }) }
  }
  const up = async (e: PE<HTMLElement>) => {
    const g = drag.current; drag.current = null; if (!g) return
    // Klik yang menyusul selepas tarik tidak patut membuka kerja.
    if (g.moved) { skip.current = true; setTimeout(() => { skip.current = false }) }
    if (g.kind === 'draw') { const a = addDays(from, xDay(e, g.track)), s = g.row ?? { a, b: a }; setDraft({ ids: [g.i.id], kind: 'draw', d: 0, row: s }); await commit([{ id: g.i.id, start_date: s.a, due_date: s.b }], items, T('{0} kerja dijadualkan', 1)) }
    else if (g.d) await commit(change(g.list, g.kind, g.d), items, T('{0} kerja dijadualkan', g.list.length))
    setDraft(null)
  }
  const pt = (e: { clientX: number; clientY: number }) => { const r = box.current!.querySelector('.sc-lines')!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const over = (e: { clientX: number; clientY: number }, id: number) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.sc-row'), n = Number(el?.dataset.id) || null; return n === id ? null : n }
  const wire = (i: any) => ({
    onPointerDown: (e: PE<HTMLElement>) => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setPull({ id: i.id, ...pt(e), to: null }) },
    onPointerMove: (e: PE<HTMLElement>) => { if (pull) setPull({ id: i.id, ...pt(e), to: over(e, i.id) }) },
    onPointerUp: (e: PE<HTMLElement>) => { const to = over(e, i.id); setPull(null); if (to) chain([i.id, to]) }, onPointerCancel: () => setPull(null),
  })
  // Kedudukan setiap bar untuk melukis anak panah: kumpulan 42px, baris 44px.
  const pos = new Map<number, { l: number; r: number; y: number; s: { a: string; b: string } }>(); let y = 0
  for (const g of groups) { y += 42; if (!shut.has(g.k)) for (const i of g.list) { const live = draft?.ids.includes(i.id), b = span(i), s = live && draft!.row ? draft!.row : b && live ? apply(b, draft!.kind, draft!.d) : b; if (s) pos.set(i.id, { l: diff(s.a, from) * W, r: (diff(s.b, from) + 1) * W, y: y + 22, s }); y += 44 } }
  const path = (x1: number, y1: number, x2: number, y2: number) => x2 - x1 > 14 ? `M${x1} ${y1}H${x1 + 7}V${y2}H${x2}` : `M${x1} ${y1}h7V${y1 + (y2 > y1 ? 22 : -22)}H${x2 - 9}V${y2}H${x2}`
  const cal = me(), offs = useMemo(() => { const h = new Map<string, string>(cal.holidays.map((x: any) => [x.date, x.name])); return Array.from({ length: N }, (_, k) => { const d = addDays(from, k); return { k, name: h.get(d), rest: cal.weekend.includes(dow(d)) } }).filter(x => x.name || x.rest) }, [from, N, cal.holidays, cal.weekend]), hol = new Map(offs.filter(o => o.name).map(o => [o.k, o.name]))
  const cancel = () => { drag.current = null; setDraft(null) }, skip = useRef(false), hand = { onPointerMove: move, onPointerUp: up, onPointerCancel: cancel }
  // Tajuk duduk dalam bar hanya jika muat pada bahagian bar yang sedang kelihatan.
  const left = useRef(0), pin = useRef(false), fit = () => { const b = box.current; if (!b) return; if (!pin.current) left.current = b.scrollLeft
    const L = b.scrollLeft, R = L + b.clientWidth - (b.querySelector<HTMLElement>('.sc-name')?.offsetWidth ?? 0)
    for (const e of b.querySelectorAll<HTMLElement>('.sc-bar1')) {
      const x = parseFloat(e.style.left), end = x + parseFloat(e.style.width), t = e.dataset.t!, one = textW(t), two = halfW(t)
      const inside = Math.min(end, R) - Math.max(x, L) - 20, beside = R - Math.max(end, L) - (e.closest('.on') ? 30 : e.classList.contains('tied') ? 24 : 14)
      const mode = end <= L || x >= R ? (one > end - x - 20 ? 'out' : 'in') : one <= inside ? 'in' : one <= beside ? 'out' : two <= inside ? 'in2' : two <= beside ? 'out2' : inside >= beside ? 'in2' : 'out2'
      e.dataset.fit = mode; e.style.setProperty('--room', Math.max(0, Math.ceil(mode[0] === 'i' ? inside : Math.max(beside, end <= L ? one : 0))) + 'px')
    } }
  useLayoutEffect(fit)
  useEffect(() => { const b = box.current; if (!b) return; const o = new ResizeObserver(() => fit()); o.observe(b); return () => o.disconnect() }, [!items.length])
  // Fokus papan kekunci pada lajur nama yang melekat tidak patut menggerakkan garis masa.
  const hold = (e: FE) => { if ((e.target as HTMLElement).closest('.sc-name')) { pin.current = true; requestAnimationFrame(() => { if (box.current) box.current.scrollLeft = left.current; pin.current = false }) } }
  const shift = (d: number) => { const c = change(picked, 'move', d); if (c.length) commit(c, items, T('{0} kerja dijadualkan', c.length)) }

  const months: { m: string; n: number }[] = []; for (let k = 0; k < N; k++) { const m = addDays(from, k).slice(0, 7); if (months.at(-1)?.m === m) months.at(-1)!.n++; else months.push({ m, n: 1 }) }
  if (!items.length) return <><Empty title={T('Tiada kerja untuk dijadualkan')}><p>{T('Tambah kerja atau tukar tapisan.')}</p>{write && <button className="btn" onClick={() => setMany(true)}><ListPlus size={18} />{T('Tambah banyak')}</button>}</Empty>{many && <AddMany project={project} onClose={() => setMany(false)} />}</>
  return <div className="sched">
    <div className="sc-bar"><div className="seg-btn" role="group" aria-label={T('Zum')}>{([['day', T('Hari')], ['week', T('Minggu')], ['month', T('Bulan')]] as const).map(([k, l]) => <button key={k} aria-pressed={zoom === k} onClick={() => setZoom(k)}>{l}</button>)}</div><button className="btn ghost" onClick={() => toToday()}>{T('Hari ini')}</button>
      <label className="by" title={T('Susun ikut')}><ArrowUpDown size={17} /><span>{T('Susun ikut')}</span><select value={group} onChange={e => setGroup(e.target.value)}><option value="project">{T('Project')}</option><option value="person">{T('Orang')}</option>{project && <option value="status">Status</option>}</select></label>
      {(none.length > 0 || loose) && <button className="btn ghost loose" aria-pressed={loose} onClick={() => setLoose(!loose)}><CalendarPlus size={17} />{T('{0} belum berjadual', none.length)}</button>}
      {write && <button className="btn" onClick={() => setMany(true)}><ListPlus size={18} />{T('Tambah banyak')}</button>}</div>
    <div className={`sc-box z-${zoom}`} ref={box} onScroll={fit} onFocusCapture={hold} tabIndex={0} aria-label={T('Garis masa')} style={{ '--w': W + 'px', '--n': N } as CSSProperties}>
      <div className="sc-in">
        <div className="sc-head"><div className="sc-name" /><div className="sc-dates"><div>{months.map(x => <b key={x.m} style={{ width: x.n * W }}><span>{x.n * W > 90 ? `${MONTHS[+x.m.slice(5) - 1]} ${x.m.slice(0, 4)}` : ''}</span></b>)}</div><div>{Array.from({ length: zoom === 'month' ? Math.ceil(N / 7) : N }, (_, k) => { const d = addDays(from, zoom === 'month' ? k * 7 + 2 : k); return <span key={k} className={d === today ? 'now' : zoom !== 'month' && hol.has(k) ? 'hol' : ''} title={zoom !== 'month' ? hol.get(k) : undefined} style={zoom === 'month' ? { width: W * 7 } : undefined}>{+d.slice(8)}</span> })}</div></div></div>
        <div className="sc-off" aria-hidden>{offs.map(o => <i key={o.k} className={o.name ? 'hol' : ''} style={{ left: o.k * W, width: W }}>{o.name && zoom !== 'month' && <span>{o.name}</span>}</i>)}</div>
        <svg className="sc-lines" width={N * W} height={y} aria-hidden><defs><marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" fill="context-stroke" /></marker></defs>
          {links.map(l => { const a = pos.get(l.from_id), b = pos.get(l.to_id); return a && b ? <path key={`${l.from_id}-${l.to_id}`} className={b.s.a <= a.s.b ? 'bad' : ''} d={path(a.r, a.y, b.l, b.y)} markerEnd="url(#arr)" /> : null })}
          {pull && pos.get(pull.id) && <path className="pull" d={`M${pos.get(pull.id)!.r} ${pos.get(pull.id)!.y}L${pull.x} ${pull.y}`} markerEnd="url(#arr)" />}</svg>
        {groups.map(g => { const ids = g.list.map(i => i.id), all = ids.every(i => sel.has(i)), closed = shut.has(g.k); return <section key={g.k} style={{ '--c': g.color ?? 'var(--mute)' } as CSSProperties}>
          <div className="sc-group"><div className="sc-name">{write && <input type="checkbox" aria-label={T('Pilih semua dalam {0}', g.name)} checked={all} ref={el => { if (el) el.indeterminate = !all && ids.some(i => sel.has(i)) }} onChange={e => toggle(ids, e.target.checked)} />}<button aria-expanded={!closed} aria-label={T('Buka atau tutup {0}', g.name)} onClick={() => setShut(s => { const n = new Set(s); if (closed) n.delete(g.k); else n.add(g.k); return n })}><ChevronDown size={17} /><b>{g.name}</b><small>{ids.length}</small></button></div></div>
          {!closed && g.list.map(i => { const live = draft?.ids.includes(i.id), base = span(i), s = live && draft!.row ? draft!.row : base && live ? apply(base, draft!.kind, draft!.d) : base, on = sel.has(i.id)
            const A = s && Math.max(0, diff(s.a, from)), B = s && Math.min(N, diff(s.b, from) + 1), late = i.due_date && i.due_date < today && i.category !== 'done'
            return <div className={'sc-row' + (on ? ' on' : '') + (pull?.to === i.id ? ' target' : '')} data-id={i.id} key={i.id}><div className="sc-name">{write && <input type="checkbox" aria-label={T('Pilih {0}', i.title)} checked={on} onChange={e => toggle([i.id], e.target.checked)} />}<button onClick={() => open(i.id)} title={i.title}>{i.title}</button><Face name={i.assignee_name} id={i.assignee_id} size={24} /></div>
              <div className={'sc-track' + (s ? '' : ' free')} {...(s && !live ? {} : hand)} onPointerDown={e => { if (!base) down(e, i, 'draw') }}>{!s && write && <em>{T('Tarik atau klik untuk jadualkan')}</em>}
                {s && B! > A! && <div className={`sc-bar1${live ? ' live' : ''}${late ? ' late' : ''}${i.category === 'done' ? ' done' : ''}${links.some(l => l.from_id === i.id) ? ' tied' : ''}`} style={{ left: A! * W, width: (B! - A!) * W, '--c': i.color } as CSSProperties} data-t={i.title}>
                  <button className="grab" onPointerDown={e => down(e, i, 'move')} {...hand} onClick={() => { if (!skip.current) open(i.id) }} aria-label={T('{0}, {1} hingga {2}. Anak panah untuk gerakkan.', i.title, short(s.a), short(s.b))} onKeyDown={e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d && write) { e.preventDefault(); const l = on ? picked.filter(span) : [i]; commit(change(l, e.shiftKey ? 'r' : 'move', d), items, T('{0} kerja dijadualkan', l.length)) } }}><span>{i.title}</span></button>
                  {write && <><i className="h l" title={T('Ubah tarikh mula')} onPointerDown={e => down(e, i, 'l')} {...hand} /><i className="h r" title={T('Ubah tarikh siap')} onPointerDown={e => down(e, i, 'r')} {...hand} /><i className="plug" title={T('Tarik ke kerja lain untuk pautkan')} {...wire(i)} /></>}{live && <output>{short(s.a)}{s.a !== s.b && ` – ${short(s.b)}`}</output>}</div>}</div></div> })}
        </section> })}
        <div className="sc-foot" aria-hidden><div className="sc-name" /></div>
        <i className="sc-now" style={{ '--x': diff(today, from) } as CSSProperties} />
      </div></div>
    {picked.length > 0 && write && <div className="sc-pick" role="toolbar" aria-label={T('{0} dipilih', picked.length)}><b>{T('{0} dipilih', picked.length)}</b><button className="btn sun" onClick={() => setAuto(true)}><Wand2 size={18} />{T('Auto jadual')}</button>
      <div className="nudge">{([[-7, T('Awalkan 7 hari'), ChevronsLeft], [-1, T('Awalkan sehari'), ChevronLeft], [1, T('Lewatkan sehari'), ChevronRight], [7, T('Lewatkan 7 hari'), ChevronsRight]] as const).map(([d, l, I]) => <button key={d} className="icon" title={l} aria-label={l} onClick={() => shift(d)}><I /></button>)}</div>
      <select aria-label={T('Tugaskan kepada')} value="" onChange={e => { const v = e.target.value; if (v) commit(picked.map(i => ({ id: i.id, assignee_id: v === '0' ? null : +v })), items, T('{0} kerja ditugaskan', picked.length)) }}><option value="">{T('Tugaskan kepada')}</option><option value="0">{T('Belum ditugaskan')}</option>{people.filter(x => x.role !== 'viewer').map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      {picked.length > 1 && <button className="icon" title={T('Pautkan ikut turutan')} aria-label={T('Pautkan ikut turutan')} onClick={() => chain([...picked].sort((a, b) => (span(a)?.a ?? '9').localeCompare(span(b)?.a ?? '9')).map(i => i.id))}><Link2 /></button>}
      <button className="icon" aria-label={T('Buang pilihan')} onClick={() => setSel(new Set())}><X /></button></div>}
    {auto && <AutoPlan items={picked} all={items} links={links} onClose={() => setAuto(false)} done={() => { setAuto(false); setSel(new Set()); setLoose(false) }} />}{many && <AddMany project={project} onClose={() => setMany(false)} />}
  </div>
}
function Options({ o, set, keep }: { o: PlanOptions; set: (o: PlanOptions) => void; keep?: boolean }) {
  return <><div className="two"><Row label={T('Mula pada')}><DatePick must label={T('Mula pada')} value={o.start} onChange={d => d && set({ ...o, start: d })} /></Row><Row label={T('Hari setiap kerja')}><input type="number" min={1} max={90} required value={o.days || ''} onChange={e => set({ ...o, days: Math.min(90, +e.target.value) })} /></Row></div>
    <Row label={T('Cara susun')}><select value={o.mode} onChange={e => set({ ...o, mode: e.target.value as any })}><option value="person">{T('Ikut orang, seorang satu demi satu')}</option><option value="chain">{T('Semua satu demi satu')}</option><option value="together">{T('Semua serentak')}</option></select></Row>
    <div><label className="check"><input type="checkbox" checked={o.skip} onChange={e => set({ ...o, skip: e.target.checked })} />{T('Langkau hari rehat dan cuti umum')}</label>{keep && <label className="check"><input type="checkbox" checked={o.keep} onChange={e => set({ ...o, keep: e.target.checked })} />{T('Kekalkan tempoh kerja yang sudah ada tarikh')}</label>}</div></>
}
function Preview({ rows }: { rows: { key: any; title: string; a: string; b: string }[] }) {
  if (!rows.length) return null
  const lo = rows.reduce((m, r) => r.a < m ? r.a : m, rows[0].a), hi = rows.reduce((m, r) => r.b > m ? r.b : m, rows[0].b), n = diff(hi, lo) + 1
  return <section className="preview"><h3>{T('Pratonton')} <small>{T('Siap pada {0}', short(hi))}</small></h3><ul>{rows.map(r => <li key={r.key}><span>{r.title}</span><div><i style={{ left: `${diff(r.a, lo) / n * 100}%`, width: `${(diff(r.b, r.a) + 1) / n * 100}%` }} /></div><small>{short(r.a)}{r.a !== r.b && ` – ${short(r.b)}`}</small></li>)}</ul></section>
}
const start = (): PlanOptions => ({ start: me().today, days: 2, mode: 'person', skip: true, keep: true })
function AutoPlan({ items, all, links, onClose, done }: { items: any[]; all: any[]; links: Link[]; onClose: () => void; done: () => void }) {
  const [o, set] = useState(start), [busy, setBusy] = useState(false), out = plan(items, o, me(), links, all.filter(x => x.category !== 'done'))
  return <Sheet title={T('Auto jadual')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); await commit(out, all, T('{0} kerja dijadualkan', out.length)); done() }}><Options o={o} set={set} keep /><Preview rows={out.map((r, n) => ({ key: r.id, title: items[n].title, a: r.start_date, b: r.due_date }))} /><SheetFoot><button className="btn" disabled={busy || !o.days}>{T('Jadualkan {0} kerja', items.length)}</button></SheetFoot></form></Sheet>
}
function AddMany({ project, onClose }: { project?: any; onClose: () => void }) {
  const { data: ps = [] } = useGet(project ? null : '/projects'), can = ps.filter((p: any) => !p.archived), [pid, setPid] = useState(''), id = project?.id ?? (+pid || can[0]?.id), { data: p } = useGet(id ? `/projects/${id}` : null)
  const [text, setText] = useState(''), [who, setWho] = useState(''), [on, setOn] = useState(true), [tie, setTie] = useState(false), [o, set] = useState<PlanOptions>(() => ({ ...start(), mode: 'chain' })), [busy, setBusy] = useState(false)
  // Buang nombor atau bullet di depan supaya senarai yang ditampal terus kemas.
  const lines = text.split('\n').map(s => s.replace(/^\s*(?:[-*•]|\d{1,3}[.)])\s+/, '').trim().slice(0, 300)).filter(Boolean), out = plan(lines.map((_, n) => ({ id: n, assignee_id: +who || null, start_date: null, due_date: null })), o, me())
  return <Sheet title={T('Tambah banyak')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); const r = await act('POST', `/projects/${id}/items/bulk`, { items: lines.map((title, n) => ({ title, assignee_id: +who || null, ...(on ? { start_date: out[n].start_date, due_date: out[n].due_date } : {}) })), link: tie && on && o.mode === 'chain' && lines.length > 1 }, T('{0} kerja ditambah', lines.length)); setBusy(false); if (r) onClose() }}>
    <Row label={T('Satu kerja setiap baris')} hint={lines.length > 200 ? T('Maksimum 200 kerja sekali tambah') : T('Tampal senarai dari Excel, WhatsApp atau nota')}><textarea autoFocus rows={6} value={text} onChange={e => setText(e.target.value)} /></Row>
    <div className="two">{!project && <Row label={T('Project')}><select value={id ?? ''} onChange={e => { setPid(e.target.value); setWho('') }}>{can.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Row>}<Row label={T('Tugaskan kepada')}><select value={who} onChange={e => setWho(e.target.value)}><option value="">{T('Belum pasti')}</option>{p?.people.filter((x: any) => x.role !== 'viewer').map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Row></div>
    <label className="check"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} />{T('Terus jadualkan')}</label>{on && <><Options o={o} set={set} />{o.mode === 'chain' && <label className="check"><input type="checkbox" checked={tie} onChange={e => setTie(e.target.checked)} /><span>{T('Pautkan ikut turutan')}<small className="block-hint">{T('Setiap kerja mula selepas kerja sebelumnya siap')}</small></span></label>}<Preview rows={lines.slice(0, 200).map((title, n) => ({ key: n, title, a: out[n].start_date, b: out[n].due_date }))} /></>}
    <SheetFoot><button className="btn" disabled={busy || !lines.length || lines.length > 200 || !id || (on && !o.days)}>{T('Tambah {0} kerja', lines.length)}</button></SheetFoot></form></Sheet>
}
