import { lang, setLang, chosen, T, TS, TT } from './i18n.ts'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { Link, Redirect, Route, Router, Switch, useLocation, useSearch } from 'wouter'
import { Bell, Eye, FolderKanban, Home as HomeI, Inbox, LogOut, Plus, Timer, Search as SearchI, UserRound, Users, Menu as MenuI, CalendarRange, Palmtree, UserCog, PanelLeftClose, PanelLeftOpen, ChevronsUpDown, Building2, Languages, Settings2, Smartphone, ChevronRight, Crown } from 'lucide-react'
import '@fontsource-variable/anek-latin/wdth.css'
import './style.css'
import { setTheme } from './theme.ts'
import { act, api, qc, toast, useGet } from './lib.ts'
import { Asker, Menu, type MenuItem } from './controls.tsx'
import { Empty, LangPick, Face, Loading, Private, Problem, Sheet, Toasts, Weave } from './ui.tsx'
import { Boards } from './board.tsx'
import { Home, NewProject, Notices, People, Requests } from './pages.tsx'
import { ProjectPage, Projects } from './project.tsx'
import { Mark, Search, viewHref } from './find.tsx'
import { Company } from './channels.tsx'
import { ConfirmPhone } from './wa.tsx'
import { SchedulePage } from './schedule.tsx'
import { ItemSheet, NewItem } from './item.tsx'
import { Offline, openPhone, Strips } from './phone.tsx'
import { PlanStrip, Receipt } from './plan.tsx'
import { badge, installed, resume, start } from './push.ts'
import { TimerBar } from './time.tsx'
import { midway, Start } from './start.tsx'
import { Held } from './held.tsx'
import { LockDot } from './lock.tsx'
import { aroundNav, glide } from './motion.ts'

