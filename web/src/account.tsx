import { useState } from 'react'
import { useLocation } from 'wouter'
import { MailCheck, Send } from 'lucide-react'
import { lang, T, TS } from './i18n.ts'
import { act, api, qc, toast, useGet } from './lib.ts'
import { AuthFrame } from './pages.tsx'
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
export function Account() {
  const { data: u } = useGet('/me'), [name, setName] = useState<string>(u.name), [lv, setLv] = useState(u.mail), [p, setP] = useState({ current: '', password: '' })
  return <><header className="page-head acc-head"><Face name={u.name} id={u.id} size={56} /><div><h1>{u.name}</h1><p className="muted">{u.email}</p></div></header><div className="hol-page">
    <section><h2>{T('Alert melalui email')}</h2>{!u.mail_on && <p className="notice">{T('Email belum disediakan pada server ini. Pilihan anda akan digunakan bila ia sedia.')}</p>}
      <div className="choices">{LEVEL.map(([k, l, d]) => <label key={k}><input type="radio" name="mail" checked={lv === k} onChange={async () => { setLv(k); if (!await act('PATCH', '/me', { mail: k }, T('Tetapan disimpan'))) setLv(u.mail) }} /><span><b>{l}</b><small>{d}</small></span></label>)}</div>
      <p className="muted">{T('Beberapa alert digabungkan dalam satu email. Alert yang sudah anda baca tidak dihantar, dan tiada email antara 10 malam dan 7 pagi.')}</p>
      {u.role === 'admin' && u.mail_on && <button className="btn ghost" onClick={() => act('POST', '/mail/test', undefined, T('Email ujian dihantar ke {0}', u.email))}><Send size={16} />{T('Hantar email ujian')}</button>}</section>
    <div className="stack"><section><h2>{T('Bahasa dan nama')}</h2><form className="stack" onSubmit={async e => { e.preventDefault(); await act('PATCH', '/me', { name }, T('Nama disimpan')) }}><LangPick save /><Row label={T('Nama')}><input required maxLength={80} autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></Row><button className="btn" disabled={!name.trim() || name.trim() === u.name}>{T('Simpan')}</button></form></section>
      <section><h2>{T('Tukar password')}</h2><form className="stack" onSubmit={async e => { e.preventDefault(); if (await act('POST', '/me/password', p)) { setP({ current: '', password: '' }); toast(T('Password ditukar. Peranti lain telah dilog keluar.')) } }}><input type="email" autoComplete="username" value={u.email} readOnly hidden /><Row label={T('Password sekarang')}><input required type="password" autoComplete="current-password" value={p.current} onChange={e => setP({ ...p, current: e.target.value })} /></Row><Row label={T('Password baru')} hint={T('Sekurang-kurangnya 8 aksara')}><input required type="password" minLength={8} autoComplete="new-password" value={p.password} onChange={e => setP({ ...p, password: e.target.value })} /></Row><button className="btn">{T('Tukar password')}</button></form></section></div>
  </div></>
}
