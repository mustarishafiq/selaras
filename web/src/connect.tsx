// Tab Webhook dan API di Tetapan, dan kad Kunci API di halaman Akaun.
import { useState } from 'react'
import { ArrowUpRight, BookOpen, Check, ChevronDown, Code, KeyRound, MoreHorizontal, Pencil, Plus, Power, RotateCw, Send, Trash2, Webhook } from 'lucide-react'
import { Link } from 'wouter'
import { EVENT_NAMES, EVENTS, type Event } from '../../shared/api.ts'
import { lang, T, TS } from './i18n.ts'
import { act, ago, api, me, qc, toast, useGet } from './lib.ts'
import { ask, Menu, SheetFoot } from './controls.tsx'
import { setTheme } from './theme.ts'
import { Face, Loading, Problem, Row, Sheet, Weave } from './ui.tsx'
import { CopyLine } from './repo.tsx'
import { seen } from './channels.tsx'
import { can, LockBtn } from './lock.tsx'

export const HookIcon = ({ size = 24 }: { size?: number }) => <Webhook size={size} className="ch-mail" aria-hidden />
export const ApiIcon = ({ size = 24 }: { size?: number }) => <Code size={size} className="ch-mail" aria-hidden />
const host = (s: string) => { try { return new URL(s).host } catch { return s } }
const name = (e: string) => e === 'test' ? T('Ujian') : T(EVENT_NAMES[e as Event])
const when = (s: string) => new Date(s).toLocaleString(lang === 'en' ? 'en-MY' : 'ms-MY', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const DocLink = ({ at = '' }: { at?: string }) => <Link className="btn ghost" href={`/dokumen-api${at}`}><BookOpen size={17} />{T('Buka dokumentasi')}</Link>

// ---- Webhook
type Form = { id?: number; name: string; url: string; events: string[]; project_ids: number[] | null }
const NEW: Form = { name: '', url: '', events: ['item.created', 'item.status_changed'], project_ids: null }
const Flow = () => <div className="cn-flow" aria-hidden><span><img src="/icon.svg" alt="" width="44" height="44" /><b>Selaras</b></span><i><u /><u /><u /></i><span><em><Webhook /></em><b>{T('Sistem lain')}</b></span></div>
export function HookPage() {
  const { data: l, error } = useGet('/webhooks', 10_000), [form, setForm] = useState<Form | null>(null), [secret, setSecret] = useState<{ id: number; secret: string; fresh?: boolean } | null>(null), [at, setAt] = useState<number | null>(null)
  if (error) return <Problem e={error} />; if (!l) return <Loading />
  const now = l.find((h: any) => h.id === at)
  return <div className="cn">
    {!l.length ? <section className="cn-none"><Flow /><h2>{T('Beritahu sistem lain bila kerja berubah')}</h2><p>{T('Webhook menghantar maklumat kerja ke alamat pilihan anda sebaik sahaja sesuatu berlaku. Sesuai untuk n8n, Make, Zapier atau sistem anda sendiri.')}</p><div className="form-end"><DocLink at="?ke=webhook" /><button className="btn" onClick={() => setForm(NEW)}><Plus size={18} />{T('Webhook baru')}</button></div></section>
      : <><div className="cn-head"><p className="muted">{T('Dihantar sebaik sahaja kerja berubah. Kalau gagal, ia dicuba semula sehingga 21 jam.')}</p><div className="form-end"><DocLink at="?ke=webhook" /><button className="btn" onClick={() => setForm(NEW)}><Plus size={18} />{T('Webhook baru')}</button></div></div>
        <ul className="cn-list">{l.map((h: any) => { const s = !h.enabled ? 'off' : h.error ? 'bad' : 'ok'; return <li key={h.id}><button className="cn-open" onClick={() => setAt(h.id)}><span className={`cn-ic ${s}`}><Webhook /></span><span className="cn-t"><b>{h.name}</b><small>{host(h.url)}</small></span><span className={`cn-s ${s}`}>{s === 'off' ? T('Dimatikan') : s === 'bad' ? T('Gagal menghantar') : T('Aktif')}</span>
          <span className="cn-m"><span className="cn-strip" role="img" aria-label={T('{0} hantaran terkini, {1} gagal', h.recent.length, h.recent.filter((x: string) => x === 'bad').length)}>{Array.from({ length: 24 }, (_, n) => <i key={n} className={h.recent[h.recent.length - 24 + n] ?? ''} />)}</span><small>{h.sent_at ? T('Berjaya {0}', ago(h.sent_at)) : h.recent.length ? T('Belum ada yang berjaya') : T('Belum ada hantaran')}</small></span>
          {h.error && <span className="cn-e">{TS(h.error)}</span>}</button></li> })}</ul></>}
    {form && <HookForm now={form} onClose={() => setForm(null)} done={r => { setForm(null); if (r) setSecret({ ...r, fresh: true }) }} />}
    {now && <HookSheet h={now} onClose={() => setAt(null)} edit={() => { setAt(null); setForm({ id: now.id, name: now.name, url: now.url, events: now.events, project_ids: now.project_ids }) }} secret={s => { setAt(null); setSecret({ id: now.id, secret: s }) }} />}
    {secret && <SecretSheet {...secret} onClose={() => setSecret(null)} />}
  </div>
}
function HookForm({ now, onClose, done }: { now: Form; onClose: () => void; done: (r?: any) => void }) {
  const { data: ps = [] } = useGet('/projects'), [f, setF] = useState(now), [busy, setBusy] = useState(false), [err, setErr] = useState(''), live = ps.filter((p: any) => !p.archived || f.project_ids?.includes(p.id))
  const flip = <X,>(a: X[], x: X) => a.includes(x) ? a.filter(y => y !== x) : [...a, x]
  return <Sheet title={now.id ? T('Ubah webhook') : T('Webhook baru')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); const { id, ...b } = f; try { const r = await api(id ? 'PATCH' : 'POST', id ? `/webhooks/${id}` : '/webhooks', b); await qc.invalidateQueries(); if (id) toast(T('Webhook disimpan')); done(id ? undefined : r) } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}>
    <Row label={T('Nama')}><input required maxLength={80} autoFocus placeholder={T('Contohnya: Beritahu sistem stok')} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Row>
    <Row label={T('Alamat penerima')} hint={T('Salin daripada n8n, Make, Zapier atau sistem anda.')}><input required type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://" value={f.url} onChange={e => setF({ ...f, url: e.target.value })} /></Row>
    <fieldset className="cn-ev"><legend>{T('Hantar bila')}</legend>{EVENTS.map(e => <label key={e}><input type="checkbox" checked={f.events.includes(e)} onChange={() => setF({ ...f, events: flip(f.events, e) })} /><span>{T(EVENT_NAMES[e])}<code>{e}</code></span></label>)}</fieldset>
    <fieldset className="cn-pr"><legend>{T('Daripada')}</legend><div className="seg-btn"><button type="button" aria-pressed={!f.project_ids} onClick={() => setF({ ...f, project_ids: null })}>{T('Semua project')}</button><button type="button" aria-pressed={!!f.project_ids} onClick={() => setF({ ...f, project_ids: f.project_ids ?? [] })}>{T('Project pilihan')}</button></div>
      {f.project_ids ? <div className="cn-ps">{live.map((p: any) => <label key={p.id}><input type="checkbox" checked={f.project_ids!.includes(p.id)} onChange={() => setF({ ...f, project_ids: flip(f.project_ids!, p.id) })} /><Weave seed={p.key} color={p.color} size={26} /><span>{p.name}</span></label>)}</div> : ps.some((p: any) => p.visibility === 'private') && <p className="muted">{T('Termasuk project private dan project yang dibuat kemudian.')}</p>}</fieldset>
    {err && <p className="err" role="alert" ref={seen}>{err}</p>}
    <SheetFoot><button className="btn" disabled={busy || !f.name.trim() || !f.url.trim() || !f.events.length || f.project_ids?.length === 0}>{now.id ? T('Simpan') : T('Cipta webhook')}</button></SheetFoot></form></Sheet>
}
const test = async (id: number) => { const r = await act('POST', `/webhooks/${id}/test`); if (r) toast(r.ok ? T('Ujian berjaya, jawapan {0} dalam {1} ms', r.status, r.ms) : T('Ujian gagal: {0}', TS(r.error)), !r.ok); return r }
function SecretSheet({ id, secret, fresh, onClose }: { id: number; secret: string; fresh?: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return <Sheet small title={fresh ? T('Webhook sudah sedia') : T('Rahsia webhook')} onClose={onClose}><div className="stack">
    {fresh && <p className="cn-ok"><Check />{T('Perubahan seterusnya akan dihantar ke alamat itu.')}</p>}<CopyLine label={T('Rahsia tandatangan')} text={secret} /><p className="muted">{T('Untuk sistem anda sendiri: guna rahsia ini untuk mengesahkan mesej itu datang daripada Selaras. Untuk n8n, Make atau Zapier, ia tidak wajib.')}</p>
    <div className="sheet-foot"><button className="btn ghost" onClick={onClose}>{T('Tutup')}</button><button className="btn" disabled={busy} onClick={async () => { setBusy(true); const r = await test(id); setBusy(false); if (r?.ok) onClose() }}><Send size={16} />{busy ? T('Menghantar') : T('Hantar ujian')}</button></div></div></Sheet>
}
function HookSheet({ h, onClose, edit, secret }: { h: any; onClose: () => void; edit: () => void; secret: (s: string) => void }) {
  const { data: l } = useGet(`/webhooks/${h.id}/sends`, 5000), [at, setAt] = useState<string | null>(null), { data: ps = [] } = useGet('/projects'), [busy, setBusy] = useState(false)
  const show = async () => { const r = await act('GET', `/webhooks/${h.id}/secret`); if (r) secret(r.secret) }, some = h.project_ids && ps.filter((p: any) => h.project_ids.includes(p.id)).map((p: any) => p.name)
  return <Sheet title={h.name} onClose={onClose}><div className="stack cn-one">
    {!h.enabled ? <div className="wa-st wait"><Power /><span><b>{T('Webhook ini dimatikan')}</b>{h.error ? TS(h.error) : T('Perubahan semasa ia mati tidak dihantar kemudian.')}</span></div> : h.error && <div className="wa-st bad"><Webhook /><span><b>{T('Gagal menghantar')}</b>{TS(h.error)}</span></div>}
    <dl className="wa-dl"><div><dt>{T('Alamat')}</dt><dd>{h.url}</dd></div><div><dt>{T('Peristiwa')}</dt><dd>{h.events.map(name).join(', ')}</dd></div><div><dt>Project</dt><dd>{some ? some.join(', ') : T('Semua project')}</dd></div></dl>
    <div className="cn-acts">{h.enabled ? <button className="btn" disabled={busy} onClick={async () => { setBusy(true); await test(h.id); setBusy(false) }}><Send size={16} />{busy ? T('Menghantar') : T('Hantar ujian')}</button> : <button className="btn" onClick={() => act('PATCH', `/webhooks/${h.id}`, { enabled: true }, T('Webhook dihidupkan'))}><Power size={16} />{T('Hidupkan')}</button>}<button className="btn ghost" onClick={edit}><Pencil size={16} />{T('Ubah')}</button>
      <Menu label={T('Pilihan {0}', h.name)} className="icon" trigger={<MoreHorizontal />} items={[{ label: T('Tunjuk rahsia'), icon: <KeyRound />, on: show }, { label: T('Tukar rahsia'), icon: <RotateCw />, on: async () => { if (await ask(T('Tukar rahsia?'), T('Tukar'), T('Rahsia lama berhenti berfungsi serta-merta. Sistem penerima perlu guna yang baru.'))) { const r = await act('POST', `/webhooks/${h.id}/secret`); if (r) secret(r.secret) } } },
        ...(h.enabled ? [{ label: T('Matikan'), icon: <Power />, on: () => { act('PATCH', `/webhooks/${h.id}`, { enabled: false }, T('Webhook dimatikan')) } }] : []), { label: T('Padam webhook'), icon: <Trash2 />, red: true, on: async () => { if (await ask(T('Padam webhook {0}?', h.name), T('Padam'), T('Sistem penerima tidak lagi menerima apa-apa, dan sejarah hantaran turut dipadam.'))) { onClose(); act('DELETE', `/webhooks/${h.id}`, undefined, T('Webhook dipadam')) } } }]} /></div>
    <section><h3>{T('Hantaran 7 hari lepas')}</h3>{!l ? <Loading /> : !l.length ? <p className="muted">{T('Belum ada hantaran. Ubah satu kerja atau hantar ujian.')}</p> : <ul className="cn-sends">{l.map((s: any) => <li key={s.id}><button aria-expanded={at === s.id} onClick={() => setAt(at === s.id ? null : s.id)}><i className={s.state} /><span><b>{name(s.event)}{s.code && <em>{s.code}</em>}</b><small>{when(s.created_at)}</small></span><small className={`cn-code ${s.state}`}>{s.state === 'wait' && !s.tried_at ? T('Menunggu') : s.status ?? T('Tiada jawapan')}</small><ChevronDown size={18} /></button>{at === s.id && <SendMore h={h} s={s} />}</li>)}</ul>}</section></div></Sheet>
}
function SendMore({ h, s }: { h: any; s: any }) {
  const { data: d } = useGet(`/webhooks/${h.id}/sends/${s.id}`); if (!d) return <Loading />
  return <div className="cn-more">{s.state === 'wait' && s.tried_at && <p>{T('Cubaan {0} gagal. Dicuba semula {1}.', s.attempts, when(s.next_at))}</p>}{d.reply && <><h4>{T('Jawapan')}</h4><pre className="ad-pre">{TS(d.reply)}</pre></>}<h4>{T('Dihantar')}</h4><pre className="ad-pre" tabIndex={0}>{JSON.stringify(JSON.parse(d.body), null, 2)}</pre>
    {s.event !== 'test' && h.enabled && <button className="btn ghost" onClick={() => act('POST', `/webhooks/${h.id}/sends/${s.id}/again`, undefined, T('Akan dihantar semula sebentar lagi'))}><RotateCw size={16} />{T('Hantar semula')}</button>}</div>
}

// ---- Kunci API
const life = (k: any) => !k.expires_at ? T('Tiada tarikh tamat') : Date.parse(k.expires_at) < Date.now() ? T('Sudah tamat') : T('Tamat {0}', new Date(k.expires_at).toLocaleDateString(lang === 'en' ? 'en-MY' : 'ms-MY', { day: 'numeric', month: 'short', year: 'numeric' }))
const Key = ({ k }: { k: any }) => <li>{k.owner ? <Face name={k.owner} id={k.user_id} size={36} /> : <span className="cn-ic ok"><KeyRound /></span>}<span><b>{k.name}</b><small>{k.owner && <>{k.owner}<br /></>}{k.can_write ? T('Baca dan tulis') : T('Baca sahaja')}, <span className="nb">sel_…{k.tail}</span></small><small className={k.expires_at && Date.parse(k.expires_at) < Date.now() ? 'red' : ''}>{k.used_at ? T('Diguna {0}', ago(k.used_at)) : T('Belum digunakan')}. {life(k)}.</small></span>
  <button className="icon" aria-label={T('Padam kunci {0}', k.name)} title={T('Padam')} onClick={async () => { if (await ask(T('Padam kunci {0}?', k.name), T('Padam'), T('Apa-apa yang menggunakan kunci ini akan berhenti serta-merta.'))) act('DELETE', `/keys/${k.id}`, undefined, T('Kunci dipadam')) }}><Trash2 size={19} /></button></li>
function NewKey({ onClose }: { onClose: () => void }) {
  const u = me(), { data: d } = useGet('/keys'), [f, setF] = useState({ name: '', can_write: false, days: '365' }), [key, setKey] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const out = async () => { sessionStorage.setItem('ke', location.pathname); await act('POST', '/auth/logout'); setTheme(null); location.href = '/' }
  return <Sheet title={key ? T('Salin kunci anda') : T('Kunci API baru')} onClose={onClose}>{!d ? <Loading /> : key ? <div className="stack"><p className="cn-ok"><Check />{T('Kunci ini dipaparkan sekali sahaja. Simpan di tempat selamat.')}</p><CopyLine label={T('Kunci API')} text={key} /><p className="muted">{T('Sesiapa yang ada kunci ini boleh bertindak sebagai anda. Jangan letak dalam laman web atau repo awam.')}</p><div className="sheet-foot"><button className="btn ghost" onClick={onClose}>{T('Selesai')}</button><Link className="btn" href="/dokumen-api"><BookOpen size={17} />{T('Buka dokumentasi')}</Link></div></div>
    : !d.fresh ? <div className="stack"><p>{T('Untuk keselamatan, log masuk semula sebelum mencipta kunci. Anda akan kembali ke halaman ini.')}</p><SheetFoot><button className="btn" onClick={out}>{T('Log masuk semula')}</button></SheetFoot></div>
    : <form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { const r = await api('POST', '/keys', { name: f.name, can_write: f.can_write, days: +f.days || null }); setKey(r.key); qc.invalidateQueries() } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}>
      <Row label={T('Nama')} hint={T('Supaya anda ingat di mana ia digunakan.')}><input required autoFocus maxLength={80} placeholder={T('Contohnya: Laporan Google Sheets')} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Row>
      <fieldset className="choices"><legend className="sr">{T('Akses')}</legend>{[[false, T('Baca sahaja'), T('Ambil senarai kerja, project dan komen.')], [true, T('Baca dan tulis'), T('Juga cipta, ubah dan padam kerja, dan tulis komen.')]].filter(x => !x[0] || u.role !== 'viewer').map(([v, l, s]: any) => <label key={String(v)}><input type="radio" name="akses" checked={f.can_write === v} onChange={() => setF({ ...f, can_write: v })} /><span><b>{l}</b><br /><small className="muted">{s}</small></span></label>)}</fieldset>
      <Row label={T('Tamat selepas')}><select value={f.days} onChange={e => setF({ ...f, days: e.target.value })}><option value="30">{T('30 hari')}</option><option value="90">{T('90 hari')}</option><option value="365">{T('1 tahun')}</option><option value="0">{T('Tiada tarikh tamat')}</option></select></Row>
      <p className="muted">{T('Kunci ini nampak apa yang anda nampak, dan tindakannya direkod atas nama anda.')}</p>{err && <p className="err" role="alert" ref={seen}>{err}</p>}
      <SheetFoot><button className="btn" disabled={busy || !f.name.trim()}>{T('Cipta kunci')}</button></SheetFoot></form>}</Sheet>
}
export function KeysPage() {
  const { data: d, error } = useGet('/org/keys'), [add, setAdd] = useState(false); if (error) return <Problem e={error} />; if (!d) return <Loading />
  const WHO = [['all', T('Semua ahli'), T('Setiap orang boleh buat kunci sendiri.')], ['admin', T('Admin sahaja'), T('Kunci ahli lain berhenti berfungsi.')], ['off', T('Tiada siapa'), T('Semua kunci berhenti berfungsi.')]]
  return <div className="cn"><div className="cn-head"><p className="muted">{T('Untuk sambungkan Selaras dengan Google Sheets, n8n atau sistem sendiri. Setiap kunci ikut akses pemiliknya.')}</p><div className="form-end"><DocLink />{d.who !== 'off' && <button className="btn" onClick={() => setAdd(true)}><Plus size={18} />{T('Kunci baru')}</button>}</div></div>
    <div className="cn-two"><section className="cn-box"><h2>{T('Kunci dalam syarikat ini')}</h2>{d.keys.length ? <ul className="cn-keys">{d.keys.map((k: any) => <Key key={k.id} k={k} />)}</ul> : <div className="cn-empty"><KeyRound size={34} /><p>{T('Belum ada kunci. Kunci pertama boleh dibuat dalam seminit.')}</p></div>}</section>
      <section className="cn-box"><h2>{T('Siapa boleh guna API')}</h2><fieldset className="choices"><legend className="sr">{T('Siapa boleh guna API')}</legend>{WHO.map(([v, l, s]) => <label key={v}><input type="radio" name="siapa" checked={d.who === v} onChange={() => act('PUT', '/org/keys', { who: v }, T('Tetapan disimpan'))} /><span><b>{l}</b><br /><small className="muted">{s}</small></span></label>)}</fieldset></section></div>
    {add && <NewKey onClose={() => setAdd(false)} />}</div>
}
export function MyKeys() {
  const { data: d } = useGet('/keys'), [add, setAdd] = useState(false); if (!can('api')) return me().role === 'viewer' ? null : <section className="lk-row"><h2>{T('Kunci API')}</h2><LockBtn m="api" /></section>; if (!d || (!d.open && !d.keys.length)) return null
  return <section><div className="cn-kh"><h2>{T('Kunci API')}</h2><Link className="link" href="/dokumen-api">{T('Dokumentasi')}<ArrowUpRight size={15} /></Link></div>{d.keys.length ? <ul className="cn-keys">{d.keys.map((k: any) => <Key key={k.id} k={k} />)}</ul> : <p className="muted">{T('Untuk sambungkan Selaras dengan Google Sheets, n8n atau sistem sendiri.')}</p>}
    {d.open ? <button className="btn ghost" onClick={() => setAdd(true)}><Plus size={18} />{T('Kunci baru')}</button> : <p className="notice">{T('Admin telah menutup akses API untuk anda.')}</p>}{add && <NewKey onClose={() => setAdd(false)} />}</section>
}
