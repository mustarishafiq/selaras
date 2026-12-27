import { lang, setLang, chosen, T, TS, TT } from './i18n.ts'
import { useEffect, useState } from 'react'
import { Link } from 'wouter'
import { Bell, BellOff, FileText, Trash2, Check, X, Ban, Plus } from 'lucide-react'
import { PRIORITIES } from '../../shared/templates.ts'
import { act, ago, me, patchItem, toast, useGet, short } from './lib.ts'
import { can, LockBtn } from './lock.tsx'
import { RepeatRow } from './repeat.tsx'
import { EstimateInput, ItemTime, timed } from './time.tsx'
import { Files, PickFiles, upload } from './files.tsx'
import { Reach, Seen } from './guest.tsx'
import { Dev } from './repo.tsx'
import { ask, DatePick, SheetFoot } from './controls.tsx'
import { AssigneePick, DuePick, Face, FieldInput, Loading, Problem, Row, Sheet, StatusPill } from './ui.tsx'

export function ApprovalBox({ id, text, onDone }: { id: number; text: string; onDone?: () => void }) {
  const [no, setNo] = useState(false), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const go = async (approve: boolean) => { setBusy(true); if (await act('POST', `/approvals/${id}/decide`, { approve, note }, approve ? T('Diluluskan') : T('Ditolak'))) onDone?.(); setBusy(false) }
  return <div className="approve"><p>{text}</p>{no ? <form onSubmit={e => { e.preventDefault(); go(false) }}><input autoFocus aria-label={T('Sebab ditolak')} placeholder={T('Sebab ditolak')} value={note} onChange={e => setNote(e.target.value)} /><button className="btn danger" disabled={busy || !note.trim()}>{T('Tolak')}</button><button type="button" className="btn ghost" onClick={() => setNo(false)}>{T('Batal')}</button></form>
    : <div className="acts"><button className="btn" disabled={busy} onClick={() => go(true)}><Check size={17} />{T('Luluskan')}</button><button className="btn ghost" onClick={() => setNo(true)}><X size={17} />{T('Tolak')}</button></div>}</div>
}
export function ItemSheet({ id, onClose, open }: { id: number; onClose: () => void; open: (id: number) => void }) {
  const { data: i, error } = useGet(`/items/${id}`), { data: p } = useGet(i ? `/projects/${i.project_id}` : null)
  const [title, setTitle] = useState(''), [desc, setDesc] = useState(''), [text, setText] = useState(''), [open2, setOpen2] = useState(false), [sub, setSub] = useState(''), [tab, setTab] = useState('c'), [block, setBlock] = useState<string | null>(null)
  useEffect(() => { if (i) setTitle(i.title) }, [i?.title, i?.id]); useEffect(() => { if (i) setDesc(i.description) }, [i?.description, i?.id])
  if (error) return <Sheet title={T('Kerja')} onClose={onClose}><Problem e={error} /></Sheet>
  if (!i || !p) return <Sheet title={T('Memuatkan')} onClose={onClose} wide><Loading /></Sheet>
  const w = p.can_write, gst = me().guest, out = gst || (p.guests > 0 && open2), at = /(?:^|\s)@([^\s@]*)$/.exec(text), hits = at ? p.people.filter((x: any) => x.name.toLowerCase().includes(at[1].toLowerCase())).slice(0, 5) : []
  const send = async () => { const mentions = p.people.filter((x: any) => text.includes('@' + x.name)).map((x: any) => x.id); if (await act('POST', `/items/${id}/comments`, { body: text, mentions, shared: out })) setText('') }
  return <Sheet wide onClose={onClose} title={<><span className="code" style={{ color: i.color }}>{i.code}</span> {i.project_name}</>}>
    <div className={w ? "item" : "item view"}>
      <div className="item-main">
        <textarea className="title-in" rows={1} aria-label={T('Tajuk')} readOnly={!w} value={title} onChange={e => setTitle(e.target.value.replace(/\n/g, ' '))} onBlur={() => title.trim() ? title !== i.title && patchItem(id, { title }) : setTitle(i.title)} />
        <div className="quick"><StatusPill item={i} p={p} /><AssigneePick item={i} p={p} label /><DuePick item={i} write={w} /></div>
        {i.approval && (i.approval.can_decide ? <ApprovalBox id={i.approval.id} text={T('{0} minta kelulusan untuk {1}.', i.approval.requested_name ?? T('Seseorang'), i.approval.status_name)} /> : <div className="approve"><p>{T('Menunggu kelulusan untuk')} {i.approval.status_name}.</p></div>)}
        {i.blocked && <div className="blockbox"><Ban size={18} /><p>{i.blocked}</p>{w && <button className="btn ghost" onClick={() => patchItem(id, { blocked: null })}>{T('Dah selesai')}</button>}</div>}
        <textarea className="desc" aria-label={T('Penerangan')} placeholder={w ? T('Tambah penerangan') : T('Tiada penerangan')} readOnly={!w} value={desc} onChange={e => setDesc(e.target.value)} onBlur={() => desc !== i.description && patchItem(id, { description: desc })} />
        {p.modules.includes('time') && !can('time') && w && <section className="lk-row"><h3>{T('Masa')}</h3><LockBtn m="time" /></section>}{timed(p) && <ItemTime key={i.id} i={i} p={p} />}
        <Files i={i} write={w || gst} manage={p.can_manage} share={w && p.guests > 0} />
        {i.docs.length > 0 && <section className="dc-in"><h3>{T('Disebut dalam dokumen')}</h3>{i.docs.map((d: any) => <Link key={d.id} href={`/p/${i.project_id}/docs?h=${d.id}`} onClick={onClose}><FileText size={17} />{d.title || T('Tanpa tajuk')}</Link>)}</section>}
        <Dev key={'d' + i.id} i={i} p={p} />
        {(w || i.before.length > 0 || i.after.length > 0) && <section><h3>{T('Pautan kerja')}</h3>{([[T('Mula selepas'), i.before, true], [T('Diikuti oleh'), i.after, false]] as const).map(([l, list, pre]) => list.length > 0 && <div className="links" key={l}><span>{l}</span><ul>{list.map((k: any) => <li key={k.id}><button className="link" onClick={() => open(k.id)}><b>{k.code}</b> {k.title}</button><span className={`pill st-${k.category}`}>{k.status_name}</span>{w && <button className="icon" aria-label={T('Buang pautan {0}', k.code)} onClick={() => act('POST', '/links/remove', { pairs: [pre ? [k.id, id] : [id, k.id]] })}><X size={17} /></button>}</li>)}</ul></div>)}
          {w && <LinkAdd i={i} />}</section>}
        {!i.parent_id && (w || i.children.length > 0) && <section><h3>Subtask {i.kids > 0 && <small>{T('{0} daripada {1} siap', i.kids_done, i.kids)}</small>}</h3>
          <ul className="subs">{i.children.map((k: any) => <li key={k.id}><button className="link" onClick={() => open(k.id)}>{k.title}</button><StatusPill item={k} p={p} /><AssigneePick item={k} p={p} /></li>)}</ul>
          {w && <form className="add" onSubmit={async e => { e.preventDefault(); if (sub.trim() && await act('POST', `/projects/${p.id}/items`, { title: sub, parent_id: id, sprint_id: i.sprint_id, release_id: p.releases.some((r: any) => r.id === i.release_id && !r.released_on) ? i.release_id : null })) setSub('') }}><Plus size={17} /><input aria-label={T('Subtask baru')} placeholder={T('Tambah subtask')} value={sub} onChange={e => setSub(e.target.value)} /></form>}</section>}
        <section><div className="seg" role="tablist">{[['c', T('Komen {0}', i.comments.length || '')], ...(gst ? [] : [['a', T('Sejarah')]])].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
          {tab === 'c' ? <>{!w && !gst && !i.comments.length && <p className="muted">{T('Belum ada komen.')}</p>}<ul className="talk">{i.comments.map((k: any) => <li key={k.id}><Face name={k.name ?? 'Automation'} id={k.user_id} /><div><b>{k.name ?? 'Automation'}</b> <small>{ago(k.created_at)}</small>{p.guests > 0 && k.shared && <Seen />}<p>{k.body}</p></div></li>)}</ul>
            {(w || gst) && <form className={out && !gst ? 'say out' : 'say'} onSubmit={e => { e.preventDefault(); send() }}>{hits.length > 0 && <div className="hits">{hits.map((x: any) => <button type="button" key={x.id} onClick={() => setText(text.replace(/@([^\s@]*)$/, `@${x.name} `))}><Face name={x.name} id={x.id} size={24} />{x.name}</button>)}</div>}<textarea rows={2} aria-label={T('Komen')} placeholder={gst ? T('Tulis komen kepada team') : p.guests > 0 ? out ? T('Tetamu akan nampak komen ini') : T('Nota untuk team sahaja') : T('Tulis komen, guna @ untuk mention')} value={text} onChange={e => setText(e.target.value)} /><div className="say-end">{p.guests > 0 && <Reach on={open2} set={setOpen2} />}<button className="btn" disabled={!text.trim()}>{T('Hantar')}</button></div></form>}</>
            : <ul className="hist">{i.activity.map((k: any) => <li key={k.id}><b>{k.name ?? T('Sistem')}</b> {TS(k.text)} <small>{ago(k.created_at)}</small></li>)}</ul>}</section>
      </div>
      <aside className="item-side">
        <Row label={T('Jenis')}><select disabled={!w} value={i.type} onChange={e => patchItem(id, { type: e.target.value })}>{[...new Set([i.type, ...p.types])].map((t: any) => <option key={t}>{t}</option>)}</select></Row>
        <Row label={T('Keutamaan')}><select disabled={!w} value={i.priority} onChange={e => patchItem(id, { priority: +e.target.value })}>{PRIORITIES.map((x, n) => <option key={x} value={n}>{T(x)}</option>)}</select></Row>
        <Row label={T('Tarikh mula')}><DatePick disabled={!w} label={T('Tarikh mula')} value={i.start_date ?? null} onChange={d => patchItem(id, { start_date: d })} /></Row>
        {!i.parent_id && (can('repeat') ? <RepeatRow i={i} p={p} /> : w && <div className="row"><span>{T('Ulang')}</span><LockBtn m="repeat" /></div>)}
        {timed(p) && <div className="row"><span>{T('Anggaran')}</span><EstimateInput value={i.estimate} disabled={!w} onChange={n => patchItem(id, { estimate: n })} /></div>}
        {p.modules.includes('sprint') && <><Row label="Sprint"><select disabled={!w} value={i.sprint_id ?? ''} onChange={e => patchItem(id, { sprint_id: +e.target.value || null })}><option value="">Backlog</option>{p.sprints.filter((s: any) => s.state !== 'closed' || s.id === i.sprint_id).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Row>
          <div className="row"><span>Story point</span><FieldInput f={{ name: 'Story point', kind: 'number', hint: T('Kosong') }} disabled={!w} value={i.points} onChange={v => patchItem(id, { points: v })} /></div></>}
        {p.modules.includes('release') && !can('release') && w && <div className="row"><span>{T('Versi')}</span><LockBtn m="release" /></div>}{p.modules.includes('release') && can('release') && (() => { const now = p.releases.find((r: any) => r.id === i.release_id), l = p.releases.filter((r: any) => !r.released_on || r === now); return (l.length > 0 || w) && <Row label={T('Versi')} hint={now?.released_on ? T('Sudah keluar pada {0}', short(now.released_on)) : undefined}><select disabled={!w || !!now?.released_on} value={i.release_id ?? ''} onChange={e => patchItem(id, { release_id: +e.target.value || null })}><option value="">{T('Tiada versi')}</option>{l.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Row> })()}
        {p.fields.map((f: any) => <div className="row" key={f.id}><span>{f.name}{f.required && ' *'}</span><FieldInput f={{ ...f, hint: T('Kosong') }} disabled={!w} value={i.vals[f.id]} onChange={v => patchItem(id, { vals: { [f.id]: v } })} /></div>)}
        <div className="row"><span>Label</span><FieldInput f={{ name: T('Label, asingkan dengan koma'), kind: 'text', hint: T('Kosong') }} disabled={!w} value={i.labels.join(', ')} onChange={v => patchItem(id, { labels: String(v ?? '').split(',').map(s => s.trim()).filter(Boolean) })} /></div>
        <p className="by">{T('Dibuat oleh {0}, {1}', i.reporter_name ?? T('ahli lama'), ago(i.created_at))}</p>
        <div className="side-acts">
          {w && !i.blocked && (block === null ? <button className="btn ghost" onClick={() => setBlock('')}><Ban size={16} />{T('Tanda tersekat')}</button> : <form onSubmit={async e => { e.preventDefault(); if (block.trim()) { await patchItem(id, { blocked: block }); setBlock(null) } }}><input autoFocus aria-label={T('Sebab tersekat')} placeholder={T('Apa yang menyekat?')} value={block} onChange={e => setBlock(e.target.value)} /><button className="btn" disabled={!block.trim()}>{T('Simpan')}</button></form>)}
          {!gst && <button className="btn ghost" onClick={() => act('POST', `/items/${id}/follow`, { on: !i.following })}>{i.following ? <><BellOff size={16} />{T('Berhenti ikut')}</> : <><Bell size={16} />{T('Ikut')}</>}</button>}
          {w && (p.can_manage || i.reporter_id === me().id) && <button className="btn plain red" onClick={async () => { if (await ask(T('Padam {0}?', i.code), T('Padam'), T('Komen, fail dan subtask turut dipadam. Ini tak boleh dibatalkan.'))) { try { await fetch(`/api/items/${id}`, { method: 'DELETE' }).then(async r => { if (!r.ok) throw new Error((await r.json()).error) }); onClose(); toast(T('Dipadam')); await act('GET', '/me') } catch (e: any) { toast(TS(e.message), true) } } }}><Trash2 size={16} />{T('Padam')}</button>}
        </div>
      </aside>
    </div>
  </Sheet>
}
function LinkAdd({ i }: { i: any }) {
  const { data = [] } = useGet(`/projects/${i.project_id}/items`), used = new Set([i.id, ...i.before.map((x: any) => x.id), ...i.after.map((x: any) => x.id)]), can = data.filter((x: any) => x.category !== 'done' && !used.has(x.id))
  return can.length ? <select className="link-add" aria-label={T('Tambah pautan')} value="" onChange={async e => { const r = await act('POST', '/links', { ids: [+e.target.value, i.id] }); if (r?.moved.length) toast(T('{0} kerja selepasnya turut bergerak', r.moved.length)) }}><option value="">{T('Pilih kerja yang mesti siap dahulu')}</option>{can.map((x: any) => <option key={x.id} value={x.id}>{x.code} {x.title}</option>)}</select> : null
}
export function NewItem({ onClose, pid, start }: { onClose: () => void; pid?: number; start?: { title: string; description: string } }) {
  const { data: ps } = useGet('/projects'), can = (ps ?? []).filter((x: any) => !x.archived)
  const [sel, setSel] = useState<number | null>(pid ?? (Number(localStorage.getItem('last')) || null)), cur = can.find((x: any) => x.id === sel) ? sel : can[0]?.id
  const { data: p } = useGet(cur ? `/projects/${cur}` : null)
  const [title, setTitle] = useState(start?.title ?? ''), [note, setNote] = useState(start?.description ?? ''), [who, setWho] = useState(''), [d, setD] = useState(''), [type, setType] = useState(''), [vals, setVals] = useState<Record<string, any>>({}), [busy, setBusy] = useState(false), [fs, setFs] = useState<File[]>([])
  const req = p?.fields.filter((f: any) => f.required) ?? []
  if (ps && !can.length) return <Sheet title={T('Kerja baru')} onClose={onClose}><p>{T('Buat project dahulu, kemudian tambah kerja di dalamnya.')}</p></Sheet>
  return <Sheet title={T('{0} baru', p?.item_name ?? T('Kerja'))} onClose={onClose}><form className="stack" onSubmit={async e => {
    e.preventDefault(); setBusy(true)
    const r = await act('POST', `/projects/${cur}/items`, { title, ...(note.trim() ? { description: note } : {}), assignee_id: +who || null, due_date: d || null, ...(p.types.includes(type) ? { type } : {}), vals: Object.fromEntries(Object.entries(vals).filter(([k]) => p.fields.some((f: any) => String(f.id) === k))) })
    if (r && fs.length) await upload(r.id, fs)
    setBusy(false); if (r) { localStorage.setItem('last', String(cur)); toast(T('{0} ditambah', r.code)); onClose() }
  }}>
    <Row label={T('Tajuk')}><input autoFocus required maxLength={300} value={title} onChange={e => setTitle(e.target.value)} placeholder={T('Apa yang perlu dibuat?')} /></Row>
    {start?.description && <Row label={T('Penerangan')}><textarea rows={4} value={note} onChange={e => setNote(e.target.value)} /></Row>}
    <Row label={T('Project')}><select value={cur ?? ''} onChange={e => { setSel(+e.target.value); setWho('') }}>{can.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Row>
    <div className="two"><Row label={T('Tugaskan kepada')}><select value={who} onChange={e => setWho(e.target.value)}><option value="">{T('Belum pasti')}</option>{p?.people.filter((x: any) => x.role !== 'viewer').map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Row><Row label={T('Tarikh siap')}><DatePick label={T('Tarikh siap')} value={d || null} onChange={x => setD(x ?? '')} /></Row></div>
    {p?.types.length > 1 && <Row label={T('Jenis')}><select value={type || p.types[0]} onChange={e => setType(e.target.value)}>{p.types.map((t: string) => <option key={t}>{t}</option>)}</select></Row>}
    {req.map((f: any) => <div className="row" key={f.id}><span>{f.name} *</span><FieldInput f={f} value={vals[f.id]} onChange={v => setVals(s => ({ ...s, [f.id]: v }))} /></div>)}
    <PickFiles files={fs} set={setFs} />
    <SheetFoot><button className="btn" disabled={busy || !title.trim() || !p}>{T('Tambah')}</button></SheetFoot></form></Sheet>
}
