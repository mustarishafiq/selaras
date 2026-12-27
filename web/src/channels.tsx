// Tetapan syarikat: satu tab untuk setiap saluran alert. Bahagian bawah ialah kad Alert di halaman Akaun.
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, CircleCheck, KeyRound, Layers, Lock, Mail as MailI, MoreHorizontal, Pencil, Send, Smartphone, TriangleAlert, Unplug } from 'lucide-react'
import { Link } from 'wouter'
import { alertText, phoneOf, showPhone } from '../../shared/wa.ts'
import { translate } from '../../shared/i18n.ts'
import { lang, T, TS } from './i18n.ts'
import { act, ago, api, me, qc, toast, useGet } from './lib.ts'
import { ask, Menu, SheetFoot, type MenuItem } from './controls.tsx'
import { Empty, Face, Loading, Problem, Row, Sheet } from './ui.tsx'
import { WaIcon, WaPage } from './wa.tsx'
import { can, LockBtn, Locked } from './lock.tsx'
import { PlanPage } from './plan.tsx'
import { DeviceLine } from './phone.tsx'
import { AiIcon, AiPage } from './ai.tsx'
import { BackupIcon, BackupPage } from './backup.tsx'
import { SafeIcon, SafePage } from './safe.tsx'
import { ApiIcon, HookIcon, HookPage, KeysPage } from './connect.tsx'

