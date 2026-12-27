// Pengesahan dua langkah: skrin semasa log masuk, kad di halaman Akaun, dan skrin bila syarikat mewajibkannya.
import { useEffect, useState } from 'react'
import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { Copy, Download, Fingerprint, KeyRound, LogOut, ShieldCheck, Smartphone } from 'lucide-react'
import { chosen, lang, setLang, T, TS } from './i18n.ts'
import { act, api, qc, toast, useGet } from './lib.ts'
import { AuthFrame, canPasskey, enter, passkeyError, Pin } from './auth.tsx'
import { ask, SheetFoot } from './controls.tsx'
import { Qr } from './install.tsx'
import { setTheme } from './theme.ts'
import { Loading, Problem, Row, Sheet } from './ui.tsx'

const out = async () => { await act('POST', '/auth/logout'); setTheme(null); location.href = '/' }
export function TwoStep() {
  const [old, setOld] = useState(false), [v, setV] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const send = async (code: string) => { try { enter(await api('POST', '/auth/two', { code })) } catch (e: any) { if (e.status === 401) { toast(TS(e.message), true); setTimeout(() => location.replace('/'), 1800) } throw e } }
  const alt = (l: string, f: () => void) => <div className="auth-alt"><button type="button" className="link" onClick={f}>{l}</button><button type="button" className="link" onClick={() => location.replace('/')}>{T('Kembali ke log masuk')}</button></div>
  return <AuthFrame>{!old ? <Pin onDone={send} head={<><ShieldCheck size={46} /><h1>{T('Satu langkah lagi')}</h1><p>{T('Buka app authenticator anda dan masukkan 6 nombor untuk Selaras.')}</p></>} alt={alt(T('Guna kod pemulihan'), () => setOld(true))} />
    : <form className="stack sent" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await send(v) } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}><KeyRound size={46} /><h1>{T('Kod pemulihan')}</h1><p>{T('Masukkan satu daripada kod yang anda simpan semasa menghidupkan 2FA. Setiap kod boleh diguna sekali.')}</p><Row label={T('Kod pemulihan')}><input required autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} placeholder="abcde-fghij" value={v} onChange={e => setV(e.target.value)} /></Row>{err && <p className="err" role="alert">{err}</p>}<button className="btn big" disabled={busy || v.trim().length < 6}>{T('Sahkan')}</button>{alt(T('Guna app authenticator'), () => { setOld(false); setErr('') })}</form>}</AuthFrame>
}

