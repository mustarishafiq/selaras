// Tab Syarikat dalam halaman pemilik: siapa guna pelan apa, berapa penuh, dan apa yang perlu dibuat.
import { useDeferredValue, useState } from 'react'
import { useLocation, useSearch } from 'wouter'
import { CalendarPlus, Lock, LockOpen, Mail, Search as SearchI } from 'lucide-react'
import { extend, rm, type Mod } from '../../shared/bill.ts'
import { T, TS } from './i18n.ts'
import { act, ago, api, qc, toast, useGet } from './lib.ts'
import { ask, SheetFoot } from './controls.tsx'
import { MOD } from './lock.tsx'
import { BillState, day, size, WAY } from './plan.tsx'
import { Face, Loading, Problem, Row, Sheet, Weave } from './ui.tsx'

const ST: Record<string, [string, string]> = { paid: ['ok', T('Berbayar')], trial: ['wait', T('Percubaan')], free: ['off', T('Percuma')], open: ['off', T('Tanpa had')], grace: ['wait', T('Tempoh ihsan')], locked: ['bad', T('Berkunci')], held: ['bad', T('Digantung')] }
const SHOW: [string, string][] = [['all', T('Semua')], ['care', T('Perlu perhatian')], ['paid', T('Berbayar')], ['trial', T('Percubaan')], ['held', T('Digantung')]]
const HUE = ['#00806A', '#5B4BDB', '#B45309', '#C2371B', '#0B7285', '#8A3FA8'], GB = 1073741824
const State = ({ s }: { s: string }) => <span className={`pl-s ${ST[s][0]}`}>{ST[s][1]}</span>
const Logo = ({ o, n = 40 }: { o: any; n?: number }) => <Weave seed={o.name + o.id} color={HUE[o.id % HUE.length]} size={n} />
function Use({ now, max, text, label }: { now: number; max: number | null; text: string; label: string }) {
  const p = max ? now / max : 0
  return <span className="og-u"><span className="og-l">{label}</span><b>{text}</b>{max && <span className={`pl-bar${p > 1 ? ' over' : p > .9 ? ' full' : ''}`} aria-hidden><i style={{ width: `${Math.min(100, p * 100)}%` }} /></span>}</span>
}
const people = (o: any) => ({ now: o.people, max: o.cap, label: T('Ahli'), text: o.cap ? T('{0} daripada {1}', o.people, o.cap) : String(o.people) })
const disk = (o: any) => ({ now: o.bytes, max: o.gb * GB, label: T('Fail'), text: T('{0} daripada {1}', size(o.bytes), `${o.gb} GB`) })
const term = (o: any) => o.state === 'locked' ? T('Tamat pada {0}', day(o.until)) : o.state === 'grace' ? T('Tamat, tinggal {0} hari ihsan', o.days) : o.plan_id && o.until ? o.flags.includes('soon') ? T('Tamat dalam {0} hari', o.days) : T('Hingga {0}', day(o.until)) : ''

