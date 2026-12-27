import { useState, type ReactNode } from 'react'
import { ArrowLeft, Ban, CalendarClock, CalendarPlus, CircleAlert, CircleCheckBig, Copy, FilePlus2, Flag, History, ListChecks, MessageSquareText, MoreHorizontal, OctagonAlert, Pencil, Plus, Send, Split, Trash2, UserRoundPlus, X, Zap } from 'lucide-react'
import { timed, type Act, type Auto, type Cond, type Event, type Who } from '../../shared/rules.ts'
import { PRIORITIES } from '../../shared/templates.ts'
import { act, ago, useGet } from './lib.ts'
import { ask, Menu, SheetFoot } from './controls.tsx'
import { Face, Loading, Problem, Row, Sheet } from './ui.tsx'
import { T, TS } from './i18n.ts'

type Draft = Omit<Auto, 'id' | 'enabled'>
const EV: [Event, string, any][] = [['created', T('Kerja baru dibuat'), FilePlus2], ['status', T('Status bertukar'), CircleCheckBig], ['subs', T('Semua subtask siap'), ListChecks], ['blocked', T('Kerja tersekat'), Ban], ['rejected', T('Kelulusan ditolak'), OctagonAlert], ['soon', T('Hampir tarikh siap'), CalendarClock], ['late', T('Kerja lewat'), CircleAlert]]
const DO: [Act['kind'], string, any][] = [['notify', T('Beritahu orang'), Send], ['create', T('Buat kerja lain'), FilePlus2], ['status', T('Tukar status'), CircleCheckBig], ['assign', T('Tugaskan kepada'), UserRoundPlus], ['priority', T('Tukar keutamaan'), Flag], ['due_in', T('Tetapkan tarikh siap'), CalendarPlus], ['comment', T('Tulis komen'), MessageSquareText]]
const ROLE: Record<string, string> = { assignee: T('Penerima tugas'), reporter: T('Pemohon'), lead: T('Ketua project') }
const NEW: Record<Act['kind'], Act> = { notify: { kind: 'notify', who: [], text: '' }, create: { kind: 'create', to: 'sub', title: '', who: null, days: null }, status: { kind: 'status', status_id: 0 }, assign: { kind: 'assign', who: 0 }, priority: { kind: 'priority', value: 2 }, due_in: { kind: 'due_in', days: 3 }, comment: { kind: 'comment', text: '' } }
const editors = (p: any) => p.people.filter((x: any) => x.role !== 'viewer')

function words(p: any, ps: any[]) {
  const st = (id: number | null) => p.statuses.find((s: any) => s.id === id)?.name ?? T('(dipadam)'), who = (w: Who) => typeof w === 'string' ? ROLE[w] : p.people.find((x: any) => x.id === w)?.name ?? T('(tiada akses)'), list = (l: string[]) => l.length > 3 ? T('{0} dan {1} lagi', l.slice(0, 2).join(', '), l.length - 2) : l.join(', ')
  const when = (r: Draft) => r.event === 'status' ? T('Status jadi {0}', st(r.status_id)) : r.event === 'soon' ? r.days ? T('{0} hari sebelum tarikh siap', r.days) : T('Pada tarikh siap') : r.event === 'late' ? T('Lewat {0} hari', r.days) : EV.find(e => e[0] === r.event)![1]
  const cond = (c: Cond) => { if (c.k === 'type') return T('Jenis: {0}', list(c.v)); if (c.k === 'priority') return T('Keutamaan: {0}', list(c.v.map(n => T(PRIORITIES[n])))); if (c.k === 'assignee') return T('Penerima: {0}', list(c.v.map(v => v === 'none' ? T('Belum ada') : who(v)))); const n = p.fields.find((f: any) => String(f.id) === c.id)?.name ?? T('(dipadam)'), v = typeof c.v === 'boolean' ? c.v ? T('Ya') : T('Tidak') : c.v; return c.op === 'set' ? T('{0} ada isi', n) : c.op === 'empty' ? T('{0} kosong', n) : `${n} ${c.op === 'gt' ? '>' : c.op === 'lt' ? '<' : '='} ${v}` }
  const doing = (a: Act) => a.kind === 'notify' ? T('Beritahu {0}', list(a.who.map(who))) : a.kind === 'assign' ? T('Tugaskan kepada {0}', who(a.who)) : a.kind === 'status' ? T('Tukar status ke {0}', st(a.status_id)) : a.kind === 'priority' ? T('Keutamaan jadi {0}', T(PRIORITIES[a.value])) : a.kind === 'due_in' ? T('Tarikh siap {0} hari lagi', a.days) : a.kind === 'comment' ? T('Tulis komen "{0}"', a.text) : a.to === 'sub' ? T('Buat subtask "{0}"', a.title) : a.to === p.id ? T('Buat kerja "{0}"', a.title) : T('Buat "{0}" dalam {1}', a.title, ps.find((x: any) => x.id === a.to)?.name ?? T('(tiada akses)'))
  return { when, cond, doing }
}
const icon = (l: [string, string, any][], k: string) => { const I = l.find(x => x[0] === k)![2]; return <I /> }

