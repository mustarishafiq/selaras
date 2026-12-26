import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { startRegistration } from '@simplewebauthn/browser'
import { useLocation } from 'wouter'
import { Check, Fingerprint, KeyRound, Mail as MailI, MailCheck, Pipette, Send } from 'lucide-react'
import { lang, T, TS } from './i18n.ts'
import { act, ago, api, qc, toast, useGet } from './lib.ts'
import { AuthFrame, canPasskey, GoogleIcon, passkeyError, toGoogle, why } from './auth.tsx'
import { ask } from './controls.tsx'
import { DEFAULT, palette, setTheme } from './theme.ts'
import { MyPhone } from './wa.tsx'
import { Face, LangPick, Loading, Problem, Row } from './ui.tsx'

export function Forgot({ back, start }: { back: () => void; start: string }) {
  const { data: o } = useGet('/auth/options'), [email, setEmail] = useState(start), [sent, setSent] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const home = <button type="button" className="link" onClick={back}>{T('Kembali ke log masuk')}</button>
  return <AuthFrame>{!o ? <Loading /> : !o.mail ? <div className="stack"><h1>{T('Lupa password')}</h1><p>{T('Email belum disediakan pada sistem ini. Minta admin syarikat buka halaman Ahli dan buat link reset untuk anda.')}</p>{home}</div>
    : sent ? <div className="stack sent"><MailCheck size={46} /><h1>{T('Semak email anda')}</h1><p>{T('Kalau {0} ada akaun, link akan sampai dalam beberapa minit. Semak folder spam juga.', email)}</p>{home}</div>
    : <form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await api('POST', '/auth/forgot', { email, lang }); setSent(true) } catch (x: any) { setErr(TS(x.message)) } setBusy(false) }}><h1>{T('Lupa password')}</h1><p>{T('Masukkan email akaun anda. Kami hantar link untuk tukar password.')}</p><Row label="Email"><input required autoFocus type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Row>{err && <p className="err" role="alert">{err}</p>}<button className="btn big" disabled={busy}>{T('Hantar link')}</button>{home}</form>}</AuthFrame>
}
export function Reset({ token }: { token: string }) {
  const { data, error } = useGet(`/auth/reset/${token}`), [pw, setPw] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [, go] = useLocation()
  return <AuthFrame>{error ? <div className="stack"><Problem e={error} /><button className="btn" onClick={() => { go('/'); location.reload() }}>{T('Kembali ke log masuk')}</button></div> : !data ? <Loading />
    : <form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await api('POST', `/auth/reset/${token}`, { password: pw }); qc.clear(); go('/', { replace: true }); location.reload() } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}><h1>{T('Password baru')}</h1><input type="email" autoComplete="username" value={data.email} readOnly aria-label="Email" /><Row label={T('Password baru')} hint={T('Sekurang-kurangnya 8 aksara')}><input required autoFocus type="password" minLength={8} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Row>{err && <p className="err" role="alert">{err}</p>}<button className="btn big" disabled={busy}>{T('Simpan password')}</button></form>}</AuthFrame>
}
const LEVEL = [['important', T('Yang penting sahaja'), T('Tugasan, mention, kelulusan, tersekat, dan tarikh yang dekat atau lewat.')], ['all', T('Semua alert'), T('Termasuk komen, kerja siap, kerja tanpa update dan ringkasan harian.')], ['off', T('Jangan hantar email'), T('Alert masih ada dalam sistem.')]] as const
const COLORS: [string, string | null][] = [['Pandan', null], [T('Laut'), '#1766C2'], ['Telang', '#5347D9'], [T('Manggis'), '#8B3A9E'], [T('Bunga raya'), '#C2255C'], [T('Karat'), '#B0480E'], [T('Zaitun'), '#66700F'], [T('Arang'), '#4A5A70']]
function Colors({ now }: { now: string | null }) {
  const [c, setC] = useState(now), t = useRef<any>(0), own = !!c && !COLORS.some(x => x[1]?.toLowerCase() === c.toLowerCase())
  const pick = (v: string | null, wait = 0) => { setC(v); setTheme(v); clearTimeout(t.current); t.current = setTimeout(async () => { if (!await act('PATCH', '/me', { theme: v }, T('Warna disimpan'))) { setC(now); setTheme(now) } }, wait) }
  const mini = (v: string | null) => <span className="mini-app" style={palette(v ?? DEFAULT) as CSSProperties} aria-hidden><i /><i /><i /><i /></span>
  return <section><h2>{T('Warna sistem')}</h2><p className="muted">{T('Hanya paparan anda yang berubah, pada semua peranti anda.')}</p><div className="colors" role="radiogroup" aria-label={T('Warna sistem')}>
    {COLORS.map(([l, v]) => { const on = !own && (c ?? '').toLowerCase() === (v ?? '').toLowerCase(); return <label key={l}><input type="radio" name="theme" checked={on} onChange={() => pick(v)} />{mini(v)}<b>{l}</b>{on && <Check />}</label> })}
    <label className={own ? 'own on' : 'own'}>{own ? mini(c) : <span className="mini-app any" aria-hidden><Pipette /></span>}<b>{T('Pilih sendiri')}</b>{own && <Check />}<input type="color" aria-label={T('Pilih warna sendiri')} value={c ?? DEFAULT.toLowerCase()} onChange={e => pick(e.target.value, 500)} /></label></div></section>
}
function Ways({ u }: { u: any }) {
  const { data: w } = useGet('/me/ways'), { data: o } = useGet('/auth/options'), [busy, setBusy] = useState(false), [p, setP] = useState({ current: '', password: '' }), [edit, setEdit] = useState(false)
  if (!w || !o) return <section><h2>{T('Cara log masuk')}</h2><Loading /></section>
  const count = +w.password + +!!w.google + w.passkeys.length + +w.pin, last = count < 2, stop = !w.fresh
  const run = async (fn: () => Promise<any>, msg = (x: any) => TS(x.message)) => { setBusy(true); try { await fn() } catch (x: any) { toast(msg(x), true) } setBusy(false); qc.invalidateQueries() }
  const add = () => run(async () => { await api('POST', '/me/passkeys', { response: await startRegistration({ optionsJSON: await api('POST', '/me/passkeys/options') }) }); toast(T('Passkey ditambah')) }, passkeyError)
  const drop = async (label: string, path: string) => { if (await ask(T('Buang {0}?', label), T('Buang'), T('Anda tidak boleh log masuk dengan cara ini lagi.'))) await act('DELETE', path, undefined, T('Dibuang')) }
  const out = async () => { await act('POST', '/auth/logout'); setTheme(null); location.href = '/' }
  return <section><h2>{T('Cara log masuk')}</h2>{stop && <div className="notice relog"><p>{T('Untuk keselamatan, log masuk semula sebelum menambah atau membuang cara log masuk.')}</p><button className="btn ghost" onClick={out}>{T('Log masuk semula')}</button></div>}
    <ul className="way-list">
      {(o.google || w.google) && <li><GoogleIcon /><span><b>Google</b><small>{w.google ?? T('Belum disambung')}</small></span>{w.google ? <button className="btn ghost red" disabled={busy || stop || last} onClick={() => drop('Google', '/me/google')}>{T('Buang')}</button> : <button className="btn ghost" disabled={busy || stop} onClick={() => run(() => toGoogle('/me/google'))}>{T('Sambung')}</button>}</li>}
      {w.passkeys.map((k: any) => <li key={k.id}><Fingerprint /><span><b>{T('Passkey {0}', k.name)}</b><small>{k.used_at ? T('Diguna {0}', ago(k.used_at)) : T('Ditambah {0}', ago(k.created_at))}</small></span><button className="btn ghost red" disabled={busy || stop || last} onClick={() => drop(T('Passkey {0}', k.name), `/me/passkeys/${encodeURIComponent(k.id)}`)}>{T('Buang')}</button></li>)}
      {o.passkey && canPasskey && <li><Fingerprint /><span><b>{w.passkeys.length ? T('Passkey lain') : 'Passkey'}</b><small>{T('Cap jari, muka atau PIN peranti')}</small></span><button className="btn ghost" disabled={busy || stop} onClick={add}>{T('Tambah')}</button></li>}
      {w.pin && <li><MailI /><span><b>{T('PIN email')}</b><small>{T('Dihantar ke {0}', u.email)}</small></span><em>{T('Sentiasa ada')}</em></li>}
      <li><KeyRound /><span><b>Password</b><small>{w.password ? T('Sudah ditetapkan') : T('Belum ditetapkan')}</small></span>{!edit && <button className="btn ghost" disabled={!w.password && stop} onClick={() => setEdit(true)}>{w.password ? T('Tukar') : T('Tetapkan')}</button>}</li></ul>
    {last && <p className="muted">{T('Anda ada satu cara log masuk sahaja. Tambah satu lagi supaya akaun tidak terkunci.')}</p>}
    {edit && <form className="stack pw-form" onSubmit={async e => { e.preventDefault(); if (await act('POST', '/me/password', w.password ? p : { password: p.password })) { setP({ current: '', password: '' }); setEdit(false); toast(T('Password disimpan. Peranti lain telah dilog keluar.')) } }}><input type="email" autoComplete="username" value={u.email} readOnly hidden />{w.password && <Row label={T('Password sekarang')}><input required autoFocus type="password" autoComplete="current-password" value={p.current} onChange={e => setP({ ...p, current: e.target.value })} /></Row>}<Row label={T('Password baru')} hint={T('Sekurang-kurangnya 8 aksara')}><input required type="password" autoFocus={!w.password} minLength={8} autoComplete="new-password" value={p.password} onChange={e => setP({ ...p, password: e.target.value })} /></Row><div className="form-end"><button className="btn">{T('Simpan password')}</button><button type="button" className="btn ghost" onClick={() => setEdit(false)}>{T('Batal')}</button></div></form>}</section>
}
export function Account() {
  const { data: u } = useGet('/me'), [name, setName] = useState<string>(u.name), [lv, setLv] = useState(u.mail), [note] = useState(() => new URLSearchParams(location.search).get('ok')), [bad] = useState(why), [, go] = useLocation()
  useEffect(() => { if (note === 'google') toast(T('Google disambung')); if (bad) toast(bad, true); if (note || bad) go('/akaun', { replace: true }) }, [])
  return <><header className="page-head acc-head"><Face name={u.name} id={u.id} size={56} /><div><h1>{u.name}</h1><p className="muted">{u.email}</p></div></header>{note === 'bersih' && <p className="notice">{T('Email anda kini disahkan. Password dan passkey lama dibuang kerana ia ditetapkan sebelum email disahkan. Tetapkan semula di bawah kalau perlu.')}</p>}<div className="hol-page">
    <div className="stack"><Colors now={u.theme} /><section><h2>{T('Bahasa dan nama')}</h2><form className="stack" onSubmit={async e => { e.preventDefault(); await act('PATCH', '/me', { name }, T('Nama disimpan')) }}><LangPick save /><Row label={T('Nama')}><input required maxLength={80} autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></Row><button className="btn" disabled={!name.trim() || name.trim() === u.name}>{T('Simpan')}</button></form></section></div>
    <div className="stack"><Ways u={u} /><section><h2>{T('Alert melalui email')}</h2>{!u.mail_on && <p className="notice">{T('Email belum disediakan pada server ini. Pilihan anda akan digunakan bila ia sedia.')}</p>}
      <div className="choices">{LEVEL.map(([k, l, d]) => <label key={k}><input type="radio" name="mail" checked={lv === k} onChange={async () => { setLv(k); if (!await act('PATCH', '/me', { mail: k }, T('Tetapan disimpan'))) setLv(u.mail) }} /><span><b>{l}</b><small>{d}</small></span></label>)}</div>
      <p className="muted">{T('Beberapa alert digabungkan dalam satu email. Alert yang sudah anda baca tidak dihantar, dan tiada email antara 10 malam dan 7 pagi.')}</p>
      {u.role === 'admin' && u.mail_on && <button className="btn ghost" onClick={() => act('POST', '/mail/test', undefined, T('Email ujian dihantar ke {0}', u.email))}><Send size={16} />{T('Hantar email ujian')}</button>}</section><MyPhone levels={LEVEL} /></div>
  </div></>
}
