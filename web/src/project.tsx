import { useState, type CSSProperties } from 'react'
import { Link, useLocation } from 'wouter'
import { ChevronLeft, ChevronRight, Plus, Settings, MessageSquare, ListTree, Play, Flag } from 'lucide-react'
import { PRIORITIES, VIEWS } from '../../shared/templates.ts'
import { act, addDays, DAYS, diff, dow, me, MONTHS, patchItem, short, useGet } from './lib.ts'
import { AssigneePick, DuePick, Empty, Flags, Loading, Prio, Private, Problem, Row, Sheet, StatusPill, Weave } from './ui.tsx'
import { SettingsPage } from './settings.tsx'

type V = { p: any; items: any[]; open: (id: number) => void }
export function ProjectPage({ id, view, open, create }: { id: number; view?: string; open: (id: number) => void; create: (pid: number) => void }) {
  const { data: p, error } = useGet(`/projects/${id}`), { data: items } = useGet(`/projects/${id}/items`, 30_000), [who, setWho] = useState(''), [q, setQ] = useState('')
  if (error) return <Problem e={error} />
  if (!p || !items) return <Loading />
  const v = view ?? p.default_view, shown = items.filter((i: any) => (!who || (who === 'none' ? !i.assignee_id : i.assignee_id === +who)) && (!q || (i.title + i.code + i.labels.join()).toLowerCase().includes(q.toLowerCase())))
  const props = { p, items: shown, open }
  return <div className="project" style={{ '--c': p.color } as CSSProperties}>
    <header className="p-head"><Weave seed={p.key} color={p.color} size={52} /><div><h1>{p.name} {p.visibility === 'private' && <Private />}</h1>{p.about && <p>{p.about}</p>}</div>
      <div className="acts">{p.can_write && <button className="btn" onClick={() => create(id)}><Plus size={18} />{p.item_name}</button>}{p.can_manage && <Link className="icon" href={`/p/${id}/setting`} aria-label="Setting project"><Settings /></Link>}</div></header>
    <nav className="tabs" aria-label="Paparan">{VIEWS.filter(x => p.modules.includes(x[0])).map(([k, l]) => <Link key={k} href={`/p/${id}/${k}`} aria-current={v === k ? 'page' : undefined}>{l}</Link>)}</nav>
    {!['report', 'setting'].includes(v) && <div className="filter"><input type="search" aria-label="Tapis" placeholder="Tapis dalam project ini" value={q} onChange={e => setQ(e.target.value)} /><select aria-label="Tapis orang" value={who} onChange={e => setWho(e.target.value)}><option value="">Semua orang</option><option value="none">Belum ditugaskan</option>{p.people.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
    {v === 'setting' ? <SettingsPage p={p} /> : v === 'report' ? <Report p={p} /> : v === 'list' ? <List {...props} /> : v === 'calendar' ? <Calendar {...props} /> : v === 'timeline' ? <Timeline {...props} /> : v === 'sprint' ? <Sprints {...props} /> : <Board {...props} />}
  </div>
}
export const Card = ({ i, p, open, drag }: { i: any; p: any; open: (id: number) => void; drag?: boolean }) => <article className={'card' + (i.blocked ? ' stuck' : '')} draggable={drag} onDragStart={e => { e.dataTransfer.setData('text/plain', String(i.id)); e.dataTransfer.effectAllowed = 'move' }} onClick={() => open(i.id)}>
  <div className="card-top"><span className="code">{i.code}</span>{i.type !== p.types[0] && <span className="type">{i.type}</span>}<Prio n={i.priority} /></div>
  <button className="card-title" onClick={e => { e.stopPropagation(); open(i.id) }}>{i.title}</button>
  {(i.labels.length > 0 || i.blocked || i.pending) && <div className="chips"><Flags i={i} />{i.labels.map((l: string) => <span key={l} className="label">{l}</span>)}</div>}
  <div className="card-foot"><StatusPill item={i} p={p} /><DuePick item={i} write={p.can_write} /><span className="meta">{i.kids > 0 && <span title="Subtask"><ListTree size={14} />{i.kids_done}/{i.kids}</span>}{i.comment_count > 0 && <span title="Komen"><MessageSquare size={14} />{i.comment_count}</span>}</span><AssigneePick item={i} p={p} /></div>
</article>
function Board({ p, items, open }: V) {
  const [group, setGroup] = useState('status'), [over, setOver] = useState<any>(null), active = p.modules.includes('sprint') && p.sprints.find((s: any) => s.state === 'active')
  const rows = active ? items.filter(i => i.sprint_id === active.id) : items
  const cols: { k: any; name: string; cat?: string; gate?: boolean; test: (i: any) => boolean; patch: any }[] = group === 'status' ? p.statuses.map((s: any) => ({ k: s.id, name: s.name, cat: s.category, gate: s.needs_approval, test: (i: any) => i.status_id === s.id, patch: { status_id: s.id } }))
    : group === 'priority' ? [3, 2, 1, 0].map(n => ({ k: n, name: PRIORITIES[n], test: (i: any) => i.priority === n, patch: { priority: n } }))
      : [...p.people.filter((x: any) => x.role !== 'viewer' || rows.some(i => i.assignee_id === x.id)), { id: null, name: 'Belum ditugaskan' }].map((x: any) => ({ k: x.id ?? 0, name: x.name, test: (i: any) => i.assignee_id === x.id, patch: { assignee_id: x.id } }))
  return <><div className="board-bar">{active && <p><b>{active.name}</b> {active.goal}{active.end_date && <span className="muted"> Tamat {short(active.end_date)}</span>}</p>}<label>Susun ikut <select value={group} onChange={e => setGroup(e.target.value)}><option value="status">Status</option><option value="person">Orang</option><option value="priority">Keutamaan</option></select></label></div>
    <div className="board" tabIndex={0} aria-label="Papan kerja">{cols.map(c => { const list = rows.filter(c.test); return <section key={c.k} className={`col ${c.cat ? 'c-' + c.cat : ''}${over === c.k ? ' over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(c.k) }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }} onDrop={e => {
      e.preventDefault(); setOver(null); const id = +e.dataTransfer.getData('text/plain'), i = rows.find(x => x.id === id); if (!i || !p.can_write) return
      const cards = [...e.currentTarget.querySelectorAll<HTMLElement>('.card')], at = cards.findIndex(x => { const b = x.getBoundingClientRect(); return e.clientY < b.top + b.height / 2 }), next = at < 0 ? undefined : list[at], prev = at < 0 ? list.at(-1) : list[at - 1]
      if (next?.id === id || prev?.id === id) return
      patchItem(id, { ...(c.test(i) ? {} : c.patch), rank: prev && next ? (prev.rank + next.rank) / 2 : prev ? prev.rank + 1 : next ? next.rank - 1 : i.rank })
    }}><h2>{c.name} <span>{list.length}</span>{c.gate && <small>perlu kelulusan</small>}</h2>{list.map(i => <Card key={i.id} i={i} p={p} open={open} drag={p.can_write} />)}{!list.length && <p className="col-empty">Tiada kerja</p>}{c.k === p.statuses[0].id && group === 'status' && p.can_write && <QuickAdd p={p} sprint={active?.id} />}</section> })}</div></>
}
function QuickAdd({ p, sprint }: { p: any; sprint?: number }) {
  const [t, set] = useState(''); if (p.fields.some((f: any) => f.required)) return null
  return <form className="add" onSubmit={async e => { e.preventDefault(); if (t.trim() && await act('POST', `/projects/${p.id}/items`, { title: t, sprint_id: sprint ?? null })) set('') }}><Plus size={17} /><input aria-label={`Tambah ${p.item_name}`} placeholder={`Tambah ${p.item_name}`} value={t} onChange={e => set(e.target.value)} /></form>
}
function List({ p, items, open }: V) {
  const [sort, setSort] = useState('due'), money = p.fields.filter((f: any) => f.kind === 'money')
  const s = [...items].sort((a, b) => sort === 'due' ? (a.category === 'done' ? 1 : 0) - (b.category === 'done' ? 1 : 0) || (a.due_date ?? '9').localeCompare(b.due_date ?? '9') : sort === 'prio' ? b.priority - a.priority : b.num - a.num)
  if (!items.length) return <Empty title={`Belum ada ${p.item_name}`} />
  return <><div className="board-bar">{money.map((f: any) => <p key={f.id}>{f.name}: <b>RM{items.reduce((n, i) => n + (i.vals[f.id] ?? 0), 0).toLocaleString('ms-MY', { minimumFractionDigits: 2 })}</b></p>)}<label>Susun ikut <select value={sort} onChange={e => setSort(e.target.value)}><option value="due">Tarikh siap</option><option value="prio">Keutamaan</option><option value="new">Terbaru</option></select></label></div>
    <ul className="list">{s.map(i => <Line key={i.id} i={i} p={p} open={open} extra={money.map((f: any) => i.vals[f.id] != null && <span className="amt" key={f.id}>RM{i.vals[f.id].toLocaleString('ms-MY', { minimumFractionDigits: 2 })}</span>)} />)}</ul></>
}
export const Line = ({ i, p, open, extra, proj }: { i: any; p?: any; open: (id: number) => void; extra?: any; proj?: boolean }) => <li className={i.category === 'done' ? 'line done' : 'line'} style={{ '--c': i.color } as CSSProperties}>
  <Prio n={i.priority} /><button className="line-main" onClick={() => open(i.id)}><span>{i.title}</span><small><b>{i.code}</b> {proj && i.project_name}</small></button><div className="line-acts"><Flags i={i} />{extra}{p ? <><StatusPill item={i} p={p} /><DuePick item={i} write={p.can_write} /><AssigneePick item={i} p={p} /></> : <QuickLine i={i} />}</div></li>
// Senarai merentas project: ambil aliran kerja project itu supaya status boleh ditukar terus.
function QuickLine({ i }: { i: any }) { const { data } = useGet(`/projects/${i.project_id}`), p = data ?? { statuses: [], people: [], can_write: false }; return <><StatusPill item={i} p={p} /><DuePick item={i} write={p.can_write} /><AssigneePick item={i} p={p} /></> }

function Calendar({ p, items, open }: V) {
  const t = me().today, [m, setM] = useState(t.slice(0, 7)), move = (n: number) => { const x = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)); setM(x.toISOString().slice(0, 7)) }
  const first = m + '-01', start = addDays(first, -((dow(first) + 6) % 7)), days = Array.from({ length: 42 }, (_, n) => addDays(start, n)).filter((d, n, a) => n < 35 || a[35].startsWith(m))
  const on = (d: string) => items.filter(i => i.due_date === d), none = items.filter(i => !i.due_date && i.category !== 'done').length
  return <><div className="cal-nav"><button className="icon" aria-label="Bulan sebelum" onClick={() => move(-1)}><ChevronLeft /></button><h2>{MONTHS[+m.slice(5) - 1]} {m.slice(0, 4)}</h2><button className="icon" aria-label="Bulan depan" onClick={() => move(1)}><ChevronRight /></button>{none > 0 && <span className="muted">{none} tiada tarikh</span>}</div>
    <div className="cal"><div className="cal-dow">{[1, 2, 3, 4, 5, 6, 0].map(d => <span key={d}>{DAYS[d]}</span>)}</div>{days.map(d => { const l = on(d); return <div key={d} className={`day${d.startsWith(m) ? '' : ' out'}${d === t ? ' now' : ''}${l.length ? '' : ' free'}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const id = +e.dataTransfer.getData('text/plain'); if (id && p.can_write) patchItem(id, { due_date: d }) }}><time>{+d.slice(8)}<span> {DAYS[dow(d)]}</span></time>{l.map(i => <button key={i.id} draggable={p.can_write} onDragStart={e => e.dataTransfer.setData('text/plain', String(i.id))} className={`ev st-${i.category}`} onClick={() => open(i.id)}>{i.title}</button>)}</div> })}{!days.some(d => d.startsWith(m) && on(d).length) && <p className="cal-none">Tiada kerja bertarikh bulan ini</p>}</div></>
}
function Timeline({ items, open }: V) {
  const t = me().today, [off, setOff] = useState(-7), from = addDays(t, off), N = 42, rows = items.filter(i => i.due_date || i.start_date).map(i => ({ i, a: i.start_date ?? i.due_date, b: i.due_date ?? i.start_date })).filter(r => r.b >= from && r.a <= addDays(from, N - 1)).sort((x, y) => x.a.localeCompare(y.a))
  return <><div className="cal-nav"><button className="icon" aria-label="Minggu sebelum" onClick={() => setOff(off - 14)}><ChevronLeft /></button><h2>{short(from)} hingga {short(addDays(from, N - 1))}</h2><button className="icon" aria-label="Minggu depan" onClick={() => setOff(off + 14)}><ChevronRight /></button></div>
    {!rows.length ? <Empty title="Tiada kerja dalam tempoh ini"><p>Tetapkan tarikh mula dan siap untuk nampak di sini.</p></Empty> : <div className="tl-wrap" tabIndex={0} aria-label="Garis masa"><div className="tl"><div className="tl-head">{Array.from({ length: 6 }, (_, n) => <span key={n}>{short(addDays(from, n * 7))}</span>)}</div>{off <= 0 && -off < N && <i className="tl-now" style={{ left: `${(-off + .5) / N * 100}%` }} />}
      {rows.map(({ i, a, b }) => { const s = Math.max(0, diff(a, from)), e = Math.min(N, diff(b, from) + 1); return <div className="tl-row" key={i.id}><button className={`bar st-${i.category}${i.due_date && i.due_date < t && i.category !== 'done' ? ' late' : ''}`} style={{ marginLeft: `${s / N * 100}%`, width: `${(e - s) / N * 100}%` }} title={`${short(a)} hingga ${short(b)}`} onClick={() => open(i.id)}><span>{i.title}</span></button></div> })}</div></div>}</>
}
function Sprints({ p, items, open }: V) {
  const [add, setAdd] = useState(false), [f, setF] = useState({ name: `Sprint ${p.sprints.length + 1}`, goal: '', start_date: '', end_date: '' }), live = p.sprints.filter((s: any) => s.state !== 'closed')
  const block = (s: any | null) => { const l = items.filter(i => s ? i.sprint_id === s.id : !i.sprint_id && i.category !== 'done'), pts = l.reduce((n, i) => n + (i.points ?? 0), 0), done = l.filter(i => i.category === 'done').length
    return <section className="sprint" key={s?.id ?? 0} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const id = +e.dataTransfer.getData('text/plain'); if (id) patchItem(id, { sprint_id: s?.id ?? null }) }}><header><div><h2>{s?.name ?? 'Backlog'} <small>{l.length} kerja{pts > 0 && `, ${pts} point`}</small></h2>{s && <p>{s.goal} {s.start_date && <span className="muted">{short(s.start_date)}{s.end_date && ` hingga ${short(s.end_date)}`}</span>}</p>}</div>
      {s && p.can_write && (s.state === 'planned' ? <button className="btn ghost" onClick={() => act('POST', `/projects/${p.id}/sprints/${s.id}/start`, undefined, `${s.name} bermula`)}><Play size={16} />Mulakan</button> : <button className="btn ghost" onClick={() => { if (confirm(`Tutup ${s.name}? ${l.length - done} kerja belum siap akan balik ke backlog.`)) act('POST', `/projects/${p.id}/sprints/${s.id}/close`, undefined, `${s.name} ditutup`) }}><Flag size={16} />Tutup sprint</button>)}</header>
      {s?.state === 'active' && l.length > 0 && <progress value={done} max={l.length} aria-label="Kemajuan sprint" />}
      <ul className="list">{l.map(i => <div key={i.id} draggable={p.can_write} onDragStart={e => e.dataTransfer.setData('text/plain', String(i.id))}><Line i={i} p={p} open={open} extra={p.can_write && <select className="mini" aria-label={`Sprint ${i.code}`} value={i.sprint_id ?? ''} onChange={e => patchItem(i.id, { sprint_id: +e.target.value || null })}><option value="">Backlog</option>{live.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>} /></div>)}{!l.length && <li className="col-empty">Belum ada kerja di sini</li>}</ul></section> }
  return <div className="sprints">{p.can_write && <button className="btn ghost" onClick={() => setAdd(true)}><Plus size={17} />Sprint baru</button>}{live.sort((a: any) => a.state === 'active' ? -1 : 1).map(block)}{block(null)}
    {add && <Sheet title="Sprint baru" onClose={() => setAdd(false)}><form className="stack" onSubmit={async e => { e.preventDefault(); if (await act('POST', `/projects/${p.id}/sprints`, { ...f, start_date: f.start_date || null, end_date: f.end_date || null }, 'Sprint dibuat')) setAdd(false) }}><Row label="Nama"><input required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Row><Row label="Matlamat"><input value={f.goal} onChange={e => setF({ ...f, goal: e.target.value })} /></Row><div className="two"><Row label="Mula"><input type="date" value={f.start_date} onChange={e => setF({ ...f, start_date: e.target.value })} /></Row><Row label="Tamat"><input type="date" value={f.end_date} onChange={e => setF({ ...f, end_date: e.target.value })} /></Row></div><button className="btn big">Buat sprint</button></form></Sheet>}</div>
}
function Report({ p }: { p: any }) {
  const { data: r, error } = useGet(`/projects/${p.id}/report`); if (error) return <Problem e={error} />; if (!r) return <Loading />
  const total = r.statuses.reduce((n: number, s: any) => n + s.n, 0), max = Math.max(1, ...r.weeks.flatMap((w: any) => [w.done, w.created])), pm = Math.max(1, ...r.people.map((x: any) => x.n))
  if (!total) return <Empty title="Belum ada data untuk laporan" />
  return <div className="report"><section><h2>Kedudukan kerja</h2><div className="stackbar">{r.statuses.filter((s: any) => s.n).map((s: any) => <i key={s.id} className={`st-${s.category}`} style={{ flex: s.n }} title={`${s.name}: ${s.n}`} />)}</div><dl>{r.statuses.map((s: any) => <div key={s.id}><dt><i className={`dot st-${s.category}`} />{s.name}</dt><dd>{s.n}</dd></div>)}</dl></section>
    <section><h2>Beban ikut orang</h2><p className="muted">Kerja yang belum siap</p>{r.people.map((x: any) => <div className="hbar" key={x.name}><span>{x.name}</span><i style={{ width: `${x.n / pm * 100}%` }} /><b>{x.n}</b></div>)}{!r.people.length && <p>Semua kerja sudah siap.</p>}</section>
    <section className="full"><h2>Kerja masuk dan siap</h2><p className="muted">8 minggu terakhir.{r.avg_days !== null && ` Purata ${r.avg_days} hari dari dibuat hingga siap.`}</p><div className="legend"><span><i className="in" />Masuk</span><span><i className="out" />Siap</span></div><div className="weeks">{r.weeks.map((w: any) => <div key={w.week}><div className="pair" title={`${w.created} masuk, ${w.done} siap`}><i className="in" style={{ height: `${w.created / max * 100}%` }}>{w.created > 0 && <b>{w.created}</b>}</i><i className="out" style={{ height: `${w.done / max * 100}%` }}>{w.done > 0 && <b>{w.done}</b>}</i></div><small>{short(w.week)}</small></div>)}</div></section></div>
}
export function Projects({ create }: { create: () => void }) {
  const { data, error } = useGet('/projects'), [, go] = useLocation(), [arc, setArc] = useState(false); if (error) return <Problem e={error} />; if (!data) return <Loading />
  const list = data.filter((p: any) => p.archived === arc), hasArc = data.some((p: any) => p.archived)
  return <><header className="page-head"><h1>Project</h1><div className="acts">{hasArc && <button className="btn ghost" onClick={() => setArc(!arc)}>{arc ? 'Tunjuk aktif' : 'Tunjuk arkib'}</button>}{me().role !== 'viewer' && <button className="btn" onClick={create}><Plus size={18} />Project baru</button>}</div></header>
    {!list.length ? <Empty title="Belum ada project"><p>Pilih template ikut team. Semuanya boleh diubah kemudian.</p></Empty> : <div className="projects">{list.map((p: any) => <article key={p.id} style={{ '--c': p.color } as CSSProperties} onClick={() => go(`/p/${p.id}`)}><Weave seed={p.key} color={p.color} size={56} /><div><h2><Link href={`/p/${p.id}`}>{p.name}</Link> {p.visibility === 'private' && <Private />}</h2><Health2 p={p} /></div><progress value={p.done} max={p.open + p.done || 1} aria-label="Siap" /><footer><span>{p.done} siap, {p.open} belum</span><span>{p.lead_name && `Ketua: ${p.lead_name}`}</span></footer></article>)}</div>}</>
}
export const Health2 = ({ p }: { p: any }) => <p className={`health ${p.health}`}>{p.health === 'green' ? 'Terkawal' : p.health === 'yellow' ? 'Perlu perhatian' : 'Bermasalah'}<span>{[p.overdue && `${p.overdue} lewat`, p.blocked && `${p.blocked} tersekat`].filter(Boolean).join(', ')}</span></p>