const HolidayPage = lazy(() => import('./holidays.tsx').then(m => ({ default: m.HolidayPage }))), Account = lazy(() => import('./account.tsx').then(m => ({ default: m.Account }))), Reset = lazy(() => import('./account.tsx').then(m => ({ default: m.Reset })))
const Auth = lazy(() => import('./auth.tsx').then(m => ({ default: m.Auth }))), Join = lazy(() => import('./auth.tsx').then(m => ({ default: m.Join })))
const TwoStep = lazy(() => import('./two.tsx').then(m => ({ default: m.TwoStep }))), TwoGate = lazy(() => import('./two.tsx').then(m => ({ default: m.TwoGate })))
const PhoneSheet = lazy(() => import('./install.tsx').then(m => ({ default: m.PhoneSheet })))
const ApiDoc = lazy(() => import('./apidoc.tsx').then(m => ({ default: m.ApiDoc })))
const OwnerPage = lazy(() => import('./owner.tsx').then(m => ({ default: m.OwnerPage })))
const TimePage = lazy(() => import('./timesheet.tsx').then(m => ({ default: m.TimePage })))
type Nav = readonly [string, string, any]
const MAIN: Nav[] = [['/', T('Kerja saya'), HomeI], ['/jadual', T('Jadual'), CalendarRange], ['/pantau', T('Pantau'), Eye], ['/permohonan', T('Permohonan'), Inbox]]
const ORG: Nav[] = [['/ahli', T('Ahli'), Users], ['/cuti', T('Cuti'), Palmtree]], CO: Nav = ['/syarikat', T('Tetapan'), Settings2], OWN: Nav = ['/pemilik', T('Urus platform'), Crown]
const TIME: Nav = ['/masa', T('Masa'), Timer]
const PROJ: Nav = ['/project', lang === 'en' ? 'Projects' : 'Project', FolderKanban]
function App() {
  const { data: u, error } = useGet('/me'), [path] = useLocation()
  if (path.startsWith('/jemputan/')) return <Auth token={path.split('/')[2]} />
  if (path.startsWith('/nombor/')) return <ConfirmPhone token={path.split('/')[2]} />
  if (path.startsWith('/reset/')) return <Reset token={path.split('/')[2]} />
  if (path === '/daftar') return <Join />
  if (path === '/dua-langkah') return <TwoStep />
  if (error?.status === 401) return <Auth />
  if (error && !u) return error.status === 0 || error.status >= 502 ? <Offline /> : <Problem e={error} />
  if (u && u.held == null && !u.gate && path === '/mula') return u.role === 'admin' && (u.fresh || midway()) ? <Start /> : <Redirect to="/" replace />
  if (u?.fresh && u.held == null && path === '/' && !location.search && !sessionStorage.getItem('ke')) return <Redirect to="/mula" replace />
  return u ? u.held != null ? <Held u={u} /> : u.gate ? <TwoGate u={u} /> : <Shell u={u} /> : <Loading full />
}
// Tetamu dengan satu project terus masuk ke project itu.
function GuestHome() { const { data } = useGet('/projects'), l = data?.filter((p: any) => !p.archived); return !l ? <Loading /> : l.length === 1 ? <Redirect to={`/p/${l[0].id}`} replace /> : <Redirect to="/project" replace /> }
function Shell({ u }: { u: any }) {
  const gst = !!u.guest, body = useRef<HTMLElement>(null)
  const [path, go] = useLocation(), search = useSearch(), sp = new URLSearchParams(search), kid = Number(sp.get('kerja')) || null
  const [add, setAdd] = useState<number | true | { title: string; description: string } | null>(null), [phone, setPhone] = useState(false), [np, setNp] = useState(false), [bell, setBell] = useState(false), [more, setMore] = useState(false), [mini, setMini] = useState(localStorage.getItem('mini') === '1'), [find, setFind] = useState('')
  const { data: ps = [] } = useGet('/projects'), { data: ns = [] } = useGet('/notifications', 30_000), { data: vs } = useGet(gst ? null : '/views', 60_000), pins = (vs?.views ?? []).filter((v: any) => v.pinned), at = path === '/cari' ? sp.get('v') : null, unread = ns.filter((n: any) => !n.read_at).length
  const open = (id: number) => { sp.set('kerja', String(id)); go(`${path}?${sp}`) }, close = () => { sp.delete('kerja'); go(sp.size ? `${path}?${sp}` : path, { replace: true }) }
  // Bahasa ikut akaun, jadi ia sama pada semua peranti.
  useEffect(() => { if (u.lang) setLang(u.lang); else act('PATCH', '/me', { lang: chosen() ?? lang }) }, [])
  useEffect(() => setTheme(u.theme), [u.theme])
  useEffect(() => { const to = sessionStorage.getItem('ke'); sessionStorage.removeItem('ke'); if (to && location.pathname + location.search === '/') go(to, { replace: true }) }, [])
  // Link daripada email mungkin untuk syarikat lain yang juga disertai orang ini.
  const org0 = Number(sp.get('org')) || null, swap = !!org0 && org0 !== u.org_id && u.orgs.some((o: any) => o.id === org0)
  useEffect(() => { if (!org0) return; sp.delete('org'); const to = sp.size ? `${path}?${sp}` : path; if (swap) act('POST', '/auth/switch', { org_id: org0 }).then(() => location.replace(to)); else go(to, { replace: true }) }, [org0])
  // Dari notification, menu ikon app, dan Kongsi pada phone.
  useEffect(() => { resume(u.id).then(() => qc.invalidateQueries({ queryKey: ['/push'] })); const f = () => setPhone(true); addEventListener('phone', f); return () => removeEventListener('phone', f) }, [])
  useEffect(() => { badge(unread) }, [unread])
  useEffect(() => body.current ? glide(body.current) : undefined, [swap])
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const f = (e: MessageEvent) => { if (e.data?.alert) qc.invalidateQueries({ queryKey: ['/notifications'] }); if (!e.data?.buka) return; e.ports[0]?.postMessage(1); const q = new URL(e.data.buka, location.origin), id = Number(q.searchParams.get('kerja')), o = Number(q.searchParams.get('org')); qc.invalidateQueries(); if (id && (!o || o === u.org_id)) { setBell(false); open(id) } else go(q.pathname + q.search) }
    navigator.serviceWorker.addEventListener('message', f); return () => navigator.serviceWorker.removeEventListener('message', f)
  })
  useEffect(() => { if (swap || !sp.get('alert')) return; sp.delete('alert'); setBell(true); go(sp.size ? `${path}?${sp}` : path, { replace: true }) }, [search, swap])
  useEffect(() => {
    if (path !== '/baru') return
    const [t, x, l] = ['title', 'text', 'url'].map(k => (sp.get(k) ?? '').trim()), all = [x, l && !x.includes(l) ? l : ''].filter(Boolean).join('\n'), [line, ...rest] = all.split('\n'), title = (t || line).slice(0, 300)
    if (u.role !== 'viewer') setAdd(title ? { title, description: (!t && line.length <= 300 ? rest.join('\n').trim() : all === title ? '' : all).slice(0, 50000) } : true); go('/', { replace: true })
  }, [path])
  // Tekan / untuk mencari dari mana-mana halaman.
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]')) return; e.preventDefault(); if (!gst) go('/cari') }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [go])
  if (swap) return <Loading />
  const on = (h: string) => h === '/' ? path === '/' : path.startsWith(h) || (h === '/project' && path.startsWith('/p/')), write = u.role !== 'viewer'
  const bellB = <button className="icon bell" onClick={() => setBell(true)} aria-label={T('Alert, {0} belum dibaca', unread)}><Bell />{unread > 0 && <b>{unread > 9 ? '9+' : unread}</b>}</button>
  const leave = async () => { try { await api('POST', '/auth/logout') } catch (e: any) { if (e.status !== 401) return toast(TS(e.message), true) } setTheme(null); badge(0); sessionStorage.removeItem('ke'); location.href = '/' }, swapTo = async (id: number) => { await act('POST', '/auth/switch', { org_id: id }); location.href = '/' }
  const orgs: MenuItem[] = u.orgs.map((o: any) => ({ label: o.name, icon: <Building2 />, now: o.id === u.org_id, on: () => { if (o.id !== u.org_id) swapTo(o.id) } }))
  const other = lang === 'ms' ? 'en' : 'ms', acc: MenuItem[] = [{ label: T('Akaun saya'), icon: <UserCog />, href: '/akaun' }, { label: T('Selaras di phone'), icon: <Smartphone />, on: openPhone }, { label: other === 'en' ? 'Switch to English' : 'Tukar ke Bahasa Melayu', icon: <Languages />, on: async () => { await act('PATCH', '/me', { lang: other }); setLang(other) } }, { label: T('Log keluar'), icon: <LogOut />, on: leave }]
  const here = Number(/^\/p\/(\d+)/.exec(path)?.[1]) || null, live = ps.filter((p: any) => !p.archived), list = live.filter((p: any) => p.name.toLowerCase().includes(find.toLowerCase()))
  const main = gst ? [MAIN[1]] : write && live.some((p: any) => p.modules.includes('time')) ? [...MAIN.slice(0, 2), TIME, ...MAIN.slice(2)] : MAIN
  const link = ([h, l, I]: Nav) => <Link key={h} href={h} title={mini ? l : undefined} aria-current={on(h) ? 'page' : undefined}><I /><span>{l}</span>{h === '/masa' && <LockDot m="time" />}</Link>
  return <div className={mini ? 'shell mini' : 'shell'}>
    <aside className="side">
      <div className="side-top"><Link href="/" className="brand" title={T('Kerja saya')}><img src="/icon.svg" alt="" width="36" height="36" /><span>Selaras<small>{u.org_name}</small></span></Link><button className="icon" aria-label={mini ? T('Luaskan menu') : T('Kecilkan menu')} title={mini ? T('Luaskan menu') : T('Kecilkan menu')} onClick={() => { localStorage.setItem('mini', mini ? '0' : '1'); setMini(!mini) }}>{mini ? <PanelLeftOpen /> : <PanelLeftClose />}</button></div>
      {orgs.length > 1 && <Menu className="side-org" label={T('Tukar syarikat')} items={orgs} trigger={<><Building2 /><span>{u.org_name}</span><ChevronsUpDown /></>} />}
      <div className="side-find">{gst ? <span className="gs-role"><UserRound />{T('Akaun tetamu')}</span> : <Link href="/cari" title={T('Cari kerja')} aria-current={on('/cari') && !pins.some((v: any) => String(v.id) === at) ? 'page' : undefined}><SearchI /><span>{T('Cari kerja')}</span><kbd>/</kbd></Link>}{bellB}</div>
      {write && <button className="btn sun" title={mini ? T('Kerja baru') : undefined} aria-label={T('Kerja baru')} onClick={() => setAdd(here ?? true)}><Plus size={19} /><span>{T('Kerja baru')}</span></button>}
      {!gst && <TimerBar open={open} />}<nav aria-label={T('Menu utama')}>{main.map(link)}</nav>
      {pins.length > 0 && <nav className="side-v" aria-label={T('Senarai tapisan')}>{pins.map((v: any) => <Link key={v.id} href={viewHref(v.query, v.id)} title={v.name} aria-current={at === String(v.id) ? 'page' : undefined}><Mark color={v.color} /><span>{v.name}</span>{v.count > 0 && <b>{v.count}</b>}</Link>)}</nav>}
      <section className="side-p"><header><Link href="/project" aria-current={path === '/project' ? 'page' : undefined} title={T('Semua project')}><FolderKanban /><span>{PROJ[1]}</span></Link>{write && <button className="icon" aria-label={T('Project baru')} title={T('Project baru')} onClick={() => setNp(true)}><Plus /></button>}</header>
        {live.length > 8 && <input type="search" aria-label={T('Tapis project')} placeholder={T('Tapis project')} value={find} onChange={e => setFind(e.target.value)} />}
        <nav aria-label={T('Project')}>{list.map((p: any) => <Link key={p.id} href={`/p/${p.id}`} title={p.name} aria-current={here === p.id ? 'page' : undefined}><Weave seed={p.key} color={p.color} size={24} /><span>{p.name}</span>{p.visibility === 'private' && <Private />}{p.overdue > 0 && <b title={T('{0} lewat', p.overdue)}>{p.overdue}<span className="sr">{T('{0} lewat', p.overdue)}</span></b>}</Link>)}{!live.length && <p>{T('Belum ada project')}</p>}</nav></section>
      <nav className="side-end" aria-label={T('Syarikat')}>{!gst && ORG.map(link)}{u.role === 'admin' && link(CO)}{u.owner && link(OWN)}</nav>
      <Menu className="side-me" label={T('Menu akaun')} items={acc} trigger={<><Face name={u.name} id={u.id} size={34} /><span>{u.name}<small>{u.email}</small></span><ChevronsUpDown /></>} /></aside>
    <header className="top"><Link href="/" className="brand"><img src="/icon.svg" alt="" width="30" height="30" />Selaras</Link>{!gst && <Link href="/cari" className="icon" aria-label={T('Cari')}><SearchI /></Link>}{bellB}</header>
    {!gst && <div className="run-m"><TimerBar open={open} /></div>}
    <main className="main" ref={body}><Strips /><PlanStrip /><Suspense fallback={<Loading />}><Switch>{gst && <Route path="/"><GuestHome /></Route>}{gst && <Route path={/^\/(pantau|permohonan|cari|masa|cuti|dokumen-api|ahli|syarikat|pemilik|resit)(\/|$)/}><Redirect to="/" replace /></Route>}
      <Route path="/"><Home open={open} /></Route><Route path="/project"><Projects create={() => setNp(true)} /></Route><Route path="/pantau"><Boards open={open} /></Route><Route path="/jadual"><SchedulePage open={open} /></Route><Route path="/permohonan"><Requests /></Route><Route path="/cari"><Search open={open} /></Route><Route path="/masa"><TimePage open={open} /></Route><Route path="/cuti"><HolidayPage /></Route><Route path="/akaun"><Account /></Route><Route path="/dokumen-api"><ApiDoc /></Route><Route path="/ahli"><People /></Route><Route path="/resit/:id">{p => <Receipt id={p.id} />}</Route><Route path="/pemilik/:tab?">{p => <OwnerPage tab={p.tab} />}</Route><Route path="/syarikat/:ch?">{p => <Company ch={p.ch} />}</Route>
      <Route path="/p/:id/:view?">{(r: any) => <ProjectPage key={r.id} id={+r.id} view={r.view} open={open} create={setAdd} />}</Route><Route><Empty title={T('Halaman tidak dijumpai')} /></Route></Switch></Suspense></main>
    <nav className="tabbar" aria-label="Menu">{(gst ? [PROJ] : [MAIN[0], PROJ]).map(([h, l, I]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined}><I />{l}</Link>)}{write && <button className="plus" aria-label={T('Kerja baru')} onClick={() => setAdd(here ?? true)}><Plus /></button>}<Link href="/jadual" aria-current={on('/jadual') ? 'page' : undefined}><CalendarRange />{T('Jadual')}</Link><button aria-current={['/masa', '/pantau', '/permohonan', '/ahli', '/cuti', '/syarikat', '/pemilik', '/akaun'].some(on) ? 'page' : undefined} onClick={() => setMore(true)}><MenuI />{T('Lagi')}</button></nav>
    {more && <Sheet title={u.org_name} onClose={() => setMore(false)}><div className="more"><Link href="/akaun" className="more-me" onClick={() => setMore(false)}><Face name={u.name} id={u.id} size={44} /><span>{u.name}<small>{T('Akaun, warna dan log masuk')}</small></span></Link>
      <nav className="more-grid" aria-label={T('Menu utama')}>{[...(gst ? [] : [...main.slice(2), ...ORG]), ...(u.role === 'admin' ? [CO] : []), ...(u.owner ? [OWN] : [])].map(([h, l, I]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined} onClick={() => setMore(false)}><I /><span>{l}{h === '/masa' && <LockDot m="time" />}</span></Link>)}</nav>
      {!installed && <button className="more-me more-ph" onClick={() => { setMore(false); openPhone() }}><Smartphone /><span>{T('Selaras di phone')}<small>{T('Pasang dan hidupkan alert')}</small></span><ChevronRight /></button>}
      {u.orgs.length > 1 && <label className="row"><span>{T('Syarikat')}</span><select value={u.org_id} onChange={e => swapTo(+e.target.value)}>{u.orgs.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
      <div className="more-end"><LangPick save /><button className="btn ghost" onClick={leave}><LogOut size={17} />{T('Log keluar')}</button></div></div></Sheet>}
    {bell && <Notices onClose={() => setBell(false)} open={open} />}{add && <NewItem pid={typeof add === 'number' ? add : undefined} start={typeof add === 'object' ? add : undefined} onClose={() => setAdd(null)} />}{phone && <Suspense><PhoneSheet onClose={() => setPhone(false)} /></Suspense>}{np && <NewProject onClose={() => setNp(false)} />}{kid && <ItemSheet key={kid} id={kid} onClose={close} open={open} />}
  </div>
}
start()
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={qc}><Router aroundNav={aroundNav}><Suspense fallback={<Loading full />}><App /></Suspense><Asker /><Toasts /></Router></QueryClientProvider>)