export function Orgs({ d }: { d: any }) {
  const [q, setQ] = useState(''), slow = useDeferredValue(q.trim()), [show, setShow] = useState('all'), [sort, setSort] = useState('new'), [max, setMax] = useState(30), [path, go] = useLocation(), at = Number(new URLSearchParams(useSearch()).get('id')) || null
  const { data, error } = useGet(`/platform/orgs?${new URLSearchParams({ q: slow, show, sort, max: String(max) })}`), [old, setOld] = useState<any>(null); if (data && data !== old) setOld(data)
  const r = data ?? old; if (error) return <Problem e={error} />; if (!r) return <Loading />
  return <section className="og"><div className="og-f" role="group" aria-label={T('Tapis syarikat')}>{SHOW.map(([k, l]) => <button key={k} aria-pressed={show === k} onClick={() => { setShow(k); setMax(30) }}>{l}<b className={k === 'care' && r.counts[k] ? 'hot' : ''}>{r.counts[k]}</b></button>)}</div>
    <div className="og-t"><label className="find"><SearchI size={17} /><input type="search" aria-label={T('Cari syarikat')} placeholder={T('Nama syarikat atau email admin')} value={q} onChange={e => { setQ(e.target.value); setMax(30) }} /></label>
      <select aria-label={T('Susun ikut')} value={sort} onChange={e => setSort(e.target.value)}>{[['new', T('Terbaru daftar')], ['name', T('Nama')], ['end', T('Pelan tamat dahulu')], ['people', T('Paling ramai orang')], ['disk', T('Paling banyak fail')], ['idle', T('Paling lama tidak aktif')]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
    {!r.orgs.length ? <div className="ow-none"><SearchI /><p>{slow || show !== 'all' ? T('Tiada syarikat yang sepadan.') : T('Belum ada syarikat.')}</p></div> : <ul className="og-li" aria-busy={!data}>{r.orgs.map((o: any) => <li key={o.id}><button onClick={() => go(`${path}?id=${o.id}`)}><Logo o={o} />
      <span className="og-n"><b>{o.name}</b><small>{o.seen_at ? T('Aktif {0}', ago(o.seen_at)) : T('Belum digunakan')}</small></span><span className="og-p"><b>{o.state === 'open' ? T('Tanpa had') : TS(o.plan)}</b>{term(o) && <small className={o.flags.some((f: string) => f !== 'disk') ? 'hot' : ''}>{term(o)}</small>}</span><Use {...people(o)} /><Use {...disk(o)} />{o.state === 'open' ? <span /> : <State s={o.state} />}</button></li>)}</ul>}
    {r.total > r.orgs.length && <button className="btn ghost og-more" onClick={() => setMax(max + 50)}>{T('Papar lagi, {0} belum dipapar', r.total - r.orgs.length)}</button>}
    {at && <One id={at} d={d} onClose={() => go(path, { replace: true })} />}</section>
}

const LOG = (l: any) => ({ extend: () => l.data.days ? T('Lanjutkan {0} {1} hari', TS(l.data.plan), l.data.days) : T('Tukar ke pelan {0}', TS(l.data.plan)), hold: () => T('Gantung: {0}', l.data.why), free: () => T('Buka semula akaun'), exempt: () => T('Hidupkan guna tanpa had'), limit: () => T('Matikan guna tanpa had') } as Record<string, () => string>)[l.kind]?.() ?? l.kind
function One({ id, d, onClose }: { id: number; d: any; onClose: () => void }) {
  const { data: o, error } = useGet(`/platform/orgs/${id}`), [mode, setMode] = useState<'' | 'extend' | 'hold'>('')
  if (error || !o) return <Sheet title={T('Syarikat')} onClose={onClose}>{error ? <Problem e={error} /> : <Loading />}</Sheet>
  if (mode === 'extend') return <Sheet title={T('Lanjutkan {0}', o.name)} onClose={onClose}><Extend o={o} d={d} back={() => setMode('')} /></Sheet>
  if (mode === 'hold') return <Sheet title={T('Gantung {0}', o.name)} onClose={onClose}><Hold o={o} back={() => setMode('')} /></Sheet>
  const free = async () => { if (await ask(T('Buka semula {0}?', o.name), T('Buka semula'), T('Semua ahli boleh masuk dan bekerja seperti biasa.'))) act('DELETE', `/platform/orgs/${id}/hold`, undefined, T('Akaun dibuka semula')) }
  return <Sheet wide title={T('Syarikat')} onClose={onClose} foot={o.held_at ? <button className="btn" onClick={free}><LockOpen size={18} />{T('Buka semula')}</button> : <>{!o.mine && <button className="btn ghost red" onClick={() => setMode('hold')}><Lock size={17} />{T('Gantung')}</button>}<button className="btn" onClick={() => setMode('extend')}><CalendarPlus size={18} />{T('Lanjutkan tempoh')}</button></>}>
    <div className="og-o"><header><Logo o={o} n={56} /><div><h3>{o.name}</h3><p>{T('Daftar pada {0}', day(o.created_at))}</p></div><State s={o.state} /></header>
      {o.held_at && <p className="og-held"><Lock size={18} /><span><b>{T('Digantung sejak {0}', day(o.held_at))}</b>{o.held_why}</span></p>}
      <div className="og-g"><div className="og-c"><h4>{T('Pelan')}</h4><strong>{o.exempt ? T('Tanpa had') : TS(o.plan)}</strong>{!o.exempt && <p>{term(o) || (d.enabled ? T('Tiada tarikh tamat') : T('Had belum digunakan kerana bayaran ditutup'))}</p>}{o.mods.length > 0 && <ul>{o.mods.map((m: any) => <li key={m.mod}>{MOD[m.mod as Mod].name}<small>{T('hingga {0}', day(m.until))}</small></li>)}</ul>}</div>
        <div className="og-c"><Use {...people(o)} /><Use {...disk(o)} /><p>{T('{0} project', o.projects)}, {o.seen_at ? T('Aktif {0}', ago(o.seen_at)).toLowerCase() : T('Belum digunakan').toLowerCase()}</p></div></div>
      <section><h4>{T('Admin')}</h4><ul className="og-a">{o.admins.map((a: any) => <li key={a.id}><Face name={a.name} id={a.id} size={34} /><span><b>{a.name}</b><small>{a.email}</small></span><a className="icon" href={`mailto:${a.email}`} aria-label={T('Email {0}', a.name)} title={T('Email {0}', a.name)}><Mail /></a></li>)}</ul></section>
      <label className="ow-ex og-x"><span><b>{T('Guna tanpa had')}</b><small>{T('Semua modul terbuka dan tiada bayaran diperlukan.')}</small></span><input type="checkbox" role="switch" checked={o.exempt} onChange={e => act('PATCH', `/platform/orgs/${id}`, { exempt: e.target.checked }, T('Tetapan disimpan'))} /></label>
      {o.bills.length > 0 && <section><h4>{T('Bayaran')}</h4><ul className="og-b">{o.bills.map((b: any) => <li key={b.id}><span><b>{TS(b.title)}</b><small>{day(b.paid_at ?? b.created_at)}, {WAY[b.gateway]}</small></span><strong>{rm(b.amount)}</strong><BillState s={b.state} /></li>)}</ul></section>}
      {o.log.length > 0 && <section><h4>{T('Tindakan pemilik')}</h4><ul className="og-b">{o.log.map((l: any) => <li key={l.id}><span><b>{LOG(l)}</b><small>{l.who}, {day(l.at)}</small></span></li>)}</ul></section>}
      {o.mine && <p className="muted">{T('Anda ahli syarikat ini, jadi ia tidak boleh digantung.')}</p>}</div></Sheet>
}
function Extend({ o, d, back }: { o: any; d: any; back: () => void }) {
  const list = d.plans.filter((p: any) => !p.free && (p.active || p.id === o.plan_id)), fits = (p: any) => p.people >= o.people, [plan, setPlan] = useState<number>((list.find((p: any) => p.id === o.plan_id && fits(p)) ?? list.find(fits))?.id ?? 0), [days, setDays] = useState('30'), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const live = o.until && o.until > Date.now(), swap = live && plan !== o.plan_id, n = Number(days || 0), good = plan > 0 && Number.isInteger(n) && n >= (swap ? 0 : 1) && n <= 1100
  return <form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); try { await api('POST', `/platform/orgs/${o.id}/extend`, { plan_id: plan, days: n }); await qc.invalidateQueries(); toast(T('Tempoh dilanjutkan')); back() } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}>
    <fieldset className="og-pk"><legend>{T('Pelan')}</legend><div className="choices">{list.map((p: any) => <label key={p.id} className={fits(p) ? '' : 'no'}><input type="radio" name="p" checked={plan === p.id} disabled={!fits(p)} onChange={() => setPlan(p.id)} /><span><b>{TS(p.name)}</b><small>{fits(p) ? T('{0} orang', p.people) + `, ${p.gb} GB` : T('Tidak muat, syarikat ini ada {0} orang', o.people)}</small></span></label>)}</div></fieldset>
    <div className="dur"><Row label={swap ? T('Tambah hari pada baki sedia ada') : T('Tambah berapa hari')}><input type="number" inputMode="numeric" min={swap ? 0 : 1} max="1100" value={days} onChange={e => setDays(e.target.value)} /></Row><div className="dur-q og-q">{[7, 14, 30, 90, 365].map(x => <button key={x} type="button" aria-pressed={n === x} onClick={() => setDays(String(x))}>{x}</button>)}</div></div>
    {good && <dl className="pl-sum">{live && <div><dt>{T('Tarikh tamat sekarang')}</dt><dd>{day(o.until)}</dd></div>}<div><dt>{T('Tarikh tamat baru')}</dt><dd>{day(extend({ until: o.until, rate: 0 }, n, Date.now()).until)}</dd></div></dl>}
    <p className="muted">{T('Percuma untuk syarikat ini. Admin mereka akan diberitahu.')}</p>{err && <p className="err" role="alert">{err}</p>}<SheetFoot back={<button type="button" className="btn ghost back" onClick={back}>{T('Kembali')}</button>}><button className="btn" disabled={!good || busy}>{T('Lanjutkan')}</button></SheetFoot></form>
}
function Hold({ o, back }: { o: any; back: () => void }) {
  const [why, setWhy] = useState(''), [err, setErr] = useState('')
  return <form className="stack" onSubmit={async e => { e.preventDefault(); try { await api('POST', `/platform/orgs/${o.id}/hold`, { why }); await qc.invalidateQueries(); toast(T('Akaun digantung')); back() } catch (x: any) { setErr(TS(x.message)) } }}>
    <p>{T('Semua {0} orang tidak boleh masuk, dan API serta alert berhenti. Data kekal dan akaun boleh dibuka semula bila-bila masa.', o.people)}</p>
    <Row label={T('Sebab')} hint={T('Semua ahli nampak sebab ini. Tulis juga cara menghubungi anda.')}><textarea required rows={3} maxLength={300} value={why} onChange={e => setWhy(e.target.value)} /></Row>
    {err && <p className="err" role="alert">{err}</p>}<SheetFoot back={<button type="button" className="btn ghost back" onClick={back}>{T('Kembali')}</button>}><button className="btn danger" disabled={!why.trim()}>{T('Gantung akaun')}</button></SheetFoot></form>
}
