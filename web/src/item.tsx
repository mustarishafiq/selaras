import { useEffect, useState } from 'react'
import { Bell, BellOff, Trash2, Check, X, Ban, Plus } from 'lucide-react'
import { PRIORITIES } from '../../shared/templates.ts'
import { act, ago, me, patchItem, toast, useGet } from './lib.ts'
import { AssigneePick, DuePick, Face, FieldInput, Loading, Problem, Row, Sheet, StatusPill } from './ui.tsx'

export function ApprovalBox({ id, text, onDone }: { id: number; text: string; onDone?: () => void }) {
  const [no, setNo] = useState(false), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const go = async (approve: boolean) => { setBusy(true); if (await act('POST', `/approvals/${id}/decide`, { approve, note }, approve ? 'Diluluskan' : 'Ditolak')) onDone?.(); setBusy(false) }
  return <div className="approve"><p>{text}</p>{no ? <form onSubmit={e => { e.preventDefault(); go(false) }}><input autoFocus aria-label="Sebab ditolak" placeholder="Sebab ditolak" value={note} onChange={e => setNote(e.target.value)} /><button className="btn danger" disabled={busy || !note.trim()}>Tolak</button><button type="button" className="btn ghost" onClick={() => setNo(false)}>Batal</button></form>
    : <div className="acts"><button className="btn" disabled={busy} onClick={() => go(true)}><Check size={17} />Luluskan</button><button className="btn ghost" onClick={() => setNo(true)}><X size={17} />Tolak</button></div>}</div>
}
export function ItemSheet({ id, onClose, open }: { id: number; onClose: () => void; open: (id: number) => void }) {
  const { data: i, error } = useGet(`/items/${id}`), { data: p } = useGet(i ? `/projects/${i.project_id}` : null)
  const [title, setTitle] = useState(''), [desc, setDesc] = useState(''), [text, setText] = useState(''), [sub, setSub] = useState(''), [tab, setTab] = useState('c'), [block, setBlock] = useState<string | null>(null)
  useEffect(() => { if (i) setTitle(i.title) }, [i?.title, i?.id]); useEffect(() => { if (i) setDesc(i.description) }, [i?.description, i?.id])
  if (error) return <Sheet title="Kerja" onClose={onClose}><Problem e={error} /></Sheet>
  if (!i || !p) return <Sheet title="Memuatkan" onClose={onClose} wide><Loading /></Sheet>
  const w = p.can_write, at = /(?:^|\s)@([^\s@]*)$/.exec(text), hits = at ? p.people.filter((x: any) => x.name.toLowerCase().includes(at[1].toLowerCase())).slice(0, 5) : []
  const send = async () => { const mentions = p.people.filter((x: any) => text.includes('@' + x.name)).map((x: any) => x.id); if (await act('POST', `/items/${id}/comments`, { body: text, mentions })) setText('') }
  return <Sheet wide onClose={onClose} title={<><span className="code" style={{ color: i.color }}>{i.code}</span> {i.project_name}</>}>
    <div className="item">
      <div className="item-main">
        <textarea className="title-in" rows={1} aria-label="Tajuk" readOnly={!w} value={title} onChange={e => setTitle(e.target.value.replace(/\n/g, ' '))} onBlur={() => title.trim() ? title !== i.title && patchItem(id, { title }) : setTitle(i.title)} />
        <div className="quick"><StatusPill item={i} p={p} /><AssigneePick item={i} p={p} label /><DuePick item={i} write={w} /></div>
        {i.approval && (i.approval.can_decide ? <ApprovalBox id={i.approval.id} text={`${i.approval.requested_name ?? 'Seseorang'} minta kelulusan untuk ${i.approval.status_name}.`} /> : <div className="approve"><p>Menunggu kelulusan untuk {i.approval.status_name}.</p></div>)}
        {i.blocked && <div className="blockbox"><Ban size={18} /><p>{i.blocked}</p>{w && <button className="btn ghost" onClick={() => patchItem(id, { blocked: null })}>Dah selesai</button>}</div>}
        <textarea className="desc" aria-label="Penerangan" placeholder={w ? 'Tambah penerangan' : 'Tiada penerangan'} readOnly={!w} value={desc} onChange={e => setDesc(e.target.value)} onBlur={() => desc !== i.description && patchItem(id, { description: desc })} />
        {!i.parent_id && <section><h3>Subtask {i.kids > 0 && <small>{i.kids_done} daripada {i.kids} siap</small>}</h3>
          <ul className="subs">{i.children.map((k: any) => <li key={k.id}><button className="link" onClick={() => open(k.id)}>{k.title}</button><StatusPill item={k} p={p} /><AssigneePick item={k} p={p} /></li>)}</ul>
          {w && <form className="add" onSubmit={async e => { e.preventDefault(); if (sub.trim() && await act('POST', `/projects/${p.id}/items`, { title: sub, parent_id: id, sprint_id: i.sprint_id })) setSub('') }}><Plus size={17} /><input aria-label="Subtask baru" placeholder="Tambah subtask" value={sub} onChange={e => setSub(e.target.value)} /></form>}</section>}
        <section><div className="seg" role="tablist">{[['c', `Komen ${i.comments.length || ''}`], ['a', 'Sejarah']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
          {tab === 'c' ? <><ul className="talk">{i.comments.map((k: any) => <li key={k.id}><Face name={k.name ?? 'Automation'} id={k.user_id} /><div><b>{k.name ?? 'Automation'}</b> <small>{ago(k.created_at)}</small><p>{k.body}</p></div></li>)}</ul>
            {w && <form className="say" onSubmit={e => { e.preventDefault(); send() }}>{hits.length > 0 && <div className="hits">{hits.map((x: any) => <button type="button" key={x.id} onClick={() => setText(text.replace(/@([^\s@]*)$/, `@${x.name} `))}><Face name={x.name} id={x.id} size={24} />{x.name}</button>)}</div>}<textarea rows={2} aria-label="Komen" placeholder="Tulis komen, guna @ untuk mention" value={text} onChange={e => setText(e.target.value)} /><button className="btn" disabled={!text.trim()}>Hantar</button></form>}</>
            : <ul className="hist">{i.activity.map((k: any) => <li key={k.id}><b>{k.name ?? 'Sistem'}</b> {k.text} <small>{ago(k.created_at)}</small></li>)}</ul>}</section>
      </div>
      <aside className="item-side">
        <Row label="Jenis"><select disabled={!w} value={i.type} onChange={e => patchItem(id, { type: e.target.value })}>{[...new Set([i.type, ...p.types])].map((t: any) => <option key={t}>{t}</option>)}</select></Row>
        <Row label="Keutamaan"><select disabled={!w} value={i.priority} onChange={e => patchItem(id, { priority: +e.target.value })}>{PRIORITIES.map((x, n) => <option key={x} value={n}>{x}</option>)}</select></Row>
        <Row label="Tarikh mula"><input type="date" disabled={!w} value={i.start_date ?? ''} onChange={e => patchItem(id, { start_date: e.target.value || null })} /></Row>
        {p.modules.includes('sprint') && <><Row label="Sprint"><select disabled={!w} value={i.sprint_id ?? ''} onChange={e => patchItem(id, { sprint_id: +e.target.value || null })}><option value="">Backlog</option>{p.sprints.filter((s: any) => s.state !== 'closed' || s.id === i.sprint_id).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Row>
          <div className="row"><span>Story point</span><FieldInput f={{ name: 'Story point', kind: 'number' }} disabled={!w} value={i.points} onChange={v => patchItem(id, { points: v })} /></div></>}
        {p.fields.map((f: any) => <div className="row" key={f.id}><span>{f.name}{f.required && ' *'}</span><FieldInput f={f} disabled={!w} value={i.vals[f.id]} onChange={v => patchItem(id, { vals: { [f.id]: v } })} /></div>)}
        <div className="row"><span>Label</span><FieldInput f={{ name: 'Label, asingkan dengan koma', kind: 'text' }} disabled={!w} value={i.labels.join(', ')} onChange={v => patchItem(id, { labels: String(v ?? '').split(',').map(s => s.trim()).filter(Boolean) })} /></div>
        <p className="by">Dibuat oleh {i.reporter_name ?? 'ahli lama'}, {ago(i.created_at)}</p>
        <div className="side-acts">
          {w && !i.blocked && (block === null ? <button className="btn ghost" onClick={() => setBlock('')}><Ban size={16} />Tanda tersekat</button> : <form onSubmit={async e => { e.preventDefault(); if (block.trim()) { await patchItem(id, { blocked: block }); setBlock(null) } }}><input autoFocus aria-label="Sebab tersekat" placeholder="Apa yang menyekat?" value={block} onChange={e => setBlock(e.target.value)} /><button className="btn" disabled={!block.trim()}>Simpan</button></form>)}
          <button className="btn ghost" onClick={() => act('POST', `/items/${id}/follow`, { on: !i.following })}>{i.following ? <><BellOff size={16} />Berhenti ikut</> : <><Bell size={16} />Ikut</>}</button>
          {w && (p.can_manage || i.reporter_id === me().id) && <button className="btn ghost red" onClick={async () => { if (confirm(`Padam ${i.code}? Komen dan subtask turut dipadam.`)) { try { await fetch(`/api/items/${id}`, { method: 'DELETE' }).then(async r => { if (!r.ok) throw new Error((await r.json()).error) }); onClose(); toast('Dipadam'); await act('GET', '/me') } catch (e: any) { toast(e.message, true) } } }}><Trash2 size={16} />Padam</button>}
        </div>
      </aside>
    </div>
  </Sheet>
}
export function NewItem({ onClose, pid }: { onClose: () => void; pid?: number }) {
  const { data: ps } = useGet('/projects'), can = (ps ?? []).filter((x: any) => !x.archived)
  const [sel, setSel] = useState<number | null>(pid ?? (Number(localStorage.getItem('last')) || null)), cur = can.find((x: any) => x.id === sel) ? sel : can[0]?.id
  const { data: p } = useGet(cur ? `/projects/${cur}` : null)
  const [title, setTitle] = useState(''), [who, setWho] = useState(''), [d, setD] = useState(''), [type, setType] = useState(''), [vals, setVals] = useState<Record<string, any>>({}), [busy, setBusy] = useState(false)
  const req = p?.fields.filter((f: any) => f.required) ?? []
  if (ps && !can.length) return <Sheet title="Kerja baru" onClose={onClose}><p>Buat project dahulu, kemudian tambah kerja di dalamnya.</p></Sheet>
  return <Sheet title={`${p?.item_name ?? 'Kerja'} baru`} onClose={onClose}><form className="stack" onSubmit={async e => {
    e.preventDefault(); setBusy(true)
    const r = await act('POST', `/projects/${cur}/items`, { title, assignee_id: +who || null, due_date: d || null, ...(p.types.includes(type) ? { type } : {}), vals: Object.fromEntries(Object.entries(vals).filter(([k]) => p.fields.some((f: any) => String(f.id) === k))) })
    setBusy(false); if (r) { localStorage.setItem('last', String(cur)); toast(`${r.code} ditambah`); onClose() }
  }}>
    <Row label="Tajuk"><input autoFocus required maxLength={300} value={title} onChange={e => setTitle(e.target.value)} placeholder="Apa yang perlu dibuat?" /></Row>
    <Row label="Project"><select value={cur ?? ''} onChange={e => { setSel(+e.target.value); setWho('') }}>{can.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Row>
    <div className="two"><Row label="Tugaskan kepada"><select value={who} onChange={e => setWho(e.target.value)}><option value="">Belum pasti</option>{p?.people.filter((x: any) => x.role !== 'viewer').map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Row><Row label="Tarikh siap"><input type="date" value={d} onChange={e => setD(e.target.value)} /></Row></div>
    {p?.types.length > 1 && <Row label="Jenis"><select value={type || p.types[0]} onChange={e => setType(e.target.value)}>{p.types.map((t: string) => <option key={t}>{t}</option>)}</select></Row>}
    {req.map((f: any) => <div className="row" key={f.id}><span>{f.name} *</span><FieldInput f={f} value={vals[f.id]} onChange={v => setVals(s => ({ ...s, [f.id]: v }))} /></div>)}
    <button className="btn big" disabled={busy || !title.trim() || !p}>Tambah</button></form></Sheet>
}
