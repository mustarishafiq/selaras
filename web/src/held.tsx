// Apa yang ahli nampak bila syarikat mereka digantung oleh pemilik platform.
import { useEffect } from 'react'
import { Building2, Lock, LogOut } from 'lucide-react'
import { chosen, lang, setLang, T } from './i18n.ts'
import { act } from './lib.ts'
import { setTheme } from './theme.ts'

export function Held({ u }: { u: any }) {
  useEffect(() => { if (u.lang) setLang(u.lang); else act('PATCH', '/me', { lang: chosen() ?? lang }); setTheme(u.theme) }, [])
  const others = u.orgs.filter((o: any) => o.id !== u.org_id), out = async () => { await act('POST', '/auth/logout'); setTheme(null); location.href = '/' }
  return <main className="ph-off hd"><span className="lk-ic"><Building2 /><i><Lock /></i></span><h1>{T('{0} digantung', u.org_name)}</h1><p>{T('Buat masa ini tiada siapa boleh masuk. Data syarikat anda masih disimpan.')}</p>{u.held && <blockquote><b>{T('Sebab')}</b>{u.held}</blockquote>}
    {others.length > 0 && <div className="hd-o"><h2>{T('Buka syarikat lain')}</h2>{others.map((o: any) => <button key={o.id} className="btn ghost" onClick={async () => { if (await act('POST', '/auth/switch', { org_id: o.id })) location.href = '/' }}>{o.name}</button>)}</div>}
    <button className="btn ghost" onClick={out}><LogOut size={17} />{T('Log keluar')}</button></main>
}
