import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'wouter'
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { Fingerprint, KeyRound, MailCheck, Mail as MailI } from 'lucide-react'
import { lang, T, TS } from './i18n.ts'
import { api, qc, useGet } from './lib.ts'
import { LangPick, Loading, Problem, Row } from './ui.tsx'
import { AuthLoom } from './art.tsx'
import { Forgot } from './account.tsx'

export const AuthFrame = ({ children }: { children: ReactNode }) => <main className="auth"><div className="auth-art" aria-hidden><AuthLoom /></div><div className="auth-form"><div className="auth-top"><div className="brand"><img src="/icon.svg" alt="" width="40" height="40" />Selaras</div><LangPick /></div>{children}</div></main>
export const GoogleIcon = () => <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden><path fill="#EA4335" d="M24 9.500c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z" /><path fill="#4285F4" d="M46.980 24.550c0-1.570-.15-3.090-.38-4.550H24v9.020h12.940c-.58 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z" /><path fill="#FBBC05" d="M10.530 28.590c-.48-1.450-.76-2.990-.76-4.590s.27-3.140.76-4.590l-7.980-6.190C.920 16.460 0 20.120 0 24c0 3.880.920 7.540 2.560 10.780l7.970-6.190z" /><path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z" /></svg>
const WHY: Record<string, string> = {
  google_batal: T('Log masuk Google dibatalkan.'), google_gagal: T('Log masuk Google tak berjaya. Cuba sekali lagi.'), google_email: T('Akaun Google ini tiada email yang disahkan.'),
  google_sambung: T('Email ini sudah ada akaun. Log masuk cara biasa dahulu, kemudian sambungkan Google di halaman Akaun.'), google_lain: T('Akaun Google ini atau akaun Selaras itu sudah ada sambungan lain.'),
  jemputan: T('Jemputan tak dapat digunakan dengan akaun ini. Guna email yang dijemput atau minta jemputan baru.'),
}
export const why = () => { const k = new URLSearchParams(location.search).get('ralat'); return k ? WHY[k] ?? T('Ada masalah') : '' }
export const passkeyError = (e: any) => e.status !== undefined ? TS(e.message) : e.name === 'InvalidStateError' ? T('Peranti ini sudah ada passkey untuk akaun ini.') : e.name === 'NotAllowedError' || e.name === 'AbortError' ? T('Passkey dibatalkan, atau tiada passkey pada peranti ini.') : T('Peranti atau browser ini tidak dapat guna passkey.')
export const canPasskey = browserSupportsWebAuthn()
export const toGoogle = async (path = '/auth/google', body: object = {}) => { location.href = (await api('POST', path, body)).url }
export const enter = (r: any) => { qc.clear(); if (r?.two) return location.replace('/dua-langkah'); if (r?.join) return location.replace('/daftar'); location.replace(r?.cleared ? '/akaun?ok=bersih' : sessionStorage.getItem('ke') ?? '/') }

// Enam petak, satu input sebenar. Telefon boleh isi PIN terus daripada email.
export function Pin({ email, onDone, resend, back, head, alt }: { email?: string; onDone: (pin: string) => Promise<void>; resend?: () => Promise<void>; back?: () => void; head?: ReactNode; alt?: ReactNode }) {
  const [v, setV] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [left, setLeft] = useState(60), box = useRef<HTMLInputElement>(null)
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t) }, [left])
  const send = async (pin: string) => { setBusy(true); setErr(''); try { await onDone(pin) } catch (x: any) { setErr(TS(x.message)); setV(''); setBusy(false); setTimeout(() => box.current?.focus()) } }
  return <form className="stack sent" onSubmit={e => { e.preventDefault(); if (v.length === 6) send(v) }}>{head ?? <><MailCheck size={46} /><h1>{T('Masukkan PIN')}</h1><p>{T('Kami hantar 6 nombor ke {0}. PIN sah selama 10 minit.', email)}</p></>}
    <label className={err ? 'pin bad' : 'pin'}><span className="sr">{T('PIN 6 nombor')}</span><input ref={box} autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={v} disabled={busy} onChange={e => { const n = e.target.value.replace(/\D/g, '').slice(0, 6); setV(n); if (n.length === 6) send(n) }} />{Array.from({ length: 6 }, (_, k) => <i key={k} aria-hidden className={k < v.length ? 'on' : k === v.length ? 'now' : ''}>{v[k]}</i>)}</label>
    {err && <p className="err" role="alert">{err}</p>}<button className="btn big" disabled={busy || v.length < 6}>{T('Sahkan')}</button>
    {alt ?? <div className="auth-alt"><button type="button" className="link" onClick={back}>{T('Tukar email')}</button><button type="button" className="link" disabled={left > 0} onClick={async () => { setErr(''); setV(''); try { await resend!(); setLeft(60); box.current?.focus() } catch (x: any) { setErr(TS(x.message)) } }}>{left > 0 ? T('Hantar semula dalam {0} saat', left) : T('Hantar PIN semula')}</button></div>}</form>
}

