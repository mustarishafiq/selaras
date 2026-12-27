import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation, useSearch } from 'wouter'
import { AlarmClock, ArrowUpDown, Ban, Bookmark, BookmarkPlus, CalendarDays, Check, ChevronDown, CircleDashed, FileSpreadsheet, Flag, FolderKanban, MoreHorizontal, Pencil, Pin, PinOff, Search as SearchI, Trash2, User, UserCheck, UserX, Users, X, FileText } from 'lucide-react'
import { COLORS, PRIORITIES } from '../../shared/templates.ts'
import { active, clean, QUICK, same, type Query } from '../../shared/filter.ts'
import { lang, T, TS } from './i18n.ts'
import { act, api, me, short, toast, useGet } from './lib.ts'
import { ask, Menu, Pop, SheetFoot, usePop, type MenuItem } from './controls.tsx'
import { Empty, Face, Loading, Problem, Row, Sheet, Weave } from './ui.tsx'
import { Line } from './project.tsx'
import { exportItems } from './export.ts'

export const FAST: [string, string, any, string][] = [['mine', T('Tugasan saya'), UserCheck, '#007F6D'], ['late', T('Lewat'), AlarmClock, '#D0401F'], ['week', T('7 hari ini'), CalendarDays, '#5347D9'], ['free', T('Belum ada penerima'), UserX, '#0B739C'], ['stuck', T('Tersekat'), Ban, '#B4550A']]
const WHEN: [string, string][] = [['overdue', T('Sudah lewat')], ['today', T('Hari ini')], ['week', T('Dalam 7 hari')], ['month', T('Dalam 30 hari')], ['none', T('Tiada tarikh')]]
const STATE: [string, string][] = [['open', T('Belum siap')], ['blocked', T('Tersekat')], ['done', T('Siap')]]
export const viewHref = (q: Query, v: string | number) => '/cari?' + new URLSearchParams({ ...q, v: String(v) })
export const Mark = ({ color, Icon = Bookmark }: { color: string; Icon?: any }) => <i className="mark" style={{ background: color }}><Icon /></i>
type Opt = [string, string, ReactNode?]

