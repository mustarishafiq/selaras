// Modul yang tidak termasuk dalam pelan syarikat: tetap nampak, tetapi berkunci dengan cara untuk membukanya.
import { useState } from 'react'
import { BellRing, Check, ChartNoAxesCombined, Code, GitPullRequest, Lock, Repeat, Rocket, Sparkles, Timer } from 'lucide-react'
import { Link } from 'wouter'
import { MODS, rm, type Mod } from '../../shared/bill.ts'
import { T, TS } from './i18n.ts'
import { act, me, useGet } from './lib.ts'
import { Loading, Sheet } from './ui.tsx'

export const can = (m: Mod) => { const p = me().plan; return !p?.mods || p.mods.includes(m) }
export const MOD: Record<Mod, { I: any; name: string; say: string; has: string[] }> = {
  time: { I: Timer, name: T('Jejak masa'), say: T('Tahu ke mana masa team pergi.'), has: [T('Timer satu klik pada setiap kerja'), T('Helaian masa mingguan'), T('Anggaran lawan masa sebenar')] },
  report: { I: ChartNoAxesCombined, name: T('Laporan sprint'), say: T('Tahu awal kalau sprint akan lambat.'), has: [T('Burndown yang terbina sendiri'), T('Kelajuan team setiap sprint'), T('Kerja yang ditambah di tengah jalan')] },
  release: { I: Rocket, name: T('Versi'), say: T('Kumpulkan kerja yang keluar bersama.'), has: [T('Tarikh sasaran dan kemajuan'), T('Nota keluaran ditulis sendiri'), T('Alert bila versi lewat')] },
  repeat: { I: Repeat, name: T('Kerja berulang'), say: T('Kerja rutin muncul sendiri bila sampai masa.'), has: [T('Setiap hari, minggu, bulan atau tahun'), T('Elak hujung minggu dan cuti umum'), T('Subtask dan penerima diisi siap')] },
  chat: { I: BellRing, name: T('WhatsApp dan Telegram'), say: T('Alert sampai di tempat team memang berbual.'), has: [T('Guna nombor atau bot syarikat sendiri'), T('Digabung dalam satu mesej, tiada spam'), T('Senyap dari 10 malam hingga 7 pagi')] },
  repo: { I: GitPullRequest, name: T('GitHub dan GitLab'), say: T('Status kerja bergerak ikut kod.'), has: [T('GitHub, GitLab dan Bitbucket'), T('Branch, commit dan pull request pada setiap kerja'), T('Siap sendiri bila di-merge')] },
  api: { I: Code, name: T('API dan webhook'), say: T('Sambungkan Selaras dengan sistem lain.'), has: [T('Google Sheets, n8n dan sistem sendiri'), T('Webhook setiap kali kerja berubah'), T('Kunci untuk setiap orang')] },
  ai: { I: Sparkles, name: T('Pembantu AI'), say: T('Tulis rancangan, dapat senarai kerja.'), has: [T('Rancangan lengkap dengan tarikh'), T('Minit mesyuarat menjadi kerja'), T('Had kos bulanan')] },
}
export const LockDot = ({ m }: { m: Mod }) => can(m) ? null : <Lock size={14} className="lk-dot" aria-label={T('Berkunci')} />

export function Locked({ m }: { m: Mod }) {
  const { data } = useGet('/billing/mods'), u = me(), x = MOD[m], [sent, setSent] = useState(false); if (!data) return <Loading />
  const d = data.find((y: any) => y.key === m), boss = u.role === 'admin', more = d?.plan
  return <section className="lk"><div className="lk-top"><span className="lk-ic"><x.I /><i><Lock /></i></span><div><h2>{x.name}</h2><p>{x.say}</p></div></div>
    <ul className="lk-has">{x.has.map(h => <li key={h}><Check size={18} />{h}</li>)}</ul>
    {boss ? <div className="lk-buy">{d?.active && <div><b>{T('Modul ini sahaja')}</b><p><strong>{rm(d.month)}</strong> {T('sebulan')}</p><small>{T('Pelan sekarang kekal.')}</small><Link className={more ? 'btn ghost' : 'btn'} href={`/syarikat/pelan?modul=${m}`}>{T('Langgan modul')}</Link></div>}
      {more && <div><b>{T('Pelan {0}', TS(more.name))}</b><p><strong>{rm(more.month)}</strong> {T('sebulan')}</p><small>{T('Termasuk modul ini dan lebih ramai orang.')}</small><Link className="btn" href={`/syarikat/pelan?naik=${more.id}`}>{T('Naik taraf')}</Link></div>}{!d?.active && !more && <p className="muted">{T('Modul ini belum dijual. Hubungi pemilik Selaras.')}</p>}</div>
      : <div className="lk-ask"><p>{T('Modul ini tidak termasuk dalam pelan {0}.', u.org_name)}</p><button className="btn" disabled={sent} onClick={async () => { if (await act('POST', '/billing/ask', { mod: m }, T('Admin sudah diberitahu'))) setSent(true) }}>{sent ? <><Check size={18} />{T('Admin sudah diberitahu')}</> : T('Minta admin buka')}</button></div>}
    <p className="muted">{T('Data yang sudah ada tidak dibuang. Ia muncul semula bila modul dibuka.')}</p></section>
}
export const LockSheet = ({ m, onClose }: { m: Mod; onClose: () => void }) => <Sheet title={T('Modul berkunci')} onClose={onClose}><Locked m={m} /></Sheet>
// Butang kecil di tempat fungsi itu biasanya berada.
export function LockBtn({ m }: { m: Mod }) { const [on, set] = useState(false); return <><button type="button" className="lk-btn" onClick={() => set(true)}><Lock size={15} />{T('Berkunci')}</button>{on && <LockSheet m={m} onClose={() => set(false)} />}</> }
export const sorted = (l: string[]) => MODS.filter(m => l.includes(m))
