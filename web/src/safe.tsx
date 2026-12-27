// Tetapan > Keselamatan: 2FA untuk semua staff, dan log audit.
import { useEffect, useState } from 'react'
import { FileSpreadsheet, KeyRound, MoreHorizontal, Search, Settings2, ShieldAlert, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import { writeXlsx } from '../../shared/sheet.ts'
import { lang, T, TS } from './i18n.ts'
import { act, api, me, toast, useGet, useStaff } from './lib.ts'
import { ask, Menu } from './controls.tsx'
import { saveXlsx } from './export.ts'
import { Empty, Face, Loading, Problem } from './ui.tsx'

export const SafeIcon = ({ size = 24 }: { size?: number }) => <ShieldCheck size={size} className="ch-mail" aria-hidden />
const KIND: Record<string, [string, any]> = { akses: [T('Akses'), KeyRound], tetapan: [T('Tetapan'), Settings2], padam: [T('Dipadam'), Trash2] }
const TZ = { timeZone: 'Asia/Kuala_Lumpur' } as const, L = lang === 'en' ? 'en-GB' : 'ms-MY', dayOf = (s: string) => new Date(s).toLocaleDateString('en-CA', TZ)
const dayName = (d: string) => { const t = me().today, n = Math.round((Date.parse(t) - Date.parse(d)) / 864e5); return n === 0 ? T('Hari ini') : n === 1 ? T('Semalam') : new Date(d + 'T04:00:00Z').toLocaleDateString(L, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...TZ }) }