export const TgIcon = ({ size = 24 }: { size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="#1D8FCB" aria-hidden="true"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" /></svg>
const MailIcon = ({ size = 24 }: { size?: number }) => <MailI size={size} className="ch-mail" aria-hidden />
const CH = [['whatsapp', 'WhatsApp', WaIcon], ['telegram', 'Telegram', TgIcon], ['email', 'Email', MailIcon], ['webhook', 'Webhook', HookIcon], ['api', 'API', ApiIcon], ['ai', T('Pembantu AI'), (x: { size?: number }) => <AiIcon {...x} />], ['keselamatan', T('Keselamatan'), SafeIcon], ['backup', 'Backup', BackupIcon]] as const

// ---- Kepingan yang dikongsi oleh setiap saluran
export const State = ({ s, title, children }: { s: 'ok' | 'bad' | 'wait'; title: string; children: ReactNode }) => <p className={`wa-st ${s}`} role="status">{s === 'bad' ? <TriangleAlert /> : s === 'ok' ? <CircleCheck /> : <Smartphone />}<span><b>{title}</b>{children}</span></p>
export const last = (at: string | null) => at ? T('Mesej terakhir {0}', ago(at)) : T('Belum ada mesej dihantar')
export const linked = (list: any[]) => !!list.find(x => x.id === me().id)?.on
export const NoUrl = () => <p className="notice">{T('Selaras ini belum ada alamat web. Tetapkan APP_URL pada server dahulu supaya link dalam mesej boleh dibuka.')}</p>
export const Why = ({ own }: { own?: boolean }) => <ul className="wa-why"><li><Check />{T('Digabung dalam satu mesej, tiada spam')}</li><li><Check />{T('Senyap dari 10 malam hingga 7 pagi')}</li>{own && <li><Check />{T('Setiap orang sambung akaun sendiri')}</li>}</ul>
export const People = ({ list }: { list: any[] }) => <section><h2>{T('Siapa sudah sambung')}</h2><p className="muted">{T('{0} daripada {1} orang. Setiap orang sambung sendiri di halaman Akaun.', list.filter(x => x.on).length, list.length)}</p><ul className="wa-ppl">{list.map(x => <li key={x.id} className={x.on ? 'on' : ''}><span><Face name={x.name} id={x.id} size={36} />{x.on && <i><Check /></i>}</span><small>{x.name.split(' ')[0]}<span className="sr">{x.on ? T('sudah sambung') : T('belum sambung')}</span></small></li>)}</ul></section>
const sample = () => { const u = me(), o = location.origin, rows = lang === 'en' ? ['WEB-12 assigned to you: Fix login', 'FIN-4 is overdue: Annual software licence'] : ['Ditugaskan kepada anda: WEB-12 Betulkan login', 'Kerja lewat: FIN-4 Lesen software tahunan']; return { org: u.org_name, rows, n: translate(lang, '{0} alert baru', 2), m: alertText((k, ...a) => translate(lang, k, ...a), u.name, u.org_name, rows.map(text => ({ text, href: o })), o) } }

// Ralat borang mungkin berada di bawah skrin phone.
export const seen = (e: HTMLElement | null) => { e?.scrollIntoView({ block: 'nearest' }) }

// ---- Telegram
function TgPage() {
  const { data: d, error } = useGet('/telegram'), [form, setForm] = useState(false); if (error) return <Problem e={error} />; if (!d) return <Loading />
  const c = d.conf, x = sample()
  return <><div className="wa-page"><div className="stack"><section className="wa-main"><header className="wa-h"><TgIcon size={30} /><h2>{T('Alert Telegram')}</h2>{c && <Menu label={T('Pilihan Telegram')} className="icon" trigger={<MoreHorizontal />} items={[{ label: T('Tukar bot atau token'), icon: <KeyRound />, on: () => setForm(true) }, { label: T('Putuskan sambungan'), icon: <Unplug />, red: true, on: async () => { if (await ask(T('Putuskan Telegram?'), T('Putuskan'), T('Tiada lagi alert dihantar melalui Telegram. Setiap orang perlu menyambung semula kalau ia dihidupkan kemudian.'))) act('DELETE', '/telegram', undefined, T('Sambungan diputuskan')) } }]} />}</header>
    {!c ? <><p>{T('Percuma dan tanpa template. Buat satu bot untuk syarikat, kemudian setiap orang tekan Start sekali sahaja.')}</p><Why own />{!d.url && <NoUrl />}<button className="btn" disabled={!d.url} onClick={() => setForm(true)}>{T('Sambung Telegram')}</button></>
      : <><State s={c.error ? 'bad' : 'ok'} title={c.error ? T('Alert terhenti') : T('Sedia menghantar')}>{c.error ? TS(c.error) : last(c.sent_at)}</State><dl className="wa-dl"><div><dt>Bot</dt><dd>@{c.username}</dd></div></dl>
        {c.error ? <button className="btn" onClick={() => setForm(true)}>{T('Baiki sambungan')}</button> : linked(d.people) ? <button className="btn ghost" onClick={() => act('POST', '/telegram/test', undefined, T('Mesej ujian dihantar'))}><Send size={16} />{T('Hantar mesej ujian')}</button> : <Link className="btn" href="/akaun">{T('Sambungkan Telegram saya')}</Link>}</>}</section>
    {c && <People list={d.people} />}</div>
    <figure className="wa-chat tg" aria-label={T('Contoh mesej')}><div className="wa-bub"><p><b>Selaras, {x.org}</b></p><p /><p>{x.n}</p>{x.rows.map(r => <div key={r}><p /><p><u>{r}</u></p></div>)}<time>9:41</time></div></figure></div>
    {form && <TgForm now={c} onClose={() => setForm(false)} />}</>
}
function TgForm({ now, onClose }: { now: any; onClose: () => void }) {
  const [token, setToken] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  return <Sheet title={T('Sambung Telegram')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { const r = await api('PUT', '/telegram', { token }); await qc.invalidateQueries(); toast(T('@{0} disambung', r.username)); onClose() } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}>
    <ol className="ch-steps"><li><span>{T('Buka BotFather, bot rasmi Telegram untuk membuat bot.')}<a className="btn ghost" href="https://t.me/BotFather" target="_blank" rel="noreferrer">{T('Buka BotFather')}<ArrowUpRight size={16} /></a></span></li><li><span>{T('Hantar /newbot dan beri nama, contohnya "Selaras {0}".', me().org_name)}</span></li><li><span>{T('Salin token yang BotFather beri dan tampal di sini.')}</span></li></ol>
    <Row label={T('Token bot')} hint={T('Contoh: 123456789:AAE...')}><input type="password" required autoComplete="new-password" spellCheck={false} value={token} onChange={e => setToken(e.target.value)} /></Row>
    {now && <p className="notice">{T('Kalau ini bot yang lain, setiap orang perlu tekan Start sekali lagi.')}</p>}{err && <p className="err" role="alert" ref={seen}>{err}</p>}
    <p className="muted">{T('Nama syarikat, tajuk kerja dan link akan dihantar melalui {0}.', 'Telegram')}</p>
    <SheetFoot><button className="btn" disabled={busy || !token.trim()}>{busy ? T('Menyemak') : T('Semak dan sambung')}</button></SheetFoot></form></Sheet>
}

// ---- Email
function MailPage() {
  const { data: d, error } = useGet('/mail'), [form, setForm] = useState(false), u = me(); if (error) return <Problem e={error} />; if (!d) return <Loading />
  const c = d.conf, x = sample(), test = () => act('POST', '/mail/test', undefined, T('Email ujian dihantar ke {0}', u.email))
  return <><div className="wa-page"><div className="stack"><section className="wa-main"><header className="wa-h"><MailIcon size={28} /><h2>{T('Alert email')}</h2>{c && <Menu label={T('Pilihan email')} className="icon" trigger={<MoreHorizontal />} items={[{ label: T('Ubah tetapan SMTP'), icon: <Pencil />, on: () => setForm(true) }, { label: T('Buang email syarikat'), icon: <Unplug />, red: true, on: async () => { if (await ask(T('Buang email syarikat?'), T('Buang'), d.server ? T('Alert akan dihantar dari email Selaras semula.') : T('Tiada lagi alert dihantar melalui email.'))) act('DELETE', '/mail', undefined, T('Email syarikat dibuang')) } }]} />}</header>
    {c ? <><State s={c.error ? 'bad' : 'ok'} title={c.error ? T('Email syarikat terhenti') : T('Sedia menghantar')}>{c.error ? <>{TS(c.error)}{d.server && ' ' + T('Buat sementara, alert dihantar dari email Selaras.')}</> : last(c.sent_at)}</State><dl className="wa-dl"><div><dt>{T('Penghantar')}</dt><dd>{c.sender_name}, {c.sender}</dd></div><div><dt>Server</dt><dd>{c.host}:{c.port}</dd></div></dl>
      {c.error ? <button className="btn" onClick={() => setForm(true)}>{T('Baiki sambungan')}</button> : <button className="btn ghost" onClick={test}><Send size={16} />{T('Hantar email ujian')}</button>}</>
      : d.server ? <><State s="ok" title={T('Sedia menghantar')}>{T('Guna email Selaras.')}</State><p>{T('Guna email syarikat sendiri supaya alert dan jemputan sampai dengan nama yang team kenal.')}</p><div className="form-end"><button className="btn" onClick={() => setForm(true)}>{T('Guna email syarikat')}</button><button className="btn ghost" onClick={test}><Send size={16} />{T('Hantar email ujian')}</button></div></>
      : <><p>{T('Sambung email syarikat untuk menghantar alert dan jemputan. Setiap orang terima di email akaun masing-masing.')}</p><Why />{!d.url && <NoUrl />}<button className="btn" disabled={!d.url} onClick={() => setForm(true)}>{T('Sambung email')}</button></>}</section>
    {(c || d.server) && <p className="muted ch-note">{T('PIN log masuk, reset password dan amaran keselamatan tidak menggunakan email syarikat.')}</p>}</div>
    <figure className="ch-mailbox" aria-label={T('Contoh mesej')}><div className="ch-from"><Face name={c?.sender_name ?? 'Selaras'} id={3} size={36} /><span><b>{c?.sender_name ?? 'Selaras'}</b><small>{T('{0} alert baru di Selaras', 2)}</small></span></div><div className="ch-body"><b>Selaras</b><p>{T('Ada {0} alert untuk anda di {1}.', 2, u.org_name)}</p>{x.rows.map(r => <span key={r}>{r}</span>)}</div></figure></div>
    {form && <MailForm now={c} onClose={() => setForm(false)} />}</>
}
function MailForm({ now, onClose }: { now: any; onClose: () => void }) {
  const G = 'smtp.gmail.com', [gmail, setGmail] = useState(!now || now.host === G), [f, setF] = useState({ host: now?.host ?? '', port: String(now?.port ?? 587), login: now?.login ?? '', secret: '', sender: now?.sender ?? '', sender_name: now?.sender_name ?? `Selaras ${me().org_name}`.slice(0, 80) }), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value }), host = gmail ? G : f.host.trim(), login = gmail ? f.sender.trim() : f.login.trim(), same = now && now.host === host && now.login === login
  return <Sheet title={T('Email syarikat')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await api('PUT', '/mail', { ...f, host, login, port: gmail ? 465 : +f.port, secret: (gmail ? f.secret.replace(/\s/g, '') : f.secret) || undefined }); await qc.invalidateQueries(); toast(T('Email syarikat disambung')); onClose() } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}>
    <div className="seg-btn ch-seg"><button type="button" aria-pressed={gmail} onClick={() => setGmail(true)}>Gmail</button><button type="button" aria-pressed={!gmail} onClick={() => setGmail(false)}>{T('SMTP lain')}</button></div>
    <Row label={T('Nama penghantar')}><input required maxLength={80} value={f.sender_name} onChange={set('sender_name')} /></Row>
    <Row label={T('Alamat email penghantar')}><input required type="email" autoComplete="off" value={f.sender} onChange={set('sender')} /></Row>
    {!gmail && <><div className="ch-host"><Row label={T('Server SMTP')}><input required autoComplete="off" spellCheck={false} placeholder="smtp.syarikat.com" value={f.host} onChange={set('host')} /></Row><Row label="Port"><select value={f.port} onChange={set('port')}><option>587</option><option>465</option><option>2525</option></select></Row></div><Row label={T('Nama pengguna SMTP')}><input required autoComplete="off" value={f.login} onChange={set('login')} /></Row></>}
    <Row label={gmail ? T('App password Google') : 'Password'} hint={same ? T('Biarkan kosong untuk kekalkan password sekarang.') : gmail ? T('Bukan password Gmail biasa. Buat di Akaun Google, bahagian App passwords.') : undefined}><input type="password" required={!same} autoComplete="new-password" value={f.secret} onChange={set('secret')} /></Row>
    {err && <p className="err" role="alert" ref={seen}>{err}</p>}<SheetFoot><button className="btn" disabled={busy}>{busy ? T('Menyemak') : T('Semak dan simpan')}</button></SheetFoot></form></Sheet>
}

