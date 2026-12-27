import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation } from 'wouter'
import { ArrowRight, BellRing, CalendarDays, Check, Copy, FolderKanban, ListPlus, MousePointerClick, Palette, Plus, UserPlus, X } from 'lucide-react'
import { TEMPLATES } from '../../shared/templates.ts'
import { STARTERS } from '../../shared/starters.ts'
import { chosen, lang, setLang, T, TS, TT } from './i18n.ts'
import { act, api, due, me, qc, toast, useGet } from './lib.ts'
import { Face, LangPick, Weave } from './ui.tsx'
import { DatePick } from './controls.tsx'
import { openPhone } from './phone.tsx'

type Task = { title: string; due_date: string | null }
type Team = { template: string; name: string; tasks: Task[] }
type Sent = { email: string; url?: string; bad?: string }
type Draft = { at: number; teams: Team[]; made: any[]; sent: Sent[] }
const KEY = 'mula', EMPTY: Draft = { at: 0, teams: [], made: [], sent: [] }
const load = (): Draft => { try { const d = JSON.parse(sessionStorage.getItem(KEY) ?? ''); return d.org === me().org_id ? d : EMPTY } catch { return EMPTY } }
// Panduan kekal terbuka selepas project wujud, sehingga orang itu sendiri keluar.
let active = false
export const midway = () => active || load().made.length > 0
const tpl = (id: string) => TEMPLATES.find(t => t.id === id)!, openTo = (id: string) => !tpl(id).fields.some(f => f.required)
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Papan contoh yang terisi sedikit demi sedikit mengikut pilihan.
function Preview({ team, people }: { team?: Team; people: string[] }) {
  const t = tpl(team?.template ?? 'umum'), cols = t.statuses.slice(0, 3)
  return <div className={'gd-pv' + (team ? '' : ' none')} style={{ '--c': t.color } as CSSProperties} aria-hidden>
    <header><Weave seed={t.id} color={t.color} size={40} /><b>{team?.name || TT(t.name)}</b><span className="gd-faces">{[me().name, ...people].slice(0, 5).map((n, k) => <Face key={n} name={n} id={k ? k : me().id} size={30} />)}</span></header>
    <div className="gd-cols">{cols.map((s, n) => <section key={t.id + n}><h4>{TT(s.name)}</h4>{n === 0 && team?.tasks.map(k => <p key={k.title}>{k.title}{k.due_date && <small><CalendarDays size={13} />{due(k.due_date, me().today)}</small>}</p>)}{(n > 0 || !team?.tasks.length) && <i />}{n !== 1 && <i />}</section>)}</div></div>
}