const Codes = ({ list }: { list: string[] }) => {
  const text = list.join('\n'), copy = async () => { try { await navigator.clipboard.writeText(text); toast(T('Kod disalin')) } catch { toast(T('Salin kod secara manual'), true) } }
  const save = () => { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([T('Kod pemulihan Selaras. Setiap kod boleh diguna sekali.') + '\n\n' + text + '\n'], { type: 'text/plain' })); a.href = u; a.download = 'selaras-kod-pemulihan.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000) }
  return <><p>{T('Simpan 10 kod ini di tempat selamat. Guna satu kalau phone anda hilang. Kod ini tidak akan ditunjukkan lagi.')}</p><ul className="sf-codes">{list.map(c => <li key={c}><code>{c}</code></li>)}</ul><div className="form-end"><button type="button" className="btn ghost" onClick={copy}><Copy size={16} />{T('Salin semua')}</button><button type="button" className="btn ghost" onClick={save}><Download size={16} />{T('Muat turun')}</button></div></>
}
function Setup({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<{ secret: string; uri: string } | null>(null), [err, setErr] = useState<any>(null), [codes, setCodes] = useState<string[] | null>(null), [kept, setKept] = useState(false)
  useEffect(() => { api('POST', '/me/two/setup').then(setS, setErr) }, [])
  const done = () => { onClose(); qc.invalidateQueries() }
  // Kod hanya dipaparkan sekali, jadi panel tidak boleh ditutup secara tidak sengaja sebelum kod disimpan.
  if (codes) return <Sheet title={T('2FA sudah hidup')} onClose={() => { if (kept) done(); else toast(T('Tandakan bahawa kod sudah disimpan dahulu'), true) }}><div className="stack"><Codes list={codes} /><label className="check"><input type="checkbox" checked={kept} onChange={e => setKept(e.target.checked)} />{T('Saya sudah simpan kod ini')}</label><div className="sheet-foot"><button className="btn" disabled={!kept} onClick={done}>{T('Selesai')}</button></div></div></Sheet>
  return <Sheet title={T('Hidupkan 2FA')} onClose={onClose}>{err ? <Problem e={err} /> : !s ? <Loading /> : <div className="sf-set"><ol className="ch-steps">
    <li><span><b>{T('Buka app authenticator di phone')}</b><small>{T('Contohnya Google Authenticator, Microsoft Authenticator atau 1Password.')}</small></span></li>
    <li><span><b>{T('Imbas kod QR ini')}</b><Qr text={s.uri} /><a className="btn ghost sf-app" href={s.uri}><Smartphone size={17} />{T('Buka app authenticator')}</a><details><summary>{T('Tak boleh imbas? Taip kunci ini')}</summary><code className="sf-key">{s.secret.match(/.{4}/g)!.join(' ')}</code></details></span></li>
    <li className="sf-pin"><span><b>{T('Masukkan 6 nombor daripada app')}</b><Pin head={<></>} alt={<></>} onDone={async code => setCodes((await api('POST', '/me/two', { code })).codes)} /></span></li></ol></div>}</Sheet>
}
function Prove({ off, onClose }: { off: boolean; onClose: () => void }) {
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [codes, setCodes] = useState<string[] | null>(null)
  if (codes) return <Sheet title={T('Kod pemulihan baru')} onClose={onClose}><div className="stack"><Codes list={codes} /><div className="sheet-foot"><button className="btn" onClick={onClose}>{T('Selesai')}</button></div></div></Sheet>
  return <Sheet title={off ? T('Matikan 2FA') : T('Kod pemulihan baru')} onClose={onClose} small><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); const r = await act('POST', off ? '/me/two/off' : '/me/two/codes', { code }, off ? T('2FA dimatikan') : undefined); setBusy(false); if (r) off ? onClose() : setCodes(r.codes) }}><p>{off ? T('Akaun anda akan kembali kepada satu langkah sahaja.') : T('Kod lama tidak boleh digunakan lagi selepas ini.')}</p><Row label={T('Kod daripada app, atau kod pemulihan')}><input required autoFocus autoComplete="one-time-code" maxLength={20} value={code} onChange={e => setCode(e.target.value)} /></Row><SheetFoot><button className={off ? 'btn danger' : 'btn'} disabled={busy || code.trim().length < 6}>{off ? T('Matikan') : T('Buat kod baru')}</button></SheetFoot></form></Sheet>
}
export function TwoCard() {
  const { data: d } = useGet('/me/two'), [open, setOpen] = useState<'set' | 'off' | 'codes' | null>(null); if (!d) return <section><h2>{T('Pengesahan dua langkah')}</h2><Loading /></section>
  return <section className="sf-card"><header><span className={d.on ? 'sf-ic on' : 'sf-ic'}><ShieldCheck /></span><div><h2>{T('Pengesahan dua langkah')}</h2><p className="muted">{d.on ? T('Hidup. Kod daripada app diminta setiap kali log masuk.') : T('Walaupun password anda dicuri, orang lain tetap tidak boleh masuk.')}</p></div></header>
    {d.on ? <><p className={d.left < 3 ? 'notice' : 'muted'}>{T('{0} kod pemulihan lagi', d.left)}</p><div className="form-end"><button className="btn ghost" onClick={() => setOpen('codes')}><KeyRound size={16} />{T('Buat kod baru')}</button><button className="btn plain red" onClick={() => setOpen('off')}>{T('Matikan')}</button></div></>
      : <button className="btn ghost" onClick={async () => { if (d.fresh) setOpen('set'); else if (await ask(T('Log masuk semula dahulu?'), T('Log masuk semula'), T('Untuk keselamatan, log masuk semula sebelum menyediakannya.'), true)) out() }}><ShieldCheck size={17} />{T('Hidupkan 2FA')}</button>}
    {d.keys > 0 && !d.on && <p className="muted">{T('Log masuk dengan passkey sudah dikira dua langkah.')}</p>}
    {open === 'set' ? <Setup onClose={() => setOpen(null)} /> : open && <Prove off={open === 'off'} onClose={() => { setOpen(null); qc.invalidateQueries() }} />}</section>
}
export function TwoGate({ u }: { u: any }) {
  const { data: d } = useGet('/me/two'), [set, setSet] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  useEffect(() => { if (u.lang) setLang(u.lang); else act('PATCH', '/me', { lang: chosen() ?? lang }); setTheme(u.theme) }, [])
  const run = async (f: () => Promise<any>) => { setBusy(true); setErr(''); try { await f(); qc.clear(); location.replace('/') } catch (e) { setErr(passkeyError(e)); setBusy(false) } }
  const use = () => run(async () => api('POST', '/auth/passkey', { response: await startAuthentication({ optionsJSON: await api('POST', '/auth/passkey/options') }) }))
  const add = () => run(async () => api('POST', '/me/passkeys', { response: await startRegistration({ optionsJSON: await api('POST', '/me/passkeys/options') }) }))
  const others = u.orgs.filter((o: any) => o.id !== u.org_id)
  return <AuthFrame><div className="stack sf-gate"><span className="sf-ic on big"><ShieldCheck /></span><h1>{T('Tambah langkah kedua')}</h1><p>{T('{0} mewajibkan dua langkah untuk log masuk. Ini mengambil masa kira-kira seminit.', u.org_name)}</p>
    {!d ? <Loading /> : d.keys > 0 ? <button className="btn big" disabled={busy} onClick={use}><Fingerprint size={20} />{T('Masuk dengan passkey')}</button>
      : !d.fresh ? <><p className="notice">{T('Untuk keselamatan, log masuk semula sebelum menyediakannya.')}</p><button className="btn big" onClick={out}>{T('Log masuk semula')}</button></>
      : <div className="sf-pick">{canPasskey && <button disabled={busy} onClick={add}><Fingerprint /><span><b>{T('Guna passkey')}</b><small>{T('Cap jari, muka atau PIN peranti ini. Paling mudah.')}</small></span></button>}<button disabled={busy} onClick={() => setSet(true)}><Smartphone /><span><b>{T('Guna app authenticator')}</b><small>{T('Kod 6 nombor daripada app di phone.')}</small></span></button></div>}
    {err && <p className="err" role="alert">{err}</p>}
    <div className="auth-alt">{others.map((o: any) => <button key={o.id} type="button" className="link" onClick={async () => { if (await act('POST', '/auth/switch', { org_id: o.id })) location.href = '/' }}>{T('Buka {0}', o.name)}</button>)}<button type="button" className="link" onClick={out}><LogOut size={16} /> {T('Log keluar')}</button></div>
    {set && <Setup onClose={() => { setSet(false); qc.invalidateQueries() }} />}</div></AuthFrame>
}