export function Company({ ch }: { ch?: string }) {
  const u = me(), { data: s } = useGet(u.role === 'admin' ? '/channels' : null), tabs = u.plan ? [['pelan', T('Pelan'), Layers] as const, ...CH] : CH, now = tabs.find(x => x[0] === ch)?.[0] ?? 'whatsapp'
  if (u.role !== 'admin') return <Empty title={T('Hanya admin boleh ubah tetapan syarikat.')} />
  const lock = { whatsapp: 'chat', telegram: 'chat', webhook: 'api', api: 'api', ai: 'ai' } as const, shut = (k: string) => k in lock && !can(lock[k as keyof typeof lock])
  if (s && !s.ai && u.ai) s.ai = 'ok'
  const word: Record<string, string> = { ok: T('Aktif'), bad: T('Terhenti'), wait: T('Belum siap'), some: T('Ada kunci'), shut: T('Ditutup') }
  return <><header className="page-head"><h1>{T('Tetapan {0}', u.org_name)}</h1></header><nav className={'ch-tabs eight' + (tabs.length > 8 ? ' nine' : '')} aria-label={T('Bahagian tetapan')}>{tabs.map(([k, l, I]) => <Link key={k} href={`/syarikat/${k}`} aria-current={now === k ? 'page' : undefined}><I size={26} /><span><b>{l}</b><small className={k === 'pelan' ? u.plan.state === 'ended' || u.plan.state === 'grace' ? 'bad' : 'ok' : shut(k) ? 'lk-s' : s?.[k] ?? ''}>{shut(k) ? <><Lock size={13} />{T('Berkunci')}</> : k === 'pelan' ? u.plan.state === 'grace' ? T('Sudah tamat') : TS(u.plan.name) : s ? k === 'webhook' && s[k] === 'bad' ? T('Ada masalah') : word[s[k]] ?? (k === 'webhook' || k === 'api' ? T('Belum digunakan') : k === 'keselamatan' ? T('Log audit dan 2FA') : k === 'backup' ? T('Muat turun semua data') : k === 'ai' ? T('Belum dihidupkan') : T('Belum disambung')) : '\u00a0'}</small></span></Link>)}</nav>
    {now === 'pelan' ? <PlanPage /> : shut(now) ? <Locked m={lock[now as keyof typeof lock]} /> : now === 'telegram' ? <TgPage /> : now === 'email' ? <MailPage /> : now === 'webhook' ? <HookPage /> : now === 'api' ? <KeysPage /> : now === 'keselamatan' ? <SafePage /> : now === 'backup' ? <BackupPage /> : now === 'ai' ? <AiPage /> : <WaPage />}</>
}