export function Start() {
  const u = me(), [, go] = useLocation(), [d, setD] = useState<Draft>(load), [busy, setBusy] = useState(false), [last, setLast] = useState(0), { at, teams, made, sent } = d
  const [text, setText] = useState<Record<string, string>>({}), [mail, setMail] = useState(''), [list, setList] = useState<string[]>([])
  useEffect(() => { active = true; return () => { active = false } }, [])
  useEffect(() => { if (u.lang) setLang(u.lang); else act('PATCH', '/me', { lang: chosen() ?? lang }) }, [])
  const put = (x: Partial<Draft>) => setD(o => ({ ...o, ...x })), edit = (n: number, x: Partial<Team>) => { setLast(n); put({ teams: teams.map((t, k) => k === n ? { ...t, ...x } : t) }) }
  useEffect(() => { sessionStorage.setItem(KEY, JSON.stringify({ ...d, org: u.org_id })) }, [d]); useEffect(() => { scrollTo(0, 0); document.querySelector<HTMLElement>('.gd h1')?.focus({ preventScroll: true }) }, [at])
  const leave = async (to: string) => { sessionStorage.removeItem(KEY); if (!made.length) await act('PATCH', '/guide', { state: 'list' }); go(to, { replace: true }) }
  const pick = (id: string) => { const k = teams.findIndex(t => t.template === id), next = k >= 0 ? teams.filter((_, n) => n !== k) : [...teams, { template: id, name: id === 'umum' ? u.org_name : TT(tpl(id).name), tasks: [] }]; setLast(next.length - 1); put({ teams: next }) }
  const addTask = (n: number, title: string) => { const v = title.trim(); if (v && !teams[n].tasks.some(k => k.title === v)) edit(n, { tasks: [...teams[n].tasks, { title: v, due_date: null }] }) }
  const create = async () => {
    // Kerja yang sudah ditaip tetapi belum ditekan Tambah turut disimpan.
    const all = teams.map(t => { const v = (text[t.template] ?? '').trim(); return { ...t, name: t.name.trim(), tasks: openTo(t.template) ? v && !t.tasks.some(k => k.title === v) ? [...t.tasks, { title: v, due_date: null }] : t.tasks : [] } })
    setBusy(true); const r = await act('POST', '/guide/start', { lang, teams: all }); setBusy(false); if (r) put({ teams: all, made: r, at: 2 })
  }
  const emails = (s: string) => s.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean)
  const addMail = (s: string) => { const l = emails(s), ok = l.filter(x => EMAIL.test(x)); if (l.length > ok.length) toast(T('Email tidak sah: {0}', l.filter(x => !EMAIL.test(x)).join(', ')), true); setList(o => [...new Set([...o, ...ok])].slice(0, 30)); setMail(l.filter(x => !EMAIL.test(x)).join(' ')); return ok }
  const invite = async () => {
    const extra = emails(mail).filter(x => EMAIL.test(x)); if (mail.trim() && !extra.length) return void addMail(mail)
    setBusy(true); const out: Sent[] = []
    for (const email of new Set([...list, ...extra])) try { const r = await api('POST', '/invites', { email, role: 'member' }); out.push({ email, ...(r.mailed ? {} : { url: `${location.origin}/jemputan/${r.token}` }) }) } catch (e: any) { out.push({ email, bad: TS(e.message) }) }
    await qc.invalidateQueries(); setBusy(false); setMail(''); setList([]); put({ sent: out, at: 3 })
  }
  const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); toast(T('Link disalin')) } catch { toast(T('Salin link secara manual'), true) } }
  const steps = [T('Team'), T('Kerja pertama'), T('Jemput')], ready = teams.length > 0 && teams.every(t => t.name.trim()), work = teams.some(t => openTo(t.template)), links = sent.filter(s => s.url), has = list.length > 0 || !!mail.trim()
  const foot = (main: ReactNode, back?: ReactNode) => <footer className="gd-foot">{back}{main}</footer>
  return <main className="gd"><div className="gd-in">
    <header className="gd-top"><div className="brand"><img src="/icon.svg" alt="" width="34" height="34" />Selaras</div><LangPick save />{at < 2 && <button className="link" onClick={() => leave('/')}>{T('Langkau')}</button>}</header>
    {at < 3 && <ol className="gd-steps">{steps.map((s, n) => <li key={n} className={n < at ? 'done' : ''} aria-current={n === at ? 'step' : undefined}><i /><span>{s}</span></li>)}</ol>}
    {at === 0 && <><div className="gd-say"><h1 tabIndex={-1}>{T('Team mana yang akan guna Selaras?')}</h1><p>{T('Pilih seberapa banyak. Setiap team dapat project sendiri dengan status yang sesuai, dan semuanya boleh diubah.')}</p></div>
      <div className="gd-teams">{TEMPLATES.map(t => { const on = teams.some(x => x.template === t.id); return <button key={t.id} aria-pressed={on} style={{ '--c': t.color } as CSSProperties} onClick={() => pick(t.id)}><Weave seed={t.id} color={t.color} size={38} /><span><b>{TT(t.name)}</b><small>{TT(t.about)}</small></span><i><Check /></i></button> })}</div>
      {teams.length > 0 && <section className="gd-names"><h2>{T('Nama project')}</h2>{teams.map((t, n) => <label key={t.template}><Weave seed={t.template} color={tpl(t.template).color} size={30} /><input aria-label={T('Nama project {0}', TT(tpl(t.template).name))} maxLength={80} value={t.name} onFocus={() => setLast(n)} onChange={e => edit(n, { name: e.target.value })} /></label>)}</section>}
      {foot(<button className="btn" disabled={!ready || busy} onClick={() => work ? put({ at: 1 }) : create()}>{work || !teams.length ? T('Seterusnya') : T('Buat project')}</button>)}</>}
    {at === 1 && <><div className="gd-say"><h1 tabIndex={-1}>{T('Apa yang perlu dibuat dahulu?')}</h1><p>{T('Pilih cadangan atau tulis sendiri. Kerja ini ditugaskan kepada anda dahulu.')}</p></div>
      {teams.map((t, n) => openTo(t.template) && <section className="gd-task" key={t.template} style={{ '--c': tpl(t.template).color } as CSSProperties}><h2><Weave seed={t.template} color={tpl(t.template).color} size={26} />{t.name}</h2>
        {t.tasks.length > 0 && <ul>{t.tasks.map((k, m) => <li key={k.title}><span>{k.title}</span><DatePick className="date" label={T('Tarikh siap {0}', k.title)} value={k.due_date} onChange={v => edit(n, { tasks: t.tasks.map((x, y) => y === m ? { ...x, due_date: v } : x) })}><CalendarDays size={14} /><span>{k.due_date ? due(k.due_date, u.today) : T('Tarikh')}</span></DatePick><button className="icon" aria-label={T('Buang {0}', k.title)} onClick={() => edit(n, { tasks: t.tasks.filter((_, y) => y !== m) })}><X /></button></li>)}</ul>}
        <div className="gd-sug">{STARTERS[t.template].map(TT).filter(s => !t.tasks.some(k => k.title === s)).map(s => <button key={s} onClick={() => addTask(n, s)}><Plus />{s}</button>)}</div>
        {t.tasks.length < 20 && <form onSubmit={e => { e.preventDefault(); addTask(n, text[t.template] ?? ''); setText({ ...text, [t.template]: '' }) }}><input aria-label={T('Kerja lain untuk {0}', t.name)} placeholder={T('Tulis kerja lain')} maxLength={300} value={text[t.template] ?? ''} onFocus={() => setLast(n)} onChange={e => setText({ ...text, [t.template]: e.target.value })} /><button className="btn ghost" disabled={!text[t.template]?.trim()}>{T('Tambah')}</button></form>}</section>)}
      {foot(<button className="btn" disabled={busy} onClick={create}>{teams.length > 1 ? T('Buat {0} project', teams.length) : T('Buat project')}</button>, <button className="btn ghost" onClick={() => put({ at: 0 })}>{T('Kembali')}</button>)}</>}
    {at === 2 && <><div className="gd-say"><h1 tabIndex={-1}>{T('Siapa lagi dalam team?')}</h1><p>{u.mail_on ? T('Jemputan dihantar melalui email. Mereka masuk sebagai Staff, dan anda boleh tukar peranan nanti.') : T('Kami sediakan link untuk anda hantar kepada setiap orang. Mereka masuk sebagai Staff, dan anda boleh tukar peranan nanti.')}</p></div>
      <form className="gd-mail" id="gd-mail" onSubmit={e => { e.preventDefault(); if (mail.trim()) addMail(mail); else if (list.length) invite() }}><label className="row"><span>{T('Email')}</span><span className="gd-add"><input type="text" inputMode="email" autoCapitalize="none" autoComplete="off" placeholder="nama@syarikat.com" value={mail} onChange={e => /[,;\s]$/.test(e.target.value) ? addMail(e.target.value) : setMail(e.target.value)} onPaste={e => { const s = e.clipboardData.getData('text'); if (/[\s,;]/.test(s.trim())) { e.preventDefault(); addMail(s) } }} /><button className="btn ghost" disabled={!mail.trim()}>{T('Tambah')}</button></span><small>{T('Boleh tampal banyak email sekali gus.')}</small></label></form>
      {list.length > 0 && <ul className="gd-ppl">{list.map((x, n) => <li key={x}><Face name={x} id={n + 1} size={32} /><span>{x}</span><button className="icon" aria-label={T('Buang {0}', x)} onClick={() => setList(list.filter(y => y !== x))}><X /></button></li>)}</ul>}
      {foot(<button className="btn" disabled={busy || !has} onClick={invite}><UserPlus size={18} />{u.mail_on ? T('Hantar jemputan') : T('Buat link jemputan')}</button>, <button className="btn ghost" disabled={busy} onClick={() => put({ at: 3 })}>{T('Kemudian')}</button>)}</>}
    {at === 3 && <><div className="gd-say"><span className="gd-ok"><Check /></span><h1 tabIndex={-1}>{T('{0} sudah sedia', u.org_name)}</h1><p>{links.length ? T('Hantar link di bawah kepada setiap orang. Sah 7 hari, sekali guna.') : sent.some(s => !s.bad) ? T('{0} jemputan dihantar.', sent.filter(s => !s.bad).length) : T('Anda boleh jemput orang bila-bila masa di halaman Ahli.')}</p></div>
      {(links.length > 0 || sent.some(s => s.bad)) && <ul className="gd-ppl">{sent.filter(s => s.url || s.bad).map((s, n) => <li key={s.email}><Face name={s.email} id={n + 1} size={32} /><span>{s.email}{s.bad && <small className="err">{s.bad}</small>}</span>{s.url && <button className="btn ghost" onClick={() => copy(s.url!)}><Copy size={16} />{T('Salin link')}</button>}</li>)}</ul>}
      <nav className="gd-made" aria-label={T('Project')}>{made.map(p => <button key={p.id} onClick={() => leave(`/p/${p.id}`)}><Weave seed={p.key} color={p.color} size={38} /><b>{p.name}</b><ArrowRight /></button>)}</nav>
      {foot(<button className="btn" onClick={() => leave('/')}>{T('Ke Kerja saya')}</button>)}</>}
  </div><aside className="gd-art"><Preview team={teams[last] ?? teams.at(-1)} people={at === 2 ? list : sent.filter(s => !s.bad).map(s => s.email)} /></aside></main>
}