function TwoAll() {
  const { data: d, error } = useGet('/org/security'); if (error) return <Problem e={error} />; if (!d) return <Loading />
  const ok = d.staff.filter((x: any) => x.app || x.key), no = d.staff.filter((x: any) => !x.app && !x.key), all = !no.length
  const flip = async () => { if (!d.need_two && !await ask(T('Wajibkan 2FA untuk semua staff?'), T('Wajibkan'), no.length ? T('{0} orang belum sedia. Mereka diminta menyediakannya apabila membuka Selaras.', no.length) : T('Semua staff sudah sedia.'), true)) return; act('PUT', '/org/security', { need_two: !d.need_two }, d.need_two ? T('2FA tidak lagi wajib') : T('2FA kini wajib')) }
  const wipe = async (x: any) => { if (await ask(T('Buang 2FA {0}?', x.name), T('Buang 2FA'), T('Guna ini kalau phone mereka hilang. Passkey turut dibuang dan semua peranti dilog keluar.'))) act('DELETE', `/members/${x.id}/two`, undefined, T('2FA dibuang')) }
  return <section className="panel sf-two"><div className="sf-top"><span className={d.need_two || all ? 'sf-ic on big' : 'sf-ic big'}>{d.need_two || all ? <ShieldCheck /> : <ShieldAlert />}</span><div><h2>{T('Pengesahan dua langkah')}</h2><p className="muted">{T('Password sahaja tidak mencukupi. Staff turut perlukan app authenticator atau passkey.')}</p></div>
      <label className="check sf-sw"><input type="checkbox" checked={d.need_two} disabled={!d.need_two && !d.strong} onChange={flip} /><span>{T('Wajibkan untuk semua staff')}</span></label></div>
    {!d.need_two && !d.strong && <p className="notice">{T('Hidupkan 2FA pada akaun anda sendiri dahulu, supaya anda tidak terkunci di luar.')} <a className="link" href="/akaun">{T('Buka Akaun')}</a></p>}
    <div className="sf-bar"><progress value={ok.length} max={d.staff.length} aria-label={T('Staff yang sudah sedia')} /><b>{T('{0} daripada {1} staff sudah sedia', ok.length, d.staff.length)}</b></div>
    <ul className="sf-ppl">{d.staff.map((x: any) => { const on = x.app || x.key; return <li key={x.id}><Face name={x.name} id={x.id} size={34} /><span><b>{x.name}</b><small className={on ? 'on' : ''}>{on ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}{x.app && x.key ? T('App dan passkey') : x.app ? T('App authenticator') : x.key ? 'Passkey' : T('Belum sedia')}</small></span>{on && x.id !== me().id && <Menu className="icon" label={T('Pilihan untuk {0}', x.name)} trigger={<MoreHorizontal />} items={[{ label: T('Buang 2FA (phone hilang)'), icon: <ShieldOff />, red: true, on: () => wipe(x) }]} />}</li> })}</ul></section>
}
function Log() {
  const [kind, setKind] = useState(''), [user, setUser] = useState(''), [q, setQ] = useState(''), [s, setS] = useState(''), [more, setMore] = useState<any[]>([]), [end, setEnd] = useState(false), [busy, setBusy] = useState(false), staff = useStaff()
  useEffect(() => { const t = setTimeout(() => setS(q.trim()), 300); return () => clearTimeout(t) }, [q])
  const query = new URLSearchParams({ ...(kind && { kind }), ...(user && { user }), ...(s && { q: s }) }), key = `/audit?${query}`, { data: d, error } = useGet(key)
  useEffect(() => { setMore([]); setEnd(false) }, [key, d])
  const rows = [...d?.rows ?? [], ...more], days: [string, any[]][] = []; for (const r of rows) { const k = dayOf(r.created_at); if (days.at(-1)?.[0] !== k) days.push([k, []]); days.at(-1)![1].push(r) }
  const next = async () => { setBusy(true); try { const r = await api('GET', `/audit?${new URLSearchParams([...query, ['before', String(rows.at(-1).id)]])}`); setMore([...more, ...r.rows]); setEnd(!r.more) } catch (e: any) { toast(TS(e.message), true) } setBusy(false) }
  const xlsx = async () => { setBusy(true); try { const all = await api<any[]>('GET', `/audit/all?${query}`); saveXlsx(`${T('Log audit')} ${me().today}`, writeXlsx([{ name: T('Log audit'), rows: [[T('Tarikh'), T('Masa'), T('Siapa'), T('Jenis'), T('Apa yang berlaku')], ...all.map(r => [{ date: dayOf(r.created_at) }, new Date(r.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...TZ }), r.name, KIND[r.kind][0], TS(r.text)])] }]) as BlobPart) } catch (e: any) { toast(TS(e.message), true) } setBusy(false) }
  return <section className="panel sf-log"><header><div><h2>{T('Log audit')}</h2><p className="muted">{T('Siapa ubah akses dan tetapan, dan siapa padam apa. Disimpan setahun.')}</p></div><button className="btn ghost" disabled={busy || !rows.length} onClick={xlsx}><FileSpreadsheet size={17} />{T('Muat turun Excel')}</button></header>
    <div className="sf-fil"><div className="seg-btn" role="group" aria-label={T('Jenis')}>{[['', T('Semua')], ...Object.entries(KIND).map(([k, [l]]) => [k, l])].map(([k, l]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
      <select aria-label={T('Siapa')} value={user} onChange={e => setUser(e.target.value)}><option value="">{T('Semua orang')}</option>{staff.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <label className="find"><Search size={17} /><input type="search" aria-label={T('Cari dalam log')} placeholder={T('Cari dalam log')} value={q} onChange={e => setQ(e.target.value)} /></label></div>
    {error ? <Problem e={error} /> : !d ? <Loading /> : !rows.length ? <Empty title={kind || user || s ? T('Tiada padanan') : T('Belum ada rekod')} /> : days.map(([k, l]) => <div className="sf-day" key={k}><h3>{dayName(k)}</h3><ul>{l.map(r => { const I = KIND[r.kind][1]; return <li key={r.id}><time>{new Date(r.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...TZ })}</time><i className={`sf-k ${r.kind}`} title={KIND[r.kind][0]}><I size={16} /></i><p><b>{r.name}</b> {TS(r.text)}</p></li> })}</ul></div>)}
    {d && (more.length ? !end : d.more) && <button className="btn ghost sf-more" disabled={busy} onClick={next}>{T('Tunjuk lagi')}</button>}</section>
}
export const SafePage = () => <div className="sf-page"><TwoAll /><Log /></div>
