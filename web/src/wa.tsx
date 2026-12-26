import { useState, type ReactNode } from 'react'
import { Check, CircleCheck, Copy, KeyRound, MoreHorizontal, Pencil, Phone, Send, Smartphone, TriangleAlert, Unplug } from 'lucide-react'
import { Link } from 'wouter'
import { alertText, fillTemplate, phoneOf, showPhone, TEMPLATE } from '../../shared/wa.ts'
import { translate } from '../../shared/i18n.ts'
import { lang, T, TS } from './i18n.ts'
import { act, ago, api, me, qc, toast, useGet } from './lib.ts'
import { ask, Menu, SheetFoot } from './controls.tsx'
import { last, linked, NoUrl, People, seen, State, Why } from './channels.tsx'
import { AuthFrame } from './auth.tsx'
import { Empty, Face, Loading, Problem, Row, Sheet } from './ui.tsx'

export const WaIcon = ({ size = 24 }: { size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="#128C4B" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" /></svg>
const MetaIcon = () => <svg viewBox="0 0 24 24" width={34} height={34} fill="#0064E0" aria-hidden="true"><path d="M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z" /></svg>
type Kind = 'wabot' | 'meta'
const VIA: Record<Kind, string> = { wabot: 'Wabot', meta: 'WhatsApp Cloud API' }
const copy = async (s: string, ok: string) => { try { await navigator.clipboard.writeText(s); toast(ok) } catch { toast(T('Tak dapat disalin. Pilih teks dan salin sendiri.'), true) } }

// Contoh mesej sebenar, dibina oleh kod yang sama dengan server.
function Preview({ mode, l }: { mode: 'text' | 'template'; l: 'ms' | 'en' }) {
  const u = me(), tr = (k: string, ...a: unknown[]) => translate(l, k, ...a), o = location.origin
  const rows = l === 'en' ? [['WEB-12 assigned to you: Fix login', 12], ['FIN-4 is overdue: Annual software licence', 4]] : [['Ditugaskan kepada anda: WEB-12 Betulkan login', 12], ['Kerja lewat: FIN-4 Lesen software tahunan', 4]]
  const m = alertText(tr, u.name, u.org_name, rows.slice(0, mode === 'text' ? 2 : 1).map(([text, n]) => ({ text: String(text), href: `${o}/?kerja=${n}` })), o)
  const s = mode === 'text' ? m.body : fillTemplate(l, [m.name, m.org, m.what, m.href])
  return <figure className="wa-chat" aria-label={T('Contoh mesej')}><div className="wa-bub">{s.split('\n').map((x, n) => <p key={n}>{/^\*.*\*$/.test(x) ? <b>{x.slice(1, -1)}</b> : x.split(/(https?:\/\/\S+)/).map((y, k) => k % 2 ? <u key={k}>{y}</u> : y)}</p>)}<time>9:41</time></div></figure>
}
function Connect({ now, onClose }: { now: any; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>(now?.kind ?? 'wabot'), [f, setF] = useState({ ident: now?.ident ?? '', token: '' }), [busy, setBusy] = useState(false), [err, setErr] = useState(''), same = now?.kind === kind && now.ident === f.ident.trim()
  const pick = (k: Kind) => { setKind(k); setErr(''); setF({ ident: now?.kind === k ? now.ident : '', token: '' }) }
  return <Sheet title={T('Sambung WhatsApp')} onClose={onClose}><form className="stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await api('PUT', '/wa', { kind, ident: f.ident, token: f.token || undefined }); await qc.invalidateQueries(); toast(T('WhatsApp disambung')); onClose() } catch (x: any) { setErr(TS(x.message)); setBusy(false) } }}>
    <div className="wa-via" role="radiogroup" aria-label={T('Penyedia')}>{([['wabot', <span className="wa-w">W</span>, T('Guna nombor yang sudah ada di Wabot.')], ['meta', <MetaIcon />, T('Terus dari Meta, tanpa pihak ketiga.')]] as [Kind, ReactNode, string][]).map(([k, i, d]) => <label key={k}><input type="radio" name="via" checked={kind === k} onChange={() => pick(k)} />{i}<b>{VIA[k]}</b><small>{d}</small></label>)}</div>
    <Row label={kind === 'wabot' ? 'Instance ID' : 'Phone number ID'} hint={kind === 'wabot' ? T('Ada di dashboard Wabot, pada nombor yang mahu digunakan.') : T('Ada di Meta for Developers, dalam app anda, bahagian WhatsApp. Ini bukan nombor telefon.')}><input required autoComplete="off" spellCheck={false} value={f.ident} onChange={e => setF({ ...f, ident: e.target.value })} /></Row>
    <Row label={kind === 'wabot' ? 'Access Token' : T('Access token kekal')} hint={same ? T('Biarkan kosong untuk kekalkan token sekarang.') : kind === 'meta' ? T('Buat melalui System user dalam Meta Business Settings. Token sementara hanya tahan sehari.') : undefined}><input type="password" required={!same} autoComplete="new-password" value={f.token} onChange={e => setF({ ...f, token: e.target.value })} /></Row>
    {err && <p className="err" role="alert" ref={seen}>{err}</p>}
    <p className="muted">{T('Nama orang, tajuk kerja dan link akan dihantar melalui {0}.', VIA[kind])}</p>
    <SheetFoot><button className="btn" disabled={busy}>{busy ? T('Menyemak') : T('Semak dan sambung')}</button></SheetFoot></form></Sheet>
}
const tplBad = (c: any) => /template/i.test(c.error ?? '')
function Template({ c }: { c: any }) {
  const [edit, setEdit] = useState(!c.template || tplBad(c)), [name, setName] = useState(c.template ?? 'selaras_alert'), [on, setOn] = useState<string[]>(c.langs)
  if (!edit) return <section><header className="wa-h"><h2>Template</h2><button className="btn ghost" onClick={() => setEdit(true)}><Pencil size={16} />{T('Ubah')}</button></header><p><code>{c.template}</code>, {c.langs.map((l: string) => l === 'ms' ? 'Bahasa Melayu' : 'English').join(', ')}</p></section>
  return <section><h2>Template</h2><p className="muted">{T('WhatsApp hanya benarkan alert guna ayat yang Meta luluskan. Buat template ini sekali di {0}, kategori Utility.', c.kind === 'wabot' ? T('Wabot atau WhatsApp Manager') : 'WhatsApp Manager')}</p>
    <form className="stack wa-tpl" onSubmit={async e => { e.preventDefault(); if (await act('PATCH', '/wa', { template: name, langs: on }, T('Template disimpan'))) setEdit(false) }}>
      <Row label={T('Nama template')}><input required pattern="[a-z0-9_]+" title={T('Huruf kecil, nombor dan _ sahaja')} value={name} onChange={e => setName(e.target.value)} /></Row>
      <div className="row"><span>{T('Bahasa yang sudah diluluskan')}</span>{(['ms', 'en'] as const).map(l => <div className="wa-lang" key={l}><label className="check"><input type="checkbox" checked={on.includes(l)} onChange={e => setOn(e.target.checked ? [...on, l] : on.filter(x => x !== l))} />{l === 'ms' ? 'Malay (ms)' : 'English (en)'}</label><button type="button" className="btn ghost" onClick={() => copy(TEMPLATE[l], T('Teks template disalin'))}><Copy size={16} />{T('Salin teks')}</button><p>{TEMPLATE[l].split(/(\{\{\d\}\})/).map((x, n) => n % 2 ? <mark key={n}>{x}</mark> : x)}</p></div>)}</div>
      <p className="muted">{T('Contoh nilai untuk Meta: {0}', `Aina; Syarikat Contoh; ${T('Ditugaskan kepada anda: WEB-12 Betulkan login')}; ${location.origin}/?kerja=12`)}</p>
      <div className="form-end">{c.template && <button type="button" className="btn ghost" onClick={() => { setEdit(false); setName(c.template); setOn(c.langs) }}>{T('Batal')}</button>}<button className="btn" disabled={!on.length}>{T('Template sudah lulus')}</button></div></form></section>
}
export function WaPage() {
  const { data: d, error } = useGet('/wa'), [form, setForm] = useState(false)
  if (error) return <Problem e={error} />; if (!d) return <Loading />
  const c = d.conf, mine = linked(d.people)
  return <><div className="wa-page"><div className="stack">
    <section className="wa-main"><header className="wa-h"><WaIcon size={30} /><h2>{T('Alert WhatsApp')}</h2>{c && <Menu label={T('Pilihan WhatsApp')} className="icon" trigger={<MoreHorizontal />} items={[{ label: T('Tukar akaun atau token'), icon: <KeyRound />, on: () => setForm(true) }, { label: T('Putuskan sambungan'), icon: <Unplug />, red: true, on: async () => { if (await ask(T('Putuskan WhatsApp?'), T('Putuskan'), T('Tiada lagi alert dihantar melalui WhatsApp. Nombor setiap orang kekal.'))) act('DELETE', '/wa', undefined, T('Sambungan diputuskan')) } }]} />}</header>
      {!c ? <><p>{T('Tugasan baru, kelulusan dan kerja lewat sampai terus ke telefon orang yang perlu bertindak.')}</p><Why own />{!d.url && <NoUrl />}<button className="btn" disabled={!d.url} onClick={() => setForm(true)}>{T('Sambung WhatsApp')}</button></>
        : <><State s={c.error ? 'bad' : c.ready ? 'ok' : 'wait'} title={c.error ? T('Alert terhenti') : c.ready ? T('Sedia menghantar') : T('Tinggal template')}>{c.error ? TS(c.error) : c.ready ? last(c.sent_at) : T('Siapkan template di bawah sebelum alert boleh dihantar.')}</State>
          <dl className="wa-dl"><div><dt>{T('Penyedia')}</dt><dd>{VIA[c.kind as Kind]}{c.kind === 'wabot' && c.mode === 'template' && ' Official'}</dd></div><div><dt>{c.kind === 'wabot' ? 'Instance ID' : T('Nombor')}</dt><dd>{c.name || c.ident}</dd></div></dl>
          {c.error ? !tplBad(c) && <button className="btn" onClick={() => setForm(true)}>{T('Baiki sambungan')}</button> : c.ready && (mine ? <button className="btn ghost" onClick={() => act('POST', '/wa/test', undefined, T('Mesej ujian dihantar'))}><Send size={16} />{T('Hantar mesej ujian')}</button> : <Link className="btn" href="/akaun"><Phone size={16} />{T('Sambungkan nombor saya')}</Link>)}</>}</section>
    {c?.mode === 'template' && <Template key={c.template + c.error} c={c} />}
    {c?.ready && <People list={d.people} />}</div>
    <Preview mode={c?.mode ?? 'text'} l={c?.mode === 'template' && !c.langs.includes(lang) ? c.langs[0] : lang} /></div>
    {form && <Connect now={c} onClose={() => setForm(false)} />}</>
}
export function ConfirmPhone({ token }: { token: string }) {
  const { data: d, error } = useGet(`/auth/phone/${token}`), [done, setDone] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  return <AuthFrame>{done ? <div className="stack sent"><CircleCheck size={46} /><h1>{T('Nombor disahkan')}</h1><p>{T('Alert kerja akan sampai di WhatsApp ini. Anda boleh tukar atau hentikannya di halaman Akaun.')}</p><a className="btn big" href="/">{T('Buka Selaras')}</a></div>
    : error ? <div className="stack"><h1>{T('Link tidak sah')}</h1><p>{T('Link ini sudah digunakan atau tamat tempoh. Minta mesej baru di halaman Akaun.')}</p></div>
    : !d ? <Loading /> : <div className="stack"><WaIcon size={46} /><h1>{T('Terima alert di nombor ini?')}</h1><p>{T('Alert kerja {0} daripada {1} akan dihantar ke {2}.', d.name, d.org_name, showPhone(d.phone))}</p>{err && <p className="err" role="alert">{err}</p>}<button className="btn big" disabled={busy} onClick={async () => { setBusy(true); try { await api('POST', `/auth/phone/${token}`); setDone(true) } catch (e: any) { setErr(TS(e.message)); setBusy(false) } }}>{T('Ya, hantar ke sini')}</button><p className="muted">{T('Bukan anda? Tutup sahaja halaman ini. Tiada apa akan dihantar.')}</p></div>}</AuthFrame>
}
