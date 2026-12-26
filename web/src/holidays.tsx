import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { MY_HOLIDAYS } from '../../shared/holidays.ts'
import { T } from './i18n.ts'
import { act, DAYS, dow, me, short, useGet } from './lib.ts'
import { DatePick } from './controls.tsx'
import { Row } from './ui.tsx'

export function HolidayPage() {
  const { data: u } = useGet('/me'), adm = u.role === 'admin', [f, setF] = useState({ date: '', name: '' }), [skip, setSkip] = useState<Set<string>>(new Set()), have = new Set(u.holidays.map((h: any) => h.date))
  const [year, left] = Object.entries(MY_HOLIDAYS).map(([y, l]) => [y, l.filter(h => !have.has(h.date) && h.date >= me().today)] as const)[0], pick = left.filter(h => !skip.has(h.date))
  const row = (h: any) => <li key={h.date}><div className="hol-when"><b>{+h.date.slice(8)}</b><small>{short(h.date).split(' ')[1]}</small></div><div><b>{h.name}</b><small>{DAYS[dow(h.date)]}, {h.date.slice(0, 4)}</small></div>{adm && <button className="icon" aria-label={T('Padam {0}', h.name)} onClick={() => act('DELETE', `/holidays/${h.date}`)}><Trash2 /></button>}</li>
  const next = u.holidays.filter((h: any) => h.date >= u.today), past = u.holidays.filter((h: any) => h.date < u.today)
  return <><header className="page-head"><div><h1>{T('Cuti dan hari bekerja')}</h1><p className="muted">{T('Auto jadual dan pautan kerja akan langkau hari-hari ini.')}</p></div></header><div className="hol-page">
    <section className="full"><h2>{T('Hari rehat mingguan')}</h2>{adm ? <><p className="muted">{T('Ubah ikut negeri, contohnya Jumaat dan Sabtu.')}</p><div className="days">{[1, 2, 3, 4, 5, 6, 0].map(d => <button key={d} aria-pressed={u.weekend.includes(d)} onClick={() => act('PUT', '/calendar/weekend', { weekend: u.weekend.includes(d) ? u.weekend.filter((x: number) => x !== d) : [...u.weekend, d] })}>{DAYS[d]}</button>)}</div></> : <ul className="days">{[1, 2, 3, 4, 5, 6, 0].filter(d => u.weekend.includes(d)).map(d => <li key={d}>{DAYS[d]}</li>)}</ul>}</section>
    <section><h2>{T('Cuti syarikat')}</h2>{!next.length && <p className="muted">{T('Belum ada cuti ditambah.')}</p>}<ul className="conf">{next.map(row)}</ul>{past.length > 0 && <details><summary>{T('Semua cuti lama')}</summary><ul className="conf">{past.map(row)}</ul></details>}
      {adm && <form className="stack boxed" onSubmit={async e => { e.preventDefault(); if (await act('POST', '/holidays', { items: [f] }, T('Cuti ditambah'))) setF({ date: '', name: '' }) }}><div className="two"><Row label={T('Tarikh')}><DatePick label={T('Tarikh')} value={f.date || null} onChange={d => setF({ ...f, date: d ?? '' })} /></Row><Row label={T('Nama cuti')}><input required maxLength={80} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Row></div><button className="btn" disabled={!f.date || !f.name.trim()}><Plus size={17} />{T('Tambah cuti')}</button></form>}
      {u.role !== 'viewer' && <p className="muted">{T('Kerja yang sudah dijadualkan tidak bergerak sendiri bila cuti ditambah. Pilih kerja itu dan guna Auto jadual.')}</p>}</section>
    {adm && <section><h2>{T('Cadangan cuti persekutuan {0}', year)}</h2>{!left.length ? <p className="muted">{T('Semua cadangan sudah ditambah.')}</p> : <><p className="muted">{T('Buang tanda yang tidak berkenaan dengan negeri anda, kemudian semak dengan pengumuman rasmi.')}</p><div className="sugg">{left.map(h => <label className="check" key={h.date}><input type="checkbox" checked={!skip.has(h.date)} onChange={() => setSkip(s => { const n = new Set(s); if (n.has(h.date)) n.delete(h.date); else n.add(h.date); return n })} /><span>{h.name}<small>{DAYS[dow(h.date)]}, {short(h.date)}{h.note && `, ${T(h.note)}`}{h.tentative && <b>, {T('Belum muktamad')}</b>}</small></span></label>)}</div><button className="btn" disabled={!pick.length} onClick={() => act('POST', '/holidays', { items: pick.map(({ date, name }) => ({ date, name })) }, T('Cuti ditambah'))}>{T('Tambah {0} cuti', pick.length)}</button></>}</section>}
  </div></>
}
