import { lang, setLang, chosen, T, TS, TT } from './i18n.ts'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { Link, Route, Switch, useLocation, useSearch } from 'wouter'
import { Bell, Eye, FolderKanban, Home as HomeI, Inbox, LogOut, Plus, Search as SearchI, Users, Menu, CalendarRange, Palmtree, UserCog } from 'lucide-react'
import '@fontsource-variable/anek-latin/wdth.css'
import './style.css'
import { act, qc, useGet } from './lib.ts'
import { Empty, LangPick, Face, Loading, Private, Problem, Sheet, Toasts } from './ui.tsx'
import { Auth, Home, NewProject, Notices, Overview, People, Requests, Search } from './pages.tsx'
import { ProjectPage, Projects } from './project.tsx'
import { HolidayPage } from './holidays.tsx'
import { Account, Reset } from './account.tsx'
import { SchedulePage } from './schedule.tsx'
import { ItemSheet, NewItem } from './item.tsx'

const NAV = [['/', T('Kerja saya'), HomeI], ['/project', lang === 'en' ? 'Projects' : 'Project', FolderKanban], ['/jadual', T('Jadual'), CalendarRange], ['/pantau', T('Pantau'), Eye], ['/permohonan', T('Permohonan'), Inbox], ['/cari', T('Cari'), SearchI], ['/cuti', T('Cuti'), Palmtree], ['/ahli', T('Ahli'), Users]] as const
function App() {
  const { data: u, error } = useGet('/me'), [path] = useLocation()
  if (path.startsWith('/jemputan/')) return <Auth token={path.split('/')[2]} />
  if (path.startsWith('/reset/')) return <Reset token={path.split('/')[2]} />
  if (error?.status === 401) return <Auth />
  if (error) return <Problem e={error} />
  return u ? <Shell u={u} /> : <Loading />
}
function Shell({ u }: { u: any }) {
  const [path, go] = useLocation(), search = useSearch(), sp = new URLSearchParams(search), kid = Number(sp.get('kerja')) || null
  const [add, setAdd] = useState<number | true | null>(null), [np, setNp] = useState(false), [bell, setBell] = useState(false), [more, setMore] = useState(false)
  const { data: ps = [] } = useGet('/projects'), { data: ns = [] } = useGet('/notifications', 30_000), unread = ns.filter((n: any) => !n.read_at).length
  const open = (id: number) => { sp.set('kerja', String(id)); go(`${path}?${sp}`) }, close = () => { sp.delete('kerja'); go(sp.size ? `${path}?${sp}` : path, { replace: true }) }
  // Bahasa ikut akaun, jadi ia sama pada semua peranti.
  useEffect(() => { if (u.lang) setLang(u.lang); else act('PATCH', '/me', { lang: chosen() ?? lang }) }, [])
  // Link daripada email mungkin untuk syarikat lain yang juga disertai orang ini.
  const org0 = Number(sp.get('org')) || null, swap = !!org0 && org0 !== u.org_id && u.orgs.some((o: any) => o.id === org0)
  useEffect(() => { if (!org0) return; sp.delete('org'); const to = sp.size ? `${path}?${sp}` : path; if (swap) act('POST', '/auth/switch', { org_id: org0 }).then(() => location.replace(to)); else go(to, { replace: true }) }, [org0])
  if (swap) return <Loading />
  const on = (h: string) => h === '/' ? path === '/' : path.startsWith(h) || (h === '/project' && path.startsWith('/p/')), write = u.role !== 'viewer'
  const bellB = <button className="icon bell" onClick={() => setBell(true)} aria-label={T('Alert, {0} belum dibaca', unread)}><Bell />{unread > 0 && <b>{unread > 9 ? '9+' : unread}</b>}</button>
  const org = u.orgs.length > 1 ? <select className="org" aria-label={T('Syarikat')} value={u.org_id} onChange={async e => { await act('POST', '/auth/switch', { org_id: +e.target.value }); location.href = '/' }}>{u.orgs.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}</select> : <span className="org">{u.org_name}</span>
  const out = <button onClick={async () => { await act('POST', '/auth/logout'); location.href = '/' }}><LogOut />{T('Log keluar')}</button>
  return <div className="shell">
    <aside className="side"><div className="side-top"><Link href="/" className="brand"><img src="/icon.svg" alt="" width="34" height="34" />Selaras</Link>{bellB}</div>{org}
      {write && <button className="btn sun" onClick={() => setAdd(true)}><Plus size={19} />{T('Kerja baru')}</button>}
      <nav aria-label={T('Menu utama')}>{NAV.map(([h, l, I]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined}><I />{l}</Link>)}</nav>
      <nav className="side-p" aria-label={T('Project')}>{ps.filter((p: any) => !p.archived).map((p: any) => <Link key={p.id} href={`/p/${p.id}`} aria-current={path.startsWith(`/p/${p.id}/`) || path === `/p/${p.id}` ? 'page' : undefined}><i style={{ background: p.color }} /><span>{p.name}</span>{p.visibility === 'private' && <Private />}</Link>)}</nav>
      <LangPick save /><Link href="/akaun" className="who" title={T('Tetapan akaun')}><Face name={u.name} id={u.id} size={34} /><span>{u.name}</span></Link>{out}</aside>
    <header className="top"><Link href="/" className="brand"><img src="/icon.svg" alt="" width="30" height="30" />Selaras</Link><Link href="/cari" className="icon" aria-label={T('Cari')}><SearchI /></Link>{bellB}</header>
    <main className="main"><Switch>
      <Route path="/"><Home open={open} /></Route><Route path="/project"><Projects create={() => setNp(true)} /></Route><Route path="/pantau"><Overview open={open} /></Route><Route path="/jadual"><SchedulePage open={open} /></Route><Route path="/permohonan"><Requests /></Route><Route path="/cari"><Search open={open} /></Route><Route path="/cuti"><HolidayPage /></Route><Route path="/akaun"><Account /></Route><Route path="/ahli"><People /></Route>
      <Route path="/p/:id/:view?">{(r: any) => <ProjectPage key={r.id} id={+r.id} view={r.view} open={open} create={setAdd} />}</Route><Route><Empty title={T('Halaman tidak dijumpai')} /></Route></Switch></main>
    <nav className="tabbar" aria-label="Menu">{[NAV[0], NAV[1]].map(([h, l, I]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined}><I />{l}</Link>)}{write && <button className="plus" aria-label={T('Kerja baru')} onClick={() => setAdd(Number(/^\/p\/(\d+)/.exec(path)?.[1]) || true)}><Plus /></button>}<Link href="/jadual" aria-current={on('/jadual') ? 'page' : undefined}><CalendarRange />{T('Jadual')}</Link><button onClick={() => setMore(true)}><Menu />{T('Lagi')}</button></nav>
    {more && <Sheet title={u.name} onClose={() => setMore(false)}><div className="more">{org}<LangPick save /><Link href="/akaun" onClick={() => setMore(false)}><UserCog />{T('Akaun saya')}</Link>{NAV.slice(3).map(([h, l, I]) => <Link key={h} href={h} onClick={() => setMore(false)}><I />{l}</Link>)}{out}</div></Sheet>}
    {bell && <Notices onClose={() => setBell(false)} open={open} />}{add && <NewItem pid={add === true ? undefined : add} onClose={() => setAdd(null)} />}{np && <NewProject onClose={() => setNp(false)} />}{kid && <ItemSheet key={kid} id={kid} onClose={close} open={open} />}
  </div>
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={qc}><App /><Toasts /></QueryClientProvider>)
