import { useState } from 'react'
import { Eye, EyeOff, Hourglass, Mail, UserPlus, UsersRound, X } from 'lucide-react'
import { T } from './i18n.ts'
import { act, useGet } from './lib.ts'
import { ask } from './controls.tsx'
import { CopyLine } from './repo.tsx'
import { Face, Loading } from './ui.tsx'

// Suis antara nota team dan komen yang tetamu turut nampak. Mula pada "team sahaja" supaya tiada yang terkongsi tanpa sengaja.
export const Reach = ({ on, set }: { on: boolean; set: (v: boolean) => void }) => <div className="gs-reach seg-btn" role="group" aria-label={T('Siapa nampak komen ini')}><button type="button" aria-pressed={!on} onClick={() => set(false)}><EyeOff size={16} />{T('Team sahaja')}</button><button type="button" aria-pressed={on} onClick={() => set(true)}><Eye size={16} />{T('Tetamu juga')}</button></div>
export const Seen = () => <span className="gs-chip"><Eye size={13} />{T('Tetamu nampak')}</span>
export const ShareFile = ({ f }: { f: any }) => <button type="button" className={f.shared ? 'gs-chip' : 'gs-chip off'} aria-pressed={f.shared} title={f.shared ? T('Berhenti kongsi dengan tetamu') : T('Kongsi dengan tetamu')} onClick={() => act('PATCH', `/files/${f.id}`, { shared: !f.shared }, f.shared ? T('Fail kini untuk team sahaja') : T('Tetamu kini nampak fail ini'))}>{f.shared ? <Eye size={13} /> : <EyeOff size={13} />}{f.shared ? T('Tetamu nampak') : T('Team sahaja')}</button>

export function Guests({ p }: { p: any }) {
  const at = `/projects/${p.id}`, { data: d } = useGet(at + '/guests'), [email, setEmail] = useState(''), [link, setLink] = useState<{ url: string; text: string } | null>(null), [busy, setBusy] = useState(false)
  const add = async (e: any) => { e.preventDefault(); setBusy(true); setLink(null); const r = await act('POST', at + '/guests', { email }); setBusy(false); if (!r) return; setLink(r.added ? null : { url: `${location.origin}/jemputan/${r.token}`, text: r.mailed ? T('Jemputan dihantar ke {0}. Anda juga boleh kongsi link ini. Sah 7 hari, sekali guna.', email) : T('Hantar link ini kepada orang itu. Sah 7 hari, sekali guna.') }); setEmail('') }
  const no = [T('Komen dan fail team, kecuali yang anda kongsi'), T('Masa, sejarah, dokumen, laporan dan sprint'), T('Project lain dan email staff')], yes = [T('Tajuk, penerangan, status, tarikh dan penerima'), T('Komen dan fail yang anda kongsi'), T('Boleh komen dan lampirkan fail')]
  return <section className="gs"><h2>{T('Tetamu')}</h2><p className="muted">{T('Untuk client atau vendor di luar syarikat. Percuma, dan mereka hanya nampak project ini.')}</p>
    {!d ? <Loading /> : <><form className="gs-add" onSubmit={add}><label><Mail size={18} /><input required type="email" aria-label={T('Email tetamu')} placeholder={T('Email tetamu')} value={email} onChange={e => setEmail(e.target.value)} /></label><button className="btn" disabled={busy}><UserPlus size={17} />{T('Jemput')}</button></form>
      {link && <div className="stack gs-link"><p>{link.text}</p><CopyLine label={T('Link jemputan')} text={link.url} /></div>}
      {d.guests.length + d.waiting.length > 0 ? <ul className="conf">{d.guests.map((g: any) => <li key={g.id}><Face name={g.name} id={g.id} size={36} /><div><b>{g.name}</b><small>{g.email}</small></div><button className="icon" aria-label={T('Buang {0}', g.name)} title={T('Buang')} onClick={async () => { if (await ask(T('Buang {0} dari project ini?', g.name), T('Buang'), T('Mereka tidak boleh membukanya lagi. Komen mereka kekal.'))) act('DELETE', `${at}/guests/${g.id}`, undefined, T('Tetamu dibuang')) }}><X /></button></li>)}
        {d.waiting.map((w: any) => <li key={'w' + w.id} className="gs-wait"><span className="gs-ic"><Hourglass size={18} /></span><div><b>{w.email}</b><small>{T('Belum terima jemputan')}</small></div><button className="icon" aria-label={T('Batalkan jemputan {0}', w.email)} title={T('Batalkan jemputan')} onClick={() => act('DELETE', `${at}/guest-invites/${w.id}`, undefined, T('Jemputan dibatalkan'))}><X /></button></li>)}</ul> : null}
      <div className="gs-see"><div><h3><Eye size={17} />{T('Tetamu nampak')}</h3><ul>{yes.map(x => <li key={x}>{x}</li>)}</ul></div><div className="no"><h3><EyeOff size={17} />{T('Tetamu tidak nampak')}</h3><ul>{no.map(x => <li key={x}>{x}</li>)}</ul></div></div>
      {p.fields.length > 0 && <div className="gs-f"><h3>{T('Maklumat tambahan yang dikongsi')}</h3>{p.fields.map((f: any) => <label className="check" key={f.id}><input type="checkbox" checked={f.shared} onChange={e => act('PATCH', `${at}/fields/${f.id}`, { shared: e.target.checked })} />{f.name}</label>)}</div>}</>}</section>
}
export const GuestTag = ({ n }: { n: number }) => <span className="gs-chip"><UsersRound size={14} />{T('{0} tetamu', n)}</span>