// ---- Halaman Akaun
const LEVEL = [['important', T('Yang penting sahaja')], ['all', T('Semua alert')], ['off', T('Jangan hantar')]] as const
const Level = ({ name, value, save }: { name: string; value: string; save: (v: string) => Promise<any> }) => { const [v, setV] = useState(value); useEffect(() => setV(value), [value]); return <select aria-label={T('Alert melalui {0}', name)} value={v} onChange={async e => { setV(e.target.value); if (!await save(e.target.value)) setV(value) }}>{LEVEL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> }
const Line = ({ icon, name, sub, act: a, menu, children }: { icon: ReactNode; name: string; sub: ReactNode; act?: ReactNode; menu?: MenuItem[]; children?: ReactNode }) => <li><div className="ch-row">{icon}<span><b>{name}</b><small>{sub}</small></span>{a}{menu && <Menu label={T('Pilihan {0}', name)} className="icon" trigger={<MoreHorizontal />} items={menu} />}</div>{children}</li>
export function MyAlerts() {
  const u = me(), [ww, setWw] = useState(false), [tw, setTw] = useState(false), { data: w } = useGet('/me/phone', ww ? 4000 : undefined), { data: t } = useGet('/me/telegram', tw ? 2500 : undefined), [n, setN] = useState(''), [edit, setEdit] = useState(false), [href, setHref] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { if (!w) return; if (w.pending) setWw(true); else if (ww) { setWw(false); if (w.phone) { setEdit(false); toast(T('Nombor disahkan')) } } }, [w])
  useEffect(() => { if (!t) return; if (t.pending) setTw(true); else if (tw) { setTw(false); setHref(''); if (t.name) toast(T('Telegram disambung')) } }, [t])
  const save = (m: string, p: string, k: string) => (v: string) => act(m, p, { [k]: v }, T('Tetapan disimpan')), setup = (k: string) => <Link className="btn ghost" href={`/syarikat/${k}`}>{T('Sediakan')}</Link>, ok = phoneOf(n), adm = u.role === 'admin', none = T('Belum disediakan untuk syarikat ini')
  const joinTg = async () => { setBusy(true); const r = await act('POST', '/me/telegram'); if (r) setHref(r.href); setBusy(false) }
  return <section><h2>{T('Alert')}</h2><ul className="ch-list"><DeviceLine Line={Line} Level={Level} />
    <Line icon={<MailIcon />} name="Email" sub={u.mail_on ? u.email : none} act={!u.mail_on && adm ? setup('email') : u.mail_on && <Level name="Email" value={u.mail} save={save('PATCH', '/me', 'mail')} />} />
    {!can('chat') && u.role !== 'viewer' && <Line icon={<WaIcon />} name={T('WhatsApp dan Telegram')} sub={T('Tidak termasuk dalam pelan')} act={<LockBtn m="chat" />} />}
    {can('chat') && w && (w.on || w.phone || adm) && <Line icon={<WaIcon />} name="WhatsApp" sub={w.phone ? <>{showPhone(w.phone)}{!w.on && <><br />{T('Tidak aktif sekarang')}</>}</> : w.on ? T('Belum disambung') : none}
      act={w.phone ? <Level name="WhatsApp" value={w.level} save={save('PATCH', '/me', 'wa')} /> : w.on ? !edit && !w.pending && <button className="btn ghost" onClick={() => setEdit(true)}>{T('Sambung')}</button> : setup('whatsapp')}
      menu={w.phone ? [...(w.on ? [{ label: T('Tukar nombor'), icon: <Pencil />, on: () => { setN(''); setEdit(true) } }] : []), { label: T('Buang nombor'), icon: <Unplug />, red: true, on: async () => { if (await ask(T('Buang nombor ini?'), T('Buang'), T('Alert tidak lagi dihantar ke WhatsApp anda.'))) act('DELETE', '/me/phone', undefined, T('Nombor dibuang')) } }] : undefined}>
      {w.pending ? <div className="wa-pend"><Smartphone /><div><b>{T('Semak WhatsApp di {0}', showPhone(w.pending))}</b><p>{T('Tekan link dalam mesej itu untuk mengesahkan nombor. Link sah 24 jam.')}</p><button className="link" onClick={() => act('POST', '/me/phone', { phone: '+' + w.pending }, T('Mesej dihantar'))}>{T('Hantar semula')}</button><button className="link" onClick={async () => { setWw(false); await act('DELETE', w.phone ? '/me/phone/pending' : '/me/phone') }}>{T('Batal')}</button></div></div>
        : edit && w.on && <form className="stack ch-form" onSubmit={async e => { e.preventDefault(); setBusy(true); await act('POST', '/me/phone', { phone: n }, T('Mesej dihantar')); setBusy(false) }}><Row label={T('Nombor WhatsApp')} hint={ok ? T('Mesej pengesahan akan dihantar ke {0}', showPhone(ok)) : T('Untuk nombor luar Malaysia, mula dengan + dan kod negara.')}><input required autoFocus type="tel" autoComplete="tel" inputMode="tel" placeholder="012-345 6789" value={n} onChange={e => setN(e.target.value)} /></Row><div className="form-end"><button type="button" className="btn ghost" onClick={() => setEdit(false)}>{T('Batal')}</button><button className="btn" disabled={busy || !ok}>{T('Sahkan nombor')}</button></div></form>}</Line>}
    {can('chat') && t && (t.on || t.name || adm) && <Line icon={<TgIcon />} name="Telegram" sub={t.name ? <>{t.name}{!t.on && <><br />{T('Tidak aktif sekarang')}</>}</> : t.on ? T('Belum disambung') : none}
      act={t.name ? <Level name="Telegram" value={t.level} save={save('PATCH', '/me/telegram', 'level')} /> : t.on ? !(t.pending && href) && <button className="btn ghost" disabled={busy} onClick={joinTg}>{T('Sambung')}</button> : setup('telegram')}
      menu={t.name ? [{ label: T('Putuskan Telegram'), icon: <Unplug />, red: true, on: async () => { if (await ask(T('Putuskan Telegram anda?'), T('Putuskan'), T('Alert tidak lagi dihantar ke Telegram anda.'))) act('DELETE', '/me/telegram', undefined, T('Sambungan diputuskan')) } }] : undefined}>
      {t.pending && href && <div className="wa-pend"><Send /><div><b>{T('Tekan Start pada @{0}', t.bot)}</b><p>{T('Halaman ini bertukar sendiri selepas itu. Link sah 30 minit.')}</p><div className="form-end"><button className="btn ghost" onClick={async () => { setTw(false); setHref(''); await act('DELETE', '/me/telegram') }}>{T('Batal')}</button><a className="btn" href={href} target="_blank" rel="noreferrer">{T('Buka Telegram')}<ArrowUpRight size={16} /></a></div></div></div>}</Line>}</ul>
    <p className="muted">{T('"Yang penting" ialah tugasan, mention, kelulusan, kerja tersekat, dan tarikh yang dekat atau lewat. Alert digabung, tidak dihantar kalau sudah dibaca, dan senyap dari 10 malam hingga 7 pagi.')}</p></section>
}