// Senarai langkah di Kerja saya. Tanda siap dikira daripada data, bukan daripada klik.
export function Steps() {
  const { data } = useGet('/guide'), u = me(); if (!data?.on) return null
  const p = data.first ? `/p/${data.first}` : '/project', S: Record<string, [string, string, any, string | (() => void)]> = {
    project: [T('Buat project pertama'), T('Pilih template yang sesuai dengan team.'), FolderKanban, u.fresh ? '/mula' : '/project'],
    task: [T('Tambah kerja pertama'), T('Tulis tajuk dahulu, butiran boleh menyusul.'), ListPlus, p],
    due: [T('Letak tarikh siap'), T('Kerja bertarikh muncul dalam Jadual, dan alert dihantar sebelum ia lewat.'), CalendarDays, '/jadual'],
    invite: [T('Jemput seorang rakan'), T('Tugaskan kerja kepada orang yang membuatnya.'), UserPlus, '/ahli'],
    work: [T('Kemas kini satu kerja'), T('Buka kerja, tukar status atau tulis komen.'), MousePointerClick, '/project'],
    alert: [T('Hidupkan alert'), T('Terima di phone, komputer, WhatsApp atau Telegram.'), BellRing, openPhone],
    theme: [T('Pilih warna anda'), T('Tukar warna Selaras ikut citarasa.'), Palette, '/akaun'],
  }
  const n = data.steps.filter((s: any) => s.done).length, all = n === data.steps.length, next = data.steps.find((s: any) => !s.done)?.key, off = () => act('PATCH', '/guide', { state: 'off' })
  return <section className="gd-list"><header><svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" pathLength="100" strokeDasharray={`${n / data.steps.length * 100} 100`} /></svg><div><h2>{all ? T('Semua langkah siap') : T('Langkah mula')}</h2><p>{all ? T('Anda sudah sedia. Senarai ini boleh ditutup.') : T('{0} daripada {1} siap', n, data.steps.length)}</p></div>{all ? <button className="btn" onClick={off}>{T('Tutup')}</button> : <button className="icon" title={T('Sembunyikan langkah mula')} aria-label={T('Sembunyikan langkah mula')} onClick={off}><X /></button>}</header>
    {!all && <ul>{data.steps.map((s: any) => { const [t, about, I, to] = S[s.key], in_ = <><span className="gd-i">{s.done ? <Check /> : <I />}</span><span><b>{t}</b>{s.key === next && <small>{about}</small>}</span>{!s.done && <ArrowRight />}</>; return <li key={s.key} className={s.done ? 'done' : s.key === next ? 'next' : ''}>{s.done ? <div>{in_}<span className="sr">{T('Siap')}</span></div> : typeof to === 'string' ? <Link href={to}>{in_}</Link> : <button onClick={to}>{in_}</button>}</li> })}</ul>}</section>
}