type Way = 'pin' | 'passkey' | 'password'
export function Auth({ token }: { token?: string }) {
  const { data: inv, error } = useGet(token ? `/invites/${token}` : null), { data: o, error: oe } = useGet('/auth/options'), [mode, setMode] = useState<'login' | 'signup'>('login')
  const [f, setF] = useState({ name: '', email: '', password: '', workspace: '' }), [pick, setPick] = useState<Way | null>(null), [pinned, setPinned] = useState(false), [forgot, setForgot] = useState(false), [err, setErr] = useState(why), [busy, setBusy] = useState(false)
  // Ingat halaman yang dituju, contohnya link daripada email, supaya ia dibuka selepas log masuk.
  useEffect(() => { if (location.search.includes('ralat=')) history.replaceState(null, '', location.pathname); else if (!token && location.pathname + location.search !== '/') sessionStorage.setItem('ke', location.pathname + location.search) }, [])
  if (forgot) return <Forgot start={f.email} back={() => { setForgot(false); setPick('password') }} />
  if (error || oe) return <AuthFrame><Problem e={error ?? oe} /></AuthFrame>
  if (!o || (token && !inv)) return <AuthFrame><Loading /></AuthFrame>
  const fresh = inv ? !inv.existing : mode === 'signup', keys = o.passkey && canPasskey, email = inv?.email ?? f.email, invite = token ? { invite: token } : {}
  const ways = ([['pin', T('PIN email'), MailI, o.mail], ['passkey', 'Passkey', Fingerprint, keys && fresh], ['password', 'Password', KeyRound, true]] as const).filter(w => w[3]), way: Way = ways.find(w => w[0] === pick)?.[0] ?? ways[0][0]
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: any) => setF({ ...f, [k]: e.target.value }) }), who = { name: f.name, ...(inv ? invite : { workspace: f.workspace }) }
  const run = async (fn: () => Promise<any>, msg = (x: any) => TS(x.message)) => { setBusy(true); setErr(''); try { await fn() } catch (x: any) { setErr(msg(x)) } setBusy(false) }
  const askPin = () => api('POST', '/auth/pin', { email, lang })
  const byKey = () => run(async () => enter(await api('POST', '/auth/passkey', { response: await startAuthentication({ optionsJSON: await api('POST', '/auth/passkey/options') }), ...invite })), passkeyError)
  const send = (e: any) => { e.preventDefault()
    if (way === 'pin') return run(async () => { await askPin(); setPinned(true) })
    if (way === 'passkey') return run(async () => enter(await api('POST', '/auth/passkey/signup', { response: await startRegistration({ optionsJSON: await api('POST', '/auth/passkey/signup/options', { ...who, email }) }) })), passkeyError)
    return run(async () => enter(await (inv ? api('POST', `/invites/${token}/accept`, { password: f.password, ...(fresh ? { name: f.name } : {}) }) : api('POST', `/auth/${mode}`, fresh ? f : { email, password: f.password }))))
  }
  if (pinned) return <AuthFrame><Pin email={email} resend={askPin} back={() => setPinned(false)} onDone={async pin => enter(await api('POST', '/auth/pin/verify', { pin, ...invite, ...(fresh ? who : {}) }))} /></AuthFrame>
  const flip = (m: typeof mode) => { setMode(m); setErr(''); setPick(null) }
  return <AuthFrame><form className="stack" onSubmit={send}><h1>{inv?.project ? T('Lihat project {0}', inv.project) : inv ? T('Sertai {0}', inv.org_name) : fresh ? T('Buka ruang kerja syarikat') : T('Semua team, satu tempat kerja')}</h1>{inv && <p>{inv.project ? T('{0} jemput anda sebagai tetamu, melalui {1}.', inv.org_name, inv.email) : inv.email}</p>}
    {(o.google || (keys && !fresh)) && <><div className="ways-in">{o.google && <button type="button" className="btn ghost big" disabled={busy} onClick={() => run(() => toGoogle('/auth/google', invite))}><GoogleIcon />{T('Teruskan dengan Google')}</button>}{keys && !fresh && <button type="button" className="btn ghost big" disabled={busy} onClick={byKey}><Fingerprint size={20} />{T('Masuk dengan passkey')}</button>}</div><p className="or"><span>{inv ? T('atau') : T('atau dengan email')}</span></p></>}
    {fresh && <Row label={T('Nama anda')}><input required maxLength={80} autoComplete="name" {...bind('name')} /></Row>}{fresh && !inv && <Row label={T('Nama syarikat')}><input required maxLength={80} autoComplete="organization" {...bind('workspace')} /></Row>}{!inv && <Row label="Email"><input required type="email" autoComplete={way === 'password' && !fresh ? 'username' : 'email'} {...bind('email')} /></Row>}
    {fresh && ways.length > 1 && <fieldset className="ways"><legend>{T('Cara log masuk')}</legend>{ways.map(([k, l, I]) => <label key={k}><input type="radio" name="way" checked={way === k} onChange={() => { setPick(k); setErr('') }} /><I size={22} /><b>{l}</b></label>)}<small>{way === 'pin' ? T('Kami hantar 6 nombor ke email setiap kali anda log masuk.') : way === 'passkey' ? T('Guna cap jari, muka atau PIN peranti. Tiada apa untuk diingat.') : T('Sekurang-kurangnya 8 aksara. Boleh ditukar bila-bila masa.')}</small></fieldset>}
    {way === 'password' && <Row label="Password" hint={fresh && ways.length < 2 ? T('Sekurang-kurangnya 8 aksara') : undefined}><input required type="password" minLength={fresh ? 8 : 1} autoComplete={fresh ? 'new-password' : 'current-password'} {...bind('password')} /></Row>}
    {err && <p className="err" role="alert">{err}</p>}<button className="btn big" disabled={busy}>{way === 'pin' ? T('Hantar PIN') : inv ? T('Sertai') : fresh ? T('Buka akaun') : T('Log masuk')}</button>
    {!fresh && <div className="auth-alt">{o.mail && <button type="button" className="link" onClick={() => { setPick(way === 'pin' ? 'password' : 'pin'); setErr('') }}>{way === 'pin' ? T('Guna password') : T('Guna PIN email')}</button>}{way === 'password' && !inv && <button type="button" className="link" onClick={() => { setForgot(true); setErr('') }}>{T('Lupa password?')}</button>}</div>}
    {!inv && <p className="auth-flip">{fresh ? T('Sudah ada akaun?') : T('Syarikat baru?')} <button type="button" className="link" onClick={() => flip(fresh ? 'login' : 'signup')}>{fresh ? T('Log masuk') : T('Buka akaun')}</button></p>}</form></AuthFrame>
}
// Email sudah disahkan melalui Google atau PIN, tetapi belum ada akaun.
export function Join() {
  const { data, error } = useGet('/auth/join'), [name, setName] = useState<string | null>(null), [workspace, setW] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [, go] = useLocation()
  if (error) return <AuthFrame><div className="stack"><Problem e={error} /><button className="btn" onClick={() => go('/', { replace: true })}>{T('Kembali ke log masuk')}</button></div></AuthFrame>
  if (!data) return <AuthFrame><Loading /></AuthFrame>
  return <AuthFrame><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { enter(await api('POST', '/auth/join', { name: name ?? data.name, ...(data.org_name ? {} : { workspace }) })) } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}><h1>{data.org_name ? T('Sertai {0}', data.org_name) : T('Satu langkah lagi')}</h1><p>{T('{0} belum ada akaun. Lengkapkan ini untuk mula.', data.email)}</p>
    <Row label={T('Nama anda')}><input required maxLength={80} autoComplete="name" value={name ?? data.name} onChange={e => setName(e.target.value)} /></Row>{!data.org_name && <Row label={T('Nama syarikat')} hint={T('Syarikat anda sudah guna Selaras? Minta admin hantar jemputan.')}><input required maxLength={80} autoComplete="organization" value={workspace} onChange={e => setW(e.target.value)} /></Row>}
    {err && <p className="err" role="alert">{err}</p>}<button className="btn big" disabled={busy}>{data.org_name ? T('Sertai') : T('Buka akaun')}</button><button type="button" className="link" onClick={() => go('/', { replace: true })}>{T('Guna email lain')}</button></form></AuthFrame>
}
