import { useState } from 'react'
import { useLocation, useSearch } from 'wouter'
import { ArrowLeft, CalendarDays, Check, Copy, MoreHorizontal, PackageCheck, Pencil, Plus, Rocket, Search, Tag, Trash2, TriangleAlert, Undo2 } from 'lucide-react'
import { draft, next, parse, plain, type Rel } from '../../shared/release.ts'
import { T } from './i18n.ts'
import { act, diff, me, patchItem, short, toast } from './lib.ts'
import { ask, DatePick, Menu, SheetFoot } from './controls.tsx'
import { Empty, Row, Sheet } from './ui.tsx'
import { Line } from './project.tsx'

type P = { p: any; items: any[]; open: (id: number) => void }
const stuck = (i: any) => i.blocked && i.category !== 'done'
const KIND: [string, (i: any) => boolean, (n: number) => string][] = [['done', i => i.category === 'done', n => T('{0} siap', n)], ['doing', i => i.category === 'doing' && !stuck(i), n => T('{0} sedang dibuat', n)], ['todo', i => i.category === 'todo' && !stuck(i), n => T('{0} belum mula', n)], ['stuck', i => stuck(i), n => T('{0} tersekat', n)]]
// Satu bata bagi setiap kerja. Versi "siap dibina" bila semua bata hijau.
function Bricks({ items }: { items: any[] }) {
  const l = KIND.map(([k, f, say]) => ({ k, n: items.filter(f).length, say })).filter(x => x.n)
  return <><div className={items.length > 90 ? 'bk many' : 'bk'} aria-hidden="true">{items.length > 90 ? l.map(x => <i key={x.k} className={'b-' + x.k} style={{ flexGrow: x.n }} />) : l.flatMap(x => Array.from({ length: x.n }, (_, n) => <i key={x.k + n} className={'b-' + x.k} />))}{!items.length && Array.from({ length: 8 }, (_, n) => <i key={n} className="b-none" />)}</div>
    {l.length > 0 && <p className="bk-l">{l.map(x => <span key={x.k}><i className={'sq b-' + x.k} />{x.say(x.n)}</span>)}</p>}</>
}
const long = (d: string) => `${short(d)} ${d.slice(0, 4)}`
function When({ r }: { r: Rel }) {
  if (!r.due_date) return <span className="rl-when">{T('Tiada tarikh keluar')}</span>
  const n = diff(r.due_date, me().today)
  return n < 0 ? <span className="rl-when late"><TriangleAlert size={16} />{T('Lewat {0} hari', -n)}, {short(r.due_date)}</span> : <span className="rl-when"><CalendarDays size={16} />{n ? T('{0} hari lagi', n) : T('Hari ini')}, {short(r.due_date)}</span>
}
export function Notes({ text }: { text: string }) { return <div className="rn">{parse(text).map((b, k) => 'h' in b ? <h3 key={k}>{b.h}</h3> : 'p' in b ? <p key={k}>{b.p}</p> : <ul key={k}>{b.li.map((x, n) => <li key={n}>{x}</li>)}</ul>)}</div> }
const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); toast(T('Nota disalin')) } catch { toast(T('Tak dapat disalin. Pilih teks dan salin sendiri.'), true) } }