export function Rules({ p, base }: { p: any; base: string }) {
  const { data: rs, error } = useGet(`${base}/rules`), { data: ps = [] } = useGet('/projects', 60_000), [edit, setEdit] = useState<{ id?: number; d: Draft | null } | null>(null), [log, setLog] = useState<any>(null)
  if (error) return <Problem e={error} />; if (!rs) return <Loading />
  const say = words(p, ps), title = (r: any) => r.name || say.when(r)
  return <section className="au"><header className="au-top"><div><h2>Automation</h2><p className="muted">{T('Bila sesuatu berlaku, sistem buat langkah seterusnya.')}</p></div>{rs.length > 0 && <button className="btn" onClick={() => setEdit({ d: null })}><Plus size={18} />{T('Tambah automation')}</button>}</header>
    {!rs.length ? <Recipes p={p} ps={ps} pick={d => setEdit({ d })} /> : <ul className="au-list">{rs.map((r: any) => <li key={r.id} className={r.enabled ? '' : 'off'}><header><h3>{title(r)}</h3><input type="checkbox" role="switch" aria-label={T('Hidupkan {0}', title(r))} checked={r.enabled} onChange={e => act('PATCH', `${base}/rules/${r.id}`, { enabled: e.target.checked })} />
      <Menu className="icon" label={T('Pilihan {0}', title(r))} trigger={<MoreHorizontal />} items={[{ label: T('Ubah'), icon: <Pencil />, on: () => setEdit({ id: r.id, d: r }) }, { label: T('Buat salinan'), icon: <Copy />, on: () => setEdit({ d: { ...r, name: r.name && T('Salinan {0}', r.name).slice(0, 80) } }) }, { label: T('Rekod larian'), icon: <History />, on: () => setLog(r) }, { label: T('Padam'), icon: <Trash2 />, red: true, on: async () => { if (await ask(T('Padam automation ini?'), T('Padam'), title(r))) act('DELETE', `${base}/rules/${r.id}`) } }]} /></header>
      <Chain say={say} r={r} />
      <button className={'au-last' + (r.last_note ? ' bad' : '')} onClick={() => setLog(r)}>{r.last_note ? <><CircleAlert />{T('Kali terakhir tak lengkap: {0}', TS(r.last_note.split('\n')[0]))}</> : r.runs ? T('Berjalan {0} kali, terakhir {1}', r.runs, ago(r.last_at)) : T('Belum pernah berjalan')}</button></li>)}</ul>}
    {edit && <Editor p={p} ps={ps} base={base} id={edit.id} from={edit.d} onClose={() => setEdit(null)} />}{log && <Runs base={base} r={log} title={title(log)} onClose={() => setLog(null)} />}</section>
}
const Chain = ({ say, r }: { say: ReturnType<typeof words>; r: Draft }) => <div className="au-chain"><p className="au-w">{icon(EV, r.event)}<span>{say.when(r)}</span></p>{r.conds.length > 0 && <p className="au-if"><Split /><span>{r.conds.map(say.cond).join(', ')}</span></p>}{r.acts.map((a, n) => <p className="au-do" key={n}>{icon(DO, a.kind)}<span>{say.doing(a)}</span></p>)}</div>
function Runs({ base, r, title, onClose }: { base: string; r: any; title: string; onClose: () => void }) {
  const { data: l } = useGet(`${base}/rules/${r.id}/runs`)
  return <Sheet title={T('Rekod larian')} onClose={onClose}><p className="lead"><b>{title}</b></p>{!l ? <Loading /> : !l.length ? <p className="muted">{T('Belum pernah berjalan. Rekod muncul di sini bila ia berlaku pada satu kerja.')}</p> : <ul className="au-runs">{l.map((x: any) => <li key={x.id} className={x.note ? 'bad' : ''}>{x.note ? <CircleAlert /> : <CircleCheckBig />}<div><b>{x.title}</b><small>{x.code}</small>{x.note && x.note.split('\n').map((n: string) => <em key={n}>{TS(n)}</em>)}</div><small>{ago(x.at)}</small></li>)}</ul>}</Sheet>
}
function recipes(p: any): [string, string, Draft][] {
  const last = p.statuses.findLast((s: any) => s.category === 'done') ?? p.statuses.at(-1), first = p.statuses[0], money = p.fields.find((f: any) => f.kind === 'money' || f.kind === 'number'), b = { name: '', status_id: null, days: 0, conds: [] }
  return [
    [T('Bila siap, beritahu orang seterusnya'), T('Contoh: Finance terus tahu bila tuntutan siap disemak'), { ...b, event: 'status', status_id: last.id, acts: [NEW.notify] }],
    [T('Bila siap, buat kerja di project lain'), T('Contoh: design siap, Marketing dapat kerja baru'), { ...b, event: 'status', status_id: last.id, acts: [{ kind: 'create', to: 0, title: T('{tajuk}'), who: null, days: 3 }] }],
    [T('Senarai semak automatik'), T('Setiap kerja baru terus ada subtask'), { ...b, event: 'created', acts: [1, 2, 3].map(() => ({ ...NEW.create, title: '' }) as Act) }],
    [T('Kerja baru terus ada penerima'), T('Tugaskan dan tetapkan tarikh siap'), { ...b, event: 'created', conds: [{ k: 'assignee', v: ['none'] }], acts: [NEW.assign, NEW.due_in] }],
    [T('Tutup kerja bila semua subtask siap'), T('Status bertukar sendiri'), { ...b, event: 'subs', acts: [{ kind: 'status', status_id: last.id }] }],
    [T('Lewat 2 hari, naikkan keutamaan'), T('Dan beritahu penerima serta ketua'), { ...b, event: 'late', days: 2, acts: [{ kind: 'priority', value: 3 }, { kind: 'notify', who: ['assignee', 'lead'], text: '' }] }],
    [T('Bila ditolak, mula semula'), T('Status kembali ke awal dan pemohon diberitahu'), { ...b, event: 'rejected', acts: [{ kind: 'status', status_id: first.id }, { kind: 'notify', who: ['reporter'], text: '' }] }],
    ...(money ? [[T('{0} besar perlu perhatian', money.name), T('Beritahu orang bila nilainya melebihi had'), { ...b, event: 'created', conds: [{ k: 'field', id: String(money.id), op: 'gt', v: 1000 }], acts: [NEW.notify] }] as [string, string, Draft]] : []),
  ]
}
const Recipes = ({ p, pick }: { p: any; ps: any[]; pick: (d: Draft) => void }) => <div className="au-rec">{recipes(p).map(([t, s, d]) => <button key={t} type="button" onClick={() => pick({ ...d, name: t })}><span className="au-ic">{icon(EV, d.event)}<i />{d.acts.slice(0, 2).map((a, n) => <span key={n}>{icon(DO, a.kind)}</span>)}</span><b>{t}</b><small>{s}</small></button>)}
  <button type="button" onClick={() => pick({ name: '', event: 'created', status_id: null, days: 0, conds: [], acts: [] })}><span className="au-ic"><Plus /></span><b>{T('Mula dari kosong')}</b><small>{T('Pilih pencetus dan tindakan sendiri')}</small></button></div>