// Satu butang tapisan: senarai semak dalam kotak kecil, atau panel bawah pada phone.
function Pick({ label, Icon, opts, value, on, one }: { label: string; Icon: any; opts: Opt[]; value?: string; on: (v: string) => void; one?: boolean }) {
  const p = usePop(), [q, setQ] = useState(''), now = value ? value.split(',') : [], hit = now.map(v => opts.find(o => o[0] === v)?.[1] ?? T('Tidak dikenali')), show = opts.filter(o => o[1].toLowerCase().includes(q.toLowerCase()))
  const put = (v: string) => { if (one) { on(now.includes(v) ? '' : v); p.pick() } else on((now.includes(v) ? now.filter(x => x !== v) : [...now, v]).join(',')) }
  return <span className={now.length ? 'fp on' : 'fp'}><button ref={p.btn} type="button" aria-haspopup="dialog" aria-expanded={!!p.at} aria-label={now.length ? `${label}: ${hit.join(', ')}` : label} onPointerDown={p.down} onClick={() => { setQ(''); p.open() }}><Icon size={17} /><span>{hit[0] ?? label}</span>{hit.length > 1 && <b>+{hit.length - 1}</b>}{!now.length && <ChevronDown size={16} />}</button>
    {now.length > 0 && <button type="button" className="x" aria-label={T('Buang tapisan {0}', label)} onClick={() => on('')}><X size={16} /></button>}
    {p.at && <Pop at={p.at} onClose={p.close} label={label} className="fp-pop"><header>{label}</header>{opts.length > 8 && <label className="find"><SearchI size={16} /><input type="search" value={q} onChange={e => setQ(e.target.value)} aria-label={T('Cari {0}', label)} placeholder={T('Cari')} /></label>}
      <div role="group" aria-label={label}>{show.map(([v, l, n], k) => <button type="button" key={v} data-first={k ? undefined : ''} role={one ? 'radio' : 'checkbox'} aria-checked={now.includes(v)} onClick={() => put(v)}>{n}<span>{l}</span><i className={one ? 'tick one' : 'tick'}>{now.includes(v) && <Check />}</i></button>)}{!show.length && <p>{T('Tiada padanan')}</p>}</div>
      {!one && <footer><button type="button" className="btn ghost" disabled={!now.length} onClick={() => on('')}>{T('Kosongkan')}</button><button type="button" className="btn" onClick={p.pick}>{T('Selesai')}</button></footer>}</Pop>}</span>
}
// Jalur tapisan: yang disimpan dahulu, kemudian yang pantas.
export function Strip({ now, pinned }: { now?: string | null; pinned?: boolean }) {
  const { data } = useGet('/views', 60_000), [all, setAll] = useState(false), box = useRef<HTMLElement>(null)
  useEffect(() => { const e = box.current, a = e?.querySelector<HTMLElement>('[aria-current]'); if (e && a) e.scrollLeft = a.offsetLeft - e.clientWidth / 2 + a.offsetWidth / 2 }, [now, !!data])
  if (!data) return pinned ? null : <div className="strip" aria-hidden />
  const mine = data.views.filter((v: any) => !pinned || v.pinned), cut = !all && mine.length > 7, list = cut ? mine.slice(0, 6) : mine
  if (pinned && !mine.length) return null
  return <nav className={pinned ? 'strip pins' : 'strip'} ref={box} aria-label={T('Senarai tapisan')}>
    {list.map((v: any) => <Link key={v.id} href={viewHref(v.query, v.id)} aria-current={now === String(v.id) ? 'page' : undefined} style={{ '--c': v.color } as CSSProperties}><Mark color={v.color} /><span title={v.name}><em>{v.name}</em>{v.shared && !pinned && <small><Users size={13} />{v.mine ? T('Dikongsi') : v.owner?.split(' ')[0] ?? T('Dikongsi')}</small>}</span><b>{v.count}</b></Link>)}
    {cut && <button type="button" onClick={() => setAll(true)}>{T('{0} lagi', mine.length - 6)}</button>}
    {!pinned && FAST.map(([k, l, I, c]) => <Link key={k} href={viewHref(QUICK[k], k)} aria-current={now === k ? 'page' : undefined} style={{ '--c': c } as CSSProperties}><Mark color={c} Icon={I} /><span><em>{l}</em></span><b>{data.quick[k]}</b></Link>)}</nav>
}
function SaveView({ v, q, hint, onClose, done }: { v?: any; q: Query; hint: string; onClose: () => void; done: (id: number) => void }) {
  const [f, setF] = useState({ name: v?.name ?? hint, color: v?.color ?? COLORS[1], shared: v?.shared ?? false, pinned: v?.pinned ?? true }), [busy, setBusy] = useState(false)
  return <Sheet title={v ? T('Ubah tapisan') : T('Simpan tapisan')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); const r = await act(v ? 'PATCH' : 'POST', v ? `/views/${v.id}` : '/views', { ...f, query: q }, T('Tapisan disimpan')); setBusy(false); if (r) done(v?.id ?? r.id) }}>
    <div className="sv-look"><Mark color={f.color} /><b>{f.name.trim() || T('Nama tapisan')}</b></div>
    <Row label={T('Nama')}><input required maxLength={60} autoFocus value={f.name} onChange={e => setF({ ...f, name: e.target.value })} onFocus={e => e.target.select()} /></Row>
    <div className="row"><span>{T('Warna')}</span><div className="swatches" role="group" aria-label={T('Warna')}>{COLORS.map(c => <button type="button" key={c} aria-label={T('Warna {0}', c)} aria-pressed={f.color === c} style={{ background: c }} onClick={() => setF({ ...f, color: c })} />)}</div></div>
    <div className="sv-opts"><label><Pin size={20} /><span><b>{T('Tunjuk di menu')}</b><small>{T('Satu klik dari mana-mana halaman')}</small></span><input type="checkbox" role="switch" checked={f.pinned} onChange={e => setF({ ...f, pinned: e.target.checked })} /></label>
      {me().role !== 'viewer' && <label><Users size={20} /><span><b>{T('Kongsi dengan {0}', me().org_name)}</b><small>{T('Setiap orang hanya nampak kerja yang dia ada akses')}</small></span><input type="checkbox" role="switch" checked={f.shared} onChange={e => setF({ ...f, shared: e.target.checked })} /></label>}</div>
    <SheetFoot><button className="btn" disabled={busy || !f.name.trim()}>{T('Simpan')}</button></SheetFoot></form></Sheet>
}
// Dokumen yang tajuk atau isinya sepadan dengan carian.
function DocHits({ q }: { q: string }) {
  const { data } = useGet('/docs?q=' + encodeURIComponent(q)); if (!data?.length) return null
  return <section className="dc-hits"><h2>{T('Dokumen')}</h2><ul>{data.map((d: any) => <li key={d.id}><Link href={`/p/${d.project_id}/docs?h=${d.id}`}><FileText style={{ color: d.color }} /><span><b>{d.title || T('Tanpa tajuk')}</b><small>{d.project_name}{d.peek && `: ${d.peek.replace(/\s+/g, ' ')}`}</small></span></Link></li>)}</ul></section>
}
export function Search({ open }: { open: (id: number) => void }) {
  const sp = new URLSearchParams(useSearch()), [, go] = useLocation(), { data: ps = [] } = useGet('/projects'), { data: ms = [] } = useGet('/members'), { data: vs } = useGet('/views', 60_000)
  const f = clean(Object.fromEntries(sp)), on = active(f), vid = sp.get('v'), v = vs?.views.find((x: any) => String(x.id) === vid), fast = FAST.find(x => x[0] === vid), base: Query | undefined = v?.query ?? (fast && QUICK[fast[0]]), dirty = !!base && !same(base, f)
  const { data, error } = useGet('/search?' + new URLSearchParams(f as Record<string, string>)), [q, setQ] = useState(f.q ?? ''), sent = useRef(f.q ?? ''), [save, setSave] = useState<'new' | 'edit' | null>(null)
  const set = (k: keyof Query, x: string) => { const s = new URLSearchParams(location.search); if (x) s.set(k, x); else s.delete(k); go('/cari' + (s.size ? '?' + s : ''), { replace: true }) }
  useEffect(() => { if ((f.q ?? '') !== sent.current) { sent.current = f.q ?? ''; setQ(f.q ?? '') } }, [f.q])
  useEffect(() => { const x = q.trim(); if (x === (f.q ?? '')) return; const t = setTimeout(() => { sent.current = x.slice(0, 200); set('q', x.slice(0, 200)) }, 300); return () => clearTimeout(t) }, [q])
  const u = me(), who: Opt[] = [['me', T('Saya'), <Face key="f" name={u.name} id={u.id} size={26} />], ['none', T('Belum ditugaskan'), <Face key="f" size={26} />], ...ms.filter((m: any) => m.id !== u.id || f.assignee?.split(',').includes(String(u.id))).map((m: any) => [String(m.id), m.name, <Face key="f" name={m.name} id={m.id} size={26} />] as Opt)]
  const pr: Opt[] = ps.filter((p: any) => !p.archived || f.project?.split(',').includes(String(p.id))).map((p: any) => [String(p.id), p.name, <Weave key="w" seed={p.key} color={p.color} size={24} />]), dot = (c: string) => <i key="d" className="sq" style={{ background: c }} />
  const pri: Opt[] = PRIORITIES.map((x, n): Opt => [String(n), T(x)]).reverse(), name = (o: [string, string, ...any[]][], s?: string) => s?.split(',').map(x => o.find(y => y[0] === x)?.[1]).filter(Boolean) ?? []
  const hint = [...name(pr, f.project), ...name(who, f.assignee), ...name(WHEN, f.when), ...(f.when ? [] : name(STATE, f.state)), ...name(pri, f.priority), ...(f.q ? [f.q] : [])].slice(0, 2).join(', ').slice(0, 60)
  const excel = async () => { try { exportItems(await api('GET', '/search?' + new URLSearchParams({ ...f, semua: '1' } as Record<string, string>)), null, v?.name ?? T('Kerja'), 'xlsx') } catch (e: any) { toast(TS(e.message), true) } }
  const more: MenuItem[] = [
    ...(v ? [{ label: v.pinned ? T('Buang dari menu') : T('Tunjuk di menu'), icon: v.pinned ? <PinOff /> : <Pin />, on: () => { act('PUT', `/views/${v.id}/pin`, { on: !v.pinned }, v.pinned ? T('Dibuang dari menu') : T('Ditambah ke menu')) } }] : []),
    ...(v?.can_edit ? [{ label: T('Ubah nama dan warna'), icon: <Pencil />, on: () => setSave('edit') }] : []), ...(v && on ? [{ label: T('Simpan sebagai baru'), icon: <BookmarkPlus />, on: () => setSave('new') }] : []),
    ...(data?.length ? [{ label: T('Muat turun Excel'), icon: <FileSpreadsheet />, on: excel }] : []),
    ...(v?.can_edit ? [{ label: T('Padam tapisan'), icon: <Trash2 />, red: true, on: async () => { if (await ask(T('Padam {0}?', v.name), T('Padam'), v.shared ? T('Tapisan ini hilang untuk semua orang. Kerja tidak dipadam.') : T('Kerja tidak dipadam.')) && await act('DELETE', `/views/${v.id}`, undefined, T('Tapisan dipadam'))) go('/cari', { replace: true }) } }] : [])]
  const n = data?.length === 100 ? '100+' : data?.length
  return <><header className="page-head find-head">{v ? <Mark color={v.color} /> : fast && <Mark color={fast[3]} Icon={fast[2]} />}<h1>{v?.name ?? fast?.[1] ?? T('Cari kerja')}</h1><div className="acts">
      {v?.can_edit && dirty && on ? <button className="btn" onClick={() => act('PATCH', `/views/${v.id}`, { query: f }, T('Tapisan disimpan'))}><Check size={18} /><span>{T('Simpan perubahan')}</span><i aria-hidden>{T('Simpan')}</i></button> : on && !(base && !dirty) && <button className="btn" onClick={() => setSave('new')}><BookmarkPlus size={18} /><span>{T('Simpan tapisan')}</span><i aria-hidden>{T('Simpan')}</i></button>}
      {more.length > 0 && <Menu className="icon" label={T('Lagi pilihan')} trigger={<MoreHorizontal />} items={more} />}</div></header>
    <Strip now={vid} />
    <div className="fbar"><label className="find"><SearchI size={17} /><input type="search" autoFocus={!on && innerWidth > 1024} aria-label={T('Cari')} placeholder={T('Tajuk, kod atau label')} value={q} onChange={e => setQ(e.target.value)} /></label>
      <div className="fps"><Pick label={T('Project')} Icon={FolderKanban} opts={pr} value={f.project} on={x => set('project', x)} /><Pick label={T('Orang')} Icon={User} opts={who} value={f.assignee} on={x => set('assignee', x)} />
        {f.due ? <span className="fp on"><button type="button" onClick={() => set('due', '')}><CalendarDays size={17} /><span>{short(f.due)}</span></button><button type="button" className="x" aria-label={T('Buang tapisan {0}', T('Tarikh'))} onClick={() => set('due', '')}><X size={16} /></button></span> : <Pick label={T('Tarikh')} Icon={CalendarDays} one opts={WHEN} value={f.when} on={x => set('when', x)} />}
        <Pick label={T('Keadaan')} Icon={CircleDashed} opts={STATE.map(([k, l]) => [k, l, dot({ open: '#7B6EF6', blocked: '#D0401F', done: '#12A883' }[k]!)])} value={f.state} on={x => set('state', x)} /><Pick label={T('Keutamaan')} Icon={Flag} opts={pri} value={f.priority} on={x => set('priority', x)} /></div></div>
    {!!f.q && <DocHits q={f.q} />}
    {error ? <Problem e={error} /> : !data ? <Loading /> : <><div className="found"><p role="status"><b>{n}</b> {lang === 'en' && n === 1 ? 'item' : T('kerja')}{n === '100+' && <small>{T('100 pertama ditunjuk')}</small>}</p>{on && <button type="button" className="link" onClick={() => { sent.current = ''; setQ(''); go('/cari', { replace: true }) }}>{T('Kosongkan')}</button>}
        <label className="by" title={T('Susun ikut')}><ArrowUpDown size={17} /><span>{T('Susun ikut')}</span><select value={f.sort ?? ''} onChange={e => set('sort', e.target.value)}><option value="">{T('Terkini')}</option><option value="due">{T('Tarikh siap')}</option><option value="prio">{T('Keutamaan')}</option></select></label></div>
      {data.length ? <ul className="list">{data.map((i: any) => <Line key={i.id} i={i} open={open} proj />)}</ul> : <Empty title={on ? T('Tiada kerja yang sepadan') : T('Belum ada kerja')}>{on && <p>{T('Bila ada kerja yang sepadan, ia muncul di sini.')}</p>}</Empty>}</>}
    {save && <SaveView v={save === 'edit' ? v : undefined} q={save === 'edit' ? v.query : f} hint={save === 'new' && v ? '' : hint} onClose={() => setSave(null)} done={id => { setSave(null); if (save === 'new') go(viewHref(f, id), { replace: true }) }} />}</>
}