function Form({ p, r, onClose, made }: { p: any; r?: Rel; onClose: () => void; made?: (id: number) => void }) {
  const [f, setF] = useState({ name: r?.name ?? next(p.releases.toSorted((a: any, b: any) => a.id - b.id).map((x: any) => x.name)), about: r?.about ?? '', due_date: r?.due_date ?? null }), [busy, setBusy] = useState(false), url = `/projects/${p.id}/releases`
  return <Sheet small title={r ? T('Ubah versi') : T('Versi baru')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); const x = r ? await act('PATCH', `${url}/${r.id}`, f, T('Versi disimpan')) : await act('POST', url, f, T('Versi dibuat')); setBusy(false); if (x) { onClose(); if (!r) made?.(x.id) } }}>
    <Row label={T('Nama versi')}><input required maxLength={60} value={f.name} placeholder={T('Contoh: 1.4 atau Musim raya')} onChange={e => setF({ ...f, name: e.target.value })} /></Row>
    <Row label={T('Tentang apa')}><input maxLength={300} value={f.about} placeholder={T('Boleh dikosongkan')} onChange={e => setF({ ...f, about: e.target.value })} /></Row>
    {!r?.released_on && <div className="row"><span>{T('Rancang keluar pada')}</span><DatePick label={T('Rancang keluar pada')} value={f.due_date} onChange={d => setF({ ...f, due_date: d })} /></div>}
    <SheetFoot><button className="btn" disabled={busy || !f.name.trim()}>{r ? T('Simpan') : T('Buat versi')}</button></SheetFoot></form></Sheet>
}
function Add({ p, r, items, onClose }: { p: any; r: Rel; items: any[]; onClose: () => void }) {
  const [q, setQ] = useState(''), [on, setOn] = useState<number[]>([]), [k, setK] = useState<'' | 'open' | 'done'>(''), [busy, setBusy] = useState(false), free = items.filter(i => !i.release_id)
  const show = free.filter(i => (!k || (i.category === 'done') === (k === 'done')) && (i.title + i.code + i.type).toLowerCase().includes(q.trim().toLowerCase())), all = show.length > 0 && show.every(i => on.includes(i.id))
  return <Sheet title={T('Tambah kerja ke {0}', r.name)} onClose={onClose}><form className="stack rl-add" onSubmit={async e => { e.preventDefault(); setBusy(true); const x = await act('POST', `/projects/${p.id}/releases/${r.id}/items`, { ids: on }, T('{0} kerja ditambah', on.length)); setBusy(false); if (x) onClose() }}>
    {!free.length ? <Empty title={T('Semua kerja sudah ada versi')} /> : <><div className="tools"><label className="find"><Search size={17} /><input type="search" aria-label={T('Cari kerja')} placeholder={T('Cari kerja')} value={q} onChange={e => setQ(e.target.value)} /></label><div className="seg-btn" role="group" aria-label="Status">{([['', T('Semua')], ['open', T('Belum siap')], ['done', T('Siap')]] as const).map(([x, l]) => <button type="button" key={x} aria-pressed={k === x} onClick={() => setK(x)}>{l}</button>)}</div></div>
      {show.length > 0 ? <ul><li className="rl-all"><label><input type="checkbox" checked={all} onChange={() => setOn(all ? on.filter(x => !show.some(i => i.id === x)) : [...new Set([...on, ...show.map(i => i.id)])])} /><b>{T('Pilih semua {0}', show.length)}</b></label></li>{show.map(i => <li key={i.id}><label><input type="checkbox" checked={on.includes(i.id)} onChange={() => setOn(on.includes(i.id) ? on.filter(x => x !== i.id) : [...on, i.id])} /><span><b>{i.title}</b><small>{i.code}, {i.type}</small></span><em className={`pill st-${i.category}`}>{i.status_name}</em></label></li>)}</ul> : <p className="muted">{T('Tiada padanan')}</p>}</>}
    <SheetFoot><button className="btn" disabled={busy || !on.length}>{on.length ? T('Tambah {0} kerja', on.length) : T('Tambah kerja')}</button></SheetFoot></form></Sheet>
}
function Text({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const [edit, setEdit] = useState(!value)
  return <div className="rn-e"><div className="rn-h"><b>{T('Nota keluaran')}</b><div className="seg-btn" role="group" aria-label={T('Nota keluaran')}><button type="button" aria-pressed={!edit} onClick={() => setEdit(false)}>{T('Pratonton')}</button><button type="button" aria-pressed={edit} onClick={() => setEdit(true)}>{T('Ubah teks')}</button></div></div>
    {edit ? <><textarea aria-label={T('Nota keluaran')} rows={11} maxLength={20000} value={value} onChange={e => onChange(e.target.value)} /><small>{T('Mula baris dengan ## untuk tajuk dan - untuk senarai.')}</small></> : value.trim() ? <Notes text={value} /> : <p className="muted rn">{T('Nota masih kosong.')}</p>}</div>
}
function Ship({ p, r, items, onClose }: { p: any; r: Rel; items: any[]; onClose: (ok?: boolean) => void }) {
  const done = items.filter(i => i.category === 'done').length, left = items.length - done, rest = p.releases.filter((x: any) => !x.released_on && x.id !== r.id), [to, setTo] = useState<number | null>(rest[0]?.id ?? null), [date, setDate] = useState<string>(me().today), [codes, setCodes] = useState(true), [busy, setBusy] = useState(false)
  const [text, setText] = useState(() => r.notes || draft(items, p.types)), late = date > me().today
  return <Sheet title={T('Keluarkan {0}', r.name)} onClose={() => onClose()}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); const x = await act('POST', `/projects/${p.id}/releases/${r.id}/release`, { date, notes: text, to: left ? to : null }, T('{0} sudah keluar', r.name)); setBusy(false); if (x) onClose(true) }}>
    <div className="sp-end"><p><PackageCheck /><b>{done}</b>{T('kerja keluar')}</p><p><Undo2 /><b>{left}</b>{T('belum siap')}</p></div>
    <div className="two"><div className="row"><span>{T('Tarikh keluar')}</span><DatePick must label={T('Tarikh keluar')} value={date} onChange={d => d && setDate(d)} /></div>
      {left > 0 && <Row label={T('Baki kerja masuk ke')}><select value={to ?? ''} onChange={e => setTo(+e.target.value || null)}>{rest.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="">{T('Tiada versi')}</option></select></Row>}</div>
    {late && <p className="err">{T('Tarikh keluar tidak boleh selepas hari ini')}</p>}
    <Text value={text} onChange={setText} />{!r.notes && <label className="check"><input type="checkbox" checked={codes} onChange={e => { const c = e.target.checked, old = draft(items, p.types, codes); setCodes(c); if (text === old) setText(draft(items, p.types, c)); else setText(c ? text : text.replace(/ \([A-Z][A-Z0-9]+-\d+\)$/gm, '')) }} />{T('Letak kod kerja dalam nota')}</label>}
    <SheetFoot><button className="btn" disabled={busy || late || !done}><Rocket size={17} />{T('Keluarkan')}</button></SheetFoot></form></Sheet>
}
function EditNotes({ p, r, items, onClose }: { p: any; r: Rel; items: any[]; onClose: () => void }) {
  const [t, setT] = useState(r.notes)
  return <Sheet title={T('Nota {0}', r.name)} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); if (await act('PATCH', `/projects/${p.id}/releases/${r.id}`, { notes: t }, T('Nota disimpan'))) onClose() }}><Text key={t === r.notes ? 0 : undefined} value={t} onChange={setT} /><SheetFoot back={<button type="button" className="btn ghost back" onClick={() => setT(draft(items, p.types))}>{T('Jana semula')}</button>}><button className="btn">{T('Simpan')}</button></SheetFoot></form></Sheet>
}
export function Releases({ p, items, open }: P) {
  const sp = new URLSearchParams(useSearch()), [path, go] = useLocation(), [form, setForm] = useState<any>(null), [ship, setShip] = useState<Rel | null>(null), w = p.can_write
  const show = (id: number | null) => { const q = new URLSearchParams(location.search); if (id) q.set('versi', String(id)); else q.delete('versi'); go(path + (q.size ? '?' + q : '')) }
  const mine = (r: Rel) => items.filter(i => i.release_id === r.id), all: Rel[] = p.releases, now = all.find(r => String(r.id) === sp.get('versi')), live = all.filter(r => !r.released_on).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || a.id - b.id), out = all.filter(r => r.released_on).sort((a, b) => b.released_on!.localeCompare(a.released_on!) || b.id - a.id)
  const drop = async (r: Rel) => { const n = mine(r).length; if (await ask(T('Padam versi {0}?', r.name), T('Padam'), n ? T('{0} kerja di dalamnya kekal, cuma tanpa versi.', n) : undefined) && await act('DELETE', `/projects/${p.id}/releases/${r.id}`, undefined, T('Versi dipadam'))) show(null) }
  const menu = (r: Rel) => <Menu className="icon" label={T('Pilihan {0}', r.name)} trigger={<MoreHorizontal />} items={[{ label: T('Ubah versi'), icon: <Pencil />, on: () => setForm({ r }) }, { label: T('Padam versi'), icon: <Trash2 />, red: true, on: () => drop(r) }]} />
  const sheets = <>{form && <Form p={p} {...form} onClose={() => setForm(null)} made={show} />}{ship && <Ship p={p} r={ship} items={mine(ship)} onClose={ok => { if (ok) show(ship.id); setShip(null) }} />}</>
  if (now) return <><One key={now.id} p={p} r={now} l={mine(now)} items={items} open={open} back={() => show(null)} ship={() => setShip(now)} menu={menu(now)} live={live} edit={() => setForm({ r: now })} />{sheets}</>
  return <div className="rl"><div className="tools"><p className="muted">{all.length > 0 && T('Kerja yang keluar bersama, tarikhnya, dan nota keluarannya.')}</p>{w && all.length > 0 && <button className="btn ghost" onClick={() => setForm({})}><Plus size={17} />{T('Versi baru')}</button>}</div>
    {!all.length && <Empty title={T('Belum ada versi')}><p>{T('Kumpulkan kerja yang akan keluar bersama, pantau kemajuannya, dan dapatkan nota keluaran secara automatik.')}</p>{w && <button className="btn" onClick={() => setForm({})}><Plus size={17} />{T('Versi baru')}</button>}</Empty>}
    {live.length > 0 && <ul className="rl-g">{live.map(r => { const l = mine(r), d = l.filter(i => i.category === 'done').length, ready = l.length > 0 && d === l.length; return <li key={r.id}><header><button className="rl-n" onClick={() => show(r.id)}><Tag size={20} />{r.name}</button>{w && menu(r)}</header>{r.about && <p>{r.about}</p>}<Bricks items={l} />
      <footer><When r={r} />{w && (l.length ? <button className={ready ? 'btn' : 'btn ghost'} disabled={!d} title={d ? undefined : T('Belum ada kerja yang siap dalam versi ini')} onClick={() => setShip(r)}><Rocket size={16} />{T('Keluarkan')}</button> : <button className="btn ghost" onClick={() => show(r.id)}><Plus size={16} />{T('Tambah kerja')}</button>)}</footer></li> })}</ul>}
    {out.length > 0 && <section className="rl-out"><h2>{T('Sudah keluar')}</h2><ul>{out.map(r => { const n = mine(r).length, bits = parse(r.notes).flatMap(b => 'li' in b ? b.li : 'p' in b ? [b.p] : []); return <li key={r.id}><button onClick={() => show(r.id)}><span className="rl-d"><b>{r.name}</b><small>{long(r.released_on!)}</small></span><span className="rl-b">{bits.slice(0, 3).join(', ') || r.about}</span><small>{T('{0} kerja', n)}</small></button></li> })}</ul></section>}
    {sheets}</div>
}
function One({ p, r, l, items, open, back, ship, menu, live, edit }: P & { r: Rel; l: any[]; back: () => void; ship: () => void; menu: any; live: Rel[]; edit: () => void }) {
  const [add, setAdd] = useState(false), [en, setEn] = useState(false), w = p.can_write, d = l.filter(i => i.category === 'done'), left = l.filter(i => i.category !== 'done'), pc = l.length ? Math.round(d.length / l.length * 100) : 0, title = `${p.name} ${r.name}`, gone = !!r.released_on
  const line = (i: any) => <Line key={i.id} i={i} p={p} open={open} extra={w && !gone && <select className="mini" aria-label={T('Versi {0}', i.code)} value={r.id} onChange={e => patchItem(i.id, { release_id: +e.target.value || null })}>{live.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="">{T('Tiada versi')}</option></select>} />
  const group = (h: string, x: any[], none: string) => <section className="sprint"><header><h2>{h} <small>{T('{0} kerja', x.length)}</small></h2></header><ul className="list">{x.map(line)}{!x.length && <li className="col-empty">{none}</li>}</ul></section>
  return <div className="rl"><div className="tools"><button className="btn ghost rl-back" onClick={back}><ArrowLeft size={17} />{T('Semua versi')}</button>{w && !gone && <div className="acts"><button className="btn ghost" onClick={() => setAdd(true)}><Plus size={17} />{T('Tambah kerja')}</button><button className="btn" disabled={!d.length} title={d.length ? undefined : T('Belum ada kerja yang siap dalam versi ini')} onClick={ship}><Rocket size={17} />{T('Keluarkan')}</button>{menu}</div>}</div>
    <section className="pt-top spr-top"><div>{gone ? <><b><Check size={44} strokeWidth={3} aria-hidden="true" /></b><span>{T('Sudah keluar')}</span></> : <><b>{pc}%</b><span>{T('siap')}</span></>}</div><div className="pt-m"><h2>{r.name}{r.about && <small>{r.about}</small>}</h2><Bricks items={l} /><p>{gone ? <span>{T('Keluar pada {0}', long(r.released_on!))}</span> : <When r={r} />}</p></div></section>
    {gone ? <div className="rl-two"><section className="rl-notes"><header><h2>{T('Nota keluaran')}</h2><div className="acts">{r.notes && <button className="btn ghost" onClick={() => copy(plain(title, r.notes))}><Copy size={16} />{T('Salin')}</button>}<Menu className="icon" label={T('Pilihan {0}', r.name)} trigger={<MoreHorizontal />} items={[...(r.notes ? [{ label: T('Salin sebagai Markdown'), icon: <Copy />, on: () => copy(`# ${title}\n\n${r.notes}`) }] : []), ...(w ? [{ label: T('Ubah nota'), icon: <Pencil />, on: () => setEn(true) }, { label: T('Ubah versi'), icon: <Tag />, on: edit }, { label: T('Buka semula versi'), icon: <Undo2 />, on: async () => { if (await ask(T('Buka semula {0}?', r.name), T('Buka semula'), T('Versi ini kembali ke senarai yang belum keluar. Notanya disimpan.'))) act('POST', `/projects/${p.id}/releases/${r.id}/reopen`, undefined, T('{0} dibuka semula', r.name)) } }] : [])]} /></div></header>{r.notes ? <Notes text={r.notes} /> : <p className="muted">{T('Nota masih kosong.')}</p>}</section>{group(T('Kerja dalam versi ini'), l, T('Belum ada kerja di sini'))}</div>
      : !l.length ? <Empty title={T('Versi ini masih kosong')}><p>{T('Pilih kerja yang akan keluar bersama versi ini.')}</p>{w && <button className="btn" onClick={() => setAdd(true)}><Plus size={17} />{T('Tambah kerja')}</button>}</Empty> : <>{left.length > 0 && group(T('Belum disiapkan'), left, '')}{group(T('Siap'), d, T('Belum ada yang siap'))}</>}
    {add && <Add p={p} r={r} items={items} onClose={() => setAdd(false)} />}{en && <EditNotes p={p} r={r} items={l} onClose={() => setEn(false)} />}</div>
}