function Editor({ p, ps, base, id, from, onClose }: { p: any; ps: any[]; base: string; id?: number; from: Draft | null; onClose: () => void }) {
  const [f, setF] = useState<Draft | null>(from), [busy, setBusy] = useState(false)
  if (!f) return <Sheet title={T('Tambah automation')} onClose={onClose} wide><Recipes p={p} ps={ps} pick={setF} /></Sheet>
  const set = (x: Partial<Draft>) => setF({ ...f, ...x }), cond = (n: number, c: Cond | null) => set({ conds: c ? f.conds.map((x, k) => k === n ? c : x) : f.conds.filter((_, k) => k !== n) }), deed = (n: number, a: Act | null) => set({ acts: a ? f.acts.map((x, k) => k === n ? a : x) : f.acts.filter((_, k) => k !== n) })
  const whole = f.acts.length > 0 && f.acts.every(a => a.kind === 'notify' ? a.who.length : a.kind === 'assign' ? a.who : a.kind === 'status' ? a.status_id : a.kind === 'comment' ? a.text.trim() : a.kind === 'create' ? a.to && a.title.trim() : true) && f.conds.every(c => c.k === 'field' ? c.op === 'set' || c.op === 'empty' || c.v !== null && c.v !== '' : c.v.length)
  const save = async () => { setBusy(true); const { name, event, status_id, days, conds, acts } = f, r = await act(id ? 'PATCH' : 'POST', `${base}/rules${id ? '/' + id : ''}`, { name, event, status_id, days, conds, acts }, T('Automation disimpan')); setBusy(false); if (r) onClose() }
  const kinds: [string, string][] = [['type', T('Jenis')], ['priority', T('Keutamaan')], ['assignee', T('Penerima')], ...p.fields.map((x: any) => ['f' + x.id, x.name] as [string, string])]
  const fresh = (k: string): Cond => k === 'type' ? { k, v: [] } : k === 'priority' ? { k, v: [] } : k === 'assignee' ? { k, v: ['none'] } : { k: 'field', id: k.slice(1), op: ['number', 'money'].includes(p.fields.find((x: any) => 'f' + x.id === k).kind) ? 'gt' : 'is', v: p.fields.find((x: any) => 'f' + x.id === k).kind === 'checkbox' ? true : null }
  return <Sheet title={id ? T('Ubah automation') : T('Automation baru')} onClose={onClose}><form className="au-ed" onSubmit={e => { e.preventDefault(); if (whole) save() }}>
    <Row label={T('Nama')}><input maxLength={80} value={f.name} placeholder={T('Pilihan')} onChange={e => set({ name: e.target.value })} /></Row>
    <section className="au-step w"><h3><Zap />{T('Bila')}</h3><div className="au-ev" role="radiogroup" aria-label={T('Bila')}>{EV.map(([k, l, I]) => <button type="button" role="radio" key={k} aria-checked={f.event === k} onClick={() => set({ event: k, status_id: k === 'status' ? f.status_id ?? p.statuses.at(-1).id : null, days: k === 'late' ? Math.max(1, f.days) : f.days })}><I />{l}</button>)}</div>
      {f.event === 'status' && <Row label={T('Status baru')}><select value={f.status_id ?? ''} onChange={e => set({ status_id: +e.target.value })}>{p.statuses.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Row>}
      {timed(f.event) && <Row label={f.event === 'late' ? T('Selepas berapa hari lewat') : T('Berapa hari sebelumnya')} hint={T('Disemak setiap beberapa minit. Sekali sahaja bagi setiap tarikh siap.')}><input type="number" required min={f.event === 'late' ? 1 : 0} max={365} value={f.days} onChange={e => set({ days: +e.target.value })} /></Row>}</section>
    <section className="au-step i"><h3><Split />{T('Kalau')}<small>{f.conds.length > 1 ? T('Semua syarat mesti betul') : f.conds.length ? '' : T('Tiada syarat, jadi untuk semua kerja')}</small></h3>
      {f.conds.map((c, n) => <div className="au-row" key={n}><CondEdit p={p} c={c} set={x => cond(n, x)} /><button type="button" className="icon" aria-label={T('Buang syarat')} onClick={() => cond(n, null)}><X /></button></div>)}
      {f.conds.length < 5 && <Menu className="link" label={T('Tambah syarat')} trigger={<><Plus size={16} />{T('Tambah syarat')}</>} items={kinds.map(([k, l]) => ({ label: l, on: () => set({ conds: [...f.conds, fresh(k)] }) }))} />}</section>
    <section className="au-step d"><h3><CircleCheckBig />{T('Buat ini')}</h3>
      {f.acts.map((a, n) => <div className="au-row" key={n}><ActEdit p={p} ps={ps} a={a} set={x => deed(n, x)} not={f.event === 'status' ? f.status_id : null} /><button type="button" className="icon" aria-label={T('Buang tindakan')} onClick={() => deed(n, null)}><X /></button></div>)}
      {f.acts.length < 5 && <Menu className="link" label={T('Tambah tindakan')} trigger={<><Plus size={16} />{T('Tambah tindakan')}</>} items={DO.map(([k, l, I]) => ({ label: l, icon: <I />, on: () => set({ acts: [...f.acts, NEW[k]] }) }))} />}</section>
    <SheetFoot back={id ? undefined : <button type="button" className="btn ghost back" onClick={() => setF(null)}><ArrowLeft size={17} />{T('Contoh lain')}</button>}><button className="btn" disabled={busy || !whole}>{id ? T('Simpan') : T('Hidupkan')}</button></SheetFoot></form></Sheet>
}
const Many = ({ label, opts, v, set }: { label: string; opts: [any, ReactNode][]; v: any[]; set: (v: any[]) => void }) => <div className="bd-pick" role="group" aria-label={label}>{opts.map(([k, l]) => <button type="button" key={k} aria-pressed={v.includes(k)} onClick={() => set(v.includes(k) ? v.filter(x => x !== k) : [...v, k])}>{l}</button>)}</div>
function CondEdit({ p, c, set }: { p: any; c: Cond; set: (c: Cond) => void }) {
  if (c.k === 'type') return <div className="au-x"><b>{T('Jenis')}</b><Many label={T('Jenis')} opts={p.types.map((t: string) => [t, t])} v={c.v} set={v => set({ ...c, v })} /></div>
  if (c.k === 'priority') return <div className="au-x"><b>{T('Keutamaan')}</b><Many label={T('Keutamaan')} opts={PRIORITIES.map((x, n) => [n, T(x)])} v={c.v} set={v => set({ ...c, v })} /></div>
  if (c.k === 'assignee') return <div className="au-x"><b>{T('Penerima')}</b><People p={p} v={c.v} set={v => set({ ...c, v })} extra={[['none', T('Belum ada')]]} /></div>
  const f = p.fields.find((x: any) => String(x.id) === c.id); if (!f) return <div className="au-x"><b>{T('(dipadam)')}</b></div>
  const n = f.kind === 'number' || f.kind === 'money', ops: [any, string][] = f.kind === 'checkbox' ? [['is', T('ialah')]] : [...(n || f.kind === 'date' ? [['gt', f.kind === 'date' ? T('selepas') : T('lebih daripada')], ['lt', f.kind === 'date' ? T('sebelum') : T('kurang daripada')]] as [any, string][] : []), ['is', T('sama dengan')], ['set', T('ada isi')], ['empty', T('kosong')]]
  const val = (v: any) => set({ ...c, v })
  return <div className="au-x"><b>{f.name}</b><div className="au-f">{ops.length > 1 && <select aria-label={T('Perbandingan')} value={c.op} onChange={e => set({ ...c, op: e.target.value as any })}>{ops.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
    {c.op !== 'set' && c.op !== 'empty' && (f.kind === 'select' ? <select aria-label={f.name} value={String(c.v ?? '')} onChange={e => val(e.target.value || null)}><option value="">{T('Pilih')}</option>{f.options.map((o: string) => <option key={o}>{o}</option>)}</select> : f.kind === 'checkbox' ? <select aria-label={f.name} value={c.v ? '1' : ''} onChange={e => val(!!e.target.value)}><option value="1">{T('Ya')}</option><option value="">{T('Tidak')}</option></select> : <input aria-label={f.name} type={n ? 'number' : f.kind === 'date' ? 'date' : 'text'} step="any" value={String(c.v ?? '')} onChange={e => val(e.target.value === '' ? null : n ? +e.target.value : e.target.value)} />)}</div></div>
}
function People({ p, v, set, extra }: { p: any; v: any[]; set: (v: any[]) => void; extra: [any, string][] }) {
  const left = p.people.filter((x: any) => !v.includes(x.id))
  return <div className="bd-pick">{extra.map(([k, l]) => <button type="button" key={k} aria-pressed={v.includes(k)} onClick={() => set(v.includes(k) ? v.filter(x => x !== k) : [...v, k])}>{l}</button>)}{v.filter(x => typeof x === 'number').map(x => { const y = p.people.find((q: any) => q.id === x); return <button type="button" key={x} aria-pressed onClick={() => set(v.filter(q => q !== x))} title={T('Buang')}><Face name={y?.name ?? '?'} id={x} size={22} />{y?.name ?? T('(tiada akses)')}<X size={15} /></button> })}
    {left.length > 0 && <select className="au-add" aria-label={T('Tambah orang')} value="" onChange={e => set([...v, +e.target.value])}><option value="">{T('Tambah orang')}</option>{left.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div>
}
function ActEdit({ p, ps, a, set, not }: { p: any; ps: any[]; a: Act; set: (a: Act) => void; not: number | null }) {
  const [, name, I] = DO.find(d => d[0] === a.kind)!, other = a.kind === 'create' && typeof a.to === 'number' && a.to !== p.id && a.to ? a.to : null, { data: tp } = useGet(other ? `/projects/${other}` : null)
  const one = (l: any[], w: Who | null, on: (w: any) => void, blank: string) => <select value={w ?? ''} onChange={e => on(!e.target.value ? null : /^\d+$/.test(e.target.value) ? +e.target.value : e.target.value)}><option value="">{blank}</option>{Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}{l.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
  return <div className="au-x"><b><I />{name}</b>
    {a.kind === 'notify' ? <><People p={p} v={a.who} set={who => set({ ...a, who })} extra={Object.entries(ROLE)} /><input aria-label={T('Mesej')} maxLength={200} placeholder={T('Mesej, contoh: Sedia untuk dibayar')} value={a.text} onChange={e => set({ ...a, text: e.target.value })} /></>
      : a.kind === 'assign' ? one(editors(p), a.who || null, w => set({ ...a, who: w ?? 0 }), T('Pilih'))
        : a.kind === 'status' ? <select aria-label={name} value={a.status_id || ''} onChange={e => set({ ...a, status_id: +e.target.value })}><option value="">{T('Pilih')}</option>{p.statuses.filter((s: any) => s.id !== not).map((s: any) => <option key={s.id} value={s.id}>{s.name}{s.needs_approval ? ` (${T('perlu kelulusan')})` : ''}</option>)}</select>
          : a.kind === 'priority' ? <select aria-label={name} value={a.value} onChange={e => set({ ...a, value: +e.target.value })}>{PRIORITIES.map((x, n) => <option key={x} value={n}>{T(x)}</option>)}</select>
            : a.kind === 'due_in' ? <span className="au-days"><input aria-label={T('Berapa hari lagi')} type="number" required min={0} max={365} value={a.days} onChange={e => set({ ...a, days: +e.target.value })} />{T('hari selepas itu')}</span>
              : a.kind === 'comment' ? <textarea aria-label={name} rows={2} maxLength={2000} value={a.text} onChange={e => set({ ...a, text: e.target.value })} />
                : <><select aria-label={T('Di mana')} value={a.to || ''} onChange={e => set({ ...a, to: e.target.value === 'sub' ? 'sub' : +e.target.value, who: null })}><option value="">{T('Pilih project')}</option><option value="sub">{T('Subtask kerja ini')}</option><option value={p.id}>{T('Project ini')}</option>{ps.filter((x: any) => !x.archived && x.id !== p.id).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                  <input aria-label={T('Tajuk')} maxLength={300} placeholder={T('Tajuk kerja baru')} value={a.title} onChange={e => set({ ...a, title: e.target.value })} /><div className="two"><Row label={T('Penerima')}>{one(editors(other ? tp ?? { people: [] } : p), a.who, who => set({ ...a, who }), T('Belum ada'))}</Row><Row label={T('Siap dalam (hari)')}><input type="number" min={0} max={365} placeholder={T('Tiada')} value={a.days ?? ''} onChange={e => set({ ...a, days: e.target.value === '' ? null : +e.target.value })} /></Row></div></>}
    {(a.kind === 'comment' || a.kind === 'create' && a.to !== 'sub') && <small>{T('Guna {tajuk}, {kod} atau {penerima} untuk maklumat kerja asal.')}</small>}</div>
}
