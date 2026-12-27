import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ExternalLink, FileJson, FileSpreadsheet, FolderKanban, LoaderCircle, Search, ShieldCheck } from 'lucide-react'
import type { Pulled, Source } from '../../shared/pull.ts'
import { isTrello, trello } from '../../shared/pull.ts'
import { MAX_IMPORT } from '../../shared/import.ts'
import { T, TS } from './i18n.ts'
import { api, toast } from './lib.ts'
import { Row } from './ui.tsx'

export const SRC: Record<Source, [string, string]> = { jira: ['Jira', '#0B739C'], trello: ['Trello', '#5347D9'], asana: ['Asana', '#D0401F'] }
export const SrcMark = ({ s, size = 34 }: { s: Source; size?: number }) => <span className="pu-m" style={{ background: SRC[s][1], width: size, height: size }} aria-hidden>{SRC[s][0][0]}</span>
export function SourcePick({ v, set }: { v: Source | 'file'; set: (v: Source | 'file') => void }) {
  return <div className="pu-src" role="group" aria-label={T('Ambil kerja dari mana?')}>{(['file', 'jira', 'trello', 'asana'] as const).map(k => <button type="button" key={k} aria-pressed={v === k} onClick={() => set(k)}>{k === 'file' ? <span className="pu-m" style={{ background: '#176B41' }}><FileSpreadsheet size={19} /></span> : <SrcMark s={k} />}<b>{k === 'file' ? T('Excel atau CSV') : SRC[k][0]}</b></button>)}</div>
}
const Out = ({ href, children }: { href: string; children: string }) => <a className="link" href={href} target="_blank" rel="noopener noreferrer">{children}<ExternalLink size={15} /></a>
// Token duduk dalam ingatan halaman ini sahaja, dan hilang bila panel ditutup.
export function Connect({ s, pid, done }: { s: Source; pid: number; done: (p: Pulled) => void }) {
  const [f, setF] = useState({ site: localStorage.getItem('jira-site') ?? '', email: '', key: '', token: '' }), [l, setL] = useState<{ id: string; name: string; sub?: string }[] | null>(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [q, setQ] = useState(''), box = useRef<HTMLInputElement>(null), live = useRef(true), name = SRC[s][0]
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const call = async (board?: string) => {
    setErr(''); setBusy(board ?? 'list'); const auth = s === 'jira' ? { site: f.site, email: f.email.trim() } : s === 'trello' ? { key: f.key } : {}
    try { const r = await api('POST', `/projects/${pid}/pull`, { source: s, token: f.token, ...auth, ...(board && { board }) }); if (!live.current) return; if (board) { if (r.rows.length < 2) setErr(T('Tiada kerja dalam project ini')); else done(r) } else { setL(r); if (s === 'jira') localStorage.setItem('jira-site', f.site.trim()) } } catch (e: any) { if (live.current) setErr(TS(e.message)) } if (live.current) setBusy('')
  }
  const json = async (x?: File) => { if (!x) return; try { const b = JSON.parse(await x.text()); if (!isTrello(b)) throw 0; const r = trello(b, MAX_IMPORT); if (r.rows.length < 2) toast(T('Tiada kerja dalam fail ini'), true); else done(r) } catch { toast(T('Ini bukan fail JSON daripada Trello'), true) } }
  const on = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }), secret = { type: 'password', autoComplete: 'off', spellCheck: false, required: true, 'data-1p-ignore': true } as const
  if (l) { const hit = l.filter(x => (x.name + ' ' + (x.sub ?? '')).toLowerCase().includes(q.toLowerCase())); return <div className="pu"><div className="pu-head"><SrcMark s={s} /><h3>{T('Pilih project dari {0}', name)}</h3><button type="button" className="btn ghost" disabled={!!busy} onClick={() => { setL(null); setErr('') }}>{T('Tukar akaun')}</button></div>
    {l.length > 8 && <label className="find"><Search size={17} /><input type="search" aria-label={T('Tapis project')} placeholder={T('Tapis project')} value={q} onChange={e => setQ(e.target.value)} /></label>}{err && <p className="err" role="alert">{err}</p>}
    {!l.length ? <p className="muted">{T('Akaun ini tiada project dalam {0}.', name)}</p> : <ul className="pu-list">{hit.map(x => <li key={x.id}><button type="button" disabled={!!busy} onClick={() => call(x.id)}><FolderKanban /><span><b>{x.name}</b>{x.sub && <small>{x.sub}</small>}</span>{busy === x.id ? <LoaderCircle className="spin" /> : <ArrowRight size={18} />}</button></li>)}</ul>}
    {busy && <p className="muted" role="status">{T('Mengambil kerja. Project besar mungkin ambil masa seminit.')}</p>}</div> }
  return <div className="pu">{s === 'trello' && <><button type="button" className="pu-json" onClick={() => box.current!.click()}><FileJson /><span><b>{T('Guna fail JSON dari Trello')}</b><small>{T('Cara paling mudah. Dalam board: menu, Print, export and share, Export as JSON.')}</small></span><ArrowRight size={18} /></button><input ref={box} type="file" hidden accept=".json,application/json" onChange={e => { json(e.target.files![0]); e.target.value = '' }} /><div className="or">{T('atau sambung dengan token')}</div></>}
    <form className="stack" onSubmit={e => { e.preventDefault(); call() }}>
      {s === 'jira' && <div className="two"><Row label={T('Alamat Jira')}><input required placeholder={T('syarikat.atlassian.net')} autoCapitalize="none" spellCheck={false} value={f.site} onChange={on('site')} /></Row><Row label={T('Email akaun Jira')}><input required type="email" value={f.email} onChange={on('email')} /></Row></div>}
      {s === 'trello' && <Row label={T('API key')}><input {...secret} value={f.key} onChange={on('key')} /></Row>}
      <Row label={s === 'asana' ? T('Personal access token') : T('API token')}><input {...secret} value={f.token} onChange={on('token')} /></Row>
      <p className="pu-help">{s === 'jira' ? <>{T('Buat token di akaun Atlassian anda.')} <Out href="https://id.atlassian.com/manage-profile/security/api-tokens">{T('Buka halaman token')}</Out></> : s === 'asana' ? <>{T('Buat token di Asana, bahagian Personal access tokens.')} <Out href="https://app.asana.com/0/my-apps">{T('Buka halaman token')}</Out></> : <>{T('Dapatkan API key di halaman Power-Up Trello.')} <Out href="https://trello.com/power-ups/admin">{T('Buka halaman key')}</Out>{/^[a-z0-9]{20,}$/i.test(f.key.trim()) && <> <Out href={`https://trello.com/1/authorize?${new URLSearchParams({ key: f.key.trim(), name: 'Selaras', scope: 'read', expiration: '1day', response_type: 'token' })}`}>{T('Dapatkan token')}</Out></>}</>}</p>
      {err && <p className="err" role="alert">{err}</p>}<div className="pu-foot"><p><ShieldCheck size={18} />{T('Token digunakan sekali untuk membaca kerja, dan tidak disimpan.')}</p><button className="btn" disabled={!!busy}>{busy ? T('Menyambung') : T('Sambung ke {0}', name)}</button></div></form></div>
}
